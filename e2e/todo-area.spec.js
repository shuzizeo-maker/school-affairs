'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openApp } = require('./helpers');

let server;
test.before(async () => { server = await startServer(); });
test.after(() => server && server.stop());
const nav = (page, name) => page.locator('.main-nav').getByRole('button', { name, exact: true }).click();

test('personal todo hides work-only fields and shows only under 個人生活 filter', async () => {
  await server.reset({ seed: true });
  const { browser, page, errors } = await openApp(server);
  try {
    await page.locator('#sec-today .item').first().waitFor();
    await page.getByRole('button', { name: '＋ 新增記事' }).click();
    await page.locator('#modal').getByRole('radio', { name: '個人生活' }).click();
    assert.equal(await page.getByLabel('工作細項').isVisible(), false);
    assert.equal(await page.getByLabel('關聯班級').isVisible(), false);
    await page.getByLabel('標題').fill('看牙醫');
    await page.locator('#modal').getByRole('button', { name: '儲存' }).click();
    const item = page.locator('#sec-today .item', { hasText: '看牙醫' });
    await item.waitFor();
    assert.match(await item.innerText(), /個人/);
    await page.getByRole('radiogroup', { name: '記事分類' }).getByRole('radio', { name: '個人生活' }).click();
    assert.deepEqual(await page.locator('#sec-today .item-title').allInnerTexts(), ['看牙醫']);
    assert.equal(await page.locator('#sec-overdue').count(), 0);
    await page.getByRole('radiogroup', { name: '記事分類' }).getByRole('radio', { name: '工作' }).click();
    assert.equal(await page.locator('#sec-today .item', { hasText: '看牙醫' }).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('home shows this week completion for work and personal', async () => {
  await server.reset({ seed: true });
  await server.api('api_saveTodo', { title: '繳信用卡費', dueDate: await server.api('api_getHome').then((h) => h.today), area: 'personal' });
  const { browser, page } = await openApp(server);
  try {
    const line = page.locator('.week-line');
    await line.waitFor();
    assert.match(await line.innerText(), /工作 0%（0\/\d+）/);
    assert.match(await line.innerText(), /個人生活 0%（0\/1）/);
    await page.getByRole('checkbox', { name: '完成：繳信用卡費' }).click();
    await page.locator('.week-line', { hasText: '個人生活 100%（1/1）' }).waitFor();
  } finally { await browser.close(); }
});

test('weekly completion tab shows this week and 8-week chart', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await nav(page, '記事');
    await page.getByRole('tab', { name: '每週完成率' }).click();
    await page.locator('#weekly-tiles').waitFor();
    assert.match(await page.locator('#weekly-tiles').innerText(), /工作/);
    assert.match(await page.locator('#weekly-tiles').innerText(), /個人生活/);
    assert.equal(await page.locator('#weekly-chart .wk').count(), 8);
    assert.equal(await page.locator('#weekly-table tbody tr').count(), 8);
  } finally { await browser.close(); }
});

test('open todos tab groups into 逾期, 今日, 之後', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await nav(page, '記事');
    await page.locator('#todo-list h3').first().waitFor();
    assert.deepEqual(await page.locator('#todo-list h3').allInnerTexts(), ['逾期', '今日', '之後']);
  } finally { await browser.close(); }
});

test('work sub-category is kept when editing', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('#sec-today').getByRole('button', { name: '繳交段考成績' }).click();
    assert.equal(await page.getByLabel('工作細項').inputValue(), '教學');
    await page.locator('#modal').getByRole('button', { name: '儲存' }).click();
    await page.locator('#sec-today .item', { hasText: '繳交段考成績' }).waitFor();
    assert.match(await page.locator('#sec-today .item', { hasText: '繳交段考成績' }).innerText(), /教學/);
  } finally { await browser.close(); }
});
