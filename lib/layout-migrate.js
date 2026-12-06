// 一次性迁移：修正早期默认排版的对齐问题。
// 只处理 id/类型/纵坐标都匹配旧模板的页面；有任何自定义元素或位置变化就跳过，避免覆盖用户排版。
const layoutDefaults = require('../static/default-layouts');

const TEMPLATES = {
  cover: {
    't-year': { type: 'text', old: 200, next: 337 },
    't-name': { type: 'text', old: 240, next: 377 },
    't-dept': { type: 'text', old: 300, next: 437 },
    't-dedication': { type: 'text', old: 350, next: 487 },
    't-hint': { type: 'text', old: 600, next: 600 },
  },
  stat: {
    't-line': { type: 'text', old: 250, next: 330 },
    't-num': { type: 'text', old: 292, next: 372 },
    't-sub': { type: 'text', old: 410, next: 490 },
  },
  activities: {
    't-title': { type: 'text', old: 220, next: 250 },
    't-line': { type: 'text', old: 265, next: 295 },
    't-num': { type: 'text', old: 305, next: 335 },
    't-list': { type: 'text', old: 420, next: 450 },
    't-sub': { type: 'text', old: 540, next: 575 },
  },
  memory: {
    't-title': { type: 'text', old: 100, next: 135 },
    't-name': { type: 'text', old: 150, next: 185 },
    't-date': { type: 'text', old: 215, next: 250 },
    't-work': { type: 'text', old: 255, next: 290 },
    't-photo-1': { type: 'extra', old: 380, next: 415 },
    't-photo-2': { type: 'extra', old: 380, next: 415 },
    't-sub': { type: 'text', old: 650, next: 685 },
  },
  partners: {
    't-line': { type: 'text', old: 160, next: 200 },
    't-num': { type: 'text', old: 200, next: 240 },
    't-sub': { type: 'text', old: 320, next: 360 },
    't-photo-1': { type: 'extra', old: 400, next: 440 },
  },
  keyword: {
    't-line': { type: 'text', old: 240, next: 330 },
    't-keyword': { type: 'text', old: 285, next: 378 },
    't-reason': { type: 'text', old: 360, next: 458 },
  },
  message: {
    't-line': { type: 'text', old: 220, next: 190 },
    't-message': { type: 'text', old: 270, next: 245 },
    't-closing': { type: 'text', old: 600, next: 640 },
  },
};

const MIGRATION_KEY = 'layout_center_v1';

// 活动足迹页的第二次修正：底部字幕不参与居中，主体（标题/说明/数字/列表）单独围绕画布中心
const ACTIVITIES_KEY_V2 = 'layout_activities_v2';
const ACTIVITIES_V2 = {
  't-title': { type: 'text', from: 250, to: 312 },
  't-line': { type: 'text', from: 295, to: 357 },
  't-num': { type: 'text', from: 335, to: 397 },
  't-list': { type: 'text', from: 450, to: 512 },
  't-sub': { type: 'text', from: 575, to: 575 },
};

