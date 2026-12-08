// 年度归档：把名单、成员照片/音乐、活动总览、主题/页面/设置与共享素材打包成 zip。
// v2 除 admins（凭据）外全量归档：themes、pages、settings、images/default、images/decor、fonts/custom。
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const yazl = require('yazl');
const yauzl = require('yauzl');
const media = require('./media');
const records = require('./student-records');
const pages = require('./pages');
const timeline = require('./timeline');
const themes = require('./themes');

const ARCHIVE_DIR = process.env.ARCHIVE_DIR || path.join(__dirname, '..', 'archives');
const TMP_DIR = path.join(ARCHIVE_DIR, 'tmp');
const FORMAT = 'annual-report-archive';
const VERSION = 2;
const SUPPORTED_VERSIONS = new Set([1, 2]);

const MAX_UPLOAD_BYTES = 2 * 1024 ** 3;
const MAX_TOTAL_BYTES = 6 * 1024 ** 3;
const MAX_ENTRY_BYTES = 100 * 1024 ** 2;
const MAX_ENTRIES = 50000;
const MAX_ROSTER_ROWS = 10000;
const MAX_ACTIVITIES = 500;
const MAX_THEMES = 200;
const MAX_PAGES = 500;
const MAX_SETTINGS = 500;
const MAX_CONFIG_BYTES = 16 * 1024 * 1024;
const TOKEN_TTL_MS = 30 * 60 * 1000;
const STALE_MS = 24 * 60 * 60 * 1000;

