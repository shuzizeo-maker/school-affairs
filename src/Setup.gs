/**
 * Setup.gs — 初始化、身分預設值、個人資料、班級（單位）管理的內部函式。
 */

var SCHEMA_VERSION = 3; // v2：todos 新增 area；v3：todos 新增 attachments（JSON）
var APP_VERSION = 'v1.8.0';
var APP_CREDIT = '原創：萬城多學與AI協作';
// 系統圖示（做成桌面 App 時使用）：填入教學網站上 app-icon-192.png 的完整網址，例如 https://你的網站.netlify.app/app-icon-192.png
var APP_ICON_URL = 'https://school-affairs-teaching.netlify.app/app-icon-192.png';
// 校徽（顯示在系統頂部列）。其他學校使用時，換成自己學校校徽圖片的網址；留空則顯示預設圖示。
var APP_LOGO_URL = 'https://school-affairs-teaching.netlify.app/school-logo-192.png';
var APP_LICENSE = 'CC BY-NC-SA 4.0';
var APP_LICENSE_URL = 'https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hant';
var ROLES = ['homeroom', 'subject', 'admin'];

/** 外觀選項（須與前端 client_lib 的 THEMES／FONTS／SIZES 一致）。 */
var APPEARANCE = {
  themes: ['celadon', 'sky', 'sakura', 'lavender', 'forest', 'sunset', 'ocean', 'milktea', 'morandi', 'candy', 'retro',
    'notebook', 'contrast', 'night', 'chalkboard', 'ink', 'grape', 'random'],
  fonts: ['system', 'noto-sans', 'noto-serif', 'wenkai', 'iansui', 'goround', 'chiron-hei', 'chiron-sung', 'cactus', 'huninn'],
  sizes: ['s', 'm', 'l', 'xl', 'xxl'],
};
var APPEARANCE_DEFAULT = { theme: 'celadon', font: 'noto-sans', size: 'm' };

function getAppearance_() {
  var m = metaAll_();
  var pick = function (key, list, def) { return list.indexOf(m[key]) >= 0 ? m[key] : def; };
  return {
    theme: pick('appearanceTheme', APPEARANCE.themes, APPEARANCE_DEFAULT.theme),
    font: pick('appearanceFont', APPEARANCE.fonts, APPEARANCE_DEFAULT.font),
    size: pick('appearanceSize', APPEARANCE.sizes, APPEARANCE_DEFAULT.size),
  };
}
var ROLE_LABEL = { homeroom: '導師', subject: '科任', admin: '行政' };

var CLASS_POINT_ITEMS = [
  { label: '常規違規', points: -1 },
  { label: '作業遲交', points: -1 },
  { label: '上課態度不佳', points: -2 },
  { label: '主動回答', points: 1 },
  { label: '熱心服務', points: 2 },
];

