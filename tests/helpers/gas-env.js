'use strict';
// 在 Node 中模擬 Google Apps Script 執行環境：載入 src/*.gs 到同一個 vm context，
// 並提供 SpreadsheetApp 等全域物件的簡化版本。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..', '..', 'src');
const LOAD_ORDER = ['Db', 'Logic', 'Setup', 'Export', 'Code'];
const { FakeSpreadsheet, formatDate } = require('./fake-sheets');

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
      getSize: () => (f.blob && f.blob.bytes ? f.blob.bytes.length : 0),
      getMimeType: () => (f.blob ? f.blob.mime : ''),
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

  // ---- 假 CalendarApp：opts.calendars = [{id, name, color, events: [{id, title, start, end, allDay, location}]}] ----
  const makeEvent = (e) => ({
    getId: () => e.id, getTitle: () => e.title, getStartTime: () => new Date(e.start), getEndTime: () => new Date(e.end || e.start),
    isAllDayEvent: () => !!e.allDay, getLocation: () => e.location || '',
  });
  const makeCalendar = (c) => ({
    getId: () => c.id, getName: () => c.name, getColor: () => c.color || '#4285F4',
    getEvents: (start, end) => (c.events || []).filter((e) => {
      const s = new Date(e.start).getTime(), en = new Date(e.end || e.start).getTime();
      return s < end.getTime() && (en > start.getTime() || s >= start.getTime());
    }).map(makeEvent),
  });
  const calendarState = { fail: false, authRequired: false, required: [], list: (opts.calendars || []).map(makeCalendar) };
  const CalendarApp = {
    getAllCalendars: () => {
      if (calendarState.fail) throw new Error(calendarState.failMessage || 'Exception: You do not have permission to call CalendarApp.getAllCalendars. Required permissions: https://www.googleapis.com/auth/calendar.readonly');
      return calendarState.list;
    },
    getCalendarById: (id) => { if (calendarState.fail) throw new Error('no permission'); return calendarState.list.find((c) => c.getId() === id) || null; },
  };

  const logs = [];
  let uuid = 0;
  const ctx = {
    Logger: { log: (...a) => { logs.push(a.join(' ')); } },
    CalendarApp,
    DocumentApp, DriveApp,
    MimeType: { PDF: 'application/pdf' },
    ScriptApp: {
      getOAuthToken: () => 'fake-token',
      getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/FAKE-DEPLOYMENT/exec' }),
      AuthMode: { FULL: 'FULL' },
      AuthorizationStatus: { REQUIRED: 'REQUIRED', NOT_REQUIRED: 'NOT_REQUIRED' },
      getAuthorizationInfo: (mode, scopes) => ({
        getAuthorizationStatus: () => (calendarState.authRequired ? 'REQUIRED' : 'NOT_REQUIRED'),
        getAuthorizationUrl: () => 'https://script.google.com/macros/d/FAKE/authorize',
        scopes,
      }),
      requireScopes: (mode, scopes) => {
        calendarState.required.push(scopes);
        if (calendarState.authRequired) throw new Error('Authorization is required to perform that action.');
      },
    },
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
      base64Decode: (s) => Array.from(Buffer.from(String(s), 'base64')).map((b) => (b > 127 ? b - 256 : b)),
      newBlob: (bytes, mime, name) => { const b = makeBlob(name, mime, 'upload'); b.bytes = bytes; b.getBytes = () => bytes; return b; },
    },
    LockService: {
      getDocumentLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {} }),
    },
    Session: { getScriptTimeZone: () => 'Asia/Taipei' },
  };
  vm.createContext(ctx);
  const files = opts.files || LOAD_ORDER.map((f) => path.join(SRC, f + '.gs'));
  for (const p of files) {
    if (fs.existsSync(p)) vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: p });
  }

  // 跨 realm 回傳值轉成一般物件，方便 deepStrictEqual
  const plain = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

  return {
    ctx, ss, calls, plain, drive, DocumentApp, calendarState, logs,
    addSpreadsheet(key, ssObj) { external[key] = ssObj; },
    FakeSpreadsheet,
  };
}

module.exports = { createGasEnv, FakeSpreadsheet, formatDate };
