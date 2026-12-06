#!/usr/bin/env node
// 把工作名单生成年度回顾的完整 20 列导入名单：
// - 入会日期留空（导入时按默认日期处理）；
// - 活动一/二按名单内参与频次取前二，0 次隐藏两页回忆、1 次隐藏第二页；日期/工作留空；
// - 伙伴人数固定 373（337 部门成员 + 37 负责人 - 自己）；
// - 保留工作名单的关键词/寄语/隐藏页（负责人 15-message），并补录范馨蔚关键词。
// 注意：activity-stats.js 重写工作名单后，先跑 merge-keyword-message.js，再跑本脚本。
// 用法: node scripts/build-final-import.js [工作名单.xlsx] [活动统计.xlsx] [完整导入名单.xlsx] [--dry-run]
const fs = require('fs');
const os = require('os');
const path = require('path');
const XLSX = require('xlsx');

const HOME = os.homedir();
const DRY_RUN = process.argv.includes('--dry-run');
const cliArgs = process.argv.slice(2).filter(arg => arg !== '--dry-run');
const workingPath = cliArgs[0] || path.join(HOME, '校学生会2026秋-导入名单.xlsx');
const statsPath = cliArgs[1] || path.join(HOME, '校学生会2026秋-活动统计.xlsx');
const outputPath = cliArgs[2] || path.join(HOME, '校学生会2026秋-完整导入名单.xlsx');

const PARTNER_COUNT = 373; // 337 部门成员 + 37 主席团/负责人 - 自己
const MANUAL_KEYWORDS = new Map([
  ['2500016852', '清评礼序统筹者'], // 范馨蔚
]);
const HEADERS = [
  '学号', '姓名', '部门', '入会日期', '志愿时长', '活动次数', '活动记录',
  '活动一名称', '活动一日期', '活动一工作',
  '活动二名称', '活动二日期', '活动二工作',
  '伙伴人数', '学期关键词', '部长寄语', '部长署名', '背景图目录', '背景音乐', '隐藏页面',
];
const PAGE_ORDER = [
  '01-cover', '02-timeline-1', '03-timeline-2', '03-hours', '04-story-beyond-time',
  '02-story-start', '06-story-before', '07-memory-1', '08-story-beyond-lens',
  '09-memory-2', '10-story-blank', '11-partners', '12-story-familiar',
  '14-story-growth', '15-message', '16-story-finale',
];

const cellText = value => String(value == null ? '' : value).trim();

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

function readWorking(filePath) {
  const workbook = XLSX.readFile(filePath, { cellStyles: true, cellNF: true });
  const sheetName = workbook.SheetNames.includes('students') ? 'students' : workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
  const header = (aoa[0] || []).map(cellText);
  return { workbook, sheetName, sheet, aoa, header };
}

function readActivityOrder(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const workbook = XLSX.readFile(filePath);
  const sheet = workbook.Sheets['活动汇总'] || workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) return [];
  const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
  const order = [];
  for (const row of aoa.slice(1)) {
    const name = cellText(row[0]);
    if (!name || name === '活动名称' || name.startsWith('合计') || name.startsWith('说明：')) continue;
    order.push(name);
  }
  return order;
}

function parseHidden(value) {
  const map = { '07': '07-memory-1', '09': '09-memory-2', '15': '15-message' };
  return cellText(value)
    .split(/[^A-Za-z0-9_-]+/)
    .filter(Boolean)
    .map(token => map[token] || token);
}

function sortHidden(keys) {
  return [...keys].sort((a, b) => {
    const ai = PAGE_ORDER.indexOf(a);
    const bi = PAGE_ORDER.indexOf(b);
    return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi) || a.localeCompare(b);
  });
}

