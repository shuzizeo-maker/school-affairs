/* 假的試算表物件（FakeSpreadsheet 等）與 formatDate。
 * Node 測試（tests/helpers/gas-env.js）與網站的試玩版（site/demo）共用同一份。 */
(function (root) {
  'use strict';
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
  var api = { FakeSpreadsheet: FakeSpreadsheet, formatDate: formatDate, isDate: isDate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FakeSheets = api;
})(typeof window !== 'undefined' ? window : globalThis);
