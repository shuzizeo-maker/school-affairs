/**
 * Db.gs — 通用資料存取層。
 * 每張工作表第一列是欄位標題，之後每列一筆資料；第一欄是 id（_meta 表為 key）。
 * 所有儲存格設為純文字格式（@），避免日期被試算表自動轉型。
 */

var TZ = 'Asia/Taipei';

var SCHEMA = {
  _meta: ['key', 'value'],
  units: ['id', 'name', 'note', 'kind', 'basePoints', 'archived', 'createdAt'],
  students: ['id', 'unitId', 'seat', 'name', 'note', 'archived'],
  tags: ['id', 'unitId', 'name', 'color', 'description', 'order'],
  templates: ['id', 'unitId', 'name', 'tagId', 'content', 'order'],
  pointItems: ['id', 'unitId', 'label', 'points', 'order'],
  records: ['id', 'unitId', 'date', 'targetType', 'studentIds', 'status', 'followUpDate', 'tagId',
    'title', 'content', 'points', 'parentVisible', 'createdAt', 'updatedAt'],
  todos: ['id', 'title', 'content', 'dueDate', 'dueTime', 'priority', 'category', 'unitId',
    'done', 'doneAt', 'createdAt', 'area', 'attachments'],
};

var BOOL_COLS = { archived: 1, done: 1, parentVisible: 1 };
var NUM_COLS = { seat: 1, basePoints: 1, order: 1, points: 1 };
var DATETIME_COLS = { createdAt: 1, updatedAt: 1, doneAt: 1 };
var TIME_COLS = { dueTime: 1 };

function dbSpreadsheet_() {
  return SpreadsheetApp.getActive();
}

function isDateValue_(v) {
  return Object.prototype.toString.call(v) === '[object Date]';
}

function dbEnsureTable(name) {
  var cols = SCHEMA[name];
  if (!cols) throw new Error('未知的資料表：' + name);
  var ss = dbSpreadsheet_();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.getRange(1, 1, sheet.getMaxRows(), cols.length).setNumberFormat('@');
    sheet.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function fromCell_(col, v) {
  if (isDateValue_(v)) {
    var fmt = DATETIME_COLS[col] ? 'yyyy-MM-dd HH:mm' : (TIME_COLS[col] ? 'HH:mm' : 'yyyy-MM-dd');
    return Utilities.formatDate(v, TZ, fmt);
  }
  if (BOOL_COLS[col]) return v === true || v === 'TRUE' || v === 'true';
  if (NUM_COLS[col]) {
    if (v === '' || v === null || v === undefined) return '';
    var n = Number(v);
    return isNaN(n) ? '' : n;
  }
  if (v === null || v === undefined) return '';
  return typeof v === 'string' ? v : String(v);
}

function toCell_(col, v) {
  if (v === undefined || v === null) return BOOL_COLS[col] ? false : '';
  if (BOOL_COLS[col]) return v === true || v === 'TRUE' || v === 'true';
  return v;
}

function rowToObj_(cols, line) {
  var o = {};
  for (var i = 0; i < cols.length; i++) o[cols[i]] = fromCell_(cols[i], line[i]);
  return o;
}

function objToRow_(cols, obj) {
  return cols.map(function (c) { return toCell_(c, obj[c]); });
}

/** 讀取整張表，回傳物件陣列（略過第一欄空白的列）。 */
function dbAll(name) {
  var cols = SCHEMA[name];
  var sheet = dbEnsureTable(name);
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var values = sheet.getRange(2, 1, last - 1, cols.length).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    if (values[i][0] === '' || values[i][0] === null) continue;
    out.push(rowToObj_(cols, values[i]));
  }
  return out;
}

