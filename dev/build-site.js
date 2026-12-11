'use strict';
/**
 * 建置教學網站 site/（部署到 Netlify 或 GitHub Pages 的靜態檔）：
 *   site/code/      安裝頁「複製」按鈕讀取的 3 個程式檔
 *   site/demo/      試玩版：真正的系統畫面＋在瀏覽器裡執行的後端（假資料，不連 Google）
 * 用法：node dev/build-site.js
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const DIST = path.join(ROOT, 'dist', 'gas');

execFileSync(process.execPath, [path.join(__dirname, 'build-gas.js')]);

// ---- 安裝頁用的程式檔 ----
const CODE = path.join(SITE, 'code');
fs.mkdirSync(CODE, { recursive: true });
fs.copyFileSync(path.join(DIST, 'Code.gs'), path.join(CODE, 'Code.gs.txt'));
fs.copyFileSync(path.join(DIST, 'index.html'), path.join(CODE, 'index.html.txt'));
fs.copyFileSync(path.join(DIST, 'appsscript.json'), path.join(CODE, 'appsscript.json'));

// ---- 試玩版 ----
const scriptSafe = (s) => s.replace(/<\/script/gi, '<\\/script');
const codeGs = fs.readFileSync(path.join(DIST, 'Code.gs'), 'utf8')
  .replace(/(var APP_LOGO_URL = ')[^']*(')/, '$1../school-logo-192.png$2');
const apiNames = Array.from(new Set((codeGs.match(/^function (api_\w+)\s*\(/gm) || []).map((m) => m.slice(9).replace(/\s*\($/, ''))));
const exported = apiNames.concat(['todayTaipei', 'addDays']);
const fakeSheets = fs.readFileSync(path.join(ROOT, 'tests', 'helpers', 'fake-sheets.js'), 'utf8');
const runtime = fs.readFileSync(path.join(__dirname, 'demo-runtime.js'), 'utf8');

const backend =
  '(function () {\n' +
  '  var G = window.__DEMO_GLOBALS;\n' +
  '  window.__GAS = (function (SpreadsheetApp, Utilities, LockService, Session, DocumentApp, DriveApp, MimeType, ScriptApp, UrlFetchApp, HtmlService, CalendarApp) {\n' +
  codeGs + '\n' +
  '    return {' + exported.map((n) => n + ': ' + n).join(', ') + '};\n' +
  '  })(G.SpreadsheetApp, G.Utilities, G.LockService, G.Session, G.DocumentApp, G.DriveApp, G.MimeType, G.ScriptApp, G.UrlFetchApp, G.HtmlService, G.CalendarApp);\n' +
  '})();\n';

const [runtimeHead, runtimeTail] = runtime.split('/*__BACKEND__*/');
const injectHead =
  '<script>\n' + scriptSafe(fakeSheets) + '\n</script>\n' +
  '<script>\n' + scriptSafe(runtimeHead) + '\n</script>\n' +
  '<script>\n' + scriptSafe(backend) + '\n</script>\n' +
  '<script>\n' + scriptSafe(runtimeTail) + '\n</script>\n' +
  '<style>\n' +
  '.demo-banner { background: #1B2624; color: #E6EEEC; font-size: 13.5px; padding: 8px max(16px, env(safe-area-inset-left, 0px)); display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; }\n' +
  '.demo-banner strong { color: #7FE0CC; }\n' +
  '.demo-banner a { color: #E6EEEC; }\n' +
  '.demo-banner nav { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-left: auto; }\n' +
  '.demo-banner nav a[aria-current] { color: #7FE0CC; font-weight: 700; text-decoration: none; }\n' +
  '</style>\n';

const banner =
  '<div class="demo-banner" role="note"><span><strong>試玩版</strong>　資料只存在這個分頁，重新整理就會還原；匯出與備份需安裝正式版。</span>' +
  '<nav aria-label="切換試玩身分"><a href="?role=homeroom" data-role="homeroom">導師</a><a href="?role=subject" data-role="subject">科任</a>' +
  '<a href="?role=admin" data-role="admin">行政</a><a href="?role=new" data-role="new">從頭設定</a><a href="../">回教學網站</a></nav></div>';

let html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
html = html.replace('<base target="_top">', '').replace('<head>', '<head>\n' + injectHead).replace('<body>', '<body>\n' + banner);
fs.mkdirSync(path.join(SITE, 'demo'), { recursive: true });
fs.writeFileSync(path.join(SITE, 'demo', 'index.html'), html);
console.log('built site: code/ and demo/ (' + apiNames.length + ' api functions)');
