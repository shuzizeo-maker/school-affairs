/* 試玩版執行環境：在瀏覽器中模擬 Google 服務與 google.script.run。
 * build-site.js 會在 __BACKEND__ 標記處插入真正的後端程式（Code.gs）。 */
(function () {
  var FS = window.FakeSheets;
  var ss = new FS.FakeSpreadsheet('教師工作台（試玩）');
  var uuid = 0;
  var notAvailable = function () { throw new Error('試玩版不提供這個功能，安裝正式版後就能使用。'); };
  var menu = { addItem: function () { return menu; }, addToUi: function () {} };
  // 示範用 Google 日曆（相對於今天）
  var today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  var at = function (n, hm) { var t = new Date(today + 'T' + (hm || '00:00') + ':00+08:00'); return new Date(t.getTime() + n * 86400000); };
  var ev = function (id, title, s, e, allDay, loc) {
    return { getId: function () { return id; }, getTitle: function () { return title; }, getStartTime: function () { return s; },
      getEndTime: function () { return e; }, isAllDayEvent: function () { return !!allDay; }, getLocation: function () { return loc || ''; } };
  };
  var cal = function (id, name, color, events) {
    return { getId: function () { return id; }, getName: function () { return name; }, getColor: function () { return color; },
      getEvents: function (s, e) { return events.filter(function (x) { return x.getStartTime() < e && x.getEndTime() > s; }); } };
  };
  var CALS = [
    cal('me@gmail.com', '我的日曆', '#039BE5', [ev('p1', '看牙醫', at(0, '16:00'), at(0, '17:00'), false, '仁愛診所'), ev('p2', '【急】繳房屋稅', at(2), at(3), true)]),
    cal('family@group.calendar.google.com', '家庭', '#E67C73', [ev('f1', '女兒鋼琴發表會', at(4, '19:00'), at(4, '21:00'), false, '文化中心')]),
    cal('school@group.calendar.google.com', '學校行事曆', '#0B8043', [ev('s1', '【重要】校務會議', at(1, '13:30'), at(1, '15:00')), ev('s2', '期末考', at(5), at(6), true)]),
    cal('zh.taiwan#holiday@group.v.calendar.google.com', '台灣的節慶假日', '#7986CB', []),
  ];
  window.__DEMO_GLOBALS = {
    SpreadsheetApp: {
      getActive: function () { return ss; }, getActiveSpreadsheet: function () { return ss; },
      openByUrl: notAvailable, getUi: function () { return { createMenu: function () { return menu; } }; },
    },
    Utilities: { getUuid: function () { return 'demo-' + (++uuid); }, formatDate: FS.formatDate },
    LockService: { getDocumentLock: function () { return { waitLock: function () {}, tryLock: function () { return true; }, releaseLock: function () {} }; } },
    Session: { getScriptTimeZone: function () { return 'Asia/Taipei'; } },
    DocumentApp: { create: notAvailable },
    DriveApp: { getFoldersByName: notAvailable, createFolder: notAvailable, getFileById: notAvailable },
    MimeType: { PDF: 'application/pdf' },
    ScriptApp: { getOAuthToken: notAvailable, getService: function () { return { getUrl: function () { return ''; } }; } },
    UrlFetchApp: { fetch: notAvailable },
    HtmlService: {},
    CalendarApp: {
      getAllCalendars: function () { return CALS; },
      getCalendarById: function (id) { return CALS.filter(function (c) { return c.getId() === id; })[0] || null; },
    },
  };
})();
/*__BACKEND__*/
(function () {
  var G = window.__GAS;
  var params = new URLSearchParams(location.search);
  var role = params.get('role') || 'homeroom';
  var startPage = params.get('page') || '';
  var BLOCKED = { api_exportRecords: 1, api_exportParentSheet: 1, api_backup: 1, api_importFromSpreadsheet: 1, api_uploadAttachment: 1 };

  var ROSTER_A = ['陳志明', '林春嬌', '黃家豪', '張雅婷', '李怡君', '王冠宇', '吳宗翰', '劉佳穎', '蔡承恩', '楊詩涵', '許柏翰', '鄭欣妤'];
  var ROSTER_B = ['謝俊傑', '郭思妤', '洪子晴', '曾宇軒', '邱品妍', '廖建宏', '賴雅雯', '周彥廷', '徐心怡', '蘇睿哲'];
  var csv = function (names) { return '座號,姓名,備註\n' + names.map(function (n, i) { return (i + 1) + ',' + n + ',家長電話 0900-000-' + ('00' + (i + 1)).slice(-3); }).join('\n'); };
  var tag = function (unitId, name) { return G.api_listTags(unitId).filter(function (t) { return t.name === name; })[0].id; };
  var tpl = function (unitId, name) { return G.api_listTemplates(unitId).filter(function (t) { return t.name === name; })[0].content; };

  /** 個人生活記事與過去幾週的完成紀錄，讓「每週完成率」有資料可看。 */
  function seedPersonal(d) {
    G.api_saveTodo({ title: '帶小孩打流感疫苗', dueDate: d(0), priority: 'important', area: 'personal' });
    G.api_saveTodo({ title: '繳信用卡費', dueDate: d(1), priority: 'urgent', area: 'personal' });
    G.api_saveTodo({ title: '週末回爸媽家吃飯', dueDate: d(3), area: 'personal' });
    [[-7, 'personal', 1], [-8, 'work', 1], [-9, 'work', 0], [-14, 'personal', 0], [-15, 'work', 1], [-16, 'work', 1], [-21, 'work', 1], [-22, 'personal', 1]]
      .forEach(function (x, i) {
        var t = G.api_saveTodo({ title: (x[1] === 'work' ? '過去的工作 ' : '過去的個人事 ') + (i + 1), dueDate: d(x[0]), area: x[1] });
        if (x[2]) G.api_setTodoDone(t.id, true);
      });
  }

  function seedCalendars() {
    G.api_saveCalendars([
      { id: 'me@gmail.com', area: 'personal', priority: 'normal' },
      { id: 'family@group.calendar.google.com', area: 'personal', priority: 'important' },
      { id: 'school@group.calendar.google.com', area: 'work', priority: 'important' },
    ]);
  }

  function seed() {
    G.api_bootstrap();
    if (role === 'new') return;
    var today = G.todayTaipei(), d = function (n) { return G.addDays(today, n); };
    seedPersonal(d);
    seedCalendars();
    if (role === 'admin') {
      G.api_setupProfile({ displayName: '示範組長', school: '示範國中', role: 'admin' });
      var au = G.api_listUnits(false)[0];
      G.api_saveTodo({ title: '函報校外教學計畫', dueDate: today, priority: 'urgent', category: '行政' });
      G.api_saveTodo({ title: '確認運動會場地借用', dueDate: today, dueTime: '15:00', priority: 'important', category: '行政' });
      G.api_saveTodo({ title: '整理採購核銷單據', dueDate: d(-1), priority: 'normal', category: '行政' });
      G.api_saveTodo({ title: '行政會報資料上傳', dueDate: d(3), priority: 'important', category: '行政' });
      G.api_saveRecord({ unitId: au.id, date: d(-2), targetType: 'none', status: 'followup', followUpDate: today, tagId: tag(au.id, '公文處理'),
        title: '教育局調查表回覆', content: tpl(au.id, '公文追蹤') });
      G.api_saveRecord({ unitId: au.id, date: d(-5), targetType: 'none', status: 'closed', tagId: tag(au.id, '會議'),
        title: '學務處處務會議', content: '【決議】\n運動會改至 12 月第二週舉行。' });
      return;
    }
    G.api_setupProfile({ displayName: '示範老師', school: '示範國中', role: role });
    if (role === 'subject') {
      var u1 = G.api_importRoster({ unitId: null, name: '801 數學', note: '週一、三、五', csvText: csv(ROSTER_A) }).unit;
      G.api_importRoster({ unitId: null, name: '802 數學', note: '週二、四', csvText: csv(ROSTER_B) });
      var s1 = G.api_listStudents(u1.id, false);
      G.api_saveTodo({ title: '出第二次段考數學考卷', dueDate: d(2), priority: 'urgent', category: '教學' });
      G.api_saveTodo({ title: '批改 801 習作', dueDate: today, priority: 'important', category: '教學' });
      G.api_saveRecord({ unitId: u1.id, date: d(-1), targetType: 'none', status: 'closed', tagId: tag(u1.id, '課程進度'),
        title: '第 3 章 一元一次不等式', content: tpl(u1.id, '課程教學內容') });
      G.api_saveRecord({ unitId: u1.id, date: d(-2), targetType: 'student', studentIds: [s1[3].id], status: 'followup', followUpDate: today,
        tagId: tag(u1.id, '作業繳交'), title: '習作連續兩次未交', content: '', points: -1 });
      G.api_bulkPoints({ unitId: u1.id, studentIds: [s1[0].id, s1[5].id, s1[8].id], label: '主動回答', points: 1, date: today });
      return;
    }
    var u = G.api_importRoster({ unitId: null, name: '703', note: '115 學年度', csvText: csv(ROSTER_A) }).unit;
    var st = G.api_listStudents(u.id, false);
    G.api_saveTodo({ title: '繳交段考成績', dueDate: today, priority: 'urgent', category: '教學' });
    G.api_saveTodo({ title: '收家長日回條', dueDate: today, dueTime: '12:00', priority: 'important', category: '班務' });
    G.api_saveTodo({ title: '填報學生輔導資料', dueDate: d(-1), priority: 'normal', category: '行政' });
    G.api_saveTodo({ title: '準備班會資料', dueDate: d(2), priority: 'normal', category: '班務' });
    G.api_saveRecord({ unitId: u.id, date: d(-3), targetType: 'student', studentIds: [st[1].id], status: 'followup', followUpDate: today,
      tagId: tag(u.id, '學習狀況'), title: '數學作業連續缺交', content: tpl(u.id, '作業缺交與學習輔導'), points: -1, parentVisible: true });
    G.api_saveRecord({ unitId: u.id, date: d(-1), targetType: 'student', studentIds: [st[0].id], status: 'closed',
      tagId: tag(u.id, '優良表現'), title: '主動協助整理教室', content: '午休前主動整理掃具櫃。', points: 2, parentVisible: true });
    G.api_saveRecord({ unitId: u.id, date: d(-6), targetType: 'students', studentIds: [st[2].id, st[6].id], status: 'closed',
      tagId: tag(u.id, '偶發事件'), title: '下課走廊推擠', content: tpl(u.id, '同儕衝突與偶發事件') });
    G.api_bulkPoints({ unitId: u.id, studentIds: st.map(function (s) { return s.id; }), label: '主動回答', points: 1, date: d(-2) });
  }

  try {
    localStorage.removeItem('tw.unitId');
  } catch (e) { /* 無法使用時略過 */ }
  seed();

  var clone = function (v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); };
  function runner(ok, fail) {
    return new Proxy({}, {
      get: function (_, fn) {
        if (fn === 'withSuccessHandler') return function (f) { return runner(f, fail); };
        if (fn === 'withFailureHandler') return function (f) { return runner(ok, f); };
        return function () {
          var args = clone(Array.prototype.slice.call(arguments));
          setTimeout(function () {
            var result;
            try {
              if (BLOCKED[fn]) throw new Error('試玩版不提供匯出、備份、匯入與附件上傳，安裝正式版後就能使用。');
              if (typeof G[fn] !== 'function') throw new Error('找不到功能：' + fn);
              result = clone(G[fn].apply(null, args));
            } catch (e) {
              if (fail) fail(new Error(e.message));
              return;
            }
            if (ok) ok(result);
            if (fn === 'api_bootstrap' && startPage) setTimeout(function () { if (window.go) window.go(startPage); }, 0);
          }, 60);
        };
      },
    });
  }
  window.google = { script: { run: runner() } };

  document.addEventListener('DOMContentLoaded', function () {
    var cur = document.querySelector('.demo-banner [data-role="' + role + '"]');
    if (cur) cur.setAttribute('aria-current', 'true');
  });
})();