const LAYOUT_TERM_KEY = 'layout_term_v1';
const lineSpec = (id, y, text, extra = {}) => ({
  id, type: 'text', x: 25, y, w: 340, text,
  unit: extra.unit || '', font: extra.font || 'body', size: extra.size || 15, weight: extra.weight || 400,
  color: '#f4f7ff', align: extra.align || 'center', lineHeight: extra.lineHeight || 1.4,
  opacity: extra.opacity === undefined ? 0.72 : extra.opacity, z: 1,
});
const photoSpec = (id, slot, x, y, w, h, radius = 12, fit = 'cover') => ({
  id, type: 'extra', slot, x, y, w, h, fit, radius, opacity: 1, z: 1,
});
const OLD_LAYOUTS = {
  cover: [
    lineSpec('t-year', 337, '{{reportYear}} 年度回顾'),
    lineSpec('t-name', 377, '{{name}}', { font: 'display', size: 42, weight: 700, lineHeight: 1.25, opacity: 1 }),
    lineSpec('t-dept', 437, '{{department}}'),
    lineSpec('t-dedication', 487, '这一年，你的每一份付出，都值得被记录。', { size: 14, opacity: 0.6 }),
    lineSpec('t-hint', 600, '上滑继续', { size: 13, opacity: 0.5 }),
  ],
  stat: [
    lineSpec('t-line', 330, '这一年，你累计贡献了'),
    lineSpec('t-num', 372, '{{volunteerHours}}', { unit: '小时', font: 'display', size: 76, weight: 800, lineHeight: 1, opacity: 1 }),
    lineSpec('t-sub', 490, '的志愿服务'),
  ],
  activities: [
    lineSpec('t-title', 312, '活动足迹'),
    lineSpec('t-line', 357, '这一年，你参与了'),
    lineSpec('t-num', 397, '{{activityCount}}', { unit: '次活动', font: 'display', size: 76, weight: 800, lineHeight: 1, opacity: 1 }),
    lineSpec('t-list', 512, '{{activities}}', { size: 13, lineHeight: 1.7 }),
    lineSpec('t-sub', 575, '每一次都在场'),
  ],
  memory1: [
    lineSpec('t-title', 135, '活动回忆'),
    lineSpec('t-name', 185, '{{activity1Name}}', { font: 'display', size: 28, weight: 700, lineHeight: 1.25, opacity: 1 }),
    lineSpec('t-date', 250, '{{activity1Date}}', { size: 13, opacity: 0.6 }),
    lineSpec('t-work', 290, '{{activity1Work}}', { size: 15, lineHeight: 1.8, opacity: 0.85 }),
    photoSpec('t-photo-1', 1, 25, 415, 160, 170, 12, 'contain'),
    photoSpec('t-photo-2', 2, 205, 415, 160, 170, 12, 'contain'),
    lineSpec('t-sub', 685, '定格一次投入'),
  ],
  memory2: [
    lineSpec('t-title', 135, '活动回忆'),
    lineSpec('t-name', 185, '{{activity2Name}}', { font: 'display', size: 28, weight: 700, lineHeight: 1.25, opacity: 1 }),
    lineSpec('t-date', 250, '{{activity2Date}}', { size: 13, opacity: 0.6 }),
    lineSpec('t-work', 290, '{{activity2Work}}', { size: 15, lineHeight: 1.8, opacity: 0.85 }),
    photoSpec('t-photo-1', 1, 25, 415, 160, 170, 12, 'contain'),
    photoSpec('t-photo-2', 2, 205, 415, 160, 170, 12, 'contain'),
    lineSpec('t-sub', 685, '再看一个瞬间'),
  ],
  partners: [
    lineSpec('t-line', 200, '同行伙伴'),
    lineSpec('t-num', 240, '{{partnerCount}}', { unit: '位', font: 'display', size: 76, weight: 800, lineHeight: 1, opacity: 1 }),
    lineSpec('t-sub', 360, '{{partnerCaption}}'),
    photoSpec('t-photo-1', 1, 55, 440, 280, 200, 14),
  ],
  keyword: [
    lineSpec('t-line', 330, '你的年度关键词是'),
    lineSpec('t-keyword', 378, '{{keyword}}', { font: 'display', size: 42, weight: 700, lineHeight: 1.25, opacity: 1 }),
  ],
  message: [
    lineSpec('t-line', 190, '部长想对你说'),
    lineSpec('t-message', 245, '{{message}}', { size: 17, lineHeight: 2, align: 'left', opacity: 1 }),
    lineSpec('t-closing', 640, '感谢这一年的同行，期待下一程的你', { size: 13, opacity: 0.6 }),
  ],
};

function sameLayout(elements, specs) {
  if (!Array.isArray(elements) || elements.length !== specs.length) return false;
  const byId = new Map(elements.map(element => [element && element.id, element]));
  if (byId.size !== specs.length) return false;
  return specs.every(spec => {
    const element = byId.get(spec.id);
    if (!element || element.type !== spec.type) return false;
    for (const key of Object.keys(spec)) {
      if (element[key] !== spec[key]) return false;
    }
    return true;
  });
}

function layoutMatchesPage(elements, pageInfo) {
  if (!pageInfo) return null;
  if (pageInfo.type === 'memory') {
    const index = pageInfo.config && pageInfo.config.index === 2 ? 2 : 1;
    const specs = OLD_LAYOUTS[`memory${index}`];
    return sameLayout(elements, specs) ? specs : null;
  }
  const specs = OLD_LAYOUTS[pageInfo.type];
  return specs && sameLayout(elements, specs) ? specs : null;
}

