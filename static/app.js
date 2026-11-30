const FALLBACK = {
  partnerLine: '这一学期，你和伙伴们并肩同行。',
  partnerCaption: '这一学期，你和伙伴们并肩同行。',
  reportTerm: '',
  message: '（暂无寄语）',
  keyword: '待揭晓',
  keywordReason: '',
  activity1Name: '（活动待补充）',
  activity1Date: '',
  activity1Work: '（工作内容待补充）',
  activity2Name: '（活动待补充）',
  activity2Date: '',
  activity2Work: '（工作内容待补充）',
};

const MUSIC_PREF_KEY = 'report.bgm';
const MUSIC_VOLUME = 0.6;

const loginScreen = document.querySelector('#loginScreen');
const loginBg = document.querySelector('#loginBg');
const reportScreen = document.querySelector('#reportScreen');
const loginForm = document.querySelector('#loginForm');
const loginBtn = document.querySelector('#loginBtn');
const loginError = document.querySelector('#loginError');
const loginPreface = document.querySelector('#loginPreface');
const logoutBtn = document.querySelector('#logoutBtn');
const studentNameInput = document.querySelector('#studentName');
const studentIdInput = document.querySelector('#studentId');
const bgm = document.querySelector('#bgm');
const musicToggle = document.querySelector('#musicToggle');
const previewBadge = document.querySelector('#previewBadge');
const endingActions = document.querySelector('#endingActions');

const FONT_FALLBACK = 'system-ui, -apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const LAYOUT_WIDTH = 390;
const LAYOUT_HEIGHT = 844;
const PLACEHOLDER_KEYS = [
  'name', 'department', 'joinDays', 'volunteerHours', 'activityCount', 'partner', 'message',
  'reportYear', 'reportTerm', 'activities', 'activity1Name', 'activity1Date', 'activity1Work',
  'activity2Name', 'activity2Date', 'activity2Work', 'partnerCount', 'partnerLine', 'partnerCaption',
  'keyword', 'keywordReason', 'storyKicker', 'storyTitle', 'storyDate', 'storyBody', 'storyFooter',
  'defaultJoinDate', 'joinDate',
];
const NUMERIC_PLACEHOLDERS = new Set(['joinDays', 'volunteerHours', 'activityCount', 'partnerCount']);
const PAGE_TYPES = new Set(['cover', 'stat', 'activities', 'memory', 'partners', 'keyword', 'message', 'story']);

function spaceDigitChinese(value) {
  return String(value ?? '')
    .replace(/(\d)(?=[\u4e00-\u9fff])/g, '$1 ')
    .replace(/([\u4e00-\u9fff])(?=\d)/g, '$1 ');
}

let swiper = null;
let reportData = null;
let previewMode = false;
const layoutFontPromises = new Map();

// 手机端常见的一类失败：复用中的 keep-alive 连接刚好被服务端关闭，
// 请求发到已关闭的 socket 上会直接抛 TypeError（Failed to fetch），
// 且不会到达服务器日志。这类情况自动重试一次即可恢复。
async function fetchWithRetry(url, init) {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    await new Promise(resolve => setTimeout(resolve, 300));
    try {
      return await fetch(url, init);
    } catch {
      throw new Error('网络连接失败，请重试；若反复失败，请切换网络或换一个浏览器打开');
    }
  }
}

