/**
 * Code.gs — 前端透過 google.script.run 呼叫的 api_* 函式。
 * 所有寫入都包在 withLock 中；錯誤以中文訊息 throw。
 */

function str_(v) { return v === undefined || v === null ? '' : String(v).trim(); }

function byOrder_(a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0); }

// ---- 啟動與個人資料 ----
function api_bootstrap() {
  return withLock(function () {
    initSchema();
    return { profile: getProfile_(), units: api_listUnits(false), schemaVersion: SCHEMA_VERSION, appVersion: APP_VERSION,
      credit: APP_CREDIT, license: APP_LICENSE, licenseUrl: APP_LICENSE_URL };
  });
}

function validateRole_(role) {
  if (ROLES.indexOf(role) < 0) throw new Error('請選擇身分：導師、科任或行政');
}

function api_setupProfile(p) {
  validateRole_(p.role);
  var name = str_(p.displayName);
  if (!name) throw new Error('請輸入顯示名稱');
  return withLock(function () {
    initSchema();
    metaSet_('displayName', name);
    metaSet_('school', str_(p.school));
    metaSet_('role', p.role);
    if (p.role === 'admin') ensureAdminUnit_();
    return getProfile_();
  });
}

function api_updateProfile(patch) {
  if (patch.role !== undefined) validateRole_(patch.role);
  if (patch.displayName !== undefined && !str_(patch.displayName)) throw new Error('請輸入顯示名稱');
  return withLock(function () {
    ['displayName', 'school', 'role'].forEach(function (k) {
      if (patch[k] !== undefined) metaSet_(k, str_(patch[k]));
    });
    if (patch.role === 'admin') ensureAdminUnit_();
    return getProfile_();
  });
}

// ---- 班級（單位） ----
function api_listUnits(includeArchived) {
  return dbAll('units').filter(function (u) { return includeArchived || !u.archived; })
    .sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0; });
}

function checkUnitName_(name, exceptId) {
  if (!name) throw new Error('請輸入班級名稱');
  var dup = dbAll('units').some(function (u) { return !u.archived && u.name === name && u.id !== exceptId; });
  if (dup) throw new Error('已有同名的班級：' + name);
}

function api_createUnit(u) {
  var name = str_(u.name);
  return withLock(function () {
    checkUnitName_(name);
    return createUnit_(name, str_(u.note), 'class', currentRole_());
  });
}

function api_updateUnit(u) {
  return withLock(function () {
    requireUnit_(u.id);
    var patch = {};
    if (u.name !== undefined) { checkUnitName_(str_(u.name), u.id); patch.name = str_(u.name); }
    if (u.note !== undefined) patch.note = str_(u.note);
    if (u.basePoints !== undefined) {
      var bp = Number(u.basePoints);
      if (isNaN(bp)) throw new Error('基本分必須是數字');
      patch.basePoints = bp;
    }
    return dbUpdate('units', u.id, patch);
  });
}

function api_archiveUnit(id, archived) {
  return withLock(function () {
    var u = requireUnit_(id);
    if (!archived) checkUnitName_(u.name, u.id);
    return dbUpdate('units', id, { archived: !!archived });
  });
}

function api_deleteUnit(id) {
  return withLock(function () {
    var u = requireUnit_(id);
    if (!u.archived) throw new Error('請先封存班級，才能永久刪除');
    deleteUnitCascade_(id);
    return true;
  });
}

// ---- 分類／模板／加扣分項目：列表 ----
function api_listTags(unitId) {
  return dbAll('tags').filter(function (t) { return t.unitId === unitId; }).sort(byOrder_);
}

function api_listTemplates(unitId) {
  return dbAll('templates').filter(function (t) { return t.unitId === unitId; }).sort(byOrder_);
}

function api_listPointItems(unitId) {
  return dbAll('pointItems').filter(function (t) { return t.unitId === unitId; }).sort(byOrder_);
}

// ---- 學生名冊 ----
function api_listStudents(unitId, includeArchived) {
  return dbAll('students').filter(function (s) {
    return s.unitId === unitId && (includeArchived || !s.archived);
  }).sort(function (a, b) { return a.seat - b.seat; });
}

