#!/usr/bin/env node
// 统计志愿时长：读取志愿北京「活动时长录入表」zip，同一人跨表求和，只输出名单内成员。
// 同时把「志愿时长」列并入活动记录导入名单；部长团中名单外但有记录的负责人只进汇总表。
// 注意：activity-stats.js 会重写导入名单，重跑它之后需要再跑本脚本。
// 用法: node scripts/volunteer-hours.js [志愿时长.zip] [导入名单.xlsx] [负责人名单.xlsx] [输出目录] [--dry-run]
const fs = require('fs');
const os = require('os');
const path = require('path');
const yauzl = require('yauzl');
const XLSX = require('xlsx');

const HOME = os.homedir();
const DRY_RUN = process.argv.includes('--dry-run');
const cliArgs = process.argv.slice(2).filter(arg => arg !== '--dry-run');
const zipPath = cliArgs[0] || path.join(HOME, '志愿时长.zip');
const importPath = cliArgs[1] || path.join(HOME, '校学生会2026秋-导入名单.xlsx');
const leaderPath = cliArgs[2] || path.join(HOME, '主席团及负责人姓名学号.xlsx');
const outDir = cliArgs[3] || HOME;
const summaryPath = path.join(outDir, '校学生会2026秋-志愿时长统计.xlsx');
const LEADER_NOTE = '负责人名单，学号未查到，未写入导入名单';
const HOUR_HEADERS = ['项目时长', '志愿时长', '总计', '时长'];

const roundHours = value => Math.round(value * 10) / 10;
const cellText = value => String(value == null ? '' : value).trim();

function collectZip(filePath) {
  return new Promise((resolve, reject) => {
    const files = [];
    yauzl.open(filePath, { lazyEntries: true }, (err, zip) => {
      if (err) return reject(err);
      zip.on('error', reject);
      zip.on('entry', entry => {
        if (entry.fileName.endsWith('/')) return zip.readEntry();
        if (!/\.(xls|xlsx)$/i.test(entry.fileName)) return zip.readEntry();
        zip.openReadStream(entry, (err2, stream) => {
          if (err2) return reject(err2);
          const chunks = [];
          stream.on('error', reject);
          stream.on('data', chunk => chunks.push(chunk));
          stream.on('end', () => {
            files.push({ name: entry.fileName, buffer: Buffer.concat(chunks) });
            zip.readEntry();
          });
        });
      });
      zip.on('end', () => resolve(files));
      zip.readEntry();
    });
  });
}

