'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createGasEnv } = require('./helpers/gas-env');
const { loadClientLib } = require('./helpers/client-lib');

const FIX = path.join(__dirname, 'fixtures');
const utf8Bytes = fs.readFileSync(path.join(FIX, 'roster-utf8.csv'));
const big5Bytes = fs.readFileSync(path.join(FIX, 'roster-big5.csv'));
const badText = fs.readFileSync(path.join(FIX, 'roster-bad.csv'), 'utf8');

function setup() {
  const env = createGasEnv({ today: '2026-11-26' });
  env.ctx.api_bootstrap();
  env.ctx.api_setupProfile({ displayName: '王老師', role: 'homeroom' });
  return env;
}

test('decodeCsvBytes reads utf8 and big5 to the same text', () => {
  const lib = loadClientLib();
  const a = lib.decodeCsvBytes(new Uint8Array(utf8Bytes));
  const b = lib.decodeCsvBytes(new Uint8Array(big5Bytes));
  assert.equal(a.replace(/^﻿/, ''), b);
  assert.ok(b.includes('陳志明'));
});

test('parses utf8 with BOM and quoted comma', () => {
  const { ctx, plain } = createGasEnv();
  const text = new TextDecoder('utf-8').decode(utf8Bytes); // 保留 BOM
  const r = plain(ctx.parseRosterCsv(text));
  assert.deepEqual(r.errors, []);
  assert.equal(r.rows.length, 32);
  assert.deepEqual(r.rows[0], { seat: 1, name: '陳志明', note: '家長電話 0900-000-001' });
  assert.equal(r.rows[4].note, '過敏體質,需注意');
  assert.equal(r.rows[7].note, '綽號"小明"');
});

test('big5 bytes decode to same rows as utf8', () => {
  const lib = loadClientLib();
  const { ctx, plain } = createGasEnv();
  const a = plain(ctx.parseRosterCsv(lib.decodeCsvBytes(new Uint8Array(utf8Bytes))));
  const b = plain(ctx.parseRosterCsv(lib.decodeCsvBytes(new Uint8Array(big5Bytes))));
  assert.deepEqual(a, b);
});

test('csv without header row is accepted', () => {
  const { ctx } = createGasEnv();
  const r = ctx.parseRosterCsv('1,甲\n2,乙,備註');
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[1].note, '備註');
});

test('bad csv reports line numbers for duplicate seat and blank name', () => {
  const { ctx, plain } = createGasEnv();
  const r = plain(ctx.parseRosterCsv(badText));
  assert.deepEqual(r.errors.map((e) => e.line), [3, 4, 5]);
  assert.match(r.errors[0].msg, /姓名/);
  assert.match(r.errors[1].msg, /座號重複/);
  assert.match(r.errors[2].msg, /座號/);
});

test('empty csv is an error', () => {
  const { ctx } = createGasEnv();
  const r = ctx.parseRosterCsv('座號,姓名,備註\n\n');
  assert.equal(r.rows.length, 0);
  assert.equal(r.errors.length, 1);
});

test('importRoster with errors writes nothing', () => {
  const { ctx } = setup();
  assert.throws(() => ctx.api_importRoster({ unitId: null, name: '703', csvText: badText }), /第 3 行/);
  assert.equal(ctx.dbAll('units').length, 0);
  assert.equal(ctx.dbAll('students').length, 0);
});

test('importRoster null unitId creates unit with presets', () => {
  const { ctx, plain } = setup();
  const res = plain(ctx.api_importRoster({ unitId: null, name: '703', note: '115學年度', csvText: utf8Bytes.toString('utf8') }));
  assert.equal(res.count, 32);
  assert.equal(res.unit.name, '703');
  assert.equal(ctx.api_listStudents(res.unit.id, false).length, 32);
  assert.equal(ctx.api_listTags(res.unit.id).length, 6);
});

