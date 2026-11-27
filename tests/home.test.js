'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv } = require('./helpers/gas-env');

function setup() {
  const env = createGasEnv({ today: '2026-11-26' });
  const { ctx } = env;
  ctx.api_bootstrap();
  ctx.api_setupProfile({ displayName: '王老師', role: 'homeroom' });
  return env;
}
function classWithFollowup(ctx, name, followUpDate) {
  const { unit } = ctx.api_importRoster({ unitId: null, name, csvText: '1,甲' });
  const s = ctx.api_listStudents(unit.id, false)[0];
  const tag = ctx.api_listTags(unit.id)[0];
  const r = ctx.api_saveRecord({ unitId: unit.id, date: '2026-11-20', targetType: 'student', studentIds: [s.id],
    status: 'followup', followUpDate, tagId: tag.id, title: name + '追蹤' });
  return { unit, s, r };
}

test('saveTodo validates title and dueDate, defaults priority normal', () => {
  const { ctx } = setup();
  assert.throws(() => ctx.api_saveTodo({ title: '', dueDate: '2026-11-26' }), /標題/);
  assert.throws(() => ctx.api_saveTodo({ title: 'x', dueDate: '' }), /日期/);
  assert.throws(() => ctx.api_saveTodo({ title: 'x', dueDate: '2026-11-26', dueTime: '25:00' }), /時間/);
  const t = ctx.api_saveTodo({ title: '交段考成績', dueDate: '2026-11-26' });
  assert.equal(t.priority, 'normal');
  assert.equal(t.done, false);
  assert.equal(t.createdAt, '2026-11-26 09:30');
});

test('editing todo keeps done state and createdAt', () => {
  const { ctx } = setup();
  const t = ctx.api_saveTodo({ title: 'A', dueDate: '2026-11-26', priority: 'urgent', category: '行政' });
  const t2 = ctx.api_saveTodo({ id: t.id, title: 'A2', dueDate: '2026-11-27', priority: 'important' });
  assert.equal(t2.title, 'A2');
  assert.equal(t2.priority, 'important');
  assert.equal(t2.createdAt, t.createdAt);
});

test('home merges todos and followups across all units', () => {
  const { ctx, plain } = setup();
  classWithFollowup(ctx, '703', '2026-11-26');
  classWithFollowup(ctx, '704', '2026-11-28');
  ctx.api_saveTodo({ title: '急件', dueDate: '2026-11-26', priority: 'urgent' });
  ctx.api_saveTodo({ title: '逾期', dueDate: '2026-11-20', priority: 'normal' });
  const h = plain(ctx.api_getHome());
  assert.equal(h.today, '2026-11-26');
  assert.deepEqual(h.todayItems.map((i) => i.title), ['急件', '703追蹤']);
  assert.deepEqual(h.overdue.map((i) => i.title), ['逾期']);
  assert.equal(h.upcoming[0].items[0].unitName, '704');
  assert.deepEqual(h.counts, { overdue: 1, today: 2, todayUrgent: 1, upcoming: 1 });
});

test('followup in archived unit still shown with unit name', () => {
  const { ctx, plain } = setup();
  const { unit } = classWithFollowup(ctx, '舊班', '2026-11-26');
  ctx.api_archiveUnit(unit.id, true);
  const h = plain(ctx.api_getHome());
  assert.equal(h.todayItems[0].unitName, '舊班');
  assert.deepEqual(h.todayItems[0].studentNames, ['甲']);
});

test('setTodoDone moves todo out of home and into done list', () => {
  const { ctx } = setup();
  const t = ctx.api_saveTodo({ title: 'A', dueDate: '2026-11-26' });
  const done = ctx.api_setTodoDone(t.id, true);
  assert.equal(done.done, true);
  assert.equal(done.doneAt, '2026-11-26 09:30');
  assert.equal(ctx.api_getHome().todayItems.length, 0);
  assert.equal(ctx.api_listTodos({ done: false }).length, 0);
  assert.equal(ctx.api_listTodos({ done: true })[0].id, t.id);
});

test('undone restores', () => {
  const { ctx } = setup();
  const t = ctx.api_saveTodo({ title: 'A', dueDate: '2026-11-26' });
  ctx.api_setTodoDone(t.id, true);
  const back = ctx.api_setTodoDone(t.id, false);
  assert.equal(back.done, false);
  assert.equal(back.doneAt, '');
  assert.equal(ctx.api_getHome().todayItems.length, 1);
});

test('open todos list in reminder order including far future', () => {
  const { ctx } = setup();
  ctx.api_saveTodo({ title: 'far', dueDate: '2027-03-01', priority: 'urgent' });
  ctx.api_saveTodo({ title: 'n', dueDate: '2026-11-26' });
  ctx.api_saveTodo({ title: 'u', dueDate: '2026-11-26', priority: 'urgent' });
  assert.equal(ctx.api_listTodos({ done: false }).map((t) => t.title).join(','), 'u,n,far');
});

test('done list filtered by doneAt range, category and priority, newest first', () => {
  const { ctx, ss } = setup();
  const a = ctx.api_saveTodo({ title: 'A', dueDate: '2026-11-01', category: '教學', priority: 'urgent' });
  const b = ctx.api_saveTodo({ title: 'B', dueDate: '2026-11-01', category: '行政' });
  ctx.api_setTodoDone(a.id, true);
  ctx.api_setTodoDone(b.id, true);
  // 把 A 的完成時間改到 11/10
  ctx.dbUpdate('todos', a.id, { doneAt: '2026-11-10 08:00' });
  const q = (f) => ctx.api_listTodos(Object.assign({ done: true }, f)).map((t) => t.title).join(',');
  assert.equal(q({}), 'B,A');
  assert.equal(q({ from: '2026-11-01', to: '2026-11-15' }), 'A');
  assert.equal(q({ category: '行政' }), 'B');
  assert.equal(q({ priority: 'urgent' }), 'A');
});

test('deleteTodo removes it', () => {
  const { ctx } = setup();
  const t = ctx.api_saveTodo({ title: 'A', dueDate: '2026-11-26' });
  ctx.api_deleteTodo(t.id);
  assert.equal(ctx.dbAll('todos').length, 0);
});
