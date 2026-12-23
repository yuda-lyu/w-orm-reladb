# 現況(state)

本檔記當前已開發功能之最新狀態(各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本),只記現況、不寫過程(過程見 `sgud/exp/experience.md`)。藍圖(規則)見 `sgud/rule/rulebook.md`。

- 套件版本:`package.json` 1.1.79(第 846、866 項〔2026-12-04〕未動 `version`;發布由使用者/主控負責)。依賴 `wsemi` `^1.9.103`(功能所需下限為 `^1.9.98`:第 846 項之 `isday`、`istimems`;第 866 項之 `time2msTZ`;其上為 2026-12-05 之依賴升版)、`w-auto-sequelize` `^1.0.107`、`tedious` `^20.4.3`(tedious 20 要求 Node >= 22)、`sqlite3` `^6.0.1`、devDependency `w-package-tools` `^1.1.34`。本套件不直接 `import dayjs`(dist 內嵌之 dayjs 由 wsemi 帶入)。
- 本檔於 2026-10-28(reladb-run01)首次建立;更早之功能現況請以 `sgud/rule/rulebook.md` 之 R1–R16 與〈破壞性變更紀錄〉為準。

## 功能現況

| 功能 | 規則帳本 | 測試檔 | 現況 |
|---|---|---|---|
| 條件(find)系列白名單、值檢核、主鍵正規化、scope 合併 | R1–R11、R16 | `unit-cvfind`、`api-find-whitelist`、`api-suite`、`api-scope`、`api-lower-cases` | 完成 |
| 寫入側 DATE 範圍、字串良構、浮動時間 | R12–R14 | `unit-date-write`、`api-date-write`、`unit-wellformed`、`api-wellformed`、`unit-float`、`api-float` | 完成 |
| model 檔載入與發布產物 | R9、R10 | `api-models`、`api-dist`、`api-init` | 完成 |
| **診斷輸出之單一出口與預設安全(reladb-run01)、建構函式 opt.url 例外不回顯帳密(reladb-run02)、`genModelsByDB` 診斷輸出接上單一出口(reladb-run03)、遷移至 wsemi 共用模組(mig-reladb)** | R17(含 R17-6、R17-7、R17-8、R17-9) | `unit-diaglog`、`api-diaglog`、`api-diaglog-gen`、`api-diaglog-wire`、`unit-urlerr` | 完成(見下;驗證結果見 R17-8 段;R17-9 見〈reladb2〉段);wsemi 1.9.116 語料 wire 案 24,R28(錯誤持有共用之連線資源)適用,`api-diaglog-wire` 經 hook→`select` reject 斷言(2026-12-17) |
| **連線空檔被中斷不使行程終止(第 209 項,2026-10-31)** | R18 | `api-connerr`(經 `api-mssql.test.mjs`)、`unit-connerr`;情境 `test/tools/connErrScenario.mjs` | 完成:查證不屬實(sequelize 6 於四個網路方言之連線已永久掛 `error` 監聽),未改 `src` 行為;守則測試入庫(見下) |
| **`genModelsByDB` 失敗改 reject(第 208 項,2026-10-31)** | R17-7f(更正) | `api-diaglog-gen`、`api-diaglog-wire` | 完成:README/JSDoc/帳本已更正,測試已改並補 reject 案(見下) |
| **sqlite storage 無法開啟時各函數須 settle(第 210 項,2026-10-31)** | R19 | `api-sqlite-open`(104 案,含第 213 項增 31 案)、`unit-sqlite-open`(11 案);情境 `test/tools/sqliteOpenScenario.mjs` | 完成:屬實並已修(`src/dropUnopenedConn.mjs`、`closeSequelize` 呼叫);見下 |
| **MSSQL 連線預設加密;tedious 20.3.8,伺服器不協商加密時連線失敗而非明文登入(td01,2026-11-09)** | R21 | `api-tdsencrypt`(36 案,假 TDS 伺服器,不需 docker)、`api-tdsencrypt-real`(經 `api-mssql.test.mjs`,真 SQL Server 2022 容器 1 案)、`unit-tdsencrypt`(14 案);工具 `test/tools/fakeTds.mjs` | 完成(見〈td01〉段);未外露加密選項(呼叫端無法連至不支援加密之 MSSQL),需否新增選項待主控裁示 |
| **sqlite 之 opt.storage 含 NUL 或恰為 `:memory:` 於建構時拒收(第 213 項,2026-10-31)** | R20(R13、R19 相關句已更正) | `unit-storage`(51 案)、`api-sqlite-open`(R20-9、R20-10;104 案)、`unit-wellformed`(盤點案)、`unit-diaglog`(站點全集案) | 完成:屬實並已修(`src/WOrmReladb.mjs` 建構段);見下 |
| **主鍵「給了而非字串或有限數字」即拒絕、讀取即拋錯之輸入依原失敗通道拒絕並改用 wsemi `chkReadable`(第 557 項,2026-11-20;全族對齊輪 oro557g2 同日)** | R22、R23 | `api-pkgiven`(經 `api-sqlite`、`api-mssql`)、`api-readable`、`unit-readable`;輸入工廠 `test/tools/hostile.mjs`;`unit-diaglog` 站點全集案已隨新站點更新;對齊輪改釘 `unit-wellformed`、`unit-cvfind`、`api-wellformed` | 完成(見〈第 557 項〉段);全族對齊輪已落實 A3(複製階段之巢狀不可讀值轉固定詞彙)、A6(`new String`/`new Number` 改拒絕、不拆包裝) |
| **主鍵只認自有可列舉之資料屬性:繼承或自有不可列舉之主鍵視為「未帶」(第 569 項,2026-11-20)** | R25 | `unit-pkown`(`isOwnPk`、`chkWf` 矩陣)、`api-pkown`(經 `api-sqlite`、`api-mssql`) | 完成(見〈第 569 項〉段) |
| **日期之曆法判定改用 wsemi `isday`、`istimems`(第 846 項,2026-12-04;行為不變)** | R26 | `unit-datecal`(27 案;子行程時區執行器 `test/tools/dateTzRunner.mjs`);行為另由 `unit-cvfind`、`unit-float`、`unit-date-write`、`api-float` 守 | 完成(見〈第 846 項〉段;未發布) |
| **`ctx.dateNoTz:'local'` 之主機時區換算改用 wsemi `time2msTZ`(第 866 項,2026-12-04)** | R28(R4②④⑥) | `unit-datecal`(守門 1 案、5 時區子行程 5 案、`TZ=Foo/Bar` 1 案)、`unit-cvfind`(主機時區名來源與取不到、每次轉譯取一次、ctx 自帶內部欄位不影響、合成雙轉換時區之 fail-closed,共 4 案) | 完成(見〈第 866 項〉段;未發布) |
| **模型檔外來文字經單一出口、型別名與表名先驗證再整批寫、opt 只讀不寫、`genModelsByDB` 之 `option.db`/`option.fdModels` 優先、訊息不回顯條件值、PRAGMA key 跳脫、手寫型別判斷改 wsemi(第 1204 項 rd1204,2026-12-15)** | R29、R30、R31 | `unit-modelfile`、`unit-jsstr`(第 1238 項起為接線案)、`unit-ismodelfilename`(第 1238 項新增)、`unit-gen-guard`(守門)、`unit-importmodels-name`、`unit-ctor-opt`、`api-gendb-option`、`unit-cvfind-noecho`、`unit-pragmakey`、`unit-rejectshape`、`unit-typeidioms`;輔助 `test/tools/{genGuard,astWalk,dangerStrs,modelVm,typeIdioms}.mjs`、黃金檔 `test/tools/modelGolden.json`(由修前版產生,不得以現行程式重產) | 完成(見〈第 1204 項〉段;未發布) |
| **字串字面值出口改接 wsemi `cvJsStr`/`cvJsKey`、`src/jsStr.mjs` 改為 `src/json5Text.mjs`、`isModelFileName` 去 `chkOrmStr`(第 1238 項 js1238,2026-12-15;行為與產出逐位元組不變)** | R29(第 1238 項段) | `unit-jsstr`(接線案 W1–W4 與 `json5Text` 單元案)、`unit-ismodelfilename`(S1–S4)、`unit-gen-guard`(匯入與呼叫全集改為 wsemi 名稱)、`unit-typeidioms`(檔名表) | 完成(見〈第 1238 項〉段;未發布) |

