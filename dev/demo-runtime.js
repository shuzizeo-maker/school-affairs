/* 試玩版執行環境：在瀏覽器中模擬 Google 服務與 google.script.run。
 * build-site.js 會在 __BACKEND__ 標記處插入真正的後端程式（Code.gs）。 */
(function () {
  var FS = window.FakeSheets;
  var ss = new FS.FakeSpreadsheet('教師工作台（試玩）');
  var uuid = 0;
  var notAvailable = function () { throw new Error('試玩版不提供這個功能，安裝正式版後就能使用。'); };
  var menu = { addItem: function () { return menu; }, addToUi: function () {} };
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
    ScriptApp: { getOAuthToken: notAvailable },
    UrlFetchApp: { fetch: notAvailable },
    HtmlService: {},
  };
})();
/*__BACKEND__*/
(function () {
  var G = window.__GAS;
  var params = new URLSearchParams(location.search);
  var role = params.get('role') || 'homeroom';
  var startPage = params.get('page') || '';
  var BLOCKED = { api_exportRecords: 1, api_exportParentSheet: 1, api_backup: 1, api_importFromSpreadsheet: 1 };

  var ROSTER_A = ['陳志明', '林春嬌', '黃家豪', '張雅婷', '李怡君', '王冠宇', '吳宗翰', '劉佳穎', '蔡承恩', '楊詩涵', '許柏翰', '鄭欣妤'];
  var ROSTER_B = ['謝俊傑', '郭思妤', '洪子晴', '曾宇軒', '邱品妍', '廖建宏', '賴雅雯', '周彥廷', '徐心怡', '蘇睿哲'];
  var csv = function (names) { return '座號,姓名,備註\n' + names.map(function (n, i) { return (i + 1) + ',' + n + ',家長電話 0900-000-' + ('00' + (i + 1)).slice(-3); }).join('\n'); };
  var tag = function (unitId, name) { return G.api_listTags(unitId).filter(function (t) { return t.name === name; })[0].id; };
  var tpl = function (unitId, name) { return G.api_listTemplates(unitId).filter(function (t) { return t.name === name; })[0].content; };

  function seed() {
    G.api_bootstrap();
    if (role === 'new') return;
    var today = G.todayTaipei(), d = function (n) { return G.addDays(today, n); };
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
              if (BLOCKED[fn]) throw new Error('試玩版不提供匯出、備份與匯入，安裝正式版後就能使用。');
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
