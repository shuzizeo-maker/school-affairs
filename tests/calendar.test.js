'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGasEnv } = require('./helpers/gas-env');

const TODAY = '2026-12-01'; // 週二
const at = (d, t) => d + 'T' + (t || '00:00') + ':00+08:00';
const CALS = [
  { id: 'me@gmail.com', name: '我的日曆', color: '#039BE5', events: [
    { id: 'e1', title: '看牙醫', start: at('2026-12-01', '16:00'), end: at('2026-12-01', '17:00'), location: '仁愛診所' },
    { id: 'e2', title: '【急】繳房屋稅', start: at('2026-12-03'), end: at('2026-12-04'), allDay: true },
    { id: 'e3', title: '下個月的事', start: at('2026-12-20', '10:00'), end: at('2026-12-20', '11:00') },
  ] },
  { id: 'school@group.calendar.google.com', name: '學校行事曆', color: '#0B8043', events: [
    { id: 's1', title: '期末考', start: at('2026-12-07'), end: at('2026-12-08'), allDay: true },
    { id: 's2', title: '【重要】校務會議', start: at('2026-12-02', '13:30'), end: at('2026-12-02', '15:00') },
    { id: 's0', title: '昨天的活動', start: at('2026-11-30', '09:00'), end: at('2026-11-30', '10:00') },
  ] },
  { id: 'zh.taiwan#holiday@group.v.calendar.google.com', name: '台灣的節慶假日', color: '#7986CB', events: [] },
];
function setup(calendars) {
  const env = createGasEnv({ today: TODAY, calendars: calendars || CALS });
  env.ctx.api_bootstrap();
  env.ctx.api_setupProfile({ displayName: '王老師', role: 'homeroom' });
  return env;
}

test('listCalendars shows every calendar, none selected at first', () => {
  const { ctx, plain } = setup();
  const list = plain(ctx.api_listCalendars());
  assert.deepEqual(list.map((c) => c.name), ['我的日曆', '學校行事曆', '台灣的節慶假日']);
  assert.ok(list.every((c) => c.selected === false && c.area === 'personal' && c.priority === 'normal'));
  assert.equal(list[1].color, '#0B8043');
});

test('saveCalendars stores the chosen calendars with area and default priority', () => {
  const { ctx, plain } = setup();
  ctx.api_saveCalendars([
    { id: 'me@gmail.com', area: 'personal', priority: 'normal' },
    { id: 'school@group.calendar.google.com', area: 'work', priority: 'important' },
  ]);
  const list = plain(ctx.api_listCalendars());
  assert.deepEqual(list.filter((c) => c.selected).map((c) => [c.name, c.area, c.priority]),
    [['我的日曆', 'personal', 'normal'], ['學校行事曆', 'work', 'important']]);
});

test('saveCalendars validates ids, area and priority', () => {
  const { ctx } = setup();
  assert.throws(() => ctx.api_saveCalendars([{ id: 'nope', area: 'work', priority: 'normal' }]), /找不到/);
  assert.throws(() => ctx.api_saveCalendars([{ id: 'me@gmail.com', area: 'x', priority: 'normal' }]), /工作|個人/);
  assert.throws(() => ctx.api_saveCalendars([{ id: 'me@gmail.com', area: 'work', priority: 'max' }]), /等級/);
});

test('eventPriority: title markers override the calendar default', () => {
  const { ctx } = createGasEnv();
  assert.equal(ctx.eventPriority('【急】繳稅', 'normal'), 'urgent');
  assert.equal(ctx.eventPriority('[急件] 交件', 'normal'), 'urgent');
  assert.equal(ctx.eventPriority('【重要】會議', 'normal'), 'important');
  assert.equal(ctx.eventPriority('期末考', 'important'), 'important');
  assert.equal(ctx.eventPriority('聚餐', 'normal'), 'normal');
});

test('marquee merges 7 days of todos, follow-ups and selected calendar events, sorted by time', () => {
  const { ctx, plain } = setup();
  ctx.api_saveCalendars([
    { id: 'me@gmail.com', area: 'personal', priority: 'normal' },
    { id: 'school@group.calendar.google.com', area: 'work', priority: 'important' },
  ]);
  ctx.api_saveTodo({ title: '交成績', dueDate: '2026-12-01', priority: 'urgent' });
  ctx.api_saveTodo({ title: '逾期的事', dueDate: '2026-11-28' });
  ctx.api_saveTodo({ title: '太遠的事', dueDate: '2026-12-09' });
  const m = plain(ctx.api_getMarquee());
  assert.equal(m.today, TODAY);
  assert.equal(m.calendarError, '');
  const rows = m.items.map((i) => [i.date, i.time, i.title, i.priority, i.area, i.kind]);
  assert.deepEqual(rows, [
    ['2026-11-28', '', '逾期的事', 'normal', 'work', 'todo'],
    ['2026-12-01', '', '交成績', 'urgent', 'work', 'todo'],
    ['2026-12-01', '16:00', '看牙醫', 'normal', 'personal', 'event'],
    ['2026-12-02', '13:30', '【重要】校務會議', 'important', 'work', 'event'],
    ['2026-12-03', '', '【急】繳房屋稅', 'urgent', 'personal', 'event'],
    ['2026-12-07', '', '期末考', 'important', 'work', 'event'],
  ]);
  assert.equal(m.items[0].overdue, true);
  const dentist = m.items.find((i) => i.title === '看牙醫');
  assert.equal(dentist.source, '我的日曆');
  assert.equal(dentist.location, '仁愛診所');
  assert.equal(dentist.link, 'https://calendar.google.com/calendar/r/day/2026/12/1');
});

