# 教師工作台 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做出一套綁定在 Google 試算表上的 GAS 網頁應用程式，內容包括：
- 記事提醒首頁
- 多班級事務紀錄
- 加扣分
- 統計
- 匯出
- 依身分切換頁面

並能以「複製範本」的方式分享給其他老師。

**Architecture:**
- 後端是一組 `.gs` 檔：
  - `Db.gs`：通用的工作表存取
  - `Logic.gs`：純邏輯，可以在 Node 測試
  - `Setup.gs`：初始化、預設值、健康檢查、匯入
  - `Export.gs`：文件匯出
  - `Code.gs`：開放給前端呼叫的 `api_*` 函式
- 前端是 HtmlService 的單頁應用程式，以原生 JS 撰寫，透過 `google.script.run` 呼叫 `api_*`。
- Node 端用 `vm` 載入所有 `.gs`，並提供假的 `SpreadsheetApp` 等全域物件，在本機測試整個後端。
- 開發用的預覽伺服器也用同一套假環境，讓 Playwright 可以測前端。

**Tech Stack:**
- Google Apps Script（V8）、HtmlService、SpreadsheetApp、DocumentApp、DriveApp
- Chart.js 4.4.1（從 cdnjs 載入）
- Node 22：`node:test`、`vm`、`TextDecoder('big5')`
- Playwright（環境已預先安裝）
- @google/clasp 3.4.1（給作者推送程式用）

**Spec:** `docs/superpowers/specs/2026-11-26-teacher-workbench-design.md`

## Global Constraints

- 時區一律用 `Asia/Taipei`。日期存成 `yyyy-MM-dd` 文字，時間存成 `HH:mm` 文字。寫入試算表前，儲存格格式先設成純文字（`@`），避免被自動轉成日期。
- 優先等級的值是 `urgent` / `important` / `normal`，介面上顯示為 急件／重要／普通，預設 `normal`。
- 身分的值是 `homeroom`（導師）/ `subject`（科任）/ `admin`（行政）。
- 事務狀態的值是 `closed`（已結案）/ `followup`（追蹤中）。狀態是 `followup` 時，`followUpDate` 必填。
- 對象類型的值是 `student` / `students` / `class` / `none`。
- 工作表名稱和欄位順序嚴格照 spec 第 9 節，`_meta.schemaVersion` 設為 `1`。
- 學生資料不能送到任何外部服務。外部資源只能從 cdnjs 載入 Chart.js，以及從 Google Fonts 載入 Noto Sans TC。
- 所有寫入都包在 `LockService.getDocumentLock()` 裡（等候上限 10 秒）。
- 介面文字一律使用繁體中文。系統名稱是「教師工作台」，不能出現參考系統的名稱。
- 刪除班級或學生，預設都是封存（`archived=true`）。
- 開發和測試資料一律使用假名單（`tests/fixtures/roster-*.csv`）。

## Review Focus

1. **時區造成的日期錯一天**：試算表自動把 `2026-11-26` 轉成 Date 物件，讀回來時因時區差一天。→ Task 1 測試讀回時，Date 物件要用 Asia/Taipei 轉回同一天。
2. **Excel 存的 Big5 CSV、含 BOM 的 UTF-8 CSV、欄位裡有逗號或引號、檔尾空行**：→ Task 4 要有對應的測試。
3. **已封存的學生或班級，有舊紀錄或追蹤項目指向它們**：首頁和匯出仍要顯示姓名和班名，不能顯示空白或出錯。→ Task 5、6 要測。
4. **使用者更改身分**：不能刪除或覆蓋既有的分類和模板。→ Task 3 要測。
5. **匯入舊版試算表時，目標已有資料，或來源缺少某個工作表**：要先備份，缺的表跳過並回報，不能整個失敗。→ Task 8 要測。

---

## 檔案結構

```
teacher-workbench/
  package.json              scripts: test, preview, smoke, push
  .clasp.json.example
  src/
    appsscript.json
    Db.gs  Logic.gs  Setup.gs  Export.gs  Code.gs
    index.html  css.html  js.html  (js 太長時拆成 js_*.html)
  tests/
    helpers/gas-env.js      假的 GAS 全域物件 + vm 載入
    fixtures/roster-utf8.csv  roster-big5.csv  roster-bad.csv
    db.test.js logic.test.js setup.test.js roster.test.js
    records.test.js home.test.js export.test.js maintenance.test.js
  dev/preview-server.js     本機預覽：服務 index.html + 以 HTTP 轉呼叫 api_*
  e2e/smoke.spec.js         Playwright
  site/index.html           GitHub Pages 安裝說明
  README.md
```

## 後端 API 合約（Code.gs，所有任務共用）

