'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openApp } = require('./helpers');

let server;
test.before(async () => { server = await startServer(); });
test.after(() => server && server.stop());

async function addTodo(page, title, priority) {
  await page.getByRole('button', { name: '新增記事' }).first().click();
  await page.getByLabel('標題').fill(title);
  if (priority) await page.getByRole('radio', { name: priority }).click();
  await page.getByRole('button', { name: '儲存' }).click();
  await page.locator('dialog[open]').waitFor({ state: 'detached' }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('#modal').open);
}

test('add urgent todo for today appears first on home', async () => {
  await server.reset({});
  await server.api('api_bootstrap');
  await server.api('api_setupProfile', { displayName: '測試', role: 'homeroom' });
  const { browser, page, errors } = await openApp(server);
  try {
    await page.locator('#sec-today').waitFor();
    await page.getByText('今天沒有待辦事項').waitFor();
    await addTodo(page, '普通的事');
    await addTodo(page, '很急的事', '急件');
    await page.locator('#sec-today .item').nth(1).waitFor();
    const titles = await page.locator('#sec-today .item .item-title').allInnerTexts();
    assert.deepEqual(titles, ['很急的事', '普通的事']);
    assert.match(await page.locator('.summary').innerText(), /急件 1/);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('seeded home shows overdue, today and upcoming sections', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('#sec-today .item').first().waitFor();
    assert.match(await page.locator('#sec-overdue').innerText(), /填報學生輔導資料/);
    assert.match(await page.locator('#sec-today').innerText(), /數學作業連續缺交/);
    assert.match(await page.locator('#sec-upcoming').innerText(), /準備班會資料/);
  } finally { await browser.close(); }
});

test('checking todo moves it to 已完成紀錄 and restore puts it back', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.getByRole('checkbox', { name: '完成：繳交段考成績' }).click();
    await page.getByRole('checkbox', { name: '完成：繳交段考成績' }).waitFor({ state: 'detached' });
    await page.locator('.main-nav').getByRole('button', { name: '記事' }).click();
    await page.getByRole('tab', { name: '已完成紀錄' }).click();
    await page.locator('#todo-list').getByText('繳交段考成績').waitFor();
    await page.getByRole('button', { name: '還原：繳交段考成績' }).click();
    await page.getByRole('button', { name: '還原：繳交段考成績' }).waitFor({ state: 'detached' });
    await page.getByRole('tab', { name: '未完成' }).click();
    await page.locator('#todo-list').getByText('繳交段考成績').waitFor();
  } finally { await browser.close(); }
});

test('followup record appears on home and 結案 removes it', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    const item = page.locator('#sec-today .item', { hasText: '數學作業連續缺交' });
    await item.waitFor();
    assert.match(await item.innerText(), /追蹤/);
    await item.getByRole('button', { name: '結案' }).click();
    await item.waitFor({ state: 'detached' });
  } finally { await browser.close(); }
});

test('followup 延後 moves it to upcoming', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    const item = page.locator('#sec-today .item', { hasText: '數學作業連續缺交' });
    await item.getByRole('button', { name: '延後' }).click();
    await page.getByRole('button', { name: '確定延後' }).click();
    await page.locator('#sec-upcoming .item', { hasText: '數學作業連續缺交' }).waitFor();
  } finally { await browser.close(); }
});

test('edit todo from todos page', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('.main-nav').getByRole('button', { name: '記事' }).click();
    await page.locator('#todo-list').getByRole('button', { name: '準備班會資料', exact: true }).click();
    await page.getByLabel('標題').fill('準備班會資料（含投影片）');
    await page.getByRole('button', { name: '儲存' }).click();
    await page.locator('#todo-list').getByText('準備班會資料（含投影片）').waitFor();
  } finally { await browser.close(); }
});
