#!/usr/bin/env node
// 把「关键词与寄语」部门表合并进活动记录导入名单：
// - 按学号匹配；双部门成员的关键词用「、」合并，每份寄语后加「——<部门>负责人」；
// - 单人成员同样加部门落款；非空值覆盖已有值，空白值不覆盖；
// - 只新增/更新「学期关键词」「部长寄语」两列，保留原 A–F 列。
// 注意：activity-stats.js 会重写导入名单，重跑它之后需要再执行本脚本。
// 用法: node scripts/merge-keyword-message.js [关键词目录] [导入名单.xlsx] [--dry-run]
const fs = require('fs');
const os = require('os');
const path = require('path');
const XLSX = require('xlsx');

const HOME = os.homedir();
const DRY_RUN = process.argv.includes('--dry-run');
const cliArgs = process.argv.slice(2).filter(arg => arg !== '--dry-run');
const keywordDir = cliArgs[0] || path.join(HOME, '校学生会2026秋-关键词与寄语');
const importPath = cliArgs[1] || path.join(HOME, '校学生会2026秋-导入名单.xlsx');
const KEYWORD_HEADER = '学期关键词';
const MESSAGE_HEADER = '部长寄语';

const cellText = value => String(value == null ? '' : value).trim();

function readDepartmentFile(filePath, fileOrder) {
  const workbook = XLSX.readFile(filePath);
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error(`${filePath} 没有工作表`);
  const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
  let headerIndex = -1;
  let idCol = -1;
  let nameCol = -1;
  let keywordCol = -1;
  let messageCol = -1;
  for (let index = 0; index < Math.min(aoa.length, 5); index += 1) {
    const labels = aoa[index].map(cellText);
    const foundId = labels.indexOf('学号');
    const foundName = labels.indexOf('姓名');
    const foundKeyword = labels.indexOf(KEYWORD_HEADER);
    const foundMessage = labels.indexOf(MESSAGE_HEADER);
    if (foundId >= 0 && foundName >= 0 && foundKeyword >= 0 && foundMessage >= 0) {
      headerIndex = index;
      idCol = foundId;
      nameCol = foundName;
      keywordCol = foundKeyword;
      messageCol = foundMessage;
      break;
    }
  }
  if (headerIndex < 0) throw new Error(`${filePath} 缺少「学号/姓名/学期关键词/部长寄语」表头`);
  const department = path.basename(filePath).replace(/\.xlsx?$/i, '').trim();
  const rows = [];
  for (let index = headerIndex + 1; index < aoa.length; index += 1) {
    const id = cellText(aoa[index][idCol]);
    if (!id) continue;
    rows.push({
      id,
      name: cellText(aoa[index][nameCol]),
      keyword: cellText(aoa[index][keywordCol]),
      message: cellText(aoa[index][messageCol]),
      department,
      fileOrder,
      rowOrder: index,
    });
  }
  return rows;
}

function readRoster(filePath) {
  const workbook = XLSX.readFile(filePath, { cellStyles: true, cellNF: true });
  const sheetName = workbook.SheetNames.includes('students') ? 'students' : workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
  const header = (aoa[0] || []).map(cellText);
  const idCol = header.indexOf('学号');
  const nameCol = header.indexOf('姓名');
  const deptCol = header.indexOf('部门');
  if (idCol < 0 || nameCol < 0) throw new Error(`${filePath} 缺少「学号」或「姓名」列`);
  const people = [];
  const byId = new Map();
  for (let index = 1; index < aoa.length; index += 1) {
    const id = cellText(aoa[index][idCol]);
    if (!id) continue;
    if (byId.has(id)) throw new Error(`导入名单学号重复：${id}`);
    const person = {
      id,
      name: cellText(aoa[index][nameCol]),
      department: deptCol >= 0 ? cellText(aoa[index][deptCol]) : '',
      rowIndex: index,
    };
    people.push(person);
    byId.set(id, person);
  }
  return { workbook, sheetName, sheet, aoa, header, people, byId };
}

function mergeEntries(list, departmentText) {
  const departmentOrder = departmentText.split('、').map(cellText).filter(Boolean);
  const ordered = list.slice().sort((a, b) => {
    const ai = departmentOrder.indexOf(a.department);
    const bi = departmentOrder.indexOf(b.department);
    const left = ai < 0 ? 999 : ai;
    const right = bi < 0 ? 999 : bi;
    return left - right || a.fileOrder - b.fileOrder || a.rowOrder - b.rowOrder;
  });
  const keywords = [];
  const seenKeywords = new Set();
  for (const entry of ordered) {
    if (!entry.keyword || seenKeywords.has(entry.keyword)) continue;
    seenKeywords.add(entry.keyword);
    keywords.push(entry.keyword);
  }
  const messages = ordered
    .filter(entry => entry.message)
    .map(entry => `${entry.message}\n——${entry.department}负责人`);
  return { keywords: keywords.join('、'), message: messages.join('\n\n'), entries: ordered.length };
}

