#!/usr/bin/env node
// 统计成员活动参与：9 个部门名单 xlsx + 14 份活动认证 docx + 十佳时长表 xlsx
// 用法: node scripts/activity-stats.js [数据 zip] [输出目录] [负责人名单.xlsx（可选）] [活动时长表.xlsx（可选）] [活动名称（可选）]
// 负责人名单：sheet「名单汇总」，表头含 部门／类别 / 姓名 / 学号；标黄行暂不纳入
// 活动时长表：表头含 姓名 与 总计* 列，总计 > 0 视为参与；活动名称缺省取文件名（去掉「场次与时长」）
const fs = require('fs');
const os = require('os');
const path = require('path');
const yauzl = require('yauzl');
const XLSX = require('xlsx');

const TEN_ACTIVITY = '十佳初赛/复活赛';
const TEST_ID = '11111111111';
const SKIP_FILL_RGB = /^FFF0D4$/i;
const BAD_NAME = /^(?:成员|团队|分工|活动|名称|主办|部门|北京大学学生会|统筹|场务|推送|摄影|主持|中控|舞台|赛务|外务|外联|内联|宣传|监察|策划|负责|带队|总结|编辑|制作|联络|总务|前期|美工|回顾|问卷|信息|文创|新媒体|执行导演|综合支持|新闻稿|组长|核心区|图书|读库|当当|猜书|画像|校园卡|图书馆|正版|编程|使用指南)/;

const normName = value => String(value == null ? '' : value).replace(/\s+/g, '');
const cellText = value => String(value == null ? '' : value).trim();

function collectZip(zipPath) {
  return new Promise((resolve, reject) => {
    const files = {};
    yauzl.open(zipPath, { lazyEntries: true }, (err, zip) => {
      if (err) return reject(err);
      zip.on('error', reject);
      zip.on('entry', entry => {
        if (entry.fileName.endsWith('/')) return zip.readEntry();
        if (!/\.(xlsx|docx)$/i.test(entry.fileName)) return zip.readEntry();
        zip.openReadStream(entry, (err2, stream) => {
          if (err2) return reject(err2);
          const chunks = [];
          stream.on('error', reject);
          stream.on('data', chunk => chunks.push(chunk));
          stream.on('end', () => {
            files[entry.fileName] = Buffer.concat(chunks);
            zip.readEntry();
          });
        });
      });
      zip.on('end', () => resolve(files));
      zip.readEntry();
    });
  });
}

function docxLines(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (err, zip) => {
      if (err) return reject(err);
      let xml = '';
      zip.on('error', reject);
      zip.on('entry', entry => {
        if (entry.fileName !== 'word/document.xml') return zip.readEntry();
        zip.openReadStream(entry, (err2, stream) => {
          if (err2) return reject(err2);
          const chunks = [];
          stream.on('error', reject);
          stream.on('data', chunk => chunks.push(chunk));
          stream.on('end', () => {
            xml = Buffer.concat(chunks).toString('utf8');
            zip.readEntry();
          });
        });
      });
      zip.on('end', () => resolve(toLines(xml)));
      zip.readEntry();
    });
  });
}

function toLines(xml) {
  let text = xml
    .replace(/<w:tab[^>]*\/>/g, ' ')
    .replace(/<\/w:tc>/g, ' | ')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<\/w:p>/g, '\n');
  text = text
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  return text
    .split('\n')
    .map(line => line.replace(/[ \t\u3000]+/g, ' ').trim())
    .filter(Boolean);
}

function sheetRows(buffer, preferred) {
  const book = XLSX.read(buffer, { type: 'buffer' });
  const name = book.SheetNames.includes(preferred) ? preferred : book.SheetNames[0];
  return XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, defval: '', raw: true });
}

function findHeaderRow(rows, required) {
  for (let i = 0; i < Math.min(rows.length, 10); i += 1) {
    const cells = rows[i].map(cellText);
    if (required.every(name => cells.includes(name))) return i;
  }
  return -1;
}