- 所有 `api_*` 只接受和回傳可序列化成 JSON 的物件。
- 錯誤一律 `throw new Error('<給使用者看的中文訊息>')`。
- 物件欄位名稱等同工作表欄位名稱，布林值存成 `TRUE`/`FALSE`。

| 函式 | 回傳 |
|---|---|
| `api_bootstrap()` | `{profile: {displayName, school, role} \| null, units: Unit[], schemaVersion}` |
| `api_setupProfile({displayName, school, role})` / `api_updateProfile(patch)` | `profile` |
| `api_listUnits(includeArchived)` / `api_createUnit({name, note})` / `api_updateUnit(unit)` / `api_archiveUnit(id, archived)` / `api_deleteUnit(id)` | `Unit` / `Unit[]` / `true` |
| `api_listStudents(unitId, includeArchived)` / `api_saveStudent(s)` / `api_archiveStudent(id, archived)` | `Student[]` / `Student` |
| `api_importRoster({unitId \| null, name, note, csvText})` | `{unit, count}`；如果解析有錯，throw，訊息列出前 10 個錯誤 |
| `api_listTags(unitId)` / `api_saveTag(t)` / `api_deleteTag(id)` | 同上 |
| `api_listTemplates(unitId)` / `api_saveTemplate(t)` / `api_deleteTemplate(id)` | 同上 |
| `api_listPointItems(unitId)` / `api_savePointItem(p)` / `api_deletePointItem(id)` | 同上 |
| `api_saveRecord(r)` / `api_deleteRecord(id)` / `api_queryRecords({unitId, studentId, tagId, status, from, to, keyword})` | `Record` / `true` / `Record[]`（依日期新到舊） |
| `api_bulkPoints({unitId, studentIds, label, points, date})` | `Record` |
| `api_followUp(recordId, {action: 'close' \| 'postpone', date})` | `Record` |
| `api_getStats({unitId, from, to})` | `Stats`（見 Task 5） |
| `api_getPointsBoard(unitId)` | `[{studentId, seat, name, total, count}]`（依總分高到低） |
| `api_listTodos({done, from, to, category, priority})` / `api_saveTodo(t)` / `api_setTodoDone(id, done)` / `api_deleteTodo(id)` | `Todo[]` / `Todo` |
| `api_getHome()` | `Home`（見 Task 6） |
| `api_exportRecords({unitId, studentId, from, to, format: 'pdf' \| 'docx'})` / `api_exportParentSheet({unitId, studentId, from, to, teacherNote, format})` | `{url, name}` |
| `api_healthCheck(fix)` | `{ok, issues: [{table, problem, fixed}]}` |
| `api_importFromSpreadsheet(url)` | `{backupName, imported: {table: count}, skipped: [table]}` |
| `api_backup()` | `{url, name}` |

---

### Task 1: 專案骨架、GAS 假環境、Db.gs

**Files:**
- Create: `package.json`, `.gitignore`, `.clasp.json.example`
- Create: `src/appsscript.json`, `src/Db.gs`
- Create: `tests/helpers/gas-env.js`, `tests/db.test.js`

**Interfaces:**
- Produces（`tests/helpers/gas-env.js`）：`createGasEnv({today?: 'yyyy-MM-dd'}) -> {ctx, ss}`
  - `ctx` 是 vm context，已依序載入 `src/*.gs`：Db、Logic、Setup、Export、Code。檔案存在才載入。
  - 假物件要模擬：
    - `SpreadsheetApp`：`getActive()`、`openByUrl()`、`create()`
    - 工作表方法：`getSheetByName`、`insertSheet`、`getDataRange().getValues()`、`getRange(r,c,nr,nc).setValues/getValues/setNumberFormat`、`appendRow`、`deleteRow`、`getLastRow`、`getName`、`copyTo`、`setName`
    - `Utilities.getUuid`、`Utilities.formatDate(date, tz, fmt)`（只需支援 `yyyy-MM-dd`、`HH:mm`、`yyyyMMdd-HHmm`）
    - `LockService`、`Session.getScriptTimeZone()`（回傳 `'Asia/Taipei'`）
    - `DocumentApp` / `DriveApp`：只記錄被呼叫的內容，供 Task 7 斷言
  - `env.addSpreadsheet(url, tables)`：註冊一份「外部試算表」，給 `openByUrl` 使用。
  - 假的 `setValues` 會**模擬試算表的自動轉型**：如果儲存格格式不是 `@`，又寫入 `yyyy-MM-dd` 字串，就存成 `Date`（Asia/Taipei 午夜）。這個行為對應 Review Focus 1。