var ROLE_PRESETS = {
  homeroom: {
    tags: [
      { name: '學習狀況', color: '#F59E0B', description: '作業缺交、課業落後、課堂參與、考試輔導' },
      { name: '優良表現', color: '#8B5CF6', description: '熱心服務、幹部盡責、競賽獲獎、品德優良' },
      { name: '扣分行為', color: '#DC2626', description: '常規違規、遲到、秩序不佳' },
      { name: '偶發事件', color: '#EC4899', description: '意外受傷、身體不適、同儕衝突與突發狀況' },
      { name: '親師溝通', color: '#0EA5E9', description: '電話、聯絡簿、面談等與家長的溝通' },
      { name: '班級行政', color: '#16A34A', description: '收費、調查表、班級活動與行政事項' },
    ],
    templates: [
      { name: '親師電話訪問紀錄', tagName: '親師溝通', content: '【聯繫對象與方式】\n【聯繫原因】\n【家長回饋】\n【後續約定】' },
      { name: '作業缺交與學習輔導', tagName: '學習狀況', content: '【缺交科目與範圍】\n【學生陳述原因】\n【補交約定時限】\n【後續追蹤】' },
      { name: '常規違規與生活輔導', tagName: '扣分行為', content: '【違規情事】\n【輔導晤談重點】\n【學生反省與改善承諾】\n【通知家長與後續觀察】' },
      { name: '同儕衝突與偶發事件', tagName: '偶發事件', content: '【發生時間地點】\n【事件經過】\n【當事人說法】\n【處理方式】\n【通知家長／學務處】' },
    ],
    pointItems: CLASS_POINT_ITEMS,
  },
  subject: {
    tags: [
      { name: '課堂表現', color: '#16A34A', description: '上課參與、發表、秩序' },
      { name: '作業繳交', color: '#3B82F6', description: '作業缺交、遲交、補交' },
      { name: '學習狀況', color: '#F59E0B', description: '學習落後、考試輔導、補救教學' },
      { name: '課程進度', color: '#0D9488', description: '各班教學進度與內容' },
      { name: '扣分行為', color: '#DC2626', description: '課堂違規、干擾上課' },
    ],
    templates: [
      { name: '作業缺交與學習輔導', tagName: '作業繳交', content: '【缺交作業與範圍】\n【學生陳述原因】\n【補交約定時限】\n【是否通知導師】' },
      { name: '課堂表現', tagName: '課堂表現', content: '【課堂情形】\n【處理方式】\n【學生回應】\n【後續觀察】' },
      { name: '課程教學內容', tagName: '課程進度', content: '【章節進度】\n【教學內容】\n【教學目標】\n【下次課程準備】' },
    ],
    pointItems: CLASS_POINT_ITEMS,
  },
  admin: {
    tags: [
      { name: '公文處理', color: '#2563EB', description: '收發文、簽辦、陳核' },
      { name: '會議', color: '#7C3AED', description: '會議籌備、紀錄、決議追蹤' },
      { name: '活動籌辦', color: '#EA580C', description: '校內外活動規劃與執行' },
      { name: '採購核銷', color: '#059669', description: '請購、驗收、核銷' },
      { name: '協調聯繫', color: '#DB2777', description: '跨處室、家長、廠商、上級機關聯繫' },
    ],
    templates: [
      { name: '會議紀錄', tagName: '會議', content: '【會議名稱與時間】\n【出席人員】\n【討論事項】\n【決議】\n【待辦與負責人】' },
      { name: '活動檢核', tagName: '活動籌辦', content: '【活動名稱與日期】\n【已完成項目】\n【尚待處理】\n【協辦人員】' },
      { name: '公文追蹤', tagName: '公文處理', content: '【文號與主旨】\n【來文單位】\n【辦理期限】\n【辦理情形】' },
    ],
    pointItems: [],
  },
};

// ---- _meta ----
function metaAll_() {
  var m = {};
  dbAll('_meta').forEach(function (r) { m[r.key] = r.value; });
  return m;
}

function metaSet_(key, value) {
  if (dbGet('_meta', key)) dbUpdate('_meta', key, { value: value });
  else dbInsert('_meta', { key: key, value: value });
}

function getProfile_() {
  var m = metaAll_();
  if (!m.role) return null;
  return { displayName: m.displayName || '', school: m.school || '', role: m.role };
}

function currentRole_() {
  var p = getProfile_();
  return p ? p.role : 'homeroom';
}

/** 建立所有工作表並寫入版本（可重複執行）。 */
function initSchema() {
  Object.keys(SCHEMA).forEach(dbEnsureTable);
  migrateHeaders_();
  var m = metaAll_();
  if (!m.schemaVersion || Number(m.schemaVersion) < SCHEMA_VERSION) metaSet_('schemaVersion', String(SCHEMA_VERSION));
  if (!m.createdAt) metaSet_('createdAt', nowTaipei());
  if (typeof ensureGuideSheet === 'function') ensureGuideSheet();
}

/** 舊版工作表缺少新欄位時（標題列是新欄位清單的前段），補上缺少的欄位標題，既有資料不動。 */
function migrateHeaders_() {
  var ss = SpreadsheetApp.getActive();
  Object.keys(SCHEMA).forEach(function (name) {
    var cols = SCHEMA[name];
    var sheet = ss.getSheetByName(name);
    if (!sheet) return;
    var width = Math.max(sheet.getLastColumn(), 1);
    var head = sheet.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return String(h).trim(); })
      .filter(function (h) { return h !== ''; });
    if (head.length >= cols.length) return;
    var isPrefix = head.every(function (h, i) { return h === cols[i]; });
    if (!isPrefix) return;
    var missing = cols.slice(head.length);
    sheet.getRange(1, head.length + 1, sheet.getMaxRows(), missing.length).setNumberFormat('@');
    sheet.getRange(1, head.length + 1, 1, missing.length).setValues([missing]);
  });
}