async function request(path, options = {}) {
  const { method = 'GET', body } = options;
  const response = await fetchWithRetry(path, {
    method,
    credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    // 非 JSON 响应（例如 Nginx 的 502 页面）走下面的统一报错
  }

  if (!response.ok) {
    const error = new Error((data && data.error) || `请求失败（${response.status}）`);
    error.status = response.status;
    throw error;
  }
  return data;
}

/* ---------- 入场动画 ---------- */

function playAnimations(root) {
  root.querySelectorAll('[data-animate]').forEach((node) => {
    const effect = node.dataset.animate;
    node.style.setProperty('--animate-duration', node.dataset.duration || '0.9s');
    node.style.setProperty('--animate-delay', node.dataset.delay || '0ms');
    node.classList.remove('animate__animated', `animate__${effect}`);
    void node.offsetWidth; // 强制重排，保证再次进入同一页时动画重播
    node.classList.add('animate__animated', `animate__${effect}`);
  });
}

/* ---------- 大数字滚动 ---------- */

function countUp(node, target) {
  // 字段没填（比如没录入入会日期）时不显示 0，直接给个破折号
  if (target === null || target === undefined || target === '') {
    node.textContent = '—';
    return;
  }
  const value = Number(target);
  const end = Number.isFinite(value) ? value : 0;
  const decimals = Number.isInteger(end) ? 0 : 1;
  const duration = 1200;
  const startedAt = performance.now();

  function frame(now) {
    const progress = Math.min((now - startedAt) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    if (progress < 1) {
      node.textContent = (end * eased).toFixed(decimals);
      requestAnimationFrame(frame);
    } else {
      node.textContent = end.toFixed(decimals);
    }
  }

  node.textContent = (0).toFixed(decimals);
  requestAnimationFrame(frame);
}

function playPage(slide) {
  if (!slide) return;
  playAnimations(slide);
  playEntryRing(slide);
  playPhotoShowcase(slide);
  const canvas = slide.querySelector('.layout-canvas');
  if (canvas) {
    canvas.classList.remove('is-entering');
    void canvas.offsetWidth;
    canvas.classList.add('is-entering');
  }
  slide.querySelectorAll('[data-count]').forEach((node) => {
    countUp(node, reportData ? reportData[node.dataset.count] : 0);
  });
}

// 每次进入该屏扩散一次光圈：移除→强制重排→重新挂类，确保动画重播
function playEntryRing(slide) {
  const ring = slide.querySelector('.entry-ring');
  if (!ring) return;
  ring.classList.remove('is-bursting');
  void ring.offsetWidth;
  ring.classList.add('is-bursting');
}

function photoGeometry(img, slide, fraction = 0.86) {
  const slideRect = slide.getBoundingClientRect();
  const rect = img.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;

  // 排版画布整体有缩放，transform 的位移/比例要换算回画布内部坐标
  const localWidth = img.offsetWidth || rect.width;
  const parentScale = localWidth > 0 ? rect.width / localWidth : 1;
  return {
    dx: (slideRect.left + slideRect.width / 2 - (rect.left + rect.width / 2)) / parentScale,
    dy: (slideRect.top + slideRect.height / 2 - (rect.top + rect.height / 2)) / parentScale,
    scale: Math.max(1, slideRect.width * fraction / rect.width),
  };
}

function bindPhotoZoom(img, slide) {
  if (img.dataset.photoClickBound === '1') return;
  img.dataset.photoClickBound = '1';
  img.addEventListener('click', (event) => {
    event.stopPropagation();
    togglePhotoZoom(img, slide);
  });
}

function closePhotoZoom(img, slide, immediate = false) {
  if (!img) return;
  const startTransform = img.dataset.zoomTransform || 'translate(0, 0) scale(1)';
  if (typeof img.getAnimations === 'function') img.getAnimations().forEach(animation => animation.cancel());
  img.classList.remove('is-photo-zoomed');
  img.dataset.photoZoomed = '';
  if (slide._photoZoom === img) slide._photoZoom = null;
  const layer = img.closest('.layout-canvas, .page-extra-gallery');
  if (layer) layer.classList.remove('is-photo-layer-active');

  if (immediate) {
    img.classList.remove('is-photo-active');
    img.style.willChange = '';
    return;
  }
  const animation = img.animate([
    { transform: startTransform },
    { transform: 'translate(0, 0) scale(1)' },
  ], { duration: 420, easing: 'ease-in-out', fill: 'both' });
  animation.onfinish = () => {
    img.classList.remove('is-photo-active');
    img.style.willChange = '';
  };
}

function togglePhotoZoom(img, slide) {
  if (img.dataset.photoReady !== '1' || typeof img.animate !== 'function') return;
  if (slide._photoZoom === img) {
    closePhotoZoom(img, slide);
    return;
  }
  if (slide._photoZoom) closePhotoZoom(slide._photoZoom, slide, true);

  if (typeof img.getAnimations === 'function') img.getAnimations().forEach(animation => animation.cancel());
  const geometry = photoGeometry(img, slide);
  if (!geometry) return;

  img.style.willChange = 'transform';
  img.classList.add('is-photo-active', 'is-photo-zoomed');
  img.dataset.photoZoomed = '1';
  img.dataset.zoomTransform = `translate(${geometry.dx}px, ${geometry.dy}px) scale(${geometry.scale})`;
  slide._photoZoom = img;
  const layer = img.closest('.layout-canvas, .page-extra-gallery');
  if (layer) layer.classList.add('is-photo-layer-active');

  img.animate([
    { transform: 'translate(0, 0) scale(1)' },
    { transform: img.dataset.zoomTransform },
  ], { duration: 420, easing: 'ease-in-out', fill: 'both' });
}

// 页面内照片依次从画面中心放大到接近屏宽，停留后缩回原位置
function playPhotoShowcase(slide) {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const images = [...slide.querySelectorAll('.layout-canvas .layout-image, .page-extra-gallery img')];
  if (images.length === 0) return;

  slide._photoZoom = null;
  slide.querySelectorAll('.layout-canvas, .page-extra-gallery').forEach(node => node.classList.remove('is-photo-layer-active'));
  const duration = 2700; // 500ms 入场 + 1500ms 停留 + 700ms 归位
  const growEnd = 500 / duration;
  const holdEnd = 2000 / duration;

  images.forEach((img, index) => {
    if (typeof img.animate !== 'function') return;
    if (typeof img.getAnimations === 'function') img.getAnimations().forEach(animation => animation.cancel());
    img.classList.remove('is-photo-active', 'is-photo-zoomed');
    img.dataset.photoZoomed = '';
    img.dataset.photoReady = '0';
    bindPhotoZoom(img, slide);

    const geometry = photoGeometry(img, slide);
    if (!geometry) return;
    const startScale = Math.min(0.22, geometry.scale * 0.18);
    const computedOpacity = Number(window.getComputedStyle(img).opacity);
    const finalOpacity = Number.isFinite(computedOpacity) && computedOpacity > 0 ? computedOpacity : 1;

    img.classList.add('is-photo-active');
    img.style.willChange = 'transform, opacity';
    const animation = img.animate([
      { opacity: 0, transform: `translate(${geometry.dx}px, ${geometry.dy}px) scale(${startScale})`, offset: 0 },
      { opacity: finalOpacity, transform: `translate(${geometry.dx}px, ${geometry.dy}px) scale(${geometry.scale})`, offset: growEnd },
      { opacity: finalOpacity, transform: `translate(${geometry.dx}px, ${geometry.dy}px) scale(${geometry.scale})`, offset: holdEnd },
      { opacity: finalOpacity, transform: 'translate(0, 0) scale(1)', offset: 1 },
    ], {
      duration,
      delay: Math.min(index * 1500, 4500),
      easing: 'ease-in-out',
      fill: 'both',
    });
    const cleanup = () => {
      img.classList.remove('is-photo-active');
      img.style.willChange = '';
    };
    animation.onfinish = () => {
      cleanup();
      img.dataset.photoReady = '1';
    };
    // 不要挂 oncancel：点击放大时会 cancel 该动画，异步的 oncancel 会把刚加上的
    // is-photo-active 又删掉，导致照片退回原层级、被后面的字幕盖住
  });
}

/* ---------- 渲染 ---------- */

function pageTemplate(page) {
  const type = PAGE_TYPES.has(page.type) ? page.type : 'message';
  const config = page.config || {};

  if (type === 'cover') {
    return `
      <p class="line" data-animate="fadeIn"><span data-field="reportTerm"></span> · 校学生会回顾</p>
      <h2 class="huge" data-animate="fadeInUp" data-delay="150ms"><span data-field="name"></span></h2>
      <p class="sub" data-animate="fadeInUp" data-delay="250ms"><span data-field="department"></span></p>
      <p class="sub" data-animate="fadeInUp" data-delay="350ms">这一学期，你的每一份付出，都值得被记录。</p>
      <p class="swipe-hint">上滑继续</p>
    `;
  }

  if (type === 'stat') {
    if (config.field === 'activityCount') {
      return `
        <p class="line" data-animate="fadeIn">这一学期，你参与了</p>
        <p class="number" data-animate="zoomIn" data-delay="150ms"><span data-count="activityCount">0</span><small>次</small></p>
        <p class="sub" data-animate="fadeInUp" data-delay="400ms">活动，每一次都在场</p>
      `;
    }
    return `
      <p class="line" data-animate="fadeIn">这一学期，你的志愿时长累计已达</p>
      <p class="number" data-animate="zoomIn" data-delay="150ms"><span data-count="volunteerHours">0</span><small>小时</small></p>
      <p class="sub activity-caption" data-animate="fadeInUp" data-delay="400ms">这些时间，成为了你与校园之间，一份具体而真切的连接。</p>
    `;
  }

  if (type === 'activities') {
    return `
      <p class="line" data-animate="fadeIn">活动足迹</p>
      <p class="line" data-animate="fadeIn" data-delay="100ms">这一学期，你参与了</p>
      <div class="activity-list" data-animate="fadeInUp" data-delay="250ms"></div>
      <p class="sub activity-caption" data-animate="fadeInUp" data-delay="450ms">这些名字，串起了你这一学期的足迹。</p>
    `;
  }

  if (type === 'memory') {
    const index = config.index === 2 ? 2 : 1;
    const prefix = index === 1 ? '这一次，你负责：' : '这一次，你承担了：';
    const closing = index === 1
      ? '照片留下了那个瞬间，这几行文字，记下你为它做过的事。'
      : '换一个现场，再看看当时的自己。那一天的你，有没有留下什么新的收获？';
    return `
      <p class="line" data-animate="fadeIn">活动回忆</p>
      <h2 class="huge" data-animate="fadeInUp" data-delay="120ms"><span data-field="activity${index}Name"></span></h2>
      <p class="sub" data-animate="fadeInUp" data-delay="200ms"><span data-field="activity${index}Date"></span></p>
      <p class="message work" data-animate="fadeInUp" data-delay="300ms">${prefix}<span data-field="activity${index}Work"></span></p>
      <p class="sub activity-caption" data-animate="fadeInUp" data-delay="450ms">${closing}</p>
    `;
  }

  if (type === 'partners') {
    return `
      <p class="line" data-animate="fadeIn">同行伙伴</p>
      <p class="number" data-animate="zoomIn" data-delay="150ms"><span data-count="partnerCount">0</span><small>位</small></p>
      <p class="sub activity-caption" data-animate="fadeInUp" data-delay="400ms" data-field="partnerCaption"></p>
    `;
  }

  if (type === 'keyword') {
    return `
      <p class="line" data-animate="fadeIn">你的学期关键词是</p>
      <h2 class="huge" data-animate="zoomIn" data-delay="150ms"><span data-field="keyword"></span></h2>
      <p class="sub" data-animate="fadeInUp" data-delay="400ms" data-field="keywordReason"></p>
      <p class="sub activity-caption" data-animate="fadeInUp" data-delay="500ms">这是我们记得的、关于你的一个片段。还有更多面的你，值得在今后的相处中继续了解。</p>
    `;
  }

  return `
    <p class="line" data-animate="fadeIn">一起走过这一学期，有些话，想认真说给你听。</p>
    <p class="message" data-animate="fadeInUp" data-delay="200ms" data-field="message"></p>
  `;
}

function substituteStoryText(text, data) {
  const result = String(text || '').replace(/\{\{\s*(reportTerm|reportYear|defaultJoinDate|joinDate)\s*\}\}/g, (_, key) => {
    if (key === 'defaultJoinDate') return data && data.defaultJoinDateText ? String(data.defaultJoinDateText) : '';
    if (key === 'joinDate') return data && data.joinDateText ? String(data.joinDateText) : '';
    return data && data[key] !== undefined && data[key] !== null ? String(data[key]) : '';
  });
  return spaceDigitChinese(result);
}

function storyFields(page, data) {
  const config = page && page.config ? page.config : {};
  const title = substituteStoryText(config.title, data) || spaceDigitChinese(String((page && page.title) || '').split('｜').pop());
  const paragraphs = Array.isArray(config.paragraphs) ? config.paragraphs : [];
  return {
    storyKicker: substituteStoryText(config.kicker, data),
    storyTitle: title,
    storyDate: substituteStoryText(config.date, data),
    storyBody: paragraphs.map(item => substituteStoryText(item, data)).join('\n\n'),
    storyFooter: substituteStoryText(config.footer, data),
  };
}

function buildStoryPage(inner, page, data) {
  const story = storyFields(page, data);
  const nodes = [
    ['p', 'line story-kicker', story.storyKicker],
    ['p', 'sub story-date', story.storyDate],
    ['h2', 'huge story-title', story.storyTitle],
    ['div', 'story-body', ''],
    ['p', 'sub story-footer', story.storyFooter],
  ];
  let delay = 0;
  for (const [tag, className, text] of nodes) {
    if (!text && className !== 'story-body') continue;
    const node = document.createElement(tag);
    node.className = className;
    node.dataset.animate = 'fadeInUp';
    node.dataset.delay = `${Math.min(delay, 500)}ms`;
    if (className === 'story-body') {
      const paragraphs = (page.config && Array.isArray(page.config.paragraphs)) ? page.config.paragraphs : [];
      for (const paragraph of paragraphs) {
        const p = document.createElement('p');
        p.className = 'story-p';
        p.textContent = substituteStoryText(paragraph, data);
        p.dataset.animate = 'fadeInUp';
        p.dataset.delay = `${Math.min(delay, 500)}ms`;
        node.append(p);
        delay += 80;
      }
    } else {
      node.textContent = text;
    }
    inner.append(node);
    delay += 80;
  }
}

function fillActivityList(inner, activities) {
  const list = inner.querySelector('.activity-list');
  if (!list) return;
  const names = Array.isArray(activities) ? activities.filter(Boolean) : [];
  if (names.length === 0) {
    list.textContent = '（活动记录待补充）';
    return;
  }
  for (const name of names) {
    const tag = document.createElement('span');
    tag.className = 'activity-tag';
    tag.textContent = name;
    list.append(tag);
  }
}

function buildSlides(pages, data) {
  const wrapper = document.querySelector('#reportSwiper .swiper-wrapper');
  wrapper.textContent = '';
  for (const page of pages) {
    const type = PAGE_TYPES.has(page.type) ? page.type : 'message';
    const section = document.createElement('section');
    section.className = `swiper-slide page page-${type}`;
    section.dataset.bg = page.key;
    section.dataset.pageType = type;
    const inner = document.createElement('div');
    inner.className = 'page-inner';
    if (type === 'story') buildStoryPage(inner, page, data);
    else inner.innerHTML = pageTemplate({ ...page, type });
    section.append(inner);
    wrapper.append(section);
    if (type === 'activities') fillActivityList(inner, data.activities);
  }
}

function renderReport(data) {
  reportData = data;
  document.querySelectorAll('[data-field]').forEach((node) => {
    const value = data[node.dataset.field];
    const empty = value === null || value === undefined || value === '';
    node.textContent = empty ? FALLBACK[node.dataset.field] || '' : String(value);
  });
}

// 后端只返回确实存在的图片地址，这里不用再试探
function applyBackgrounds(backgrounds) {
  document.querySelectorAll('.page[data-bg]').forEach((page) => {
    const previous = page.querySelector('.page-bg');
    if (previous) previous.remove();
    const url = backgrounds && backgrounds[page.dataset.bg];
    page.classList.remove('has-bg');
    page.style.backgroundImage = '';
    if (!url) return; // 没配图就保留页面自带的渐变
    const layer = document.createElement('div');
    layer.className = 'page-bg';
    const blur = document.createElement('img');
    blur.className = 'page-bg-blur';
    blur.src = url;
    blur.alt = '';
    blur.draggable = false;
    const clear = document.createElement('img');
    clear.className = 'page-bg-clear';
    clear.src = url;
    clear.alt = '';
    clear.draggable = false;
    layer.append(blur, clear);
    page.prepend(layer);
    page.classList.add('has-bg');
  });
}

/* ---------- 主题与字体 ---------- */

function hexToRgb(hex) {
  const matched = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!matched) return null;
  const value = parseInt(matched[1], 16);
  return `${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}`;
}

const PILL_DEFAULT_COLOR = '#f4f7ff';
const PILL_SOFT_BG = 'rgba(244, 247, 255, 0.06)';
const PILL_SOFT_BORDER = 'rgba(244, 247, 255, 0.18)';
const PILL_SOFT_TEXT = 'var(--text-dim, rgba(244, 247, 255, 0.72))';

function pillCssColor(value, soft) {
  const color = String(value || '').trim().toLowerCase();
  return !color || color === PILL_DEFAULT_COLOR ? soft : color;
}

function applyTheme(theme) {
  const base = (theme && theme.base) || {};
  if (base.accent) {
    reportScreen.style.setProperty('--accent', base.accent);
    const accentRgb = hexToRgb(base.accent);
    if (accentRgb) reportScreen.style.setProperty('--accent-rgb', accentRgb);
  }
  if (base.accent2) {
    reportScreen.style.setProperty('--accent-2', base.accent2);
    const accent2Rgb = hexToRgb(base.accent2);
    if (accent2Rgb) reportScreen.style.setProperty('--accent-2-rgb', accent2Rgb);
  }
  const scrimRgb = hexToRgb(base.scrimColor);
  if (scrimRgb) reportScreen.style.setProperty('--scrim-rgb', scrimRgb);
  if (typeof base.scrim === 'number') reportScreen.style.setProperty('--scrim-alpha', String(base.scrim));
  const textRgb = hexToRgb(base.text);
  if (base.text) reportScreen.style.setProperty('--text', base.text);
  if (textRgb) {
    reportScreen.style.setProperty('--text-rgb', textRgb);
    reportScreen.style.setProperty('--text-dim', `rgba(${textRgb}, 0.72)`);
    reportScreen.style.setProperty('--text-faint', `rgba(${textRgb}, 0.5)`);
  }
  reportScreen.style.setProperty('--pill-bg', pillCssColor(base.pillBg || base.pill, PILL_SOFT_BG));
  reportScreen.style.setProperty('--pill-border', pillCssColor(base.pillBorder || base.pill, PILL_SOFT_BORDER));
  reportScreen.style.setProperty('--pill-text', pillCssColor(base.pillText || base.pill, PILL_SOFT_TEXT));
  reportScreen.style.setProperty('--exit-btn-bg', pillCssColor(base.exitBg, 'rgba(244, 247, 255, 0.08)'));
  reportScreen.style.setProperty('--exit-btn-border', pillCssColor(base.exitBorder, 'rgba(244, 247, 255, 0.28)'));
  reportScreen.style.setProperty('--exit-btn-text', pillCssColor(base.exitText, 'var(--text, #f4f7ff)'));
  reportScreen.style.setProperty('--exit-btn-font', layoutFontFamily(base.exitFont, theme));
  reportScreen.style.setProperty('--page-fade', `${base.bgFade ?? 5}%`);

  const motion = (theme && theme.motion) || {};
  const legacyAmbient = motion.ambient !== false;
  reportScreen.classList.toggle('decor-notes-off', motion.notes === false);
  reportScreen.classList.toggle('decor-sparks-off', motion.sparks !== undefined ? motion.sparks === false : !legacyAmbient);
  reportScreen.classList.toggle('decor-ring-off', motion.ring !== undefined ? motion.ring === false : !legacyAmbient);

  const pages = (theme && theme.pages) || {};
  document.querySelectorAll('.page[data-bg]').forEach((page) => {
    const override = pages[page.dataset.bg] || {};
    const values = {
      '--accent': override.accent || '',
      '--accent-2': override.accent2 || '',
      '--accent-rgb': hexToRgb(override.accent) || '',
      '--accent-2-rgb': hexToRgb(override.accent2) || '',
      '--pill-bg': (override.pillBg || override.pill) ? pillCssColor(override.pillBg || override.pill, PILL_SOFT_BG) : '',
      '--pill-border': (override.pillBorder || override.pill) ? pillCssColor(override.pillBorder || override.pill, PILL_SOFT_BORDER) : '',
      '--pill-text': (override.pillText || override.pill) ? pillCssColor(override.pillText || override.pill, PILL_SOFT_TEXT) : '',
      '--scrim-rgb': hexToRgb(override.scrimColor) || '',
      '--scrim-alpha': typeof override.scrim === 'number' ? String(override.scrim) : '',
    };
    for (const [name, value] of Object.entries(values)) {
      if (value) page.style.setProperty(name, value);
      else page.style.removeProperty(name);
    }
  });
}

// 字体只在主题里配置了才加载；失败/超时就保留系统字体栈，绝不阻塞报告
async function loadFonts(fonts) {
  if (!fonts || typeof FontFace === 'undefined') return;
  const slots = [
    ['display', 'ReportDisplay', '--font-display'],
    ['body', 'ReportBody', '--font-body'],
  ];
  for (const [slot, family, cssVar] of slots) {
    const url = fonts[slot];
    if (!url) continue;
    try {
      const face = new FontFace(family, `url("${url}")`);
      await Promise.race([
        face.load(),
        new Promise((resolve, reject) => setTimeout(() => reject(new Error('字体加载超时')), 2000)),
      ]);
      document.fonts.add(face);
      reportScreen.style.setProperty(cssVar, `"${family}", ${FONT_FALLBACK}`);
    } catch {
      // 静默回退
    }
  }
}

/* ---------- 自由排版 ---------- */

function ensureLayoutFont(url, family) {
  if (!url || typeof FontFace === 'undefined') return;
  const key = `${family}|${url}`;
  if (layoutFontPromises.has(key)) return;
  const promise = (async () => {
    try {
      const face = new FontFace(family, `url("${url}")`);
      await Promise.race([
        face.load(),
        new Promise((resolve, reject) => setTimeout(() => reject(new Error('字体加载超时')), 2000)),
      ]);
      document.fonts.add(face);
    } catch {
      // 静默回退
    }
  })();
  layoutFontPromises.set(key, promise);
}

function layoutFontFamily(ref, theme) {
  const fonts = (theme && theme.fonts) || {};
  if (ref === 'display') {
    ensureLayoutFont(fonts.display, 'ReportDisplay');
    return fonts.display ? `"ReportDisplay", ${FONT_FALLBACK}` : FONT_FALLBACK;
  }
  if (ref === 'body') {
    ensureLayoutFont(fonts.body, 'ReportBody');
    return fonts.body ? `"ReportBody", ${FONT_FALLBACK}` : FONT_FALLBACK;
  }
  const url = ref && fonts.presets ? fonts.presets[ref] : null;
  if (!url) return FONT_FALLBACK;
  const family = `RF-${ref}`;
  ensureLayoutFont(url, family);
  return `"${family}", ${FONT_FALLBACK}`;
}

function substituteLayoutText(text, data) {
  const result = String(text || '').replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, key) => {
    if (!PLACEHOLDER_KEYS.includes(key)) return '';
    const value = key === 'defaultJoinDate'
      ? (data && data.defaultJoinDateText)
      : key === 'joinDate'
        ? (data && data.joinDateText)
        : (data ? data[key] : '');
    if (key === 'activities') {
      const names = Array.isArray(value) ? value.filter(Boolean) : (value ? [String(value)] : []);
      return names.length ? names.join('、') : '（活动记录待补充）';
    }
    if (value === null || value === undefined || value === '') {
      if (NUMERIC_PLACEHOLDERS.has(key)) return '—';
      return FALLBACK[key] || '';
    }
    return String(value);
  });
  return spaceDigitChinese(result);
}

