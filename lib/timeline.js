// 全体活动一览：17 场活动的全局数据与照片解析。
// 页面 key 02-timeline-1/03-timeline-2 只决定分页，活动数据本身是全局的。
const fs = require('fs');
const path = require('path');
const media = require('./media');

const SEED_MARKER = 'timeline_activities_seeded_v1';
const SEED = [
  { date: '9月22日晚', title: '秋季学期第一次全体大会', part: 1 },
  { date: '9—11月', title: '“企行北京”社会实践', part: 1 },
  { date: '9—11月', title: '“薪火寻迹”社会实践', part: 1 },
  { date: '9—11月', title: '“四时有京”社会实践', part: 1 },
  { date: '9—11月', title: '“生活三分钟”栏目', part: 1 },
  { date: '10月12日', title: '校园换岗集章打卡', part: 1 },
  { date: '10月17日下午；11月27日', title: '第二十一届骨干培训学校', part: 1 },
  { date: '10月17—18日；11月7日起；11月29日决赛', title: '第二十一届“初锋”新生辩论赛', part: 1 },
  { date: '10月18日、23—24日', title: '未名读书会', part: 1 },
  { date: '10月18日起；11月持续开展', title: '北京大学十佳歌手大赛', part: 2 },
  { date: '10月21日', title: '校园权益周“燕园安全密码”', part: 2 },
  { date: '10月28日', title: '“学做十佳菜”活动', part: 2 },
  { date: '11月', title: '“拉卡拉杯”剧星风采大赛初赛', part: 2 },
  { date: '11月', title: '2026年“新生杯”系列赛事', part: 2 },
  { date: '11月启动', title: '2026年食堂“双十佳”评选', part: 2 },
  { date: '11月下旬', title: '学生会骨干论坛', part: 2 },
  { date: '11月29日', title: '“学术交汇”主题讲座', part: 2 },
];

const photoDir = () => path.join(media.mediaRoot('image').root, 'activities');

// 活动分页 = 页面注册表中第 N 个活动一览页的 config.part，支持 1–99
function toPart(value) {
  const part = Number(value);
  return Number.isInteger(part) && part >= 1 && part <= 99 ? part : 1;
}

function rowToActivity(row) {
  return {
    id: row.id,
    title: row.title,
    dateLabel: row.date_label,
    photo: row.photo || '',
    part: toPart(row.part),
    position: Number(row.position) || 0,
  };
}

function list(db) {
  return db.prepare('SELECT * FROM timeline_activities ORDER BY position ASC, id ASC').all().map(rowToActivity);
}

// 归档用：保持数据库列名，photo 是纯文件名（或 null）
function archiveRows(db) {
  return db.prepare('SELECT id, title, date_label, photo, part, position FROM timeline_activities ORDER BY position ASC, id ASC').all()
    .map(row => ({
      id: row.id,
      title: row.title,
      date_label: row.date_label || '',
      photo: row.photo || null,
      part: toPart(row.part),
      position: Number(row.position) || 0,
    }));
}

function replaceAll(db, rows) {
  const insert = db.prepare('INSERT INTO timeline_activities (id, title, date_label, photo, part, position) VALUES (?, ?, ?, ?, ?, ?)');
  db.transaction(() => {
    db.prepare('DELETE FROM timeline_activities').run();
    for (const row of rows || []) {
      insert.run(row.id, row.title, row.date_label || '', row.photo || null, toPart(row.part), Number(row.position) || 0);
    }
  })();
}

function get(db, id) {
  const row = db.prepare('SELECT * FROM timeline_activities WHERE id = ?').get(id);
  return row ? rowToActivity(row) : null;
}

