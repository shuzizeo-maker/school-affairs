'use strict';
// 在 Node 中模擬 Google Apps Script 執行環境：載入 src/*.gs 到同一個 vm context，
// 並提供 SpreadsheetApp 等全域物件的簡化版本。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..', '..', 'src');
const LOAD_ORDER = ['Db', 'Logic', 'Setup', 'Export', 'Code'];
const TZ_OFFSET_MIN = { 'Asia/Taipei': 480, 'GMT+8': 480, 'UTC': 0, 'GMT': 0 };

function isDate(v) { return Object.prototype.toString.call(v) === '[object Date]'; }
function pad(n, w = 2) { return String(n).padStart(w, '0'); }

function formatDate(date, tz, fmt) {
  const off = TZ_OFFSET_MIN[tz];
  if (off === undefined) throw new Error('fake formatDate: unsupported tz ' + tz);
  const d = new Date(date.getTime() + off * 60000);
  return fmt
    .replace('yyyy', d.getUTCFullYear())
    .replace('MM', pad(d.getUTCMonth() + 1))
    .replace('dd', pad(d.getUTCDate()))
    .replace('HH', pad(d.getUTCHours()))
    .replace('mm', pad(d.getUTCMinutes()))
    .replace('ss', pad(d.getUTCSeconds()));
}

// ---- 假試算表 ----
class FakeRange {
  constructor(sheet, row, col, nr, nc) { Object.assign(this, { sheet, row, col, nr, nc }); }
  getValues() {
    const out = [];
    for (let r = 0; r < this.nr; r++) {
      const line = [];
      for (let c = 0; c < this.nc; c++) {
        const v = (this.sheet.rows[this.row - 1 + r] || [])[this.col - 1 + c];
        line.push(v === undefined ? '' : v);
      }
      out.push(line);
    }
    return out;
  }
  setValues(values) {
    if (values.length !== this.nr || values.some((l) => l.length !== this.nc)) {
      throw new Error('The number of rows or columns in the data does not match the range.');
    }
    values.forEach((line, r) => line.forEach((v, c) => this.sheet.setCell(this.row + r, this.col + c, v)));
    return this;
  }
  setValue(v) { return this.setValues([[v]]); }
  setNumberFormat(fmt) {
    for (let c = 0; c < this.nc; c++) this.sheet.colFormats[this.col - 1 + c] = fmt;
    return this;
  }
  clearContent() {
    for (let r = 0; r < this.nr; r++) for (let c = 0; c < this.nc; c++) {
      const line = this.sheet.rows[this.row - 1 + r];
      if (line) line[this.col - 1 + c] = '';
    }
    return this;
  }
  setFontWeight() { return this; }
  setBackground() { return this; }
  setWrap() { return this; }
}

class FakeSheet {
  constructor(ss, name) { this.ss = ss; this.name = name; this.rows = []; this.colFormats = {}; this.maxRows = 1000; }
  getName() { return this.name; }
  setName(n) { this.name = n; return this; }
  setCell(r, c, v) {
    while (this.rows.length < r) this.rows.push([]);
    const line = this.rows[r - 1];
    // 模擬試算表自動轉型：非純文字格式的欄位寫入 yyyy-MM-dd 會被轉成日期
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && this.colFormats[c - 1] !== '@') {
      v = new Date(v + 'T00:00:00+08:00');
    }
    line[c - 1] = v;
  }
  getRange(row, col, nr = 1, nc = 1) {
    if (row + nr - 1 > this.maxRows) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
    return new FakeRange(this, row, col, nr, nc);
  }
  insertRowsAfter(after, n) { this.maxRows += n; return this; }
  getLastRow() {
    for (let i = this.rows.length - 1; i >= 0; i--) {
      if ((this.rows[i] || []).some((v) => v !== '' && v !== undefined && v !== null)) return i + 1;
    }
    return 0;
  }
  getLastColumn() { return this.rows.reduce((m, l) => Math.max(m, l.length), 0); }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return 26; }
  getDataRange() { return this.getRange(1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  appendRow(values) { const r = this.getLastRow() + 1; if (r > this.maxRows) this.maxRows = r; values.forEach((v, i) => this.setCell(r, i + 1, v)); return this; }
  deleteRow(r) { this.rows.splice(r - 1, 1); return this; }
  setFrozenRows() { return this; }
  setColumnWidth() { return this; }
  hideSheet() { return this; }
  clear() { this.rows = []; return this; }
}

class FakeSpreadsheet {
  constructor(name = '教師工作台', id = 'ss-' + Math.random().toString(36).slice(2)) {
    this.name = name; this.id = id; this.sheets = [];
  }
  getId() { return this.id; }
  getName() { return this.name; }
  getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id + '/edit'; }
  getSheets() { return this.sheets.slice(); }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  insertSheet(n) {
    if (this.getSheetByName(n)) throw new Error('A sheet with the name "' + n + '" already exists.');
    const s = new FakeSheet(this, n); this.sheets.push(s); return s;
  }
  deleteSheet(s) { this.sheets = this.sheets.filter((x) => x !== s); }
  setActiveSheet(s) { this.active = s; return s; }
  copy(name) {
    const c = new FakeSpreadsheet(name);
    this.sheets.forEach((sh) => {
      const n = c.insertSheet(sh.name);
      n.rows = sh.rows.map((l) => l.slice());
      n.maxRows = sh.maxRows;
      n.colFormats = Object.assign({}, sh.colFormats);
    });
    FakeSpreadsheet.copies.push(c);
    return c;
  }
}