function layoutImageNode(element, src) {
  const node = document.createElement('img');
  node.className = 'layout-el layout-image';
  node.src = src;
  node.alt = '';
  node.loading = 'eager';
  node.style.left = `${element.x}px`;
  node.style.top = `${element.y}px`;
  node.style.width = `${element.w}px`;
  node.style.height = `${element.h}px`;
  node.style.objectFit = element.fit;
  node.style.opacity = String(element.opacity);
  node.style.zIndex = String(element.z);
  if (element.radius) node.style.borderRadius = `${element.radius}px`;
  return node;
}

function extraPhotoFor(pageKey, slot) {
  const photos = (reportData && reportData.extras && reportData.extras[pageKey]) || [];
  return photos[Math.max(0, (slot || 1) - 1)] || null;
}

function renderLayoutElement(element, theme, pageKey, data, isStory = false) {
  if (element.type === 'extra') {
    if (isStory) return null;
    const photo = extraPhotoFor(pageKey, element.slot);
    return photo ? layoutImageNode(element, photo.url) : null;
  }
  if (element.type === 'image') {
    return layoutImageNode(element, element.src);
  }

  const node = document.createElement('span');
  node.className = 'layout-el layout-text';
  node.style.left = `${element.x}px`;
  node.style.top = `${element.y}px`;
  node.style.width = `${element.w}px`;
  node.style.opacity = String(element.opacity);
  node.style.zIndex = String(element.z);
  const themeText = (theme && theme.base && theme.base.text) || '#f4f7ff';
  node.style.color = String(element.color || '').toLowerCase() === '#f4f7ff' ? themeText : element.color;
  node.style.fontSize = `${element.size}px`;
  node.style.fontWeight = String(element.weight);
  node.style.textAlign = element.align;
  node.style.lineHeight = String(element.lineHeight);
  node.style.fontFamily = layoutFontFamily(element.font, theme);

  const numeric = String(element.text || '').trim()
    .match(/^\{\{\s*(joinDays|volunteerHours|activityCount|partnerCount)\s*\}\}$/);
  const activityOnly = /^\{\{\s*activities\s*\}\}$/.test(String(element.text || '').trim());
  node.dataset.animate = numeric ? 'zoomIn' : 'fadeInUp';
  if (activityOnly) {
    // 活动记录保持默认版式的胶囊样式，而不是拼成一整行文字
    node.classList.add('layout-activity-list');
    const names = data && Array.isArray(data.activities)
      ? data.activities.filter(Boolean)
      : [];
    if (names.length === 0) {
      node.textContent = '（活动记录待补充）';
    } else {
      for (const name of names) {
        const tag = document.createElement('span');
        tag.className = 'activity-tag';
        tag.textContent = name;
        node.append(tag);
      }
    }
  } else if (numeric) {
    const value = document.createElement('span');
    value.dataset.count = numeric[1];
    value.textContent = '0';
    if (String(element.color || '').toLowerCase() === '#f4f7ff') value.className = 'layout-number-value';
    node.append(value);
  } else {
    node.textContent = substituteLayoutText(element.text, data);
  }

  if (element.unit && !activityOnly) {
    const unit = document.createElement('small');
    unit.textContent = element.unit;
    unit.style.fontSize = '0.24em';
    unit.style.marginLeft = '0.2em';
    unit.style.opacity = '0.72';
    node.append(unit);
  }
  return node;
}