// 独立 seed：只受 marker 控制，不依赖页面迁移是否执行；管理员清空活动后重启不会复活。
function seed(db) {
  if (db.prepare('SELECT 1 FROM settings WHERE key = ?').get(SEED_MARKER)) return { seeded: false };
  const count = db.prepare('SELECT count(*) AS c FROM timeline_activities').get().c;
  if (count === 0) {
    const insert = db.prepare('INSERT INTO timeline_activities (id, title, date_label, photo, part, position) VALUES (?, ?, ?, NULL, ?, ?)');
    db.transaction(() => {
      SEED.forEach((item, index) => {
        insert.run(`act-${String(index + 1).padStart(2, '0')}`, item.title, item.date, item.part, index + 1);
      });
    })();
  }
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(SEED_MARKER, '1');
  return { seeded: count === 0 };
}

function nextId(db) {
  let max = 0;
  for (const row of db.prepare('SELECT id FROM timeline_activities').all()) {
    const matched = /^act-(\d+)$/.exec(String(row.id));
    if (matched) max = Math.max(max, Number(matched[1]));
  }
  return `act-${String(max + 1).padStart(2, '0')}`;
}

function nextPosition(db) {
  return (db.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM timeline_activities').get().p || 0) + 1;
}

function create(db, { title, dateLabel, part = 1 }) {
  return db.transaction(() => {
    const id = nextId(db);
    const position = nextPosition(db);
    db.prepare('INSERT INTO timeline_activities (id, title, date_label, photo, part, position) VALUES (?, ?, ?, NULL, ?, ?)')
      .run(id, title, dateLabel, toPart(part), position);
    return get(db, id);
  })();
}

function update(db, id, { title, dateLabel, part }) {
  const current = get(db, id);
  if (!current) return null;
  db.prepare('UPDATE timeline_activities SET title = ?, date_label = ?, part = ? WHERE id = ?')
    .run(title, dateLabel, toPart(part), id);
  return get(db, id);
}

function move(db, id, direction) {
  return db.transaction(() => {
    const current = get(db, id);
    if (!current) return null;
    const rows = list(db);
    const index = rows.findIndex(item => item.id === id);
    const target = direction === 'up' ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= rows.length) return null;
    const other = rows[target];
    db.prepare('UPDATE timeline_activities SET position = ? WHERE id = ?').run(other.position, id);
    db.prepare('UPDATE timeline_activities SET position = ? WHERE id = ?').run(current.position, other.id);
    return { id, direction };
  })();
}

function remove(db, id) {
  const current = get(db, id);
  if (!current) return null;
  db.prepare('DELETE FROM timeline_activities WHERE id = ?').run(id);
  removePhoto(id);
  return current;
}

function photoFiles(id) {
  try {
    return fs.readdirSync(photoDir())
      .filter(name => name.startsWith(id + '.') && media.IMAGE_EXTENSIONS.includes(path.extname(name).toLowerCase()))
      .map(name => path.join(photoDir(), name));
  } catch {
    return [];
  }
}

function photoName(id) {
  const files = photoFiles(id);
  return files.length > 0 ? path.basename(files[0]) : '';
}

function removePhoto(id) {
  for (const file of photoFiles(id)) {
    try { fs.unlinkSync(file); } catch {}
  }
}

function photoUrl(id) {
  const name = photoName(id);
  if (!name) return '';
  const abs = path.join(photoDir(), name);
  return media.withVersion(abs, media.fileUrl('image', 'activities', name));
}

function savePhoto(db, id, ext, buffer) {
  fs.mkdirSync(photoDir(), { recursive: true });
  removePhoto(id);
  const name = `${id}${ext}`;
  const abs = path.join(photoDir(), name);
  media.atomicWrite(abs, buffer);
  db.prepare('UPDATE timeline_activities SET photo = ? WHERE id = ?').run(name, id);
  return name;
}

function clearPhoto(db, id) {
  removePhoto(id);
  db.prepare('UPDATE timeline_activities SET photo = NULL WHERE id = ?').run(id);
}

module.exports = {
  SEED_MARKER,
  list,
  archiveRows,
  replaceAll,
  get,
  seed,
  create,
  update,
  move,
  remove,
  photoUrl,
  photoName,
  savePhoto,
  clearPhoto,
  removePhoto,
  photoFiles,
  photoDir,
};