- Produces（`Db.gs`）：
  - `SCHEMA`：表名對應欄位陣列的物件，內容照 spec 第 9 節
  - `dbEnsureTable(name) -> Sheet`：不存在就建立、寫入標題列，整張表設成 `@` 格式
  - `dbAll(name) -> Object[]`：Date 值依 Asia/Taipei 轉成 `yyyy-MM-dd`；`'TRUE'`/`'FALSE'`/boolean 轉成 boolean
  - `dbInsert(name, obj) -> obj`：沒有 id 就自動補 `id`
  - `dbUpdate(name, id, patch) -> obj`：找不到就 throw `找不到資料`
  - `dbDelete(name, id) -> true`
  - `dbReplaceAll(name, rows)`
  - `withLock(fn)`

- [ ] **Step 1:** 建立 `package.json`：
  - scripts：`"test": "node --test tests/"`、`"preview": "node dev/preview-server.js"`、`"smoke": "node --test e2e/"`、`"push": "clasp push"`
  - devDependencies：`@google/clasp@3.4.1`
  - `.gitignore` 加入 `node_modules`、`.clasp.json`

  建立 `appsscript.json`：
  - `timeZone: "Asia/Taipei"`、`runtimeVersion: "V8"`
  - `webapp: {executeAs: "USER_DEPLOYING", access: "MYSELF"}`
  - oauthScopes：`spreadsheets`、`documents`、`drive.file`、`script.container.ui`、`script.external_request`（Task 7 匯出 docx 要用）
- [ ] **Step 2:** 寫 `tests/db.test.js`，涵蓋：
  - `insert then all returns same object`
  - `update merges patch`
  - `delete removes row`
  - `dates stay yyyy-MM-dd after round trip`：寫入 `2026-11-26`，`dbAll` 讀回仍是 `'2026-11-26'`。另外直接放一個 Date 物件 `new Date('2026-11-25T16:00:00Z')` 到工作表，讀回要是 `'2026-11-26'`。
  - `dbUpdate unknown id throws 找不到資料`
- [ ] **Step 3:** 執行 `npm test`，預期 FAIL（找不到 `dbInsert`）。
- [ ] **Step 4:** 實作 `gas-env.js` 和 `Db.gs`。
- [ ] **Step 5:** 執行 `npm test`，預期 PASS。
- [ ] **Step 6:** Commit `feat: 專案骨架、GAS 測試環境與資料存取層`

### Task 2: Logic.gs 純邏輯（提醒、排序、加扣分、統計、日期）

**Files:** Create `src/Logic.gs`、`tests/logic.test.js`

`Logic.gs` 檔尾加上：

```js
if (typeof module !== 'undefined') module.exports = {...}
```

這樣 Node 也可以直接 `require`。前端如果需要相同的函式，會複製一份到 `js.html`（只有 `PRIORITY_LABEL` 等常數需要）。

**Interfaces:**
- `addDays(dateStr, n) -> dateStr`
- `todayTaipei() -> dateStr`：用 `Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd')`
- `PRIORITY_RANK = {urgent: 0, important: 1, followup: 1.5, normal: 2}`
- `buildReminders({todos, records, units, students, today}) -> Home`
  - `Home` 的格式：`{today, overdue: Item[], todayItems: Item[], upcoming: [{date, items: Item[]}], counts: {overdue, today, todayUrgent, upcoming}}`
  - `Item` 的格式：`{kind: 'todo' | 'followup', id, title, date, time, priority, unitId, unitName, studentNames: string[]}`
  - 規則：
    - 只計算未完成的 todo，以及 `status=followup` 的 record（日期取 `followUpDate`）
    - `date < today` 放進 `overdue`
    - `date == today` 放進 `todayItems`
    - `today < date <= today+7` 放進 `upcoming`，依日期分組並升冪排列
    - 每一組內依 `PRIORITY_RANK` 排序，再依 date、time 排序；followup 的 rank 用 `followup`
    - `unitName` 和 `studentNames` 要包含已封存的班級和學生
- `calcPoints({students, records, basePoints}) -> [{studentId, seat, name, total, count}]`
  - 只計入 `points` 非空的紀錄
  - 一筆紀錄的 `studentIds` 有幾個人，就各計一次
  - 排除已封存的學生
  - 排序：總分由高到低，同分依座號由小到大
- `buildStats({records, tags, students, from, to}) -> Stats`
  - `Stats` 的格式：`{byTag: [{tagId, name, color, count}], byMonth: [{month: 'yyyy-MM', count}], byStudent: [{studentId, name, count}](前 10), followupCount, total}`

- [ ] **Step 1:** 寫測試，涵蓋：
  - `overdue/today/upcoming split`：today=`2026-11-26`。todo 日期分別為 `11-25`、`11-26`、`12-03`、`12-04`。`12-04` 不會出現在任何一區；`12-03` 放在 upcoming。
  - `priority order urgent > important > followup > normal`
  - `done todos excluded`
  - `followup record shows archived student name`
  - `multi-student record counts each student`
  - `archived students excluded from points board`
  - `stats byMonth groups by yyyy-MM`
  - `addDays crosses month and year`：`2026-12-30 + 3 = 2027-01-02`
