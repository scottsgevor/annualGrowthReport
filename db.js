const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const dbPath = process.env.DB_PATH || path.join(__dirname, 'data', 'report.db');

fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new Database(dbPath);

// WAL：读写不互相阻塞，管理端并发编辑不再轻易 SQLITE_BUSY；NORMAL 在 WAL 下掉电最多丢最后一个事务
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');
db.pragma('synchronous = NORMAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS students (
    student_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    department TEXT,
    join_date TEXT,
    volunteer_hours REAL,
    activity_count INTEGER,
    partner TEXT,
    message TEXT,
    minister_signature TEXT,
    bg_dir TEXT,
    bg_music TEXT,
    hidden_pages TEXT
  );

  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    sess TEXT,
    expire INTEGER
  );

  CREATE TABLE IF NOT EXISTS admins (
    username TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    password_changed_at TEXT,
    last_login_at TEXT
  );

  CREATE TABLE IF NOT EXISTS themes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    config TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS pages (
    key TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    config TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS timeline_activities (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    date_label TEXT NOT NULL DEFAULT '',
    photo TEXT,
    part INTEGER NOT NULL DEFAULT 1,
    position INTEGER NOT NULL DEFAULT 0
  );
`);

// 会话表迁移：绝对过期需要创建时间；expire 加索引，避免定时清理全表扫
const sessionColumns = db.prepare('PRAGMA table_info(sessions)').all().map(column => column.name);
if (!sessionColumns.includes('created_at')) db.exec('ALTER TABLE sessions ADD COLUMN created_at INTEGER');
db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_expire ON sessions(expire)');

// CREATE TABLE IF NOT EXISTS 不会给已存在的表补字段，老库需要手动补列
const studentColumns = db.prepare('PRAGMA table_info(students)').all().map(column => column.name);
for (const column of [
  'bg_dir', 'bg_music', 'join_date', 'theme', 'hidden_pages',
  'activities', 'activity1_name', 'activity1_date', 'activity1_work',
  'activity2_name', 'activity2_date', 'activity2_work', 'keyword',
  'minister_signature',
]) {
  if (!studentColumns.includes(column)) db.exec(`ALTER TABLE students ADD COLUMN ${column} TEXT`);
}
if (!studentColumns.includes('partner_count')) db.exec('ALTER TABLE students ADD COLUMN partner_count INTEGER');

// 「加入天数」改为「入会日期」：老库按“今天往前推 N 天”折算成日期，然后删掉旧列
if (studentColumns.includes('join_days')) {
  db.exec("UPDATE students SET join_date = date('now', '-' || join_days || ' days') WHERE join_date IS NULL AND join_days IS NOT NULL");
  db.exec('ALTER TABLE students DROP COLUMN join_days');
}

// 成员端改为「姓名 + 学号」登录，密码字段不再使用
if (studentColumns.includes('password_hash')) db.exec('ALTER TABLE students DROP COLUMN password_hash');

// 老库没有默认主题时补一条；必须放在 students.theme 列补齐之后
require('./lib/themes').ensureDefault(db);
// 页面注册表与学期/归档年份：空库补默认 16 页；旧默认 8 页由 pages.migrateStoryPages 迁移
require('./lib/pages').seed(db);
require('./lib/pages').migrateStoryPages(db);
require('./lib/pages').migratePagesRevision(db);
// 全体活动一览的 17 场活动：独立 seed，不依赖页面迁移是否执行
require('./lib/timeline').seed(db);
require('./lib/pages').ensureDefaultJoinDate(db);
// 一次性把早前生成的默认排版模板垂直居中（只动与旧模板完全一致的页面）
require('./lib/layout-migrate').migrateDefaultLayouts(db);
// 修订版 16 页：关键词开篇、活动一览两页、部长署名的默认排版迁移
require('./lib/layout-migrate').migrateRevisedLayouts(db);
// 已废弃字段：清理主题排版里残留的占位符元素
require('./lib/layout-migrate').migrateKeywordReasonLayouts(db);
// 按阶段性排版方案调整 13 页默认排版（封面与 timeline 两页不动）
require('./lib/layout-migrate').migrateMockLayouts(db);
// 独立部长署名行下线（落款并入寄语正文）
require('./lib/layout-migrate').migrateMessageSignatureLayouts(db);

module.exports = db;