### 第 1238 項:字串字面值出口改接 wsemi `cvJsStr`/`cvJsKey`(2026-12-15;R29 之第 1238 項段;`src/genModelsByTabs.mjs`、`src/json5Text.mjs`、`src/isModelFileName.mjs`)

- 現況:`genModelsByTabs.mjs` 匯入 wsemi 之 `cvJsStr`、`cvJsKey`(wsemi 1.9.115 起),四個站點改接,`cvJsKey` 明給 `{ quote: '"' }`,產出與改前逐位元組相同;`src/jsStr.mjs` 刪除,只留之 `json5Text` 更名 `src/json5Text.mjs`(預設匯出),逐碼元跳脫取自 `cvJsStr(c).slice(1, -1)`;`isModelFileName` 為 `isstr(v) && isFileName(v)`(`isFileName` 對 `123`/`0`/`10n` 回 `true`,故保留 `isstr`)。公開函數之簽章、產出內容、`importModels` 與 `genModelsByTabs` 之接受與拒收範圍、錯誤訊息詞彙皆不變。
- 驗證:逐位元組對拍(改前 `src/` 之可執行副本對改後)磁碟 552 案、擷取 394,392 案,差異 0;植入 6 項差異皆被抓到;受影響之單元測試(`unit-jsstr`、`unit-ismodelfilename`、`unit-gen-guard`、`unit-typeidioms`、`unit-modelfile`、`unit-importmodels-name`、`unit-wellformed`)951 passing / 0 failing;全套與 `mutcheck` 見本檔最末〈最近一次驗證〉。
- 已知缺口/待辦:無新增;w-auto-sequelize 同步改接之成果另見其帳本 R12。

