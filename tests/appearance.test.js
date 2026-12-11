'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv } = require('./helpers/gas-env');
const { loadClientLib } = require('./helpers/client-lib');

function setup() {
  const env = createGasEnv({ today: '2026-11-30' });
  env.ctx.api_bootstrap();
  env.ctx.api_setupProfile({ displayName: '王老師', role: 'homeroom' });
  return env;
}

test('bootstrap returns default appearance', () => {
  const { ctx, plain } = setup();
  assert.deepEqual(plain(ctx.api_bootstrap().appearance), { theme: 'celadon', font: 'noto-sans', size: 'm' });
});

test('saveAppearance stores choices and bootstrap returns them', () => {
  const { ctx, plain } = setup();
  ctx.api_saveAppearance({ theme: 'random', font: 'wenkai', size: 'xl' });
  assert.deepEqual(plain(ctx.api_bootstrap().appearance), { theme: 'random', font: 'wenkai', size: 'xl' });
});

test('saveAppearance rejects unknown values', () => {
  const { ctx } = setup();
  assert.throws(() => ctx.api_saveAppearance({ theme: 'neon', font: 'wenkai', size: 'm' }), /版型/);
  assert.throws(() => ctx.api_saveAppearance({ theme: 'sky', font: 'comic', size: 'm' }), /字型/);
  assert.throws(() => ctx.api_saveAppearance({ theme: 'sky', font: 'wenkai', size: 'huge' }), /大小/);
});

test('server and client agree on theme, font and size ids', () => {
  const { ctx, plain } = createGasEnv();
  const lib = loadClientLib();
  const ids = (o) => Object.keys(o).sort();
  assert.deepEqual(plain(ctx.APPEARANCE.themes).slice().sort(), ids(lib.THEMES).concat('random').sort());
  assert.deepEqual(plain(ctx.APPEARANCE.fonts).slice().sort(), ids(lib.FONTS));
  assert.deepEqual(plain(ctx.APPEARANCE.sizes).slice().sort(), ids(lib.SIZES));
});

test('at least 15 themes plus random, 10 fonts, 5 sizes', () => {
  const lib = loadClientLib();
  assert.ok(Object.keys(lib.THEMES).length >= 15);
  assert.equal(Object.keys(lib.FONTS).length, 10);
  assert.equal(Object.keys(lib.SIZES).length, 5);
});

test('every non-default theme defines all color tokens', () => {
  const lib = loadClientLib();
  const need = ['bg', 'surface', 'surface-2', 'border', 'text', 'muted', 'primary', 'primary-ink', 'primary-soft',
    'danger', 'danger-soft', 'urgent', 'important', 'normal', 'followup', 'personal', 'personal-soft', 'topbar-bg', 'topbar-ink', 'topbar-muted'];
  for (const [id, t] of Object.entries(lib.THEMES)) {
    if (id === 'celadon') continue;
    for (const k of need) assert.ok(t.vars[k], id + ' missing --' + k);
    assert.ok(t.name && (t.scheme === 'light' || t.scheme === 'dark'), id);
  }
});

test('text and accent colors have readable contrast in every theme', () => {
  const lib = loadClientLib();
  const lum = (hex) => {
    const c = hex.replace('#', '').match(/../g).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const [id, t] of Object.entries(lib.THEMES)) {
    if (id === 'celadon') continue;
    const v = t.vars;
    assert.ok(ratio(v.text, v.surface) >= 7, id + ' text/surface ' + ratio(v.text, v.surface).toFixed(2));
    assert.ok(ratio(v.muted, v.surface) >= 4.5, id + ' muted/surface ' + ratio(v.muted, v.surface).toFixed(2));
    assert.ok(ratio(v['primary-ink'], v.primary) >= 4.5, id + ' button text ' + ratio(v['primary-ink'], v.primary).toFixed(2));
    assert.ok(ratio(v.primary, v.surface) >= 3, id + ' accent/surface ' + ratio(v.primary, v.surface).toFixed(2));
  }
});

test('pickRandomTheme never repeats the previous theme', () => {
  const lib = loadClientLib();
  for (let i = 0; i < 50; i++) {
    const t = lib.pickRandomTheme('sky');
    assert.ok(t !== 'sky' && t !== 'random' && lib.THEMES[t]);
  }
});