function validateStudent_(s) {
  var seat = Number(s.seat);
  if (!(seat >= 1) || Math.floor(seat) !== seat) throw new Error('座號必須是正整數');
  if (!str_(s.name)) throw new Error('請輸入學生姓名');
  return seat;
}

function api_saveStudent(s) {
  var seat = validateStudent_(s);
  return withLock(function () {
    requireUnit_(s.unitId);
    var dup = dbAll('students').some(function (x) {
      return x.unitId === s.unitId && !x.archived && x.seat === seat && x.id !== s.id;
    });
    if (dup) throw new Error('座號重複：' + seat + ' 號已有學生');
    var data = { unitId: s.unitId, seat: seat, name: str_(s.name), note: str_(s.note) };
    if (s.id) return dbUpdate('students', s.id, data);
    data.archived = false;
    return dbInsert('students', data);
  });
}

function api_archiveStudent(id, archived) {
  return withLock(function () {
    var s = dbGet('students', id);
    if (!s) throw new Error('找不到這位學生');
    if (!archived) {
      var dup = dbAll('students').some(function (x) {
        return x.unitId === s.unitId && !x.archived && x.seat === s.seat && x.id !== id;
      });
      if (dup) throw new Error('座號 ' + s.seat + ' 已有其他學生，無法還原');
    }
    return dbUpdate('students', id, { archived: !!archived });
  });
}

function api_previewRoster(csvText) {
  return parseRosterCsv(csvText);
}

function rosterErrorMessage_(errors) {
  var lines = errors.slice(0, 10).map(function (e) {
    return (e.line ? '第 ' + e.line + ' 行：' : '') + e.msg;
  });
  if (errors.length > 10) lines.push('……另有 ' + (errors.length - 10) + ' 個錯誤');
  return '名冊有錯誤，未匯入任何資料：\n' + lines.join('\n');
}

/** 匯入名冊；unitId 為空時以 name/note 建立新班級。任何錯誤都不寫入。 */
function api_importRoster(o) {
  var parsed = parseRosterCsv(o.csvText);
  if (parsed.errors.length) throw new Error(rosterErrorMessage_(parsed.errors));
  return withLock(function () {
    var unit;
    if (o.unitId) {
      unit = requireUnit_(o.unitId);
      var used = {};
      dbAll('students').forEach(function (x) { if (x.unitId === unit.id && !x.archived) used[x.seat] = x.name; });
      var clash = parsed.rows.filter(function (r) { return used[r.seat]; });
      if (clash.length) {
        throw new Error('名冊有錯誤，未匯入任何資料：\n' + clash.slice(0, 10).map(function (r) {
          return '座號 ' + r.seat + ' 已有學生（' + used[r.seat] + '）';
        }).join('\n'));
      }
    } else {
      var name = str_(o.name);
      checkUnitName_(name);
      unit = createUnit_(name, str_(o.note), 'class', currentRole_());
    }
    dbInsertMany('students', parsed.rows.map(function (r) {
      return { unitId: unit.id, seat: r.seat, name: r.name, note: r.note, archived: false };
    }));
    return { unit: unit, count: parsed.rows.length };
  });
}

// ---- 分類／模板／加扣分項目 ----
function nextOrder_(table, unitId) {
  return dbAll(table).filter(function (x) { return x.unitId === unitId; })
    .reduce(function (m, x) { return Math.max(m, Number(x.order) || 0); }, 0) + 1;
}

function saveChild_(table, obj, data) {
  if (obj.id) {
    var cur = dbGet(table, obj.id);
    if (!cur) throw new Error('找不到資料');
    return dbUpdate(table, obj.id, data);
  }
  data.unitId = obj.unitId;
  data.order = nextOrder_(table, obj.unitId);
  return dbInsert(table, data);
}

function api_saveTag(t) {
  var name = str_(t.name);
  if (!name) throw new Error('請輸入分類名稱');
  var color = str_(t.color);
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error('顏色格式錯誤，請使用 #RRGGBB');
  return withLock(function () {
    requireUnit_(t.unitId);
    var dup = dbAll('tags').some(function (x) { return x.unitId === t.unitId && x.name === name && x.id !== t.id; });
    if (dup) throw new Error('本班已有同名分類：' + name);
    return saveChild_('tags', t, { name: name, color: color, description: str_(t.description) });
  });
}