// ---- 單位（班級） ----
function applyPresets(unitId, role) {
  var preset = ROLE_PRESETS[role] || ROLE_PRESETS.homeroom;
  var tagIdByName = {};
  preset.tags.forEach(function (t, i) {
    var row = dbInsert('tags', { unitId: unitId, name: t.name, color: t.color, description: t.description, order: i + 1 });
    tagIdByName[t.name] = row.id;
  });
  preset.templates.forEach(function (t, i) {
    dbInsert('templates', { unitId: unitId, name: t.name, tagId: tagIdByName[t.tagName] || '', content: t.content, order: i + 1 });
  });
  preset.pointItems.forEach(function (p, i) {
    dbInsert('pointItems', { unitId: unitId, label: p.label, points: p.points, order: i + 1 });
  });
}

function createUnit_(name, note, kind, role) {
  var unit = dbInsert('units', {
    name: name, note: note || '', kind: kind, basePoints: 0, archived: false, createdAt: nowTaipei(),
  });
  applyPresets(unit.id, role);
  return unit;
}

function ensureAdminUnit_() {
  var exists = dbAll('units').some(function (u) { return u.kind === 'admin'; });
  if (!exists) createUnit_('業務', '行政業務日誌', 'admin', 'admin');
}

function requireUnit_(id) {
  var u = dbGet('units', id);
  if (!u) throw new Error('找不到這個班級');
  return u;
}

function deleteUnitCascade_(id) {
  ['students', 'tags', 'templates', 'pointItems', 'records'].forEach(function (t) {
    var rows = dbAll(t);
    var kept = rows.filter(function (r) { return r.unitId !== id; });
    if (kept.length !== rows.length) dbReplaceAll(t, kept);
  });
  var todos = dbAll('todos');
  if (todos.some(function (t) { return t.unitId === id; })) {
    dbReplaceAll('todos', todos.map(function (t) {
      if (t.unitId === id) t.unitId = '';
      return t;
    }));
  }
  dbDelete('units', id);
}

// ---- 試算表選單 ----
function onOpen() {
  SpreadsheetApp.getUi().createMenu('教師工作台')
    .addItem('開啟說明', 'showGuide')
    .addToUi();
}

function showGuide() {
  var ss = SpreadsheetApp.getActive();
  var s = ss.getSheetByName('使用說明');
  if (s) ss.setActiveSheet(s);
}

// ---- 使用說明工作表 ----
var GUIDE_LINES = [
  '教師工作台 ' + APP_VERSION,
  APP_CREDIT + '｜授權：' + APP_LICENSE + '（姓名標示－非商業性－相同方式分享）',
  APP_LICENSE_URL,
  '',
  '【第一次安裝】',
  '1. 上方選單「擴充功能」→「Apps Script」。',
  '2. 右上角「部署」→「新增部署作業」→ 類型選「網頁應用程式」。',
  '3. 「執行身分」選「我」，「誰可以存取」選「只有我自己」，按「部署」。',
  '4. 依畫面完成授權（若出現「Google 尚未驗證這個應用程式」，按「進階」→「前往」）。',
  '5. 複製網頁應用程式網址並加入書籤，之後從書籤開啟即可。',
  '',
  '【資料與個資】',
  '• 所有資料都存在這份試算表（你自己的 Google 雲端硬碟），請勿任意共用。',
  '• 請不要手動修改各工作表的第一列欄位名稱；如有異常，可在系統「設定 → 資料健康檢查」修復。',
  '',
  '【更新到新版】',
  '複製新版範本後，在新版系統「設定 → 從舊版匯入」貼上這份試算表的網址即可搬移資料。',
];

function ensureGuideSheet() {
  var ss = SpreadsheetApp.getActive();
  var s = ss.getSheetByName('使用說明');
  if (!s) s = ss.insertSheet('使用說明');
  s.getRange(1, 1, GUIDE_LINES.length, 1).setValues(GUIDE_LINES.map(function (l) { return [l]; }));
  s.setColumnWidth(1, 720);
  return s;
}

