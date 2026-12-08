const FALLBACK = {
  partnerLine: '这一学期，你和伙伴们并肩同行。',
  partnerCaption: '这一学期，你和伙伴们并肩同行。',
  reportTerm: '',
  message: '（暂无寄语）',
  keyword: '待揭晓',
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
  'keyword', 'storyKicker', 'storyTitle', 'storyDate', 'storyBody', 'storyFooter',
  'defaultJoinDate', 'joinDate',
];
const NUMERIC_PLACEHOLDERS = new Set(['joinDays', 'volunteerHours', 'activityCount', 'partnerCount']);
const PAGE_TYPES = new Set(['cover', 'stat', 'activities', 'memory', 'partners', 'keyword', 'message', 'story', 'timeline']);

// 活动名称里的字面换行标记：存储保留原文，渲染时转成换行符（配合 white-space: pre-line）
const LINE_BREAK_TOKEN = /\{\{\s*\\n\s*\}\}/g;

function applyLineBreaks(value) {
  return String(value == null ? '' : value).replace(LINE_BREAK_TOKEN, '\n');
}

// 部长寄语的行级右对齐：行首 {{right}} 标记只影响该行，其余行保持原有对齐
const MESSAGE_RIGHT = /^\s*\{\{\s*right\s*\}\}/;

function appendMessageBlocks(container, text) {
  const source = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  if (!/\{\{\s*right\s*\}\}/.test(source)) {
    container.textContent = source;
    return;
  }
  container.textContent = '';
  let buffer = [];
  const flush = () => {
    if (buffer.length === 0) return;
    container.append(document.createTextNode(buffer.join('\n')));
    buffer = [];
  };
  for (const line of source.split('\n')) {
    const matched = MESSAGE_RIGHT.exec(line);
    if (!matched) { buffer.push(line); continue; }
    flush();
    const block = document.createElement('span');
    block.className = 'message-right';
    block.style.display = 'block';
    block.style.textAlign = 'right';
    block.textContent = line.slice(matched[0].length).replace(/^\s+/, '');
    container.append(block);
  }
  flush();
}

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
  document.querySelectorAll('#reportSwiper .swiper-slide').forEach((other) => {
    if (other !== slide) resetPhotoLayers(other, true);
  });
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

function photoGeometry(target, slide, fraction = 0.86) {
  const slideRect = slide.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;

  // 排版画布/时间轴舞台可能非等比缩放，位移要按各自轴换算回元素内部坐标
  const localWidth = target.offsetWidth || rect.width;
  const localHeight = target.offsetHeight || rect.height;
  const scaleX = localWidth > 0 ? rect.width / localWidth : 1;
  const scaleY = localHeight > 0 ? rect.height / localHeight : 1;
  return {
    dx: (slideRect.left + slideRect.width / 2 - (rect.left + rect.width / 2)) / scaleX,
    dy: (slideRect.top + slideRect.height / 2 - (rect.top + rect.height / 2)) / scaleY,
    scale: Math.max(1, slideRect.width * fraction / rect.width),
  };
}

const PHOTO_LAYERS = '.layout-canvas, .page-extra-gallery, .layout-timeline, .timeline-stage';
const PHOTO_ZOOM_SELECTOR = '.layout-canvas .layout-image.is-zoomable, .page-extra-gallery img, .timeline-photo.is-zoomable';
const PHOTO_SHOWCASE_SELECTOR = '.layout-canvas .layout-image:not(.has-entry-animation), .page-extra-gallery img, .timeline-photo.is-showcase';

function photoLayerOf(node) {
  return node.closest(PHOTO_LAYERS);
}

function releasePhotoLayer(layer) {
  if (!layer) return;
  if (layer.querySelector('.is-photo-active')) return;
  const slide = layer.closest('.swiper-slide');
  if (slide && slide._photoZoom && photoLayerOf(slide._photoZoom) === layer) return;
  layer.classList.remove('is-photo-layer-active');
}

function bindPhotoZoom(target, slide) {
  if (target.dataset.photoClickBound === '1') return;
  target.dataset.photoClickBound = '1';
  target.addEventListener('click', (event) => {
    event.stopPropagation();
    togglePhotoZoom(target, slide);
  });
}

