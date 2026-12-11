'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openApp } = require('./helpers');

let server;
test.before(async () => { server = await startServer(); });
test.after(() => server && server.stop());

test('settings shows the desktop app card with the system address and per-browser steps', async () => {
  await server.reset({ seed: true });
  const { browser, page, errors } = await openApp(server);
  try {
    await page.locator('.main-nav').getByRole('button', { name: '設定', exact: true }).click();
    const card = page.locator('#desktop-card');
    await card.waitFor();
    assert.equal(await card.getByLabel('系統網址').inputValue(), 'https://script.google.com/macros/s/FAKE-DEPLOYMENT/exec');
    for (const tab of ['Chrome', 'Edge', 'Mac Safari', '手機']) {
      await card.getByRole('tab', { name: tab }).click();
      assert.ok((await card.locator('[role=tabpanel]').innerText()).length > 40, tab);
    }
    await card.getByRole('tab', { name: 'Chrome' }).click();
    assert.match(await card.locator('[role=tabpanel]').innerText(), /在視窗中開啟/);
    await card.getByRole('tab', { name: 'Edge' }).click();
    assert.match(await card.locator('[role=tabpanel]').innerText(), /將此網站安裝為應用程式/);
    await card.getByRole('button', { name: '複製網址' }).click();
    await page.locator('.toast', { hasText: /已複製|請按/ }).waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
