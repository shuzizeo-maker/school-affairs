'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv } = require('./helpers/gas-env');

const TODAY = '2026-11-26';
function env() { return createGasEnv({ today: TODAY }); }
const units = [{ id: 'u1', name: '703', archived: false }, { id: 'u2', name: '舊班', archived: true }];
const students = [
  { id: 's1', unitId: 'u1', seat: 1, name: '甲同學', archived: false },
  { id: 's2', unitId: 'u1', seat: 2, name: '乙同學', archived: false },
  { id: 's3', unitId: 'u1', seat: 3, name: '丙同學', archived: true },
];
function todo(id, dueDate, priority = 'normal', extra = {}) {
  return Object.assign({ id, title: id, dueDate, dueTime: '', priority, done: false, unitId: '' }, extra);
}

test('todayTaipei uses Asia/Taipei date', () => {
  assert.equal(env().ctx.todayTaipei(), TODAY);
});

test('addDays crosses month and year', () => {
  const { ctx } = env();
  assert.equal(ctx.addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(ctx.addDays('2026-03-01', -1), '2026-02-28');
});

test('overdue/today/upcoming split', () => {
  const { ctx, plain } = env();
  const h = plain(ctx.buildReminders({
    todos: [todo('a', '2026-11-25'), todo('b', '2026-11-26'), todo('c', '2026-12-03'), todo('d', '2026-12-04')],
    records: [], units, students, today: TODAY,
  }));
  assert.deepEqual(h.overdue.map((i) => i.id), ['a']);
  assert.deepEqual(h.todayItems.map((i) => i.id), ['b']);
  assert.deepEqual(h.upcoming, [{ date: '2026-12-03', items: [h.upcoming[0].items[0]] }]);
  assert.equal(h.upcoming[0].items[0].id, 'c');
  assert.deepEqual(h.counts, { overdue: 1, today: 1, todayUrgent: 0, upcoming: 1 });
});

test('priority order urgent > important > followup > normal', () => {
  const { ctx, plain } = env();
  const h = plain(ctx.buildReminders({
    todos: [todo('n', TODAY, 'normal'), todo('i', TODAY, 'important'), todo('u', TODAY, 'urgent')],
    records: [{ id: 'f', unitId: 'u1', status: 'followup', followUpDate: TODAY, title: '追蹤', studentIds: 's1' }],
    units, students, today: TODAY,
  }));
  assert.deepEqual(h.todayItems.map((i) => i.id), ['u', 'i', 'f', 'n']);
  assert.equal(h.counts.todayUrgent, 1);
  assert.equal(h.todayItems[2].kind, 'followup');
});

test('same priority sorted by time, untimed last', () => {
  const { ctx, plain } = env();
  const h = plain(ctx.buildReminders({
    todos: [todo('x', TODAY, 'normal'), todo('y', TODAY, 'normal', { dueTime: '14:00' }), todo('z', TODAY, 'normal', { dueTime: '08:00' })],
    records: [], units, students, today: TODAY,
  }));
  assert.deepEqual(h.todayItems.map((i) => i.id), ['z', 'y', 'x']);
});

test('done todos excluded', () => {
  const { ctx } = env();
  const h = ctx.buildReminders({ todos: [todo('a', TODAY, 'urgent', { done: true })], records: [], units, students, today: TODAY });
  assert.equal(h.todayItems.length, 0);
});

test('closed records excluded from reminders', () => {
  const { ctx } = env();
  const h = ctx.buildReminders({
    todos: [], units, students, today: TODAY,
    records: [{ id: 'r', unitId: 'u1', status: 'closed', followUpDate: TODAY, title: 'x', studentIds: '' }],
  });
  assert.equal(h.todayItems.length, 0);
});

test('followup record shows archived student and unit names', () => {
  const { ctx, plain } = env();
  const h = plain(ctx.buildReminders({
    todos: [], units, students, today: TODAY,
    records: [{ id: 'r', unitId: 'u2', status: 'followup', followUpDate: '2026-11-20', title: '追蹤', studentIds: 's3' }],
  }));
  assert.equal(h.overdue[0].unitName, '舊班');
  assert.deepEqual(h.overdue[0].studentNames, ['丙同學']);
});

test('multi-student record counts each student', () => {
  const { ctx, plain } = env();
  const board = plain(ctx.calcPoints({
    students, basePoints: 10,
    records: [{ studentIds: 's1,s2', points: 2 }, { studentIds: 's1', points: -1 }, { studentIds: 's2', points: '' }],
  }));
  assert.deepEqual(board.map((b) => [b.studentId, b.total, b.count]), [['s1', 11, 2], ['s2', 12, 1]].sort((a, b) => b[1] - a[1]));
});

test('archived students excluded from points board', () => {
  const { ctx } = env();
  const board = ctx.calcPoints({ students, basePoints: '', records: [{ studentIds: 's3', points: 5 }] });
  assert.equal(board.length, 2);
  assert.ok(board.every((b) => b.studentId !== 's3' && b.total === 0));
});

test('points board ties sorted by seat', () => {
  const { ctx } = env();
  const board = ctx.calcPoints({ students, basePoints: 0, records: [] });
  assert.equal(board[0].seat, 1);
  assert.equal(board[1].seat, 2);
});

test('stats byMonth groups by yyyy-MM', () => {
  const { ctx, plain } = env();
  const tags = [{ id: 't1', name: '學習狀況', color: '#F59E0B' }, { id: 't2', name: '優良表現', color: '#8B5CF6' }];
  const records = [
    { date: '2026-10-05', tagId: 't1', studentIds: 's1', status: 'closed' },
    { date: '2026-11-02', tagId: 't1', studentIds: 's1,s2', status: 'followup' },
    { date: '2026-11-20', tagId: 't2', studentIds: 's2', status: 'closed' },
    { date: '2026-12-01', tagId: 't2', studentIds: 's2', status: 'closed' },
  ];
  const s = plain(ctx.buildStats({ records, tags, students, from: '2026-10-01', to: '2026-11-30' }));
  assert.deepEqual(s.byMonth, [{ month: '2026-10', count: 1 }, { month: '2026-11', count: 2 }]);
  assert.deepEqual(s.byTag.map((t) => [t.name, t.count]), [['學習狀況', 2], ['優良表現', 1]]);
  assert.deepEqual(s.byStudent.map((x) => [x.name, x.count]), [['甲同學', 2], ['乙同學', 2]]);
  assert.equal(s.followupCount, 1);
  assert.equal(s.total, 3);
});
