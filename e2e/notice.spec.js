'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openApp } = require('./helpers');

let server;
test.before(async () => { server = await startServer(); });
test.after(() => server && server.stop());
const notice = (page) => page.locator('#modal[open]', { hasText: '今日提醒' });

test('first open of the day shows the reminder with due-today emphasised, only once', async () => {
  await server.reset({ seed: true });
  const { browser, page, errors } = await openApp(server, { notice: true });
  try {
    await notice(page).waitFor();
    const due = page.locator('#notice-today');
    assert.match(await due.innerText(), /今天到期/);
    assert.match(await due.innerText(), /繳交段考成績/);
    assert.match(await due.innerText(), /數學作業連續缺交/);
    assert.match(await page.locator('#notice-overdue').innerText(), /填報學生輔導資料/);
    assert.match(await page.locator('#notice-overdue').innerText(), /原訂/);
    await page.getByRole('button', { name: '知道了' }).click();
    await page.reload();
    await page.locator('#sec-today .item').first().waitFor();
    await page.waitForTimeout(400);
    assert.equal(await notice(page).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('ticking a todo in the reminder marks it done', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server, { notice: true });
  try {
    await notice(page).waitFor();
    await page.locator('#modal').getByRole('checkbox', { name: '完成：繳交段考成績' }).check();
    await page.locator('#modal').getByText('已完成').first().waitFor();
    await page.getByRole('button', { name: '知道了' }).click();
    await page.locator('#sec-today .item', { hasText: '繳交段考成績' }).waitFor({ state: 'detached' });
  } finally { await browser.close(); }
});

test('bell button reopens the reminder any time', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('#sec-today .item').first().waitFor();
    assert.equal(await notice(page).count(), 0);
    await page.getByRole('button', { name: '今日提醒' }).click();
    await notice(page).waitFor();
  } finally { await browser.close(); }
});

test('no popup when nothing is due today or overdue', async () => {
  await server.reset({});
  await server.api('api_bootstrap');
  await server.api('api_setupProfile', { displayName: '測試', role: 'admin' });
  const { browser, page } = await openApp(server, { notice: true });
  try {
    await page.locator('#sec-today').waitFor();
    await page.waitForTimeout(500);
    assert.equal(await notice(page).count(), 0);
  } finally { await browser.close(); }
});

test('turning the daily reminder off in settings stops the popup', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server, { notice: true });
  try {
    await notice(page).waitFor();
    await page.getByRole('button', { name: '知道了' }).click();
    await page.locator('.main-nav').getByRole('button', { name: '設定', exact: true }).click();
    await page.getByLabel('開啟系統時顯示今日提醒').uncheck();
    await page.evaluate(() => localStorage.removeItem('tw.dailyNotice'));
    await page.reload();
    await page.locator('#sec-today .item').first().waitFor();
    await page.waitForTimeout(500);
    assert.equal(await notice(page).count(), 0);
  } finally { await browser.close(); }
});
