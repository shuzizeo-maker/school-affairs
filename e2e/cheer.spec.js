'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openApp } = require('./helpers');

let server;
test.before(async () => { server = await startServer(); });
test.after(() => server && server.stop());
const card = (page) => page.locator('#modal[open] .cheer-card');

test('first open of the day shows today’s encouragement card with a mascot, once', async () => {
  await server.reset({ seed: true });
  const { browser, page, errors } = await openApp(server, { cheer: true });
  try {
    await card(page).waitFor();
    const expected = await page.evaluate(() => cheerFor(todayLocal()));
    const text = await card(page).innerText();
    assert.ok(text.includes(expected.t), 'quote shown');
    assert.ok(text.includes(expected.w), 'source shown');
    assert.equal(await card(page).locator('svg').count(), 1);
    await page.getByRole('button', { name: '今天也一起加油！' }).click();
    await page.reload();
    await page.locator('#sec-today .item').first().waitFor();
    await page.waitForTimeout(400);
    assert.equal(await card(page).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('the encouragement card comes first, then today’s reminders', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server, { cheer: true, notice: true });
  try {
    await card(page).waitFor();
    assert.equal(await page.locator('#modal[open]', { hasText: '今日提醒' }).count(), 0);
    await page.getByRole('button', { name: '今天也一起加油！' }).click();
    await page.locator('#modal[open]', { hasText: '今日提醒' }).waitFor();
  } finally { await browser.close(); }
});

test('home button reopens the card any time', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('#sec-today .item').first().waitFor();
    await page.getByRole('button', { name: '今日鼓勵' }).click();
    await card(page).waitFor();
  } finally { await browser.close(); }
});

test('turning the card off in settings stops it', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('.main-nav').getByRole('button', { name: '設定', exact: true }).click();
    await page.getByLabel('開啟系統時顯示每日鼓勵卡').uncheck();
    await page.evaluate(() => localStorage.removeItem('tw.cheerDate'));
    await page.reload();
    await page.locator('#sec-today .item').first().waitFor();
    await page.waitForTimeout(400);
    assert.equal(await card(page).count(), 0);
  } finally { await browser.close(); }
});

test('card fits a phone screen', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server, { cheer: true, viewport: { width: 375, height: 667 } });
  try {
    await card(page).waitFor();
    const box = await page.locator('#modal').boundingBox();
    assert.ok(box.width <= 375 && box.height <= 667, JSON.stringify(box));
    assert.ok(await page.getByRole('button', { name: '今天也一起加油！' }).isVisible());
  } finally { await browser.close(); }
});
