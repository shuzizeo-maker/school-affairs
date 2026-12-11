'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openApp } = require('./helpers');

let server;
test.before(async () => { server = await startServer(); });
test.after(() => server && server.stop());

const panel = (page) => page.locator('#modal');
async function openPanel(page) {
  await page.locator('.main-nav').waitFor();
  await page.getByRole('button', { name: '外觀設定' }).click();
  await panel(page).getByRole('radiogroup', { name: '版型' }).waitFor();
}
const themeOf = (page) => page.evaluate(() => document.documentElement.getAttribute('data-tw-theme'));

test('panel offers 17 themes plus random, 10 fonts and 5 sizes', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await openPanel(page);
    assert.equal(await panel(page).getByRole('radiogroup', { name: '版型' }).getByRole('radio').count(), 18);
    assert.equal(await panel(page).getByRole('radiogroup', { name: '字型' }).getByRole('radio').count(), 10);
    assert.equal(await panel(page).getByRole('radiogroup', { name: '字體大小' }).getByRole('radio').count(), 5);
  } finally { await browser.close(); }
});

test('choosing 夜空 previews immediately and persists after reload', async () => {
  await server.reset({ seed: true });
  const { browser, page, errors } = await openApp(server);
  try {
    await openPanel(page);
    await panel(page).getByRole('radio', { name: /夜空/ }).click();
    assert.equal(await themeOf(page), 'night');
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(14, 20, 36)');
    await panel(page).getByRole('button', { name: '儲存' }).click();
    await page.getByText('已儲存外觀').waitFor();
    await page.reload();
    await page.locator('.main-nav').waitFor();
    await page.waitForFunction(() => document.documentElement.getAttribute('data-tw-theme') === 'night');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('取消 reverts the preview', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await openPanel(page);
    await panel(page).getByRole('radio', { name: /櫻花/ }).click();
    assert.equal(await themeOf(page), 'sakura');
    await panel(page).getByRole('button', { name: '取消' }).click();
    assert.equal(await themeOf(page), 'celadon');
  } finally { await browser.close(); }
});

test('font and size apply to the page', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await openPanel(page);
    await panel(page).getByRole('radiogroup', { name: '字型' }).getByRole('radio', { name: /霞鶩文楷/ }).click();
    await panel(page).getByRole('radiogroup', { name: '字體大小' }).getByRole('radio', { name: /超大/ }).click();
    assert.match(await page.evaluate(() => getComputedStyle(document.body).fontFamily), /LXGW WenKai TC/);
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '22.4px');
    assert.equal(await page.locator('link#tw-font-wenkai[href*="LXGW+WenKai+TC:wght"]').count(), 1);
  } finally { await browser.close(); }
});

test('random theme changes on every open and is never the default', async () => {
  await server.reset({ seed: true });
  await server.api('api_saveAppearance', { theme: 'random', font: 'noto-sans', size: 'm' });
  const { browser, page } = await openApp(server);
  try {
    const seen = [];
    for (let i = 0; i < 3; i++) {
      if (i) await page.reload();
      await page.locator('.main-nav').waitFor();
      seen.push(await themeOf(page));
    }
    for (const t of seen) assert.ok(t && t !== 'random' && t !== 'celadon', t);
    assert.notEqual(seen[0], seen[1]);
    assert.notEqual(seen[1], seen[2]);
  } finally { await browser.close(); }
});

test('largest size and darkest theme still fit a phone screen', async () => {
  await server.reset({ seed: true });
  await server.api('api_saveAppearance', { theme: 'ink', font: 'goround', size: 'xxl' });
  const { browser, page } = await openApp(server, { viewport: { width: 390, height: 844 } });
  try {
    for (const name of ['首頁', '記事', '新增事務', '設定']) {
      await page.locator('.main-nav').getByRole('button', { name, exact: true }).click();
      await page.waitForTimeout(500);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(over <= 0, name + ' overflows ' + over + 'px');
    }
  } finally { await browser.close(); }
});

test('settings page links to the appearance panel', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('.main-nav').getByRole('button', { name: '設定', exact: true }).click();
    await page.getByRole('button', { name: '變更外觀' }).click();
    await panel(page).getByRole('radiogroup', { name: '版型' }).waitFor();
  } finally { await browser.close(); }
});
