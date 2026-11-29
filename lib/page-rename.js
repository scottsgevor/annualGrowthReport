// 页面 key 改名：key 同时绑定共享图/成员图/附加图目录与主题 pages/layout。
// 改名时一并搬迁这些引用，避免只改 pages 表后照片和排版全部失效。
const fs = require('fs');
const path = require('path');
const media = require('./media');
const records = require('./student-records');

const PAGE_KEY_RE = /^[A-Za-z0-9_-]{1,40}$/;
const IMAGE_DIR_SKIP = new Set(['decor', 'extras']);
let busy = false;

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function isDirectory(target) {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

function isSymlink(target) {
  try {
    return fs.lstatSync(target).isSymbolicLink();
  } catch {
    return false;
  }
}

function imageDirs() {
  const root = media.mediaRoot('image').root;
  if (!isDirectory(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !entry.name.startsWith('.') && !IMAGE_DIR_SKIP.has(entry.name))
    .map(entry => entry.name)
    .filter(name => !isSymlink(path.join(root, name)));
}

function extraStudentDirs() {
  const root = path.join(media.mediaRoot('image').root, 'extras');
  if (!isDirectory(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
    .map(entry => entry.name)
    .filter(name => !isSymlink(path.join(root, 'extras', name)));
}

function collectFileMoves(mapping) {
  const imagesRoot = media.mediaRoot('image').root;
  const extrasRoot = path.join(imagesRoot, 'extras');
  const moves = [];
  const conflicts = [];
  const dirs = imageDirs();
  const students = extraStudentDirs();

  for (const [oldKey, newKey] of mapping) {
    for (const ext of media.IMAGE_EXTENSIONS) {
      const from = path.join(imagesRoot, `${oldKey}${ext}`);
      const to = path.join(imagesRoot, `${newKey}${ext}`);
      if (!fs.existsSync(from)) continue;
      if (fs.existsSync(to)) conflicts.push(`images/${newKey}${ext}`);
      else moves.push({ from, to });
    }
    for (const dir of dirs) {
      for (const ext of media.IMAGE_EXTENSIONS) {
        const from = path.join(imagesRoot, dir, `${oldKey}${ext}`);
        const to = path.join(imagesRoot, dir, `${newKey}${ext}`);
        if (!fs.existsSync(from)) continue;
        if (fs.existsSync(to)) conflicts.push(`images/${dir}/${newKey}${ext}`);
        else moves.push({ from, to });
      }
    }
    for (const studentId of students) {
      const from = path.join(extrasRoot, studentId, oldKey);
      const to = path.join(extrasRoot, studentId, newKey);
      if (!isDirectory(from)) continue;
      if (fs.existsSync(to)) conflicts.push(`images/extras/${studentId}/${newKey}/`);
      else moves.push({ from, to });
    }
  }
  return { moves, conflicts };
}

function normalizeMapping(mapping) {
  const pairs = Array.isArray(mapping)
    ? mapping
    : Object.entries(mapping || {});
  const result = [];
  const oldKeys = new Set();
  const newKeys = new Set();
  for (const [oldKey, newKey] of pairs) {
    const oldValue = String(oldKey || '').trim();
    const newValue = String(newKey || '').trim();
    if (!PAGE_KEY_RE.test(oldValue) || !PAGE_KEY_RE.test(newValue)) {
      throw fail(400, '页面 key 只能包含字母、数字、下划线和短横线（1–40 位）');
    }
    if (oldValue === newValue) continue;
    if (oldKeys.has(oldValue) || newKeys.has(newValue)) throw fail(400, '页面 key 改名映射有重复');
    if (Object.values(media.BACKGROUND_ALIASES).flat().includes(newValue)) {
      throw fail(400, `key ${newValue} 是旧版背景别名，不能用作新 key`);
    }
    oldKeys.add(oldValue);
    newKeys.add(newValue);
    result.push([oldValue, newValue]);
  }
  for (const [, newKey] of result) {
    if (oldKeys.has(newKey)) throw fail(400, '批量改名不能使用另一个待改名的旧 key');
  }
  return result;
}

function preflight(db, pairs) {
  if (pairs.length === 0) return { moves: [] };
  const pages = db.prepare('SELECT key FROM pages').all().map(row => row.key);
  const pageSet = new Set(pages);
  const oldSet = new Set(pairs.map(([oldKey]) => oldKey));
  for (const [oldKey, newKey] of pairs) {
    if (!pageSet.has(oldKey)) throw fail(404, `页面 ${oldKey} 不存在`);
    if (pageSet.has(newKey) && !oldSet.has(newKey)) throw fail(409, `页面 key ${newKey} 已被占用`);
  }

  const themeRows = db.prepare('SELECT id, config FROM themes').all();
  const themeConflicts = [];
  for (const row of themeRows) {
    let config;
    try {
      config = JSON.parse(row.config);
    } catch {
      continue;
    }
    for (const [oldKey, newKey] of pairs) {
      for (const section of ['pages', 'layout']) {
        if (config && config[section] && config[section][newKey] !== undefined) {
          themeConflicts.push(`主题 ${row.id} 的 ${section}.${newKey}`);
        }
      }
    }
  }
  if (themeConflicts.length > 0) {
    throw fail(409, `目标 key 在主题配置里已存在：${[...new Set(themeConflicts)].slice(0, 5).join('、')}`);
  }

  const { moves, conflicts } = collectFileMoves(pairs);
  if (conflicts.length > 0) {
    throw fail(409, `目标文件已存在：${[...new Set(conflicts)].slice(0, 5).join('、')}`);
  }
  return { moves, themeRows };
}

function restoreMoves(moves) {
  for (const item of [...moves].reverse()) {
    try {
      if (fs.existsSync(item.to) && !fs.existsSync(item.from)) fs.renameSync(item.to, item.from);
    } catch {
      // 回滚失败时保留现场，由调用方记录
    }
  }
}

function renamePageKeys(db, mapping) {
  if (busy) throw fail(409, '另一个页面改名操作正在进行');
  busy = true;
  try {
    const pairs = normalizeMapping(mapping);
    if (pairs.length === 0) return { renamed: 0 };
    const { moves, themeRows } = preflight(db, pairs);
    const applied = [];
    try {
      for (const item of moves) {
        fs.renameSync(item.from, item.to);
        applied.push(item);
      }

      const updatePage = db.prepare('UPDATE pages SET key = ? WHERE key = ?');
      const updateTheme = db.prepare("UPDATE themes SET config = ?, updated_at = datetime('now') WHERE id = ?");
      db.transaction(() => {
        for (const row of themeRows) {
          let config;
          try {
            config = JSON.parse(row.config);
          } catch {
            continue;
          }
          let changed = false;
          for (const [oldKey, newKey] of pairs) {
            for (const section of ['pages', 'layout']) {
              if (!config || !config[section] || config[section][oldKey] === undefined) continue;
              config[section][newKey] = config[section][oldKey];
              delete config[section][oldKey];
              changed = true;
            }
          }
          if (changed) updateTheme.run(JSON.stringify(config), row.id);
        }
        for (const [oldKey, newKey] of pairs) updatePage.run(newKey, oldKey);
        records.renameHiddenPageKeys(db, pairs);
      })();
      return { renamed: pairs.length, files: applied.length };
    } catch (error) {
      restoreMoves(applied);
      throw error;
    }
  } finally {
    busy = false;
  }
}

function renamePageKey(db, oldKey, newKey) {
  return renamePageKeys(db, [[oldKey, newKey]]);
}

function currentBusy() {
  return busy;
}

module.exports = { PAGE_KEY_RE, renamePageKey, renamePageKeys, currentBusy };