// ---- 資料健康檢查 ----
function healthCheck_(fix) {
  var ss = SpreadsheetApp.getActive();
  var issues = [];
  var present = {};
  Object.keys(SCHEMA).forEach(function (name) {
    var cols = SCHEMA[name];
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      if (fix) dbEnsureTable(name);
      issues.push({ table: name, problem: '缺少工作表', fixed: !!fix });
      if (fix) present[name] = true;
      return;
    }
    var width = Math.max(sheet.getLastColumn(), cols.length);
    var head = sheet.getRange(1, 1, 1, width).getValues()[0].map(function (h) { return String(h).trim(); });
    var nonEmpty = head.filter(function (h) { return h !== ''; }).length;
    var same = cols.every(function (c, i) { return head[i] === c; }) && nonEmpty === cols.length;
    if (!same) {
      if (nonEmpty === cols.length) {
        if (fix) sheet.getRange(1, 1, 1, cols.length).setNumberFormat('@').setValues([cols]);
        issues.push({ table: name, problem: '欄位標題不符', fixed: !!fix });
        if (fix) present[name] = true;
      } else {
        issues.push({ table: name, problem: '欄位數量不符（應為 ' + cols.length + ' 欄），需手動處理', fixed: false });
      }
      return;
    }
    present[name] = true;
  });

  if (present._meta && !metaAll_().schemaVersion) {
    if (fix) metaSet_('schemaVersion', String(SCHEMA_VERSION));
    issues.push({ table: '_meta', problem: '缺少版本資訊', fixed: !!fix });
  }

  // 孤兒資料（只回報，不修改）
  var unitIds = {}, studentIds = {};
  if (present.units) dbAll('units').forEach(function (u) { unitIds[u.id] = 1; });
  if (present.students) dbAll('students').forEach(function (s) { studentIds[s.id] = 1; });
  if (present.units) {
    ['students', 'tags', 'templates', 'pointItems', 'records'].forEach(function (t) {
      if (!present[t]) return;
      var n = dbAll(t).filter(function (r) { return !unitIds[r.unitId]; }).length;
      if (n) issues.push({ table: t, problem: n + ' 筆資料的班級不存在', fixed: false });
    });
  }
  if (present.records && present.students) {
    var n2 = dbAll('records').filter(function (r) {
      return splitIds(r.studentIds).some(function (id) { return !studentIds[id]; });
    }).length;
    if (n2) issues.push({ table: 'records', problem: n2 + ' 筆紀錄包含不存在的學生', fixed: false });
  }
  return { ok: issues.every(function (i) { return i.fixed; }), issues: issues };
}

// ---- 備份與舊版匯入 ----
function backupName_() {
  return '教師工作台備份_' + Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyyMMdd-HHmm');
}

function backup_() {
  var name = backupName_();
  var copy = SpreadsheetApp.getActive().copy(name);
  return { url: copy.getUrl(), name: name };
}

function importFrom_(url) {
  url = String(url || '').trim();
  if (!url) throw new Error('請貼上舊版試算表的網址');
  var me = SpreadsheetApp.getActive();
  if (url.indexOf(me.getId()) >= 0) throw new Error('這是目前這份試算表，請貼上舊版的網址');
  var src;
  try {
    src = SpreadsheetApp.openByUrl(url);
  } catch (e) {
    throw new Error('找不到這份試算表，或你沒有開啟權限');
  }
  var metaSheet = src.getSheetByName('_meta');
  if (!metaSheet) throw new Error('這不是教師工作台的試算表（缺少 _meta 工作表）');
  var meta = {};
  readSheetObjects_(metaSheet, SCHEMA._meta).forEach(function (r) { meta[r.key] = r.value; });
  var srcVersion = Number(meta.schemaVersion);
  if (!(srcVersion >= 1 && srcVersion <= SCHEMA_VERSION)) {
    throw new Error('不支援的資料版本：' + (meta.schemaVersion || '未知') + '（目前支援 ' + SCHEMA_VERSION + '）');
  }
  var b = backup_();
  var imported = {}, skipped = [];
  Object.keys(SCHEMA).forEach(function (name) {
    if (name === '_meta') return;
    var sheet = src.getSheetByName(name);
    if (!sheet) { skipped.push(name); return; }
    var rows = readSheetObjects_(sheet, SCHEMA[name]);
    dbReplaceAll(name, rows);
    imported[name] = rows.length;
  });
  ['role', 'displayName', 'school'].forEach(function (k) {
    if (meta[k] !== undefined && meta[k] !== '') metaSet_(k, meta[k]);
  });
  return { backupName: b.name, backupUrl: b.url, imported: imported, skipped: skipped };
}
