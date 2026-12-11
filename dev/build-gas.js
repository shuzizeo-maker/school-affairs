'use strict';
/**
 * 把 src/ 打包成貼進 Apps Script 編輯器用的 3 個檔案：
 *   dist/gas/Code.gs         所有 .gs 依序合併
 *   dist/gas/index.html      已展開 include() 的完整網頁
 *   dist/gas/appsscript.json 權限與網頁應用程式設定
 * 用法：node dev/build-gas.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
// 可用環境變數 TW_GAS_OUT 指定輸出資料夾（測試平行執行時避免互相覆蓋）
const OUT = process.env.TW_GAS_OUT || path.join(ROOT, 'dist', 'gas');
const GS_ORDER = ['Db', 'Logic', 'Setup', 'Export', 'Code'];

const setup = fs.readFileSync(path.join(SRC, 'Setup.gs'), 'utf8');
const pick = (k) => (setup.match(new RegExp(k + " = '([^']+)'")) || [])[1] || '';
const version = pick('APP_VERSION');

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const gs = GS_ORDER.map((n) => '// ==================== ' + n + '.gs ====================\n' +
  fs.readFileSync(path.join(SRC, n + '.gs'), 'utf8')).join('\n\n');
fs.writeFileSync(path.join(OUT, 'Code.gs'),
  '/**\n * 教師工作台 ' + version + '（單檔版，由 dev/build-gas.js 產生，請勿手動修改）\n * ' + pick('APP_CREDIT') +
  '\n * 授權：' + pick('APP_LICENSE') + '（姓名標示－非商業性－相同方式分享）' + pick('APP_LICENSE_URL') + '\n */\n\n' + gs);

const include = (n) => fs.readFileSync(path.join(SRC, n + '.html'), 'utf8');
const html = include('index').replace(/<\?!=\s*include\('([\w-]+)'\);?\s*\?>/g, (_, n) => include(n));
fs.writeFileSync(path.join(OUT, 'index.html'), html);

fs.copyFileSync(path.join(SRC, 'appsscript.json'), path.join(OUT, 'appsscript.json'));
console.log('built ' + OUT);