test('importRoster into existing unit rejects seats already used', () => {
  const { ctx } = setup();
  const u = ctx.api_createUnit({ name: '703' });
  ctx.api_saveStudent({ unitId: u.id, seat: 1, name: '既有' });
  assert.throws(() => ctx.api_importRoster({ unitId: u.id, csvText: '1,新人' }), /座號 1/);
  ctx.api_importRoster({ unitId: u.id, csvText: '2,新人' });
  assert.equal(ctx.api_listStudents(u.id, false).length, 2);
});

test('previewRoster returns rows and errors without writing', () => {
  const { ctx } = setup();
  const p = ctx.api_previewRoster(badText);
  assert.equal(p.errors.length, 3);
  assert.equal(ctx.dbAll('students').length, 0);
});

test('saveStudent duplicate seat throws 座號重複', () => {
  const { ctx } = setup();
  const u = ctx.api_createUnit({ name: '703' });
  const a = ctx.api_saveStudent({ unitId: u.id, seat: 1, name: '甲' });
  assert.throws(() => ctx.api_saveStudent({ unitId: u.id, seat: 1, name: '乙' }), /座號重複/);
  // 編輯自己不算重複
  const edited = ctx.api_saveStudent({ id: a.id, unitId: u.id, seat: 1, name: '甲改' });
  assert.equal(edited.name, '甲改');
});

test('saveStudent requires name and positive integer seat', () => {
  const { ctx } = setup();
  const u = ctx.api_createUnit({ name: '703' });
  assert.throws(() => ctx.api_saveStudent({ unitId: u.id, seat: 0, name: '甲' }), /座號/);
  assert.throws(() => ctx.api_saveStudent({ unitId: u.id, seat: 2, name: '' }), /姓名/);
});

test('archived student hidden from list unless includeArchived', () => {
  const { ctx } = setup();
  const u = ctx.api_createUnit({ name: '703' });
  const a = ctx.api_saveStudent({ unitId: u.id, seat: 1, name: '甲' });
  ctx.api_saveStudent({ unitId: u.id, seat: 2, name: '乙' });
  ctx.api_archiveStudent(a.id, true);
  assert.equal(ctx.api_listStudents(u.id, false).length, 1);
  assert.equal(ctx.api_listStudents(u.id, true).length, 2);
  // 封存學生的座號可以給新學生使用
  ctx.api_saveStudent({ unitId: u.id, seat: 1, name: '丙' });
});

test('students sorted by seat', () => {
  const { ctx } = setup();
  const u = ctx.api_createUnit({ name: '703' });
  ctx.api_saveStudent({ unitId: u.id, seat: 10, name: '甲' });
  ctx.api_saveStudent({ unitId: u.id, seat: 2, name: '乙' });
  assert.deepEqual(ctx.api_listStudents(u.id, false).map((s) => s.seat).join(','), '2,10');
});

test('client helpers: semesterRange, fmtDateZh, navLabel', () => {
  const lib = loadClientLib();
  assert.equal(JSON.stringify(lib.semesterRange('2026-11-26')), JSON.stringify({ from: '2026-08-01', to: '2027-01-31' }));
  assert.equal(JSON.stringify(lib.semesterRange('2027-01-10')), JSON.stringify({ from: '2026-08-01', to: '2027-01-31' }));
  assert.equal(JSON.stringify(lib.semesterRange('2027-03-10')), JSON.stringify({ from: '2027-02-01', to: '2027-07-31' }));
  assert.equal(lib.fmtDateZh('2026-12-01'), '12/1（週二）');
  assert.equal(lib.navLabel('records', 'admin'), '業務日誌');
  assert.equal(lib.navLabel('roster', 'subject'), '授課班級');
  assert.equal(lib.escapeHtml('<a "x">'), '&lt;a &quot;x&quot;&gt;');
  assert.equal(lib.addDaysLocal('2026-12-31', 1), '2027-01-01');
});
