#!/usr/bin/env node
// 全员报告巡检（只读）：逐人调用 buildReport，检查页面/背景/排版/资源/内容完整性。
// 用法：docker compose exec -T app node scripts/check-reports.js [--strict] [--student <学号>] [--json] [--verbose]
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const media = require('../lib/media');
const pages = require('../lib/pages');
const report = require('../lib/report');
const themes = require('../lib/themes');
const timeline = require('../lib/timeline');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'report.db');
const ARGS = process.argv.slice(2);
const STRICT = ARGS.includes('--strict');
const VERBOSE = ARGS.includes('--verbose');
const AS_JSON = ARGS.includes('--json');
const studentIndex = ARGS.indexOf('--student');
const ONLY_STUDENT = studentIndex >= 0 ? String(ARGS[studentIndex + 1] || '').trim() : '';

// 与 static/app.js 的 PLACEHOLDER_KEYS 保持同步
const PLACEHOLDER_KEYS = new Set([
  'name', 'department', 'joinDays', 'volunteerHours', 'activityCount', 'partner', 'message',
  'reportYear', 'reportTerm', 'activities', 'activity1Name', 'activity1Date', 'activity1Work',
  'activity2Name', 'activity2Date', 'activity2Work', 'partnerCount', 'partnerLine', 'partnerCaption',
  'keyword', 'storyKicker', 'storyTitle', 'storyDate', 'storyBody', 'storyFooter',
  'defaultJoinDate', 'joinDate',
]);
const UNIFIED_TYPES = new Set(['story', 'timeline']);

const fileCache = new Map();

function urlToFile(url) {
  const clean = String(url || '').split('?')[0];
  if (!clean) return null;
  let decoded = clean;
  try { decoded = decodeURIComponent(clean); } catch {}
  if (decoded.startsWith('/images/') || decoded.startsWith('/music/') || decoded.startsWith('/fonts/')) {
    return path.join(media.STATIC_DIR, decoded);
  }
  return null;
}

function fileExists(url) {
  const file = urlToFile(url);
  if (!file) return true;
  if (!fileCache.has(file)) fileCache.set(file, fs.existsSync(file));
  return fileCache.get(file);
}

function extractPlaceholders(text) {
  const out = [];
  const source = String(text || '');
  const re = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
  let matched;
  while ((matched = re.exec(source))) out.push(matched[1]);
  return out;
}