function api_deleteTag(id) {
  return withLock(function () {
    var n = dbAll('records').filter(function (r) { return r.tagId === id; }).length;
    if (n) throw new Error('此分類已有 ' + n + ' 筆紀錄使用，無法刪除');
    dbAll('templates').forEach(function (tp) { if (tp.tagId === id) dbUpdate('templates', tp.id, { tagId: '' }); });
    return dbDelete('tags', id);
  });
}

function api_saveTemplate(t) {
  var name = str_(t.name);
  if (!name) throw new Error('請輸入模板名稱');
  return withLock(function () {
    requireUnit_(t.unitId);
    return saveChild_('templates', t, { name: name, tagId: str_(t.tagId), content: String(t.content || '') });
  });
}

function api_deleteTemplate(id) {
  return withLock(function () { return dbDelete('templates', id); });
}

function parseIntStrict_(v) {
  var s = str_(v);
  if (!/^[+-]?\d+$/.test(s)) return null;
  return Number(s);
}

function api_savePointItem(p) {
  var label = str_(p.label);
  if (!label) throw new Error('請輸入項目名稱');
  var pts = parseIntStrict_(p.points);
  if (pts === null || pts === 0) throw new Error('分數必須是不為 0 的整數');
  return withLock(function () {
    requireUnit_(p.unitId);
    return saveChild_('pointItems', p, { label: label, points: pts });
  });
}

function api_deletePointItem(id) {
  return withLock(function () { return dbDelete('pointItems', id); });
}

// ---- 事務紀錄 ----
var TARGET_TYPES = ['student', 'students', 'class', 'none'];

function idsArray_(v) {
  if (Array.isArray(v)) return v.map(str_).filter(function (x) { return x; });
  return splitIds(v);
}

/** 驗證並正規化紀錄資料；opts.allowNoTag 供快速加扣分使用。 */
function normalizeRecord_(r, opts) {
  opts = opts || {};
  var title = str_(r.title), date = str_(r.date);
  if (!title) throw new Error('請輸入事件標題');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('請選擇發生日期');
  var unit = requireUnit_(r.unitId);
  var tagId = str_(r.tagId);
  if (!tagId && !opts.allowNoTag) throw new Error('請選擇事務分類');
  if (tagId) {
    var tag = dbGet('tags', tagId);
    if (!tag || tag.unitId !== unit.id) throw new Error('分類不屬於這個班級');
  }
  var targetType = TARGET_TYPES.indexOf(r.targetType) >= 0 ? r.targetType : 'student';
  var status = r.status === 'followup' ? 'followup' : 'closed';
  var followUpDate = '';
  if (status === 'followup') {
    followUpDate = str_(r.followUpDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(followUpDate)) throw new Error('追蹤中的事務請設定追蹤日期');
    if (followUpDate < date) throw new Error('追蹤日期不能早於發生日期');
  }
  var unitStudents = dbAll('students').filter(function (s) { return s.unitId === unit.id; });
  var ids = idsArray_(r.studentIds);
  var prev = r.id ? dbGet('records', r.id) : null;
  if (targetType === 'class' && prev && prev.targetType === 'class' && prev.unitId === unit.id) {
    ids = splitIds(prev.studentIds); // 編輯全班紀錄時保留當時的名單
  } else if (targetType === 'class') {
    ids = unitStudents.filter(function (s) { return !s.archived; }).map(function (s) { return s.id; });
  } else if (targetType === 'none') {
    ids = [];
  } else {
    var valid = {};
    unitStudents.forEach(function (s) { valid[s.id] = 1; });
    ids.forEach(function (id) { if (!valid[id]) throw new Error('所選學生不屬於這個班級'); });
    if (targetType === 'student' && ids.length !== 1) throw new Error('請選擇一位學生');
    if (targetType === 'students' && ids.length < 2) throw new Error('「多位學生」請至少選擇兩位');
  }
  var points = '';
  if (str_(r.points) !== '') {
    points = parseIntStrict_(r.points);
    if (points === null) throw new Error('加扣分必須是整數');
  }
  return {
    unitId: unit.id, date: date, targetType: targetType, studentIds: ids.join(','), status: status,
    followUpDate: followUpDate, tagId: tagId, title: title, content: String(r.content || ''),
    points: points, parentVisible: !!r.parentVisible,
  };
}