- [ ] **Step 2:** 執行 `npm test`，預期 FAIL。
- [ ] **Step 3:** 實作。
- [ ] **Step 4:** 執行 `npm test`，預期 PASS。
- [ ] **Step 5:** Commit `feat: 提醒、加扣分與統計邏輯`

### Task 3: Setup.gs：初始化、身分預設值、個人資料、班級

**Files:** Create `src/Setup.gs`、`src/Code.gs`（先放本任務用到的 api）、`tests/setup.test.js`

**Interfaces:**
- `ROLE_PRESETS[role] -> {tags: [{name, color, description}], templates: [{name, tagName | null, content}], pointItems: [{label, points}], defaultBasePoints: 0}`。內容照 spec 第 7 節：
  - **分類**：
    - 導師：學習狀況、優良表現、扣分行為、偶發事件、親師溝通、班級行政
    - 科任：課堂表現、作業繳交、學習狀況、課程進度、扣分行為
    - 行政：公文處理、會議、活動籌辦、採購核銷、協調聯繫
  - **模板**：
    - 導師：親師電話訪問紀錄、作業缺交與學習輔導、常規違規與生活輔導、同儕衝突與偶發事件
    - 科任：作業缺交與學習輔導、課堂表現、課程教學內容
    - 行政：會議紀錄、活動檢核、公文追蹤
  - **加扣分項目**：
    - 導師和科任：常規違規 −1、作業遲交 −1、上課態度不佳 −2、主動回答 +1、熱心服務 +2
    - 行政：無
  - 模板內容用【小標題】格式，例如「【缺交科目與範圍】\n【學生陳述原因】\n【補交約定時限】\n【後續追蹤】」。
- `initSchema()`：建立所有表，並寫入 `_meta.schemaVersion=1`
- `applyPresets(unitId, role)`：依身分複製分類、模板、加扣分項目給這個單位
- `api_bootstrap`、`api_setupProfile`、`api_updateProfile`
- `api_listUnits`、`api_createUnit`、`api_updateUnit`、`api_archiveUnit`、`api_deleteUnit`
  - `api_deleteUnit` 只能刪除已封存的單位，會連帶刪除該單位的學生、分類、模板、加扣分項目和紀錄
- `onOpen()`：在試算表加一個選單「教師工作台 → 開啟說明」
- 規則：
  - `api_setupProfile` 選了 `admin` 時，自動建立一個 `kind='admin'`、`name='業務'` 的單位並套用預設值。
  - 選了 `homeroom` 或 `subject` 時不自動建立單位（等使用者匯入名冊）。
  - `api_createUnit` 一律套用**目前身分**的預設值。

- [ ] **Step 1:** 寫測試，涵蓋：
  - `bootstrap on empty spreadsheet returns profile null and creates all tables`
  - `setupProfile admin creates 業務 unit with 5 admin tags`
  - `createUnit as homeroom copies 6 tags 4 templates 5 point items`
  - `updateProfile role change keeps existing tags and templates`（Review Focus 4）
  - `deleteUnit refuses unarchived unit`
  - `deleteUnit cascades records and students`
- [ ] **Step 2:** 執行 `npm test`，預期 FAIL。
- [ ] **Step 3:** 實作。
- [ ] **Step 4:** 執行 `npm test`，預期 PASS。
- [ ] **Step 5:** Commit `feat: 初始化、身分預設值與班級管理`

### Task 4: 名冊與 CSV 匯入

**Files:**
- Modify: `src/Logic.gs`、`src/Code.gs`
- Create: `tests/roster.test.js`、`tests/fixtures/*.csv`

**Interfaces:**
- `parseRosterCsv(text) -> {rows: [{seat: number, name, note}], errors: [{line, msg}]}`
  - 去掉 BOM
  - 如果第一列含「座號」，視為標題列並略過
  - 支援 RFC4180 格式：雙引號包住的欄位、欄位內的逗號、兩個雙引號代表一個雙引號
  - 略過空白列
  - 錯誤情況：座號不是正整數、姓名空白、座號重複
- `decodeCsvBytes(uint8) -> string`：放在 `js.html`（前端用），在 Node 測試時用同一段程式碼的副本 `tests/helpers/decode.js`
  - 先用 `TextDecoder('utf-8', {fatal: true})`
  - 失敗時改用 `TextDecoder('big5')`
- API：
  - `api_importRoster`：`unitId` 是 null 時，先建立新單位再匯入；有任何 errors 就 throw，訊息格式是「第 N 行：…」，最多列出 10 個，**不寫入任何資料**
  - `api_listStudents`、`api_saveStudent`（同一單位內座號不能重複）、`api_archiveStudent`