function closePhotoZoom(target, slide, immediate = false) {
  if (!target) return;
  const startTransform = target.dataset.zoomTransform || 'translate(0, 0) scale(1)';
  const timelineNode = target.closest('.timeline-node');
  const layer = photoLayerOf(target);
  if (typeof target.getAnimations === 'function') target.getAnimations().forEach(animation => animation.cancel());
  target.classList.remove('is-photo-zoomed');
  target.dataset.photoZoomed = '';
  if (slide._photoZoom === target) slide._photoZoom = null;

  const cleanup = () => {
    target.classList.remove('is-photo-active');
    target.style.willChange = '';
    if (timelineNode) timelineNode.classList.remove('is-photo-active');
    releasePhotoLayer(layer);
  };

  if (immediate || typeof target.animate !== 'function') {
    cleanup();
    return;
  }
  // 回缩期间保留 is-photo-active / is-photo-layer-active，否则 z-index 会提前掉回层底
  const animation = target.animate([
    { transform: startTransform },
    { transform: 'translate(0, 0) scale(1)' },
  ], { duration: 420, easing: 'ease-in-out', fill: 'both' });
  animation.onfinish = cleanup;
}

function togglePhotoZoom(target, slide) {
  if (target.dataset.photoReady !== '1' || typeof target.animate !== 'function') return;
  if (slide._photoZoom === target) {
    closePhotoZoom(target, slide);
    return;
  }
  if (slide._photoZoom) closePhotoZoom(slide._photoZoom, slide, true);
  // 清掉上一次回缩/展示动画的残留提升类，避免旧动画回调误删新图层
  resetPhotoLayers(slide, true);

  if (typeof target.getAnimations === 'function') target.getAnimations().forEach(animation => animation.cancel());
  const geometry = photoGeometry(target, slide);
  if (!geometry) return;

  target.style.willChange = 'transform';
  target.classList.add('is-photo-active', 'is-photo-zoomed');
  target.dataset.photoZoomed = '1';
  target.dataset.zoomTransform = `translate(${geometry.dx}px, ${geometry.dy}px) scale(${geometry.scale})`;
  slide._photoZoom = target;
  const timelineNode = target.closest('.timeline-node');
  if (timelineNode) timelineNode.classList.add('is-photo-active');
  const layer = photoLayerOf(target);
  if (layer) layer.classList.add('is-photo-layer-active');

  target.animate([
    { transform: 'translate(0, 0) scale(1)' },
    { transform: target.dataset.zoomTransform },
  ], { duration: 420, easing: 'ease-in-out', fill: 'both' });
}

function resetPhotoLayers(slide, cancelAnimations = false) {
  if (!slide) return;
  if (slide._photoZoom) closePhotoZoom(slide._photoZoom, slide, true);
  slide._photoZoom = null;
  slide.querySelectorAll(`${PHOTO_ZOOM_SELECTOR}, ${PHOTO_SHOWCASE_SELECTOR}`).forEach((node) => {
    if (cancelAnimations && typeof node.getAnimations === 'function') {
      node.getAnimations().forEach(animation => animation.cancel());
    }
    node.classList.remove('is-photo-active', 'is-photo-zoomed');
    node.dataset.photoZoomed = '';
    node.style.willChange = '';
  });
  slide.querySelectorAll('.timeline-node.is-photo-active').forEach(node => node.classList.remove('is-photo-active'));
  slide.querySelectorAll(PHOTO_LAYERS).forEach(node => node.classList.remove('is-photo-layer-active'));
}