const ACTIVITIES_JSON = 'timeline/activities.json';
const ACTIVITY_PHOTO = /^[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i;
const ACTIVITY_ID = /^[A-Za-z0-9_-]{1,40}$/;

const CONFIG_THEMES = 'config/themes.json';
const CONFIG_PAGES = 'config/pages.json';
const CONFIG_SETTINGS = 'config/settings.json';
const CONFIG_PATHS = [CONFIG_THEMES, CONFIG_PAGES, CONFIG_SETTINGS];
const FONTS_PREFIX = 'media/fonts/';
const FONT_INDEX = 'index.json';
// 只恢复业务设置；pages_* / layout_* / timeline_activities_seeded_v1 等迁移标记保持现状
const SETTINGS_RESTORE_KEYS = [
  'report_year', 'report_season', 'report_term',
  'default_join_date', 'login_preface', 'login_style', 'loader_style',
];

const IMAGE_DIR_EXCLUDE = new Set(['decor', 'extras', 'activities']);
const MEDIA_PREFIXES = ['media/images/', 'media/music/', FONTS_PREFIX];

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function ensureDirs() {
  fs.mkdirSync(ARCHIVE_DIR, { recursive: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });
}

const SEASONS = new Set(['spring', 'fall']);

function isValidYear(year) {
  return /^\d{4}$/.test(String(year)) && Number(year) >= 2000 && Number(year) <= 2100;
}

function isValidSeason(season) {
  return SEASONS.has(String(season || ''));
}

function termKeyFor(year, season) {
  return `${year}-${season}`;
}

function parseTermKey(key) {
  const matched = /^(\d{4})-(spring|fall)$/.exec(String(key || ''));
  if (!matched || !isValidYear(matched[1])) return null;
  return { year: matched[1], season: matched[2], key: `${matched[1]}-${matched[2]}` };
}

function archiveFile(termKey) {
  return path.join(ARCHIVE_DIR, `${termKey}.zip`);
}

function sidecarFile(termKey) {
  return path.join(ARCHIVE_DIR, `${termKey}.json`);
}

function exists(target) {
  try {
    fs.lstatSync(target);
    return true;
  } catch {
    return false;
  }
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

function safeJoin(root, relative) {
  const target = path.resolve(root, relative);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw fail(400, '归档包包含非法路径');
  }
  return target;
}

/* ---------- 成员媒体清单 ---------- */

function fileList(dir, extensions) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    if (!extensions.includes(path.extname(entry.name).toLowerCase())) continue;
    if (!media.isSafeFileName(entry.name, extensions)) continue;
    const absolute = path.join(dir, entry.name);
    out.push({ name: entry.name, abs: absolute, size: fs.statSync(absolute).size });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

// 成员图目录 = 学号目录 + 显式 bg_dir；背景套只有被指派后才算成员目录
function memberMediaDirs(db) {
  const dirs = new Set();
  for (const row of db.prepare('SELECT student_id, bg_dir FROM students').all()) {
    dirs.add(row.student_id);
    // default 是共享默认套，永远不进成员照片的清空/归档
    if (row.bg_dir && row.bg_dir !== 'default') dirs.add(row.bg_dir);
  }
  return dirs;
}

// 成员照片 = images 下一级成员目录（排除 decor/extras/activities 与背景套）+ images/extras 整棵树
// 成员音乐 = music 根目录的全部音频文件
function listMemberMedia(db) {
  if (!db) throw new Error('listMemberMedia 需要数据库连接');
  const memberDirs = memberMediaDirs(db);
  const imagesRoot = media.mediaRoot('image').root;
  const musicRoot = media.mediaRoot('music').root;
  const imageDirs = [];
  const extras = [];
  const music = [];
  let imageFiles = 0;
  let imageBytes = 0;
  let extraFiles = 0;
  let extraBytes = 0;
  let musicFiles = 0;
  let musicBytes = 0;

  if (isDirectory(imagesRoot)) {
    for (const entry of fs.readdirSync(imagesRoot, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || IMAGE_DIR_EXCLUDE.has(entry.name)) continue;
      if (!entry.isDirectory() || !memberDirs.has(entry.name)) continue;
      const dirAbs = path.join(imagesRoot, entry.name);
      if (isSymlink(dirAbs)) continue;
      const files = fileList(dirAbs, media.IMAGE_EXTENSIONS);
      if (files.length === 0) continue;
      imageDirs.push({ dir: entry.name, files });
      imageFiles += files.length;
      imageBytes += files.reduce((sum, file) => sum + file.size, 0);
    }

    const extrasRoot = path.join(imagesRoot, 'extras');
    if (isDirectory(extrasRoot)) {
      for (const studentEntry of fs.readdirSync(extrasRoot, { withFileTypes: true })) {
        if (!studentEntry.isDirectory() || studentEntry.name.startsWith('.')) continue;
        if (!media.isSafeSegment(studentEntry.name)) continue;
        const studentDir = path.join(extrasRoot, studentEntry.name);
        if (isSymlink(studentDir)) continue;
        for (const pageEntry of fs.readdirSync(studentDir, { withFileTypes: true })) {
          if (!pageEntry.isDirectory() || pageEntry.name.startsWith('.')) continue;
          if (!media.isSafeSegment(pageEntry.name)) continue;
          const pageDir = path.join(studentDir, pageEntry.name);
          if (isSymlink(pageDir)) continue;
          const files = fileList(pageDir, media.IMAGE_EXTENSIONS);
          if (files.length === 0) continue;
          extras.push({ studentId: studentEntry.name, pageKey: pageEntry.name, files });
          extraFiles += files.length;
          extraBytes += files.reduce((sum, file) => sum + file.size, 0);
        }
      }
    }
  }

  if (isDirectory(musicRoot)) {
    for (const file of fileList(musicRoot, media.AUDIO_EXTENSIONS)) {
      music.push(file);
      musicFiles += 1;
      musicBytes += file.size;
    }
  }

  return {
    imageDirs,
    extras,
    music,
    totals: {
      imageDirs: imageDirs.length,
      extraStudents: new Set(extras.map(group => group.studentId)).size,
      extraDirs: extras.length,
      imageFiles,
      imageBytes,
      extraFiles,
      extraBytes,
      musicFiles,
      musicBytes,
      files: imageFiles + extraFiles + musicFiles,
      bytes: imageBytes + extraBytes + musicBytes,
    },
  };
}

// 归档照片：images 根下全部非系统目录（含未指派背景套与已删成员的孤儿目录）
function listArchiveImageDirs(db) {
  const memberDirs = memberMediaDirs(db);
  const imagesRoot = media.mediaRoot('image').root;
  const out = [];
  if (!isDirectory(imagesRoot)) return out;
  for (const entry of fs.readdirSync(imagesRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    if (entry.name === 'default' || IMAGE_DIR_EXCLUDE.has(entry.name)) continue;
    if (!media.isSafeSegment(entry.name)) continue;
    const dirAbs = path.join(imagesRoot, entry.name);
    if (isSymlink(dirAbs)) continue;
    const files = fileList(dirAbs, media.IMAGE_EXTENSIONS);
    if (files.length === 0) continue;
    out.push({ dir: entry.name, files, assigned: memberDirs.has(entry.name) });
  }
  return out.sort((a, b) => a.dir.localeCompare(b.dir, 'zh-CN'));
}

// 归档清单用：照片收全部非系统目录，静默兼容清空/批量媒体的成员范围
function listMediaForArchive(db) {
  const inventory = listMemberMedia(db);
  const imageDirs = listArchiveImageDirs(db);
  const imageFiles = imageDirs.reduce((sum, group) => sum + group.files.length, 0);
  const imageBytes = imageDirs.reduce(
    (sum, group) => sum + group.files.reduce((total, file) => total + file.size, 0), 0
  );
  return {
    ...inventory,
    imageDirs,
    totals: {
      ...inventory.totals,
      imageDirs: imageDirs.length,
      imageFiles,
      imageBytes,
      files: imageFiles + inventory.totals.extraFiles + inventory.totals.musicFiles,
      bytes: imageBytes + inventory.totals.extraBytes + inventory.totals.musicBytes,
    },
  };
}

// 活动总览照片：images/activities 下的全部图片，独立于成员照片
function listTimelineMedia() {  const root = timeline.photoDir();
  const files = isDirectory(root) ? fileList(root, media.IMAGE_EXTENSIONS) : [];
  return {
    files,
    totals: {
      files: files.length,
      bytes: files.reduce((sum, file) => sum + file.size, 0),
    },
  };
}

// 只清空成员照片/音乐；共享图、decor、字体、主题、页面、活动总览照片都不动
function purgeMemberMedia(db, { photos = false, music = false, dryRun = false } = {}) {
  const inventory = listMemberMedia(db);
  const imagesRoot = media.mediaRoot('image').root;
  const extrasRoot = path.join(imagesRoot, 'extras');
  const musicRoot = media.mediaRoot('music').root;

  const photoSummary = {
    dirs: inventory.imageDirs.length,
    extraStudents: new Set(inventory.extras.map(group => group.studentId)).size,
    files: inventory.totals.imageFiles + inventory.totals.extraFiles,
    bytes: inventory.totals.imageBytes + inventory.totals.extraBytes,
    sample: [
      ...inventory.imageDirs.slice(0, 10).map(item => `images/${item.dir}/`),
      ...[...new Set(inventory.extras.map(group => group.studentId))]
        .slice(0, 10)
        .map(studentId => `images/extras/${studentId}/`),
    ],
  };
  const musicSummary = {
    files: inventory.music.length,
    bytes: inventory.totals.musicBytes,
    sample: inventory.music.slice(0, 20).map(item => item.name),
  };

  if (dryRun) return { dryRun: true, photos: photoSummary, music: musicSummary };

  if (photos) {
    for (const item of inventory.imageDirs) {
      fs.rmSync(path.join(imagesRoot, item.dir), { recursive: true, force: true });
    }
    for (const studentId of new Set(inventory.extras.map(group => group.studentId))) {
      fs.rmSync(path.join(extrasRoot, studentId), { recursive: true, force: true });
    }
  }
  if (music) {
    for (const file of inventory.music) {
      try {
        fs.unlinkSync(file.abs);
      } catch {
        // 文件可能被并发删除，忽略
      }
    }
  }
  return { dryRun: false, photos: photoSummary, music: musicSummary };
}

/* ---------- 生成归档 ---------- */

function readReportMeta(db) {
  return {
    reportYear: pages.getSetting(db, 'report_year', String(new Date().getFullYear())),
    reportSeason: pages.normalizeSeason(pages.getSetting(db, 'report_season', '')) || pages.defaultReportSeason(),
    pageKeys: pages.enabledPages(db).map(page => page.key),
  };
}

function serializeJson(value) {
  return Buffer.from(JSON.stringify(value, null, 2), 'utf8');
}

function readSiteConfig(db) {
  return {
    themes: db.prepare('SELECT id, name, config, is_default, created_at, updated_at FROM themes ORDER BY id').all(),
    pages: db.prepare('SELECT key, type, title, position, enabled, config, created_at FROM pages ORDER BY position, key').all(),
    settings: db.prepare('SELECT key, value FROM settings ORDER BY key').all(),
  };
}

// 共享素材：default 套 + decor + 字体库（含 index.json，FONT_EXTENSIONS 不会收它）
function listSharedMedia() {
  const imagesRoot = media.mediaRoot('image').root;
  const fontsRoot = media.mediaRoot('font').root;
  const imageList = dir => (isDirectory(dir) ? fileList(dir, media.IMAGE_EXTENSIONS) : []);
  const defaultSet = imageList(path.join(imagesRoot, 'default'));
  const decor = imageList(path.join(imagesRoot, 'decor'));
  const fonts = isDirectory(fontsRoot) ? fileList(fontsRoot, media.FONT_EXTENSIONS) : [];
  const indexAbs = path.join(fontsRoot, FONT_INDEX);
  const fontIndex = exists(indexAbs)
    ? { abs: indexAbs, size: fs.statSync(indexAbs).size, content: null }
    : { abs: null, size: 2, content: Buffer.from('[]', 'utf8') };
  const sharedBytes = [...defaultSet, ...decor, ...fonts].reduce((sum, file) => sum + file.size, 0)
    + fontIndex.size;
  return {
    defaultSet,
    decor,
    fonts,
    fontIndex,
    totals: {
      defaultSetFiles: defaultSet.length,
      decorFiles: decor.length,
      fontFiles: fonts.length,
      sharedBytes,
    },
  };
}

function buildManifest({
  year, season, rosterRows, inventory, pageKeys,
  timelineRows = [], timelineMedia = { files: [] }, siteConfig, sharedMedia,
}) {
  const rosterIds = new Set(rosterRows.map(row => row.student_id));
  const files = [
    { path: 'roster/students.json', kind: 'roster', size: 0 },
    { path: 'roster/students.xlsx', kind: 'roster', size: 0 },
    { path: ACTIVITIES_JSON, kind: 'activities', size: 0 },
    { path: CONFIG_THEMES, kind: 'config', size: 0 },
    { path: CONFIG_PAGES, kind: 'config', size: 0 },
    { path: CONFIG_SETTINGS, kind: 'config', size: 0 },
  ];
  let imageFiles = 0;
  let imageBytes = 0;
  let extraFiles = 0;
  let extraBytes = 0;
  let musicFiles = 0;
  let musicBytes = 0;
  let activityFiles = 0;
  let activityBytes = 0;

  for (const group of inventory.imageDirs) {
    for (const file of group.files) {
      files.push({
        path: `media/images/${group.dir}/${file.name}`,
        kind: 'image',
        size: file.size,
        orphan: group.assigned === false,
      });
      imageFiles += 1;
      imageBytes += file.size;
    }
  }
  for (const group of inventory.extras) {
    for (const file of group.files) {
      files.push({
        path: `media/images/extras/${group.studentId}/${group.pageKey}/${file.name}`,
        kind: 'extra',
        size: file.size,
        orphan: !rosterIds.has(group.studentId),
      });
      extraFiles += 1;
      extraBytes += file.size;
    }
  }
  for (const file of inventory.music) {
    files.push({ path: `media/music/${file.name}`, kind: 'music', size: file.size });
    musicFiles += 1;
    musicBytes += file.size;
  }
  for (const file of timelineMedia.files) {
    files.push({ path: `media/images/activities/${file.name}`, kind: 'activity', size: file.size });
    activityFiles += 1;
    activityBytes += file.size;
  }
  for (const file of sharedMedia.defaultSet) {
    files.push({ path: `media/images/default/${file.name}`, kind: 'defaultSet', size: file.size });
  }
  for (const file of sharedMedia.decor) {
    files.push({ path: `media/images/decor/${file.name}`, kind: 'decor', size: file.size });
  }
  for (const file of sharedMedia.fonts) {
    files.push({ path: `${FONTS_PREFIX}${file.name}`, kind: 'font', size: file.size });
  }
  files.push({ path: `${FONTS_PREFIX}${FONT_INDEX}`, kind: 'font', size: sharedMedia.fontIndex.size });

  const sharedFiles = sharedMedia.totals.defaultSetFiles + sharedMedia.totals.decorFiles
    + sharedMedia.totals.fontFiles + 1;

  return {
    format: FORMAT,
    version: VERSION,
    hasSiteConfig: true,
    year,
    season,
    createdAt: new Date().toISOString(),
    reportYear: year,
    reportSeason: season,
    reportTerm: pages.reportTermFor(year, season),
    pageKeys,
    counts: {
      students: rosterRows.length,
      themes: siteConfig.themes.length,
      pages: siteConfig.pages.length,
      settings: siteConfig.settings.length,
      imageDirs: inventory.totals.imageDirs,
      unassignedDirs: inventory.imageDirs.filter(group => group.assigned === false).length,
      extraStudents: inventory.totals.extraStudents,
      imageFiles,
      imageBytes,
      extraFiles,
      extraBytes,
      musicFiles,
      musicBytes,
      activities: Array.isArray(timelineRows) ? timelineRows.length : 0,
      activityFiles,
      activityBytes,
      defaultSetFiles: sharedMedia.totals.defaultSetFiles,
      decorFiles: sharedMedia.totals.decorFiles,
      fontFiles: sharedMedia.totals.fontFiles,
      sharedBytes: sharedMedia.totals.sharedBytes,
      files: imageFiles + extraFiles + musicFiles + activityFiles + sharedFiles,
      bytes: imageBytes + extraBytes + musicBytes + activityBytes + sharedMedia.totals.sharedBytes,
    },
    files,
  };
}

function writeZip(target, {
  manifest, rosterRows, inventory,
  timelineRows = [], timelineMedia = { files: [] }, siteConfig, sharedMedia,
}) {
  return new Promise((resolve, reject) => {
    const zip = new yazl.ZipFile();
    const output = fs.createWriteStream(target);
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve();
    };

    zip.outputStream.on('error', finish);
    output.on('error', finish);
    output.on('close', () => finish());

    zip.outputStream.pipe(output);
    zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'), 'manifest.json');
    zip.addBuffer(Buffer.from(JSON.stringify(rosterRows, null, 2), 'utf8'), 'roster/students.json');
    zip.addBuffer(records.exportBuffer(rosterRows), 'roster/students.xlsx');
    zip.addBuffer(Buffer.from(JSON.stringify(timelineRows, null, 2), 'utf8'), ACTIVITIES_JSON);
    zip.addBuffer(serializeJson(siteConfig.themes), CONFIG_THEMES);
    zip.addBuffer(serializeJson(siteConfig.pages), CONFIG_PAGES);
    zip.addBuffer(serializeJson(siteConfig.settings), CONFIG_SETTINGS);

    for (const group of inventory.imageDirs) {
      for (const file of group.files) {
        zip.addFile(file.abs, `media/images/${group.dir}/${file.name}`, { compress: false });
      }
    }
    for (const group of inventory.extras) {
      for (const file of group.files) {
        zip.addFile(file.abs, `media/images/extras/${group.studentId}/${group.pageKey}/${file.name}`, { compress: false });
      }
    }
    for (const file of inventory.music) {
      zip.addFile(file.abs, `media/music/${file.name}`, { compress: false });
    }
    for (const file of timelineMedia.files) {
      zip.addFile(file.abs, `media/images/activities/${file.name}`, { compress: false });
    }
    for (const file of sharedMedia.defaultSet) {
      zip.addFile(file.abs, `media/images/default/${file.name}`, { compress: false });
    }
    for (const file of sharedMedia.decor) {
      zip.addFile(file.abs, `media/images/decor/${file.name}`, { compress: false });
    }
    for (const file of sharedMedia.fonts) {
      zip.addFile(file.abs, `${FONTS_PREFIX}${file.name}`, { compress: false });
    }
    if (sharedMedia.fontIndex.abs) {
      zip.addFile(sharedMedia.fontIndex.abs, `${FONTS_PREFIX}${FONT_INDEX}`, { compress: false });
    } else {
      zip.addBuffer(sharedMedia.fontIndex.content, `${FONTS_PREFIX}${FONT_INDEX}`, { compress: false });
    }
    zip.end();
  });
}

function checkSpace(requiredBytes, dir = ARCHIVE_DIR) {
  try {
    const stats = fs.statfsSync(dir);
    const free = stats.bavail * stats.bsize;
    // zip 基本不压缩媒体，按 1.05 倍预留
    if (requiredBytes > 0 && free < requiredBytes * 1.05) {
      throw fail(409, '磁盘剩余空间不足，请先清理旧快照或临时文件');
    }
  } catch (error) {
    if (error.status) throw error;
    // statfs 不可用时跳过空间检查
  }
}

async function createArchive(db, { year, season, overwrite = false } = {}) {
  ensureDirs();
  const normalizedYear = String(year || '').trim();
  const normalizedSeason = String(season || '').trim();
  if (!isValidYear(normalizedYear)) throw fail(400, '年份需为 2000–2100 的四位数字');
  if (!isValidSeason(normalizedSeason)) throw fail(400, '学期只能是春季或秋季');
  const key = termKeyFor(normalizedYear, normalizedSeason);
  if (!overwrite && (exists(archiveFile(key)) || exists(sidecarFile(key)))) {
    throw fail(409, `${pages.reportTermFor(normalizedYear, normalizedSeason)}的归档已存在，确认后才会覆盖`);
  }

  const rosterRows = db.prepare('SELECT * FROM students ORDER BY student_id').all();
  if (rosterRows.length > MAX_ROSTER_ROWS) throw fail(400, `名单超过 ${MAX_ROSTER_ROWS} 人，请拆分后再归档`);

  // 根级散图既不属于任何背景套，也没有可还原的目录，归档会静默丢失，直接拦下
  const imagesRoot = media.mediaRoot('image').root;
  if (isDirectory(imagesRoot)) {
    const stray = fs.readdirSync(imagesRoot, { withFileTypes: true }).filter(entry =>
      entry.isFile() && !entry.name.startsWith('.')
      && media.isSafeFileName(entry.name, media.IMAGE_EXTENSIONS));
    if (stray.length > 0) {
      throw fail(400, `images 根目录还有 ${stray.length} 个散落图片（如 ${stray[0].name}），请先归入背景套或 default 套再归档`);
    }
  }

  const inventory = listMediaForArchive(db);
  const timelineRows = timeline.archiveRows(db);
  const timelineMedia = listTimelineMedia();
  const siteConfig = readSiteConfig(db);
  if (siteConfig.themes.length > MAX_THEMES) throw fail(400, `主题超过 ${MAX_THEMES} 个，无法归档`);
  if (siteConfig.pages.length > MAX_PAGES) throw fail(400, `页面超过 ${MAX_PAGES} 个，无法归档`);
  if (siteConfig.settings.length > MAX_SETTINGS) throw fail(400, `设置超过 ${MAX_SETTINGS} 项，无法归档`);
  const sharedMedia = listSharedMedia();
  const configBytes = serializeJson(siteConfig.themes).length
    + serializeJson(siteConfig.pages).length
    + serializeJson(siteConfig.settings).length;
  checkSpace(inventory.totals.bytes + timelineMedia.totals.bytes + sharedMedia.totals.sharedBytes + configBytes);
  const { pageKeys } = readReportMeta(db);
  const manifest = buildManifest({
    year: normalizedYear,
    season: normalizedSeason,
    rosterRows,
    inventory,
    pageKeys,
    timelineRows,
    timelineMedia,
    siteConfig,
    sharedMedia,
  });
  manifest.files[0].size = Buffer.byteLength(JSON.stringify(rosterRows, null, 2));
  manifest.files[1].size = records.exportBuffer(rosterRows).length;
  const activitiesEntry = manifest.files.find(file => file.path === ACTIVITIES_JSON);
  if (activitiesEntry) activitiesEntry.size = Buffer.byteLength(JSON.stringify(timelineRows, null, 2));
  const configSizes = {
    [CONFIG_THEMES]: serializeJson(siteConfig.themes).length,
    [CONFIG_PAGES]: serializeJson(siteConfig.pages).length,
    [CONFIG_SETTINGS]: serializeJson(siteConfig.settings).length,
  };
  for (const file of manifest.files) {
    if (configSizes[file.path] !== undefined) file.size = configSizes[file.path];
  }

  const part = path.join(TMP_DIR, `${key}.${process.pid}.${Date.now()}.part`);
  try {
    await writeZip(part, {
      manifest, rosterRows, inventory, timelineRows, timelineMedia, siteConfig, sharedMedia,
    });
    fs.renameSync(part, archiveFile(key));
    const side = path.join(TMP_DIR, `${key}.${process.pid}.json`);
    fs.writeFileSync(side, JSON.stringify(manifest));
    fs.renameSync(side, sidecarFile(key));
  } catch (error) {
    try { fs.rmSync(part, { force: true }); } catch {}
    throw error;
  }

  return {
    key,
    year: normalizedYear,
    season: normalizedSeason,
    reportTerm: pages.reportTermFor(normalizedYear, normalizedSeason),
    size: fs.statSync(archiveFile(key)).size,
    counts: manifest.counts,
    createdAt: manifest.createdAt,
  };
}

function listArchives() {
  ensureDirs();
  const items = [];
  for (const name of fs.readdirSync(ARCHIVE_DIR)) {
    const match = /^(\d{4})-(spring|fall)\.json$/.exec(name);
    if (!match) continue;
    const key = `${match[1]}-${match[2]}`;
    const zip = archiveFile(key);
    if (!exists(zip)) continue;
    let manifest = {};
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(ARCHIVE_DIR, name), 'utf8'));
    } catch {
      manifest = {};
    }
    items.push({
      key,
      year: match[1],
      season: match[2],
      version: Number(manifest.version) || 1,
      reportTerm: manifest.reportTerm || pages.reportTermFor(match[1], match[2]),
      createdAt: manifest.createdAt || fs.statSync(zip).mtime.toISOString(),
      counts: manifest.counts || {},
      size: fs.statSync(zip).size,
    });
  }
  return items.sort((a, b) => b.key.localeCompare(a.key));
}

