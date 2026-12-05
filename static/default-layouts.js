// 默认页面排版模板：管理端排版编辑器与服务器迁移共用，避免坐标/文案漂移。
// 元素坐标按 390×844 设计稿；成员端没有 layout 时走各页面自己的默认 DOM。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DefaultLayouts = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function defaultLayoutTemplate(page) {
    const type = page && page.type;
    const config = (page && page.config) || {};
    const line = (id, y, text, opts = {}) => ({
      id, type: 'text', x: opts.x === undefined ? 25 : opts.x, y,
      w: opts.w === undefined ? 340 : opts.w, text,
      unit: opts.unit || '', font: opts.font || 'body', size: opts.size || 15, weight: opts.weight || 400,
      color: '#f4f7ff', align: opts.align || 'center', lineHeight: opts.lineHeight || 1.4,
      opacity: opts.opacity === undefined ? 0.72 : opts.opacity, z: 1,
    });
    const name = (id, y, text, size = 42) => line(id, y, text, { font: 'display', size, weight: 700, lineHeight: 1.25, opacity: 1 });
    const number = (id, y, text, unit) => line(id, y, text, { unit, font: 'display', size: 76, weight: 800, lineHeight: 1, opacity: 1 });
    const photo = (id, slot, opts = {}) => ({
      id, type: 'extra', slot,
      x: opts.x === undefined ? 25 : opts.x, y: opts.y === undefined ? 140 : opts.y,
      w: opts.w || 160, h: opts.h || 120, fit: opts.fit || 'cover', radius: opts.radius === undefined ? 12 : opts.radius,
      opacity: 1, z: 1,
    });

    if (type === 'cover') {
      return [
        line('t-year', 337, '{{reportTerm}} · 校学生会回顾'),
        name('t-name', 377, '{{name}}'),
        line('t-dept', 437, '{{department}}'),
        line('t-dedication', 487, '这一学期，你的每一份付出，都值得被记录。', { size: 14, opacity: 0.6 }),
        line('t-hint', 600, '上滑继续', { size: 13, opacity: 0.5 }),
      ];
    }
    if (type === 'stat') {
      if (config.field === 'activityCount') {
        return [
          line('t-line', 330, '这一学期，你参与了'),
          number('t-num', 372, '{{activityCount}}', '次'),
          line('t-sub', 490, '活动，每一次都在场'),
        ];
      }
      return [
        line('t-line', 285, '这一学期，你的志愿时长累计已达'),
        number('t-num', 320, '{{volunteerHours}}', ''),
        line('t-unit', 408, '小时', { size: 14, opacity: 0.72 }),
        line('t-sub', 502, '这些时间，成为了你与校园之间，一份具体而真切的连接。', { size: 13, lineHeight: 1.8 }),
      ];
    }
    if (type === 'activities') {
      return [
        line('t-title', 300, '活动足迹'),
        line('t-line', 345, '这一学期，你参与了'),
        line('t-list', 430, '{{activities}}', { size: 13, lineHeight: 1.7 }),
        line('t-sub', 535, '这些名字，串起了你这一学期的足迹。', { size: 13, lineHeight: 1.7 }),
      ];
    }
    if (type === 'memory') {
      const index = config.index === 2 ? 2 : 1;
      const prefix = index === 1 ? '这一次，你负责：' : '这一次，你承担了：';
      return [
        line('t-title', 137, '活动回忆', { size: 13, opacity: 0.72 }),
        name('t-name', 187, `{{activity${index}Name}}`, 28),
        line('t-date', 250, `{{activity${index}Date}}`, { size: 13, opacity: 0.6 }),
        line('t-work', 290, `${prefix}{{activity${index}Work}}`, { size: 15, lineHeight: 1.8, opacity: 0.85 }),
        photo('t-photo-1', 1, { x: 40, y: 399, w: 150, h: 122, fit: 'contain', radius: 12 }),
        photo('t-photo-2', 2, { x: 200, y: 399, w: 150, h: 122, fit: 'contain', radius: 12 }),
        line('t-sub', 574, index === 1 ? '照片留下了那个瞬间，这几行文字，记下你为它做过的事。' : '换一个现场，再看看当时的自己。那一天的你，有没有留下什么新的收获？', { size: 13, lineHeight: 1.6 }),
      ];
    }
    if (type === 'partners') {
      return [
        line('t-line', 157, '同行伙伴'),
        number('t-num', 199, '{{partnerCount}}', ''),
        line('t-unit', 305, '位伙伴', { size: 14, opacity: 0.72 }),
        line('t-sub', 358, '{{partnerCaption}}', { size: 13, lineHeight: 1.7 }),
        photo('t-photo-1', 1, { x: 45, y: 454, w: 300, h: 200, radius: 14 }),
      ];
    }
    if (type === 'keyword') {
      return [
        line('t-meta', 270, '{{name}} · {{department}}', { size: 14, opacity: 0.9 }),
        line('t-term', 300, '{{reportTerm}} · 校学生会回顾', { size: 12, opacity: 0.6 }),
        line('t-line', 365, '你的学期关键词是'),
        name('t-keyword', 410, '{{keyword}}'),
        line('t-closing', 600, '这是我们记得的、关于你的一个片段。还有更多面的你，值得在今后的相处中继续了解。', { size: 13, lineHeight: 1.7, opacity: 0.6 }),
      ];
    }
    if (type === 'message') {
      return [
        line('t-kicker', 121, '部长寄语', { x: 40, w: 310, align: 'left', font: 'display', size: 24, weight: 700, lineHeight: 1.25, opacity: 1 }),
        line('t-message', 202, '{{message}}', { x: 40, w: 310, align: 'left', size: 15, lineHeight: 1.9, opacity: 0.9 }),
        line('t-signature', 660, '——{{ministerSignature}}', { x: 40, w: 310, align: 'right', size: 13, opacity: 0.7 }),
      ];
    }
    if (type === 'timeline') {
      return [
        line('t-kicker', 40, '{{storyKicker}}', { size: 12, opacity: 0.55 }),
        line('t-title', 70, '{{storyTitle}}', { font: 'display', size: 28, weight: 700, lineHeight: 1.3, opacity: 1 }),
        line('t-body', 120, '{{storyBody}}', { size: 12, lineHeight: 1.7, opacity: 0.85 }),
        {
          id: 't-timeline', type: 'timeline', x: 0, y: 180, w: 390, h: 600, opacity: 1, z: 1,
          timeline: {
            curveColor: '', curveWidth: 1.6,
            photoW: 54, photoH: 54, photoRadius: 12,
            photoBorderWidth: 1, photoBorderColor: '', photoFit: 'cover',
            dateSize: 10, dateColor: '', nameSize: 11.5, nameColor: '',
            photoAnimate: false, photoZoom: true,
          },
        },
        line('t-footer', 800, '{{storyFooter}}', { size: 11, opacity: 0.5 }),
      ];
    }
    if (type === 'story') {
      const elements = [
        line('t-kicker', 104, '{{storyKicker}}', { x: 40, w: 310, align: 'left', font: 'display', size: 24, weight: 700, lineHeight: 1.25, opacity: 1 }),
        line('t-title', 160, '{{storyTitle}}', { x: 40, w: 310, align: 'left', size: 14, lineHeight: 1.4, opacity: 0.85 }),
      ];
      if (config.date) {
        elements.push(line('t-date', 215, '{{storyDate}}', { x: 40, w: 310, align: 'left', size: 14, lineHeight: 1.4, opacity: 0.6 }));
        elements.push(line('t-body', 262, '{{storyBody}}', { x: 40, w: 310, align: 'left', size: 14, lineHeight: 1.9, opacity: 0.85 }));
      } else {
        elements.push(line('t-body', 215, '{{storyBody}}', { x: 40, w: 310, align: 'left', size: 14, lineHeight: 1.9, opacity: 0.85 }));
      }
      elements.push(line('t-footer', 720, '{{storyFooter}}', { x: 40, w: 310, align: 'left', size: 12, opacity: 0.5 }));
      return elements;
    }
    return [];
  }

  function estimatedTextHeight(element) {
    return Math.max(56, Math.round(element.size * element.lineHeight * 2.2));
  }

  function defaultExtraSlots(page, elements = []) {
    if (!page || page.type === 'story' || page.type === 'timeline') return [];
    const existing = elements.find(element => element.type === 'extra');
    if (page.type === 'memory') {
      const work = elements.find(element => element.type === 'text' && /activity[12]Work/.test(element.text || ''));
      const sub = elements.find(element => element.type === 'text' && (element.id === 't-sub' || /定格一次投入|再看一个瞬间/.test(element.text || '')));
      let y = existing ? existing.y : (work ? work.y + estimatedTextHeight(work) + 14 : 399);
      let h = existing ? existing.h : 122;
      if (!existing && sub && sub.y > y + 60) h = Math.min(h, sub.y - y - 14);
      h = Math.max(60, h);
      y = Math.min(y, 844 - h - 44);
      return [
        { slot: 1, x: 40, y, w: 150, h, radius: 12 },
        { slot: 2, x: 200, y, w: 150, h, radius: 12 },
      ];
    }
    if (page.type === 'partners') {
      const caption = elements.find(element => element.type === 'text' && /partnerCaption/.test(element.text || ''));
      let y = existing ? existing.y : (caption ? caption.y + estimatedTextHeight(caption) + 14 : 454);
      const h = existing ? existing.h : 200;
      y = Math.min(y, 844 - h - 44);
      return [{ slot: 1, x: 45, y, w: 300, h, radius: 14 }];
    }
    return [];
  }

  return { defaultLayoutTemplate, defaultExtraSlots };
});