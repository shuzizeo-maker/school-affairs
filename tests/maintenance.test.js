'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv, FakeSpreadsheet } = require('./helpers/gas-env');

function setup(role = 'homeroom') {
  const env = createGasEnv({ today: '2026-11-26' });
  env.ctx.api_bootstrap();
  env.ctx.api_setupProfile({ displayName: '王老師', school: '測試國中', role });
  return env;
}

test('initSchema creates 使用說明 sheet with version', () => {
  const { ss } = setup();
  const g = ss.getSheetByName('使用說明');
  assert.ok(g);
  assert.ok(g.rows.flat().some((v) => String(v).includes('v1.8.0')));
});

test('healthCheck on fresh data reports ok', () => {
  const { ctx, plain } = setup();
  const r = plain(ctx.api_healthCheck(false));
  assert.equal(r.ok, true);
  assert.deepEqual(r.issues, []);
});

test('healthCheck reports missing table and fixes it', () => {
  const { ctx, ss, plain } = setup();
  ss.deleteSheet(ss.getSheetByName('todos'));
  const r = plain(ctx.api_healthCheck(false));
  assert.equal(r.ok, false);
  assert.deepEqual(r.issues[0], { table: 'todos', problem: '缺少工作表', fixed: false });
  assert.equal(ss.getSheetByName('todos'), null, 'check-only must not create');
  const f = plain(ctx.api_healthCheck(true));
  assert.equal(f.issues[0].fixed, true);
  assert.ok(ss.getSheetByName('todos'));
  assert.equal(ctx.api_healthCheck(false).ok, true);
});

test('healthCheck renames wrong header', () => {
  const { ctx, ss, plain } = setup();
  ss.getSheetByName('todos').rows[0][1] = '標題';
  const r = plain(ctx.api_healthCheck(true));
  assert.equal(r.issues[0].problem, '欄位標題不符');
  assert.equal(r.issues[0].fixed, true);
  assert.equal(ss.getSheetByName('todos').rows[0][1], 'title');
});

test('header with wrong column count needs manual fix', () => {
  const { ctx, ss, plain } = setup();
  ss.getSheetByName('todos').rows[0].push('多出來');
  const r = plain(ctx.api_healthCheck(true));
  assert.equal(r.issues[0].fixed, false);
  assert.match(r.issues[0].problem, /手動/);
});

test('orphan record reported', () => {
  const { ctx, plain } = setup();
  ctx.dbInsert('records', { unitId: 'ghost', date: '2026-11-26', title: 'x', studentIds: 'nobody' });
  const r = plain(ctx.api_healthCheck(true));
  assert.equal(r.ok, false);
  assert.ok(r.issues.some((i) => i.table === 'records' && /班級不存在/.test(i.problem) && !i.fixed));
});

function sourceSpreadsheet() {
  const src = setup('subject');
  const { unit } = src.ctx.api_importRoster({ unitId: null, name: '801', csvText: '1,甲\n2,乙' });
  src.ctx.api_saveTodo({ title: '舊記事', dueDate: '2026-11-30' });
  return src;
}

test('import copies tables and makes backup first', () => {
  const src = sourceSpreadsheet();
  const dst = setup('homeroom');
  dst.ctx.api_saveTodo({ title: '會被取代', dueDate: '2026-11-30' });
  dst.addSpreadsheet('old-sheet', src.ss);
  const r = dst.plain(dst.ctx.api_importFromSpreadsheet('https://docs.google.com/spreadsheets/d/old-sheet/edit'));
  assert.match(r.backupName, /^教師工作台備份_20261126-0930$/);
  const backup = FakeSpreadsheet.copies[0];
  assert.ok(backup.getSheetByName('todos').rows.flat().includes('會被取代'));
  assert.equal(r.imported.students, 2);
  assert.equal(r.imported.todos, 1);
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(dst.plain(dst.ctx.api_listTodos({ done: false }).map((t) => t.title)), ['舊記事']);
  assert.equal(dst.plain(dst.ctx.api_bootstrap()).profile.role, 'subject');
  assert.equal(dst.ctx.api_listUnits(false)[0].name, '801');
});

test('import with missing source table skips it and succeeds', () => {
  const src = sourceSpreadsheet();
  src.ss.deleteSheet(src.ss.getSheetByName('pointItems'));
  const dst = setup();
  dst.addSpreadsheet('old-sheet', src.ss);
  const r = dst.plain(dst.ctx.api_importFromSpreadsheet('https://x/old-sheet'));
  assert.deepEqual(r.skipped, ['pointItems']);
  assert.equal(r.imported.students, 2);
});

test('import maps columns by header name', () => {
  const src = sourceSpreadsheet();
  const sh = src.ss.getSheetByName('todos');
  sh.rows = sh.rows.map((l) => [l[1], l[0]].concat(l.slice(2))); // 交換 id 與 title 欄
  const dst = setup();
  dst.addSpreadsheet('old-sheet', src.ss);
  dst.ctx.api_importFromSpreadsheet('https://x/old-sheet');
  assert.equal(dst.ctx.dbAll('todos')[0].title, '舊記事');
});

test('import rejects unknown schemaVersion', () => {
  const src = sourceSpreadsheet();
  src.ctx.metaSet_('schemaVersion', '9');
  const dst = setup();
  dst.addSpreadsheet('old-sheet', src.ss);
  assert.throws(() => dst.ctx.api_importFromSpreadsheet('https://x/old-sheet'), /版本/);
  assert.equal(FakeSpreadsheet.copies.length, 0, 'no backup when rejected');
});

test('import rejects non-workbench spreadsheet and bad url', () => {
  const dst = setup();
  dst.addSpreadsheet('random', new FakeSpreadsheet('隨便'));
  assert.throws(() => dst.ctx.api_importFromSpreadsheet('https://x/random'), /不是教師工作台/);
  assert.throws(() => dst.ctx.api_importFromSpreadsheet('https://x/none'), /找不到/);
  assert.throws(() => dst.ctx.api_importFromSpreadsheet(dst.ss.getUrl()), /目前這份/);
});

test('backup copies spreadsheet', () => {
  const { ctx, plain } = setup();
  const r = plain(ctx.api_backup());
  assert.equal(r.name, '教師工作台備份_20261126-0930');
  assert.ok(r.url);
});
