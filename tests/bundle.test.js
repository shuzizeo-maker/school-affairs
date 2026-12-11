'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { createGasEnv } = require('./helpers/gas-env');

const ROOT = path.join(__dirname, '..');
const os = require('os');
const DIST = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-bundle-'));
const build = () => execFileSync(process.execPath, [path.join(ROOT, 'dev', 'build-gas.js')], { env: Object.assign({}, process.env, { TW_GAS_OUT: DIST }) });

test('build-gas produces exactly Code.gs, index.html and appsscript.json', () => {
  build();
  assert.deepEqual(fs.readdirSync(DIST).sort(), ['Code.gs', 'appsscript.json', 'index.html']);
  const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  assert.ok(!html.includes('<?'), 'no template tags left');
  for (const marker of ['App.pages.home', 'App.pages.roster', 'decodeCsvBytes', '.main-nav']) assert.ok(html.includes(marker), marker);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(DIST, 'appsscript.json'), 'utf8')),
    JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'appsscript.json'), 'utf8')));
});

test('bundled Code.gs runs the whole backend on its own', () => {
  build();
  const { ctx } = createGasEnv({ today: '2026-11-26', files: [path.join(DIST, 'Code.gs')] });
  ctx.api_bootstrap();
  ctx.api_setupProfile({ displayName: '王老師', role: 'homeroom' });
  const { unit } = ctx.api_importRoster({ unitId: null, name: '703', csvText: '1,甲\n2,乙' });
  ctx.api_saveTodo({ title: '交成績', dueDate: '2026-11-26', priority: 'urgent' });
  assert.equal(ctx.api_listStudents(unit.id, false).length, 2);
  assert.equal(ctx.api_getHome().todayItems.length, 1);
  assert.equal(typeof ctx.doGet, 'function');
  assert.equal(typeof ctx.onOpen, 'function');
});