function main() {
  if (!fs.existsSync(DB_PATH)) throw new Error(`数据库不存在：${DB_PATH}`);
  const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
  const errors = [];
  const warnings = [];
  const push = (level, owner, item, detail) => {
    const entry = { level, owner, item, detail };
    if (level === 'error') errors.push(entry);
    else warnings.push(entry);
  };

  const enabled = pages.enabledPages(db);
  const enabledKeys = new Set(enabled.map(page => page.key));
  const pageByKey = new Map(enabled.map(page => [page.key, page]));
  const activities = timeline.list(db);
  const partCounts = new Map();
  for (const item of activities) {
    const part = Number(item.part) || 1;
    partCounts.set(part, (partCounts.get(part) || 0) + 1);
  }

  // ---------- 全局：页面配置 ----------
  for (const page of enabled) {
    if (!UNIFIED_TYPES.has(page.type)) continue;
    const config = page.config || {};
    if (!String(config.title || '').trim()) {
      push('error', '全局', '页面配置', `${page.key} 标题为空`);
    }
    if (!Array.isArray(config.paragraphs) || config.paragraphs.length === 0) {
      push('warning', '全局', '页面配置', `${page.key} 正文为空`);
    }
    if (page.type === 'timeline') {
      const part = Number(config.part);
      if (!Number.isInteger(part) || part < 1 || part > 99) {
        push('error', '全局', '活动分页', `${page.key} part 非法：${config.part}`);
      } else if (!partCounts.get(part)) {
        push('error', '全局', '活动分页', `${page.key} part ${part} 没有任何活动`);
      }
    }
  }

  // ---------- 全局：活动照片 ----------
  for (const item of activities) {
    const photoUrl = timeline.photoUrl(item.id);
    if (photoUrl && !fileExists(photoUrl)) {
      push('error', '全局', '活动照片', `${item.id} 照片缺失 ${photoUrl}`);
    }
  }

  // ---------- 全局：主题排版（每个主题检查一次） ----------
  const themeRows = db.prepare('SELECT id, name, config FROM themes ORDER BY id').all();
  for (const row of themeRows) {
    let config;
    try { config = JSON.parse(row.config); } catch {
      push('error', '全局', '主题', `${row.id} 配置不是有效 JSON`);
      continue;
    }
    const layout = config.layout || {};
    for (const [pageKey, pageLayout] of Object.entries(layout)) {
      if (!enabledKeys.has(pageKey)) {
        if (VERBOSE) push('warning', '全局', '主题排版', `主题「${row.name}」包含非启用页 ${pageKey}`);
        continue;
      }
      for (const el of (pageLayout && pageLayout.elements) || []) {
        if (el.type === 'image' && el.src && !fileExists(el.src)) {
          push('error', '全局', '排版图片', `主题「${row.name}」${pageKey} 图片缺失 ${el.src}`);
        }
        if (el.type === 'text') {
          for (const key of extractPlaceholders(el.text)) {
            if (!PLACEHOLDER_KEYS.has(key)) {
              push('warning', '全局', '排版占位符', `主题「${row.name}」${pageKey} 未知占位符 {{${key}}}`);
            }
          }
        }
      }
    }
    const fonts = config.fonts || {};
    for (const slot of ['display', 'body']) {
      const ref = fonts[slot];
      if (!ref || ref === 'custom') continue;
      if (!media.hasFontPreset(ref) && !media.hasFontUpload(ref)) {
        push('warning', '全局', '主题字体', `主题「${row.name}」${slot} 字体 ${ref} 不存在`);
      }
    }
  }

  // ---------- 逐成员 ----------
  const studentQuery = ONLY_STUDENT
    ? 'SELECT * FROM students WHERE student_id = ? ORDER BY student_id'
    : 'SELECT * FROM students ORDER BY student_id';
  const students = ONLY_STUDENT
    ? db.prepare(studentQuery).all(ONLY_STUDENT)
    : db.prepare(studentQuery).all();
  if (ONLY_STUDENT && students.length === 0) throw new Error(`找不到成员：${ONLY_STUDENT}`);

  let checked = 0;
  for (const row of students) {
    checked += 1;
    const owner = row.student_id;
    let data;
    try {
      data = report.buildReport(db, row);
    } catch (error) {
      push('error', owner, '报告生成', error.message);
      continue;
    }

    // 隐藏页过滤
    const hidden = data.hiddenPageKeys || [];
    if (row.hidden_pages) {
      let rawHidden = null;
      try { rawHidden = JSON.parse(row.hidden_pages); } catch {}
      if (Array.isArray(rawHidden)) {
        for (const key of rawHidden) {
          if (!enabledKeys.has(key)) push('warning', owner, '隐藏页面', `失效的页面 key：${key}`);
        }
      } else {
        push('warning', owner, '隐藏页面', 'hidden_pages 不是有效 JSON 数组');
      }
    }
    const expected = hidden.length >= enabledKeys.size
      ? enabledKeys.size
      : enabledKeys.size - hidden.length;
    if (data.pages.length !== expected) {
      push('error', owner, '页面数量', `可见页 ${data.pages.length}，期望 ${expected}`);
    }
    const seen = new Set();
    for (const page of data.pages) {
      if (!enabledKeys.has(page.key)) push('error', owner, '页面集合', `非启用页 ${page.key}`);
      if (seen.has(page.key)) push('error', owner, '页面集合', `重复页 ${page.key}`);
      seen.add(page.key);
    }

    // 背景
    const bgDir = media.isSafeSegment(row.bg_dir) ? row.bg_dir : 'default';
    for (const page of data.pages) {
      const url = data.backgrounds[page.key];
      const unified = UNIFIED_TYPES.has(page.type);
      if (!url) {
        if (unified) push('warning', owner, '背景', `${page.key} 无背景图（统一页允许）`);
        else push('error', owner, '背景', `${page.key} 缺少背景图`);
        continue;
      }
      if (!fileExists(url)) {
        push('error', owner, '背景', `${page.key} 背景文件缺失 ${url}`);
        continue;
      }
      if (unified) {
        const file = urlToFile(url);
        if (file && path.basename(path.dirname(file)) !== bgDir) {
          push('error', owner, '背景', `${page.key} 统一页背景不在當前背景套 ${bgDir}`);
        }
      }
    }

    // 排版与附加图槽位
    const layout = (data.theme && data.theme.layout) || {};
    for (const page of data.pages) {
      const pageLayout = layout[page.key];
      if (!pageLayout) continue;
      const extras = (data.extras && data.extras[page.key]) || [];
      for (const el of pageLayout.elements || []) {
        if (el.type === 'extra' && Number(el.slot) > extras.length) {
          push('warning', owner, '附加图槽位', `${page.key} 槽位 ${el.slot} 超出实际 ${extras.length} 张`);
        }
        if (el.type === 'timeline') {
          const part = Number(page.config && page.config.part) || 1;
          if (!data.timelineActivities.some(item => (Number(item.part) || 1) === part)) {
            push('error', owner, '时间轴', `${page.key} part ${part} 无活动`);
          }
        }
        if (el.type === 'text' && el.font && el.font !== 'display' && el.font !== 'body') {
          if (!media.hasFontPreset(el.font) && !media.hasFontUpload(el.font)) {
            push('warning', owner, '排版字体', `${page.key} 字体 ${el.font} 不存在`);
          }
        }
      }
    }

    // 音乐
    if (row.bg_music && !data.music) {
      push('warning', owner, '音乐', `bg_music「${row.bg_music}」未解析到文件`);
    } else if (data.music && !fileExists(data.music)) {
      push('error', owner, '音乐', `音乐文件缺失 ${data.music}`);
    }

    // 内容告警（页面可见但源字段为空）
    const visibleKeys = new Set(data.pages.map(page => page.key));
    if (visibleKeys.has('07-memory-1') && !String(row.activity1_name || '').trim()) {
      push('warning', owner, '内容', '活动回忆①可见但名称为空');
    }
    if (visibleKeys.has('09-memory-2') && !String(row.activity2_name || '').trim()) {
      push('warning', owner, '内容', '活动回忆②可见但名称为空');
    }
    if (visibleKeys.has('15-message') && !String(row.message || '').trim()) {
      push('warning', owner, '内容', '寄语页可见但部长寄语为空');
    }
    if (visibleKeys.has('01-cover') && !String(row.keyword || '').trim()) {
      push('warning', owner, '内容', '封面关键词为空');
    }
    if (String(row.activity1_name || '').trim() && !String(row.activity1_date || '').trim()) {
      push('warning', owner, '内容', '活动一有名称但日期为空');
    }
    if (String(row.activity2_name || '').trim() && !String(row.activity2_date || '').trim()) {
      push('warning', owner, '内容', '活动二有名称但日期为空');
    }
  }

  db.close();

  if (AS_JSON) {
    console.log(JSON.stringify({
      checked,
      errors: errors.length,
      warnings: warnings.length,
      errorItems: errors,
      warningItems: warnings,
    }, null, 2));
  } else {
    console.log(`报告巡检：检查 ${checked} 人，错误 ${errors.length}，告警 ${warnings.length}`);
    for (const entry of errors) console.log(`[错误] ${entry.owner} · ${entry.item} · ${entry.detail}`);
    for (const entry of warnings) console.log(`[告警] ${entry.owner} · ${entry.item} · ${entry.detail}`);
    if (errors.length === 0 && warnings.length === 0) console.log('全部通过');
  }

  const failed = errors.length > 0 || (STRICT && warnings.length > 0);
  process.exit(failed ? 1 : 0);
}

try {
  main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(2);
}
