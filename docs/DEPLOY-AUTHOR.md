# 作者發布步驟

這份文件給**維護範本的人**（你）。一般老師只要看說明頁 `site/index.html`。

## 一、第一次建立範本

1. 安裝工具並登入 Google（需要 Node 18 以上）：

   ```bash
   npm install
   ```

   ```bash
   npx clasp login
   ```

   第一次使用 clasp 前，要到 <https://script.google.com/home/usersettings> 打開「Google Apps Script API」。

2. 建立一份綁定程式的新試算表：

   ```bash
   npx clasp create --type sheets --title "教師工作台範本" --rootDir src
   ```

   指令會產生 `.clasp.json`（已列在 `.gitignore`，不會上傳）。如果你已經有試算表，改用
   `npx clasp clone <scriptId> --rootDir src`，scriptId 在 Apps Script 編輯器的「專案設定」裡。

3. 推送程式：

   ```bash
   npm run push
   ```

4. 打開範本試算表，從 Apps Script 編輯器執行一次 `api_bootstrap`，讓工作表和「使用說明」建立好；然後**刪除測試資料**，確認範本裡沒有任何真實學生資料。

5. 試算表右上角「共用」→ 一般存取權改成「知道連結的任何人」→ 角色「檢視者」。

6. 取得「建立副本」連結：把試算表網址最後的 `/edit…` 改成 `/copy`，例如：

   ```text
   https://docs.google.com/spreadsheets/d/<試算表ID>/copy
   ```

7. 把 `site/index.html` 裡的 `{{TEMPLATE_COPY_URL}}` 換成上面的連結。

## 二、發布教學網站（Netlify）

1. 改過 `src/` 之後先執行 `npm run build:site`，更新 `site/code/`（安裝頁的複製檔案）與 `site/demo/`（試玩版）。
2. 到 <https://app.netlify.com/drop>，把整個 `site` 資料夾拖進去即可上線。之後更新也是重新拖一次。
3. 如果 Netlify 連結 GitHub 儲存庫，專案根目錄的 `netlify.toml` 已設定 publish 資料夾為 `site`，不需要建置指令。
4. `site/_headers` 讓程式檔以 UTF-8 文字提供，請保留。

## 二之二、改用 GitHub Pages

1. 把專案推到 GitHub。
2. 儲存庫 Settings → Pages → Source 選 **GitHub Actions**。專案已附 `.github/workflows/pages.yml`，推送到 `main` 且 `site/` 有變動時會自動發布（也可以在 Actions 頁手動執行）。
3. 想改放 Cloudflare Pages：建立專案時，「Build output directory」填 `site`，不需要建置指令。

## 二之三、系統圖示（桌面 App 用）

教學網站上線後，把 `src/Setup.gs` 的 `APP_ICON_URL` 填成 `https://school-affairs-teaching.netlify.app/app-icon-192.png（目前已設定）`，執行 `npm run build:site` 再發布。老師把系統做成桌面 App 時，就會用這個圖示；留空則使用 Google 預設圖示。

## 二之四、校徽

`site/school-logo-*.png` 是校徽，`src/Setup.gs` 的 `APP_LOGO_URL` 指向網站上的 `school-logo-192.png`，顯示在系統頂部列與歡迎畫面；桌面 App 圖示 `site/app-icon-*.png` 是白色圓角底加校徽。其他學校使用時，換掉這些圖片（或把 `APP_LOGO_URL` 改成自己學校的圖片網址、留空則顯示預設圖示），再執行 `npm run build:site`。

## 三、發布新版

1. 修改程式後先跑測試：

   ```bash
   npm test
   ```

   ```bash
   npm run smoke
   ```

2. 更新版本號：`src/Setup.gs` 的 `APP_VERSION`、`package.json` 的 `version`，以及 `site/` 各頁的頁首與頁尾（搜尋 `v1.1.0`）；然後執行 `npm run build:site`。
3. 推送到範本：

   ```bash
   npm run push
   ```

4. 已經在用的老師不會自動更新。請他們重新「建立副本」，再用「設定 → 從舊版匯入」搬移資料。
5. 如果改了資料欄位（`src/Db.gs` 的 `SCHEMA`），要把 `SCHEMA_VERSION` 加 1，並在 `importFrom_` 裡加上舊版轉新版的轉換。

## 四、上線前要在真實 Google 環境確認的事

本機測試用的是模擬環境，以下幾項只能在真的 Google 帳號上確認：

- 第一次授權後，首頁、新增事務、名冊匯入都正常。
- 「設定 → 建立備份」能產生副本（使用 `Spreadsheet.copy`）。
- 授權畫面會要求「查看、編輯、建立及刪除你所有的 Google 雲端硬碟檔案」：匯出資料夾與 PDF 需要完整的 Drive 權限（DriveApp 不接受 drive.file）。程式只會建立「教師工作台匯出」資料夾與匯出檔。
- 匯出 PDF 和 Word 都能產生檔案。Word 匯出需要 `script.external_request` 權限。
- 統計頁的圓餅圖與長條圖正常顯示（從 cdnjs 載入 Chart.js）。