function parseRosters(files) {
  const departments = [];
  const people = new Map();
  const nameToIds = new Map();
  for (const fileName of Object.keys(files)) {
    if (!/\.xlsx$/i.test(fileName) || /十佳/.test(fileName)) continue;
    const dept = fileName.split('/').pop().replace(/\.xlsx$/i, '').replace(/\(\d+\)$/, '').trim();
    const rows = sheetRows(files[fileName], 'students');
    const headerIndex = findHeaderRow(rows, ['学号', '姓名']);
    if (headerIndex < 0) throw new Error(`名单缺少「学号 / 姓名」表头：${fileName}`);
    const header = rows[headerIndex].map(cellText);
    const idCol = header.indexOf('学号');
    const nameCol = header.indexOf('姓名');
    const ids = [];
    for (const row of rows.slice(headerIndex + 1)) {
      const id = cellText(row[idCol]);
      const name = normName(row[nameCol]);
      if (!id && !name) continue;
      if (!id || !name) throw new Error(`名单行缺少学号或姓名：${fileName}`);
      if (!people.has(id)) {
        people.set(id, { id, name, departments: [], activities: new Set(), tenScenes: 0, ten: false });
        if (!nameToIds.has(name)) nameToIds.set(name, new Set());
        nameToIds.get(name).add(id);
      }
      const person = people.get(id);
      if (!person.departments.includes(dept)) person.departments.push(dept);
      ids.push(id);
    }
    departments.push({ name: dept, ids });
  }
  return { departments, people, nameToIds };
}

function isSkipMarked(sheet, row, fromCol, toCol) {
  for (let c = fromCol; c <= toCol; c += 1) {
    const cell = sheet[XLSX.utils.encode_cell({ r: row, c })];
    const style = cell && cell.s;
    if (!style || style.patternType === 'none') continue;
    const rgb = style.fgColor && style.fgColor.rgb;
    if (rgb && SKIP_FILL_RGB.test(rgb)) return true;
  }
  return false;
}

function readLeaderRoster(rosterPath) {
  const book = XLSX.readFile(rosterPath, { cellStyles: true });
  const sheetName = book.SheetNames.includes('名单汇总') ? '名单汇总' : book.SheetNames[0];
  const sheet = book.Sheets[sheetName];
  const range = XLSX.utils.decode_range(sheet['!ref']);
  const rowCells = row => {
    const cells = [];
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const cell = sheet[XLSX.utils.encode_cell({ r: row, c })];
      cells.push(cell ? cellText(cell.v) : '');
    }
    return cells;
  };
  let headerRow = -1;
  let header = [];
  for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 9); r += 1) {
    const cells = rowCells(r);
    if (cells.includes('姓名') && cells.includes('学号')) {
      headerRow = r;
      header = cells;
      break;
    }
  }
  if (headerRow < 0) throw new Error(`负责人名单缺少「姓名 / 学号」表头：${rosterPath}`);
  const nameCol = header.indexOf('姓名');
  const idCol = header.indexOf('学号');
  const deptIndex = header.findIndex(name => name.includes('部门'));
  const deptCol = deptIndex >= 0 ? deptIndex : -1;
  const leaders = [];
  for (let r = headerRow + 1; r <= range.e.r; r += 1) {
    if (isSkipMarked(sheet, r, range.s.c, range.e.c)) continue;
    const cells = rowCells(r);
    const name = normName(cells[nameCol]);
    const id = cellText(cells[idCol]);
    const dept = deptCol >= 0 ? cellText(cells[deptCol]) : '';
    if (!name) continue;
    if (!id || id === '未查到' || !dept) continue;
    leaders.push({ id, name, dept });
  }
  return leaders;
}

function mergeLeaderRoster(leaders, departments, people, nameToIds) {
  const deptByName = new Map(departments.map(dept => [dept.name, dept]));
  for (const leader of leaders) {
    if (!deptByName.has(leader.dept)) {
      const dept = { name: leader.dept, ids: [] };
      departments.push(dept);
      deptByName.set(leader.dept, dept);
    }
    const dept = deptByName.get(leader.dept);
    if (!people.has(leader.id)) {
      people.set(leader.id, { id: leader.id, name: leader.name, departments: [], activities: new Set(), tenScenes: 0, ten: false });
      if (!nameToIds.has(leader.name)) nameToIds.set(leader.name, new Set());
      nameToIds.get(leader.name).add(leader.id);
    }
    const person = people.get(leader.id);
    if (!person.departments.includes(leader.dept)) person.departments.push(leader.dept);
    dept.ids.push(leader.id);
  }
}

function isNameToken(token) {
  if (!token || /[0-9A-Za-z]/.test(token) || BAD_NAME.test(token)) return false;
  if (token.includes('·')) return token.length >= 3 && token.length <= 12;
  return token.length >= 2 && token.length <= 4;
}