### 第 1204 項:模型檔外來文字、驗證、opt 只讀、訊息詞彙(2026-12-15;R29–R31;`src/jsStr.mjs`〔第 1238 項起改為 `src/json5Text.mjs`〕、`src/isModelFileName.mjs`、`src/getPragmaKeySql.mjs`、`src/genModelsByTabs.mjs`、`src/importModels.mjs`、`src/WOrmReladb.mjs`、`src/cvFind.mjs`、`src/mergeOptLog.mjs`)

- 現況:`genModelsByTabs` 所寫之外來文字(表名、欄名、其他)只經 wsemi 之 `cvJsStr`/`cvJsKey` 與 `json5Text`(單一出口,`src/json5Text.mjs`;第 1238 項前為自備之 `src/jsStr.mjs`;不深引用 w-auto-sequelize 之內部檔);型別名須為 `Sequelize.DataTypes` 函數型鍵,表名須為可用檔名(`isModelFileName`),不合者整批同步 throw 固定詞彙(不回顯值、不建夾、不寫檔);寫檔失敗不再 fail-open。`importModels` 對不可用之 `cl` reject。建構函式不改寫呼叫端 `opt`、各鍵讀一次、業務鍵先於 `logDetail`/`funLog`。`genModelsByDB` 之 `option.db`/`option.fdModels` 優先於建構時之值。`cvFind` 訊息不回顯條件值。`genTransaction()` 之 `'invalid sequelize'` 為 `Error`。sqlcipher `PRAGMA key` 單引號加倍。OR4、OR11–OR16、OR18 之手寫型別判斷改 wsemi 判斷函數。詳見帳本 R29–R31 與〈破壞性變更紀錄(第 1204 項)〉。
- `importModels` 為系列內匯入 model 檔之單一實作(w-orm-mdb 深層引用之,1.1.94 起以 `opt.pk` 給主鍵欄名):model 完全沒有主鍵設定時以 `opt.pk` 欄為主鍵(函數 `patchPk`,原 `patchIdPk` 寫死 `id`),只於記憶體內;型別取自 `sequelize.constructor`。規則 R9,測試 `unit-importmodels-name` S6。
- 站點守門:`test/unit-gen-guard.test.mjs`(13 案)以 AST 掃描 `src/genModelsByTabs.mjs`,樣板字串運算式、單一出口呼叫與匯入皆有固定全集;新增或改動站點未入表即失敗(R29)。`test/unit-cvfind-noecho.test.mjs` 另以 AST 掃 `src/cvFind.mjs` 之 `err(…)` 第一引數(含串接)不得含條件值(R31)。
- 變異檢查(自訂 66 個,每個裁示至少一個、裁示 1 逐站點):首輪殺 55、存活 11(其中 1 個為行為等價〔`DataTypes[...]` 之鍵取自已驗證之 `DT_NAMES`〕,結構層另有同改動之變異被守門殺死),其餘 10 個暴露真缺口而補案:往返測試分不出「跳脫」與「原樣」(→ `unit-jsstr`、`unit-modelfile` S9)、陣列 tabs 與輸出夾為連結無案(→ S10、S11)、`cvFind` 二個縱深防禦訊息於公開入口不可達而只能結構守門;補案後重跑 20/20 殺。自動抽樣另兩組(模型檔組 80 個、建構與訊息組 80 個,只對相對 HEAD 之改動行):存活者分三類處置——補案(`patchIdPk`(現名 `patchPk`)→ `unit-importmodels-name` S5;U+D7FF/U+E000 → `unit-jsstr` T2;`fdModels` 預設 → `unit-ctor-opt` V12;`PRAGMA key` 之 `await` → `unit-pragmakey` S5,以 sqlite3 代替未安裝之 sqlcipher 實跑兩道 PRAGMA 之順序與失敗)、首輪所選測試檔未含既有案(改選測試檔重跑轉殺)、行為等價(逐項附可重跑之證據)。**變異可能使測試把產物寫入版控內之資料夾**(曾使 `genModelsByDB` 之 `directory` 變 `undefined` 而寫入 `models/users.js`):跑變異後必查 `git status`,逐檔還原。
- 已知缺口/待辦(範圍外,未動):①(已於第 1238 項結案:跳脫規則改由 wsemi `cvJsStr`/`cvJsKey` 擁有,兩套件不再各有一份);②僅大小寫不同之表名於大小寫不分之檔案系統互相覆蓋;③`genModelsByDB` 之 `option.storage` 非字串時 `path.resolve` 同步 `TypeError`(既有);④`can not import model: <cl>, …` 訊息仍回顯 `cl`(既有);⑤未列入清單之手寫型別判斷(`WOrmReladb.mjs` 5 處、`cvFind.mjs` 19 處)以站點數釘住(`unit-typeidioms`)。
- 驗證結果見本檔最末〈最近一次驗證〉。

