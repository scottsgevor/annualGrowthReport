// 报告加载遮罩（登录后预加载进度）的全局样式，存 settings.loader_style
const pages = require('./pages');

const LOADER_STYLE_KEY = 'loader_style';
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const TITLE_MAX = 40;

// 默认值与 static/style.css 的初始外观一致；空字符串表示“跟随主题变量”
const DEFAULT_LOADER_STYLE = {
  title: '',
  maskColor: '#060a14',
  maskOpacity: 0.55,
  cardColor: '#0a101c',
  cardOpacity: 0.82,
  trackColor: '',
  trackOpacity: 0.16,
  barFrom: '',
  barTo: '',
  textColor: '',
  barHeight: 3,
  barRadius: 50,
  barWidth: 240,
  showPercent: true,
  showBytes: true,
};

function normalizeColor(value, fallback, key, strict) {
  if (value === undefined) return { color: fallback };
  const color = String(value || '').trim();
  if (!color) return { color: fallback };
  if (!HEX_COLOR.test(color)) {
    return strict ? { error: `加载遮罩颜色 ${key} 需为 #RRGGBB` } : { color: fallback };
  }
  return { color: color.toLowerCase() };
}

// 允许留空（回退主题变量）的颜色
function normalizeOptionalColor(value, key, strict) {
  if (value === undefined) return { color: '' };
  const color = String(value || '').trim();
  if (!color) return { color: '' };
  if (!HEX_COLOR.test(color)) {
    return strict ? { error: `加载遮罩颜色 ${key} 需为 #RRGGBB` } : { color: '' };
  }
  return { color: color.toLowerCase() };
}

function normalizeNumber(value, fallback, key, min, max, strict, integer = true) {
  if (value === undefined) return { value: fallback };
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) {
    return strict
      ? { error: `加载遮罩 ${key} 需在 ${min}–${max} 之间` }
      : { value: fallback };
  }
  return { value: integer ? Math.round(number) : Math.round(number * 100) / 100 };
}

function normalizeBoolean(value, fallback, key, strict) {
  if (value === undefined) return { value: fallback };
  if (typeof value !== 'boolean') {
    return strict ? { error: `加载遮罩 ${key} 需为布尔值` } : { value: fallback };
  }
  return { value };
}

function normalizeLoaderStyle(raw, strict) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return strict ? { error: '加载遮罩样式格式不对' } : { style: { ...DEFAULT_LOADER_STYLE } };
  }
  const style = { ...DEFAULT_LOADER_STYLE };
  const fail = error => (strict ? { error } : { style });

  if (raw.title !== undefined) {
    if (typeof raw.title !== 'string') return fail('加载遮罩标题需为文本');
    const title = raw.title.trim();
    if (title.length > TITLE_MAX) return fail(`加载遮罩标题不能超过 ${TITLE_MAX} 字`);
    style.title = title;
  }
  for (const [key, fallback, field] of [
    ['maskColor', DEFAULT_LOADER_STYLE.maskColor, '遮罩底色'],
    ['cardColor', DEFAULT_LOADER_STYLE.cardColor, '卡片底色'],
  ]) {
    const checked = normalizeColor(raw[key], fallback, field, strict);
    if (checked.error) return { error: checked.error };
    style[key] = checked.color;
  }
  for (const [key, field] of [
    ['trackColor', '轨道底色'],
    ['barFrom', '进度条起色'],
    ['barTo', '进度条止色'],
    ['textColor', '文字色'],
  ]) {
    const checked = normalizeOptionalColor(raw[key], field, strict);
    if (checked.error) return { error: checked.error };
    style[key] = checked.color;
  }
  for (const [key, fallback, field] of [
    ['maskOpacity', DEFAULT_LOADER_STYLE.maskOpacity, '遮罩透明度'],
    ['cardOpacity', DEFAULT_LOADER_STYLE.cardOpacity, '卡片透明度'],
    ['trackOpacity', DEFAULT_LOADER_STYLE.trackOpacity, '轨道透明度'],
  ]) {
    const checked = normalizeNumber(raw[key], fallback, field, 0, 0.9, strict, false);
    if (checked.error) return { error: checked.error };
    style[key] = checked.value;
  }
  for (const [key, fallback, field, min, max] of [
    ['barHeight', DEFAULT_LOADER_STYLE.barHeight, '进度条高度', 2, 12],
    ['barRadius', DEFAULT_LOADER_STYLE.barRadius, '进度条圆角', 0, 50],
    ['barWidth', DEFAULT_LOADER_STYLE.barWidth, '进度条宽度', 120, 480],
  ]) {
    const checked = normalizeNumber(raw[key], fallback, field, min, max, strict);
    if (checked.error) return { error: checked.error };
    style[key] = checked.value;
  }
  for (const [key, fallback, field] of [
    ['showPercent', DEFAULT_LOADER_STYLE.showPercent, '显示百分比开关'],
    ['showBytes', DEFAULT_LOADER_STYLE.showBytes, '显示已加载大小开关'],
  ]) {
    const checked = normalizeBoolean(raw[key], fallback, field, strict);
    if (checked.error) return { error: checked.error };
    style[key] = checked.value;
  }
  return { style };
}

function getLoaderStyle(db) {
  const raw = pages.getSetting(db, LOADER_STYLE_KEY, null);
  if (!raw) return { ...DEFAULT_LOADER_STYLE };
  try {
    return normalizeLoaderStyle(JSON.parse(raw), false).style;
  } catch {
    return { ...DEFAULT_LOADER_STYLE };
  }
}

function setLoaderStyle(db, raw) {
  const checked = normalizeLoaderStyle(raw, true);
  if (checked.error) return checked;
  pages.setSetting(db, LOADER_STYLE_KEY, JSON.stringify(checked.style));
  return { style: checked.style };
}

module.exports = {
  LOADER_STYLE_KEY,
  DEFAULT_LOADER_STYLE,
  normalizeLoaderStyle,
  getLoaderStyle,
  setLoaderStyle,
};
