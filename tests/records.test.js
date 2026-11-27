'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv } = require('./helpers/gas-env');

function setup() {
  const env = createGasEnv({ today: '2026-11-26' });
  const { ctx } = env;
  ctx.api_bootstrap();
  ctx.api_setupProfile({ displayName: '王老師', role: 'homeroom' });
  const { unit } = ctx.api_importRoster({ unitId: null, name: '703', csvText: '1,甲\n2,乙\n3,丙' });
  const students = ctx.api_listStudents(unit.id, false);
  const tags = ctx.api_listTags(unit.id);
  return Object.assign(env, { unit, s: students, tag: tags[0], tags });
}

function rec(e, extra) {
  return Object.assign({
    unitId: e.unit.id, date: '2026-11-20', targetType: 'student', studentIds: [e.s[0].id],
    status: 'closed', tagId: e.tag.id, title: '作業缺交', content: '數學習作', points: '',
  }, extra);
}

test('saveRecord stores record with timestamps', () => {
  const e = setup();
  const r = e.ctx.api_saveRecord(rec(e));
  assert.ok(r.id);
  assert.equal(r.studentIds, e.s[0].id);
  assert.equal(r.createdAt, '2026-11-26 09:30');
  assert.equal(r.parentVisible, false);
});

test('required title date and tag', () => {
  const e = setup();
  assert.throws(() => e.ctx.api_saveRecord(rec(e, { title: ' ' })), /標題/);
  assert.throws(() => e.ctx.api_saveRecord(rec(e, { date: '' })), /日期/);
  assert.throws(() => e.ctx.api_saveRecord(rec(e, { tagId: '' })), /分類/);
});

test('followup without date throws', () => {
  const e = setup();
  assert.throws(() => e.ctx.api_saveRecord(rec(e, { status: 'followup', followUpDate: '' })), /追蹤日期/);
});

test('followUpDate before date throws', () => {
  const e = setup();
  assert.throws(() => e.ctx.api_saveRecord(rec(e, { status: 'followup', followUpDate: '2026-11-19' })), /追蹤日期/);
});

test('closed record clears followUpDate', () => {
  const e = setup();
  const r = e.ctx.api_saveRecord(rec(e, { status: 'closed', followUpDate: '2026-12-01' }));
  assert.equal(r.followUpDate, '');
});

test('target type student count rules', () => {
  const e = setup();
  assert.throws(() => e.ctx.api_saveRecord(rec(e, { targetType: 'student', studentIds: [] })), /學生/);
  assert.throws(() => e.ctx.api_saveRecord(rec(e, { targetType: 'students', studentIds: [e.s[0].id] })), /兩位/);
  const none = e.ctx.api_saveRecord(rec(e, { targetType: 'none', studentIds: [e.s[0].id] }));
  assert.equal(none.studentIds, '');
});

test('student from another unit rejected', () => {
  const e = setup();
  const other = e.ctx.api_createUnit({ name: '704' });
  const x = e.ctx.api_saveStudent({ unitId: other.id, seat: 1, name: '外班' });
  assert.throws(() => e.ctx.api_saveRecord(rec(e, { studentIds: [x.id] })), /不屬於/);
});

test('points must be integer', () => {
  const e = setup();
  assert.throws(() => e.ctx.api_saveRecord(rec(e, { points: '1.5' })), /整數/);
  assert.equal(e.ctx.api_saveRecord(rec(e, { points: '-2' })).points, -2);
});

test('class target fills all active students', () => {
  const e = setup();
  e.ctx.api_archiveStudent(e.s[2].id, true);
  const r = e.ctx.api_saveRecord(rec(e, { targetType: 'class', studentIds: [] }));
  assert.equal(r.studentIds, [e.s[0].id, e.s[1].id].join(','));
});

test('edit record keeps createdAt and updates fields', () => {
  const e = setup();
  const r = e.ctx.api_saveRecord(rec(e));
  const r2 = e.ctx.api_saveRecord(Object.assign({}, rec(e), { id: r.id, title: '改標題' }));
  assert.equal(r2.id, r.id);
  assert.equal(r2.title, '改標題');
  assert.equal(r2.createdAt, r.createdAt);
  assert.equal(e.ctx.dbAll('records').length, 1);
});

