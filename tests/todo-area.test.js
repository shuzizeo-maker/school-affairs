'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv, FakeSpreadsheet } = require('./helpers/gas-env');

const TODAY = '2026-11-26'; // 週四；本週為 11/23（一）～11/29（日）
function setup() {
  const env = createGasEnv({ today: TODAY });
  env.ctx.api_bootstrap();
  env.ctx.api_setupProfile({ displayName: '王老師', role: 'homeroom' });
  return env;
}

// ---- v1 → v2 升級 ----
test('bootstrap upgrades a v1 todos sheet by appending the area column', () => {
  const { ctx, ss } = createGasEnv({ today: TODAY });
  const v1 = ['id', 'title', 'content', 'dueDate', 'dueTime', 'priority', 'category', 'unitId', 'done', 'doneAt', 'createdAt'];
  const meta = ss.insertSheet('_meta');
  meta.rows = [['key', 'value'], ['schemaVersion', '1'], ['role', 'homeroom'], ['displayName', '王']];
  const sh = ss.insertSheet('todos');
  sh.colFormats = Object.fromEntries(v1.map((_, i) => [i, '@']));
  sh.rows = [v1, ['t1', '舊記事', '', '2026-11-26', '', 'normal', '班務', '', false, '', '2026-11-01 08:00']];
  ctx.api_bootstrap();
  assert.equal(sh.rows[0].length, 13);
  assert.equal(sh.rows[0][11], 'area');
  assert.equal(sh.rows[0][12], 'attachments');
  const [t] = ctx.api_listTodos({ done: false });
  assert.equal(t.area, 'work');
  assert.equal(t.category, '班務');
  assert.equal(ctx.metaAll_().schemaVersion, '3');
  assert.equal(ctx.api_healthCheck(false).ok, true);
});

// ---- 分類規則 ----
test('saveTodo defaults to work and keeps work sub-category', () => {
  const { ctx } = setup();
  const t = ctx.api_saveTodo({ title: '交成績', dueDate: TODAY, category: '教學' });
  assert.equal(t.area, 'work');
  assert.equal(t.category, '教學');
});

test('personal todos drop sub-category and class link', () => {
  const { ctx } = setup();
  const u = ctx.api_createUnit({ name: '703' });
  const t = ctx.api_saveTodo({ title: '看牙醫', dueDate: TODAY, area: 'personal', category: '教學', unitId: u.id });
  assert.equal(t.area, 'personal');
  assert.equal(t.category, '');
  assert.equal(t.unitId, '');
});

test('unknown area is rejected', () => {
  const { ctx } = setup();
  assert.throws(() => ctx.api_saveTodo({ title: 'x', dueDate: TODAY, area: 'fun' }), /分類/);
});

test('listTodos filters by area', () => {
  const { ctx } = setup();
  ctx.api_saveTodo({ title: '工作', dueDate: TODAY });
  ctx.api_saveTodo({ title: '個人', dueDate: TODAY, area: 'personal' });
  const titles = (f) => ctx.api_listTodos(Object.assign({ done: false }, f)).map((t) => t.title).join(',');
  assert.equal(titles({ area: 'personal' }), '個人');
  assert.equal(titles({ area: 'work' }), '工作');
  assert.equal(titles({}).split(',').length, 2);
});

test('home items carry area; follow-ups count as work', () => {
  const { ctx, plain } = setup();
  ctx.api_saveTodo({ title: '繳費', dueDate: TODAY, area: 'personal' });
  const { unit } = ctx.api_importRoster({ unitId: null, name: '703', csvText: '1,甲' });
  const s = ctx.api_listStudents(unit.id, false)[0];
  ctx.api_saveRecord({ unitId: unit.id, date: TODAY, targetType: 'student', studentIds: [s.id], status: 'followup',
    followUpDate: TODAY, tagId: ctx.api_listTags(unit.id)[0].id, title: '追蹤' });
  const h = plain(ctx.api_getHome());
  const byTitle = Object.fromEntries(h.todayItems.map((i) => [i.title, i.area]));
  assert.deepEqual(byTitle, { 繳費: 'personal', 追蹤: 'work' });
});

