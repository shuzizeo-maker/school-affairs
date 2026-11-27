'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv } = require('./helpers/gas-env');

test('insert then all returns same object', () => {
  const { ctx, plain } = createGasEnv();
  const t = ctx.dbInsert('todos', { title: '交成績', dueDate: '2026-11-26', priority: 'urgent', done: false });
  assert.ok(t.id);
  const all = plain(ctx.dbAll('todos'));
  assert.equal(all.length, 1);
  assert.equal(all[0].id, t.id);
  assert.equal(all[0].title, '交成績');
  assert.equal(all[0].priority, 'urgent');
  assert.equal(all[0].done, false);
  assert.equal(all[0].content, '');
});

test('update merges patch', () => {
  const { ctx, plain } = createGasEnv();
  const t = ctx.dbInsert('todos', { title: 'A', dueDate: '2026-11-26', priority: 'normal' });
  ctx.dbUpdate('todos', t.id, { priority: 'important', done: true });
  const [row] = plain(ctx.dbAll('todos'));
  assert.equal(row.title, 'A');
  assert.equal(row.priority, 'important');
  assert.equal(row.done, true);
});

test('delete removes row', () => {
  const { ctx } = createGasEnv();
  const a = ctx.dbInsert('todos', { title: 'A' });
  ctx.dbInsert('todos', { title: 'B' });
  ctx.dbDelete('todos', a.id);
  const all = ctx.dbAll('todos');
  assert.equal(all.length, 1);
  assert.equal(all[0].title, 'B');
});

test('dates stay yyyy-MM-dd after round trip', () => {
  const { ctx, ss } = createGasEnv();
  ctx.dbInsert('todos', { title: 'A', dueDate: '2026-11-26' });
  assert.equal(ctx.dbAll('todos')[0].dueDate, '2026-11-26');
  // 直接被試算表轉成 Date 的值（台北 11/26 00:00 = UTC 11/25 16:00）也要讀回同一天
  const sheet = ss.getSheetByName('todos');
  const col = ctx.SCHEMA.todos.indexOf('dueDate');
  sheet.rows[1][col] = new Date('2026-11-25T16:00:00Z');
  assert.equal(ctx.dbAll('todos')[0].dueDate, '2026-11-26');
});

test('numbers and booleans are coerced on read', () => {
  const { ctx, ss } = createGasEnv();
  ctx.dbInsert('students', { unitId: 'u1', seat: 3, name: '王小明', archived: false });
  const sheet = ss.getSheetByName('students');
  sheet.rows[1][ctx.SCHEMA.students.indexOf('seat')] = '3';
  sheet.rows[1][ctx.SCHEMA.students.indexOf('archived')] = 'TRUE';
  const [s] = ctx.dbAll('students');
  assert.equal(s.seat, 3);
  assert.equal(s.archived, true);
});

test('dbUpdate unknown id throws 找不到資料', () => {
  const { ctx } = createGasEnv();
  assert.throws(() => ctx.dbUpdate('todos', 'nope', { title: 'x' }), /找不到資料/);
});

test('replaceAll swaps all rows', () => {
  const { ctx, plain } = createGasEnv();
  ctx.dbInsert('todos', { title: 'old' });
  ctx.dbReplaceAll('todos', [{ id: 'n1', title: 'new1' }, { id: 'n2', title: 'new2' }]);
  assert.deepEqual(plain(ctx.dbAll('todos').map((t) => t.title)), ['new1', 'new2']);
  ctx.dbInsert('todos', { title: 'after' });
  assert.equal(ctx.dbAll('todos').length, 3);
});

test('writes beyond the initial 1000-row grid grow the sheet', () => {
  const { ctx } = createGasEnv();
  ctx.dbInsertMany('todos', Array.from({ length: 1200 }, (_, i) => ({ title: 't' + i, dueDate: '2026-11-26' })));
  ctx.dbInsert('todos', { title: 'one more', dueDate: '2026-11-26' });
  assert.equal(ctx.dbAll('todos').length, 1201);
  ctx.dbReplaceAll('todos', Array.from({ length: 1500 }, (_, i) => ({ id: 'x' + i, title: 'r' + i })));
  assert.equal(ctx.dbAll('todos').length, 1500);
});

test('manifest requests full drive scope for DriveApp export and backup', () => {
  const m = require('../src/appsscript.json');
  assert.ok(m.oauthScopes.includes('https://www.googleapis.com/auth/drive'));
});
