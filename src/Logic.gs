/**
 * Logic.gs — 純邏輯（不碰試算表），可在 Node 中直接測試。
 */

var PRIORITY_RANK = { urgent: 0, important: 1, followup: 1.5, normal: 2 };
var PRIORITY_LABEL = { urgent: '急件', important: '重要', normal: '普通' };

function todayTaipei() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
}

function nowTaipei() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm');
}

/** 日期字串加減天數（以 UTC 計算，不受時區影響）。 */
function addDays(dateStr, n) {
  var p = dateStr.split('-');
  var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
  return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
}

function splitIds(s) {
  if (!s) return [];
  return String(s).split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x; });
}

/** 記事分類：只有 'personal' 是個人生活，其餘（含舊資料的空白）都視為工作。 */
function todoArea(t) {
  return t && t.area === 'personal' ? 'personal' : 'work';
}

/** 該日所在週的週一（yyyy-MM-dd）。 */
function weekStart(dateStr) {
  var p = dateStr.split('-');
  var dow = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay(); // 0=週日
  return addDays(dateStr, -((dow + 6) % 7));
}

/**
 * 每週完成率：以「到期日落在該週」的記事為母數，分工作／個人生活。
 * 回傳最近 weeks 週（舊到新）：[{weekStart, weekEnd, work, personal, all}]，
 * 每項為 {due, done, onTime, rate}；rate 為 0～100 的整數，沒有到期記事時為 null。
 */
function buildWeeklyCompletion(o) {
  var weeks = o.weeks || 8;
  var thisWeek = weekStart(o.today);
  var first = addDays(thisWeek, -7 * (weeks - 1));
  var empty = function () { return { due: 0, done: 0, onTime: 0, rate: null }; };
  var out = [];
  for (var i = 0; i < weeks; i++) {
    var ws = addDays(first, 7 * i);
    out.push({ weekStart: ws, weekEnd: addDays(ws, 6), work: empty(), personal: empty(), all: empty() });
  }
  (o.todos || []).forEach(function (t) {
    if (!t.dueDate || t.dueDate < first || t.dueDate > addDays(thisWeek, 6)) return;
    var w = out[Math.floor((Date.parse(weekStart(t.dueDate)) - Date.parse(first)) / 604800000)];
    var onTime = t.done && String(t.doneAt).slice(0, 10) <= t.dueDate;
    [w[todoArea(t)], w.all].forEach(function (b) {
      b.due++;
      if (t.done) b.done++;
      if (onTime) b.onTime++;
    });
  });
  out.forEach(function (w) {
    [w.work, w.personal, w.all].forEach(function (b) { b.rate = b.due ? Math.round(b.done / b.due * 100) : null; });
  });
  return out;
}

/** 記事附件：試算表中存成 JSON 文字，讀出時轉成陣列；格式不對就當作沒有附件。 */
function parseAttachments(s) {
  if (!s) return [];
  try {
    var a = JSON.parse(s);
    return Array.isArray(a) ? a : [];
  } catch (e) {
    return [];
  }
}

/** 日曆事件的等級：標題有【急】／【急件】→ 急件，【重要】→ 重要，否則用該日曆的預設等級。 */
function eventPriority(title, def) {
  var t = String(title || '');
  if (/[【\[]\s*急件?\s*[】\]]/.test(t)) return 'urgent';
  if (/[【\[]\s*重要\s*[】\]]/.test(t)) return 'important';
  return def === 'urgent' || def === 'important' ? def : 'normal';
}

/**
 * 跑馬燈：未來 7 天（含今天）的記事（含逾期）、追蹤事項與日曆事件，依日期、時間排序。
 * events 需已整理成 {kind:'event', id, title, date, time, priority, area, source, location, link}。
 */
