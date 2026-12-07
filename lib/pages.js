// 页面注册表：页面类型固定，数量/顺序/启用可配置。
// 背景图槽位直接使用页面 key（成员目录/<key>.(jpg|png|...)）。
const pageRename = require('./page-rename');

const DEFAULT_TYPES = {
  cover: '封面',
  stat: '数字统计',
  activities: '活动列表',
  memory: '活动回忆',
  partners: '同行伙伴',
  keyword: '学期关键词',
  message: '部长寄语',
  story: '统一文案',
  timeline: '活动一览',
};

const PAGE_KEY_RE = /^[A-Za-z0-9_-]{1,40}$/;
const TITLE_MAX = 32;
const STORY_MARKER = 'pages_story_v1';
const STORY_MARKER_DONE = '1';

const STORY_START = {
  kicker: '共同的起点',
  title: '还记得那一天吗',
  date: '2026年9月14日',
  paragraphs: [
    '2026年9月14日，我们有了一个共同的身份：校学生会的一员。',
    '那时，身边的面孔还不太熟悉，许多工作，也还不知道该从哪里开始。这份回顾的故事，就从那一天讲起。',
  ],
  footer: '',
};

const STORY_BEYOND_TIME = {
  kicker: '时间之外',
  title: '还有一些付出没有单位',
  date: '',
  paragraphs: [
    '小时，可以记录服务的长度。但有些认真，很难换算成一个数字。',
    '是准备时多想的一步，是交接时多确认的一句话，是发现问题后，愿意再试一次的耐心。',
    '读到这些数字时，我们也想记得数字之外的你。',
  ],
  footer: '',
};

const STORY_BEFORE = {
  kicker: '开场之前',
  title: '故事从准备时就开始了',
  date: '',
  paragraphs: [
    '回望这一学期，每一场活动，都从一个最初的想法慢慢展开。',
    '我们一起讨论、完善方案，再分头行动，把每一项准备落到实处。从纸上的构想，到眼前的现场，活动的模样，也在大家的忙碌中渐渐清晰。',
    '那些让同学们记住的精彩瞬间，就这样，在一次次准备中酝酿，在彼此的配合中成为现实。',
    '接下来，让我们把镜头转向一次工作的现场。',
  ],
  footer: '',
};

const STORY_BEYOND_LENS = {
  kicker: '镜头之外',
  title: '也有你的位置',
  date: '',
  paragraphs: [
    '一张合照，定格了相聚的瞬间。镜头之外，还有许多值得记住的身影。',
    '有人在台前投入演出，有人在现场协调照应，有人在人群散去后，留下来收好物资、整理场地。',
    '一场活动，从开始到结束，都有大家忙碌的身影。回想起来，那些精彩的画面让人难忘，那些默默付出的身影，也让人心生暖意。',
  ],
  footer: '',
};

const STORY_BLANK = {
  kicker: '留一点空白',
  title: '也想问问你过得好吗',
  date: '',
  paragraphs: [
    '回顾到这里，也想把目光从工作移回你身上。这一学期，你过得怎么样？在课业、生活和学生会工作之间，我们都在摸索适合自己的节奏，也难免有忙不过来的时候。',
    '希望在这里，遇到难处，有人和你一起想办法；忙不过来，有人愿意搭一把手。需要休息的时候，你也能安心慢下来，给自己留一点时间。',
  ],
  footer: '',
};

const STORY_FAMILIAR = {
  kicker: '慢慢熟悉',
  title: '从名字到伙伴',
  date: '',
  paragraphs: [
    '最初，我们只是名单上的一个个名字。后来，名字有了声音和表情，也有了一起经历过的故事。',
    '一次讨论，一次配合，一次“我来帮你”。一个集体的温度，就在这些相处里，慢慢积累起来。',
  ],
  footer: '',
};

const STORY_GROWTH = {
  kicker: '关于成长',
  title: '允许自己慢慢来',
  date: '',
  paragraphs: [
    '成长，藏在许多具体的小事里。是第一次独立完成任务后的踏实，是鼓起勇气说出想法的那一刻，也是遇到困难时，学会开口，和伙伴一起寻找办法。',
    '希望你在一次次尝试中积累经验，也一点点了解自己，找到喜欢的事、前行的方向。',
  ],
  footer: '',
};