// 没被排版槽位引用的照片自动兜底展示，避免上传后“消失”
function renderExtraGallery(page, photos) {
  if (!photos || photos.length === 0) return;
  const gallery = document.createElement('div');
  gallery.className = `page-extra-gallery${photos.length === 1 ? ' is-single' : ''}`;
  for (const photo of photos.slice(0, 6)) {
    const img = document.createElement('img');
    img.src = photo.url;
    img.alt = '';
    img.loading = 'eager';
    img.decoding = 'async';
    gallery.append(img);
  }
  page.append(gallery);
}

// 有排版的页面隐藏默认文字（结尾页的按钮行保留），改为渲染 390×844 设计稿
function renderLayout(theme) {
  const layout = (theme && theme.layout) || {};
  document.querySelectorAll('.page[data-bg]').forEach((page) => {
    page.querySelectorAll('.layout-canvas, .page-extra-gallery').forEach(node => node.remove());
    const pageKey = page.dataset.bg;
    const isStory = page.dataset.pageType === 'story';
    const pageInfo = reportData && Array.isArray(reportData.pages)
      ? reportData.pages.find(item => item.key === pageKey)
      : null;
    const data = isStory
      ? { ...(reportData || {}), ...storyFields(pageInfo || { title: '', config: {} }, reportData) }
      : reportData;
    const photos = isStory ? [] : ((reportData && reportData.extras && reportData.extras[pageKey]) || []);
    const spec = layout[pageKey];
    if (!spec || !Array.isArray(spec.elements) || spec.elements.length === 0) {
      page.classList.remove('layout-active');
      if (!isStory) renderExtraGallery(page, photos);
      return;
    }
    page.classList.add('layout-active');
    const canvas = document.createElement('div');
    canvas.className = 'layout-canvas';
    spec.elements.forEach((element, index) => {
      const node = renderLayoutElement(element, theme, pageKey, data, isStory);
      if (!node) return;
      node.dataset.delay = `${Math.min(index * 80, 640)}ms`;
      canvas.append(node);
    });
    page.append(canvas);

    if (!isStory) {
      const usedSlots = new Set(spec.elements.filter(element => element.type === 'extra').map(element => element.slot));
      renderExtraGallery(page, photos.filter((_, index) => !usedSlots.has(index + 1)));
    }
  });
}

