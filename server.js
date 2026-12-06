const express = require('express');
const session = require('express-session');
const crypto = require('crypto');
const path = require('path');
const db = require('./db');
const media = require('./lib/media');
const themes = require('./lib/themes');
const report = require('./lib/report');
const loginCopy = require('./lib/login-copy');
const createAdminRouter = require('./routes/admin');
const archives = require('./lib/archives');
const SQLiteSessionStore = require('./session-store');
const { AttemptLimiter } = require('./rate-limit');

const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET;
const COOKIE_NAME = 'report.sid';
const ADMIN_COOKIE_NAME = 'report.admin.sid';
const STUDENT_SESSION_MS = 1000 * 60 * 60 * 24 * 7;
const ADMIN_SESSION_MS = 1000 * 60 * 60 * 12;
// 线上经 nginx HTTPS 反代，cookie 默认只走加密连接；本地直接 node server.js 调试时传 COOKIE_SECURE=false
const COOKIE_SECURE = process.env.COOKIE_SECURE !== 'false';

if (!SESSION_SECRET) {
  console.error('缺少环境变量 SESSION_SECRET，拒绝启动');
  process.exit(1);
}

// 未捕获异常会清空限流/撤销缓冲等内存态；记录后退出，交给 restart: unless-stopped 拉起一致性更好的新进程
process.on('unhandledRejection', (reason) => {
  console.error('[fatal] unhandledRejection:', reason);
  process.exit(1);
});
process.on('uncaughtException', (error) => {
  console.error('[fatal] uncaughtException:', error);
  process.exit(1);
});

const app = express();
app.set('trust proxy', 1);

// 不做 CORS，用不到 OPTIONS 预检；Express 默认会对已注册路径回 200 + Allow，
// 相当于未鉴权就能探出哪些管理接口存在，这里统一按「未知接口」处理
app.use((req, res, next) => {
  if (req.method === 'OPTIONS') return res.status(404).json({ error: '接口不存在' });
  next();
});

// API 响应一律不缓存：里面是成员个人信息，别留在浏览器磁盘缓存里
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

const sessionStore = new SQLiteSessionStore(db);
const sessionBase = { secret: SESSION_SECRET, store: sessionStore, resave: false, saveUninitialized: false };

// 管理员与成员用两套独立会话（独立 cookie）：登录/退出互不影响
const adminSession = session({
  ...sessionBase,
  name: ADMIN_COOKIE_NAME,
  cookie: { httpOnly: true, sameSite: 'lax', secure: COOKIE_SECURE, maxAge: ADMIN_SESSION_MS },
});
const studentSession = session({
  ...sessionBase,
  name: COOKIE_NAME,
  cookie: { httpOnly: true, sameSite: 'lax', secure: COOKIE_SECURE, maxAge: STUDENT_SESSION_MS },
});

// 管理接口自带 body 解析（上限更高），必须挂在全局 express.json() 之前，
// 否则几百人的批量文本会先被全局默认的 100kb 上限拦成 413
app.use('/api/admin', adminSession, createAdminRouter({ db, cookieName: ADMIN_COOKIE_NAME }));

/* ---------- 静态媒体鉴权（nginx auth_request 回调） ---------- */
// nginx 对 /images/、/music/ 发子请求；这里自己解析两套 cookie，避免一个请求上叠两个 session 中间件
const findMediaOwner = db.prepare('SELECT bg_dir, bg_music FROM students WHERE student_id = ?');
const adminAccountExists = db.prepare('SELECT 1 FROM admins WHERE username = ?');

function cookieValue(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(index + 1).trim()); } catch { return null; }
  }
  return null;
}

// 与 cookie-signature 的 sign(val, secret) 保持一致：base64 HMAC-SHA256 去掉尾部 =
function unsignedSessionId(req, name) {
  const raw = cookieValue(req, name);
  if (!raw || !raw.startsWith('s:')) return null;
  const signed = raw.slice(2);
  const dot = signed.lastIndexOf('.');
  if (dot <= 0) return null;
  const sid = signed.slice(0, dot);
  const signature = signed.slice(dot + 1);
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(sid).digest('base64').replace(/=+$/, '');
  const provided = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (provided.length !== wanted.length || !crypto.timingSafeEqual(provided, wanted)) return null;
  return sid;
}

function loadSession(sid) {
  if (!sid) return Promise.resolve(null);
  return new Promise(resolve => sessionStore.get(sid, (error, sess) => resolve(error ? null : sess)));
}

function ownedMediaName(name, studentId, owner) {
  if (!name) return false;
  if (name === studentId || name === owner.bgDir) return true;
  if (owner.bgMusic) {
    if (name === owner.bgMusic || name === path.parse(owner.bgMusic).name) return true;
  }
  return false;
}