function deleteArchive(key) {
  const term = parseTermKey(key);
  if (!term) throw fail(400, '归档学期不合法');
  const zip = archiveFile(term.key);
  const side = sidecarFile(term.key);
  if (!exists(zip) && !exists(side)) throw fail(404, '归档不存在');
  if (exists(zip)) fs.rmSync(zip, { force: true });
  if (exists(side)) fs.rmSync(side, { force: true });
  return { key: term.key, year: term.year, season: term.season };
}

// 上传的临时包在恢复成功后可直接落成正式快照
function saveArchiveFile(zipPath, manifest, { overwrite = false } = {}) {
  ensureDirs();
  const year = String(manifest.year);
  const season = String(manifest.season || '');
  if (!isValidYear(year)) throw fail(400, '归档包年份不合法');
  if (!isValidSeason(season)) throw fail(400, '归档包学期不合法');
  const key = termKeyFor(year, season);
  if (!overwrite && (exists(archiveFile(key)) || exists(sidecarFile(key)))) {
    throw fail(409, `${pages.reportTermFor(year, season)}的归档已存在，确认后才会覆盖`);
  }
  if (path.resolve(zipPath) !== path.resolve(archiveFile(key))) {
    fs.renameSync(zipPath, archiveFile(key));
  }
  const side = path.join(TMP_DIR, `${key}.${process.pid}.json`);
  fs.writeFileSync(side, JSON.stringify(manifest));
  fs.renameSync(side, sidecarFile(key));
  return { key, year, season, size: fs.statSync(archiveFile(key)).size };
}