function matchesTemplate(elements, template, fromField) {
  const ids = Object.keys(template);
  if (!Array.isArray(elements) || elements.length !== ids.length) return false;
  const byId = new Map(elements.map(element => [element && element.id, element]));
  if (byId.size !== ids.length) return false;
  return ids.every(id => {
    const element = byId.get(id);
    const spec = template[id];
    return element && element.type === spec.type && element.y === spec[fromField];
  });
}

function hasSetting(db, key) {
  return Boolean(db.prepare('SELECT 1 FROM settings WHERE key = ?').get(key));
}

function markSetting(db, key) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, '1');
}

function loadPages(db) {
  const pageTypes = new Map();
  for (const row of db.prepare('SELECT key, type, config FROM pages').all()) {
    let config = {};
    try {
      config = JSON.parse(row.config);
    } catch {
      config = {};
    }
    pageTypes.set(row.key, { type: row.type, config });
  }
  return pageTypes;
}

function themeLayouts(db, callback) {
  const update = db.prepare('UPDATE themes SET config = ?, updated_at = datetime(\'now\') WHERE id = ?');
  let pagesMoved = 0;
  let themesChanged = 0;

  for (const row of db.prepare('SELECT id, config FROM themes').all()) {
    let config;
    try {
      config = JSON.parse(row.config);
    } catch {
      continue;
    }
    if (!config || typeof config.layout !== 'object' || !config.layout) continue;

    let changed = false;
    for (const [key, page] of Object.entries(config.layout)) {
      if (!page || !Array.isArray(page.elements)) continue;
      if (callback(key, page.elements)) {
        changed = true;
        pagesMoved += 1;
      }
    }
    if (changed) {
      update.run(JSON.stringify(config), row.id);
      themesChanged += 1;
    }
  }
  return { pages: pagesMoved, themes: themesChanged };
}

function migrateDefaultLayouts(db) {
  const result = { skipped: true, pages: 0, themes: 0 };

  if (!hasSetting(db, MIGRATION_KEY)) {
    result.skipped = false;
    const pageTypes = loadPages(db);
    const moved = db.transaction(() => themeLayouts(db, (key, elements) => {
      const pageInfo = pageTypes.get(key);
      if (!pageInfo || pageInfo.type === 'timeline') return false;
      const template = pageInfo && TEMPLATES[pageInfo.type];
      if (!template || !matchesTemplate(elements, template, 'old')) return false;
      for (const element of elements) element.y = template[element.id].next;
      return true;
    }))();
    markSetting(db, MIGRATION_KEY);
    result.pages += moved.pages;
    result.themes += moved.themes;
    if (moved.pages > 0) {
      console.log(`[layout-migrate] centered ${moved.pages} page layout(s) in ${moved.themes} theme(s)`);
    }
  }

  if (!hasSetting(db, ACTIVITIES_KEY_V2)) {
    result.skipped = false;
    const pageTypes = loadPages(db);
    const moved = db.transaction(() => themeLayouts(db, (key, elements) => {
      const pageInfo = pageTypes.get(key);
      if (!pageInfo || pageInfo.type !== 'activities') return false;
      if (!matchesTemplate(elements, ACTIVITIES_V2, 'from')) return false;
      for (const element of elements) element.y = ACTIVITIES_V2[element.id].to;
      return true;
    }))();
    markSetting(db, ACTIVITIES_KEY_V2);
    result.pages += moved.pages;
    result.themes += moved.themes;
    if (moved.pages > 0) {
      console.log(`[layout-migrate] recentered activities page in ${moved.themes} theme(s)`);
    }
  }

  const pagesReady = db.prepare('SELECT value FROM settings WHERE key = ?').get('pages_story_v1');
  if (!hasSetting(db, LAYOUT_TERM_KEY) && pagesReady && pagesReady.value === '1') {
    result.skipped = false;
    const pageTypes = loadPages(db);
    const moved = db.transaction(() => themeLayouts(db, (key, elements) => {
      const pageInfo = pageTypes.get(key);
      if (!pageInfo || pageInfo.type === 'timeline') return false;
      const matched = layoutMatchesPage(elements, pageInfo);
      if (!matched) return false;
      const next = layoutDefaults.defaultLayoutTemplate({ type: pageInfo.type, config: pageInfo.config });
      elements.length = 0;
      elements.push(...next);
      return true;
    }))();
    markSetting(db, LAYOUT_TERM_KEY);
    result.pages += moved.pages;
    result.themes += moved.themes;
    if (moved.pages > 0) {
      console.log(`[layout-migrate] applied term layouts to ${moved.pages} page(s) in ${moved.themes} theme(s)`);
    }
  }

  return result;
}