test('query by student finds multi-student record', () => {
  const e = setup();
  e.ctx.api_saveRecord(rec(e, { targetType: 'students', studentIds: [e.s[0].id, e.s[1].id], title: '衝突' }));
  e.ctx.api_saveRecord(rec(e, { studentIds: [e.s[2].id], title: '別人' }));
  const found = e.plain(e.ctx.api_queryRecords({ unitId: e.unit.id, studentId: e.s[1].id }));
  assert.deepEqual(found.map((r) => r.title), ['衝突']);
  assert.deepEqual(found[0].studentNames, ['甲', '乙']);
  assert.equal(found[0].tagName, e.tag.name);
  assert.equal(found[0].unitName, '703');
});

test('keyword search title and content', () => {
  const e = setup();
  e.ctx.api_saveRecord(rec(e, { title: '遲到', content: '早自習' }));
  e.ctx.api_saveRecord(rec(e, { title: '作業', content: '英文 Workbook' }));
  assert.equal(e.ctx.api_queryRecords({ unitId: e.unit.id, keyword: '早自習' }).length, 1);
  assert.equal(e.ctx.api_queryRecords({ unitId: e.unit.id, keyword: 'workbook' }).length, 1);
});

test('query filters by status tag and date range, newest first', () => {
  const e = setup();
  e.ctx.api_saveRecord(rec(e, { date: '2026-10-01', title: 'A' }));
  e.ctx.api_saveRecord(rec(e, { date: '2026-11-01', title: 'B', status: 'followup', followUpDate: '2026-11-30' }));
  e.ctx.api_saveRecord(rec(e, { date: '2026-11-10', title: 'C', tagId: e.tags[1].id }));
  const q = (f) => e.ctx.api_queryRecords(Object.assign({ unitId: e.unit.id }, f)).map((r) => r.title).join(',');
  assert.equal(q({}), 'C,B,A');
  assert.equal(q({ status: 'followup' }), 'B');
  assert.equal(q({ tagId: e.tags[1].id }), 'C');
  assert.equal(q({ from: '2026-10-15', to: '2026-11-05' }), 'B');
});

test('query shows archived student name', () => {
  const e = setup();
  e.ctx.api_saveRecord(rec(e, { studentIds: [e.s[0].id] }));
  e.ctx.api_archiveStudent(e.s[0].id, true);
  assert.deepEqual(e.plain(e.ctx.api_queryRecords({ unitId: e.unit.id })[0].studentNames), ['甲']);
});

test('deleteRecord removes it', () => {
  const e = setup();
  const r = e.ctx.api_saveRecord(rec(e));
  e.ctx.api_deleteRecord(r.id);
  assert.equal(e.ctx.dbAll('records').length, 0);
});

test('bulkPoints +1 whole class shows in board', () => {
  const e = setup();
  e.ctx.api_updateUnit({ id: e.unit.id, basePoints: 80 });
  e.ctx.api_bulkPoints({ unitId: e.unit.id, studentIds: e.s.map((x) => x.id), label: '主動回答', points: 1, date: '2026-11-26' });
  e.ctx.api_bulkPoints({ unitId: e.unit.id, studentIds: [e.s[2].id], label: '常規違規', points: -1, date: '2026-11-26' });
  const board = e.plain(e.ctx.api_getPointsBoard(e.unit.id));
  assert.deepEqual(board.map((b) => [b.name, b.total]), [['甲', 81], ['乙', 81], ['丙', 80]]);
});

test('bulkPoints validates points and students', () => {
  const e = setup();
  assert.throws(() => e.ctx.api_bulkPoints({ unitId: e.unit.id, studentIds: [], label: 'x', points: 1, date: '2026-11-26' }), /學生/);
  assert.throws(() => e.ctx.api_bulkPoints({ unitId: e.unit.id, studentIds: [e.s[0].id], label: 'x', points: 0, date: '2026-11-26' }), /分數/);
});

test('followUp postpone updates date', () => {
  const e = setup();
  const r = e.ctx.api_saveRecord(rec(e, { status: 'followup', followUpDate: '2026-11-26' }));
  const r2 = e.ctx.api_followUp(r.id, { action: 'postpone', date: '2026-12-01' });
  assert.equal(r2.followUpDate, '2026-12-01');
  assert.equal(r2.status, 'followup');
  assert.throws(() => e.ctx.api_followUp(r.id, { action: 'postpone', date: '' }), /日期/);
});

test('followUp close sets status closed', () => {
  const e = setup();
  const r = e.ctx.api_saveRecord(rec(e, { status: 'followup', followUpDate: '2026-11-26' }));
  const r2 = e.ctx.api_followUp(r.id, { action: 'close' });
  assert.equal(r2.status, 'closed');
  assert.equal(r2.followUpDate, '');
});

