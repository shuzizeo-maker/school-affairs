'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openApp } = require('./helpers');

let server;
test.before(async () => { server = await startServer(); });
test.after(() => server && server.stop());
const band = (page) => page.locator('#marquee');

test('marquee lists 7 days of todos and calendar events, coloured by priority', async () => {
  await server.reset({ seed: true });
  const { browser, page, errors } = await openApp(server);
  try {
    await band(page).locator('.mq-item').first().waitFor();
    const text = await band(page).innerText();
    for (const s of ['繳交段考成績', '看牙醫', '校務會議', '期末考', '逾期', '急件', '重要', '普通']) assert.match(text, new RegExp(s));
    assert.ok(await band(page).locator('.mq-item.p-urgent', { hasText: '繳房屋稅' }).count() > 0);
    assert.ok(await band(page).locator('.mq-item.p-important', { hasText: '校務會議' }).count() > 0);
    assert.ok(await band(page).locator('.mq-item.p-normal', { hasText: '看牙醫' }).count() > 0);
    assert.match(await band(page).locator('.mq-item', { hasText: '看牙醫' }).first().innerText(), /個人/);
    assert.equal(await band(page).getAttribute('aria-label'), '最近 7 天的提醒');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('pause button stops the scrolling', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await band(page).locator('.mq-item').first().waitFor();
    const btn = page.getByRole('button', { name: '暫停跑馬燈' });
    await btn.click();
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.mq-track')).animationPlayState), 'paused');
    await page.getByRole('button', { name: '繼續跑馬燈' }).click();
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.mq-track')).animationPlayState), 'running');
  } finally { await browser.close(); }
});

test('reduced motion shows a static list instead of scrolling', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await band(page).locator('.mq-item').first().waitFor();
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.mq-track')).animationName), 'none');
  } finally { await browser.close(); }
});

test('clicking a todo in the marquee opens it for editing', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await band(page).locator('.mq-item').first().waitFor();
    await page.getByRole('button', { name: '暫停跑馬燈' }).click();
    await band(page).locator('.mq-item', { hasText: '繳交段考成績' }).first().click();
    await page.locator('#modal[open]', { hasText: '編輯記事' }).waitFor();
  } finally { await browser.close(); }
});

test('choose calendars in settings; unticked calendars leave the marquee', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('.main-nav').getByRole('button', { name: '設定', exact: true }).click();
    await page.getByRole('button', { name: '載入我的日曆' }).click();
    const card = page.locator('#cal-card');
    await card.locator('.cal-row').nth(2).waitFor();
    assert.equal(await card.getByRole('checkbox', { name: '顯示：學校行事曆' }).isChecked(), true);
    assert.equal(await card.getByRole('checkbox', { name: '顯示：台灣的節慶假日' }).isChecked(), false);
    await card.getByRole('checkbox', { name: '顯示：學校行事曆' }).uncheck();
    await card.getByRole('button', { name: '儲存日曆設定' }).click();
    await page.getByText('已儲存日曆設定').waitFor();
    await page.locator('.main-nav').getByRole('button', { name: '首頁', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('#marquee').innerText.includes('期末考'));
    assert.match(await band(page).innerText(), /看牙醫/);
  } finally { await browser.close(); }
});

test('marquee can be turned off', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await band(page).locator('.mq-item').first().waitFor();
    await page.locator('.main-nav').getByRole('button', { name: '設定', exact: true }).click();
    await page.getByLabel('顯示最近 7 天提醒跑馬燈').uncheck();
    assert.equal(await band(page).isVisible(), false);
    await page.reload();
    await page.locator('.main-nav').waitFor();
    await page.waitForTimeout(500);
    assert.equal(await band(page).isVisible(), false);
  } finally { await browser.close(); }
});

test('missing calendar permission shows Google’s reason and the three fix steps', async () => {
  await server.reset({ seed: true, calendarFail: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('.main-nav').getByRole('button', { name: '設定', exact: true }).click();
    await page.getByRole('button', { name: '載入我的日曆' }).click();
    const box = page.locator('#cal-list');
    await box.locator('.error-text').waitFor();
    const t = await box.innerText();
    for (const s of ['appsscript.json', 'calendar.readonly', 'testCalendar', 'You do not have permission', '新版本']) assert.match(t, new RegExp(s));
    assert.match(await band(page).innerText(), /日曆暫時讀不到|看牙醫|繳交段考成績/);
  } finally { await browser.close(); }
});

test('a missing calendar grant shows a clickable authorization link', async () => {
  await server.reset({ seed: true, calendarAuthRequired: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('.main-nav').getByRole('button', { name: '設定', exact: true }).click();
    await page.getByRole('button', { name: '載入我的日曆' }).click();
    const link = page.locator('#cal-list').getByRole('link', { name: '開啟授權連結' });
    await link.waitFor();
    assert.equal(await link.getAttribute('href'), 'https://script.google.com/macros/d/FAKE/authorize');
    assert.match(await page.locator('#cal-list').innerText(), /全選/);
    assert.match(await page.locator('#cal-list').innerText(), /myaccount\.google\.com\/connections/);
  } finally { await browser.close(); }
});

test('page content does not jump when the marquee finishes loading', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('#sec-today .item').first().waitFor();
    const before = await page.locator('#sec-today').boundingBox();
    await band(page).locator('.mq-item').first().waitFor();
    await page.waitForTimeout(200);
    const after = await page.locator('#sec-today').boundingBox();
    assert.ok(Math.abs(after.y - before.y) <= 1, 'moved ' + (after.y - before.y) + 'px');
  } finally { await browser.close(); }
});