function buildMarquee(o) {
  var today = o.today, last = addDays(today, 6);
  var unitMap = indexById_(o.units), stuMap = indexById_(o.students);
  var items = [];
  (o.todos || []).forEach(function (t) {
    if (t.done || !t.dueDate || t.dueDate > last) return;
    items.push({ kind: 'todo', id: t.id, title: t.title, date: t.dueDate, time: t.dueTime || '', priority: PRIORITY_INFO_KEYS_[t.priority] ? t.priority : 'normal',
      area: todoArea(t), overdue: t.dueDate < today, source: '記事', location: '', link: '' });
  });
  (o.records || []).forEach(function (r) {
    if (r.status !== 'followup' || !r.followUpDate || r.followUpDate > last) return;
    var who = splitIds(r.studentIds).map(function (id) { return stuMap[id] ? stuMap[id].name : ''; }).filter(String).join('、');
    items.push({ kind: 'followup', id: r.id, title: '追蹤：' + r.title, date: r.followUpDate, time: '', priority: 'important', area: 'work',
      overdue: r.followUpDate < today, source: (unitMap[r.unitId] ? unitMap[r.unitId].name : '') + (who ? ' ' + who : ''), location: '', link: '' });
  });
  (o.events || []).forEach(function (e) {
    if (e.date < today || e.date > last) return;
    e.overdue = false;
    items.push(e);
  });
  items.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.time !== b.time) return a.time < b.time ? -1 : 1;
    return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  });
  return { today: today, items: items };
}
var PRIORITY_INFO_KEYS_ = { urgent: 1, important: 1, normal: 1 };

function indexById_(arr) {
  var m = {};
  (arr || []).forEach(function (x) { m[x.id] = x; });
  return m;
}

function compareItems_(a, b) {
  var ra = a.kind === 'followup' ? PRIORITY_RANK.followup : PRIORITY_RANK[a.priority || 'normal'];
  var rb = b.kind === 'followup' ? PRIORITY_RANK.followup : PRIORITY_RANK[b.priority || 'normal'];
  if (ra !== rb) return ra - rb;
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  var ta = a.time || '99:99', tb = b.time || '99:99';
  if (ta !== tb) return ta < tb ? -1 : 1;
  return 0;
}

/**
 * 組合首頁提醒：未完成記事 + 追蹤中的事務紀錄。
 * 回傳 {today, overdue, todayItems, upcoming:[{date, items}], counts}
 */
function buildReminders(o) {
  var today = o.today;
  var horizon = addDays(today, 7);
  var unitMap = indexById_(o.units), stuMap = indexById_(o.students);
  var items = [];

  (o.todos || []).forEach(function (t) {
    if (t.done || !t.dueDate) return;
    items.push({
      kind: 'todo', area: todoArea(t), attachments: parseAttachments(t.attachments), id: t.id, title: t.title, content: t.content || '', date: t.dueDate, time: t.dueTime || '',
      priority: t.priority || 'normal', category: t.category || '', unitId: t.unitId || '',
      unitName: t.unitId && unitMap[t.unitId] ? unitMap[t.unitId].name : '', studentNames: [],
    });
  });
  (o.records || []).forEach(function (r) {
    if (r.status !== 'followup' || !r.followUpDate) return;
    items.push({
      kind: 'followup', area: 'work', id: r.id, title: r.title, content: '', date: r.followUpDate, time: '',
      priority: null, category: '', unitId: r.unitId,
      unitName: unitMap[r.unitId] ? unitMap[r.unitId].name : '',
      studentNames: splitIds(r.studentIds).map(function (id) { return stuMap[id] ? stuMap[id].name : '（已刪除學生）'; }),
    });
  });

  var overdue = [], todayItems = [], later = [];
  items.forEach(function (it) {
    if (it.date < today) overdue.push(it);
    else if (it.date === today) todayItems.push(it);
    else if (it.date <= horizon) later.push(it);
  });
  overdue.sort(compareItems_);
  todayItems.sort(compareItems_);

  var groups = {};
  later.forEach(function (it) { (groups[it.date] = groups[it.date] || []).push(it); });
  var upcoming = Object.keys(groups).sort().map(function (d) {
    return { date: d, items: groups[d].sort(compareItems_) };
  });

  return {
    today: today,
    overdue: overdue,
    todayItems: todayItems,
    upcoming: upcoming,
    counts: {
      overdue: overdue.length,
      today: todayItems.length,
      todayUrgent: todayItems.filter(function (i) { return i.priority === 'urgent'; }).length,
      upcoming: later.length,
    },
  };
}

/** 加扣分排行：基本分 + 各紀錄分數（多人紀錄各計一次），排除封存學生。 */
function calcPoints(o) {
  var base = Number(o.basePoints) || 0;
  var acc = {};
  (o.students || []).forEach(function (s) {
    if (!s.archived) acc[s.id] = { studentId: s.id, seat: s.seat, name: s.name, total: base, count: 0 };
  });
  (o.records || []).forEach(function (r) {
    if (r.points === '' || r.points === null || r.points === undefined) return;
    var p = Number(r.points);
    if (isNaN(p)) return;
    splitIds(r.studentIds).forEach(function (id) {
      if (acc[id]) { acc[id].total += p; acc[id].count += 1; }
    });
  });
  return Object.keys(acc).map(function (k) { return acc[k]; }).sort(function (a, b) {
    return b.total - a.total || (Number(a.seat) || 0) - (Number(b.seat) || 0);
  });
}