/** 依標題列名稱讀取任一工作表（欄位順序可不同），回傳物件陣列。 */
function readSheetObjects_(sheet, cols) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var width = Math.max(sheet.getLastColumn(), 1);
  var values = sheet.getRange(1, 1, last, width).getValues();
  var head = values[0].map(function (h) { return String(h).trim(); });
  var idx = cols.map(function (c) { return head.indexOf(c); });
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var line = cols.map(function (c, j) { return idx[j] >= 0 ? values[i][idx[j]] : ''; });
    if (line[0] === '' || line[0] === null) continue;
    out.push(rowToObj_(cols, line));
  }
  return out;
}

function dbGet(name, id) {
  var all = dbAll(name);
  for (var i = 0; i < all.length; i++) if (all[i][SCHEMA[name][0]] === id) return all[i];
  return null;
}

/** 確保工作表至少有 lastRow 列（新工作表預設只有 1000 列，getRange 超出會出錯）。 */
function ensureRows_(sheet, lastRow) {
  var max = sheet.getMaxRows();
  if (lastRow > max) sheet.insertRowsAfter(max, Math.max(lastRow - max, 200));
}

function writeRow_(sheet, rowIndex, cols, obj) {
  ensureRows_(sheet, rowIndex);
  sheet.getRange(rowIndex, 1, 1, cols.length).setNumberFormat('@').setValues([objToRow_(cols, obj)]);
}

function dbInsert(name, obj) {
  var cols = SCHEMA[name];
  var sheet = dbEnsureTable(name);
  var o = {};
  for (var k in obj) o[k] = obj[k];
  if (!o[cols[0]]) o[cols[0]] = Utilities.getUuid();
  writeRow_(sheet, Math.max(sheet.getLastRow(), 1) + 1, cols, o);
  return rowToObj_(cols, objToRow_(cols, o));
}

/** 一次寫入多筆（單次 setValues，較快）。 */
function dbInsertMany(name, objs) {
  if (!objs.length) return [];
  var cols = SCHEMA[name];
  var sheet = dbEnsureTable(name);
  var rows = objs.map(function (obj) {
    var o = {};
    for (var k in obj) o[k] = obj[k];
    if (!o[cols[0]]) o[cols[0]] = Utilities.getUuid();
    return objToRow_(cols, o);
  });
  var start = Math.max(sheet.getLastRow(), 1) + 1;
  ensureRows_(sheet, start + rows.length - 1);
  sheet.getRange(start, 1, rows.length, cols.length).setNumberFormat('@').setValues(rows);
  return rows.map(function (r) { return rowToObj_(cols, r); });
}

function findRowIndex_(sheet, id) {
  var last = sheet.getLastRow();
  if (last < 2) return -1;
  var ids = sheet.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function dbUpdate(name, id, patch) {
  var cols = SCHEMA[name];
  var sheet = dbEnsureTable(name);
  var r = findRowIndex_(sheet, id);
  if (r < 0) throw new Error('找不到資料（' + name + '）');
  var cur = rowToObj_(cols, sheet.getRange(r, 1, 1, cols.length).getValues()[0]);
  for (var k in patch) if (k !== cols[0] && cols.indexOf(k) >= 0) cur[k] = patch[k];
  writeRow_(sheet, r, cols, cur);
  return rowToObj_(cols, objToRow_(cols, cur));
}

function dbDelete(name, id) {
  var sheet = dbEnsureTable(name);
  var r = findRowIndex_(sheet, id);
  if (r < 0) throw new Error('找不到資料（' + name + '）');
  sheet.deleteRow(r);
  return true;
}

/** 以 rows 取代整張表的資料（保留標題列）。 */
function dbReplaceAll(name, rows) {
  var cols = SCHEMA[name];
  var sheet = dbEnsureTable(name);
  var last = sheet.getLastRow();
  if (last >= 2) sheet.getRange(2, 1, last - 1, cols.length).clearContent();
  if (rows.length) {
    ensureRows_(sheet, rows.length + 1);
    sheet.getRange(2, 1, rows.length, cols.length).setNumberFormat('@')
      .setValues(rows.map(function (o) { return objToRow_(cols, o); }));
  }
}

function withLock(fn) {
  var lock = LockService.getDocumentLock();
  lock.waitLock(10000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}