// 元素按设计稿等比缩放；背景图由所在页面负责铺满
// 略小于 fit，让四周都留出一点同图模糊边，同时绝不裁切设计稿
const STAGE_SHRINK = 0.96;

function applyLayoutScale() {
  const fit = Math.min(
    reportScreen.clientWidth / LAYOUT_WIDTH,
    reportScreen.clientHeight / LAYOUT_HEIGHT
  ) || 1;
  reportScreen.style.setProperty('--layout-scale', String(fit * STAGE_SHRINK));
}

function applyLoginScale() {
  if (!loginScreen) return;
  const fit = Math.min(loginScreen.clientWidth / LAYOUT_WIDTH, loginScreen.clientHeight / LAYOUT_HEIGHT) || 1;
  loginScreen.style.setProperty('--login-scale', String(fit * STAGE_SHRINK));
}

function applyScreenScales() {
  applyLayoutScale();
  applyLoginScale();
}

window.addEventListener('resize', applyScreenScales);
window.addEventListener('orientationchange', applyScreenScales);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', applyScreenScales);
  window.visualViewport.addEventListener('scroll', applyScreenScales);
}
if (typeof ResizeObserver !== 'undefined') {
  const scaleObserver = new ResizeObserver(() => applyScreenScales());
  scaleObserver.observe(loginScreen);
  scaleObserver.observe(reportScreen);
}
requestAnimationFrame(() => applyScreenScales());