test('unselected calendars are not shown', () => {
  const { ctx } = setup();
  ctx.api_saveCalendars([{ id: 'me@gmail.com', area: 'personal', priority: 'normal' }]);
  const titles = ctx.api_getMarquee().items.map((i) => i.title);
  assert.ok(!titles.includes('期末考'));
  assert.ok(titles.includes('看牙醫'));
});

test('marquee still works when calendar access fails', () => {
  const env = setup();
  env.ctx.api_saveCalendars([{ id: 'me@gmail.com', area: 'personal', priority: 'normal' }]);
  env.ctx.api_saveTodo({ title: '交成績', dueDate: TODAY });
  env.calendarState.fail = true;
  const m = env.plain(env.ctx.api_getMarquee());
  assert.deepEqual(m.items.map((i) => i.title), ['交成績']);
  assert.match(m.calendarError, /日曆/);
});

test('a calendar that disappeared is skipped quietly', () => {
  const env = setup();
  env.ctx.api_saveCalendars([{ id: 'me@gmail.com', area: 'personal', priority: 'normal' }]);
  env.calendarState.list = [];
  const m = env.plain(env.ctx.api_getMarquee());
  assert.equal(m.calendarError, '');
  assert.deepEqual(m.items, []);
});

test('manifest asks for read-only calendar access', () => {
  const man = require('../src/appsscript.json');
  assert.ok(man.oauthScopes.includes('https://www.googleapis.com/auth/calendar.readonly'));
  assert.ok(!man.oauthScopes.includes('https://www.googleapis.com/auth/calendar'));
});

test('permission error explains the manifest and testCalendar, and keeps Google’s own message', () => {
  const env = setup();
  env.calendarState.fail = true;
  let msg = '';
  try { env.ctx.api_listCalendars(); } catch (e) { msg = e.message; }
  assert.match(msg, /appsscript\.json/);
  assert.match(msg, /calendar\.readonly/);
  assert.match(msg, /testCalendar/);
  assert.match(msg, /You do not have permission/);
});

test('other calendar errors are reported with Google’s message', () => {
  const env = setup();
  env.calendarState.fail = true;
  env.calendarState.failMessage = 'Service unavailable: Calendar';
  assert.throws(() => env.ctx.api_listCalendars(), /讀取 Google 日曆時發生錯誤.*Service unavailable/);
});

test('testCalendar logs how many calendars were read', () => {
  const env = setup();
  const r = env.ctx.testCalendar();
  assert.match(r, /成功讀到 3 個日曆/);
  assert.match(r, /我的日曆/);
  assert.ok(env.logs.some((l) => /成功讀到 3 個日曆/.test(l)));
});

test('testCalendar explains what to fix when access is missing', () => {
  const env = setup();
  env.calendarState.fail = true;
  assert.throws(() => env.ctx.testCalendar(), /appsscript\.json/);
  assert.ok(env.logs.some((l) => /calendar\.readonly/.test(l)));
});

test('testCalendar explicitly requests the calendar permission before reading', () => {
  const env = setup();
  env.ctx.testCalendar();
  assert.deepEqual(env.plain(env.calendarState.required), [['https://www.googleapis.com/auth/calendar.readonly']]);
});

test('listCalendars detects a missing grant and returns an authorization link without calling Calendar', () => {
  const env = setup();
  env.calendarState.authRequired = true;
  let msg = '';
  try { env.ctx.api_listCalendars(); } catch (e) { msg = e.message; }
  assert.match(msg, /https:\/\/script\.google\.com\/macros\/d\/FAKE\/authorize/);
  assert.match(msg, /全選/);
});

test('marquee reports the missing grant as a calendar error', () => {
  const env = setup();
  env.ctx.api_saveCalendars([{ id: 'me@gmail.com', area: 'personal', priority: 'normal' }]);
  env.calendarState.authRequired = true;
  const m = env.plain(env.ctx.api_getMarquee());
  assert.match(m.calendarError, /授權/);
});

test('works on runtimes without getAuthorizationInfo / requireScopes', () => {
  const env = setup();
  delete env.ctx.ScriptApp.getAuthorizationInfo;
  delete env.ctx.ScriptApp.requireScopes;
  assert.equal(env.ctx.api_listCalendars().length, 3);
  assert.match(env.ctx.testCalendar(), /成功讀到 3 個日曆/);
});