const STORY_FINALE = {
  kicker: '尾声',
  title: '下一程也愿你自在生长',
  date: '',
  paragraphs: [
    '2026年9月14日，我们开始了这一学期的同行。',
    '回望这一路，谢谢你付出的时间与心力，谢谢你认真接下的每一项任务，也谢谢你带来的想法和热情，让我们的集体欣欣向荣。',
    '新的学期，愿你能尝试自己感兴趣的事，更从容地表达自己的想法，也能在忙碌之中，留出时间，照顾好自己。',
    '很高兴，这一学期与你同行。下学期，我们继续一起向前。',
  ],
  footer: '北京大学学生会{{reportTerm}}回顾',
};

const DEFAULT_PAGES = [
  { key: '01-cover', type: 'cover', title: '封面｜你的学期回顾', config: {}, position: 1 },
  { key: '02-story-start', type: 'story', title: '共同的起点｜还记得那一天吗', config: STORY_START, position: 2 },
  { key: '03-hours', type: 'stat', title: '志愿时长｜你投入的时间', config: { field: 'volunteerHours' }, position: 3 },
  { key: '04-story-beyond-time', type: 'story', title: '时间之外｜还有一些付出没有单位', config: STORY_BEYOND_TIME, position: 4 },
  { key: '05-activities', type: 'activities', title: '活动足迹｜你参与的精彩', config: {}, position: 5 },
  { key: '06-story-before', type: 'story', title: '开场之前｜故事从准备时就开始了', config: STORY_BEFORE, position: 6 },
  { key: '07-memory-1', type: 'memory', title: '活动回忆①｜定格一次投入', config: { index: 1 }, position: 7 },
  { key: '08-story-beyond-lens', type: 'story', title: '镜头之外｜也有你的位置', config: STORY_BEYOND_LENS, position: 8 },
  { key: '09-memory-2', type: 'memory', title: '活动回忆②｜再看一个瞬间', config: { index: 2 }, position: 9 },
  { key: '10-story-blank', type: 'story', title: '留一点空白｜也想问问你过得好吗', config: STORY_BLANK, position: 10 },
  { key: '11-partners', type: 'partners', title: '同行伙伴｜这一学期，我们一起', config: {}, position: 11 },
  { key: '12-story-familiar', type: 'story', title: '慢慢熟悉｜从名字到伙伴', config: STORY_FAMILIAR, position: 12 },
  { key: '13-keyword', type: 'keyword', title: '学期关键词｜我们记得这样的你', config: {}, position: 13 },
  { key: '14-story-growth', type: 'story', title: '关于成长｜允许自己慢慢来', config: STORY_GROWTH, position: 14 },
  { key: '15-message', type: 'message', title: '部长寄语｜有些话想对你说', config: {}, position: 15 },
  { key: '16-story-finale', type: 'story', title: '尾声｜下一程也愿你自在生长', config: STORY_FINALE, position: 16 },
];

// 修订版 16 页：关键词开篇、全体活动一览两页，后半段沿用原叙事顺序。
// 页面 key 保持稳定（01-cover 复用为关键词页），只调整 position / type / 文案。
const REVISED_STORY_START = {
  ...STORY_START,
  paragraphs: [
    '2026年9月14日，我们有了一个共同的身份：校学生会的一员。',
    '那时，身边的面孔还不太熟悉，许多工作，也还不知道该从哪里开始。回望这些活动与付出，我们也想再记起最初相遇的那一天。',
  ],
};

const REVISED_STORY_FINALE = {
  ...STORY_FINALE,
  footer: '【北京大学学生会】{{reportTerm}}回顾',
};

const TIMELINE_1_CONFIG = {
  part: 1,
  kicker: '全体活动一览',
  title: '这一学期，我们一起走过',
  date: '',
  paragraphs: ['这一学期，学生会的故事，在一场场活动中展开。'],
  footer: '',
};