/* ---------- 背景音乐 ---------- */

function musicPreference() {
  try {
    return localStorage.getItem(MUSIC_PREF_KEY);
  } catch {
    return null; // 隐私模式下读不到，按默认（自动播放）处理
  }
}

function rememberMusicPreference(value) {
  try {
    localStorage.setItem(MUSIC_PREF_KEY, value);
  } catch {
    // 写不进去不影响本次播放
  }
}

function setMusicState(playing) {
  musicToggle.classList.toggle('is-playing', playing);
  musicToggle.setAttribute('aria-label', playing ? '关闭背景音乐' : '播放背景音乐');
}

function playMusic() {
  bgm.play().then(() => setMusicState(true)).catch(() => setMusicState(false));
}

function stopMusic() {
  bgm.pause();
  setMusicState(false);
}

function setupMusic(url) {
  musicToggle.hidden = !url;
  if (!url) {
    bgm.removeAttribute('src');
    setMusicState(false);
    return;
  }
  if (bgm.getAttribute('src') !== url) bgm.setAttribute('src', url);
  bgm.volume = MUSIC_VOLUME;
  // 上次是自己关掉的，这次就不要自动响起来；预览模式不改动真实用户的偏好
  if (!previewMode && musicPreference() === 'off') setMusicState(false);
  else playMusic();
}

