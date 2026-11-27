'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv } = require('./helpers/gas-env');

function setup() {
  const env = createGasEnv({ today: '2026-11-26' });
  const { ctx } = env;
  ctx.api_bootstrap();
  ctx.api_setupProfile({ displayName: '王老師', school: '測試國中', role: 'homeroom' });
  const { unit } = ctx.api_importRoster({ unitId: null, name: '703', csvText: '1,甲\n2,乙\n3,丙' });
  const s = ctx.api_listStudents(unit.id, false);
  const tag = ctx.api_listTags(unit.id)[0];
  const add = (extra) => ctx.api_saveRecord(Object.assign({ unitId: unit.id, date: '2026-11-20', targetType: 'student',
    studentIds: [s[0].id], status: 'closed', tagId: tag.id, title: 't', content: 'c' }, extra));
  return Object.assign(env, { unit, s, tag, add });
}

test('record model rows sorted by date ascending with header lines', () => {
  const e = setup();
  e.add({ date: '2026-11-20', title: '後' });
  e.add({ date: '2026-11-01', title: '前', status: 'followup', followUpDate: '2026-12-01', points: -1 });
  const recs = e.ctx.api_queryRecords({ unitId: e.unit.id, studentId: e.s[0].id });
  const m = e.plain(e.ctx.buildRecordReportModel({ profile: e.ctx.getProfile_(), unit: e.unit, student: e.s[0], records: recs, from: '', to: '' }));
  assert.equal(m.title, '學生事務紀錄');
  assert.deepEqual(m.columns, ['日期', '分類', '標題', '處理過程', '狀態']);
  assert.deepEqual(m.rows.map((r) => r[2]), ['前', '後']);
  assert.equal(m.rows[0][4], '追蹤中（2026-12-01）');
  assert.match(m.rows[0][3], /加扣分 -1/);
  assert.ok(m.headerLines.includes('學校：測試國中'));
  assert.ok(m.headerLines.includes('學生：1 號 甲'));
  assert.ok(m.headerLines.includes('期間：全部'));
  assert.deepEqual(m.signatures, ['導師', '輔導老師', '家長']);
});

test('class report prefixes student names', () => {
  const e = setup();
  e.add({ targetType: 'students', studentIds: [e.s[0].id, e.s[1].id], title: '衝突' });
  const recs = e.ctx.api_queryRecords({ unitId: e.unit.id });
  const m = e.ctx.buildRecordReportModel({ profile: e.ctx.getProfile_(), unit: e.unit, student: null, records: recs, from: '2026-11-01', to: '2026-11-30' });
  assert.equal(m.title, '班級事務紀錄');
  assert.equal(m.rows[0][2], '【甲、乙】衝突');
  assert.ok(m.headerLines.includes('期間：2026-11-01 ~ 2026-11-30'));
});

test('parent sheet excludes non-parentVisible records', () => {
  const e = setup();
  e.add({ title: '可給家長', parentVisible: true });
  e.add({ title: '內部', parentVisible: false });
  const m = e.plain(e.ctx.buildParentSheetModel({ profile: e.ctx.getProfile_(), unit: e.unit, student: e.s[0],
    records: e.ctx.api_queryRecords({ unitId: e.unit.id }), points: 3, from: '', to: '', teacherNote: '持續加油' }));
  assert.equal(m.title, '親師溝通紀錄單');
  assert.deepEqual(m.rows.map((r) => r[2]), ['可給家長']);
  assert.equal(m.pointsSummary, '目前累計 3 分');
  assert.equal(m.teacherNote, '持續加油');
  assert.deepEqual(m.signatures, ['導師', '家長']);
});