FakeSpreadsheet.copies = [];

function createGasEnv(opts = {}) {
  FakeSpreadsheet.copies = [];
  const ss = new FakeSpreadsheet();
  const external = {};
  const calls = { ui: [] };

  const fixedNow = opts.today ? new Date(opts.today + 'T09:30:00+08:00').getTime() : null;
  class FakeDate extends Date {
    constructor(...a) { if (a.length === 0 && fixedNow !== null) super(fixedNow); else super(...a); }
    static now() { return fixedNow !== null ? fixedNow : Date.now(); }
  }

  // ---- 假 DocumentApp / DriveApp：只記錄內容與呼叫 ----
  const drive = { folders: [], files: {}, trashed: [], fetches: [] };
  let fileSeq = 0;
  const chain = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : () => chain(t)) });
  function makeBlob(name, mime, src) {
    return { name, mime, src, setName(n) { this.name = n; return this; }, getName() { return this.name; }, getContentType() { return this.mime; } };
  }
  function makeDriveFile(id, name) {
    const f = {
      id, name, getId: () => id, getName: () => f.name, getUrl: () => 'https://drive.google.com/file/d/' + id + '/view',
      getAs: (mime) => makeBlob(f.name, mime, id),
      setTrashed: (v) => { if (v) drive.trashed.push(id); return f; },
      makeCopy: (n) => { const c = makeDriveFile('file-' + (++fileSeq), n); drive.files[c.id] = c; return c; },
    };
    return f;
  }
  const DocumentApp = {
    ParagraphHeading: { HEADING1: 'H1', HEADING2: 'H2', NORMAL: 'N' },
    HorizontalAlignment: { CENTER: 'C', LEFT: 'L', RIGHT: 'R' },
    created: [],
    create(title) {
      const id = 'doc-' + (++fileSeq);
      const body = { paragraphs: [], tables: [] };
      body.appendParagraph = (t) => { body.paragraphs.push(t); return chain({}); };
      body.appendTable = (cells) => { body.tables.push(cells); return chain({}); };
      body.setMarginTop = body.setMarginBottom = body.setMarginLeft = body.setMarginRight = () => body;
      const doc = { id, title, body, getId: () => id, getBody: () => body, saveAndClose() {}, getUrl: () => 'https://docs.google.com/document/d/' + id };
      DocumentApp.created.push(doc);
      drive.files[id] = makeDriveFile(id, title);
      return doc;
    },
  };
  function makeFolder(name) {
    const folder = {
      name, files: [], getName: () => name, getId: () => 'folder-' + name,
      createFile(blob) { const f = makeDriveFile('file-' + (++fileSeq), blob.getName()); f.blob = blob; folder.files.push(f); drive.files[f.id] = f; return f; },
    };
    return folder;
  }
  const DriveApp = {
    getFileById: (id) => { if (!drive.files[id]) throw new Error('No item with the given ID'); return drive.files[id]; },
    getFoldersByName: (name) => {
      const list = drive.folders.filter((f) => f.name === name); let i = 0;
      return { hasNext: () => i < list.length, next: () => list[i++] };
    },
    createFolder: (name) => { const f = makeFolder(name); drive.folders.push(f); return f; },
  };

  let uuid = 0;
  const ctx = {
    DocumentApp, DriveApp,
    MimeType: { PDF: 'application/pdf' },
    ScriptApp: { getOAuthToken: () => 'fake-token' },
    UrlFetchApp: {
      fetch: (url, opts) => { drive.fetches.push({ url, opts }); return { getResponseCode: () => 200, getBlob: () => makeBlob('export', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', url) }; },
    },
    console,
    Date: FakeDate,
    SpreadsheetApp: {
      getActive: () => ss,
      getActiveSpreadsheet: () => ss,
      openByUrl: (url) => {
        const m = Object.keys(external).find((k) => url.indexOf(k) >= 0);
        if (!m) throw new Error('找不到試算表或沒有權限：' + url);
        return external[m];
      },
      getUi: () => ({
        createMenu: (t) => { const m = { t, items: [], addItem(a, b) { this.items.push([a, b]); return this; }, addToUi() { calls.ui.push(this); } }; return m; },
      }),
    },
    Utilities: {
      getUuid: () => 'id-' + (++uuid).toString().padStart(4, '0'),
      formatDate,
    },
    LockService: {
      getDocumentLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {} }),
    },
    Session: { getScriptTimeZone: () => 'Asia/Taipei' },
  };
  vm.createContext(ctx);
  for (const f of LOAD_ORDER) {
    const p = path.join(SRC, f + '.gs');
    if (fs.existsSync(p)) vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: p });
  }

  // 跨 realm 回傳值轉成一般物件，方便 deepStrictEqual
  const plain = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

  return {
    ctx, ss, calls, plain, drive, DocumentApp,
    addSpreadsheet(key, ssObj) { external[key] = ssObj; },
    FakeSpreadsheet,
  };
}

module.exports = { createGasEnv, FakeSpreadsheet, formatDate };