- [ ] **Step 1:** 建立假名單 fixtures：
  - utf8：含 BOM，32 人，有一位的備註欄含逗號並以引號包住
  - big5：同內容（不含 BOM），用 `python3 -c "open('tests/fixtures/roster-big5.csv','wb').write(open('tests/fixtures/roster-utf8.csv',encoding='utf-8-sig').read().encode('big5'))"` 產生。Node 的 TextEncoder 不能編碼 Big5，所以用 Python 產生；假名單的姓名要選 Big5 字集內的字
  - bad：有重複座號和空白姓名
- [ ] **Step 2:** 寫測試，涵蓋：
  - `parses utf8 with BOM and quoted comma`
  - `big5 bytes decode to same rows as utf8`
  - `bad csv reports line numbers for duplicate seat and blank name`
  - `importRoster with errors writes nothing`
  - `importRoster null unitId creates unit with presets`
  - `saveStudent duplicate seat throws 座號重複`
  - `archived student hidden from list unless includeArchived`
- [ ] **Step 3:** 執行 `npm test`，預期 FAIL。
- [ ] **Step 4:** 實作。
- [ ] **Step 5:** 執行 `npm test`，預期 PASS。
- [ ] **Step 6:** Commit `feat: CSV 名冊匯入（UTF-8／Big5）與學生管理`

### Task 5: 事務紀錄、分類／模板／加扣分項目、加扣分、統計

**Files:** Modify `src/Code.gs`；Create `tests/records.test.js`

**Interfaces:**
- Consumes：`calcPoints` 和 `buildStats`（Task 2）
- Produces：
  - 分類、模板、加扣分項目的 list／save／delete
  - `api_saveRecord`、`api_deleteRecord`、`api_queryRecords`
  - `api_bulkPoints`、`api_followUp`、`api_getStats`、`api_getPointsBoard`
- 驗證規則：
  - `title`、`date`、`tagId` 必填（`api_bulkPoints` 例外：tagId 可以空白）
  - `status=followup` 時 `followUpDate` 必填，而且不能早於 `date`
  - `targetType` 是 `student` 時 studentIds 恰好 1 人；`students` 時至少 2 人；`class` 時自動填入全部未封存的學生；`none` 時為空
  - `points` 是空白或整數
- `api_queryRecords` 的 keyword 會比對 title 和 content，不分大小寫；結果附上 `studentNames` 和 `tagName`
- `api_deleteTag`：如果還有紀錄在使用這個分類，throw `此分類已有 N 筆紀錄使用，無法刪除`

- [ ] **Step 1:** 寫測試，涵蓋：
  - `followup without date throws`
  - `followUpDate before date throws`
  - `class target fills all active students`
  - `query by student finds multi-student record`
  - `keyword search title and content`
  - `bulkPoints +1 whole class shows in board`
  - `followUp postpone updates date`
  - `followUp close sets status closed`
  - `cannot delete tag in use`
  - `stats counts per tag within range`
- [ ] **Step 2:** 執行 `npm test`，預期 FAIL。
- [ ] **Step 3:** 實作。
- [ ] **Step 4:** 執行 `npm test`，預期 PASS。
- [ ] **Step 5:** Commit `feat: 事務紀錄、加扣分與統計 API`

### Task 6: 記事與首頁

**Files:** Modify `src/Code.gs`；Create `tests/home.test.js`

**Interfaces:**
- `api_listTodos`
  - `done=false` 時依提醒順序排序
  - `done=true` 時依 `doneAt` 由新到舊排序
  - 可以用 `from`/`to` 篩選，比對 `dueDate`（未完成）或 `doneAt` 的日期部分（已完成）
- `api_saveTodo`：`title`、`dueDate` 必填，`priority` 預設 `normal`
- `api_setTodoDone(id, done)`
  - `done=true` 時寫入 `doneAt`（`yyyy-MM-dd HH:mm`，Asia/Taipei）
  - `done=false` 時清空 `doneAt`
- `api_getHome()`：回傳 `buildReminders({..., today: todayTaipei()})`
- 測試時，`createGasEnv({today})` 會固定 `todayTaipei` 的結果

- [ ] **Step 1:** 寫測試，涵蓋：
  - `home merges todos and followups across all units`
  - `followup in archived unit still shown with unit name`（Review Focus 3）
  - `setTodoDone moves todo out of home and into done list`
  - `undone restores`
  - `done list filtered by doneAt range`
- [ ] **Step 2:** 執行 `npm test`，預期 FAIL。
- [ ] **Step 3:** 實作。
- [ ] **Step 4:** 執行 `npm test`，預期 PASS。
- [ ] **Step 5:** Commit `feat: 記事與首頁提醒 API`