function saveRecordData_(id, data) {
  data.updatedAt = nowTaipei();
  if (id) {
    if (!dbGet('records', id)) throw new Error('找不到這筆紀錄');
    return dbUpdate('records', id, data);
  }
  data.createdAt = data.updatedAt;
  return dbInsert('records', data);
}

function api_saveRecord(r) {
  return withLock(function () {
    return saveRecordData_(r.id, normalizeRecord_(r));
  });
}

function api_deleteRecord(id) {
  return withLock(function () { return dbDelete('records', id); });
}

function enrichRecords_(records) {
  var units = {}, students = {}, tags = {};
  dbAll('units').forEach(function (u) { units[u.id] = u; });
  dbAll('students').forEach(function (s) { students[s.id] = s; });
  dbAll('tags').forEach(function (t) { tags[t.id] = t; });
  return records.map(function (r) {
    r.unitName = units[r.unitId] ? units[r.unitId].name : '';
    r.studentNames = splitIds(r.studentIds).map(function (id) { return students[id] ? students[id].name : '（已刪除學生）'; });
    r.tagName = tags[r.tagId] ? tags[r.tagId].name : '';
    r.tagColor = tags[r.tagId] ? tags[r.tagId].color : '#94A3B8';
    return r;
  });
}

function api_queryRecords(f) {
  f = f || {};
  var kw = str_(f.keyword).toLowerCase();
  var list = dbAll('records').filter(function (r) {
    if (f.unitId && r.unitId !== f.unitId) return false;
    if (f.studentId && splitIds(r.studentIds).indexOf(f.studentId) < 0) return false;
    if (f.tagId && r.tagId !== f.tagId) return false;
    if (f.status && r.status !== f.status) return false;
    if (f.from && r.date < f.from) return false;
    if (f.to && r.date > f.to) return false;
    if (kw && (r.title + '\n' + r.content).toLowerCase().indexOf(kw) < 0) return false;
    return true;
  });
  list.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
  });
  return enrichRecords_(list);
}

function api_bulkPoints(o) {
  var ids = idsArray_(o.studentIds);
  if (!ids.length) throw new Error('請至少選擇一位學生');
  var pts = parseIntStrict_(o.points);
  if (pts === null || pts === 0) throw new Error('分數必須是不為 0 的整數');
  return withLock(function () {
    var data = normalizeRecord_({
      unitId: o.unitId, date: o.date, targetType: ids.length === 1 ? 'student' : 'students', studentIds: ids,
      status: 'closed', tagId: o.tagId || '', title: str_(o.label) || (pts > 0 ? '加分' : '扣分'),
      content: str_(o.content), points: pts,
    }, { allowNoTag: true });
    return saveRecordData_(null, data);
  });
}