function backupFile(filePath) {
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

function main() {
  if (!fs.existsSync(keywordDir)) throw new Error(`找不到关键词目录：${keywordDir}`);
  if (!fs.existsSync(importPath)) throw new Error(`找不到导入名单：${importPath}`);

  const files = fs.readdirSync(keywordDir)
    .filter(name => /\.xlsx?$/i.test(name))
    .sort((a, b) => a.localeCompare(b, 'zh'));
  if (files.length === 0) throw new Error('关键词目录里没有 xlsx 文件');

  const entries = [];
  let skippedFiles = 0;
  files.forEach((name, index) => {
    try {
      entries.push(...readDepartmentFile(path.join(keywordDir, name), index));
    } catch (error) {
      skippedFiles += 1;
      console.warn(`跳过 ${name}：${error.message}`);
    }
  });

  const roster = readRoster(importPath);
  const byId = new Map();
  let nameMismatches = [];
  let outsideRoster = [];
  for (const entry of entries) {
    const person = roster.byId.get(entry.id);
    if (!person) {
      outsideRoster.push(entry);
      continue;
    }
    if (entry.name !== person.name) {
      nameMismatches.push({ id: entry.id, file: entry.department, expected: person.name, actual: entry.name });
      continue;
    }
    if (!byId.has(entry.id)) byId.set(entry.id, []);
    byId.get(entry.id).push(entry);
  }

  const merged = new Map();
  let dual = 0;
  let single = 0;
  for (const [id, list] of byId) {
    if (list.length > 1) dual += 1;
    else single += 1;
    const person = roster.byId.get(id);
    merged.set(id, mergeEntries(list, person.department));
  }

  const noData = roster.people.length - merged.size;
  const emptyKeyword = [...merged.values()].filter(item => !item.keywords).length;
  const emptyMessage = [...merged.values()].filter(item => !item.message).length;

  console.log(`文件：${files.length}（跳过 ${skippedFiles}）`);
  console.log(`数据行：${entries.length}；唯一学号：${byId.size}；名单匹配：${merged.size}`);
  console.log(`名单外：${outsideRoster.length}；姓名不一致：${nameMismatches.length}`);
  console.log(`双部门：${dual}；单部门：${single}；无数据成员：${noData}`);
  console.log(`关键词非空：${merged.size - emptyKeyword}；寄语非空：${merged.size - emptyMessage}`);
  if (outsideRoster.length > 0) {
    console.log('名单外明细：', outsideRoster.map(item => `${item.name}(${item.id})`).join('、'));
  }
  if (nameMismatches.length > 0) {
    console.log('姓名不一致：', nameMismatches.map(item => `${item.id} 名单=${item.expected} 文件=${item.actual}`).join('；'));
  }

  for (const sampleName of ['李祎珩', '张家豪', '景皓']) {
    const person = roster.people.find(item => item.name === sampleName);
    const item = person && merged.get(person.id);
    if (!item) continue;
    console.log(`\n--- ${sampleName}（${person.id}）`);
    console.log('关键词：', item.keywords);
    console.log('寄语：');
    console.log(item.message);
  }

  if (DRY_RUN) {
    console.log(`\ndry-run：未写入 ${importPath}`);
    return;
  }

  const workbook = roster.workbook;
  const sheet = roster.sheet;
  const aoa = roster.aoa;
  const header = roster.header;
  let keywordCol = header.indexOf(KEYWORD_HEADER);
  let messageCol = header.indexOf(MESSAGE_HEADER);
  if (keywordCol < 0 || messageCol < 0) {
    let next = Math.max(header.length, (aoa[0] || []).length);
    if (keywordCol < 0) keywordCol = next++;
    if (messageCol < 0) messageCol = next++;
  }

  const writeColumn = (col, title, selector) => {
    const column = [[title]];
    for (let index = 1; index < aoa.length; index += 1) {
      const id = cellText(aoa[index][header.indexOf('学号')]);
      const existing = cellText(aoa[index][col]);
      const item = id ? merged.get(id) : null;
      const incoming = item ? selector(item) : '';
      column.push([incoming || existing]);
    }
    XLSX.utils.sheet_add_aoa(sheet, column, { origin: { r: 0, c: col } });
  };

  writeColumn(keywordCol, KEYWORD_HEADER, item => item.keywords);
  writeColumn(messageCol, MESSAGE_HEADER, item => item.message);

  const widths = Array.isArray(sheet['!cols']) ? sheet['!cols'].slice() : [];
  const ensureWidth = (index, wch) => {
    while (widths.length < index) widths.push({ wch: 10 });
    if (!widths[index]) widths[index] = { wch };
  };
  ensureWidth(keywordCol, 18);
  ensureWidth(messageCol, 70);
  sheet['!cols'] = widths;

  const backup = backupFile(importPath);
  writeAtomic(workbook, importPath);
  console.log(`\n已备份：${backup}`);
  console.log(`输出：${importPath}（学期关键词 / 部长寄语）`);
}

try {
  main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}