const REVISED_LAYOUT_KEY = 'layout_revision_v1';

// 修订前的关键词页默认排版（3 元素/4 元素两种历史版本）与寄语页默认排版（2/3 元素）
const OLD_KEYWORD_3 = [
  lineSpec('t-line', 330, '你的学期关键词是'),
  lineSpec('t-keyword', 378, '{{keyword}}', { font: 'display', size: 42, weight: 700, lineHeight: 1.25, opacity: 1 }),
];
const OLD_KEYWORD_4 = [
  ...OLD_KEYWORD_3,
  lineSpec('t-closing', 545, '这是我们记得的、关于你的一个片段。还有更多面的你，值得在今后的相处中继续了解。', { size: 13, lineHeight: 1.7, opacity: 0.6 }),
];
const OLD_MESSAGE_2 = [
  lineSpec('t-line', 190, '一起走过这一学期，有些话，想认真说给你听。', { size: 14, lineHeight: 1.7 }),
  lineSpec('t-message', 245, '{{message}}', { size: 17, lineHeight: 2, align: 'left', opacity: 1 }),
];
const OLD_MESSAGE_TITLE = [
  lineSpec('t-line', 190, '部长寄语', { size: 14, lineHeight: 1.7 }),
  lineSpec('t-message', 245, '{{message}}', { size: 17, lineHeight: 2, align: 'left', opacity: 1 }),
];

const MATCH_FIELDS = ['x', 'y'];

function elementsMatch(elements, template) {
  if (!Array.isArray(elements) || !Array.isArray(template) || elements.length !== template.length) return false;
  const byId = new Map(elements.map(element => [element && element.id, element]));
  if (byId.size !== template.length) return false;
  return template.every(spec => {
    const element = byId.get(spec.id);
    if (!element || element.type !== spec.type) return false;
    if (!MATCH_FIELDS.every(key => element[key] === spec[key])) return false;
    if (spec.type === 'text' && String(element.text || '') !== String(spec.text || '')) return false;
    if (spec.type === 'extra' && Number(element.slot) !== Number(spec.slot)) return false;
    if (spec.type === 'image' && String(element.src || '') !== String(spec.src || '')) return false;
    return true;
  });
}

const cloneElements = elements => JSON.parse(JSON.stringify(elements || []));