/* ---------- 读取 / 校验 zip ---------- */

function openZip(zipPath) {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true, decodeStrings: true, validateEntrySizes: true }, (error, zip) => {
      if (error) {
        console.error('[archives] 打开归档包失败：', error.message);
        reject(fail(400, '无法读取归档包，文件可能已损坏'));
      } else {
        resolve(zip);
      }
    });
  });
}

function validateEntryName(name) {
  if (!name || name.includes('\\') || name.includes('\0')) throw fail(400, '归档包包含非法文件名');
  if (name.startsWith('/') || name.endsWith('/')) throw fail(400, '归档包包含非法路径');
  const segments = name.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..')) {
    throw fail(400, '归档包包含非法路径');
  }
  if (name === 'manifest.json' || name === 'roster/students.json' || name === 'roster/students.xlsx') return;
  if (name === ACTIVITIES_JSON) return;
  if (CONFIG_PATHS.includes(name)) return;
  if (!MEDIA_PREFIXES.some(prefix => name.startsWith(prefix))) throw fail(400, `归档包包含未知文件：${name}`);

  if (name.startsWith('media/images/')) {
    const rest = segments.slice(2); // 去掉 media/images
    const fileName = rest[rest.length - 1];
    if (!media.isSafeFileName(fileName, media.IMAGE_EXTENSIONS)) {
      throw fail(400, `归档包包含不支持的图片：${name}`);
    }
    if (rest.length === 2) {
      // default / decor 是共享素材目录，也是合法一级目录
      if (!media.isSafeSegment(rest[0]) || rest[0] === 'extras') {
        throw fail(400, `归档包目录名不合法：${name}`);
      }
    } else if (rest.length === 4 && rest[0] === 'extras') {
      if (!media.isSafeSegment(rest[1]) || !media.isSafeSegment(rest[2])) {
        throw fail(400, `归档包目录名不合法：${name}`);
      }
    } else {
      throw fail(400, `归档包图片路径层级不合法：${name}`);
    }
  } else if (name.startsWith('media/music/')) {
    const rest = segments.slice(2);
    if (rest.length !== 1 || !media.isSafeFileName(rest[0], media.AUDIO_EXTENSIONS)) {
      throw fail(400, `归档包包含不支持的音乐：${name}`);
    }
  } else if (name.startsWith(FONTS_PREFIX)) {
    const rest = segments.slice(2);
    if (rest.length !== 1) throw fail(400, `归档包字体路径层级不合法：${name}`);
    if (rest[0] === FONT_INDEX) return;
    if (!media.isSafeFileName(rest[0], media.FONT_EXTENSIONS)) {
      throw fail(400, `归档包包含不支持的字体：${name}`);
    }
  }
}

function checkEntry(entry, total) {
  validateEntryName(entry.fileName);
  if (entry.uncompressedSize > MAX_ENTRY_BYTES) throw fail(400, `归档包内文件过大：${entry.fileName}`);
  const mode = (entry.externalFileAttributes >>> 16) & 0xf000;
  if (mode === 0xa000) throw fail(400, '归档包不能包含符号链接');
  const nextTotal = total + entry.uncompressedSize;
  if (nextTotal > MAX_TOTAL_BYTES) throw fail(400, '归档包解压后体积超出上限');
  return nextTotal;
}

function readEntryBuffer(zip, entry, limit, label = '数据') {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error) return reject(error);
      const chunks = [];
      let size = 0;
      stream.on('data', (chunk) => {
        size += chunk.length;
        if (size > limit) {
          stream.destroy();
          reject(fail(400, `归档包内的${label}文件过大`));
          return;
        }
        chunks.push(chunk);
      });
      stream.on('error', reject);
      stream.on('end', () => resolve(Buffer.concat(chunks)));
    });
  });
}

function normalizeActivitiesRows(rows) {
  if (!Array.isArray(rows) || rows.length > MAX_ACTIVITIES) {
    throw fail(400, `归档活动列表不合法或超过 ${MAX_ACTIVITIES} 场`);
  }
  const ids = new Set();
  const out = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw fail(400, '归档活动数据格式不对');
    const id = typeof row.id === 'string' ? row.id : '';
    if (!ACTIVITY_ID.test(id) || ids.has(id)) throw fail(400, '归档活动 id 不合法或重复');
    ids.add(id);
    const title = typeof row.title === 'string' ? row.title.trim() : '';
    if (!title || title.length > 80) throw fail(400, '归档活动名称不合法');
    const dateLabel = typeof row.date_label === 'string' ? row.date_label.trim() : '';
    if (dateLabel.length > 60) throw fail(400, '归档活动日期过长');
    const photo = row.photo === null || row.photo === undefined ? '' : row.photo;
    if (photo !== '' && (typeof photo !== 'string' || !ACTIVITY_PHOTO.test(photo))) {
      throw fail(400, '归档活动照片文件名不合法');
    }
    const position = Number(row.position);
    if (!Number.isFinite(position)) throw fail(400, '归档活动排序不合法');
    const part = Number(row.part);
    out.push({
      id,
      title,
      date_label: dateLabel,
      photo: photo || null,
      part: Number.isInteger(part) && part >= 1 && part <= 99 ? part : 1,
      position: Math.round(position),
    });
  }
  return out;
}

function normalizeThemesRows(rows) {
  if (!Array.isArray(rows) || rows.length > MAX_THEMES) {
    throw fail(400, `归档主题列表不合法或超过 ${MAX_THEMES} 个`);
  }
  const ids = new Set();
  const out = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw fail(400, '归档主题数据格式不对');
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || ids.has(id)) throw fail(400, '归档主题 id 不合法或重复');
    ids.add(id);
    const name = themes.normalizeName(row.name);
    if (!name) throw fail(400, '归档主题名称不合法');
    const config = typeof row.config === 'string' ? row.config : '';
    if (!config) throw fail(400, `归档主题「${name}」缺少配置`);
    try { JSON.parse(config); } catch { throw fail(400, `归档主题「${name}」配置不是有效 JSON`); }
    out.push({
      id,
      name,
      config,
      is_default: Number(row.is_default) === 1 ? 1 : 0,
      created_at: typeof row.created_at === 'string' ? row.created_at.slice(0, 40) : null,
      updated_at: typeof row.updated_at === 'string' ? row.updated_at.slice(0, 40) : null,
    });
  }
  if (out.filter(row => row.is_default === 1).length > 1) throw fail(400, '归档主题默认标记不唯一');
  return out;
}

function normalizePagesRows(rows) {
  if (!Array.isArray(rows) || rows.length > MAX_PAGES) {
    throw fail(400, `归档页面列表不合法或超过 ${MAX_PAGES} 个`);
  }
  const keys = new Set();
  const out = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw fail(400, '归档页面数据格式不对');
    const key = typeof row.key === 'string' ? row.key.trim() : '';
    if (!pages.PAGE_KEY_RE.test(key) || keys.has(key)) throw fail(400, '归档页面 key 不合法或重复');
    keys.add(key);
    const type = typeof row.type === 'string'
      && Object.prototype.hasOwnProperty.call(pages.DEFAULT_TYPES, row.type) ? row.type : null;
    if (!type) throw fail(400, `归档页面 ${key} 类型不合法`);
    const title = pages.normalizeTitle(row.title);
    if (title === null && typeof row.title === 'string' && row.title.trim()) {
      throw fail(400, `归档页面 ${key} 标题过长`);
    }
    const position = Number(row.position);
    if (!Number.isFinite(position)) throw fail(400, `归档页面 ${key} 排序不合法`);
    let configRaw = {};
    if (typeof row.config === 'string' && row.config.trim()) {
      try { configRaw = JSON.parse(row.config); } catch { throw fail(400, `归档页面 ${key} 配置不是有效 JSON`); }
    }
    const normalized = pages.normalizeConfig(type, configRaw, true);
    if (normalized.error) throw fail(400, `归档页面 ${key} 配置不合法：${normalized.error}`);
    out.push({
      key,
      type,
      title: title || '',
      position: Math.round(position),
      enabled: Number(row.enabled) === 1 ? 1 : 0,
      config: JSON.stringify(normalized.config),
      created_at: typeof row.created_at === 'string' ? row.created_at.slice(0, 40) : null,
    });
  }
  return out;
}

function normalizeSettingsRows(rows) {
  if (!Array.isArray(rows) || rows.length > MAX_SETTINGS) {
    throw fail(400, `归档设置列表不合法或超过 ${MAX_SETTINGS} 项`);
  }
  const keys = new Set();
  const out = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw fail(400, '归档设置数据格式不对');
    const key = typeof row.key === 'string' ? row.key.trim() : '';
    if (!key || key.length > 80 || keys.has(key)) throw fail(400, '归档设置键不合法或重复');
    keys.add(key);
    if (typeof row.value !== 'string') throw fail(400, `归档设置 ${key} 的值不合法`);
    out.push({ key, value: row.value });
  }
  return out;
}

