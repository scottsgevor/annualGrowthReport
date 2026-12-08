// 成员端报告数据的唯一组装点：成员接口与管理端预览共用
const fs = require('fs');
const path = require('path');
const media = require('./media');
const pages = require('./pages');
const records = require('./student-records');
const themes = require('./themes');
const timeline = require('./timeline');
const loaderStyle = require('./loader-style');

function splitActivities(value) {
  return String(value ?? '')
    .split(/[、，,;；|\n]/)
    .map(item => item.trim())
    .filter(Boolean);
}

function partnerInfo(db, row) {
  const own = Number.isInteger(row.partner_count) && row.partner_count >= 0 ? row.partner_count : null;
  const tail = '从第一次打招呼，到后来一起商量“这件事怎么办”，共同的经历，让彼此渐渐熟悉。';
  if (own !== null) {
    return {
      partnerCount: own,
      partnerDepartment: false,
      partnerLine: `这一学期，你与 ${own} 位伙伴并肩同行。${tail}`,
      partnerCaption: `这一学期，你与伙伴并肩同行。${tail}`,
    };
  }

  const department = String(row.department || '').trim();
  if (department) {
    const total = db.prepare('SELECT count(*) AS c FROM students WHERE department = ?').get(department).c;
    if (total > 0) {
      return {
        partnerCount: total,
        partnerDepartment: true,
        partnerLine: `这一学期，部门的 ${total} 位伙伴，与你一路同行。${tail}`,
        partnerCaption: `这一学期，部门的伙伴与你一路同行。${tail}`,
      };
    }
  }

  return {
    partnerCount: null,
    partnerDepartment: false,
    partnerLine: `这一学期，你和伙伴们并肩同行。${tail}`,
    partnerCaption: `这一学期，你和伙伴们并肩同行。${tail}`,
  };
}