### Task 7: 匯出 Word／PDF 與親師溝通紀錄單

**Files:** Create `src/Export.gs`、`tests/export.test.js`

**Interfaces:**
- `buildRecordReportModel({profile, unit, student | null, records, from, to}) -> {title, headerLines: string[], columns: ['日期','分類','標題','處理過程','狀態'], rows: string[][], signatures: ['導師','輔導老師','家長']}`
- `buildParentSheetModel({profile, unit, student, records, points, from, to, teacherNote}) -> {title: '親師溝通紀錄單', headerLines, rows: [[日期, 分類, 標題, 說明]], pointsSummary: '目前累計 N 分', teacherNote, signatures: ['導師','家長']}`
  - 只放入 `parentVisible=true` 而且有包含該學生的紀錄
  - 不放入其他學生的姓名：多人紀錄在 rows 裡只寫「（含其他同學）」
- `renderModelToFile(model, format) -> {url, name}`
  - 用 `DocumentApp.create` 建立文件，依序加入 header、table、簽名表格
  - 取得或建立資料夾「教師工作台匯出」，把文件移進去
  - `format=pdf`：用 `getAs('application/pdf')` 建立檔案
  - `format=docx`：用 `UrlFetchApp` 呼叫 `https://docs.google.com/document/d/{id}/export?format=docx`，並帶 OAuth token
  - 檔名格式：`{班名}_{學生或全班}_{from}~{to}.{pdf|docx}`
- `api_exportRecords`、`api_exportParentSheet`

- [ ] **Step 1:** 寫測試，涵蓋：
  - `record model rows sorted by date ascending`
  - `parent sheet excludes non-parentVisible records`
  - `parent sheet hides other student names in multi-student record`
  - `render pdf creates file in 教師工作台匯出 folder`（斷言假的 DriveApp 有收到的呼叫）
  - `file name format`
- [ ] **Step 2:** 執行 `npm test`，預期 FAIL。
- [ ] **Step 3:** 實作。
- [ ] **Step 4:** 執行 `npm test`，預期 PASS。
- [ ] **Step 5:** Commit `feat: 匯出 PDF/Word 與親師溝通紀錄單`

### Task 8: 健康檢查、舊版匯入、備份、使用說明工作表

**Files:** Modify `src/Setup.gs`、`src/Code.gs`；Create `tests/maintenance.test.js`

**Interfaces:**
- `api_healthCheck(fix)`，檢查三類問題：
  - 缺少的工作表 → 修復時建立
  - 標題列與 SCHEMA 不符 → 修復時改寫標題列（只修正**欄位名稱**；欄位數不同時不修，回報「需手動處理」）
  - 孤兒資料 → 只回報，不修，例如 records 的 unitId 不存在、studentIds 指向不存在的學生
- `api_importFromSpreadsheet(url)`：
  1. 開啟來源試算表，讀取 `_meta.schemaVersion`（目前只接受 1）
  2. 備份目前的試算表：`DriveApp.getFileById(ss.getId()).makeCopy('教師工作台備份_yyyyMMdd-HHmm')`
  3. 對每個 SCHEMA 表：來源有這張表就 `dbReplaceAll`；沒有就記入 `skipped`
  4. `_meta` 的 role、displayName、school 也一併帶入
- `api_backup()`
- `ensureGuideSheet()`：建立「使用說明」工作表，寫入安裝步驟摘要和版本 `v1.0.0`。由 `initSchema` 呼叫。

- [ ] **Step 1:** 寫測試，涵蓋：
  - `healthCheck reports missing table and fixes it`
  - `healthCheck renames wrong header`
  - `orphan record reported`
  - `import copies tables and makes backup first`
  - `import with missing source table skips it and succeeds`（Review Focus 5）
  - `import rejects unknown schemaVersion`
- [ ] **Step 2:** 執行 `npm test`，預期 FAIL。
- [ ] **Step 3:** 實作。
- [ ] **Step 4:** 執行 `npm test`，預期 PASS。
- [ ] **Step 5:** Commit `feat: 健康檢查、舊版匯入與備份`

### Task 9: 前端外框、身分導覽、歡迎精靈、預覽伺服器

**Files:**
- Create: `src/index.html`、`src/css.html`、`src/js.html`
- Create: `dev/preview-server.js`、`e2e/smoke.spec.js`
- Modify: `src/Code.gs`（加入 `doGet`、`include`）

**Interfaces:**
- `doGet()`：
  - 回傳 `HtmlService.createTemplateFromFile('index').evaluate()`
  - 標題「教師工作台」
  - 加上 `addMetaTag('viewport', 'width=device-width, initial-scale=1')`
