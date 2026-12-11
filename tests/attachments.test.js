'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv } = require('./helpers/gas-env');

const TODAY = '2026-11-30';
function setup() {
  const env = createGasEnv({ today: TODAY });
  env.ctx.api_bootstrap();
  env.ctx.api_setupProfile({ displayName: '王老師', role: 'homeroom' });
  return env;
}
const b64 = (s) => Buffer.from(s).toString('base64');

test('uploadAttachment saves the file into 教師工作台附件 and returns its metadata', () => {
  const { ctx, drive, plain } = setup();
  const a = plain(ctx.api_uploadAttachment({ name: '會議通知.pdf', mimeType: 'application/pdf', base64: b64('%PDF-1.4 hello') }));
  assert.equal(drive.folders.length, 1);
  assert.equal(drive.folders[0].name, '教師工作台附件');
  assert.equal(a.name, '會議通知.pdf');
  assert.equal(a.mime, 'application/pdf');
  assert.equal(a.size, 14);
  assert.match(a.url, /^https:\/\/drive\.google\.com\//);
  assert.ok(a.id);
});

test('uploadAttachment rejects empty name, empty file and files over 10 MB', () => {
  const { ctx } = setup();
  assert.throws(() => ctx.api_uploadAttachment({ name: '', mimeType: 'text/plain', base64: b64('x') }), /檔名/);
  assert.throws(() => ctx.api_uploadAttachment({ name: 'a.txt', mimeType: 'text/plain', base64: '' }), /空/);
  const big = Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64');
  assert.throws(() => ctx.api_uploadAttachment({ name: 'big.zip', mimeType: 'application/zip', base64: big }), /10 MB/);
});

test('todo keeps attachments and lists them back as an array', () => {
  const { ctx, plain } = setup();
  const a = ctx.api_uploadAttachment({ name: '名單.xlsx', mimeType: 'application/vnd.ms-excel', base64: b64('data') });
  const t = ctx.api_saveTodo({ title: '收回條', dueDate: TODAY, attachments: [a] });
  const [got] = plain(ctx.api_listTodos({ done: false }));
  assert.equal(got.id, t.id);
  assert.deepEqual(got.attachments.map((x) => x.name), ['名單.xlsx']);
  const home = plain(ctx.api_getHome());
  assert.equal(home.todayItems[0].attachments.length, 1);
});

test('saveTodo drops malformed attachment entries', () => {
  const { ctx, plain } = setup();
  ctx.api_saveTodo({ title: 'x', dueDate: TODAY, attachments: [{ id: '', name: 'bad' }, { id: 'f1', name: 'ok.pdf', url: 'javascript:alert(1)' }, 'junk'] });
  const [got] = plain(ctx.api_listTodos({ done: false }));
  assert.deepEqual(got.attachments, []);
});

test('todos without attachments return an empty array', () => {
  const { ctx, plain } = setup();
  ctx.api_saveTodo({ title: 'x', dueDate: TODAY });
  assert.deepEqual(plain(ctx.api_listTodos({ done: false }))[0].attachments, []);
});

test('discardAttachments trashes files; deleting a todo trashes its attachments', () => {
  const { ctx, drive } = setup();
  const a = ctx.api_uploadAttachment({ name: 'a.txt', mimeType: 'text/plain', base64: b64('a') });
  const b = ctx.api_uploadAttachment({ name: 'b.txt', mimeType: 'text/plain', base64: b64('b') });
  ctx.api_discardAttachments([a.id]);
  assert.deepEqual(drive.trashed, [a.id]);
  const t = ctx.api_saveTodo({ title: 'x', dueDate: TODAY, attachments: [b] });
  ctx.api_deleteTodo(t.id);
  assert.deepEqual(drive.trashed, [a.id, b.id]);
});

test('discardAttachments ignores ids that no longer exist', () => {
  const { ctx } = setup();
  ctx.api_discardAttachments(['missing-id']);
});

test('schema v3 adds the attachments column to an existing v2 sheet', () => {
  const { ctx, ss } = createGasEnv({ today: TODAY });
  const v2 = ['id', 'title', 'content', 'dueDate', 'dueTime', 'priority', 'category', 'unitId', 'done', 'doneAt', 'createdAt', 'area'];
  const meta = ss.insertSheet('_meta');
  meta.rows = [['key', 'value'], ['schemaVersion', '2'], ['role', 'homeroom'], ['displayName', '王']];
  const sh = ss.insertSheet('todos');
  sh.colFormats = Object.fromEntries(v2.map((_, i) => [i, '@']));
  sh.rows = [v2, ['t1', '舊', '', TODAY, '', 'normal', '', '', false, '', '', 'personal']];
  ctx.api_bootstrap();
  assert.equal(sh.rows[0][12], 'attachments');
  assert.equal(ctx.metaAll_().schemaVersion, '3');
  assert.deepEqual(ctx.api_listTodos({ done: false })[0].attachments.length, 0);
});
