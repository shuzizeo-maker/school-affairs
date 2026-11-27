'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openApp } = require('./helpers');

let server;
test.before(async () => { server = await startServer(); });
test.after(() => server && server.stop());

const nav = (page, name) => page.locator('.main-nav').getByRole('button', { name, exact: true }).click();

test('create record for student then query by that student finds it', async () => {
  await server.reset({ seed: true });
  const { browser, page, errors } = await openApp(server);
  try {
    await page.locator('#sec-today').waitFor();
    await nav(page, '新增事務');
    await page.getByLabel('學生', { exact: true }).selectOption({ label: '[03] 黃家豪' });
    await page.getByRole('radio', { name: '偶發事件' }).click();
    await page.getByLabel('事件標題').fill('下課跌倒擦傷');
    await page.getByRole('button', { name: '同儕衝突與偶發事件' }).click();
    assert.match(await page.getByLabel('處理過程與備註').inputValue(), /【事件經過】/);
    await page.getByRole('button', { name: '儲存紀錄' }).click();
    await page.getByText('已儲存紀錄').waitFor();
    await nav(page, '事務查詢');
    await page.getByLabel('學生').selectOption({ label: '[03] 黃家豪' });
    await page.locator('.rec-card', { hasText: '下課跌倒擦傷' }).waitFor();
    assert.equal(await page.locator('.rec-card').count(), 1);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('followup status requires date (form shows error)', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('#sec-today').waitFor();
    await nav(page, '新增事務');
    await page.getByLabel('學生', { exact: true }).selectOption({ index: 1 });
    await page.getByRole('radio', { name: '學習狀況' }).click();
    await page.getByLabel('事件標題').fill('追蹤測試');
    await page.getByLabel('處理狀態').selectOption('followup');
    await page.getByLabel('追蹤日期').fill('');
    await page.getByRole('button', { name: '儲存紀錄' }).click();
    await page.locator('#rec-err', { hasText: '追蹤日期' }).waitFor();
  } finally { await browser.close(); }
});

test('editing a followup from home saves changes', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('#sec-today').getByRole('button', { name: '數學作業連續缺交' }).click();
    await page.getByLabel('事件標題').fill('數學作業連續缺交（已聯絡家長）');
    await page.getByRole('button', { name: '儲存紀錄' }).click();
    await page.locator('#sec-today', { hasText: '已聯絡家長' }).waitFor();
  } finally { await browser.close(); }
});

test('whole-class +1 updates board', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('#sec-today').waitFor();
    await nav(page, '加扣分');
    await page.getByRole('button', { name: '全選', exact: true }).click();
    await page.getByRole('radio', { name: '主動回答 +1' }).click();
    await page.getByRole('button', { name: '送出' }).click();
    const row = page.locator('#board tr', { hasText: '陳志明' });
    await row.locator('td.total', { hasText: '3' }).waitFor();
    assert.match(await page.locator('#board tbody tr').first().innerText(), /陳志明/);
  } finally { await browser.close(); }
});

test('stats page renders tag and month charts', async () => {
  await server.reset({ seed: true });
  const { browser, page, errors } = await openApp(server);
  try {
    await page.locator('#sec-today').waitFor();
    await nav(page, '統計');
    await page.locator('#chart-tag').waitFor();
    await page.locator('#chart-month').waitFor();
    await page.locator('#stats-root', { hasText: '學習狀況' }).waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('admin record form has no student picker', async () => {
  await server.reset({});
  await server.api('api_bootstrap');
  await server.api('api_setupProfile', { displayName: '組長', role: 'admin' });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('#sec-today').waitFor();
    await nav(page, '業務日誌');
    await page.getByRole('radio', { name: '會議' }).click();
    assert.equal(await page.getByLabel('學生', { exact: true }).count(), 0);
    await page.getByLabel('事件標題').fill('校務會議');
    await page.getByRole('button', { name: '儲存紀錄' }).click();
    await page.getByText('已儲存紀錄').waitFor();
  } finally { await browser.close(); }
});

test('editing a follow-up whose student was archived still saves', async () => {
  await server.reset({ seed: true });
  const unit = (await server.api('api_listUnits', false))[0];
  const st = await server.api('api_listStudents', unit.id, false);
  await server.api('api_archiveStudent', st[1].id, true);
  const { browser, page } = await openApp(server);
  try {
    await page.locator('#sec-today').getByRole('button', { name: '數學作業連續缺交' }).click();
    assert.match(await page.locator('#r-stu option:checked').innerText(), /林春嬌（已封存）/);
    await page.getByLabel('事件標題').fill('數學作業連續缺交（已轉出）');
    await page.getByRole('button', { name: '儲存紀錄' }).click();
    await page.locator('#sec-today', { hasText: '已轉出' }).waitFor();
  } finally { await browser.close(); }
});

test('follow-up in an archived class opens with that class data', async () => {
  await server.reset({ seed: true });
  const old = (await server.api('api_listUnits', false))[0];
  await server.api('api_importRoster', { unitId: null, name: '704', csvText: '1,新同學' });
  await server.api('api_archiveUnit', old.id, true);
  const { browser, page } = await openApp(server);
  try {
    await page.locator('#sec-today').getByRole('button', { name: '數學作業連續缺交' }).click();
    await page.locator('.page-head', { hasText: '703' }).waitFor();
    await page.getByLabel('事件標題').fill('舊班追蹤已處理');
    await page.getByRole('button', { name: '儲存紀錄' }).click();
    await page.locator('#sec-today', { hasText: '舊班追蹤已處理' }).waitFor();
  } finally { await browser.close(); }
});
