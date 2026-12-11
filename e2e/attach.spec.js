'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startServer, openApp } = require('./helpers');

let server;
test.before(async () => { server = await startServer(); });
test.after(() => server && server.stop());
const modal = (page) => page.locator('#modal');

test('upload attachments to a new todo, see them on home and in the editor', async () => {
  await server.reset({ seed: true });
  const { browser, page, errors } = await openApp(server);
  try {
    await page.locator('#sec-today .item').first().waitFor();
    await page.getByRole('button', { name: '＋ 新增記事' }).click();
    await page.getByLabel('標題').fill('段考監考安排');
    await modal(page).getByLabel('上傳附件').setInputFiles([
      { name: '監考表.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') },
      { name: '座位圖.png', mimeType: 'image/png', buffer: Buffer.from('png-bytes') },
    ]);
    await modal(page).locator('#td-files li', { hasText: '座位圖.png' }).waitFor();
    assert.equal(await modal(page).locator('#td-files li').count(), 2);
    await modal(page).getByRole('button', { name: '儲存' }).click();
    const item = page.locator('#sec-today .item', { hasText: '段考監考安排' });
    await item.waitFor();
    assert.match(await item.innerText(), /📎\s*2/);
    await item.getByRole('button', { name: '段考監考安排' }).click();
    const link = modal(page).getByRole('link', { name: '監考表.pdf' });
    await link.waitFor();
    assert.match(await link.getAttribute('href'), /^https:\/\/drive\.google\.com\//);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('removing an attachment and saving drops it from the todo', async () => {
  await server.reset({ seed: true });
  const a = await server.api('api_uploadAttachment', { name: '舊檔.txt', mimeType: 'text/plain', base64: Buffer.from('x').toString('base64') });
  const today = (await server.api('api_getHome')).today;
  await server.api('api_saveTodo', { title: '有附件的記事', dueDate: today, attachments: [a] });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('#sec-today').getByRole('button', { name: '有附件的記事' }).click();
    await modal(page).getByRole('button', { name: '移除：舊檔.txt' }).click();
    await modal(page).getByRole('button', { name: '儲存' }).click();
    await page.locator('#sec-today .item', { hasText: '有附件的記事' }).waitFor();
    const todos = await server.api('api_listTodos', { done: false });
    assert.equal(todos.find((t) => t.title === '有附件的記事').attachments.length, 0);
  } finally { await browser.close(); }
});

test('files over 10 MB are refused before uploading', async () => {
  await server.reset({ seed: true });
  const { browser, page } = await openApp(server);
  try {
    await page.locator('#sec-today .item').first().waitFor();
    await page.getByRole('button', { name: '＋ 新增記事' }).click();
    await modal(page).getByLabel('上傳附件').setInputFiles({ name: '影片.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(10 * 1024 * 1024 + 10) });
    await modal(page).locator('#td-err', { hasText: '10 MB' }).waitFor();
    assert.equal(await modal(page).locator('#td-files li').count(), 0);
  } finally { await browser.close(); }
});
