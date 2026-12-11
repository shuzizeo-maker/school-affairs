'use strict';
// 教學網站（site/，部署到 Netlify）的冒煙測試：先建置，再以靜態伺服器提供 site/。
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { suppressDailyNotice } = require('./helpers');

const SITE = path.join(__dirname, '..', 'site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
let server, base, browser;

test.before(async () => {
  execFileSync(process.execPath, [path.join(__dirname, '..', 'dev', 'build-site.js')]);
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(SITE, p);
    if (!f.startsWith(SITE) || !fs.existsSync(f)) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    res.end(fs.readFileSync(f));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port + '/';
  browser = await chromium.launch();
});
test.after(async () => { if (browser) await browser.close(); if (server) server.close(); });

async function open(url, viewport) {
  const page = await browser.newPage({ viewport: viewport || { width: 1280, height: 860 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await suppressDailyNotice(page);
  await page.goto(base + url);
  return { page, errors };
}

test('landing page links to demo, install and guide and shows credit, license and version', async () => {
  const { page, errors } = await open('');
  for (const href of ['demo/', 'install.html', 'guide.html']) assert.ok(await page.locator('a[href^="' + href + '"]').count() > 0, href);
  const foot = await page.locator('footer').innerText();
  for (const s of ['v1.8.0', '原創：萬城多學與AI協作', 'CC BY-NC-SA 4.0']) assert.match(foot, new RegExp(s));
  await page.getByRole('tab', { name: '行政' }).click();
  assert.match(await page.locator('#role-panel').innerText(), /業務日誌/);
  assert.deepEqual(errors, []);
  await page.close();
});

test('install page loads all three files for copying', async () => {
  const { page, errors } = await open('install.html');
  for (const name of ['appsscript.json', 'Code.gs', 'index.html']) {
    await page.getByRole('button', { name: '複製 ' + name }).and(page.locator(':enabled')).waitFor();
  }
  const code = await page.locator('textarea[aria-label="Code.gs 的完整內容"]').inputValue();
  assert.ok(code.startsWith('/**') && code.includes('v1.8.0') && code.includes('function doGet'));
  assert.deepEqual(errors, []);
  await page.close();
});

test('install troubleshooting search filters the table', async () => {
  const { page } = await open('install.html');
  await page.getByLabel('搜尋錯誤訊息').fill('封鎖');
  assert.equal(await page.locator('#trouble tbody tr:visible').count(), 1);
  await page.getByLabel('搜尋錯誤訊息').fill('');
  assert.ok(await page.locator('#trouble tbody tr:visible').count() > 5);
  await page.close();
});

test('guide role filter hides homeroom-only sections for 行政', async () => {
  const { page, errors } = await open('guide.html');
  assert.equal(await page.locator('#sec-parent').isVisible(), true);
  await page.getByRole('radio', { name: '行政' }).click();
  assert.equal(await page.locator('#sec-parent').isVisible(), false);
  assert.equal(await page.locator('#sec-todos').isVisible(), true);
  assert.deepEqual(errors, []);
  await page.close();
});

test('demo seeded as homeroom shows reminders and can add a todo', async () => {
  const { page, errors } = await open('demo/?role=homeroom');
  await page.locator('#sec-today .item').first().waitFor();
  assert.match(await page.locator('.demo-banner').innerText(), /試玩/);
  await page.getByRole('button', { name: '＋ 新增記事' }).click();
  await page.getByLabel('標題').fill('試玩新增的記事');
  await page.getByRole('radio', { name: '急件' }).click();
  await page.locator('#modal').getByRole('button', { name: '儲存' }).click();
  await page.locator('#sec-today', { hasText: '試玩新增的記事' }).waitFor();
  assert.deepEqual(errors, []);
  await page.close();
});

test('demo export explains it needs the installed version', async () => {
  const { page } = await open('demo/?role=homeroom&page=query');
  await page.locator('.rec-card').first().waitFor();
  await page.getByRole('button', { name: '匯出 PDF' }).click();
  await page.locator('.toast', { hasText: '試玩版' }).waitFor();
  await page.close();
});

test('demo roles: admin shows 業務日誌, new shows the wizard, page param opens that page', async () => {
  let r = await open('demo/?role=admin');
  await r.page.locator('.main-nav', { hasText: '業務日誌' }).waitFor();
  await r.page.close();
  r = await open('demo/?role=new');
  await r.page.getByText('歡迎使用教師工作台').waitFor();
  await r.page.close();
  r = await open('demo/?role=subject&page=points');
  await r.page.locator('#board').waitFor();
  assert.match(await r.page.locator('#unit-select').innerText(), /801/);
  await r.page.close();
});

test('no horizontal scroll at 390px on every page', async () => {
  for (const url of ['', 'install.html', 'guide.html', 'demo/?role=homeroom']) {
    const { page } = await open(url, { width: 390, height: 844 });
    await page.waitForTimeout(url.startsWith('demo') ? 800 : 200);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(over <= 0, url + ' overflows ' + over + 'px');
    await page.close();
  }
});

test('guide explains work/personal and weekly completion; demo has personal todos', async () => {
  let r = await open('guide.html');
  assert.match(await r.page.locator('#sec-todos').innerText(), /個人生活/);
  assert.match(await r.page.locator('#sec-weekly').innerText(), /完成率/);
  await r.page.close();
  r = await open('demo/?role=homeroom');
  await r.page.locator('#sec-today .item').first().waitFor();
  assert.ok(await r.page.locator('.area-tag.personal').count() > 0);
  assert.match(await r.page.locator('.week-line').innerText(), /個人生活 \d+%/);
  await r.page.close();
});

test('guide explains appearance settings and demo has the appearance button', async () => {
  let r = await open('guide.html');
  const t = await r.page.locator('#sec-appearance').innerText();
  for (const s of ['版型', '隨機', '字型', '字體大小']) assert.match(t, new RegExp(s));
  await r.page.close();
  r = await open('demo/?role=homeroom');
  await r.page.getByRole('button', { name: '外觀設定' }).click();
  await r.page.locator('#modal').getByRole('radiogroup', { name: '版型' }).waitFor();
  await r.page.close();
});

test('guide covers attachments and the daily reminder; demo shows the reminder on first open', async () => {
  let r = await open('guide.html');
  assert.match(await r.page.locator('#sec-todos').innerText(), /附件/);
  assert.match(await r.page.locator('#sec-home').innerText(), /今日提醒/);
  await r.page.close();
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  await page.goto(base + 'demo/?role=homeroom');
  await page.locator('#modal[open] .cheer-card').waitFor();
  await page.getByRole('button', { name: '今天也一起加油！' }).click();
  await page.locator('#modal[open]', { hasText: '今日提醒' }).waitFor();
  assert.match(await page.locator('#notice-today').innerText(), /今天到期/);
  await page.close();
});

test('install and guide explain the desktop app; site has an icon', async () => {
  let r = await open('install.html');
  assert.match(await r.page.locator('[data-step="12"]').innerText(), /桌面/);
  assert.equal(await r.page.locator('link[rel="icon"]').count(), 1);
  await r.page.close();
  r = await open('guide.html');
  const t = await r.page.locator('#sec-desktop').innerText();
  for (const s of ['Chrome', 'Edge', '在視窗中開啟', '工作列']) assert.match(t, new RegExp(s));
  await r.page.close();
});

test('site header and footer show the school emblem; demo top bar shows it too', async () => {
  let r = await open('');
  assert.equal(await r.page.locator('.site-head img[alt="校徽"]').count(), 1);
  assert.equal(await r.page.locator('footer img[alt="校徽"]').count(), 1);
  const w = await r.page.evaluate(() => document.querySelector('.site-head img[alt="校徽"]').naturalWidth);
  assert.ok(w > 0, 'emblem loads on the site');
  await r.page.close();
  r = await open('demo/?role=homeroom');
  await r.page.locator('.main-nav').waitFor();
  await r.page.waitForFunction(() => { const i = document.querySelector('.brand img[alt="校徽"]'); return i && i.complete && i.naturalWidth > 0; });
  await r.page.close();
});

test('demo shows the marquee with calendar events and the calendar settings', async () => {
  const r = await open('demo/?role=homeroom');
  await r.page.locator('#marquee .mq-item').first().waitFor();
  const t = await r.page.locator('#marquee').innerText();
  for (const s of ['看牙醫', '鋼琴發表會', '校務會議']) assert.match(t, new RegExp(s));
  await r.page.locator('.main-nav').getByRole('button', { name: '設定', exact: true }).click();
  await r.page.getByRole('button', { name: '載入我的日曆' }).click();
  await r.page.locator('#cal-card .cal-row').nth(3).waitFor();
  await r.page.close();
});

test('guide explains Google Calendar and the marquee', async () => {
  const r = await open('guide.html');
  const t = await r.page.locator('#sec-calendar').innerText();
  for (const s of ['載入我的日曆', '跑馬燈', '【急】', '唯讀|只會讀取', '急件', '重要', '普通']) assert.match(t, new RegExp(s));
  await r.page.close();
});

test('guide tells how to grant calendar access with appsscript.json and testCalendar', async () => {
  const r = await open('guide.html');
  const t = await r.page.locator('#sec-calendar').innerText();
  for (const s of ['appsscript.json', 'calendar.readonly', 'testCalendar', '新版本']) assert.match(t, new RegExp(s));
  await r.page.close();
});

test('guide explains re-granting calendar access when the box was not ticked', async () => {
  const r = await open('guide.html');
  const t = await r.page.locator('#sec-calendar').innerText();
  for (const s of ['myaccount.google.com/connections', '全選']) assert.match(t, new RegExp(s));
  await r.page.close();
});

test('guide explains the daily encouragement card', async () => {
  const r = await open('guide.html');
  const t = await r.page.locator('#sec-cheer').innerText();
  for (const s of ['鼓勵卡', '不會重複', '今日鼓勵', '366']) assert.match(t, new RegExp(s));
  await r.page.close();
});