const TIMELINE_2_CONFIG = {
  part: 2,
  kicker: '全体活动一览',
  title: '沿着时间，继续向前',
  date: '',
  paragraphs: ['沿着时间往前，还有这些值得记住的现场。'],
  footer: '这些名字，串起了学生会这一学期的共同记忆。',
};

const REVISED_POSITIONS = {
  '03-hours': 4,
  '04-story-beyond-time': 5,
  '02-story-start': 6,
  '06-story-before': 7,
  '07-memory-1': 8,
  '08-story-beyond-lens': 9,
  '09-memory-2': 10,
  '10-story-blank': 11,
  '11-partners': 12,
  '12-story-familiar': 13,
  '14-story-growth': 14,
  '15-message': 15,
  '16-story-finale': 16,
};

const REVISED_PAGES = [
  { key: '01-cover', type: 'keyword', title: '学期关键词｜我们记得这样的你', config: {}, position: 1 },
  { key: '02-timeline-1', type: 'timeline', title: '全体活动一览①｜这一学期，我们一起走过', config: TIMELINE_1_CONFIG, position: 2 },
  { key: '03-timeline-2', type: 'timeline', title: '全体活动一览②｜沿着时间，继续向前', config: TIMELINE_2_CONFIG, position: 3 },
  ...DEFAULT_PAGES
    .filter(page => !['01-cover', '05-activities', '13-keyword'].includes(page.key))
    .map(page => ({
      ...page,
      config: page.key === '02-story-start'
        ? REVISED_STORY_START
        : page.key === '16-story-finale'
          ? REVISED_STORY_FINALE
          : page.config,
      position: REVISED_POSITIONS[page.key],
    })),
].sort((a, b) => a.position - b.position);

const OLD_DEFAULT_PAGES = [
  { key: '01-cover', type: 'cover', title: '封面｜你的年度回顾' },
  { key: '02-hours', type: 'stat', title: '志愿时长｜你投入的时间' },
  { key: '03-activities', type: 'activities', title: '活动足迹｜你参与的精彩' },
  { key: '04-memory-1', type: 'memory', title: '活动回忆①｜定格一次投入' },
  { key: '05-memory-2', type: 'memory', title: '活动回忆②｜再看一个瞬间' },
  { key: '06-partners', type: 'partners', title: '同行伙伴｜这一年，我们一起' },
  { key: '07-keyword', type: 'keyword', title: '年度关键词｜属于你的部门身份' },
  { key: '08-message', type: 'message', title: '部长寄语｜把温暖带向下一年' },
];

const OLD_TO_NEW_KEY = {
  '02-hours': '03-hours',
  '03-activities': '05-activities',
  '04-memory-1': '07-memory-1',
  '05-memory-2': '09-memory-2',
  '06-partners': '11-partners',
  '07-keyword': '13-keyword',
  '08-message': '15-message',
};

function cloneConfig(config) {
  return JSON.parse(JSON.stringify(config || {}));
}

function defaultPages() {
  return DEFAULT_PAGES.map(page => ({
    ...page,
    config: cloneConfig(page.config),
    enabled: true,
    typeLabel: DEFAULT_TYPES[page.type],
  }));
}

// 修订版默认页：用于「全部页面都停用」时的兜底，保证成员端仍渲染新结构
function revisedPages() {
  return REVISED_PAGES.map(page => ({
    ...page,
    config: cloneConfig(page.config),
    enabled: true,
    typeLabel: DEFAULT_TYPES[page.type],
  }));
}

function parseRow(row) {
  let config = {};
  try {
    config = JSON.parse(row.config || '{}');
  } catch {
    config = {};
  }
  const type = Object.prototype.hasOwnProperty.call(DEFAULT_TYPES, row.type) ? row.type : 'message';
  return {
    key: row.key,
    type,
    typeLabel: DEFAULT_TYPES[type],
    title: row.title,
    position: Number(row.position) || 0,
    enabled: Boolean(row.enabled),
    config: normalizeConfig(type, config, false).config,
  };
}

