'use strict';
// 啟動本機預覽伺服器並提供 Playwright 瀏覽器，供冒煙測試使用。
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

let seq = 0;
async function startServer() {
  const port = 8800 + (process.pid % 100) + (seq++);
  const proc = spawn(process.execPath, [path.join(__dirname, '..', 'dev', 'preview-server.js')], {
    env: Object.assign({}, process.env, { PORT: String(port) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('preview server did not start:\n' + log)), 8000);
    proc.stdout.on('data', (d) => { log += d; if (String(d).includes('listening')) { clearTimeout(t); resolve(); } });
    proc.stderr.on('data', (d) => { log += d; });
    proc.on('exit', (c) => reject(new Error('preview server exited ' + c + '\n' + log)));
  });
  const url = 'http://127.0.0.1:' + port + '/';
  return {
    url,
    async reset(opts = {}) {
      const r = await fetch(url + '__reset', { method: 'POST', body: JSON.stringify(opts) });
      if (!r.ok) throw new Error('reset failed: ' + (await r.text()));
    },
    async api(fn, ...args) {
      const r = await fetch(url + 'api/' + fn, { method: 'POST', body: JSON.stringify(args) });
      const j = await r.json();
      if (j.error) throw new Error(j.error);
      return j.result;
    },
    stop() { proc.kill(); },
  };
}

async function suppressDailyNotice(page) {
  await page.addInitScript(() => {
    try {
      const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      localStorage.setItem('tw.dailyNotice', d);
      localStorage.setItem('tw.cheerDate', d);
    } catch (e) { /* ignore */ }
  });
}

async function openApp(server, opts = {}) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: opts.viewport || { width: 1280, height: 860 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  if (!opts.notice || !opts.cheer) {
    await page.addInitScript((o) => {
      try {
        const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        if (!o.notice) localStorage.setItem('tw.dailyNotice', d);
        if (!o.cheer) localStorage.setItem('tw.cheerDate', d);
      } catch (e) { /* ignore */ }
    }, { notice: !!opts.notice, cheer: !!opts.cheer });
  }
  await page.goto(server.url);
  return { browser, page, errors };
}

module.exports = { startServer, openApp, suppressDailyNotice };