function parseNameTokens(text) {
  return String(text)
    .replace(/\s+/g, '')
    .split(/[、,，;；]+/)
    .filter(isNameToken);
}

function findSections(lines) {
  const sections = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!/团队成员分工/.test(lines[i])) continue;
    const section = [];
    for (let j = i; j < lines.length; j += 1) {
      const line = lines[j];
      if (j > i && /^北京大学学生会/.test(line)) break;
      section.push(line);
    }
    sections.push(section);
  }
  return sections;
}

function fallbackActivityName(fileName) {
  return fileName
    .split('/').pop()
    .replace(/\.docx$/i, '')
    .replace(/^\d+_/, '')
    .trim();
}

async function parseDocx(fileName, buffer) {
  const lines = await docxLines(buffer);
  const activityLine = lines.find(line => line.startsWith('活动名称：'));
  const activity = activityLine
    ? activityLine.replace('活动名称：', '').trim()
    : fallbackActivityName(fileName);
  const names = new Set();
  for (const section of findSections(lines)) {
    let lastHadNames = false;
    for (const line of section) {
      if (/^团队成员分工/.test(line)) {
        lastHadNames = false;
        continue;
      }
      if (/[：:]/.test(line)) {
        for (const part of line.split(/[；;]/)) {
          const index = part.search(/[：:]/);
          if (index < 0) continue;
          const tokens = parseNameTokens(part.slice(index + 1));
          for (const name of tokens) names.add(name);
          lastHadNames = tokens.length > 0 || lastHadNames;
        }
      } else if (lastHadNames) {
        const tokens = parseNameTokens(line);
        for (const name of tokens) names.add(name);
        if (tokens.length === 0) lastHadNames = false;
      }
    }
  }
  return { fileName, activity, names: [...names] };
}

function parseTen(files, people, nameToIds) {
  const fileName = Object.keys(files).find(name => /\.xlsx$/i.test(name) && /十佳/.test(name));
  if (!fileName) return { matched: 0, unmatched: new Map(), skippedTest: 0 };
  const rows = sheetRows(files[fileName], 'Sheet');
  const headerIndex = findHeaderRow(rows, ['学号', '姓名', '参与场次']);
  if (headerIndex < 0) throw new Error('十佳表缺少「学号 / 姓名 / 参与场次」表头');
  const header = rows[headerIndex].map(cellText);
  const idCol = header.indexOf('学号');
  const nameCol = header.indexOf('姓名');
  const deptCol = header.indexOf('院系');
  const sceneCol = header.indexOf('参与场次');
  const groups = new Map();
  let skippedTest = 0;
  for (const row of rows.slice(headerIndex + 1)) {
    const id = cellText(row[idCol]);
    const name = normName(row[nameCol]);
    if (!id && !name) continue;
    if (id === TEST_ID || /^1{6,}$/.test(id)) {
      skippedTest += 1;
      continue;
    }
    const key = id || `name:${name}`;
    if (!groups.has(key)) {
      groups.set(key, { id, name, dept: deptCol >= 0 ? cellText(row[deptCol]) : '', scenes: new Set() });
    }
    const group = groups.get(key);
    for (const scene of cellText(row[sceneCol]).split(/[┋|；;、]/).map(item => item.trim()).filter(Boolean)) {
      group.scenes.add(scene);
    }
  }
  let matched = 0;
  const unmatched = new Map();
  for (const group of groups.values()) {
    let person = people.get(group.id);
    if (!person && group.name) {
      const ids = nameToIds.get(group.name);
      if (ids && ids.size === 1) person = people.get([...ids][0]);
    }
    if (person) {
      person.activities.add(TEN_ACTIVITY);
      person.ten = true;
      person.tenScenes = Math.max(person.tenScenes, group.scenes.size);
      matched += 1;
      continue;
    }
    const key = group.name || group.id;
    if (!unmatched.has(key)) unmatched.set(key, { name: group.name, id: group.id, dept: group.dept, activities: new Set() });
    unmatched.get(key).activities.add(TEN_ACTIVITY);
  }
  return { matched, unmatched, skippedTest };
}

