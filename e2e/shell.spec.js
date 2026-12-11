'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openApp } = require('./helpers');

let server;
test.before(async () => { server = await startServer(); });
test.after(() => server && server.stop());

async function finishWizard(page, roleLabel) {
  await page.getByText('歡迎使用教師工作台').waitFor();
  await page.getByLabel('顯示名稱').fill('測試老師');
  await page.getByRole('button', { name: roleLabel }).click();
  await page.getByRole('button', { name: '開始使用' }).click();
  await page.locator('.main-nav').waitFor();
}

test('first run shows wizard', async () => {
  await server.reset({});
  const { browser, page, errors } = await openApp(server);
  try {
    await page.getByText('歡迎使用教師工作台').waitFor();
    assert.equal(await page.locator('.main-nav').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('wizard requires a name', async () => {
  await server.reset({});
  const { browser, page } = await openApp(server);
  try {
    await page.getByText('歡迎使用教師工作台').waitFor();
    await page.getByRole('button', { name: /導師/ }).click();
    await page.getByRole('button', { name: '開始使用' }).click();
    await page.getByText('請輸入顯示名稱').waitFor();
  } finally { await browser.close(); }
});

test('choosing 行政 shows 業務日誌 and hides 班級與名冊', async () => {
  await server.reset({});
  const { browser, page, errors } = await openApp(server);
  try {
    await finishWizard(page, /行政/);
    const nav = await page.locator('.main-nav').innerText();
    assert.match(nav, /業務日誌/);
    assert.doesNotMatch(nav, /班級與名冊/);
    assert.doesNotMatch(nav, /加扣分/);
    assert.equal(await page.locator('#unit-select').isVisible(), false);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('choosing 導師 shows 親師溝通 nav item', async () => {
  await server.reset({});
  const { browser, page } = await openApp(server);
  try {
    await finishWizard(page, /導師/);
    const nav = await page.locator('.main-nav').innerText();
    assert.match(nav, /親師溝通/);
    assert.match(nav, /班級與名冊/);
  } finally { await browser.close(); }
});

test('choosing 科任 names roster 授課班級', async () => {
  await server.reset({});
  const { browser, page } = await openApp(server);
  try {
    await finishWizard(page, /科任/);
    const nav = await page.locator('.main-nav').innerText();
    assert.match(nav, /授課班級/);
    assert.doesNotMatch(nav, /親師溝通/);
  } finally { await browser.close(); }
});

test('seeded homeroom opens on home with unit selector', async () => {
  await server.reset({ seed: true });
  const { browser, page, errors } = await openApp(server);
  try {
    await page.locator('.main-nav').waitFor();
    assert.equal(await page.locator('.main-nav [aria-current="page"]').innerText(), '首頁');
    assert.match(await page.locator('#unit-select').innerText(), /703/);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('no horizontal scroll at 390px width', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server, { viewport: { width: 390, height: 844 } });
  try {
    await page.locator('.main-nav').waitFor();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(over <= 0, 'overflow ' + over + 'px');
  } finally { await browser.close(); }
});

test('footer shows version, credit and CC license on wizard and app', async () => {
  await server.reset({});
  const { browser, page } = await openApp(server);
  try {
    const foot = page.locator('.app-footer');
    await foot.waitFor();
    for (const s of ['v1.8.0', '原創：萬城多學與AI協作', 'CC BY-NC-SA 4.0']) assert.match(await foot.innerText(), new RegExp(s));
    await page.getByLabel('顯示名稱').fill('測試');
    await page.getByRole('button', { name: /行政/ }).click();
    await page.getByRole('button', { name: '開始使用' }).click();
    await page.locator('.main-nav').waitFor();
    assert.match(await page.locator('.app-footer').innerText(), /萬城多學/);
    assert.equal(await page.locator('.app-footer a[href*="creativecommons.org/licenses/by-nc-sa/4.0"]').count(), 1);
  } finally { await browser.close(); }
});

test('top bar shows the school emblem, and falls back to the default mark when it cannot load', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('.main-nav').waitFor();
    const logo = page.locator('.brand img[alt="校徽"]');
    assert.equal(await logo.count(), 1);
    assert.match(await logo.getAttribute('src'), /school-logo-192\.png$/);
    // 這個測試環境連不到 netlify.app，圖片會載入失敗 → 應改顯示預設圖示
    await page.waitForFunction(() => {
      const img = document.querySelector('.brand img');
      return img && img.complete && (img.naturalWidth > 0 || img.hidden);
    });
    const ok = await page.evaluate(() => { const i = document.querySelector('.brand img'); return i.naturalWidth > 0 || (i.hidden && !document.querySelector('.brand .brand-mark').hidden); });
    assert.ok(ok);
  } finally { await browser.close(); }
});