- `include(name)`
- 前端的 `call(fnName, ...args) -> Promise`：包裝 `google.script.run`；失敗時顯示錯誤吐司
- 前端的 `NAV_BY_ROLE`，內容照 spec 第 7 節表格：
  - homeroom：`['home','todos','records','query','points','stats','roster','parent','settings']`
  - subject：`['home','todos','records','query','points','stats','roster','settings']`
  - admin：`['home','todos','records','query','stats','settings']`
- 頁面切換用 hash 路由（例如 `#home`）
- 顯示名稱依身分調整：
  - admin：`records` 顯示「業務日誌」
  - subject：`roster` 顯示「授課班級」
- 頂部列放班級切換選單：admin 身分隱藏；切換時記到 `localStorage`，並用 try/catch 包起來
- `dev/preview-server.js`：
  - 用 `createGasEnv()` 建立一個記憶體中的後端
  - `GET /` 服務 `index.html`，並在伺服器端展開 `include()`
  - 注入一段假的 `google.script.run`：Proxy 轉成 `fetch('/api/'+fn, {body: args})`
  - `POST /api/:fn` 呼叫 `ctx[fn](...args)`
  - 埠號用 `PORT` 環境變數，預設 `8787`
  - 加上 `--seed` 參數：以導師身分、載入假名單和幾筆記事開機
- 介面風格：
  - 卡片式，顏色以 CSS 變數定義在 `:root`
  - 寬度小於 640px 時，導覽列收成底部列或漢堡選單
  - 按鈕和標籤依優先等級上色：急件是紅、重要是橘、普通是灰藍

- [ ] **Step 1:** 寫 `e2e/smoke.spec.js`（用 `node:test` + `playwright`，啟動 preview server），涵蓋：
  - `first run shows wizard`
  - `choosing 行政 shows 業務日誌 and hides 班級與名冊`
  - `choosing 導師 shows 親師溝通 nav item`
  - `no horizontal scroll at 390px width`
- [ ] **Step 2:** 執行 `npm run smoke`，預期 FAIL。
- [ ] **Step 3:** 實作外框、精靈、導覽和 preview server。
- [ ] **Step 4:** 執行 `npm run smoke`，預期 PASS。
- [ ] **Step 5:** Commit `feat: 前端外框、身分導覽與歡迎精靈`

### Task 10: 首頁與記事頁

**Files:** Modify `src/js.html`（或新增 `src/js_home.html`）、`e2e/smoke.spec.js`

**首頁：**
- 頁首顯示日期，以及「逾期 N｜今日 N（急件 N）｜一週內 N」
- 三個區塊：逾期區用紅色左邊框，「未來 7 天」依日期分組，日期顯示成「12/1（週二）」
- 記事項目：可以勾選完成，點標題開啟編輯視窗
- 追蹤項目：
  - 顯示「追蹤」徽章，以及班名和學生姓名
  - 有「結案」和「延後」兩個按鈕；「延後」會跳出日期選擇，預設是明天
- 空狀態顯示「今天沒有待辦事項 🎉」

**記事頁：**
- 兩個分頁：「未完成」和「已完成紀錄」
- 新增和編輯共用同一個表單，欄位照 spec 8.2；優先等級用三個顏色按鈕切換
- 「已完成紀錄」：
  - 可依日期區間、類型、優先等級篩選
  - 每筆有「還原」和「刪除」按鈕，刪除前要確認

- [ ] **Step 1:** 新增冒煙測試，涵蓋：
  - `add urgent todo for today appears first on home`
  - `checking todo moves it to 已完成紀錄`
  - `restore puts it back`
  - `followup record appears on home and 結案 removes it`
- [ ] **Step 2:** 執行 `npm run smoke`，預期 FAIL。
- [ ] **Step 3:** 實作。
- [ ] **Step 4:** 執行 `npm run smoke`，預期 PASS。
- [ ] **Step 5:** Commit `feat: 首頁提醒與記事頁`

### Task 11: 事務紀錄、查詢、加扣分、統計頁面

**Files:** Modify 前端檔、`e2e/smoke.spec.js`

**新增事務：**
- 欄位照 spec 8.3
- 學生選擇：
  - 選「個別學生」時是下拉選單，選項格式是「[01] 姓名」
  - 選「多位學生」時是可勾選的清單
- 狀態選「追蹤中」時，才顯示追蹤日期欄位
- 分類以彩色標籤呈現
- 點模板會把預設內容附加到處理過程欄位；如果欄位已有內容，先確認
- 加扣分項目以晶片呈現，點選後帶入分數
- 「列入親師溝通」勾選框只在導師身分顯示

**查詢頁：**
- 篩選列，加上結果卡片
- 每張卡片可以編輯（帶回同一個表單）或刪除

**加扣分頁：**
- 快速加扣分：可勾選多位學生，有「全選」，點加扣分項目後送出
- 排行榜：顯示每位學生的總分
- 點學生可以看他的明細

