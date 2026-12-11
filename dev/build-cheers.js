'use strict';
/** 由 dev/cheers.txt 產生 src/cheer_lib.html 的句子資料區塊。用法：node dev/build-cheers.js */
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'cheers.txt'), 'utf8');
const rows = src.split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => {
  const [t, w] = l.split('｜');
  return { t: t.trim(), w: w.trim() };
});
const lib = path.join(__dirname, '..', 'src', 'cheer_lib.html');
const html = fs.readFileSync(lib, 'utf8');
const data = 'var CHEERS = [\n' + rows.map((r) => '  ' + JSON.stringify(r)).join(',\n') + '\n];';
const out = html.replace(/\/\*<CHEERS>\*\/[\s\S]*?\/\*<\/CHEERS>\*\//, '/*<CHEERS>*/\n' + data + '\n/*</CHEERS>*/');
fs.writeFileSync(lib, out);
console.log('cheers: ' + rows.length);