// ---- 每週完成率 ----
test('weekStart is Monday', () => {
  const { ctx } = createGasEnv();
  assert.equal(ctx.weekStart('2026-11-26'), '2026-11-23');
  assert.equal(ctx.weekStart('2026-11-23'), '2026-11-23');
  assert.equal(ctx.weekStart('2026-11-29'), '2026-11-23');
  assert.equal(ctx.weekStart('2026-11-30'), '2026-11-30');
});

test('weekly completion counts tasks due each week, split by area', () => {
  const { ctx, plain } = createGasEnv();
  const todos = [
    { dueDate: '2026-11-23', area: 'work', done: true, doneAt: '2026-11-22 20:00' },   // 準時
    { dueDate: '2026-11-25', area: 'work', done: true, doneAt: '2026-11-26 08:00' },   // 逾期才完成
    { dueDate: '2026-11-29', area: 'work', done: false, doneAt: '' },
    { dueDate: '2026-11-27', area: 'personal', done: true, doneAt: '2026-11-27 10:00' },
    { dueDate: '2026-11-18', area: '', done: false, doneAt: '' },                      // 上週，空白視為工作
    { dueDate: '2026-11-30', area: 'work', done: false, doneAt: '' },                  // 下週，不計
  ];
  const w = plain(ctx.buildWeeklyCompletion({ todos, today: '2026-11-26', weeks: 2 }));
  assert.equal(w.length, 2);
  assert.deepEqual(w[1], {
    weekStart: '2026-11-23', weekEnd: '2026-11-29',
    work: { due: 3, done: 2, onTime: 1, rate: 67 },
    personal: { due: 1, done: 1, onTime: 1, rate: 100 },
    all: { due: 4, done: 3, onTime: 2, rate: 75 },
  });
  assert.deepEqual(w[0].work, { due: 1, done: 0, onTime: 0, rate: 0 });
  assert.equal(w[0].personal.rate, null);
});

test('api_getTodoWeekly returns 8 weeks ending this week', () => {
  const { ctx, plain } = setup();
  ctx.api_saveTodo({ title: 'a', dueDate: TODAY, area: 'personal' });
  const w = plain(ctx.api_getTodoWeekly());
  assert.equal(w.length, 8);
  assert.equal(w[7].weekStart, '2026-11-23');
  assert.equal(w[0].weekStart, '2026-10-05');
  assert.equal(w[7].personal.due, 1);
});

// ---- 舊版匯入 ----
test('import accepts a v1 spreadsheet and fills area as work', () => {
  const src = createGasEnv({ today: TODAY });
  src.ctx.api_bootstrap();
  src.ctx.api_setupProfile({ displayName: '舊', role: 'homeroom' });
  src.ctx.api_saveTodo({ title: '舊記事', dueDate: TODAY });
  // 把來源改成 v1：刪掉 area 欄、版本改 1
  const sh = src.ss.getSheetByName('todos');
  sh.rows = sh.rows.map((l) => l.slice(0, 11));
  src.ctx.metaSet_('schemaVersion', '1');
  const dst = setup();
  dst.addSpreadsheet('old', src.ss);
  dst.ctx.api_importFromSpreadsheet('https://x/old');
  const [t] = dst.ctx.api_listTodos({ done: false });
  assert.equal(t.title, '舊記事');
  assert.equal(t.area, 'work');
  assert.equal(dst.ctx.metaAll_().schemaVersion, '3');
});

test('home includes this week completion', () => {
  const { ctx, plain } = setup();
  const a = ctx.api_saveTodo({ title: 'a', dueDate: TODAY });
  ctx.api_saveTodo({ title: 'b', dueDate: TODAY });
  ctx.api_setTodoDone(a.id, true);
  const h = plain(ctx.api_getHome());
  assert.equal(h.week.weekStart, '2026-11-23');
  assert.deepEqual(h.week.work, { due: 2, done: 1, onTime: 1, rate: 50 });
});