// 单张「活动时长录入表」：取前 5 行内含 姓名 与 项目时长/总计 等表头的行为准
function parseHourFile(file) {
  const wb = XLSX.read(file.buffer, { type: 'buffer' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) throw new Error(`${file.name} 没有工作表`);
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
  let headerIndex = -1;
  let nameCol = -1;
  let phoneCol = -1;
  let hourCol = -1;
  for (let index = 0; index < Math.min(aoa.length, 5); index += 1) {
    const labels = aoa[index].map(cellText);
    const foundName = labels.indexOf('姓名');
    if (foundName < 0) continue;
    let foundHour = -1;
    for (const header of HOUR_HEADERS) {
      foundHour = labels.findIndex(label => label === header || label.startsWith(header));
      if (foundHour >= 0) break;
    }
    if (foundHour < 0) continue;
    headerIndex = index;
    nameCol = foundName;
    phoneCol = labels.indexOf('联系方式');
    hourCol = foundHour;
    break;
  }
  if (headerIndex < 0) throw new Error(`${file.name} 缺少「姓名」与「项目时长」表头`);
  const rows = [];
  for (const row of aoa.slice(headerIndex + 1)) {
    const name = cellText(row[nameCol]);
    if (!name) continue;
    const hours = Number(row[hourCol]);
    rows.push({
      name,
      phone: phoneCol >= 0 ? cellText(row[phoneCol]) : '',
      hours: Number.isFinite(hours) ? hours : 0,
    });
  }
  return rows;
}

function readRoster(filePath) {
  const book = XLSX.readFile(filePath, { cellStyles: true, cellNF: true });
  const sheetName = book.SheetNames.includes('students') ? 'students' : book.SheetNames[0];
  const ws = book.Sheets[sheetName];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
  const header = (aoa[0] || []).map(cellText);
  const idCol = header.indexOf('学号');
  const nameCol = header.indexOf('姓名');
  const deptCol = header.indexOf('部门');
  if (idCol < 0 || nameCol < 0) throw new Error(`${filePath} 缺少「学号」或「姓名」列`);
  const people = [];
  const byName = new Map();
  const ids = new Set();
  for (let index = 1; index < aoa.length; index += 1) {
    const id = cellText(aoa[index][idCol]);
    const name = cellText(aoa[index][nameCol]);
    if (!id && !name) continue;
    if (!name) throw new Error(`第 ${index + 1} 行缺少姓名`);
    if (byName.has(name)) throw new Error(`名单姓名重复：${name}`);
    if (id && ids.has(id)) throw new Error(`名单学号重复：${id}`);
    const person = { id, name, dept: deptCol >= 0 ? cellText(aoa[index][deptCol]) : '', order: people.length };
    people.push(person);
    byName.set(name, person);
    if (id) ids.add(id);
  }
  return { book, sheetName, ws, aoa, header, people, byName };
}

// 负责人名单「名单汇总」：表头在前 10 行内动态定位（部门／类别 / 姓名 / 学号）
function readLeaders(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const book = XLSX.readFile(filePath);
  const ws = book.Sheets['名单汇总'] || book.Sheets[book.SheetNames[0]];
  if (!ws) return [];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
  let headerIndex = -1;
  for (let index = 0; index < Math.min(aoa.length, 10); index += 1) {
    const labels = aoa[index].map(cellText);
    if (labels.includes('姓名') && labels.some(label => label.includes('部门'))) {
      headerIndex = index;
      break;
    }
  }
  if (headerIndex < 0) return [];
  const header = aoa[headerIndex].map(cellText);
  const nameCol = header.indexOf('姓名');
  const idCol = header.indexOf('学号');
  const deptCol = header.findIndex(label => label.includes('部门'));
  const leaders = [];
  for (const row of aoa.slice(headerIndex + 1)) {
    const name = cellText(row[nameCol]);
    if (!name) continue;
    const id = cellText(row[idCol]);
    leaders.push({ name, id: id === '未查到' ? '' : id, dept: deptCol >= 0 ? cellText(row[deptCol]) : '' });
  }
  return leaders;
}

function backupFile(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  let target = `${filePath}.bak-${stamp}`;
  let suffix = 2;
  while (fs.existsSync(target)) target = `${filePath}.bak-${stamp}-${suffix++}`;
  fs.copyFileSync(filePath, target);
  return target;
}

function writeAtomic(book, filePath) {
  const tmp = `${filePath}.tmp-${process.pid}.xlsx`;
  XLSX.writeFile(book, tmp);
  fs.renameSync(tmp, filePath);
}

async function main() {
  if (!fs.existsSync(zipPath)) throw new Error(`找不到压缩包：${zipPath}`);
  if (!fs.existsSync(importPath)) throw new Error(`找不到导入名单：${importPath}`);

  const files = (await collectZip(zipPath)).sort((a, b) => a.name.localeCompare(b.name));
  if (files.length === 0) throw new Error('压缩包内没有 xls/xlsx 文件');

  const people = new Map();
  const phoneToName = new Map();
  const fileStats = [];
  let totalRows = 0;
  let totalHours = 0;

  for (const file of files) {
    const rows = parseHourFile(file);
    const names = new Set();
    let fileHours = 0;
    for (const row of rows) {
      totalRows += 1;
      totalHours += row.hours;
      fileHours += row.hours;
      names.add(row.name);
      const entry = people.get(row.name) || { name: row.name, phones: new Set(), hours: 0, files: new Set() };
      if (row.phone) {
        entry.phones.add(row.phone);
        const existing = phoneToName.get(row.phone);
        if (existing && existing !== row.name) throw new Error(`同一手机号对应多个姓名：${row.phone}（${existing} / ${row.name}）`);
        phoneToName.set(row.phone, row.name);
      }
      entry.hours += row.hours;
      entry.files.add(file.name);
      people.set(row.name, entry);
    }
    fileStats.push({ file: file.name, rows: rows.length, people: names.size, hours: fileHours });
  }

  for (const entry of people.values()) {
    if (entry.phones.size > 1) throw new Error(`同一姓名对应多个手机号：${entry.name}（${[...entry.phones].join(' / ')}）`);
  }

  const roster = readRoster(importPath);
  const matched = [];
  const unmatched = [];
  let matchedHours = 0;
  for (const entry of people.values()) {
    const person = roster.byName.get(entry.name);
    if (!person) {
      unmatched.push(entry);
      continue;
    }
    matchedHours += entry.hours;
    matched.push({ ...person, hours: roundHours(entry.hours), files: entry.files.size });
  }
  matched.sort((a, b) => a.order - b.order);
  unmatched.sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name, 'zh'));

  const leaders = readLeaders(leaderPath);
  const leaderRows = [];
  for (const leader of leaders) {
    if (roster.byName.has(leader.name)) continue;
    const entry = people.get(leader.name);
    if (!entry || entry.hours <= 0) continue;
    leaderRows.push({ ...leader, hours: roundHours(entry.hours), files: entry.files.size, note: LEADER_NOTE });
  }
  leaderRows.sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name, 'zh'));

  const unmatchedHours = roundHours(totalHours - matchedHours);
  const summaryRows = matched.length + leaderRows.length;
  console.log(`文件：${files.length} 个，数据行 ${totalRows}，人员 ${people.size}，总时长 ${roundHours(totalHours)}h`);
  console.log(`名单内：${matched.length} 人，${roundHours(matchedHours)}h；名单外：${unmatched.length} 人，${unmatchedHours}h`);
  if (leaderRows.length > 0) {
    console.log(`负责人补充：${leaderRows.map(row => `${row.name} ${row.hours}h`).join('、')}（${LEADER_NOTE}）`);
  }
  console.log(`名单外明细：${unmatched.map(entry => `${entry.name}(${roundHours(entry.hours)})`).join('、') || '无'}`);

  if (DRY_RUN) {
    console.log(`dry-run：将生成 ${summaryPath}（汇总 ${summaryRows} 行）并写入 ${importPath} 的「志愿时长」列，未改动文件`);
    return;
  }

  const summaryAoa = [['学号', '姓名', '部门', '志愿时长', '参与活动数', '备注']];
  for (const row of matched) summaryAoa.push([row.id, row.name, row.dept, row.hours, row.files, '']);
  for (const row of leaderRows) summaryAoa.push([row.id || '', row.name, row.dept, row.hours, row.files, row.note]);
  const sourceAoa = [['文件', '数据行数', '人数', '总时长']];
  for (const stat of fileStats) sourceAoa.push([stat.file.split('/').pop(), stat.rows, stat.people, roundHours(stat.hours)]);
  sourceAoa.push(['合计', totalRows, people.size, roundHours(totalHours)]);

  const summaryBook = XLSX.utils.book_new();
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryAoa);
  summarySheet['!cols'] = [{ wch: 14 }, { wch: 12 }, { wch: 18 }, { wch: 10 }, { wch: 12 }, { wch: 38 }];
  XLSX.utils.book_append_sheet(summaryBook, summarySheet, '志愿时长汇总');
  const sourceSheet = XLSX.utils.aoa_to_sheet(sourceAoa);
  sourceSheet['!cols'] = [{ wch: 42 }, { wch: 10 }, { wch: 8 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(summaryBook, sourceSheet, '来源明细');

  const summaryBackup = backupFile(summaryPath);
  writeAtomic(summaryBook, summaryPath);
  if (summaryBackup) console.log(`已备份旧统计表：${summaryBackup}`);

  const importBook = roster.book;
  const importSheet = roster.ws;
  let hoursCol = roster.header.indexOf('志愿时长');
  if (hoursCol < 0) hoursCol = roster.header.length;
  const hoursColumnAoa = [['志愿时长']];
  for (let index = 1; index < roster.aoa.length; index += 1) {
    const name = cellText(roster.aoa[index][roster.header.indexOf('姓名')]);
    const person = name ? people.get(name) : null;
    hoursColumnAoa.push([person ? roundHours(person.hours) : 0]);
  }
  XLSX.utils.sheet_add_aoa(importSheet, hoursColumnAoa, { origin: { r: 0, c: hoursCol } });
  const widths = Array.isArray(importSheet['!cols']) ? importSheet['!cols'].slice() : [];
  while (widths.length < hoursCol) widths.push({ wch: 10 });
  widths[hoursCol] = { wch: 10 };
  importSheet['!cols'] = widths;

  const importBackup = backupFile(importPath);
  writeAtomic(importBook, importPath);
  console.log(`已备份旧导入名单：${importBackup}`);
  console.log(`输出：${summaryPath}（汇总 ${summaryRows} 行 / 来源 ${fileStats.length} 行）`);
  console.log(`输出：${importPath}（新增「志愿时长」列，共 ${roster.aoa.length - 1} 行）`);
}

main().catch(error => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