app.get('/api/media-auth', async (req, res) => {
  let target = String(req.headers['x-original-uri'] || '');
  const cut = target.indexOf('?');
  if (cut >= 0) target = target.slice(0, cut);
  try { target = decodeURIComponent(target); } catch { return res.status(401).end(); }
  if (!target.startsWith('/')) return res.status(401).end();

  // 纵深防御：decor 与字体本就公开
  if (target.startsWith('/images/decor/') || target.startsWith('/fonts/')) return res.status(200).end();

  const adminSess = await loadSession(unsignedSessionId(req, ADMIN_COOKIE_NAME));
  if (adminSess && adminSess.admin && adminAccountExists.get(adminSess.admin.name)) return res.status(200).end();

  const studentSess = await loadSession(unsignedSessionId(req, COOKIE_NAME));
  const studentId = studentSess && studentSess.studentId;
  if (!studentId) return res.status(401).end();

  if (target.startsWith('/images/')) {
    const rest = target.slice('/images/'.length);
    const slash = rest.indexOf('/');
    // images 根目录下的共享背景图：所有已登录成员都可使用
    if (slash < 0) return res.status(200).end();
    const seg = rest.slice(0, slash);
    // 默认背景套是共享素材，所有已登录成员都可使用
    if (seg === 'default') return res.status(200).end();
    // 活动一览照片是给全体成员看的
    if (seg === 'activities') return res.status(200).end();
    if (seg === 'decor') return res.status(200).end();
    const owner = findMediaOwner.get(studentId) || {};
    const normalized = { bgDir: owner.bg_dir, bgMusic: owner.bg_music };
    if (seg === 'extras') {
      const match = /^extras\/([^/]+)\//.exec(rest);
      const ownerId = match && match[1];
      if (ownerId && ownedMediaName(ownerId, studentId, normalized)) return res.status(200).end();
      return res.status(403).end();
    }
    if (ownedMediaName(seg, studentId, normalized)) return res.status(200).end();
    return res.status(403).end();
  }

  if (target.startsWith('/music/')) {
    const rest = target.slice('/music/'.length);
    if (!rest || rest.includes('/')) return res.status(403).end();
    const owner = findMediaOwner.get(studentId) || {};
    const base = path.parse(rest).name;
    if (ownedMediaName(base, studentId, { bgDir: owner.bg_dir, bgMusic: owner.bg_music })) return res.status(200).end();
    return res.status(403).end();
  }

  return res.status(403).end();
});

// 成员端会话（管理路由之后挂载）
app.use(studentSession);

app.use(express.json());

const findStudentForLogin = db.prepare('SELECT student_id, name FROM students WHERE student_id = ?');
const findReport = db.prepare('SELECT * FROM students WHERE student_id = ?');

/* ---------- 防暴力破解 ---------- */
// 同学号 5 次失败锁 10 分钟；同 IP 放宽到 30 次，避免校园网共用出口被一个人拖累
const LOCK_WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 10 * 60 * 1000;
const studentLimiter = new AttemptLimiter({ maxFailures: 5, windowMs: LOCK_WINDOW_MS, lockMs: LOCK_MS });
const ipLimiter = new AttemptLimiter({ maxFailures: 30, windowMs: LOCK_WINDOW_MS, lockMs: LOCK_MS });

function lockedSeconds(req, studentId) {
  const targets = [
    [studentLimiter, `student:${studentId}`],
    [ipLimiter, `ip:${req.ip}`],
  ];
  let seconds = 0;
  for (const [limiter, key] of targets) {
    const retry = limiter.retryAfterSeconds(key);
    if (retry && retry > seconds) seconds = retry;
  }
  return seconds;
}

function recordFailure(req, studentId) {
  studentLimiter.fail(`student:${studentId}`);
  ipLimiter.fail(`ip:${req.ip}`);
}

function clearFailures(req, studentId) {
  // 只清该学号的失败计数：知道一个有效账号就能顺手清空 IP 配额，等于让限流失效
  studentLimiter.succeed(`student:${studentId}`);
}

function lockedResponse(res, seconds) {
  res.status(429).json({ error: `错误次数过多，请 ${Math.ceil(seconds / 60)} 分钟后再试` });
}

/* ---------- 成员专属的背景图与背景音乐：解析逻辑在 lib/media.js ---------- */

app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// 登录页前言与样式是公开配置，不含任何成员信息
app.get('/api/login-copy', (req, res) => {
  res.json({
    preface: loginCopy.getPreface(db),
    style: loginCopy.getLoginStyle(db),
  });
});

app.post('/api/login', (req, res) => {
  const { studentId, name } = req.body || {};
  if (typeof studentId !== 'string' || typeof name !== 'string' || !studentId.trim() || !name.trim()) {
    return res.status(400).json({ error: '请填写姓名和学号' });
  }

  const id = studentId.trim();
  const displayName = name.trim();
  const locked = lockedSeconds(req, id);
  if (locked > 0) return lockedResponse(res, locked);

  const student = findStudentForLogin.get(id);
  if (!student || String(student.name || '').trim() !== displayName) {
    recordFailure(req, id);
    return res.status(401).json({ error: '姓名或学号不正确' });
  }

  clearFailures(req, id);
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: '登录失败，请重试' });
    req.session.studentId = student.student_id;
    req.session.save(err2 => {
      if (err2) return res.status(500).json({ error: '登录失败，请重试' });
      res.json({ success: true });
    });
  });
});

app.get('/api/report', (req, res) => {
  const studentId = req.session.studentId;
  if (!studentId) return res.status(401).json({ error: '未登录' });

  const row = findReport.get(studentId);
  if (!row) return res.status(401).json({ error: '未登录' });

  res.json(report.buildReport(db, row, row.theme));
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(err => {
    if (err) return res.status(500).json({ error: '退出失败' });
    res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: 'lax', secure: COOKIE_SECURE });
    res.json({ success: true });
  });
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: '接口不存在' });
});

app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status === 413) return res.status(413).json({ error: '请求内容过大' });
  if (status === 400 && err.type) return res.status(400).json({ error: '请求格式错误' });
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? '服务器内部错误' : err.message || '请求有误' });
});

archives.ensureDirs();
archives.cleanupStale();
// 归档恢复保留的 trash/DB 快照按 24 小时回收，需要周期性清理而不是只在启动时跑
setInterval(() => archives.cleanupStale(), 6 * 60 * 60 * 1000).unref();

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`年度报告后端已启动，监听端口 ${PORT}`);
});
// 归档包可能达到 GB 级，默认 300s 会中断慢速上传
server.requestTimeout = 60 * 60 * 1000;
