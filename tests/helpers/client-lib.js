'use strict';
// 載入前端共用純函式（src/client_lib.html 的 <script> 內容）到 vm，供 Node 測試。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadClientLib(file = 'client_lib.html') {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'src', file), 'utf8');
  const code = html.replace(/<\/?script[^>]*>/g, '');
  const ctx = { TextDecoder, Uint8Array, console, Intl, Date };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx;
}

module.exports = { loadClientLib };