musicToggle.addEventListener('click', () => {
  if (bgm.paused) {
    if (!previewMode) rememberMusicPreference('on');
    playMusic();
  } else {
    if (!previewMode) rememberMusicPreference('off');
    stopMusic();
  }
});

// 文件缺失或解码失败时，把开关一起藏掉
bgm.addEventListener('error', () => {
  musicToggle.hidden = true;
});

/* ---------- 屏幕切换 ---------- */

const DEFAULT_LOGIN_STYLE = {
  bgStart: '#0d1b3e',
  bgEnd: '#233a86',
  accent: '#7dd3fc',
  buttonStart: '#60a5fa',
  text: '#f4f7ff',
  scrimColor: '#060a14',
  scrim: 0.45,
  bgImage: '',
  inputBg: '#f4f7ff',
  inputBorder: '#f4f7ff',
  inputPlaceholder: '#f4f7ff',
  inputFont: null,
  inputFontUrl: '',
  font: null,
  fontUrl: '',
  bgFade: 5,
};

function loadLoginFont(url, family, variable) {
  if (!url || typeof FontFace === 'undefined') {
    loginScreen.style.removeProperty(variable);
    return;
  }
  const face = new FontFace(family, `url("${url}")`);
  Promise.race([
    face.load(),
    new Promise((resolve, reject) => setTimeout(() => reject(new Error('字体加载超时')), 2000)),
  ]).then(() => {
    document.fonts.add(face);
    loginScreen.style.setProperty(variable, `"${family}", ${FONT_FALLBACK}`);
  }).catch(() => {
    loginScreen.style.removeProperty(variable);
  });
}

function loginButtonText(style) {
  const rgb = hexToRgb(style.buttonStart) || hexToRgb(style.accent);
  if (!rgb) return '#071021';
  const [r, g, b] = rgb.split(',').map(Number);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? '#071021' : '#ffffff';
}

function applyLoginStyle(raw) {
  const style = { ...DEFAULT_LOGIN_STYLE, ...(raw || {}) };
  const accentRgb = hexToRgb(style.accent) || '125, 211, 252';
  const textRgb = hexToRgb(style.text) || '244, 247, 255';
  const scrimRgb = hexToRgb(style.scrimColor) || '6, 10, 20';
  loginScreen.style.setProperty('--login-bg-start', style.bgStart);
  loginScreen.style.setProperty('--login-bg-end', style.bgEnd);
  loginScreen.style.setProperty('--accent', style.accent);
  loginScreen.style.setProperty('--accent-rgb', accentRgb);
  loginScreen.style.setProperty('--text', style.text);
  loginScreen.style.setProperty('--text-rgb', textRgb);
  loginScreen.style.setProperty('--text-dim', `rgba(${textRgb}, 0.72)`);
  loginScreen.style.setProperty('--text-faint', `rgba(${textRgb}, 0.5)`);
  loginScreen.style.setProperty('--login-btn-start', style.buttonStart);
  loginScreen.style.setProperty('--login-btn-text', loginButtonText(style));
  loginScreen.style.setProperty('--login-scrim-rgb', scrimRgb);
  loginScreen.style.setProperty('--login-scrim-alpha', String(style.scrim));
  loginScreen.style.setProperty('--login-fade', `${style.bgFade ?? 5}%`);
  loginScreen.style.setProperty('--login-input-bg', pillCssColor(style.inputBg, 'rgba(244, 247, 255, 0.07)'));
  loginScreen.style.setProperty('--login-input-border', pillCssColor(style.inputBorder, 'rgba(244, 247, 255, 0.16)'));
  loginScreen.style.setProperty('--login-input-placeholder', pillCssColor(style.inputPlaceholder, 'var(--text-faint, rgba(244, 247, 255, 0.5))'));
  loadLoginFont(style.fontUrl, 'LoginPageFont', '--login-text-font');
  loadLoginFont(style.inputFontUrl, 'LoginInputFont', '--login-input-font');
  if (loginBg) {
    loginBg.textContent = '';
    if (style.bgImage) {
      loginScreen.classList.add('has-login-bg');
      const blur = document.createElement('img');
      blur.className = 'login-bg-blur';
      blur.src = style.bgImage;
      blur.alt = '';
      blur.draggable = false;
      const clear = document.createElement('img');
      clear.className = 'login-bg-clear';
      clear.src = style.bgImage;
      clear.alt = '';
      clear.draggable = false;
      loginBg.append(blur, clear);
      loginBg.hidden = false;
    } else {
      loginScreen.classList.remove('has-login-bg');
      loginBg.hidden = true;
    }
  }
}

