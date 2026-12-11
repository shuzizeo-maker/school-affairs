'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv } = require('./helpers/gas-env');

test('getAppUrl returns the deployed web app address', () => {
  const { ctx } = createGasEnv();
  assert.equal(ctx.api_getAppUrl(), 'https://script.google.com/macros/s/FAKE-DEPLOYMENT/exec');
});

test('getAppUrl returns empty text when the script is not deployed', () => {
  const { ctx } = createGasEnv();
  ctx.ScriptApp.getService = () => ({ getUrl: () => null });
  assert.equal(ctx.api_getAppUrl(), '');
});

function fakeHtml(calls) {
  const out = {};
  for (const k of ['evaluate', 'setTitle', 'addMetaTag', 'setFaviconUrl']) {
    out[k] = (...a) => { calls.push([k, ...a]); return out; };
  }
  return { createTemplateFromFile: () => out };
}

test('doGet uses the app icon when APP_ICON_URL is set', () => {
  const { ctx } = createGasEnv();
  const calls = [];
  ctx.HtmlService = fakeHtml(calls);
  ctx.APP_ICON_URL = 'https://example.netlify.app/app-icon-192.png';
  ctx.doGet();
  assert.deepEqual(calls.find((c) => c[0] === 'setFaviconUrl'), ['setFaviconUrl', 'https://example.netlify.app/app-icon-192.png']);
});

test('doGet skips the icon when APP_ICON_URL is empty', () => {
  const { ctx } = createGasEnv();
  const calls = [];
  ctx.HtmlService = fakeHtml(calls);
  ctx.APP_ICON_URL = '';
  ctx.doGet();
  assert.equal(calls.filter((c) => c[0] === 'setFaviconUrl').length, 0);
  assert.ok(calls.some((c) => c[0] === 'setTitle' && c[1] === '教師工作台'));
});

test('APP_ICON_URL points at the icon on the Netlify site and the file ships with the site', () => {
  const fs = require('fs');
  const path = require('path');
  const { ctx } = createGasEnv();
  assert.equal(ctx.APP_ICON_URL, 'https://school-affairs-teaching.netlify.app/app-icon-192.png');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'site', 'app-icon-192.png')));
});

test('bootstrap returns the school emblem address', () => {
  const { ctx, plain } = createGasEnv();
  assert.equal(plain(ctx.api_bootstrap()).logoUrl, 'https://school-affairs-teaching.netlify.app/school-logo-192.png');
  const fs = require('fs');
  const path = require('path');
  for (const s of [32, 64, 192, 512]) assert.ok(fs.existsSync(path.join(__dirname, '..', 'site', 'school-logo-' + s + '.png')), s);
});