function inRange_(d, from, to) {
  return (!from || d >= from) && (!to || d <= to);
}

/** 統計：分類、月份、學生排行、追蹤中件數。 */
function buildStats(o) {
  var tagMap = indexById_(o.tags), stuMap = indexById_(o.students);
  var recs = (o.records || []).filter(function (r) { return inRange_(r.date, o.from, o.to); });
  var byTag = {}, byMonth = {}, byStudent = {}, followup = 0;
  recs.forEach(function (r) {
    byTag[r.tagId] = (byTag[r.tagId] || 0) + 1;
    var m = String(r.date).slice(0, 7);
    byMonth[m] = (byMonth[m] || 0) + 1;
    splitIds(r.studentIds).forEach(function (id) { byStudent[id] = (byStudent[id] || 0) + 1; });
    if (r.status === 'followup') followup++;
  });
  return {
    byTag: Object.keys(byTag).map(function (id) {
      var t = tagMap[id];
      return { tagId: id, name: t ? t.name : '（未分類）', color: t ? t.color : '#94A3B8', count: byTag[id] };
    }).sort(function (a, b) { return b.count - a.count; }),
    byMonth: Object.keys(byMonth).sort().map(function (m) { return { month: m, count: byMonth[m] }; }),
    byStudent: Object.keys(byStudent).map(function (id) {
      var s = stuMap[id];
      return { studentId: id, name: s ? s.name : '（已刪除學生）', seat: s ? s.seat : 0, count: byStudent[id] };
    }).sort(function (a, b) { return b.count - a.count || (Number(a.seat) || 0) - (Number(b.seat) || 0); }).slice(0, 10),
    followupCount: followup,
    total: recs.length,
  };
}

/** 解析 CSV 文字為二維陣列（RFC4180），並記錄每列起始行號。 */
function parseCsvRecords_(text) {
  var out = [], row = [], field = '', inQ = false, line = 1, rowLine = 1, i = 0, c;
  text = String(text || '').replace(/^﻿/, '');
  function endRow() { row.push(field); out.push({ line: rowLine, cells: row }); row = []; field = ''; }
  for (; i < text.length; i++) {
    c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false;
      } else {
        if (c === '\n') line++;
        field += c;
      }
    } else if (c === '"') {
      inQ = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endRow(); line++; rowLine = line;
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length) endRow();
  return out;
}

/** 解析學生名冊 CSV：座號,姓名,備註。回傳 {rows, errors:[{line,msg}]}。 */
function parseRosterCsv(text) {
  var recs = parseCsvRecords_(text).filter(function (r) {
    return r.cells.some(function (c) { return String(c).trim() !== ''; });
  });
  if (recs.length && String(recs[0].cells[0]).indexOf('座號') >= 0) recs.shift();
  var rows = [], errors = [], seen = {};
  recs.forEach(function (r) {
    var seatStr = String(r.cells[0] || '').trim();
    var name = String(r.cells[1] || '').trim();
    var note = String(r.cells[2] || '').trim();
    if (!/^\d+$/.test(seatStr) || Number(seatStr) < 1) {
      errors.push({ line: r.line, msg: '座號必須是正整數（目前是「' + seatStr + '」）' });
      return;
    }
    var seat = Number(seatStr);
    if (!name) { errors.push({ line: r.line, msg: '姓名不可空白' }); return; }
    if (seen[seat]) { errors.push({ line: r.line, msg: '座號重複（與第 ' + seen[seat] + ' 行相同）' }); return; }
    seen[seat] = r.line;
    rows.push({ seat: seat, name: name, note: note });
  });
  if (!rows.length && !errors.length) errors.push({ line: 0, msg: '檔案中沒有任何學生資料' });
  return { rows: rows, errors: errors };
}

if (typeof module !== 'undefined') {
  module.exports = { PRIORITY_RANK: PRIORITY_RANK, addDays: addDays, splitIds: splitIds, buildReminders: buildReminders, calcPoints: calcPoints, buildStats: buildStats, parseRosterCsv: parseRosterCsv };
}
