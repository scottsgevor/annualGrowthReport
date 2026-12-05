#!/usr/bin/env node
// 在线备份 SQLite 数据库：用 better-sqlite3 的 backup API，不直接拷贝 .db（WAL 下热拷贝不安全）。
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'report.db');
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(__dirname, '..', 'backups');
const KEEP = 14;
const TABLES = ['students', 'pages', 'themes', 'settings', 'admins', 'timeline_activities'];

function stamp(date = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function fsyncPath(target) {
  const fd = fs.openSync(target, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

async function main() {
  if (!fs.existsSync(DB_PATH)) throw new Error(`数据库不存在：${DB_PATH}`);
  const arg = process.argv[2];
  const target = arg ? path.resolve(arg) : path.join(BACKUP_DIR, `report-${stamp()}.db`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (fs.existsSync(target)) throw new Error(`目标文件已存在：${target}`);

  const db = new Database(DB_PATH, { readonly: true, fileMustExist: true });
  try {
    await db.backup(target);
  } finally {
    db.close();
  }

  // 备份出来的库仍是 WAL 模式，切回单文件模式，避免备份目录里留下 -wal/-shm 旁文件
  const check = new Database(target);
  try {
    check.pragma('journal_mode = DELETE');
    const counts = {};
    for (const table of TABLES) counts[table] = check.prepare(`SELECT count(*) AS c FROM ${table}`).get().c;
    console.log(`备份完成：${target}`);
    console.log(`大小：${fs.statSync(target).size} 字节`);
    console.log(`行数：${Object.entries(counts).map(([table, count]) => `${table}=${count}`).join(' ')}`);
  } finally {
    check.close();
  }
  for (const side of [`${target}-wal`, `${target}-shm`]) {
    try { fs.rmSync(side, { force: true }); } catch {}
  }

  // 文件和目录都 fsync，避免掉电后只留下页缓存里的半份备份
  fsyncPath(target);
  try { fsyncPath(path.dirname(target)); } catch {}

  const dir = path.dirname(target);
  const backups = fs.readdirSync(dir)
    .filter(name => /^report-\d{8}-\d{6}\.db$/.test(name))
    .map(name => path.join(dir, name))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  for (const old of backups.slice(KEEP)) {
    fs.rmSync(old, { force: true });
    console.log(`已删除旧备份：${old}`);
  }
}

main().catch(error => {
  console.error('备份失败：', error.message);
  process.exit(1);
});