function parseActivityHours(filePath) {
  const book = XLSX.readFile(filePath);
  const sheet = book.Sheets[book.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true });
  const headerIndex = rows.findIndex(row => row.map(cellText).includes('姓名'));
  if (headerIndex < 0) throw new Error(`活动时长表缺少「姓名」表头：${filePath}`);
  const header = rows[headerIndex].map(cellText);
  const nameCol = header.indexOf('姓名');
  const totalCol = header.findIndex(name => /^总计/.test(name));
  if (totalCol < 0) throw new Error(`活动时长表缺少「总计」表头：${filePath}`);
  const names = [];
  for (const row of rows.slice(headerIndex + 1)) {
    const name = normName(row[nameCol]);
    if (!name) continue;
    if ((Number(row[totalCol]) || 0) <= 0) continue;
    names.push(name);
  }
  return names;
}

function pad(value) {
  return String(value).padStart(2, '0');
}

async function main() {
  const zipPath = process.argv[2] || path.join(os.homedir(), '校学生会2026秋数据.zip');
  const outDir = process.argv[3] || os.homedir();
  const leaderRosterPath = process.argv[4] || '';
  const activityHoursPath = process.argv[5] || '';
  const activityNameArg = process.argv[6] || '';
  if (!fs.existsSync(zipPath)) {
    console.error(`找不到数据包：${zipPath}`);
    process.exit(1);
  }
  if (leaderRosterPath && !fs.existsSync(leaderRosterPath)) {
    console.error(`找不到负责人名单：${leaderRosterPath}`);
    process.exit(1);
  }
  if (activityHoursPath && !fs.existsSync(activityHoursPath)) {
    console.error(`找不到活动时长表：${activityHoursPath}`);
    process.exit(1);
  }
  fs.mkdirSync(outDir, { recursive: true });

  const files = await collectZip(zipPath);
  const { departments, people, nameToIds } = parseRosters(files);
  if (leaderRosterPath) {
    const before = people.size;
    mergeLeaderRoster(readLeaderRoster(leaderRosterPath), departments, people, nameToIds);
    console.log(`负责人名单：纳入 ${people.size - before} 人（标黄行已跳过）`);
  }
  const docxFiles = Object.keys(files).filter(name => /\.docx$/i.test(name));

  const activityOrder = [];
  const activityNames = [];
  const activityMatched = new Map();
  const activityUnmatched = new Map();
  const unmatched = new Map();

  for (const fileName of docxFiles) {
    const parsed = await parseDocx(fileName, files[fileName]);
    const activity = parsed.activity;
    activityNames.push(activity);
    activityOrder.push(activity);
    activityMatched.set(activity, new Set());
    const missing = new Set();
    for (const name of parsed.names) {
      const ids = nameToIds.get(name);
      if (ids && ids.size > 0) {
        for (const id of ids) {
          const person = people.get(id);
          person.activities.add(activity);
          activityMatched.get(activity).add(id);
        }
      } else {
        missing.add(name);
        if (!unmatched.has(name)) unmatched.set(name, { name, id: '', dept: '', activities: new Set() });
        unmatched.get(name).activities.add(activity);
      }
    }
    activityUnmatched.set(activity, missing);
  }

  activityNames.push(TEN_ACTIVITY);
  activityOrder.push(TEN_ACTIVITY);
  activityMatched.set(TEN_ACTIVITY, new Set());
  const ten = parseTen(files, people, nameToIds);
  for (const person of people.values()) {
    if (person.ten) activityMatched.get(TEN_ACTIVITY).add(person.id);
  }
  for (const entry of ten.unmatched.values()) {
    if (!unmatched.has(entry.name)) unmatched.set(entry.name, { name: entry.name, id: '', dept: '', activities: new Set() });
    const target = unmatched.get(entry.name);
    target.id = entry.id || target.id;
    target.dept = entry.dept || target.dept;
    for (const activity of entry.activities) target.activities.add(activity);
  }
  activityUnmatched.set(TEN_ACTIVITY, new Set(ten.unmatched.keys()));

  if (activityHoursPath) {
    const activity = activityNameArg.trim()
      || path.basename(activityHoursPath).replace(/\.xlsx$/i, '').replace(/场次与时长$/i, '').trim();
    const names = parseActivityHours(activityHoursPath);
    activityNames.push(activity);
    activityOrder.push(activity);
    activityMatched.set(activity, new Set());
    const missing = new Set();
    for (const name of names) {
      const ids = nameToIds.get(name);
      if (ids && ids.size > 0) {
        for (const id of ids) {
          const person = people.get(id);
          person.activities.add(activity);
          activityMatched.get(activity).add(id);
        }
      } else {
        missing.add(name);
        if (!unmatched.has(name)) unmatched.set(name, { name, id: '', dept: '', activities: new Set() });
        unmatched.get(name).activities.add(activity);
      }
    }
    activityUnmatched.set(activity, missing);
    console.log(`附加活动：${activity}，名单内 ${activityMatched.get(activity).size} 人，名单外 ${missing.size} 人`);
  }

  const activityIndex = new Map(activityOrder.map((name, index) => [name, index]));
  const personActivities = person => [...person.activities]
    .sort((a, b) => (activityIndex.get(a) ?? 999) - (activityIndex.get(b) ?? 999));
  const departmentIndex = new Map(departments.map((dept, index) => [dept.name, index]));
  const peopleSorted = [...people.values()].sort((a, b) => {
    const ai = departmentIndex.get(a.departments[0]) ?? 999;
    const bi = departmentIndex.get(b.departments[0]) ?? 999;
    return ai - bi || a.id.localeCompare(b.id);
  });

  const matchedParticipants = [...people.values()].filter(person => person.activities.size > 0);
  const participationTotal = matchedParticipants.reduce((sum, person) => sum + person.activities.size, 0);

  const deptAoa = [[
    '部门', '名单行数', '唯一人数', '参与活动人数', '活动参与人次',
    '人均活动数', '0 次', '1 次', '2 次', '3 次', '4 次及以上',
  ]];
  for (const dept of departments) {
    const uniqueIds = [...new Set(dept.ids)];
    const counts = uniqueIds.map(id => people.get(id).activities.size);
    const participants = counts.filter(count => count > 0).length;
    const participations = counts.reduce((sum, count) => sum + count, 0);
    const dist = [0, 0, 0, 0, 0];
    for (const count of counts) dist[Math.min(count, 4)] += 1;
    deptAoa.push([
      dept.name, dept.ids.length, uniqueIds.length, participants, participations,
      uniqueIds.length ? Number((participations / uniqueIds.length).toFixed(2)) : 0,
      dist[0], dist[1], dist[2], dist[3], dist[4],
    ]);
  }
  {
    const counts = [...people.values()].map(person => person.activities.size);
    const uniqueIds = [...people.keys()];
    const participants = counts.filter(count => count > 0).length;
    const participations = counts.reduce((sum, count) => sum + count, 0);
    const dist = [0, 0, 0, 0, 0];
    for (const count of counts) dist[Math.min(count, 4)] += 1;
    const rosterRows = departments.reduce((sum, dept) => sum + dept.ids.length, 0);
    deptAoa.push([
      '合计（全局去重）', rosterRows, uniqueIds.length, participants, participations,
      Number((participations / uniqueIds.length).toFixed(2)),
      dist[0], dist[1], dist[2], dist[3], dist[4],
    ]);
    deptAoa.push(['说明：部门行按名单归属统计，19 位跨部门人员在各自主部门各计一次；合计行为全局去重。']);
  }

  const activityAoa = [['活动名称', '名单内参与人数', '名单外人数', '总参与人数', '名单内参与率', '备注']];
  for (const activity of activityOrder) {
    const matched = activityMatched.get(activity).size;
    const missing = activityUnmatched.get(activity).size;
    const notes = [];
    if (missing > 0) notes.push(`含 ${missing} 名名单外人员`);
    if (activity === TEN_ACTIVITY) {
      notes.push(`剔除测试行 ${ten.skippedTest} 行`);
    }
    activityAoa.push([
      activity, matched, missing, matched + missing,
      `${(matched / people.size * 100).toFixed(1)}%`, notes.join('；'),
    ]);
  }
  {
    const matched = matchedParticipants.length;
    const missing = unmatched.size;
    activityAoa.push([
      '合计（按人去重）', matched, missing, matched + missing,
      `${(matched / people.size * 100).toFixed(1)}%`,
      `活动参与人次 ${participationTotal}（名单内）`,
    ]);
    activityAoa.push(['说明：活动行按活动统计，同一人参加多个活动会在多行出现；合计行为按人去重。']);
  }

  const personAoa = [['学号', '姓名', '部门', '活动次数', '活动记录', '十佳参与场次数', '跨部门']];
  for (const person of peopleSorted) {
    const activities = personActivities(person);
    personAoa.push([
      person.id,
      person.name,
      person.departments.join('、'),
      activities.length,
      activities.join('、'),
      person.ten ? person.tenScenes : '',
      person.departments.length > 1 ? '是' : '',
    ]);
  }

  const listAoa = [['活动名称', '学号', '姓名', '部门', '是否名单内', '备注']];
  for (const activity of activityOrder) {
    const matchedIds = [...activityMatched.get(activity)].sort((a, b) => a.localeCompare(b));
    for (const id of matchedIds) {
      const person = people.get(id);
      listAoa.push([activity, person.id, person.name, person.departments.join('、'), '是', '']);
    }
    const missingNames = [...activityUnmatched.get(activity)].sort((a, b) => a.localeCompare(b, 'zh'));
    for (const name of missingNames) {
      const entry = unmatched.get(name);
      listAoa.push([
        activity,
        entry && entry.id ? entry.id : '',
        name,
        entry && entry.dept ? entry.dept : '名单外',
        '否',
        '名单外',
      ]);
    }
  }

  const missingAoa = [['姓名', '出现活动数', '活动列表', '学号', '院系', '备注']];
  const missingList = [...unmatched.values()].sort((a, b) =>
    b.activities.size - a.activities.size || a.name.localeCompare(b.name, 'zh'));
  for (const entry of missingList) {
    missingAoa.push([
      entry.name,
      entry.activities.size,
      personActivities(entry).join('、'),
      entry.id || '',
      entry.dept || '',
      '名单外',
    ]);
  }

  const importAoa = [['学号', '姓名', '部门', '活动次数', '活动记录']];
  for (const person of peopleSorted) {
    const activities = personActivities(person);
    importAoa.push([
      person.id,
      person.name,
      person.departments.join('、'),
      activities.length,
      activities.join('、'),
    ]);
  }

  const summaryPath = path.join(outDir, '校学生会2026秋-活动统计.xlsx');
  const importPath = path.join(outDir, '校学生会2026秋-导入名单.xlsx');

  const summaryBook = XLSX.utils.book_new();
  const sheets = [
    ['部门汇总', deptAoa, [12, 10, 10, 12, 14, 12, 8, 8, 8, 8, 12]],
    ['活动汇总', activityAoa, [34, 16, 12, 12, 14, 32]],
    ['人员明细', personAoa, [14, 12, 20, 10, 60, 14, 8]],
    ['活动名单', listAoa, [34, 14, 12, 20, 10, 10]],
    ['未匹配人员', missingAoa, [12, 10, 40, 14, 18, 10]],
  ];
  for (const [name, aoa, widths] of sheets) {
    const sheet = XLSX.utils.aoa_to_sheet(aoa);
    sheet['!cols'] = widths.map(wch => ({ wch }));
    XLSX.utils.book_append_sheet(summaryBook, sheet, name);
  }
  XLSX.writeFile(summaryBook, summaryPath);

  const importBook = XLSX.utils.book_new();
  const importSheet = XLSX.utils.aoa_to_sheet(importAoa);
  importSheet['!cols'] = [{ wch: 14 }, { wch: 12 }, { wch: 20 }, { wch: 10 }, { wch: 60 }];
  XLSX.utils.book_append_sheet(importBook, importSheet, 'students');
  XLSX.writeFile(importBook, importPath);

  const cross = [...people.values()].filter(person => person.departments.length > 1).length;
  console.log(`名单：${departments.length} 个部门，${departments.reduce((sum, d) => sum + d.ids.length, 0)} 行，${people.size} 人（跨部门 ${cross} 人）`);
  console.log(`活动：${activityOrder.length} 个（docx ${docxFiles.length} + 十佳 1${activityHoursPath ? ' + 附加 1' : ''}）`);
  console.log(`十佳：${activityMatched.get(TEN_ACTIVITY).size} 人匹配，名单外 ${ten.unmatched.size} 人，剔除测试行 ${ten.skippedTest} 行`);
  console.log(`名单内参与：${matchedParticipants.length} / ${people.size} 人，活动参与人次 ${participationTotal}`);
  console.log(`名单外：${unmatched.size} 人`);
  console.log(`输出：${summaryPath}`);
  console.log(`输出：${importPath}`);
}

main().catch(error => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