function main() {
  if (!fs.existsSync(workingPath)) throw new Error(`找不到工作名单：${workingPath}`);
  const working = readWorking(workingPath);
  const header = working.header;
  const col = label => header.indexOf(label);
  const idCol = col('学号');
  const nameCol = col('姓名');
  const deptCol = col('部门');
  const countCol = col('活动次数');
  const recordCol = col('活动记录');
  const hoursCol = col('志愿时长');
  const keywordCol = col('学期关键词');
  const messageCol = col('部长寄语');
  const hiddenCol = col('隐藏页面');
  if ([idCol, nameCol, deptCol, recordCol, keywordCol, messageCol, hiddenCol].some(index => index < 0)) {
    throw new Error('工作名单缺少学号/姓名/部门/活动记录/学期关键词/部长寄语/隐藏页面列');
  }

  const people = working.aoa.slice(1).filter(row => cellText(row[idCol]));
  const activitiesByPerson = new Map();
  const frequency = new Map();
  let countMismatch = 0;
  for (const row of people) {
    const id = cellText(row[idCol]);
    const activities = [...new Set(cellText(row[recordCol]).split('、').map(cellText).filter(Boolean))];
    activitiesByPerson.set(id, activities);
    for (const activity of activities) frequency.set(activity, (frequency.get(activity) || 0) + 1);
    if (countCol >= 0 && Number(cellText(row[countCol]) || 0) !== activities.length) countMismatch += 1;
  }

  const activityOrder = readActivityOrder(statsPath);
  const orderIndex = new Map(activityOrder.map((name, index) => [name, index]));
  const stats = { zero: 0, one: 0, twoPlus: 0 };
  const hiddenStats = { memory7: 0, memory9: 0, message15: 0 };
  const rows = [];
  for (const row of people) {
    const id = cellText(row[idCol]);
    const name = cellText(row[nameCol]);
    const department = cellText(row[deptCol]);
    const activities = (activitiesByPerson.get(id) || []).slice().sort((a, b) => {
      const countDiff = (frequency.get(b) || 0) - (frequency.get(a) || 0);
      if (countDiff !== 0) return countDiff;
      const ai = orderIndex.has(a) ? orderIndex.get(a) : 999;
      const bi = orderIndex.has(b) ? orderIndex.get(b) : 999;
      return ai - bi || a.localeCompare(b, 'zh');
    });
    if (activities.length === 0) stats.zero += 1;
    else if (activities.length === 1) stats.one += 1;
    else stats.twoPlus += 1;

    const hidden = new Set(parseHidden(row[hiddenCol]));
    if (activities.length === 0) {
      hidden.add('07-memory-1');
      hidden.add('09-memory-2');
    } else if (activities.length === 1) {
      hidden.add('09-memory-2');
    }
    if (hidden.has('07-memory-1')) hiddenStats.memory7 += 1;
    if (hidden.has('09-memory-2')) hiddenStats.memory9 += 1;
    if (hidden.has('15-message')) hiddenStats.message15 += 1;

    const activity1 = activities[0] || '';
    const activity2 = activities[1] || '';
    const keyword = MANUAL_KEYWORDS.get(id) || cellText(row[keywordCol]);
    const message = cellText(row[messageCol]);
    rows.push([
      id, name, department, '', row[hoursCol] ?? '', activities.length, cellText(row[recordCol]),
      activity1, '', '',
      activity2, '', '',
      PARTNER_COUNT, keyword, message, '', '', '',
      sortHidden(hidden).join('、'),
    ]);
  }

  console.log(`工作名单：${people.length} 人；活动次数分布：0 次 ${stats.zero}、1 次 ${stats.one}、2 次及以上 ${stats.twoPlus}`);
  console.log(`活动记录与活动次数不一致：${countMismatch} 行`);
  console.log(`隐藏页：07-memory-1 ${hiddenStats.memory7} 人、09-memory-2 ${hiddenStats.memory9} 人、15-message ${hiddenStats.message15} 人`);
  console.log(`伙伴人数：${PARTNER_COUNT}；输出列数：${HEADERS.length}`);
  if (countMismatch > 0) console.log('提示：活动次数以活动记录拆分后的实际条数输出');

  const byLength = length => rows.find(item => {
    const id = item[0];
    return (activitiesByPerson.get(id) || []).length === length;
  });
  for (const length of [0, 1, 3]) {
    const sample = byLength(length);
    if (!sample) continue;
    console.log(`\n--- ${length} 个活动：${sample[1]}（${sample[0]}）`);
    console.log('活动记录：', sample[6] || '(空)');
    console.log('活动一：', sample[7] || '(空)', '| 活动二：', sample[10] || '(空)');
    console.log('隐藏页面：', sample[19] || '(空)');
  }
  const fan = rows.find(item => item[0] === '2500016852');
  if (fan) {
    console.log(`\n--- 范馨蔚（2500016852）`);
    console.log('关键词：', fan[14] || '(空)');
    console.log('活动一：', fan[7] || '(空)', '| 活动二：', fan[10] || '(空)');
    console.log('隐藏页面：', fan[19] || '(空)');
  }
  const leader = rows.find(item => (item[19] || '').includes('15-message'));
  if (leader) {
    console.log(`\n--- 负责人样例 ${leader[1]}（${leader[0]}）`);
    console.log('关键词：', leader[14] || '(空)', '| 寄语：', leader[15] || '(空)');
    console.log('隐藏页面：', leader[19] || '(空)');
  }

  if (DRY_RUN) {
    console.log(`\ndry-run：未写入 ${outputPath}，工作名单未修改`);
    return;
  }

  const fanRow = working.aoa.findIndex((row, index) => index > 0 && cellText(row[idCol]) === '2500016852');
  if (fanRow > 0 && cellText(working.aoa[fanRow][keywordCol]) !== '清评礼序统筹者') {
    working.aoa[fanRow][keywordCol] = '清评礼序统筹者';
    XLSX.utils.sheet_add_aoa(working.sheet, [['清评礼序统筹者']], { origin: { r: fanRow, c: keywordCol } });
    const backup = backupFile(workingPath);
    writeAtomic(working.workbook, workingPath);
    console.log(`\n已补录范馨蔚关键词，工作名单备份：${backup}`);
  }

  const outputBook = XLSX.utils.book_new();
  const outputSheet = XLSX.utils.aoa_to_sheet([HEADERS, ...rows]);
  outputSheet['!cols'] = [14, 12, 20, 12, 10, 10, 60, 30, 12, 20, 30, 12, 20, 10, 18, 60, 60, 14, 14, 18]
    .map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(outputBook, outputSheet, 'students');
  const outputBackup = fs.existsSync(outputPath) ? backupFile(outputPath) : null;
  writeAtomic(outputBook, outputPath);
  if (outputBackup) console.log(`完整名单旧文件备份：${outputBackup}`);
  console.log(`输出：${outputPath}（${rows.length} 人，20 列）`);
}

try {
  main();
} catch (error) {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
}