function storyText(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

function storyParagraphs(raw) {
  const list = Array.isArray(raw) ? raw : (typeof raw === 'string' ? raw.split(/\r?\n\s*\r?\n/) : []);
  return list.map(item => String(item ?? '').trim()).filter(Boolean);
}

function normalizeConfig(type, raw, strict) {
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_TYPES, type)) {
    return strict ? { error: '页面类型不合法' } : { config: {} };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return strict ? { error: '页面配置格式不对' } : { config: {} };
  }
  if (type === 'stat') {
    const field = raw.field === 'activityCount' ? 'activityCount' : raw.field === 'volunteerHours' ? 'volunteerHours' : null;
    if (!field) return strict ? { error: '数字页配置只能是 volunteerHours 或 activityCount' } : { config: { field: 'volunteerHours' } };
    return { config: { field } };
  }
  if (type === 'memory') {
    const index = raw.index === 2 ? 2 : raw.index === 1 ? 1 : null;
    if (!index) return strict ? { error: '活动回忆页配置只能是 1 或 2' } : { config: { index: 1 } };
    return { config: { index } };
  }
  if (type === 'story' || type === 'timeline') {
    const limits = { kicker: 40, title: 60, date: 30, footer: 160 };
    const config = {};
    for (const [key, max] of Object.entries(limits)) {
      if (raw[key] === undefined || raw[key] === null) {
        config[key] = '';
        continue;
      }
      if (typeof raw[key] !== 'string') {
        if (strict) return { error: `统一页 ${key} 需为文本` };
        continue;
      }
      const value = storyText(raw[key], max);
      if (strict && String(raw[key]).trim().length > max) return { error: `统一页 ${key} 不能超过 ${max} 字` };
      config[key] = value;
    }
    if (raw.paragraphs === undefined || raw.paragraphs === null) {
      config.paragraphs = [];
    } else if (typeof raw.paragraphs !== 'string' && !Array.isArray(raw.paragraphs)) {
      if (strict) return { error: '统一页正文需为段落数组' };
      config.paragraphs = [];
    } else {
      config.paragraphs = storyParagraphs(raw.paragraphs);
    }
    if (strict && config.paragraphs.length > 8) return { error: '统一页正文最多 8 段' };
    if (strict && config.paragraphs.some(item => item.length > 400)) return { error: '统一页单段不能超过 400 字' };
    if (strict && config.paragraphs.join('\n\n').length > 2000) return { error: '统一页正文总长不能超过 2000 字' };
    config.paragraphs = config.paragraphs.slice(0, 8).map(item => item.slice(0, 400));
    if (type === 'timeline') {
      const part = Number(raw.part);
      if (!Number.isInteger(part) || part < 1 || part > 99) {
        return strict
          ? { error: '活动一览页分页需为 1–99 的整数' }
          : { config: { ...config, part: 1 } };
      }
      config.part = part;
    }
    return { config };
  }
  return { config: {} };
}

function normalizeTitle(value) {
  const title = String(value ?? '').trim();
  return title && title.length <= TITLE_MAX ? title : null;
}

const SEASONS = new Set(['spring', 'fall']);

function normalizeSeason(value) {
  const season = String(value || '').trim().toLowerCase();
  return SEASONS.has(season) ? season : null;
}

function seasonFromTerm(value) {
  const matched = /^(\d{4})\s*年\s*(春|秋)季学期$/.exec(String(value || '').trim());
  if (!matched) return null;
  return { year: matched[1], season: matched[2] === '春' ? 'spring' : 'fall' };
}

function reportTermFor(year, season) {
  return spaceDigitChinese(`${year}年${season === 'spring' ? '春季' : '秋季'}学期`);
}

function defaultReportSeason(now = new Date()) {
  const month = now.getMonth() + 1;
  return month >= 2 && month <= 7 ? 'spring' : 'fall';
}

function defaultReportTerm(now = new Date()) {
  return reportTermFor(now.getFullYear(), defaultReportSeason(now));
}

const DEFAULT_JOIN_DATE_KEY = 'default_join_date';