async function readZipMeta(zipPath) {
  const zip = await openZip(zipPath);
  const entries = [];
  const wanted = new Map();
  let total = 0;

  await new Promise((resolve, reject) => {
    const finish = (error) => {
      try { zip.close(); } catch {}
      if (error) reject(error);
      else resolve();
    };
    zip.on('error', error => finish(fail(400, `归档包损坏：${error.message}`)));
    zip.on('entry', (entry) => {
      try {
        total = checkEntry(entry, total);
        if (entries.length >= MAX_ENTRIES) throw fail(400, '归档包文件条目过多');
        entries.push({ name: entry.fileName, size: entry.uncompressedSize });
        const name = entry.fileName;
        if (name === 'manifest.json' || name === 'roster/students.json' || name === ACTIVITIES_JSON
          || CONFIG_PATHS.includes(name)) wanted.set(name, entry);
        zip.readEntry();
      } catch (error) {
        finish(error);
      }
    });
    zip.on('end', () => finish());
    zip.readEntry();
  });

  if (!wanted.has('manifest.json')) throw fail(400, '归档包缺少 manifest.json');
  if (!wanted.has('roster/students.json')) throw fail(400, '归档包缺少名单数据');

  const zip2 = await openZip(zipPath);
  let manifestBuffer = null;
  let rosterBuffer = null;
  let activitiesBuffer = null;
  const configBuffers = {};
  await new Promise((resolve, reject) => {
    const finish = (error) => {
      try { zip2.close(); } catch {}
      if (error) reject(error);
      else resolve();
    };
    zip2.on('error', error => finish(fail(400, `归档包损坏：${error.message}`)));
    zip2.on('entry', (entry) => {
      if (entry.fileName === 'manifest.json') {
        readEntryBuffer(zip2, entry, 10 * 1024 * 1024).then(buffer => {
          manifestBuffer = buffer;
          zip2.readEntry();
        }).catch(finish);
      } else if (entry.fileName === 'roster/students.json') {
        readEntryBuffer(zip2, entry, 64 * 1024 * 1024, '名单').then(buffer => {
          rosterBuffer = buffer;
          zip2.readEntry();
        }).catch(finish);
      } else if (entry.fileName === ACTIVITIES_JSON) {
        readEntryBuffer(zip2, entry, 2 * 1024 * 1024, '活动').then(buffer => {
          activitiesBuffer = buffer;
          zip2.readEntry();
        }).catch(finish);
      } else if (CONFIG_PATHS.includes(entry.fileName)) {
        readEntryBuffer(zip2, entry, MAX_CONFIG_BYTES, '站点配置').then(buffer => {
          configBuffers[entry.fileName] = buffer;
          zip2.readEntry();
        }).catch(finish);
      } else {
        zip2.readEntry();
      }
    });
    zip2.on('end', () => finish());
    zip2.readEntry();
  });

  let manifest;
  let rosterRows;
  let activitiesRows = null;
  let siteConfig = null;
  try {
    manifest = JSON.parse(manifestBuffer.toString('utf8'));
    rosterRows = JSON.parse(rosterBuffer.toString('utf8'));
    if (activitiesBuffer) activitiesRows = normalizeActivitiesRows(JSON.parse(activitiesBuffer.toString('utf8')));
    if (manifest && Number(manifest.version) >= 2) {
      const missing = CONFIG_PATHS.filter(file => !configBuffers[file]);
      if (missing.length > 0) throw fail(400, '归档包缺少站点配置');
      siteConfig = {
        themes: normalizeThemesRows(JSON.parse(configBuffers[CONFIG_THEMES].toString('utf8'))),
        pages: normalizePagesRows(JSON.parse(configBuffers[CONFIG_PAGES].toString('utf8'))),
        settings: normalizeSettingsRows(JSON.parse(configBuffers[CONFIG_SETTINGS].toString('utf8'))),
      };
    }
  } catch (error) {
    if (error && error.status) throw error;
    throw fail(400, '归档包内容不是有效的 JSON');
  }

  if (!manifest || manifest.format !== FORMAT) throw fail(400, '不是本系统生成的归档包');
  if (!SUPPORTED_VERSIONS.has(Number(manifest.version))) throw fail(400, `归档包版本不支持：${manifest.version}`);
  if (Number(manifest.version) === 1) {
    const forged = entries.find(entry => entry.name.startsWith('config/')
      || entry.name.startsWith(FONTS_PREFIX)
      || entry.name.startsWith('media/images/default/')
      || entry.name.startsWith('media/images/decor/'));
    if (forged) throw fail(400, `v1 归档包包含 v2 条目：${forged.name}`);
  }
  if (!isValidYear(manifest.year)) throw fail(400, '归档包年份不合法');
  if (manifest.season === undefined) manifest.season = 'fall';
  if (!isValidSeason(manifest.season)) throw fail(400, '归档包学期不合法');
  if (!Array.isArray(rosterRows) || rosterRows.length > MAX_ROSTER_ROWS) {
    throw fail(400, `归档名单不合法或超过 ${MAX_ROSTER_ROWS} 人`);
  }
  if (!Array.isArray(manifest.files)) throw fail(400, '归档包清单不完整');

  const entryNames = new Set(entries.map(entry => entry.name));
  const expected = new Set(['manifest.json', ...manifest.files.map(file => file.path)]);
  if (expected.size !== entryNames.size) throw fail(400, '归档包清单与实际文件不一致');
  for (const name of expected) {
    if (!entryNames.has(name)) throw fail(400, `归档包缺少文件：${name}`);
  }

  return {
    manifest,
    rosterRows,
    activitiesRows: activitiesRows || [],
    hasTimeline: wanted.has(ACTIVITIES_JSON),
    siteConfig,
    hasSiteConfig: Boolean(siteConfig),
    hasThemes: Boolean(siteConfig),
    hasPages: Boolean(siteConfig),
    hasSettings: Boolean(siteConfig),
    hasShared: entries.some(entry => entry.name.startsWith('media/images/default/')
      || entry.name.startsWith('media/images/decor/')
      || entry.name.startsWith(FONTS_PREFIX)),
    entries,
  };
}

function summarizeEntries(entries) {
  let imageFiles = 0;
  let imageBytes = 0;
  let extraFiles = 0;
  let extraBytes = 0;
  let musicFiles = 0;
  let musicBytes = 0;
  let activityFiles = 0;
  let activityBytes = 0;
  let defaultSetFiles = 0;
  let decorFiles = 0;
  let fontFiles = 0;
  let sharedBytes = 0;
  for (const entry of entries) {
    if (entry.name.startsWith('media/images/activities/')) {
      activityFiles += 1;
      activityBytes += entry.size;
    } else if (entry.name.startsWith('media/images/extras/')) {
      extraFiles += 1;
      extraBytes += entry.size;
    } else if (entry.name.startsWith('media/images/default/')) {
      defaultSetFiles += 1;
      sharedBytes += entry.size;
    } else if (entry.name.startsWith('media/images/decor/')) {
      decorFiles += 1;
      sharedBytes += entry.size;
    } else if (entry.name.startsWith(FONTS_PREFIX)) {
      fontFiles += 1;
      sharedBytes += entry.size;
    } else if (entry.name.startsWith('media/images/')) {
      imageFiles += 1;
      imageBytes += entry.size;
    } else if (entry.name.startsWith('media/music/')) {
      musicFiles += 1;
      musicBytes += entry.size;
    }
  }
  return {
    imageFiles, imageBytes, extraFiles, extraBytes, musicFiles, musicBytes,
    activityFiles, activityBytes, defaultSetFiles, decorFiles, fontFiles, sharedBytes,
  };
}

function currentState(db) {
  const inventory = listMemberMedia(db);
  const timelineMedia = listTimelineMedia();
  const students = db.prepare('SELECT count(*) AS total FROM students').get().total;
  const activities = db.prepare('SELECT count(*) AS total FROM timeline_activities').get().total;
  return {
    students,
    themes: db.prepare('SELECT count(*) AS total FROM themes').get().total,
    pages: db.prepare('SELECT count(*) AS total FROM pages').get().total,
    settings: db.prepare('SELECT count(*) AS total FROM settings').get().total,
    photos: {
      dirs: inventory.totals.imageDirs,
      extraStudents: inventory.totals.extraStudents,
      files: inventory.totals.imageFiles + inventory.totals.extraFiles,
      bytes: inventory.totals.imageBytes + inventory.totals.extraBytes,
    },
    music: { files: inventory.totals.musicFiles, bytes: inventory.totals.musicBytes },
    activities,
    activityPhotos: { files: timelineMedia.totals.files, bytes: timelineMedia.totals.bytes },
  };
}

