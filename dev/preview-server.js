'use strict';
/**
 * 本機預覽伺服器：用 tests/helpers/gas-env.js 的模擬環境當後端，
 * 讓網頁介面不必部署到 Google 也能開發與測試。
 *
 *   node dev/preview-server.js [--seed] [--today=2026-11-26]
 *   PORT 環境變數指定埠號（預設 8787）
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createGasEnv } = require('../tests/helpers/gas-env');

const SRC = path.join(__dirname, '..', 'src');
const FIX = path.join(__dirname, '..', 'tests', 'fixtures');
const args = process.argv.slice(2);
const argToday = (args.find((a) => a.startsWith('--today=')) || '').slice(8) || null;

let env;

function seed(e) {
  const c = e.ctx;
  c.api_bootstrap();
  c.api_setupProfile({ displayName: '示範老師', school: '示範國中', role: 'homeroom' });
  c.api_saveCalendars([
    { id: 'me@gmail.com', area: 'personal', priority: 'normal' },
    { id: 'school@group.calendar.google.com', area: 'work', priority: 'important' },
  ]);
  const csv = fs.readFileSync(path.join(FIX, 'roster-utf8.csv'), 'utf8');
  const { unit } = c.api_importRoster({ unitId: null, name: '703', note: '115學年度 703 班', csvText: csv });
  const st = c.api_listStudents(unit.id, false);
  const tags = c.api_listTags(unit.id);
  const today = c.todayTaipei();
  c.api_saveTodo({ title: '繳交段考成績', dueDate: today, priority: 'urgent', category: '教學' });
  c.api_saveTodo({ title: '收家長日回條', dueDate: today, dueTime: '12:00', priority: 'important', category: '班務' });
  c.api_saveTodo({ title: '填報學生輔導資料', dueDate: c.addDays(today, -1), priority: 'normal', category: '行政' });
  c.api_saveTodo({ title: '準備班會資料', dueDate: c.addDays(today, 2), priority: 'normal', category: '班務' });
  c.api_saveRecord({
    unitId: unit.id, date: c.addDays(today, -3), targetType: 'student', studentIds: [st[1].id],
    status: 'followup', followUpDate: today, tagId: tags[0].id, title: '數學作業連續缺交', content: '【缺交科目與範圍】數學習作 3-1～3-3', points: -1,
  });
  c.api_saveRecord({
    unitId: unit.id, date: c.addDays(today, -1), targetType: 'student', studentIds: [st[0].id],
    status: 'closed', tagId: tags[1].id, title: '主動協助整理教室', content: '', points: 2, parentVisible: true,
  });
}

/** 示範用的 Google 日曆（相對於今天）。 */
function demoCalendars(today) {
  const d = (n) => { const t = new Date(today + 'T00:00:00+08:00'); t.setUTCDate(t.getUTCDate() + n); return new Date(t.getTime() + 8 * 3600000).toISOString().slice(0, 10); };
  const at = (n, hm) => d(n) + 'T' + (hm || '00:00') + ':00+08:00';
  return [
    { id: 'me@gmail.com', name: '我的日曆', color: '#039BE5', events: [
      { id: 'p1', title: '看牙醫', start: at(0, '16:00'), end: at(0, '17:00'), location: '仁愛診所' },
      { id: 'p2', title: '【急】繳房屋稅', start: at(2), end: at(3), allDay: true },
    ] },
    { id: 'school@group.calendar.google.com', name: '學校行事曆', color: '#0B8043', events: [
      { id: 's1', title: '【重要】校務會議', start: at(1, '13:30'), end: at(1, '15:00') },
      { id: 's2', title: '期末考', start: at(5), end: at(6), allDay: true },
    ] },
    { id: 'zh.taiwan#holiday@group.v.calendar.google.com', name: '台灣的節慶假日', color: '#7986CB', events: [] },
  ];
}

function reset(opts) {
  const today = opts.today || argToday || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  env = createGasEnv({ today: opts.today || argToday || undefined, calendars: demoCalendars(today) });
  if (opts.seed) seed(env);
  if (opts.calendarFail) env.calendarState.fail = true;
  if (opts.calendarAuthRequired) env.calendarState.authRequired = true;
}

function include(name) {
  return fs.readFileSync(path.join(SRC, name + '.html'), 'utf8');
}

const FAKE_RUN = `<script>
(function () {
  function runner(ok, fail) {
    return new Proxy({}, { get: function (_, k) {
      if (k === 'withSuccessHandler') return function (fn) { return runner(fn, fail); };
      if (k === 'withFailureHandler') return function (fn) { return runner(ok, fn); };
      return function () {
        var a = Array.prototype.slice.call(arguments);
        fetch('api/' + k, { method: 'POST', body: JSON.stringify(a) }).then(function (r) { return r.json(); })
          .then(function (j) { if (j.error) { fail && fail(new Error(j.error)); } else { ok && ok(j.result); } })
          .catch(function (e) { fail && fail(e); });
      };
    } });
  }
  window.google = { script: { run: runner() } };
})();
</script>`;

function renderIndex() {
  let html = include('index');
  // 展開 GAS 樣板的 include()
  html = html.replace(/<\?!=\s*include\('([\w-]+)'\);?\s*\?>/g, (_, n) => include(n));
  return html.replace('<head>', '<head>' + FAKE_RUN);
}

function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (d) => { b += d; });
    req.on('end', () => resolve(b));
  });
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?'))) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(renderIndex());
    }
    if (req.method === 'POST' && req.url === '/__reset') {
      reset(JSON.parse((await readBody(req)) || '{}'));
      res.writeHead(200);
      return res.end('ok');
    }
    const m = req.url.match(/^\/api\/(api_\w+)$/);
    if (req.method === 'POST' && m && typeof env.ctx[m[1]] === 'function') {
      const a = JSON.parse((await readBody(req)) || '[]');
      let payload;
      try {
        payload = { result: env.plain(env.ctx[m[1]](...a)) };
      } catch (e) {
        payload = { error: e.message };
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(payload === undefined ? {} : payload));
    }
    res.writeHead(404);
    res.end('not found');
  } catch (e) {
    res.writeHead(500);
    res.end(String(e && e.stack));
  }
});

reset({ seed: args.includes('--seed') });
const port = Number(process.env.PORT || 8787);
server.listen(port, '127.0.0.1', () => console.log('preview listening on http://127.0.0.1:' + port + '/'));
