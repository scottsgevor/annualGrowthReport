const pages = require('./pages');
const media = require('./media');

const MAX_PREFACE = 500;
const DEFAULT_PREFACE = '输入姓名与学号，打开属于你的这一学期';
const LEGACY_DEFAULT_PREFACES = new Set([
  '输入学号与密码，打开属于你的这一年',
  '输入姓名与学号，打开属于你的这一年',
]);

const LOGIN_STYLE_KEY = 'login_style';
const LOGIN_COLOR_KEYS = ['bgStart', 'bgEnd', 'accent', 'buttonStart', 'text', 'scrimColor', 'inputBg', 'inputBorder', 'inputPlaceholder'];
const LOGIN_BG_IMAGE = /^\/images\/decor\/[A-Za-z0-9._-]{1,120}$/;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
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
  font: null,
  bgFade: 5,
};

function normalizeLoginStyle(raw, strict) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return strict ? { error: '登录页样式格式不对' } : { style: { ...DEFAULT_LOGIN_STYLE } };
  }
  const style = { ...DEFAULT_LOGIN_STYLE };
  for (const key of LOGIN_COLOR_KEYS) {
    if (raw[key] === undefined) continue;
    if (!HEX_COLOR.test(raw[key])) {
      if (strict) return { error: `登录页颜色 ${key} 需为 #RRGGBB` };
      continue;
    }
    style[key] = raw[key].toLowerCase();
  }
  if (raw.scrim !== undefined) {
    if (typeof raw.scrim !== 'number' || !Number.isFinite(raw.scrim) || raw.scrim < 0 || raw.scrim > 0.9) {
      if (strict) return { error: '登录页压暗程度需在 0–0.9 之间' };
    } else {
      style.scrim = Math.round(raw.scrim * 100) / 100;
    }
  }
  if (raw.bgImage !== undefined) {
    const image = String(raw.bgImage || '').trim();
    if (image && !LOGIN_BG_IMAGE.test(image)) {
      if (strict) return { error: '登录页背景图路径不合法' };
    } else {
      style.bgImage = image;
    }
  }
  for (const key of ['font', 'inputFont']) {
    if (raw[key] === undefined) continue;
    const font = String(raw[key] || '').trim();
    if (!font) {
      style[key] = null;
    } else if (media.hasFontPreset(font) || media.hasFontUpload(font)) {
      style[key] = font;
    } else if (strict) {
      return { error: key === 'font' ? '登录页字体不存在' : '输入框字体不存在' };
    }
  }
  if (raw.bgFade !== undefined) {
    if (typeof raw.bgFade !== 'number' || !Number.isFinite(raw.bgFade) || raw.bgFade < 0 || raw.bgFade > 30) {
      if (strict) return { error: '背景图边缘渐隐需在 0–30 之间' };
    } else {
      style.bgFade = Math.round(raw.bgFade);
    }
  }
  return { style };
}

function getLoginStyle(db) {
  const raw = pages.getSetting(db, LOGIN_STYLE_KEY, null);
  let style = { ...DEFAULT_LOGIN_STYLE };
  if (raw) {
    try {
      style = normalizeLoginStyle(JSON.parse(raw), false).style;
    } catch {
      style = { ...DEFAULT_LOGIN_STYLE };
    }
  }
  const inputFontUrl = style.inputFont ? media.resolveFontUrl(style.inputFont, 'body') : '';
  return {
    ...style,
    // 登录页字体留空时跟随输入框字体；输入框字体留空时跟随登录页字体
    fontUrl: style.font ? media.resolveFontUrl(style.font, 'body') : inputFontUrl,
    inputFontUrl,
  };
}

function setLoginStyle(db, raw) {
  const checked = normalizeLoginStyle(raw, true);
  if (checked.error) return checked;
  pages.setSetting(db, LOGIN_STYLE_KEY, JSON.stringify(checked.style));
  return { style: checked.style };
}

function normalizePreface(raw) {
  const value = String(raw === undefined || raw === null ? '' : raw).replace(/\r\n?/g, '\n').trim();
  if (value.length > MAX_PREFACE) return { error: `前言最多 ${MAX_PREFACE} 个字符` };
  return { value };
}

function getPreface(db) {
  const stored = pages.getSetting(db, 'login_preface', null);
  return stored === null || LEGACY_DEFAULT_PREFACES.has(stored) ? DEFAULT_PREFACE : stored;
}

function setPreface(db, raw) {
  const result = normalizePreface(raw);
  if (result.error) return result;
  pages.setSetting(db, 'login_preface', result.value);
  return { preface: result.value };
}

function getLoginCopy(db) {
  return {
    preface: getPreface(db),
    defaultPreface: DEFAULT_PREFACE,
    maxLength: MAX_PREFACE,
    style: getLoginStyle(db),
  };
}

module.exports = {
  MAX_PREFACE,
  DEFAULT_PREFACE,
  DEFAULT_LOGIN_STYLE,
  normalizePreface,
  getPreface,
  setPreface,
  normalizeLoginStyle,
  getLoginStyle,
  setLoginStyle,
  getLoginCopy,
};
