'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { createGasEnv } = require('./helpers/gas-env');

const ROOT = path.join(__dirname, '..');
const CREDIT = '原創：萬城多學與AI協作';
const LICENSE = 'CC BY-NC-SA 4.0';

test('version is v1.8.0 everywhere', () => {
  const { ctx } = createGasEnv();
  assert.equal(ctx.APP_VERSION, 'v1.8.0');
  assert.equal(require('../package.json').version, '1.8.0');
});

test('bootstrap returns credit and license for the app footer', () => {
  const { ctx, plain } = createGasEnv();
  const b = plain(ctx.api_bootstrap());
  assert.equal(b.appVersion, 'v1.8.0');
  assert.equal(b.credit, CREDIT);
  assert.equal(b.license, LICENSE);
});

test('guide sheet shows version, credit and license', () => {
  const { ctx, ss } = createGasEnv();
  ctx.api_bootstrap();
  const text = ss.getSheetByName('使用說明').rows.flat().join('\n');
  for (const s of ['v1.8.0', CREDIT, LICENSE]) assert.ok(text.includes(s), s);
});

test('bundle header and LICENSE file carry the license', () => {
  const out = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tw-credits-'));
  execFileSync(process.execPath, [path.join(ROOT, 'dev', 'build-gas.js')], { env: Object.assign({}, process.env, { TW_GAS_OUT: out }) });
  const head = fs.readFileSync(path.join(out, 'Code.gs'), 'utf8').slice(0, 400);
  for (const s of ['v1.8.0', CREDIT, LICENSE]) assert.ok(head.includes(s), s);
  const lic = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
  assert.ok(lic.includes(LICENSE) && lic.includes('萬城多學') && lic.includes('creativecommons.org/licenses/by-nc-sa/4.0'));
});
