'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadClientLib } = require('./helpers/client-lib');

const lib = loadClientLib('cheer_lib.html');
const days = (year) => {
  const out = [];
  for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
};

test('at least 366 cheers, each with text and source, no duplicates', () => {
  assert.ok(lib.CHEERS.length >= 366, 'only ' + lib.CHEERS.length);
  const texts = lib.CHEERS.map((c) => c.t);
  assert.equal(new Set(texts).size, texts.length, 'duplicate cheer text');
  for (const c of lib.CHEERS) {
    assert.ok(c.t && c.t.length >= 4, JSON.stringify(c));
    assert.ok(c.w && c.w.length >= 2, JSON.stringify(c));
    assert.ok(!/[<>]/.test(c.t + c.w), 'no markup: ' + c.t);
  }
});

test('no cheer repeats within any year (2026–2032, including leap years)', () => {
  for (let y = 2026; y <= 2032; y++) {
    const idx = days(y).map((d) => lib.cheerIndex(d));
    assert.equal(new Set(idx).size, idx.length, 'repeat in ' + y);
    assert.ok(idx.every((i) => i >= 0 && i < lib.CHEERS.length));
  }
});

test('the same day always gives the same card; next year starts elsewhere', () => {
  assert.equal(lib.cheerIndex('2026-12-11'), lib.cheerIndex('2026-12-11'));
  assert.notEqual(lib.cheerIndex('2026-01-01'), lib.cheerIndex('2027-01-01'));
});

test('cheerFor returns quote, source and a mascot for the day', () => {
  const c = lib.cheerFor('2026-12-11');
  assert.ok(c.t && c.w);
  assert.ok(lib.MASCOTS[c.mascot]);
  assert.match(lib.mascotSvg(c.mascot), /^<svg[^>]+viewBox="0 0 200 200"/);
});

test('12 original mascots, every one renders an svg with a name', () => {
  const ids = Object.keys(lib.MASCOTS);
  assert.equal(ids.length, 12);
  for (const id of ids) {
    assert.ok(lib.MASCOTS[id].name);
    const svg = lib.mascotSvg(id);
    assert.match(svg, /<svg[\s\S]*<\/svg>$/);
    assert.match(svg, /aria-hidden="true"/);
  }
});

test('mascots rotate so neighbouring days differ', () => {
  const a = lib.cheerFor('2026-12-11').mascot, b = lib.cheerFor('2026-12-12').mascot;
  assert.notEqual(a, b);
});