function buildReport(db, row, themeId) {
  const enabled = pages.enabledPages(db);
  const hiddenPageKeys = records.hiddenPagesFromRow(row, enabled.map(page => page.key));
  const hidden = new Set(hiddenPageKeys);
  const visible = enabled.filter(page => !hidden.has(page.key));
  let pageList = visible.length > 0 ? visible : enabled;
  const defaultJoinDate = pages.getDefaultJoinDate(db);
  const defaultJoinDateText = pages.formatJoinDateText(defaultJoinDate);
  const joinDateText = pages.formatJoinDateText(row.join_date) || defaultJoinDateText;
  if (pageList.some(page => page.type === 'story' || page.type === 'timeline')) {
    pageList = pageList.map(page => {
      if (page.type !== 'story' && page.type !== 'timeline') return page;
      const config = { ...(page.config || {}) };
      if (page.type === 'story' && page.key === '02-story-start') {
        const oldDate = String(config.date || '');
        const targetDateText = joinDateText || pages.spaceDigitChinese(oldDate);
        if (targetDateText) {
          const oldTexts = [...new Set([oldDate, pages.formatJoinDateText(oldDate)].filter(Boolean))];
          const replaceDate = (value) => {
            if (typeof value !== 'string') return value;
            return oldTexts.reduce((text, oldText) => text.split(oldText).join(targetDateText), value);
          };
          config.date = targetDateText;
          config.kicker = replaceDate(config.kicker);
          config.title = replaceDate(config.title);
          config.footer = replaceDate(config.footer);
          if (Array.isArray(config.paragraphs)) config.paragraphs = config.paragraphs.map(replaceDate);
        }
      }
      for (const field of ['kicker', 'title', 'date', 'footer']) {
        if (typeof config[field] === 'string') config[field] = pages.spaceDigitChinese(config[field]);
      }
      if (Array.isArray(config.paragraphs)) {
        config.paragraphs = config.paragraphs.map(item => (typeof item === 'string' ? pages.spaceDigitChinese(item) : item));
      }
      return { ...page, config };
    });
  }
  const unifiedPages = pageList.filter(page => page.type === 'story' || page.type === 'timeline');
  const personalPages = pageList.filter(page => page.type !== 'story' && page.type !== 'timeline');
  const partner = partnerInfo(db, row);
  const backgrounds = media.withBackgroundAliases(
    personalPages,
    media.buildBackgroundMap(row.student_id, row.bg_dir)
  );
  // 统一页只用当前背景套内的图；缺图不回退 default
  const unifiedBackgrounds = media.buildUnifiedBackgroundMap(row.bg_dir);
  for (const page of unifiedPages) {
    delete backgrounds[page.key];
    if (unifiedBackgrounds[page.key]) backgrounds[page.key] = unifiedBackgrounds[page.key];
  }
  const reportYear = pages.getSetting(db, 'report_year', String(new Date().getFullYear()));
  const reportSeason = pages.normalizeSeason(pages.getSetting(db, 'report_season', ''))
    || (pages.seasonFromTerm(pages.getSetting(db, 'report_term', '')) || {}).season
    || pages.defaultReportSeason();
  const reportTerm = pages.reportTermFor(reportYear, reportSeason);
  const theme = themes.resolveForReport(db, themeId || row.theme);
  const timelineActivities = timeline.list(db).map(item => ({
    ...item,
    photoUrl: timeline.photoUrl(item.id) || '',
  }));
  const extras = media.extraPhotoGroups(row.student_id, personalPages.map(page => page.key));
  const music = media.resolveMusicUrl(row.student_id, row.bg_music);
  const assets = collectReportAssets({ pages: pageList, backgrounds, extras, timelineActivities, theme, music });

  return {
    studentId: row.student_id,
    name: row.name,
    department: row.department,
    joinDate: row.join_date,
    joinDays: records.computeJoinDays(row.join_date),
    volunteerHours: row.volunteer_hours,
    activityCount: row.activity_count,
    bgDir: row.bg_dir,
    bgMusic: row.bg_music,
    activities: splitActivities(row.activities),
    activity1: {
      name: row.activity1_name || '',
      date: row.activity1_date || '',
      work: row.activity1_work || '',
    },
    activity2: {
      name: row.activity2_name || '',
      date: row.activity2_date || '',
      work: row.activity2_work || '',
    },
    activity1Name: row.activity1_name || '',
    activity1Date: row.activity1_date || '',
    activity1Work: row.activity1_work || '',
    activity2Name: row.activity2_name || '',
    activity2Date: row.activity2_date || '',
    activity2Work: row.activity2_work || '',
    partnerCount: partner.partnerCount,
    partnerDepartment: partner.partnerDepartment,
    partnerLine: partner.partnerLine,
    partnerCaption: partner.partnerCaption,
    keyword: row.keyword || '',
    message: row.message || '',
    ministerSignature: row.minister_signature || '',
    reportYear: String(reportYear),
    reportTerm: String(reportTerm),
    reportSeason: String(reportSeason),
    defaultJoinDate,
    defaultJoinDateText,
    joinDateText,
    pages: pageList,
    hiddenPageKeys,
    backgrounds,
    timelineActivities,
    extras,
    music,
    assets,
    loaderStyle: loaderStyle.getLoaderStyle(db),
    themeId: theme.id,
    theme,
  };
}

// 登录后全量预加载清单：URL 去重并尽量给出字节数（优先 ?v=mtime-size，其次 stat 文件）
function assetBytes(url) {
  const matched = /[?&]v=\d+-(\d+)/.exec(String(url));
  if (matched) return Number(matched[1]) || 0;
  try {
    return fs.statSync(path.join(media.STATIC_DIR, decodeURIComponent(String(url).split('?')[0]))).size;
  } catch {
    return 0;
  }
}

function collectReportAssets({ pages: pageList, backgrounds, extras, timelineActivities, theme, music }) {
  const urls = new Set();
  const add = (url) => { if (typeof url === 'string' && url) urls.add(url); };
  for (const page of pageList) add(backgrounds[page.key]);
  for (const item of timelineActivities) add(item.photoUrl);
  for (const group of Object.values(extras || {})) {
    for (const photo of group || []) add(photo.url);
  }
  const layout = (theme && theme.layout) || {};
  for (const page of pageList) {
    const pageLayout = layout[page.key];
    if (!pageLayout) continue;
    for (const element of pageLayout.elements || []) {
      if (element.type === 'image') add(element.src);
    }
  }
  const fonts = (theme && theme.fonts) || {};
  add(fonts.display);
  add(fonts.body);
  add(music);
  return [...urls].map(url => ({ url, bytes: assetBytes(url) }));
}

module.exports = { buildReport, splitActivities, partnerInfo };
