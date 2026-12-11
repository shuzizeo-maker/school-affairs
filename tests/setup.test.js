'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv } = require('./helpers/gas-env');

function setup(role) {
  const env = createGasEnv({ today: '2026-11-26' });
  env.ctx.api_bootstrap();
  env.ctx.api_setupProfile({ displayName: '王老師', school: '測試國中', role });
  return env;
}

test('bootstrap on empty spreadsheet returns profile null and creates all tables', () => {
  const { ctx, ss, plain } = createGasEnv();
  const b = plain(ctx.api_bootstrap());
  assert.equal(b.profile, null);
  assert.deepEqual(b.units, []);
  assert.equal(b.schemaVersion, 3);
  for (const t of Object.keys(ctx.SCHEMA)) assert.ok(ss.getSheetByName(t), 'missing ' + t);
});

test('setupProfile validates role and name', () => {
  const { ctx } = createGasEnv();
  ctx.api_bootstrap();
  assert.throws(() => ctx.api_setupProfile({ displayName: '王', role: 'boss' }), /身分/);
  assert.throws(() => ctx.api_setupProfile({ displayName: '  ', role: 'homeroom' }), /名稱/);
});

test('setupProfile homeroom stores profile and creates no unit', () => {
  const { ctx, plain } = setup('homeroom');
  const b = plain(ctx.api_bootstrap());
  assert.deepEqual(b.profile, { displayName: '王老師', school: '測試國中', role: 'homeroom' });
  assert.equal(b.units.length, 0);
});

test('setupProfile admin creates 業務 unit with 5 admin tags', () => {
  const { ctx, plain } = setup('admin');
  const units = plain(ctx.api_listUnits(false));
  assert.equal(units.length, 1);
  assert.equal(units[0].name, '業務');
  assert.equal(units[0].kind, 'admin');
  const tags = plain(ctx.api_listTags(units[0].id)).map((t) => t.name);
  assert.deepEqual(tags, ['公文處理', '會議', '活動籌辦', '採購核銷', '協調聯繫']);
  assert.equal(ctx.api_listPointItems(units[0].id).length, 0);
});

test('createUnit as homeroom copies 6 tags 4 templates 5 point items', () => {
  const { ctx, plain } = setup('homeroom');
  const u = plain(ctx.api_createUnit({ name: '703', note: '115學年度' }));
  assert.equal(u.kind, 'class');
  assert.equal(u.archived, false);
  const tags = plain(ctx.api_listTags(u.id));
  assert.deepEqual(tags.map((t) => t.name), ['學習狀況', '優良表現', '扣分行為', '偶發事件', '親師溝通', '班級行政']);
  const tpls = plain(ctx.api_listTemplates(u.id));
  assert.deepEqual(tpls.map((t) => t.name), ['親師電話訪問紀錄', '作業缺交與學習輔導', '常規違規與生活輔導', '同儕衝突與偶發事件']);
  // 模板的 tagId 指向本班的分類
  const tagIds = tags.map((t) => t.id);
  assert.ok(tpls.every((t) => t.tagId === '' || tagIds.includes(t.tagId)));
  const pts = plain(ctx.api_listPointItems(u.id));
  assert.deepEqual(pts.map((p) => [p.label, p.points]), [['常規違規', -1], ['作業遲交', -1], ['上課態度不佳', -2], ['主動回答', 1], ['熱心服務', 2]]);
});

test('createUnit as subject uses subject presets', () => {
  const { ctx, plain } = setup('subject');
  const u = ctx.api_createUnit({ name: '801 數學' });
  assert.deepEqual(plain(ctx.api_listTags(u.id)).map((t) => t.name), ['課堂表現', '作業繳交', '學習狀況', '課程進度', '扣分行為']);
  assert.equal(ctx.api_listTemplates(u.id).length, 3);
});

test('createUnit rejects blank and duplicate active names', () => {
  const { ctx } = setup('homeroom');
  ctx.api_createUnit({ name: '703' });
  assert.throws(() => ctx.api_createUnit({ name: ' ' }), /班級名稱/);
  assert.throws(() => ctx.api_createUnit({ name: '703' }), /同名/);
});

test('updateProfile role change keeps existing tags and templates', () => {
  const { ctx, plain } = setup('homeroom');
  const u = ctx.api_createUnit({ name: '703' });
  const before = plain(ctx.api_listTags(u.id));
  const p = plain(ctx.api_updateProfile({ role: 'subject' }));
  assert.equal(p.role, 'subject');
  assert.deepEqual(plain(ctx.api_listTags(u.id)), before);
  assert.equal(ctx.api_listTemplates(u.id).length, 4);
});

test('updateProfile to admin creates 業務 unit once', () => {
  const { ctx } = setup('homeroom');
  ctx.api_updateProfile({ role: 'admin' });
  ctx.api_updateProfile({ role: 'homeroom' });
  ctx.api_updateProfile({ role: 'admin' });
  const admins = ctx.api_listUnits(true).filter((u) => u.kind === 'admin');
  assert.equal(admins.length, 1);
});

test('archived units hidden unless includeArchived', () => {
  const { ctx } = setup('homeroom');
  const u = ctx.api_createUnit({ name: '703' });
  ctx.api_archiveUnit(u.id, true);
  assert.equal(ctx.api_listUnits(false).length, 0);
  assert.equal(ctx.api_listUnits(true).length, 1);
});

test('deleteUnit refuses unarchived unit', () => {
  const { ctx } = setup('homeroom');
  const u = ctx.api_createUnit({ name: '703' });
  assert.throws(() => ctx.api_deleteUnit(u.id), /封存/);
});

test('deleteUnit cascades records and students', () => {
  const { ctx } = setup('homeroom');
  const u = ctx.api_createUnit({ name: '703' });
  const keep = ctx.api_createUnit({ name: '704' });
  ctx.dbInsert('students', { unitId: u.id, seat: 1, name: '甲' });
  ctx.dbInsert('students', { unitId: keep.id, seat: 1, name: '乙' });
  ctx.dbInsert('records', { unitId: u.id, date: '2026-11-26', title: 'x' });
  ctx.dbInsert('todos', { title: 'td', unitId: u.id, dueDate: '2026-11-27' });
  ctx.api_archiveUnit(u.id, true);
  ctx.api_deleteUnit(u.id);
  assert.equal(ctx.dbAll('students').length, 1);
  assert.equal(ctx.dbAll('records').length, 0);
  assert.equal(ctx.dbAll('tags').filter((t) => t.unitId === u.id).length, 0);
  assert.equal(ctx.dbAll('templates').filter((t) => t.unitId === u.id).length, 0);
  assert.equal(ctx.dbAll('units').length, 1);
  // 記事保留，只取消關聯班級
  assert.equal(ctx.dbAll('todos')[0].unitId, '');
});

test('onOpen adds 教師工作台 menu', () => {
  const { ctx, calls } = createGasEnv();
  ctx.onOpen();
  assert.equal(calls.ui[0].t, '教師工作台');
});
