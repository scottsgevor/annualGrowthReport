// 成员端报告数据的唯一组装点：成员接口与管理端预览共用
const media = require('./media');
const pages = require('./pages');
const records = require('./student-records');
const themes = require('./themes');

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
  const pageList = pages.enabledPages(db);
  const personalPages = pageList.filter(page => page.type !== 'story');
  const storyPages = pageList.filter(page => page.type === 'story');
  const partner = partnerInfo(db, row);
  const backgrounds = media.withBackgroundAliases(
    personalPages,
    media.buildBackgroundMap(row.student_id, row.bg_dir)
  );
  const sharedBackgrounds = media.buildSharedBackgroundMap();
  for (const page of storyPages) {
    delete backgrounds[page.key];
    if (sharedBackgrounds[page.key]) backgrounds[page.key] = sharedBackgrounds[page.key];
  }
  const reportYear = pages.getSetting(db, 'report_year', String(new Date().getFullYear()));
  const reportSeason = pages.normalizeSeason(pages.getSetting(db, 'report_season', ''))
    || (pages.seasonFromTerm(pages.getSetting(db, 'report_term', '')) || {}).season
    || pages.defaultReportSeason();
  const reportTerm = pages.reportTermFor(reportYear, reportSeason);
  const theme = themes.resolveForReport(db, themeId || row.theme);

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
    keywordReason: row.keyword_reason || '',
    message: row.message || '',
    reportYear: String(reportYear),
    reportTerm: String(reportTerm),
    reportSeason: String(reportSeason),
    pages: pageList,
    backgrounds,
    extras: media.extraPhotoGroups(row.student_id, personalPages.map(page => page.key)),
    music: media.resolveMusicUrl(row.student_id, row.bg_music),
    themeId: theme.id,
    theme,
  };
}

module.exports = { buildReport, splitActivities, partnerInfo };