async function loadLoginCopy() {
  try {
    const data = await request('/api/login-copy');
    applyLoginStyle(data.style);
    const preface = typeof data.preface === 'string' ? data.preface : '';
    loginPreface.textContent = preface;
    loginPreface.hidden = preface === '';
  } catch {
    // 接口不可用时保留 HTML 里的默认文案
  }
}

function showLoginError(message) {
  loginError.textContent = message;
  loginError.hidden = false;
}

function hideLoginError() {
  loginError.textContent = '';
  loginError.hidden = true;
}

function showLogin(message) {
  reportScreen.hidden = true;
  loginScreen.hidden = false;
  requestAnimationFrame(applyLoginScale);
  stopMusic();
  loginBtn.disabled = false;
  loginBtn.textContent = '进入报告';
  if (message) showLoginError(message);
  else hideLoginError();
  playAnimations(loginScreen);
  if (swiper) swiper.slideTo(0, 0);
}

function enterReport(data) {
  if (swiper) {
    swiper.destroy(true, false);
    swiper = null;
  }
  const pages = Array.isArray(data.pages) ? data.pages : [];
  buildSlides(pages, data);
  renderReport(data);
  loginScreen.hidden = true;
  reportScreen.hidden = false;
  hideLoginError();

  const wrapper = document.querySelector('#reportSwiper .swiper-wrapper');
  const slides = wrapper.querySelectorAll('.swiper-slide');
  const lastSlide = slides[slides.length - 1] || null;
  if (lastSlide) {
    // 正常都有 .page-inner；兜底挂到 slide 上，避免自定义页面丢按钮
    const host = lastSlide.querySelector('.page-inner') || lastSlide;
    host.append(endingActions);
    endingActions.hidden = false;
  } else {
    endingActions.hidden = true;
  }

  applyTheme(data.theme);
  loadFonts(data.theme && data.theme.fonts);
  applyBackgrounds(data.backgrounds);
  setupMusic(data.music);
  renderLayout(data.theme);
  applyLayoutScale();
  requestAnimationFrame(applyLayoutScale);

  // 切页光圈跟随内容中心：有排版时挂在设计画布，默认版式挂在 .page-inner
  // 有成员附加图片的页面不显示光圈，避免和照片抢视觉
  slides.forEach((page) => {
    if (page.querySelector('.entry-ring')) return;
    const extraPhotos = data.extras && data.extras[page.dataset.bg];
    if (extraPhotos && extraPhotos.length > 0) return;
    const ring = document.createElement('span');
    ring.className = 'entry-ring';
    ring.setAttribute('aria-hidden', 'true');
    (page.querySelector('.layout-canvas') || page.querySelector('.page-inner') || page).append(ring);
  });

  if (previewMode) {
    logoutBtn.hidden = true;
    previewBadge.hidden = false;
  }

  document.querySelector('.swiper-pagination').textContent = '';
  swiper = new Swiper('#reportSwiper', {
    direction: 'vertical',
    speed: 800,
    resistanceRatio: 0.6,
    mousewheel: true,
    observer: true,
    observeParents: true,
    pagination: { el: '.swiper-pagination', clickable: true },
    on: {
      slideChangeTransitionStart(instance) {
        playPage(instance.slides[instance.activeIndex]);
      },
    },
  });
  swiper.slideTo(0, 0);
  playPage(swiper.slides[0]);
}

/* ---------- 登录与退出 ---------- */

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideLoginError();

  const name = studentNameInput.value.trim();
  const studentId = studentIdInput.value.trim();
  if (!name || !studentId) {
    showLoginError('请填写姓名和学号');
    return;
  }

  loginBtn.disabled = true;
  loginBtn.textContent = '正在打开…';

  try {
    await request('/api/login', { method: 'POST', body: { name, studentId } });
    const data = await request('/api/report');
    enterReport(data);
  } catch (error) {
    showLoginError(error.message);
    loginBtn.disabled = false;
    loginBtn.textContent = '进入报告';
  }
});

logoutBtn.addEventListener('click', async () => {
  if (previewMode) return; // 预览窗口不能销毁管理员与成员共用的会话
  logoutBtn.disabled = true;
  try {
    await request('/api/logout', { method: 'POST' });
  } catch {
    // 服务端退出失败也回到登录页，避免卡在报告里
  }
  logoutBtn.disabled = false;
  showLogin('已退出登录');
});

/* ---------- 启动 ---------- */

// 真实报告预览：管理面板用新窗口打开 /index.html?preview=1&student=..&themeId=..
// 只依赖管理员会话，绝不调用 /api/logout（会连管理面板一起退掉）
async function startPreview(params) {
  previewMode = true;
  try {
    await request('/api/admin/session');
  } catch {
    showLogin('请先在管理面板登录，再打开真实报告预览');
    return;
  }

  const studentId = params.get('student') || '';
  if (!studentId) {
    showLogin('预览链接缺少成员学号');
    return;
  }

  try {
    const themeId = params.get('themeId') || '';
    const query = themeId ? `?themeId=${encodeURIComponent(themeId)}` : '';
    const data = await request(`/api/admin/students/${encodeURIComponent(studentId)}/report${query}`);
    enterReport(data);
  } catch (error) {
    showLogin(`无法打开预览：${error.message}`);
  }
}

(async function start() {
  const params = new URLSearchParams(location.search);
  if (params.get('preview') === '1') {
    await startPreview(params);
    return;
  }

  loadLoginCopy();
  applyLoginScale();
  playAnimations(loginScreen);
  try {
    const data = await request('/api/report');
    enterReport(data);
  } catch (error) {
    if (error.status !== 401) {
      showLoginError('无法连接服务器，请刷新重试');
    }
  }
})();