async function previewArchive(db, zipPath) {
  const scanned = await readZipMeta(zipPath);
  const rosterIds = new Set(scanned.rosterRows.map(row => String(row.student_id || '')));
  const orphanStudents = new Set(
    scanned.manifest.files
      .filter(file => file.orphan && file.kind === 'extra')
      .map(file => file.path.split('/')[3])
      .filter(Boolean)
  );
  const unassignedDirs = Number((scanned.manifest.counts || {}).unassignedDirs) || 0;
  const current = currentState(db);
  const warnings = [];
  if (orphanStudents.size > 0) {
    warnings.push(`归档包含 ${orphanStudents.size} 个不在名单里的学号目录（仍会一起恢复）`);
  }
  if (unassignedDirs > 0) {
    warnings.push(`归档包含 ${unassignedDirs} 个未指派或已删成员的图目录，恢复时会一起还原（不会删除归档之外的目录）`);
  }
  const currentPageKeys = new Set(pages.enabledPages(db).map(page => page.key));
  const archivePageKeys = new Set(scanned.manifest.pageKeys || []);
  const missingPages = [...archivePageKeys].filter(key => !currentPageKeys.has(key));
  if (missingPages.length > 0) {
    warnings.push(`归档里的页面 ${missingPages.join('、')} 当前未启用，对应附加图片恢复后不会展示`);
  }
  const archiveSeason = scanned.manifest.season || 'fall';
  const archiveTerm = pages.reportTermFor(scanned.manifest.year, archiveSeason);
  const currentSeason = pages.normalizeSeason(pages.getSetting(db, 'report_season', '')) || pages.defaultReportSeason();
  const currentTerm = pages.reportTermFor(pages.getSetting(db, 'report_year', ''), currentSeason);
  if (archiveTerm !== currentTerm) {
    warnings.push(`归档学期为 ${archiveTerm}，与当前学期 ${currentTerm} 不同`);
  }
  if (!scanned.hasTimeline) {
    warnings.push('归档包不含活动总览数据（旧版归档），活动总览恢复不可用');
  }
  if (Number(scanned.manifest.version) < 2) {
    warnings.push('v1 归档包不含主题、页面、设置与共享素材，对应类别不可恢复');
  }
  const siteConfig = scanned.siteConfig;
  return {
    source: { key: termKeyFor(scanned.manifest.year, archiveSeason), year: scanned.manifest.year, season: archiveSeason, reportTerm: archiveTerm, createdAt: scanned.manifest.createdAt },
    incoming: {
      students: scanned.rosterRows.length,
      activities: scanned.activitiesRows.length,
      ...summarizeEntries(scanned.entries),
      version: Number(scanned.manifest.version) || 1,
      hasSiteConfig: scanned.hasSiteConfig,
      hasShared: scanned.hasShared,
      themes: siteConfig ? siteConfig.themes.length : 0,
      pages: siteConfig ? siteConfig.pages.length : 0,
      settings: siteConfig ? siteConfig.settings.length : 0,
      hasTimeline: scanned.hasTimeline,
      pageKeys: scanned.manifest.pageKeys || [],
      reportYear: scanned.manifest.year,
      reportSeason: archiveSeason,
      reportTerm: archiveTerm,
    },
    current,
    warnings,
    rosterIds: rosterIds.size,
    scanned,
  };
}

/* ---------- 上传暂存 token ---------- */

const pendingUploads = new Map();

function cleanupPending() {
  const now = Date.now();
  for (const [token, item] of pendingUploads) {
    if (item.expiresAt <= now) {
      pendingUploads.delete(token);
      try { fs.rmSync(item.zipPath, { force: true }); } catch {}
    }
  }
}
setInterval(cleanupPending, 5 * 60 * 1000).unref();

function stashUpload({ zipPath, preview, admin, sessionId }) {
  cleanupPending();
  const token = randomUUID();
  pendingUploads.set(token, {
    zipPath,
    preview,
    admin,
    sessionId,
    expiresAt: Date.now() + TOKEN_TTL_MS,
  });
  return token;
}

function peekUpload(token, { admin, sessionId }) {
  const item = pendingUploads.get(String(token || ''));
  if (!item) return null;
  if (item.expiresAt <= Date.now()) {
    pendingUploads.delete(token);
    try { fs.rmSync(item.zipPath, { force: true }); } catch {}
    return null;
  }
  if (item.admin !== admin || item.sessionId !== sessionId) return null;
  return item;
}

function takeUpload(token, { admin, sessionId }) {
  const item = peekUpload(token, { admin, sessionId });
  if (!item) return null;
  pendingUploads.delete(token);
  return item;
}

function discardUpload(token) {
  const item = pendingUploads.get(String(token || ''));
  if (!item) return false;
  pendingUploads.delete(token);
  try { fs.rmSync(item.zipPath, { force: true }); } catch {}
  return true;
}

/* ---------- 操作锁 ---------- */

let busy = null;

async function withLock(label, task) {
  if (busy) throw fail(409, `另一个${busy}操作正在进行，请稍后再试`);
  busy = label;
  try {
    return await task();
  } finally {
    busy = null;
  }
}

function currentBusy() {
  return busy;
}

/* ---------- 恢复 ---------- */

