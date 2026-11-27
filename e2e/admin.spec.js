'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { startServer, openApp } = require('./helpers');

const FIX = path.join(__dirname, '..', 'tests', 'fixtures');
let server;
test.before(async () => { server = await startServer(); });
test.after(() => server && server.stop());

const nav = (page, name) => page.locator('.main-nav').getByRole('button', { name, exact: true }).click();

test('wizard lands homeroom on roster; big5 csv shows preview then creates class with 32 students', async () => {
  await server.reset({});
  const { browser, page, errors } = await openApp(server);
  try {
    await page.getByLabel('顯示名稱').fill('新老師');
    await page.getByRole('button', { name: /導師/ }).click();
    await page.getByRole('button', { name: '開始使用' }).click();
    await page.getByText('第一步：上傳學生名冊').waitFor();
    await page.getByLabel('班級名稱').fill('801');
    await page.getByLabel('名冊 CSV 檔').setInputFiles(path.join(FIX, 'roster-big5.csv'));
    await page.getByText('共 32 位學生').waitFor();
    await page.locator('#csv-preview', { hasText: '陳志明' }).waitFor();
    await page.getByRole('button', { name: '確認匯入' }).click();
    await page.getByText('已建立班級 801').waitFor();
    await page.locator('#stu-table tbody tr').nth(31).waitFor();
    assert.equal(await page.locator('#stu-table tbody tr').count(), 32);
    assert.match(await page.locator('#unit-select').innerText(), /801/);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('bad csv shows line errors and creates nothing', async () => {
  await server.reset({});
  await server.api('api_bootstrap');
  await server.api('api_setupProfile', { displayName: '測試', role: 'homeroom' });
  const { browser, page } = await openApp(server);
  try {
    await nav(page, '班級與名冊');
    await page.getByLabel('班級名稱').fill('802');
    await page.getByLabel('名冊 CSV 檔').setInputFiles(path.join(FIX, 'roster-bad.csv'));
    await page.locator('#csv-preview', { hasText: '第 3 行' }).waitFor();
    assert.equal(await page.getByRole('button', { name: '確認匯入' }).count(), 0);
    assert.equal((await server.api('api_listUnits', true)).length, 0);
  } finally { await browser.close(); }
});

test('add student, archive and restore in roster', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await nav(page, '班級與名冊');
    await page.getByRole('button', { name: '單筆新增學生' }).click();
    await page.getByLabel('座號').fill('33');
    await page.getByLabel('姓名').fill('轉學生');
    await page.locator('#modal').getByRole('button', { name: '儲存' }).click();
    await page.locator('#stu-table', { hasText: '轉學生' }).waitFor();
    await page.getByRole('button', { name: '封存：轉學生' }).click();
    await page.locator('#modal').getByRole('button', { name: '封存', exact: true }).click();
    await page.locator('#stu-table', { hasText: '轉學生' }).waitFor({ state: 'detached' }).catch(() => {});
    assert.equal(await page.locator('#stu-table tbody tr', { hasText: '轉學生' }).count(), 0);
    await page.getByText('已封存的學生（1）').click();
    await page.getByRole('button', { name: '還原：轉學生' }).click();
    await page.locator('#stu-table tbody tr', { hasText: '轉學生' }).waitFor();
  } finally { await browser.close(); }
});

test('add tag in settings appears on record form', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await nav(page, '設定');
    await page.getByRole('button', { name: '新增分類' }).click();
    await page.getByLabel('分類名稱').fill('午餐打掃');
    await page.locator('#modal').getByRole('button', { name: '儲存' }).click();
    await page.locator('#tag-table', { hasText: '午餐打掃' }).waitFor();
    await nav(page, '新增事務');
    await page.getByRole('radio', { name: '午餐打掃' }).waitFor();
  } finally { await browser.close(); }
});

test('health check on fresh data reports ok', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await nav(page, '設定');
    await page.getByRole('button', { name: '執行檢查' }).click();
    await page.getByText('資料狀態良好').waitFor();
  } finally { await browser.close(); }
});

test('changing role in settings updates navigation without losing data', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await nav(page, '設定');
    await page.getByLabel('身分').selectOption('subject');
    await page.getByRole('button', { name: '儲存個人資料' }).click();
    await page.getByRole('button', { name: '確定切換' }).click();
    await page.locator('.main-nav', { hasText: '授課班級' }).waitFor();
    assert.equal((await server.api('api_listTags', (await server.api('api_listUnits', false))[0].id)).length, 6);
  } finally { await browser.close(); }
});

test('parent sheet export returns a link', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await nav(page, '親師溝通');
    await page.getByLabel('學生').selectOption({ label: '[01] 陳志明' });
    await page.locator('#ps-preview', { hasText: '主動協助整理教室' }).waitFor();
    await page.getByLabel('導師的話').fill('在校表現穩定，請家長多鼓勵。');
    await page.getByRole('button', { name: '匯出 PDF' }).click();
    await page.getByRole('link', { name: '開啟檔案' }).waitFor();
  } finally { await browser.close(); }
});

test('query page exports pdf of filtered records', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await nav(page, '事務查詢');
    await page.locator('.rec-card').first().waitFor();
    await page.getByRole('button', { name: '匯出 PDF' }).click();
    await page.getByRole('link', { name: '開啟檔案' }).waitFor();
  } finally { await browser.close(); }
});