test('parent sheet hides other student names in multi-student record', () => {
  const e = setup();
  e.add({ targetType: 'students', studentIds: [e.s[0].id, e.s[1].id], title: '衝突', parentVisible: true });
  e.add({ studentIds: [e.s[2].id], title: '別人的事', parentVisible: true });
  const m = e.plain(e.ctx.buildParentSheetModel({ profile: e.ctx.getProfile_(), unit: e.unit, student: e.s[0],
    records: e.ctx.api_queryRecords({ unitId: e.unit.id }), points: 0, from: '', to: '', teacherNote: '' }));
  assert.deepEqual(m.rows.map((r) => r[2]), ['衝突（含其他同學）']);
  assert.ok(!JSON.stringify(m).includes('乙'));
});

test('render pdf creates file in 教師工作台匯出 folder', () => {
  const e = setup();
  e.add({});
  const out = e.ctx.api_exportRecords({ unitId: e.unit.id, studentId: e.s[0].id, from: '', to: '', format: 'pdf' });
  assert.equal(e.drive.folders.length, 1);
  assert.equal(e.drive.folders[0].name, '教師工作台匯出');
  const f = e.drive.folders[0].files[0];
  assert.equal(f.blob.mime, 'application/pdf');
  assert.equal(out.name, f.getName());
  assert.match(out.url, /^https:\/\/drive\.google\.com\//);
  // 暫存的 Google 文件會被移到垃圾桶
  assert.equal(e.drive.trashed.length, 1);
  // 第二次匯出沿用同一個資料夾
  e.ctx.api_exportRecords({ unitId: e.unit.id, studentId: '', from: '', to: '', format: 'pdf' });
  assert.equal(e.drive.folders.length, 1);
});

test('render docx uses export url with oauth token', () => {
  const e = setup();
  e.add({});
  const out = e.ctx.api_exportRecords({ unitId: e.unit.id, studentId: '', from: '', to: '', format: 'docx' });
  assert.match(e.drive.fetches[0].url, /\/export\?format=docx$/);
  assert.equal(e.drive.fetches[0].opts.headers.Authorization, 'Bearer fake-token');
  assert.match(out.name, /\.docx$/);
});

test('file name format', () => {
  const e = setup();
  e.add({ parentVisible: true });
  const a = e.ctx.api_exportRecords({ unitId: e.unit.id, studentId: e.s[0].id, from: '2026-11-01', to: '2026-11-30', format: 'pdf' });
  assert.equal(a.name, '703_甲_2026-11-01~2026-11-30.pdf');
  const b = e.ctx.api_exportRecords({ unitId: e.unit.id, studentId: '', from: '', to: '', format: 'pdf' });
  assert.equal(b.name, '703_全班_全部.pdf');
  const c = e.ctx.api_exportParentSheet({ unitId: e.unit.id, studentId: e.s[0].id, from: '', to: '', teacherNote: '', format: 'pdf' });
  assert.equal(c.name, '703_甲_親師溝通紀錄單_全部.pdf');
});

test('document content includes table and signatures', () => {
  const e = setup();
  e.add({ title: '遲到' });
  e.ctx.api_exportRecords({ unitId: e.unit.id, studentId: '', from: '', to: '', format: 'pdf' });
  const doc = e.DocumentApp.created[0];
  assert.equal(doc.body.paragraphs[0], '班級事務紀錄');
  assert.deepEqual(e.plain(doc.body.tables[0][0]), ['日期', '分類', '標題', '處理過程', '狀態']);
  assert.equal(doc.body.tables[0][1][2], '【甲】遲到');
  assert.deepEqual(e.plain(doc.body.tables[1][0]), ['導師簽章', '輔導老師簽章', '家長簽章']);
});

test('export with no records throws', () => {
  const e = setup();
  assert.throws(() => e.ctx.api_exportRecords({ unitId: e.unit.id, studentId: '', from: '', to: '', format: 'pdf' }), /沒有/);
  assert.throws(() => e.ctx.api_exportParentSheet({ unitId: e.unit.id, studentId: e.s[0].id, format: 'pdf' }), /沒有/);
});