function api_followUp(id, o) {
  return withLock(function () {
    var r = dbGet('records', id);
    if (!r) throw new Error('找不到這筆紀錄');
    if (o.action === 'close') {
      return dbUpdate('records', id, { status: 'closed', followUpDate: '', updatedAt: nowTaipei() });
    }
    var d = str_(o.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('請選擇新的追蹤日期');
    if (d < r.date) throw new Error('追蹤日期不能早於發生日期');
    return dbUpdate('records', id, { status: 'followup', followUpDate: d, updatedAt: nowTaipei() });
  });
}

// ---- 統計與加扣分排行 ----
function unitRecords_(unitId) {
  return dbAll('records').filter(function (r) { return r.unitId === unitId; });
}

function api_getStats(o) {
  requireUnit_(o.unitId);
  return buildStats({
    records: unitRecords_(o.unitId),
    tags: api_listTags(o.unitId),
    students: dbAll('students').filter(function (s) { return s.unitId === o.unitId; }),
    from: o.from, to: o.to,
  });
}

function api_getPointsBoard(unitId) {
  var unit = requireUnit_(unitId);
  return calcPoints({
    students: api_listStudents(unitId, false),
    records: unitRecords_(unitId),
    basePoints: unit.basePoints,
  });
}

// ---- 記事 ----
var TODO_CATEGORIES = ['班務', '教學', '行政', '其他'];

function api_saveTodo(t) {
  var title = str_(t.title), dueDate = str_(t.dueDate), dueTime = str_(t.dueTime);
  if (!title) throw new Error('請輸入記事標題');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new Error('請選擇到期日期');
  if (dueTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(dueTime)) throw new Error('時間格式錯誤，請使用 HH:mm');
  var priority = PRIORITY_RANK[t.priority] !== undefined && t.priority !== 'followup' ? t.priority : 'normal';
  var category = TODO_CATEGORIES.indexOf(t.category) >= 0 ? t.category : '';
  var data = {
    title: title, content: String(t.content || ''), dueDate: dueDate, dueTime: dueTime,
    priority: priority, category: category, unitId: str_(t.unitId),
  };
  return withLock(function () {
    if (t.id) {
      if (!dbGet('todos', t.id)) throw new Error('找不到這則記事');
      return dbUpdate('todos', t.id, data);
    }
    data.done = false;
    data.doneAt = '';
    data.createdAt = nowTaipei();
    return dbInsert('todos', data);
  });
}

function api_setTodoDone(id, done) {
  return withLock(function () {
    if (!dbGet('todos', id)) throw new Error('找不到這則記事');
    return dbUpdate('todos', id, { done: !!done, doneAt: done ? nowTaipei() : '' });
  });
}

function api_deleteTodo(id) {
  return withLock(function () { return dbDelete('todos', id); });
}

function attachUnitNames_(todos) {
  var units = {};
  dbAll('units').forEach(function (u) { units[u.id] = u.name; });
  return todos.map(function (t) { t.unitName = units[t.unitId] || ''; return t; });
}

/** 未完成：依到期日、優先等級、時間排序；已完成：依完成時間新到舊。 */
function api_listTodos(f) {
  f = f || {};
  var wantDone = !!f.done;
  var list = dbAll('todos').filter(function (t) {
    if (t.done !== wantDone) return false;
    var d = wantDone ? String(t.doneAt).slice(0, 10) : t.dueDate;
    if (f.from && d < f.from) return false;
    if (f.to && d > f.to) return false;
    if (f.category && t.category !== f.category) return false;
    if (f.priority && t.priority !== f.priority) return false;
    return true;
  });
  if (wantDone) {
    list.sort(function (a, b) { return a.doneAt < b.doneAt ? 1 : a.doneAt > b.doneAt ? -1 : 0; });
  } else {
    list.sort(function (a, b) {
      if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
      var pr = PRIORITY_RANK[a.priority || 'normal'] - PRIORITY_RANK[b.priority || 'normal'];
      if (pr) return pr;
      var ta = a.dueTime || '99:99', tb = b.dueTime || '99:99';
      return ta < tb ? -1 : ta > tb ? 1 : 0;
    });
  }
  return attachUnitNames_(list);
}

// ---- 首頁 ----
function api_getHome() {
  return buildReminders({
    todos: dbAll('todos'),
    records: dbAll('records'),
    units: dbAll('units'),
    students: dbAll('students'),
    today: todayTaipei(),
  });
}

// ---- 維護 ----
function api_healthCheck(fix) {
  return withLock(function () { return healthCheck_(!!fix); });
}

function api_importFromSpreadsheet(url) {
  return withLock(function () { return importFrom_(url); });
}

function api_backup() {
  return backup_();
}

// ---- 網頁應用程式進入點 ----
function doGet() {
  return HtmlService.createTemplateFromFile('index').evaluate()
    .setTitle('教師工作台')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

function api_getRecord(id) {
  var r = dbGet('records', id);
  if (!r) throw new Error('找不到這筆紀錄');
  return enrichRecords_([r])[0];
}