**統計頁：**
- 日期區間，預設為本學期：8/1 到隔年 1/31，或 2/1 到 7/31，依今天的日期判斷
- 圓餅圖和長條圖用 Chart.js 4.4.1，從 `https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js` 載入
- 另有學生排行表、加扣分排行表

- [ ] **Step 1:** 新增冒煙測試，涵蓋：
  - `create record for student then query by that student finds it`
  - `followup status requires date (form shows error)`
  - `whole-class +1 updates board`
  - `stats page renders two canvases`
- [ ] **Step 2:** 執行 `npm run smoke`，預期 FAIL。
- [ ] **Step 3:** 實作。
- [ ] **Step 4:** 執行 `npm run smoke`，預期 PASS。
- [ ] **Step 5:** Commit `feat: 事務、查詢、加扣分與統計頁面`

### Task 12: 名冊、設定、匯出、親師溝通頁面

**Files:** Modify 前端檔、`e2e/smoke.spec.js`

**名冊頁：**
- CSV 上傳：讀成 ArrayBuffer，經 `decodeCsvBytes` 解碼後，**先顯示預覽表**，確認後才呼叫 `api_importRoster`
- 「下載範例 CSV」：用 Blob 產生 UTF-8 含 BOM 的檔案，內容是「座號,姓名,備註」加三列假資料
- 班級卡片：切換、封存
- 封存清單裡可以「永久刪除」，刪除前要求使用者輸入班名確認
- 學生表格：可以編輯、封存，也有「單筆新增」

**設定頁：**
- 個人資料，含身分切換；切換身分前說明「不會刪除資料」
- 本班的分類、模板、加扣分項目和基本分，各自可以增刪改
- 資料健康檢查：先檢查，有問題時顯示「修復」按鈕
- 從舊版匯入：輸入網址，送出前要確認
- 備份

**匯出：**
- 在查詢頁加「匯出 PDF／Word」按鈕，使用目前的篩選條件（班、學生、日期）
- 完成後顯示檔案連結

**親師溝通頁：**
- 選學生、選日期區間
- 預覽要列入的紀錄
- 填寫導師的話
- 匯出

- [ ] **Step 1:** 新增冒煙測試，涵蓋：
  - `upload big5 csv shows preview then creates class with 32 students`
  - `bad csv shows line errors and creates nothing`
  - `add tag in settings appears on record form`
  - `health check on fresh data reports ok`
  - `parent sheet export returns a link`（preview server 的 DocumentApp 是假的，回傳假 url）
- [ ] **Step 2:** 執行 `npm run smoke`，預期 FAIL。
- [ ] **Step 3:** 實作。
- [ ] **Step 4:** 執行 `npm run smoke`，預期 PASS。
- [ ] **Step 5:** Commit `feat: 名冊、設定、匯出與親師溝通頁面`

### Task 13: 分享用文件與發布準備

**Files:** Create `README.md`、`site/index.html`、`docs/DEPLOY-AUTHOR.md`

**`site/index.html`（GitHub Pages 安裝說明頁）：**
- 單一靜態頁，做成響應式，支援深色模式
- 內容：
  - 系統介紹（三種身分各能做什麼）
  - 「建立我的副本」按鈕，網址用 `{{TEMPLATE_COPY_URL}}` 佔位，並在 README 說明如何替換
  - 安裝 4 步驟，照 spec 第 11 節
  - 常見問題：
    - 學校帳號無法使用
    - 授權畫面出現「Google 尚未驗證這個應用程式」時，按「進階 → 前往」
    - 如何更新到新版（用「從舊版匯入」）
  - 個資提醒，照 spec 第 13 節

**`docs/DEPLOY-AUTHOR.md`（給作者看的發布步驟）：**
1. 執行 `clasp login`
2. 建立範本試算表，再執行 `clasp create --type sheets --title 教師工作台範本`；或者在已有的試算表上用 `clasp clone`
3. 執行 `npm run push`
4. 把試算表共用設定改成「知道連結者可檢視」
5. 把網址的 `/edit` 改成 `/copy`，填入說明頁
6. 開啟 GitHub Pages，來源選 `/site`

**README：** 功能說明、開發指令（`npm test`／`npm run preview -- --seed`／`npm run smoke`）、目錄結構。

- [ ] **Step 1:** 撰寫上述三份文件。
- [ ] **Step 2:** 用 Playwright 開啟 `site/index.html`，在 390px 和 1280px 寬各截一張圖，確認沒有橫向捲動。
- [ ] **Step 3:** 執行 `npm test && npm run smoke`，預期全部 PASS。
- [ ] **Step 4:** Commit `docs: 安裝說明頁、README 與作者發布步驟`