// 修订版页面结构的默认排版迁移：只处理与旧默认完全一致的 layout，自定义排版保留。
function migrateRevisedLayouts(db) {
  if (hasSetting(db, REVISED_LAYOUT_KEY)) return { skipped: true, themes: 0 };
  // 页面迁移被跳过（自定义页面集合）时不要动主题排版，避免误伤仍在使用旧 key 的自定义页
  const pagesRevision = db.prepare('SELECT value FROM settings WHERE key = ?').get('pages_revision_v1');
  if (!pagesRevision || pagesRevision.value !== '1') {
    markSetting(db, REVISED_LAYOUT_KEY);
    return { skipped: true, themes: 0 };
  }
  const oldCover = layoutDefaults.defaultLayoutTemplate({ type: 'cover', config: {} });
  const oldActivities = layoutDefaults.defaultLayoutTemplate({ type: 'activities', config: {} });
  const newKeyword = layoutDefaults.defaultLayoutTemplate({ type: 'keyword', config: {} });
  const newMessage = layoutDefaults.defaultLayoutTemplate({ type: 'message', config: {} });
  const update = db.prepare("UPDATE themes SET config = ?, updated_at = datetime('now') WHERE id = ?");
  const existingPages = new Set(db.prepare('SELECT key FROM pages').all().map(row => row.key));
  let themes = 0;
  for (const row of db.prepare('SELECT id, config FROM themes').all()) {
    let config;
    try {
      config = JSON.parse(row.config);
    } catch {
      continue;
    }
    if (!config || typeof config !== 'object') continue;
    let touched = false;
    if (config.layout && typeof config.layout === 'object') {
      const cover = config.layout['01-cover'] && config.layout['01-cover'].elements;
      if (cover && (
        elementsMatch(cover, oldCover)
        || elementsMatch(cover, OLD_LAYOUTS.cover)
        || elementsMatch(cover, OLD_KEYWORD_3)
        || elementsMatch(cover, OLD_KEYWORD_4)
        || elementsMatch(cover, OLD_LAYOUTS.keyword)
      )) {
        config.layout['01-cover'] = { elements: cloneElements(newKeyword) };
        touched = true;
      }
      for (const key of ['13-keyword', '05-activities']) {
        const page = config.layout[key];
        if (!page || !Array.isArray(page.elements)) continue;
        const matched = key === '13-keyword'
          ? (elementsMatch(page.elements, OLD_KEYWORD_3) || elementsMatch(page.elements, OLD_KEYWORD_4) || elementsMatch(page.elements, OLD_LAYOUTS.keyword))
          : (elementsMatch(page.elements, oldActivities) || elementsMatch(page.elements, OLD_LAYOUTS.activities));
        if (matched) {
          delete config.layout[key];
          touched = true;
        }
      }
      const message = config.layout['15-message'] && config.layout['15-message'].elements;
      if (message && (elementsMatch(message, OLD_MESSAGE_2) || elementsMatch(message, OLD_MESSAGE_TITLE) || elementsMatch(message, OLD_LAYOUTS.message))) {
        config.layout['15-message'] = { elements: cloneElements(newMessage) };
        touched = true;
      }
    }
    if (config.pages && typeof config.pages === 'object') {
      for (const key of ['13-keyword', '05-activities']) {
        // 只清理确实已从页面注册表移除的旧 key，自定义页面集合不动
        if (config.pages[key] && !existingPages.has(key)) {
          delete config.pages[key];
          touched = true;
        }
      }
    }
    if (touched) {
      update.run(JSON.stringify(config), row.id);
      themes += 1;
    }
  }
  markSetting(db, REVISED_LAYOUT_KEY);
  if (themes > 0) console.log(`[layout-migrate] applied revised layouts to ${themes} theme(s)`);
  return { skipped: false, themes };
}

const KEYWORD_REASON_KEY = 'layout_keyword_reason_v1';
const KEYWORD_REASON_TEXT = /^\{\{\s*keywordReason\s*\}\}$/;

// 「关键词依据」字段已下线：清掉主题排版里只显示该占位符的文本元素，空页删除 layout 键回退默认版式
function migrateKeywordReasonLayouts(db) {
  if (hasSetting(db, KEYWORD_REASON_KEY)) return { skipped: true, themes: 0 };
  const update = db.prepare("UPDATE themes SET config = ?, updated_at = datetime('now') WHERE id = ?");
  let themes = 0;
  for (const row of db.prepare('SELECT id, config FROM themes').all()) {
    let config;
    try {
      config = JSON.parse(row.config);
    } catch {
      continue;
    }
    if (!config || typeof config !== 'object' || !config.layout || typeof config.layout !== 'object') continue;
    let touched = false;
    for (const [key, page] of Object.entries(config.layout)) {
      if (!page || !Array.isArray(page.elements)) continue;
      const filtered = page.elements.filter(element => !(
        element && element.type === 'text'
        && KEYWORD_REASON_TEXT.test(String(element.text || '').trim())
      ));
      if (filtered.length === page.elements.length) continue;
      touched = true;
      if (filtered.length > 0) page.elements = filtered;
      else delete config.layout[key];
    }
    if (!touched) continue;
    update.run(JSON.stringify(config), row.id);
    themes += 1;
  }
  markSetting(db, KEYWORD_REASON_KEY);
  if (themes > 0) console.log(`[layout-migrate] removed {{keywordReason}} elements from ${themes} theme(s)`);
  return { skipped: false, themes };
}

const MOCK_LAYOUT_KEY = 'layout_mock_v1';
const MOCK_LAYOUT_PAGE_KEYS = [
  '03-hours',
  '02-story-start',
  '04-story-beyond-time',
  '06-story-before',
  '07-memory-1',
  '08-story-beyond-lens',
  '09-memory-2',
  '10-story-blank',
  '11-partners',
  '12-story-familiar',
  '14-story-growth',
  '15-message',
  '16-story-finale',
];