// 页面内照片依次从画面中心放大到接近屏宽，停留后缩回原位置
function playPhotoShowcase(slide) {
  resetPhotoLayers(slide, true);
  const zoomables = [...slide.querySelectorAll(PHOTO_ZOOM_SELECTOR)];
  const showcases = [...slide.querySelectorAll(PHOTO_SHOWCASE_SELECTOR)];
  // 放大关闭的照片不挂指针事件；开启的先绑定并置为可点击
  zoomables.forEach((node) => {
    bindPhotoZoom(node, slide);
    node.dataset.photoReady = '1';
  });
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || showcases.length === 0 || typeof Element.prototype.animate !== 'function') return;
  const duration = 2700; // 500ms 入场 + 1500ms 停留 + 700ms 归位
  const growEnd = 500 / duration;
  const holdEnd = 2000 / duration;

  showcases.forEach((node, index) => {
    if (typeof node.animate !== 'function') return;
    if (typeof node.getAnimations === 'function') node.getAnimations().forEach(animation => animation.cancel());
    node.classList.remove('is-photo-active', 'is-photo-zoomed');
    node.dataset.photoZoomed = '';
    node.dataset.photoReady = '0';

    const geometry = photoGeometry(node, slide);
    if (!geometry) {
      node.dataset.photoReady = '1';
      return;
    }
    const startScale = Math.min(0.22, geometry.scale * 0.18);
    const computedOpacity = Number(window.getComputedStyle(node).opacity);
    const finalOpacity = Number.isFinite(computedOpacity) && computedOpacity > 0 ? computedOpacity : 1;

    const timelineNode = node.closest('.timeline-node');
    if (timelineNode) timelineNode.classList.add('is-photo-active');
    const layer = photoLayerOf(node);
    if (layer) layer.classList.add('is-photo-layer-active');
    node.classList.add('is-photo-active');
    node.style.willChange = 'transform, opacity';
    const animation = node.animate([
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
      node.classList.remove('is-photo-active');
      node.style.willChange = '';
      if (timelineNode) timelineNode.classList.remove('is-photo-active');
      releasePhotoLayer(layer);
    };
    animation.onfinish = () => {
      cleanup();
      node.dataset.photoReady = '1';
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
      <p class="line keyword-meta" data-animate="fadeIn"><span data-field="name"></span><span class="keyword-dot"> · </span><span data-field="department"></span></p>
      <p class="sub keyword-term" data-animate="fadeIn" data-delay="80ms"><span data-field="reportTerm"></span> · 校学生会回顾</p>
      <p class="line keyword-kicker" data-animate="fadeIn" data-delay="160ms">你的学期关键词是</p>
      <h2 class="huge keyword-main" data-animate="zoomIn" data-delay="220ms"><span data-field="keyword"></span></h2>
      <p class="sub activity-caption keyword-closing" data-animate="fadeInUp" data-delay="480ms">这是我们记得的、关于你的一个片段。还有更多面的你，值得在今后的相处中继续了解。</p>
    `;
  }

  if (type === 'message') {
    return `
      <p class="line message-kicker" data-animate="fadeIn">部长寄语</p>
      <h2 class="huge message-title" data-animate="fadeInUp" data-delay="120ms">有些话想对你说</h2>
      <p class="message" data-animate="fadeInUp" data-delay="240ms" data-field="message"></p>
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
    if (type === 'timeline') {
      const stage = document.createElement('div');
      stage.className = 'timeline-stage';
      buildTimelinePage(stage, page, data);
      section.append(stage);
    } else {
      const inner = document.createElement('div');
      inner.className = 'page-inner';
      if (type === 'story') buildStoryPage(inner, page, data);
      else inner.innerHTML = pageTemplate({ ...page, type });
      section.append(inner);
      if (type === 'activities') fillActivityList(inner, data.activities);
    }
    wrapper.append(section);
  }
}

function timelinePath(points) {
  if (!Array.isArray(points) || points.length < 2) return '';
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    path += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }
  return path;
}

const TIMELINE_BODY_HEIGHT = 600;
const TIMELINE_STYLE_DEFAULTS = Object.freeze({
  curveColor: '',
  curveWidth: 1.6,
  photoW: 72,
  photoH: 72,
  photoRadius: 12,
  photoBorderWidth: 1,
  photoBorderColor: '',
  photoFit: 'cover',
  dateSize: 10,
  dateColor: '',
  nameSize: 11.5,
  nameColor: '',
  photoAnimate: false,
  photoZoom: true,
});

function timelineStyleFor(element) {
  return { ...TIMELINE_STYLE_DEFAULTS, ...((element && element.timeline) || {}) };
}

function applyTimelineStyle(node, style) {
  const setOrRemove = (name, value) => {
    if (value === undefined || value === null || value === '') node.style.removeProperty(name);
    else node.style.setProperty(name, String(value));
  };
  setOrRemove('--tl-curve-color', style.curveColor);
  node.style.setProperty('--tl-curve-width', String(style.curveWidth));
  node.style.setProperty('--tl-photo-w', `${style.photoW}px`);
  node.style.setProperty('--tl-photo-h', `${style.photoH}px`);
  node.style.setProperty('--tl-photo-radius', `${style.photoRadius}px`);
  node.style.setProperty('--tl-photo-border-w', `${style.photoBorderWidth}px`);
  setOrRemove('--tl-photo-border-c', style.photoBorderColor);
  node.style.setProperty('--tl-photo-fit', style.photoFit);
  node.style.setProperty('--tl-date-size', `${style.dateSize}px`);
  setOrRemove('--tl-date-c', style.dateColor);
  node.style.setProperty('--tl-name-size', `${style.nameSize}px`);
  setOrRemove('--tl-name-c', style.nameColor);
}

function timelineActivitiesFor(part, data) {
  const wanted = Number(part) || 1;
  return (Array.isArray(data.timelineActivities) ? data.timelineActivities : [])
    .filter(item => (Number(item.part) || 1) === wanted)
    .sort((a, b) => (a.position || 0) - (b.position || 0));
}

function fillTimelineBody(body, activities, height, style) {
  const tl = { ...TIMELINE_STYLE_DEFAULTS, ...(style || {}) };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'timeline-svg');
  svg.setAttribute('viewBox', `0 0 390 ${height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('class', 'timeline-curve');
  body.append(svg);
  svg.append(path);

  const count = activities.length;
  const top = 18;
  const bottom = height - 18;
  const points = activities.map((item, index) => ({
    x: index % 2 === 0 ? 105 : 285,
    y: count > 1 ? top + ((bottom - top) * index) / (count - 1) : height / 2,
  }));
  path.setAttribute('d', timelinePath([{ x: 195, y: 0 }, ...points, { x: 195, y: height }]));

  activities.forEach((item, index) => {
    const point = points[index];
    const node = document.createElement('div');
    node.className = `timeline-node ${index % 2 === 0 ? 'left' : 'right'}`;
    node.style.top = `${point.y - (Number(tl.photoH) || 54) / 2}px`;
    node.dataset.animate = 'fadeInUp';
    node.dataset.delay = `${Math.min(180 + index * 55, 700)}ms`;

    const photo = document.createElement('div');
    photo.className = 'timeline-photo';
    if (item.photoUrl) {
      if (tl.photoZoom) photo.classList.add('is-zoomable');
      if (tl.photoAnimate) photo.classList.add('is-showcase');
      const img = document.createElement('img');
      img.src = item.photoUrl;
      img.alt = '';
      img.loading = 'eager';
      img.draggable = false;
      photo.append(img);
    } else {
      photo.classList.add('is-placeholder');
      const dot = document.createElement('span');
      dot.textContent = '◇';
      photo.append(dot);
    }

    const copy = document.createElement('div');
    copy.className = 'timeline-copy';
    const date = document.createElement('p');
    date.className = 'timeline-date';
    date.textContent = item.dateLabel || '';
    const name = document.createElement('p');
    name.className = 'timeline-name';
    name.textContent = applyLineBreaks(item.title);
    copy.append(date, name);
    node.append(photo, copy);
    body.append(node);
  });
}

function renderTimelineLayoutElement(element, data) {
  const style = timelineStyleFor(element);
  const node = document.createElement('div');
  node.className = 'layout-el layout-timeline';
  node.style.left = `${element.x}px`;
  node.style.top = `${element.y}px`;
  node.style.width = `${element.w}px`;
  node.style.height = `${element.h}px`;
  node.style.opacity = String(element.opacity);
  node.style.zIndex = String(element.z);
  applyTimelineStyle(node, style);
  const stage = document.createElement('div');
  stage.className = 'layout-timeline-stage';
  stage.style.width = '390px';
  stage.style.height = `${TIMELINE_BODY_HEIGHT}px`;
  // 等比缩放，避免照片框/文字在宽扁或瘦长元素里被拉伸；水平居中、顶部对齐
  const scale = Math.min(element.w / 390, element.h / TIMELINE_BODY_HEIGHT);
  stage.style.transform = `translateX(-50%) scale(${scale})`;
  const body = document.createElement('div');
  body.className = 'timeline-body';
  body.style.top = '0';
  body.style.height = `${TIMELINE_BODY_HEIGHT}px`;
  fillTimelineBody(body, timelineActivitiesFor(data.timelinePart, data), TIMELINE_BODY_HEIGHT, style);
  stage.append(body);
  node.append(stage);
  return node;
}

function buildTimelinePage(stage, page, data) {
  const config = page.config || {};
  const part = Number(config.part) || 1;
  const activities = timelineActivitiesFor(part, data);
  const style = timelineStyleFor(null);
  applyTimelineStyle(stage, style);

  const head = document.createElement('div');
  head.className = 'timeline-head';
  const kickerText = substituteStoryText(config.kicker, data);
  const titleText = substituteStoryText(config.title, data);
  if (kickerText) {
    const kicker = document.createElement('p');
    kicker.className = 'timeline-kicker';
    kicker.textContent = kickerText;
    kicker.dataset.animate = 'fadeIn';
    head.append(kicker);
  }
  if (titleText) {
    const title = document.createElement('h2');
    title.className = 'timeline-title';
    title.textContent = titleText;
    title.dataset.animate = 'fadeInUp';
    title.dataset.delay = '80ms';
    head.append(title);
  }
  const paragraphs = Array.isArray(config.paragraphs) ? config.paragraphs : [];
  paragraphs.slice(0, 2).forEach((paragraph, index) => {
    const node = document.createElement('p');
    node.className = 'timeline-intro';
    node.textContent = substituteStoryText(paragraph, data);
    node.dataset.animate = 'fadeInUp';
    node.dataset.delay = `${140 + index * 60}ms`;
    head.append(node);
  });
  stage.append(head);

  const body = document.createElement('div');
  body.className = 'timeline-body';
  fillTimelineBody(body, activities, TIMELINE_BODY_HEIGHT, style);
  stage.append(body);

  const footerText = substituteStoryText(config.footer, data);
  if (footerText) {
    const footer = document.createElement('p');
    footer.className = 'timeline-footer';
    footer.textContent = footerText;
    footer.dataset.animate = 'fadeInUp';
    footer.dataset.delay = '600ms';
    stage.append(footer);
  }
}

function renderReport(data) {
  reportData = data;
  document.querySelectorAll('[data-field]').forEach((node) => {
    const value = data[node.dataset.field];
    const empty = value === null || value === undefined || value === '';
    const text = empty ? FALLBACK[node.dataset.field] || '' : String(value);
    if (node.dataset.field === 'message') {
      appendMessageBlocks(node, applyLineBreaks(text));
      return;
    }
    node.textContent = node.dataset.field === 'activity1Name' || node.dataset.field === 'activity2Name'
      ? applyLineBreaks(text)
      : text;
  });
  document.querySelectorAll('.keyword-meta').forEach((node) => {
    const name = node.querySelector('[data-field="name"]');
    const dept = node.querySelector('[data-field="department"]');
    const dot = node.querySelector('.keyword-dot');
    if (dot && (!name || !dept || !name.textContent.trim() || !dept.textContent.trim())) dot.hidden = true;
  });
}

// 登录后已全量预加载，构建报告时所有背景直接设置 src（命中 HTTP 缓存）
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

/* ---------- 报告加载遮罩 ---------- */

const reportLoader = document.getElementById('reportLoader');
const reportLoaderTitle = document.getElementById('reportLoaderTitle');
const reportLoaderBar = document.getElementById('reportLoaderBar');
const reportLoaderPercent = document.getElementById('reportLoaderPercent');
const reportLoaderText = document.getElementById('reportLoaderText');
let reportLoaderDone = false;

// 全局加载遮罩样式（settings.loader_style）：空值回退 CSS 默认/主题变量
function applyLoaderStyle(style) {
  if (!reportLoader) return;
  const config = style && typeof style === 'object' ? style : {};
  const setVar = (name, value) => {
    if (value === undefined || value === null || value === '') reportLoader.style.removeProperty(name);
    else reportLoader.style.setProperty(name, String(value));
  };
  const setRgb = (name, hex) => {
    const rgb = hexToRgb(hex);
    if (rgb) reportLoader.style.setProperty(name, rgb);
    else reportLoader.style.removeProperty(name);
  };
  setRgb('--loader-mask-rgb', config.maskColor);
  setVar('--loader-mask-opacity', config.maskOpacity);
  setRgb('--loader-card-rgb', config.cardColor);
  setVar('--loader-card-opacity', config.cardOpacity);
  setRgb('--loader-track-rgb', config.trackColor);
  setVar('--loader-track-opacity', config.trackOpacity);
  setVar('--loader-bar-from', config.barFrom);
  setVar('--loader-bar-to', config.barTo);
  setVar('--loader-text', config.textColor);
  setVar('--loader-bar-h', config.barHeight ? `${config.barHeight}px` : '');
  setVar('--loader-bar-r', config.barRadius === undefined || config.barRadius === null ? '' : `${config.barRadius}px`);
  setVar('--loader-bar-w', config.barWidth ? `${config.barWidth}px` : '');
  if (reportLoaderTitle) {
    const title = String(config.title || '').trim();
    reportLoaderTitle.textContent = title || '正在加载报告';
  }
  reportLoader.classList.toggle('loader-no-percent', config.showPercent === false);
  reportLoader.classList.toggle('loader-no-bytes', config.showBytes === false);
}

function setReportLoaderProgress(ratio, loaded, total) {
  const value = Math.max(0, Math.min(1, ratio));
  if (reportLoaderBar) reportLoaderBar.style.width = `${Math.round(value * 100)}%`;
  if (reportLoaderPercent) reportLoaderPercent.textContent = `${Math.round(value * 100)}%`;
  if (!reportLoaderText) return;
  if (Number.isFinite(loaded) && Number.isFinite(total) && total > 0) {
    const mb = value => (value / 1024 / 1024).toFixed(1);
    reportLoaderText.textContent = `已加载 ${mb(Math.min(loaded, total))} / ${mb(total)} MB`;
  } else {
    reportLoaderText.textContent = '';
  }
}

function showReportLoader() {
  reportLoaderDone = false;
  if (!reportLoader) return;
  reportLoader.hidden = false;
  setReportLoaderProgress(0);
  requestAnimationFrame(() => reportLoader.classList.add('is-visible'));
}

function hideReportLoader() {
  if (!reportLoader || reportLoaderDone) return Promise.resolve();
  reportLoaderDone = true;
  setReportLoaderProgress(1);
  return new Promise((resolve) => {
    setTimeout(() => {
      reportLoader.classList.remove('is-visible');
      setTimeout(() => {
        reportLoader.hidden = true;
        resolve();
      }, 320);
    }, 160);
  });
}

// 按字节全量预加载：读取响应流累计进度并写入 HTTP 缓存；失败/超时跳过并记录
async function preloadAssets(assets, { onProgress, timeoutMs = 30000 } = {}) {
  const list = Array.isArray(assets) ? assets : [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let total = list.reduce((sum, item) => sum + (Number(item && item.bytes) || 0), 0);
  let loaded = 0;
  const failed = [];
  const queue = list.slice();
  const report = () => { if (onProgress) onProgress(total > 0 ? loaded / total : 0, loaded, total); };
  const loadOne = async (item) => {
    const url = item && item.url;
    if (!url) return;
    try {
      const response = await fetch(url, { credentials: 'same-origin', signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (!item.bytes) {
        const length = Number(response.headers.get('content-length'));
        if (Number.isFinite(length) && length > 0) {
          total += length;
          report();
        }
      }
      if (!response.body || typeof response.body.getReader !== 'function') {
        await response.arrayBuffer();
        loaded += Number(item.bytes) || 0;
        report();
        return;
      }
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          loaded += value.length;
          report();
        }
      }
    } catch {
      failed.push(url);
    }
  };
  const workers = Array.from({ length: 6 }, async () => {
    while (queue.length > 0) {
      const item = queue.shift();
      await loadOne(item);
    }
  });
  await Promise.all(workers);
  clearTimeout(timer);
  if (onProgress) onProgress(1, total, total);
  return failed;
}

// 预加载失败的资源：进入报告后后台静默补一次（img/字体本身也会正常请求）
function retryFailedAssets(urls) {
  for (const url of (urls || []).slice(0, 20)) {
    fetch(url, { credentials: 'same-origin' }).then(res => res.arrayBuffer()).catch(() => {});
  }
}

// 登录成功/自动会话/预览统一入口：遮罩上显示字节进度，加载完再构建报告
async function openReport(data) {
  applyLoaderStyle(data && data.loaderStyle);
  showReportLoader();
  const failed = await preloadAssets(data && data.assets, {
    onProgress: (ratio, loaded, total) => setReportLoaderProgress(ratio, loaded, total),
  });
  // 等遮罩完全淡出后再切报告，避免半透明遮罩叠在首屏背景上出现色偏
  await hideReportLoader();
  await enterReport(data);
  if (failed.length > 0) retryFailedAssets(failed);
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
  const raw = String(text || '');
  // 姓名/部门一行：部门为空时折叠分隔点
  if (/^\s*\{\{\s*name\s*\}\}\s*·\s*\{\{\s*department\s*\}\}\s*$/.test(raw)) {
    return [data && data.name, data && data.department].filter(Boolean).join(' · ');
  }
  // 旧的独立署名行已下线（落款并入寄语正文），历史排版里的该行不再渲染
  if (/^\s*——\s*\{\{\s*ministerSignature\s*\}\}\s*$/.test(raw)) return '';
  const result = raw.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, key) => {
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
  return applyLineBreaks(spaceDigitChinese(result));
}

function layoutImageNode(element, src) {
  const node = document.createElement('img');
  node.className = 'layout-el layout-image';
  if (element.zoom !== false) node.classList.add('is-zoomable');
  if (element.animate) {
    node.classList.add('has-entry-animation');
    node.dataset.animate = element.animate;
  }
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

function renderLayoutElement(element, theme, pageKey, data, isUnified = false) {
  if (element.type === 'timeline') return renderTimelineLayoutElement(element, data);
  if (element.type === 'extra') {
    if (isUnified) return null;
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
  node.dataset.animate = element.animate || (numeric ? 'zoomIn' : 'fadeInUp');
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
    const value = substituteLayoutText(element.text, data);
    if (!value) return null;
    if (String(element.text || '').includes('{{message}}')) {
      appendMessageBlocks(node, value);
    } else {
      node.textContent = value;
    }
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
    const pageType = page.dataset.pageType;
    const isStory = pageType === 'story';
    const isUnified = isStory || pageType === 'timeline';
    const pageInfo = reportData && Array.isArray(reportData.pages)
      ? reportData.pages.find(item => item.key === pageKey)
      : null;
    const timelinePart = Number(pageInfo && pageInfo.config && pageInfo.config.part) || 1;
    const data = isUnified
      ? { ...(reportData || {}), ...storyFields(pageInfo || { title: '', config: {} }, reportData), timelinePart }
      : reportData;
    const photos = isUnified ? [] : ((reportData && reportData.extras && reportData.extras[pageKey]) || []);
    const spec = layout[pageKey];
    if (!spec || !Array.isArray(spec.elements) || spec.elements.length === 0) {
      page.classList.remove('layout-active');
      if (!isUnified) renderExtraGallery(page, photos);
      return;
    }
    page.classList.add('layout-active');
    const canvas = document.createElement('div');
    canvas.className = 'layout-canvas';
    spec.elements.forEach((element, index) => {
      const node = renderLayoutElement(element, theme, pageKey, data, isUnified);
      if (!node) return;
      node.dataset.delay = `${Math.min(index * 80, 640)}ms`;
      canvas.append(node);
    });
    page.append(canvas);

    if (!isUnified) {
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
  if (reportLoader) {
    reportLoader.hidden = true;
    reportLoader.classList.remove('is-visible');
  }
  loginBtn.disabled = false;
  loginBtn.textContent = '进入报告';
  loginBtn.classList.remove('is-loading');
  if (message) showLoginError(message);
  else hideLoginError();
  playAnimations(loginScreen);
  if (swiper) swiper.slideTo(0, 0);
}

async function enterReport(data) {
  if (swiper) {
    swiper.destroy(true, false);
    swiper = null;
  }
  const pages = Array.isArray(data.pages) ? data.pages : [];
  buildSlides(pages, data);
  renderReport(data);
  applyTheme(data.theme);
  loadFonts(data.theme && data.theme.fonts);
  applyBackgrounds(data.backgrounds);
  setupMusic(data.music);
  renderLayout(data.theme);

  // 首屏背景已在隐藏的报告屏里创建并缓存，解码后再显示，避免露出页面占位渐变
  const firstBg = document.querySelector('#reportSwiper .swiper-slide .page-bg-clear');
  if (firstBg) {
    try { await firstBg.decode(); } catch {}
  }

  loginScreen.hidden = true;
  reportScreen.hidden = false;
  hideLoginError();
  loginBtn.disabled = false;
  loginBtn.textContent = '进入报告';
  loginBtn.classList.remove('is-loading');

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
  loginBtn.classList.add('is-loading');

  try {
    await request('/api/login', { method: 'POST', body: { name, studentId } });
    const data = await request('/api/report');
    await openReport(data);
  } catch (error) {
    showLoginError(error.message);
    loginBtn.disabled = false;
    loginBtn.textContent = '进入报告';
    loginBtn.classList.remove('is-loading');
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
    await openReport(data);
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
    await openReport(data);
  } catch (error) {
    if (error.status !== 401) {
      showLoginError('无法连接服务器，请刷新重试');
    }
  }
})();