### 第 866 項:`'local'` 改經 wsemi `time2msTZ`(2026-12-04;R28;`src/cvFind.mjs`)

- 現況:`parseNoTzLocal(s, zone)` 只以正規式取欄位並組 `'YYYY-MM-DDTHH:mm:ss.SSS'` 交 `time2msTZ`(先 `'reject'`,null 時比 `'earlier'`、`'compatible'`、`'later'`:「前二者相同且異於 `'later'`」即重疊取較早者,其餘拒收——含 `time2msTZ` 之 ±1 日候選前提不成立之合成時區,外審 neon F1);年 0000–0099 拒收與 UTC 年 1–9999 維持;主機時區名由 `hostTimeZone()`(`Intl.DateTimeFormat().resolvedOptions().timeZone`)於 `cvFind` 每次轉譯取一次(內部欄位 `hostZone`),取不到或為 `Etc/Unknown` 者拒收。依賴 `wsemi ^1.9.98`。匯出集合與簽章不變;`dist/` 已以 `toolg/gDistRollup.mjs` 重建。
- 行為改變(README〈Breaking changes: `ctx.dateNoTz: 'local'` converts with `wsemi` …〉、帳本〈破壞性變更紀錄(第 866 項)〉):①主機時區名不為 Intl 所收時 `'local'` 一律拒收(原把牆上時間當 UTC);②6 個時區之 9 處偏移轉換,舊版結果依同一行程先前之 `Date` 存取而變,新版恆為 tzdata 之答案。其餘 418 時區 639,080 組對拍 0 差。
- 驗證(2026-12-04,`quiet-run --lock`):改前基準(HEAD 快照 + wsemi 1.9.98)全套 9995 passing / 1280 pending / 1 failing,該 1 案為快照無 `node_modules` 所致(`unit-diaglog` 讀 `./node_modules/wsemi/package.json`),非行為;修前紅 6 案(新增之守門、主機時區名來源、每次轉譯取一次、ctx 自帶內部欄位、合成雙轉換時區、`TZ=Foo/Bar`;5 時區空窗重疊案修前亦綠,行為不變);變異 13 個全數殺死;對拍工具對 9 個變異皆抓到,外審修正後重跑對拍同一 163 組;乾淨目錄安裝 `npm pack` 之包,掛解析守門(已證會觸發)實跑 `main`(dist)與深層匯入 `src/cvFind.mjs` 通過;全套見本檔最末〈最近一次驗證〉。
- 待裁示:①`'local'` 之年 0001–0099 是否放寬(拒收之原因之一〔`new Date` 對映〕已消失;規則 R4④ 維持,未改);②重疊時刻依 R4⑥ 取較早者,是否依原則 3 改為拒收。
- 已知:`time2msTZ` 之 ±1 日候選前提不成立之時區(現行 tzdata 無此例),重疊可能被當唯一而取較晚者(已列回饋 wsemi)。

- 較早之歷輪紀錄 14 段已移至 `sgud/state/state_rounds_20261221.md`(只搬移、未改寫;需要某輪之細節時以代號或日期 Grep 該檔,不必整份讀入).