// 按阶段性排版方案统一 13 页默认排版；封面与活动一览两页保持不动
function migrateMockLayouts(db) {
  if (hasSetting(db, MOCK_LAYOUT_KEY)) return { skipped: true, themes: 0 };
  const pages = new Map();
  for (const row of db.prepare('SELECT key, type, config FROM pages WHERE enabled = 1').all()) {
    let config = {};
    try {
      config = JSON.parse(row.config);
    } catch {
      config = {};
    }
    pages.set(row.key, { type: row.type, config });
  }
  const generated = {};
  for (const key of MOCK_LAYOUT_PAGE_KEYS) {
    const page = pages.get(key);
    if (!page || page.type === 'timeline') continue;
    const elements = cloneElements(layoutDefaults.defaultLayoutTemplate(page));
    if (elements.length > 0) generated[key] = { elements };
  }
  const themes = require('./themes');
  const checked = themes.validateConfig({ layout: generated });
  if (checked.error) {
    console.error(`[layout-migrate] mock layouts invalid: ${checked.error}`);
    markSetting(db, MOCK_LAYOUT_KEY);
    return { skipped: false, themes: 0 };
  }
  const update = db.prepare("UPDATE themes SET config = ?, updated_at = datetime('now') WHERE id = ?");
  let themesChanged = 0;
  for (const row of db.prepare('SELECT id, config FROM themes').all()) {
    let config;
    try {
      config = JSON.parse(row.config);
    } catch {
      continue;
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) continue;
    if (!config.layout || typeof config.layout !== 'object' || Array.isArray(config.layout)) config.layout = {};
    for (const [key, page] of Object.entries(checked.config.layout)) {
      config.layout[key] = { elements: cloneElements(page.elements) };
    }
    update.run(JSON.stringify(config), row.id);
    themesChanged += 1;
  }
  markSetting(db, MOCK_LAYOUT_KEY);
  if (themesChanged > 0) console.log(`[layout-migrate] applied mock layouts to ${themesChanged} theme(s)`);
  return { skipped: false, themes: themesChanged };
}

const MESSAGE_SIGNATURE_KEY = 'layout_message_signature_v1';
const MESSAGE_SIGNATURE_TEXT = /^\s*——\s*\{\{\s*ministerSignature\s*\}\}\s*$/;

// 独立部长署名行下线：落款已并入寄语正文，历史主题排版里删掉该元素
function migrateMessageSignatureLayouts(db) {
  if (hasSetting(db, MESSAGE_SIGNATURE_KEY)) return { skipped: true, themes: 0 };
  const update = db.prepare("UPDATE themes SET config = ?, updated_at = datetime('now') WHERE id = ?");
  let themes = 0;
  for (const row of db.prepare('SELECT id, config FROM themes').all()) {
    let config;
    try {
      config = JSON.parse(row.config);
    } catch {
      continue;
    }
    const page = config && config.layout && config.layout['15-message'];
    if (!page || !Array.isArray(page.elements)) continue;
    const filtered = page.elements.filter(element => !(
      element && element.type === 'text'
      && (element.id === 't-signature' || MESSAGE_SIGNATURE_TEXT.test(String(element.text || '').trim()))
    ));
    if (filtered.length === page.elements.length) continue;
    if (filtered.length > 0) page.elements = filtered;
    else delete config.layout['15-message'];
    update.run(JSON.stringify(config), row.id);
    themes += 1;
  }
  markSetting(db, MESSAGE_SIGNATURE_KEY);
  if (themes > 0) console.log(`[layout-migrate] removed message signature from ${themes} theme(s)`);
  return { skipped: false, themes };
}

module.exports = {
  migrateDefaultLayouts,
  migrateRevisedLayouts,
  migrateKeywordReasonLayouts,
  migrateMockLayouts,
  migrateMessageSignatureLayouts,
  TEMPLATES,
  MIGRATION_KEY,
  ACTIVITIES_V2,
  ACTIVITIES_KEY_V2,
  LAYOUT_TERM_KEY,
  REVISED_LAYOUT_KEY,
  KEYWORD_REASON_KEY,
  MOCK_LAYOUT_KEY,
  MESSAGE_SIGNATURE_KEY,
};
