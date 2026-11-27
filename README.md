# 教師工作台

**v1.1.0**｜原創：萬城多學與AI協作｜授權：[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hant)（姓名標示－非商業性－相同方式分享，見 [LICENSE](LICENSE)）

給導師、科任教師與行政人員使用的 **Google Apps Script 網頁應用程式**：

- **記事提醒**：首頁顯示「逾期／今日／未來 7 天」待辦。記事分成急件、重要、普通三級，完成後收進「已完成紀錄」。
- **班級事務紀錄**：多班級、各班獨立的分類標籤與處理過程模板；追蹤中的事務會自動出現在首頁提醒。
- **加扣分**：可以快速多選學生、設定基本分，並自動計算排行。
- **統計**：分類、月份、學生排行。
- **匯出**：事務紀錄、親師溝通紀錄單，可轉成 PDF 或 Word。
- **名冊**：用 CSV 匯入（UTF-8 和 Big5 都可以），或逐一手動新增；不再需要的學生或班級改用封存，不直接刪除。
- **身分**：第一次使用時選擇導師、科任或行政，系統依身分提供不同的頁面和預設分類。
- **維護**：資料健康檢查、備份，以及從舊版試算表匯入。

所有資料都存在使用者自己的 Google 試算表。每位老師依安裝教學把程式貼進自己的 Apps Script，不設中央伺服器。

- 教學網站（安裝教學、使用教學、線上試玩）：[`site/`](site/)，部署到 Netlify 時「publish 資料夾」選 `site`
- 給作者看的發布步驟：[`docs/DEPLOY-AUTHOR.md`](docs/DEPLOY-AUTHOR.md)
- 設計文件：[`docs/superpowers/specs/2026-11-26-teacher-workbench-design.md`](docs/superpowers/specs/2026-11-26-teacher-workbench-design.md)

## 開發

需要 Node 18 以上；冒煙測試另外需要 Playwright。

執行後端單元測試，會在模擬的 Google 環境中測試所有 `api_*`：

```bash
npm test
```

在本機預覽介面，使用示範資料，開啟 <http://127.0.0.1:8787/>：

```bash
npm run preview -- --seed
```

重新產生教學網站的程式檔與試玩版（改過 src/ 之後要執行）：

```bash
npm run build:site
```

執行瀏覽器冒煙測試（含教學網站）：

```bash
npm run smoke
```

## 目錄

```text
src/                 推送到 Apps Script 的檔案
  appsscript.json    權限、時區、網頁應用程式設定
  Db.gs              工作表讀寫
  Logic.gs           純邏輯：提醒排序、加扣分、統計、CSV 解析
  Setup.gs           初始化、身分預設值、健康檢查、備份、舊版匯入
  Export.gs          PDF／Word 匯出
  Code.gs            前端呼叫的 api_* 與 doGet
  index.html         頁面外框
  css.html           樣式
  client_lib.html    前端純函式（也在 Node 測試）
  js_*.html          各頁面
tests/               Node 單元測試；helpers/gas-env.js 模擬 SpreadsheetApp 等
e2e/                 Playwright 冒煙測試
dev/preview-server.js  本機預覽伺服器
site/                教學網站：index（首頁）、install（安裝）、guide（使用）、demo/（試玩版）、code/（程式檔）
dev/build-gas.js     打包成貼進 Apps Script 的 3 個檔案（dist/gas/）
dev/build-site.js    產生 site/code/ 與 site/demo/
```

## 個資

開發與測試只使用 `tests/fixtures/` 裡的假名單。請勿把真實學生資料放進這個儲存庫。