function movePath(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.renameSync(from, to);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    fs.cpSync(from, to, { recursive: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
}

async function extractEntries(zipPath, destination, { roster, photos, music, timeline: timelineCategory, shared }) {
  const zip = await openZip(zipPath);
  await new Promise((resolve, reject) => {
    const finish = (error) => {
      try { zip.close(); } catch {}
      if (error) reject(error);
      else resolve();
    };
    zip.on('error', error => finish(error));
    zip.on('entry', (entry) => {
      const name = entry.fileName;
      const wanted = name === 'roster/students.json' ? roster
        : name === ACTIVITIES_JSON ? timelineCategory
          : name.startsWith('media/images/activities/') ? timelineCategory
            : name.startsWith('media/images/default/') || name.startsWith('media/images/decor/') || name.startsWith(FONTS_PREFIX) ? shared
              : name.startsWith('media/images/') ? photos
                : name.startsWith('media/music/') ? music
                  : false;
      if (!wanted) {
        zip.readEntry();
        return;
      }
      const target = safeJoin(destination, name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      zip.openReadStream(entry, (error, stream) => {
        if (error) return finish(error);
        const output = fs.createWriteStream(target);
        stream.on('error', finish);
        output.on('error', finish);
        output.on('close', () => zip.readEntry());
        stream.pipe(output);
      });
    });
    zip.on('end', () => finish());
    zip.readEntry();
  });
}

function nullDanglingThemes(db, rosterRows) {
  const themes = new Set(db.prepare('SELECT id FROM themes').all().map(row => row.id));
  let nulled = 0;
  for (const row of rosterRows) {
    if (row.theme && !themes.has(row.theme)) {
      row.theme = null;
      nulled += 1;
    }
  }
  return nulled;
}

function planRosterRestore(db, rosterRows) {
  const themesNulled = nullDanglingThemes(db, rosterRows);
  const headerRows = records.dbRowsToHeaderRows(rosterRows);
  const partnerById = new Map();
  rosterRows.forEach((row, index) => {
    partnerById.set(String(row.student_id || ''), row.partner ?? null);
    headerRows[index]['主题'] = row.theme || '';
  });
  const plan = records.planRecords(db, headerRows);
  if (plan.counts.error > 0) {
    const first = plan.items.find(item => item.error);
    throw fail(400, `名单第 ${first.line} 行无法恢复：${first.error}`);
  }
  for (const item of plan.items) {
    if (item.record) item.record.partner = partnerById.get(item.record.student_id) ?? null;
  }
  return { plan, themesNulled };
}

// 从恢复前的 DB 快照整库回写（仅在恢复中途失败时使用；快照与当前库结构一致）
function restoreDbFromSnapshot(db, snapshotPath) {
  const escaped = String(snapshotPath).replace(/'/g, "''");
  db.exec(`ATTACH DATABASE '${escaped}' AS snap`);
  try {
    db.transaction(() => {
      for (const table of ['students', 'sessions', 'timeline_activities', 'settings', 'pages', 'themes', 'admins']) {
        db.prepare(`DELETE FROM ${table}`).run();
        db.prepare(`INSERT INTO ${table} SELECT * FROM snap.${table}`).run();
      }
    })();
  } finally {
    try { db.exec('DETACH DATABASE snap'); } catch {}
  }
}

async function restoreArchive(db, {
  zipPath,
  roster = false,
  photos = false,
  music = false,
  timeline: timelineCategory = false,
  themes: themesCategory = false,
  pages: pagesCategory = false,
  settings: settingsCategory = false,
  shared = false,
  setReportTerm = false,
} = {}) {
  if (!roster && !photos && !music && !timelineCategory
    && !themesCategory && !pagesCategory && !settingsCategory && !shared) {
    throw fail(400, '至少选择名单、照片、音乐、活动总览、主题、页面、设置、共享素材中的一类');
  }
  ensureDirs();
  const scanned = await readZipMeta(zipPath);
  if (timelineCategory && !scanned.hasTimeline) {
    throw fail(400, '该归档包不含活动总览数据，无法恢复活动总览');
  }
  if ((themesCategory || pagesCategory || settingsCategory || shared) && !scanned.hasSiteConfig) {
    throw fail(400, '该归档包为 v1 格式，不含主题、页面、设置与共享素材，请重新生成归档');
  }
  const staticDir = media.STATIC_DIR;
  try {
    fs.accessSync(staticDir, fs.constants.W_OK);
  } catch {
    throw fail(400, '静态资源目录不可写，无法恢复文件；请检查 compose 里 ./static 的挂载权限');
  }

  // 解压 staging 与被替换文件的 trash 会同时占用磁盘，按两份预检；空间不足时不做任何写入
  const selectedBytes = scanned.entries.reduce((sum, entry) => {
    if (entry.name.startsWith('media/images/activities/')) return sum + (timelineCategory ? entry.size : 0);
    if (entry.name.startsWith('media/images/default/') || entry.name.startsWith('media/images/decor/')
      || entry.name.startsWith(FONTS_PREFIX)) return sum + (shared ? entry.size : 0);
    if (entry.name.startsWith('media/images/')) return sum + (photos ? entry.size : 0);
    if (entry.name.startsWith('media/music/')) return sum + (music ? entry.size : 0);
    return sum;
  }, 0);
  checkSpace(selectedBytes * 2, staticDir);

  const token = randomUUID();
  const staging = path.join(staticDir, `.restore-${token}`);
  const trash = path.join(staticDir, `.trash-${Date.now()}-${process.pid}`);
  const imagesRoot = media.mediaRoot('image').root;
  const extrasRoot = path.join(imagesRoot, 'extras');
  const musicRoot = media.mediaRoot('music').root;
  const fontsRoot = media.mediaRoot('font').root;

  const archiveSeason = scanned.manifest.season || 'fall';
  const siteConfig = scanned.siteConfig;
  const result = {
    success: true,
    year: scanned.manifest.year,
    season: archiveSeason,
    reportTerm: pages.reportTermFor(scanned.manifest.year, archiveSeason),
    categories: {
      roster: { requested: roster, inserted: 0, themesNulled: 0, sessionsRemoved: 0 },
      photos: { requested: photos, dirs: 0, extraStudents: 0, files: 0, bytes: 0 },
      music: { requested: music, files: 0, bytes: 0 },
      timeline: { requested: timelineCategory, activities: 0, files: 0, bytes: 0 },
      themes: { requested: themesCategory, restored: 0 },
      pages: { requested: pagesCategory, restored: 0, defaultJoinDate: null },
      settings: { requested: settingsCategory, keys: 0 },
      shared: { requested: shared, defaultSetFiles: 0, decorFiles: 0, fontFiles: 0, bytes: 0 },
    },
    setReportTerm: false,
    warnings: [],
    rollbackDb: null,
  };

  // 恢复前留一份数据库快照：成功后 24 小时内可手工回退，失败时自动整库回写
  let snapshotPath = null;
  if (roster || timelineCategory || setReportTerm
    || themesCategory || pagesCategory || settingsCategory) {
    snapshotPath = path.join(TMP_DIR, `restore-${Date.now()}-${process.pid}.db`);
    await db.backup(snapshotPath);
    result.rollbackDb = snapshotPath;
  }

  const trashed = [];
  const movedIn = [];
  let trashKept = false;
  let dbTouched = false;

  const rollback = () => {
    const failures = [];
    for (const target of [...movedIn].reverse()) {
      try { fs.rmSync(target, { recursive: true, force: true }); } catch (error) { failures.push(`清理 ${target}：${error.message}`); }
    }
    for (const item of [...trashed].reverse()) {
      try {
        if (exists(item.to)) movePath(item.to, item.from);
      } catch (error) {
        failures.push(`还原 ${item.from}：${error.message}`);
      }
    }
    trashKept = failures.length > 0;
    return failures;
  };

  try {
    fs.mkdirSync(staging, { recursive: true });
    await extractEntries(zipPath, staging, { roster, photos, music, timeline: timelineCategory, shared });

    if (shared) {
      const stagedImages = path.join(staging, 'media', 'images');
      const stagedFonts = path.join(staging, 'media', 'fonts');
      const swapDir = (liveDir, stagedDir, trashKey) => {
        if (isDirectory(liveDir)) {
          const to = path.join(trash, trashKey);
          movePath(liveDir, to);
          trashed.push({ from: liveDir, to });
        }
        fs.mkdirSync(liveDir, { recursive: true });
        let files = 0;
        let bytes = 0;
        if (isDirectory(stagedDir)) {
          for (const entry of fs.readdirSync(stagedDir, { withFileTypes: true })) {
            if (!entry.isFile()) continue;
            const from = path.join(stagedDir, entry.name);
            const size = fs.statSync(from).size;
            const to = path.join(liveDir, entry.name);
            movePath(from, to);
            movedIn.push(to);
            files += 1;
            bytes += size;
          }
        }
        return { files, bytes };
      };
      const defaultSet = swapDir(path.join(imagesRoot, 'default'), path.join(stagedImages, 'default'), 'images/default');
      const decor = swapDir(path.join(imagesRoot, 'decor'), path.join(stagedImages, 'decor'), 'images/decor');
      const fonts = swapDir(fontsRoot, stagedFonts, 'fonts');
      result.categories.shared.defaultSetFiles = defaultSet.files;
      result.categories.shared.decorFiles = decor.files;
      result.categories.shared.fontFiles = fonts.files;
      result.categories.shared.bytes = defaultSet.bytes + decor.bytes + fonts.bytes;
    }

    if (photos) {
      // 只替换归档里存在的目录；归档之外的新目录（如归档后新建的未指派套）保留不动
      const stagedImages = path.join(staging, 'media', 'images');
      if (isDirectory(stagedImages)) {
        for (const entry of fs.readdirSync(stagedImages, { withFileTypes: true })) {
          // 活动总览归 timeline、共享素材归 shared，照片恢复都不能碰
          if (entry.name === 'extras' || entry.name === 'activities'
            || entry.name === 'default' || entry.name === 'decor'
            || entry.name.startsWith('.') || !entry.isDirectory()) continue;
          const stagedDir = path.join(stagedImages, entry.name);
          const liveDir = path.join(imagesRoot, entry.name);
          if (isDirectory(liveDir)) {
            const to = path.join(trash, 'images', entry.name);
            movePath(liveDir, to);
            trashed.push({ from: liveDir, to });
          }
          movePath(stagedDir, liveDir);
          movedIn.push(liveDir);
          result.categories.photos.dirs += 1;
        }
      }

      // 附加图仍全量替换：先清空现有 extras，再写入归档内容
      if (isDirectory(extrasRoot)) {
        for (const entry of fs.readdirSync(extrasRoot, { withFileTypes: true })) {
          if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
          const from = path.join(extrasRoot, entry.name);
          const to = path.join(trash, 'images', 'extras', entry.name);
          movePath(from, to);
          trashed.push({ from, to });
        }
      }
      const stagedExtras = path.join(staging, 'media', 'images', 'extras');
      if (isDirectory(stagedExtras)) {
        fs.mkdirSync(extrasRoot, { recursive: true });
        for (const entry of fs.readdirSync(stagedExtras, { withFileTypes: true })) {
          const from = path.join(stagedExtras, entry.name);
          const to = path.join(extrasRoot, entry.name);
          movePath(from, to);
          movedIn.push(to);
          result.categories.photos.extraStudents += 1;
        }
      }
      const photoTotals = summarizeEntries(scanned.entries);
      result.categories.photos.files = photoTotals.imageFiles + photoTotals.extraFiles;
      result.categories.photos.bytes = photoTotals.imageBytes + photoTotals.extraBytes;
    }

    if (timelineCategory) {
      const timelineRoot = path.join(imagesRoot, 'activities');
      // 即使归档里 0 张活动照片，也要把当前目录移入 trash，保证恢复到归档状态且可回滚
      if (isDirectory(timelineRoot)) {
        const to = path.join(trash, 'images', 'activities');
        movePath(timelineRoot, to);
        trashed.push({ from: timelineRoot, to });
      }
      fs.mkdirSync(timelineRoot, { recursive: true });
      const stagedActivities = path.join(staging, 'media', 'images', 'activities');
      let files = 0;
      let bytes = 0;
      if (isDirectory(stagedActivities)) {
        for (const entry of fs.readdirSync(stagedActivities, { withFileTypes: true })) {
          if (!entry.isFile() || entry.name.startsWith('.')) continue;
          const from = path.join(stagedActivities, entry.name);
          const size = fs.statSync(from).size;
          const to = path.join(timelineRoot, entry.name);
          movePath(from, to);
          movedIn.push(to);
          files += 1;
          bytes += size;
        }
      }
      result.categories.timeline.activities = scanned.activitiesRows.length;
      result.categories.timeline.files = files;
      result.categories.timeline.bytes = bytes;
    }

    if (music) {
      const current = listMemberMedia(db);
      for (const file of current.music) {
        const to = path.join(trash, 'music', file.name);
        movePath(file.abs, to);
        trashed.push({ from: file.abs, to });
      }
      const stagedMusic = path.join(staging, 'media', 'music');
      if (isDirectory(stagedMusic)) {
        for (const entry of fs.readdirSync(stagedMusic, { withFileTypes: true })) {
          if (!entry.isFile()) continue;
          const from = path.join(stagedMusic, entry.name);
          const to = path.join(musicRoot, entry.name);
          movePath(from, to);
          movedIn.push(to);
        }
      }
      const totals = summarizeEntries(scanned.entries);
      result.categories.music.files = totals.musicFiles;
      result.categories.music.bytes = totals.musicBytes;
    }

    if (roster || timelineCategory || setReportTerm
      || themesCategory || pagesCategory || settingsCategory) {
      const apply = db.transaction(() => {
        let inserted = 0;
        let sessionsRemoved = 0;
        let themesRestored = 0;
        let pagesRestored = 0;
        let settingsKeys = 0;

        if (themesCategory) {
          db.prepare('DELETE FROM themes').run();
          const insert = db.prepare(`INSERT INTO themes (id, name, config, is_default, created_at, updated_at)
            VALUES (?, ?, ?, ?, COALESCE(?, datetime('now')), COALESCE(?, datetime('now')))`);
          for (const row of siteConfig.themes) {
            const checked = themes.validateConfig(JSON.parse(row.config));
            if (checked.error) {
              throw fail(400, `归档主题「${row.name}」配置不合法：${checked.error}；如使用了上传字体，请同时勾选「共享素材」`);
            }
            insert.run(row.id, row.name, JSON.stringify(checked.config), row.is_default, row.created_at, row.updated_at);
            themesRestored += 1;
          }
          themes.ensureDefault(db);
        }

        if (pagesCategory) {
          db.prepare('DELETE FROM pages').run();
          const insert = db.prepare(`INSERT INTO pages (key, type, title, position, enabled, config, created_at)
            VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`);
          for (const row of siteConfig.pages) {
            insert.run(row.key, row.type, row.title, row.position, row.enabled, row.config, row.created_at);
            pagesRestored += 1;
          }
        }

        if (settingsCategory) {
          const upsert = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
          for (const key of SETTINGS_RESTORE_KEYS) {
            const row = siteConfig.settings.find(item => item.key === key);
            if (!row) continue;
            upsert.run(key, row.value);
            settingsKeys += 1;
          }
        }

        if (pagesCategory) pages.ensureDefaultJoinDate(db);

        if (roster) {
          // 页面/主题已就位后再计划名单：隐藏页与专属主题按恢复后的注册表判断
          const planned = planRosterRestore(db, scanned.rosterRows);
          result.categories.roster.themesNulled = planned.themesNulled;
          db.prepare('DELETE FROM students').run();
          const upsert = db.prepare(records.UPSERT_SQL);
          for (const item of planned.plan.items) {
            if (!item.record) continue;
            upsert.run(item.record);
            inserted += 1;
          }
          sessionsRemoved = db.prepare("DELETE FROM sessions WHERE json_extract(sess, '$.studentId') IS NOT NULL").run().changes;
        }

        if (timelineCategory) timeline.replaceAll(db, scanned.activitiesRows);
        if (setReportTerm) {
          pages.setSetting(db, 'report_year', scanned.manifest.year);
          pages.setSetting(db, 'report_season', archiveSeason);
          pages.setSetting(db, 'report_term', pages.reportTermFor(scanned.manifest.year, archiveSeason));
        }
        return { inserted, sessionsRemoved, themesRestored, pagesRestored, settingsKeys };
      });
      const applied = apply();
      dbTouched = true;
      if (roster) {
        result.categories.roster.inserted = applied.inserted;
        result.categories.roster.sessionsRemoved = applied.sessionsRemoved;
      }
      if (themesCategory) result.categories.themes.restored = applied.themesRestored;
      if (pagesCategory) {
        result.categories.pages.restored = applied.pagesRestored;
        result.categories.pages.defaultJoinDate = pages.getSetting(db, 'default_join_date', null);
      }
      if (settingsCategory) result.categories.settings.keys = applied.settingsKeys;
      if (setReportTerm) result.setReportTerm = true;
    } else if (setReportTerm) {
      // 没恢复名单时学期设置是独立操作，失败不影响文件恢复
      try {
        pages.setSetting(db, 'report_year', scanned.manifest.year);
        pages.setSetting(db, 'report_season', archiveSeason);
        pages.setSetting(db, 'report_term', pages.reportTermFor(scanned.manifest.year, archiveSeason));
        result.setReportTerm = true;
      } catch (error) {
        result.warnings.push(`学期设置未更新：${error.message}`);
      }
    }

    if (themesCategory) {
      const dangling = db.prepare(`SELECT count(*) AS c FROM students
        WHERE theme IS NOT NULL AND theme != '' AND theme NOT IN (SELECT id FROM themes)`).get().c;
      if (dangling > 0) {
        result.warnings.push(`${dangling} 位成员的专属主题在恢复后的主题列表中不存在，将按默认主题展示；下次编辑成员时会自动清空该设置`);
      }
    }
    if (pagesCategory) {
      const valid = new Set(db.prepare('SELECT key FROM pages').all().map(row => row.key));
      const rows = db.prepare("SELECT hidden_pages FROM students WHERE hidden_pages IS NOT NULL AND hidden_pages != ''").all();
      let affected = 0;
      for (const row of rows) {
        let list = null;
        try { list = JSON.parse(row.hidden_pages); } catch { continue; }
        if (Array.isArray(list) && list.some(key => !valid.has(key))) affected += 1;
      }
      if (affected > 0) {
        result.warnings.push(`${affected} 位成员的隐藏页面设置包含恢复后不存在的页面，已自动忽略这些页面`);
      }
    }
    if (music) {
      // 全量覆盖后名单里的 bg_music 可能指向不存在的文件：静默无音乐，这里提示出来
      const files = media.listFiles(musicRoot, media.AUDIO_EXTENSIONS);
      const byName = new Set(files);
      const byBase = media.byBasename(files);
      const refs = db.prepare("SELECT DISTINCT bg_music FROM students WHERE bg_music IS NOT NULL AND bg_music != ''").all();
      const missing = [...new Set(refs.map(row => row.bg_music).filter(name => !byName.has(name) && !byBase.has(name)))];
      if (missing.length > 0) {
        const sample = missing.slice(0, 10).join('、');
        result.warnings.push(`${missing.length} 个背景音乐文件在当前 music 目录中不存在：${sample}${missing.length > 10 ? ' 等' : ''}；引用这些文件的成员将没有背景音乐`);
      }
    }
  } catch (error) {
    const failures = rollback();
    // 事务已成功提交、后续步骤失败时，用恢复前快照把数据库退回原状态
    let dbRestored = null;
    if (dbTouched && snapshotPath) {
      try {
        restoreDbFromSnapshot(db, snapshotPath);
        dbRestored = true;
      } catch (dbError) {
        dbRestored = false;
        failures.push(`恢复数据库快照失败：${dbError.message}`);
      }
    }
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch {}
    error.rollback = {
      attempted: true,
      ok: failures.length === 0,
      failures,
      trash: trashKept ? trash : null,
      db: snapshotPath,
      dbRestored,
    };
    throw error;
  }

  // 保留 trash 与 DB 快照：24 小时内可由 cleanupStale 回收，期间可手工回退
  try { fs.rmSync(staging, { recursive: true, force: true }); } catch {}
  return result;
}

/* ---------- 清理 ---------- */

// 兜底清理 static 下上传中断留下的隐藏 .tmp（atomicWrite 自身会删，异常退出时靠这里）
function cleanupTempFiles(root) {
  const now = Date.now();
  const walk = (dir, depth) => {
    if (depth > 6) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const target = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (entry.name === 'vendor' || entry.name.startsWith('.restore-') || entry.name.startsWith('.trash-')) continue;
        walk(target, depth + 1);
        continue;
      }
      if (!entry.name.startsWith('.') || !entry.name.endsWith('.tmp')) continue;
      try {
        if (now - fs.statSync(target).mtimeMs > STALE_MS) fs.rmSync(target, { force: true });
      } catch {}
    }
  };
  walk(root, 0);
}

function cleanupStale() {
  try {
    ensureDirs();
    const now = Date.now();
    for (const name of fs.readdirSync(TMP_DIR)) {
      const target = path.join(TMP_DIR, name);
      try {
        if (now - fs.statSync(target).mtimeMs > STALE_MS) fs.rmSync(target, { recursive: true, force: true });
      } catch {}
    }
    for (const name of fs.readdirSync(ARCHIVE_DIR)) {
      if (!/^\d{4}-(spring|fall)\.(zip|json)$/.test(name)) continue;
      const target = path.join(ARCHIVE_DIR, name);
      const key = name.replace(/\.(zip|json)$/, '');
      const counterpart = name.endsWith('.zip') ? sidecarFile(key) : archiveFile(key);
      try {
        if (!exists(counterpart) && now - fs.statSync(target).mtimeMs > STALE_MS) {
          fs.rmSync(target, { force: true });
        }
      } catch {}
    }
    const staticDir = media.STATIC_DIR;
    if (isDirectory(staticDir)) {
      for (const name of fs.readdirSync(staticDir)) {
        if (!name.startsWith('.restore-') && !name.startsWith('.trash-')) continue;
        const target = path.join(staticDir, name);
        try {
          if (now - fs.statSync(target).mtimeMs > STALE_MS) fs.rmSync(target, { recursive: true, force: true });
        } catch {}
      }
      cleanupTempFiles(staticDir);
    }
  } catch (error) {
    console.error('[archives] 清理临时文件失败：', error.message);
  }
}

module.exports = {
  ARCHIVE_DIR,
  TMP_DIR,
  MAX_UPLOAD_BYTES,
  MAX_TOTAL_BYTES,
  MAX_ENTRY_BYTES,
  MAX_ENTRIES,
  MAX_ROSTER_ROWS,
  ensureDirs,
  cleanupStale,
  isValidYear,
  isValidSeason,
  termKeyFor,
  parseTermKey,
  archiveFile,
  sidecarFile,
  listMemberMedia,
  listTimelineMedia,
  purgeMemberMedia,
  createArchive,
  listArchives,
  deleteArchive,
  saveArchiveFile,
  previewArchive,
  restoreArchive,
  validateEntryName,
  stashUpload,
  peekUpload,
  takeUpload,
  discardUpload,
  withLock,
  currentBusy,
  summarizeEntries,
};