test('cannot delete tag in use', () => {
  const e = setup();
  e.ctx.api_saveRecord(rec(e));
  assert.throws(() => e.ctx.api_deleteTag(e.tag.id), /1 筆紀錄/);
  e.ctx.api_deleteTag(e.tags[5].id);
  assert.equal(e.ctx.api_listTags(e.unit.id).length, 5);
});

test('saveTag validates name color and duplicates', () => {
  const e = setup();
  assert.throws(() => e.ctx.api_saveTag({ unitId: e.unit.id, name: '', color: '#123456' }), /名稱/);
  assert.throws(() => e.ctx.api_saveTag({ unitId: e.unit.id, name: '新', color: 'red' }), /顏色/);
  assert.throws(() => e.ctx.api_saveTag({ unitId: e.unit.id, name: e.tag.name, color: '#123456' }), /已有/);
  const t = e.ctx.api_saveTag({ unitId: e.unit.id, name: '午餐', color: '#123456', description: '' });
  assert.equal(t.order, 7);
  const t2 = e.ctx.api_saveTag({ id: t.id, unitId: e.unit.id, name: '午餐與打掃', color: '#654321' });
  assert.equal(t2.name, '午餐與打掃');
  assert.equal(t2.order, 7);
});

test('templates and point items CRUD', () => {
  const e = setup();
  assert.throws(() => e.ctx.api_saveTemplate({ unitId: e.unit.id, name: '', content: 'x' }), /名稱/);
  const tp = e.ctx.api_saveTemplate({ unitId: e.unit.id, name: '午休', tagId: '', content: '【情形】' });
  assert.equal(e.ctx.api_listTemplates(e.unit.id).length, 5);
  e.ctx.api_deleteTemplate(tp.id);
  assert.equal(e.ctx.api_listTemplates(e.unit.id).length, 4);
  assert.throws(() => e.ctx.api_savePointItem({ unitId: e.unit.id, label: '掃地', points: 0 }), /分數/);
  const pi = e.ctx.api_savePointItem({ unitId: e.unit.id, label: '掃地認真', points: '2' });
  assert.equal(pi.points, 2);
  e.ctx.api_deletePointItem(pi.id);
  assert.equal(e.ctx.api_listPointItems(e.unit.id).length, 5);
});

test('stats counts per tag within range', () => {
  const e = setup();
  e.ctx.api_saveRecord(rec(e, { date: '2026-11-01' }));
  e.ctx.api_saveRecord(rec(e, { date: '2026-11-02' }));
  e.ctx.api_saveRecord(rec(e, { date: '2026-09-02' }));
  const s = e.plain(e.ctx.api_getStats({ unitId: e.unit.id, from: '2026-10-01', to: '2026-11-30' }));
  assert.deepEqual(s.byTag.map((t) => [t.name, t.count]), [[e.tag.name, 2]]);
  assert.equal(s.total, 2);
});

test('getRecord returns enriched record or throws', () => {
  const e = setup();
  const r = e.ctx.api_saveRecord(rec(e, { title: '單筆' }));
  const got = e.plain(e.ctx.api_getRecord(r.id));
  assert.equal(got.title, '單筆');
  assert.deepEqual(got.studentNames, ['甲']);
  assert.throws(() => e.ctx.api_getRecord('nope'), /找不到/);
});

test('editing a class record keeps its original roster', () => {
  const e = setup();
  const r = e.ctx.api_saveRecord(rec(e, { targetType: 'class', studentIds: [] }));
  e.ctx.api_archiveStudent(e.s[2].id, true);
  e.ctx.api_saveStudent({ unitId: e.unit.id, seat: 9, name: '新生' });
  const r2 = e.ctx.api_saveRecord(Object.assign(rec(e, { targetType: 'class', studentIds: [] }), { id: r.id, title: '改' }));
  assert.equal(r2.studentIds, r.studentIds);
});

test('editing a record of an archived student is allowed', () => {
  const e = setup();
  const r = e.ctx.api_saveRecord(rec(e, { studentIds: [e.s[0].id] }));
  e.ctx.api_archiveStudent(e.s[0].id, true);
  const r2 = e.ctx.api_saveRecord(Object.assign(rec(e, { studentIds: [e.s[0].id] }), { id: r.id, title: '修正錯字' }));
  assert.equal(r2.title, '修正錯字');
  assert.equal(r2.studentIds, e.s[0].id);
});