function parseJoinDate(value) {
  const textValue = String(value ?? '').trim();
  if (!textValue) return null;
  const patterns = [
    /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/,
    /^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日$/,
    /^(\d{4})(\d{2})(\d{2})$/,
  ];
  for (const pattern of patterns) {
    const matched = pattern.exec(textValue);
    if (!matched) continue;
    const year = Number(matched[1]);
    const month = Number(matched[2]);
    const day = Number(matched[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
    const pad = n => String(n).padStart(2, '0');
    return `${year}-${pad(month)}-${pad(day)}`;
  }
  return null;
}

function spaceDigitChinese(value) {
  return String(value ?? '')
    .replace(/(\d)(?=[\u4e00-\u9fff])/g, '$1 ')
    .replace(/([\u4e00-\u9fff])(?=\d)/g, '$1 ');
}

function normalizeDefaultJoinDate(value) {
  const text = String(value ?? '').trim();
  if (!text) return { value: '' };
  const iso = parseJoinDate(text);
  if (!iso) return { error: '默认入会日期格式不对，请用 YYYY-MM-DD' };
  return { value: iso };
}

function formatJoinDateText(value) {
  const iso = parseJoinDate(value);
  if (!iso) return '';
  const [year, month, day] = iso.split('-');
  return spaceDigitChinese(`${year}年${Number(month)}月${Number(day)}日`);
}

function getDefaultJoinDate(db) {
  const stored = String(getSetting(db, DEFAULT_JOIN_DATE_KEY, '') || '');
  return parseJoinDate(stored) || '';
}

// 老库没有这个设置时，用 02-story-start 现有日期作为初始默认值。
function ensureDefaultJoinDate(db) {
  if (db.prepare('SELECT 1 FROM settings WHERE key = ?').get(DEFAULT_JOIN_DATE_KEY)) return getDefaultJoinDate(db);
  let date = '';
  const row = db.prepare("SELECT config FROM pages WHERE key = '02-story-start'").get();
  if (row) {
    try {
      date = parseJoinDate(JSON.parse(row.config).date) || '';
    } catch {
      date = '';
    }
  }
  setSetting(db, DEFAULT_JOIN_DATE_KEY, date);
  return date;
}

function ensureTermSettings(db) {
  let year = getSetting(db, 'report_year', String(new Date().getFullYear()));
  let season = normalizeSeason(getSetting(db, 'report_season', ''));
  if (!season) {
    const parsed = seasonFromTerm(getSetting(db, 'report_term', ''));
    if (parsed) {
      year = parsed.year;
      season = parsed.season;
    } else {
      season = defaultReportSeason();
    }
  }
  setSetting(db, 'report_year', year);
  setSetting(db, 'report_season', season);
  setSetting(db, 'report_term', reportTermFor(year, season));
  return { year, season, term: reportTermFor(year, season) };
}

function listPages(db) {
  return db.prepare('SELECT * FROM pages ORDER BY position ASC, key ASC').all().map(parseRow);
}

// 全部禁用时回退到修订版默认 16 页，保证报告不会渲染空 Swiper
function enabledPages(db) {
  const enabled = listPages(db).filter(page => page.enabled);
  return enabled.length > 0 ? enabled : revisedPages();
}

function pageKeys(db) {
  return enabledPages(db).map(page => page.key);
}

function getPage(db, key) {
  const row = db.prepare('SELECT * FROM pages WHERE key = ?').get(key);
  return row ? parseRow(row) : null;
}

function createPage(db, input) {
  const type = String((input && input.type) || '');
  const checked = normalizeConfig(type, (input && input.config) || {}, true);
  if (checked.error) return { error: checked.error };
  const title = normalizeTitle(input && input.title);
  if (!title) return { error: '页面标题需为 1–32 个字符' };

  const base = `page-${type}-${Date.now().toString(36)}`;
  let key = base;
  let suffix = 1;
  while (db.prepare('SELECT 1 FROM pages WHERE key = ?').get(key)) key = `${base}-${suffix++}`;

  const position = (db.prepare('SELECT max(position) AS max FROM pages').get().max || 0) + 1;
  db.prepare('INSERT INTO pages (key, type, title, position, enabled, config) VALUES (?, ?, ?, ?, 1, ?)')
    .run(key, type, title, position, JSON.stringify(checked.config));
  return { page: getPage(db, key) };
}

function updatePage(db, key, input) {
  const existing = getPage(db, key);
  if (!existing) return { error: 'not_found' };
  const type = input && input.type !== undefined ? String(input.type) : existing.type;
  const checked = normalizeConfig(type, input && input.config !== undefined ? input.config : existing.config, true);
  if (checked.error) return { error: checked.error };
  const title = input && input.title !== undefined ? normalizeTitle(input.title) : existing.title;
  if (!title) return { error: '页面标题需为 1–32 个字符' };
  const enabled = input && input.enabled !== undefined ? Boolean(input.enabled) : existing.enabled;
  db.prepare('UPDATE pages SET type = ?, title = ?, enabled = ?, config = ? WHERE key = ?')
    .run(type, title, enabled ? 1 : 0, JSON.stringify(checked.config), key);
  return { page: getPage(db, key) };
}

function deletePage(db, key) {
  const info = db.prepare('DELETE FROM pages WHERE key = ?').run(key);
  return info.changes > 0 ? { success: true } : { error: 'not_found' };
}

function movePage(db, key, direction) {
  const all = listPages(db);
  const index = all.findIndex(page => page.key === key);
  if (index < 0) return { error: 'not_found' };
  const target = direction === 'up' ? index - 1 : direction === 'down' ? index + 1 : -1;
  if (target < 0 || target >= all.length) return { success: true };
  db.transaction(() => {
    const swap = all.slice();
    [swap[index], swap[target]] = [swap[target], swap[index]];
    const update = db.prepare('UPDATE pages SET position = ? WHERE key = ?');
    swap.forEach((page, i) => update.run(i + 1, page.key));
  })();
  return { success: true };
}

function getSetting(db, key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function setSetting(db, key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
  return getSetting(db, key);
}

function seed(db) {
  const total = db.prepare('SELECT count(*) AS c FROM pages').get().c;
  if (total === 0) {
    const insert = db.prepare('INSERT INTO pages (key, type, title, position, enabled, config) VALUES (?, ?, ?, ?, 1, ?)');
    db.transaction(() => {
      for (const page of DEFAULT_PAGES) insert.run(page.key, page.type, page.title, page.position, JSON.stringify(page.config));
    })();
    setSetting(db, STORY_MARKER, STORY_MARKER_DONE);
  }
  if (!db.prepare('SELECT 1 FROM settings WHERE key = ?').get('report_year')) {
    setSetting(db, 'report_year', String(new Date().getFullYear()));
  }
  ensureTermSettings(db);
}

// 旧默认 8 页 → 16 页：改个人页 key、搬迁素材/主题、插入统一页。
// 只处理页面集合、类型与顺序都与旧默认一致的环境；管理员自定义过页面时不自动迁移。
function migrateStoryPages(db) {
  const marker = db.prepare('SELECT value FROM settings WHERE key = ?').get(STORY_MARKER);
  if (marker) return { migrated: false, skipped: true };
  const rows = db.prepare('SELECT * FROM pages ORDER BY position ASC, key ASC').all();
  const oldKeySet = new Set(OLD_DEFAULT_PAGES.map(page => page.key));
  const oldRows = rows.filter(row => oldKeySet.has(row.key));
  const matches = oldRows.length === OLD_DEFAULT_PAGES.length
    && oldRows.every((row, index) => row.key === OLD_DEFAULT_PAGES[index].key && row.type === OLD_DEFAULT_PAGES[index].type);
  if (!matches) {
    setSetting(db, STORY_MARKER, 'skipped');
    console.log('[pages] 页面注册表缺少旧默认 8 页，跳过 16 页自动迁移');
    return { migrated: false, skipped: true };
  }
  const extraRows = rows.filter(row => !oldKeySet.has(row.key));
  // 迁移时顺手清理早期测试页；其余自定义页面保留但停用，避免打乱固定 16 页
  const testExtraRows = extraRows.filter(row => /^(newPageTest|测试页)/i.test(String(row.title || '')));
  const keptExtraRows = extraRows.filter(row => !testExtraRows.includes(row));

  const storyKeys = new Set(DEFAULT_PAGES.filter(page => page.type === 'story').map(page => page.key));
  if (rows.some(row => storyKeys.has(row.key))) {
    setSetting(db, STORY_MARKER, 'skipped');
    return { migrated: false, skipped: true };
  }

  const mapping = Object.entries(OLD_TO_NEW_KEY);
  try {
    pageRename.renamePageKeys(db, mapping);
  } catch (error) {
    console.error('[pages] 16 页迁移改名失败：', error.message);
    setSetting(db, STORY_MARKER, 'skipped');
    return { migrated: false, skipped: true };
  }

  const oldTitleByNewKey = new Map();
  for (const page of OLD_DEFAULT_PAGES) {
    const newKey = OLD_TO_NEW_KEY[page.key] || page.key;
    oldTitleByNewKey.set(newKey, page.title);
  }
  const titleByNewKey = new Map(DEFAULT_PAGES.map(page => [page.key, page.title]));
  const positionByKey = new Map(DEFAULT_PAGES.map(page => [page.key, page.position]));
  const insert = db.prepare('INSERT INTO pages (key, type, title, position, enabled, config) VALUES (?, ?, ?, ?, 1, ?)');
  const updateTitle = db.prepare('UPDATE pages SET title = ? WHERE key = ?');
  const updatePosition = db.prepare('UPDATE pages SET position = ? WHERE key = ?');

  db.transaction(() => {
    for (const page of DEFAULT_PAGES) {
      if (page.type !== 'story') continue;
      insert.run(page.key, page.type, page.title, page.position, JSON.stringify(page.config));
    }
    for (const page of OLD_DEFAULT_PAGES) {
      const newKey = OLD_TO_NEW_KEY[page.key] || page.key;
      const current = db.prepare('SELECT title FROM pages WHERE key = ?').get(newKey);
      if (current && current.title === page.title) updateTitle.run(titleByNewKey.get(newKey), newKey);
      updatePosition.run(positionByKey.get(newKey), newKey);
    }
    // 非默认页面：已知测试页删除；其余保留数据、停用并放到 16 页之后
    if (testExtraRows.length > 0) {
      const remove = db.prepare('DELETE FROM pages WHERE key = ?');
      for (const row of testExtraRows) remove.run(row.key);
    }
    if (keptExtraRows.length > 0) {
      const disable = db.prepare('UPDATE pages SET enabled = 0 WHERE key = ?');
      keptExtraRows.forEach((row, index) => {
        updatePosition.run(DEFAULT_PAGES.length + index + 1, row.key);
        disable.run(row.key);
      });
    }
    setSetting(db, STORY_MARKER, STORY_MARKER_DONE);
    ensureTermSettings(db);
  })();
  console.log(`[pages] 已迁移为 16 页学期回顾${testExtraRows.length ? `；清理 ${testExtraRows.length} 个测试页` : ''}${keptExtraRows.length ? `；保留并停用 ${keptExtraRows.length} 个非默认页` : ''}`);
  return { migrated: true, skipped: false, removed: testExtraRows.map(row => row.key), disabled: keptExtraRows.map(row => row.key) };
}

const PAGE_REVISION_MARKER = 'pages_revision_v1';

function sameStoryFields(config, template) {
  try {
    const value = typeof config === 'string' ? JSON.parse(config) : config;
    const norm = input => String(input == null ? '' : input).replace(/\s+/g, '');
    const fields = ['kicker', 'title', 'date', 'footer'];
    if (!fields.every(key => norm(value[key]) === norm(template[key]))) return false;
    const left = (value.paragraphs || []).map(norm);
    const right = (template.paragraphs || []).map(norm);
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

// 修订版 16 页：关键词开篇 + 活动一览两页；只处理仍为旧默认 16 页的库，自定义页面跳过。
function migratePagesRevision(db) {
  const marker = db.prepare('SELECT value FROM settings WHERE key = ?').get(PAGE_REVISION_MARKER);
  if (marker) return { migrated: false, skipped: true };
  const rows = db.prepare('SELECT key FROM pages ORDER BY position ASC, key ASC').all();
  const oldKeys = DEFAULT_PAGES.map(page => page.key).sort();
  const keys = rows.map(row => row.key).sort();
  const matches = keys.length === oldKeys.length && keys.every((key, index) => key === oldKeys[index]);
  if (!matches) {
    setSetting(db, PAGE_REVISION_MARKER, 'skipped');
    console.log('[pages] 页面集合不是旧默认 16 页，跳过修订版迁移');
    return { migrated: false, skipped: true };
  }

  const records = require('./student-records');
  const updatePage = db.prepare('UPDATE pages SET type = ?, title = ?, config = ?, position = ?, enabled = 1 WHERE key = ?');
  const updatePosition = db.prepare('UPDATE pages SET position = ? WHERE key = ?');
  const insert = db.prepare('INSERT OR IGNORE INTO pages (key, type, title, position, enabled, config) VALUES (?, ?, ?, ?, 1, ?)');
  const remove = db.prepare('DELETE FROM pages WHERE key = ?');

  db.transaction(() => {
    updatePage.run('keyword', '学期关键词｜我们记得这样的你', '{}', 1, '01-cover');

    const start = db.prepare("SELECT config FROM pages WHERE key = '02-story-start'").get();
    if (start && sameStoryFields(start.config, STORY_START)) {
      db.prepare("UPDATE pages SET config = ? WHERE key = '02-story-start'").run(JSON.stringify(REVISED_STORY_START));
    }
    const finale = db.prepare("SELECT config FROM pages WHERE key = '16-story-finale'").get();
    if (finale && sameStoryFields(finale.config, STORY_FINALE)) {
      db.prepare("UPDATE pages SET config = ? WHERE key = '16-story-finale'").run(JSON.stringify(REVISED_STORY_FINALE));
    }

    remove.run('05-activities');
    remove.run('13-keyword');
    records.dropHiddenPageKeys(db, ['05-activities', '13-keyword']);

    insert.run('02-timeline-1', 'timeline', '全体活动一览①｜这一学期，我们一起走过', 2, JSON.stringify(TIMELINE_1_CONFIG));
    insert.run('03-timeline-2', 'timeline', '全体活动一览②｜沿着时间，继续向前', 3, JSON.stringify(TIMELINE_2_CONFIG));

    for (const page of REVISED_PAGES) updatePosition.run(page.position, page.key);
    setSetting(db, PAGE_REVISION_MARKER, '1');
  })();
  console.log('[pages] 已迁移为修订版 16 页（关键词开篇 + 活动一览两页）');
  return { migrated: true, skipped: false };
}

module.exports = {
  DEFAULT_TYPES,
  DEFAULT_PAGES,
  REVISED_PAGES,
  REVISED_STORY_START,
  REVISED_STORY_FINALE,
  TIMELINE_1_CONFIG,
  TIMELINE_2_CONFIG,
  PAGE_REVISION_MARKER,
  OLD_DEFAULT_PAGES,
  OLD_TO_NEW_KEY,
  PAGE_KEY_RE,
  STORY_MARKER,
  normalizeConfig,
  normalizeTitle,
  defaultPages,
  revisedPages,
  migratePagesRevision,
  defaultReportTerm,
  defaultReportSeason,
  DEFAULT_JOIN_DATE_KEY,
  parseJoinDate,
  normalizeDefaultJoinDate,
  formatJoinDateText,
  spaceDigitChinese,
  getDefaultJoinDate,
  ensureDefaultJoinDate,
  normalizeSeason,
  seasonFromTerm,
  reportTermFor,
  ensureTermSettings,
  listPages,
  enabledPages,
  pageKeys,
  getPage,
  createPage,
  updatePage,
  deletePage,
  movePage,
  getSetting,
  setSetting,
  seed,
  migrateStoryPages,
};