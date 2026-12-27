# 現況(state)

本檔記當前已開發功能之最新狀態(各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本),只記現況、不寫過程(過程見 `sgud/exp/experience.md`)。藍圖(規則)見 `sgud/rule/rulebook.md` 之索引與其分冊。

- 套件版本:`package.json` 1.1.105;R39 之 8.–12.(2026-12-27)之行為改動屬晚於 1.1.105 之版本(發布由使用者負責)。依賴 `wsemi` `^1.9.127`、`w-auto-sequelize` `^1.0.128`、`tedious` `^20.6.0`(要求 Node >= 22)、`sqlite3` `^6.0.1`、`json5` `^2.2.3`、devDependency `w-package-tools` `^1.1.42`。本套件不直接 `import dayjs`(dist 內嵌之 dayjs 由 wsemi 帶入)。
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
| **`insert` 只略過主鍵已存在者,其他約束之衝突整批 reject;多筆 `insert`、`insertBulk` 全有全無並於 mssql 死結時重做;逐筆 `err` 帶資料庫所給之原因;寫入後之關閉失敗不改寫結果;`change` 傳複本;`save` 只寫自有欄位;埠號、`modelType`、`autoInsert` 之無效值(第 1534、1499、1518、1346 項,or1534,2026-12-24)** | R32–R35;R7、R25、R29、R30 之修訂 | `api-constraint`(經 `api-sqlite`、`api-mssql`)、`unit-insert-tx`、`unit-diaglog`、`unit-gen-guard`、`unit-modelfile`、`api-pkown` S5 | 完成(見〈or1534〉段;晚於 1.1.103) |
| **`opt.url` 之帳密以百分比編碼書寫,建構時解碼;`@` 之個數不合、方言之後另有 `://`、無法解碼、含 NUL 者拒收;加密 sqlite 於設定密鑰失敗時只關閉所建之實例,先前以 `init()` 取得者與同時進行之其他呼叫不受影響(or1534,2026-12-24)** | R36(R17 之修訂) | `unit-urlcred`、`unit-urlerr`、`api-urlcred-real`(經 `api-mssql`) | 完成(晚於 1.1.103);加密 sqlite 只以未加密之驅動代替驗所送出之敘述 |
| **一批之列(同一物件多次出現各自補值、`[{}]` 為一列、空批仍檢核選項)、值為 `undefined` 之欄視為未給、`save` 以存入後之內容判定相同(統一規格 2026-12-26 增訂)** | R37、R38 | `api-rowinput`(經 `api-sqlite`、`api-mssql`)、`unit-samestored`、`unit-readable`(寫入入口之站點全集) | 完成(2026-12-26;晚於 1.1.104);已知限制見 R38 |
| **`BLOB` 欄之位元組值換為 `Buffer`(含 mssql 之長度 0)、會存入之 `Blob` 拒絕;`error` 事件文字一律取自原值再遮罩** | R39、R7 | `api-rowinput` R39-1、R39-2(經 `api-sqlite`、`api-mssql`)、`unit-insert-tx`、`api-constraint` | 完成(2026-12-26;晚於 1.1.104) |
| **所給之資料與寫入途中之事件皆為獨立之複本,含 `Buffer` 等之內容(經打包後之 dist 亦然)** | R39 之 12. | `api-rowinput` R39-7、`api-dist`、`unit-cvbytes`、`unit-diaglog`(站點全集) | 完成(2026-12-27;晚於 1.1.105) |
| **mssql 之 `BLOB` 欄可給 `null`,`insertBulk` 之字串與陣列同 `insert`;文字、數值、日期、布林欄會存入位元組值者明確失敗** | R39 之 8.–11. | `api-rowinput` R39-3 至 R39-6(經 `api-sqlite`、`api-mssql`)、`unit-cvbytes` | 完成(2026-12-27;晚於 1.1.105);於產生寫入語句時判定,有效輸入之 setter 與 hook 次數同 1.1.105;已知限制見 R39 |

### or1534:`insert` 之約束衝突、整批寫入、關閉失敗(2026-12-24;R32–R35;`src/WOrmReladb.mjs`、`src/genModelsByTabs.mjs`、`src/importModels.mjs`)

- 現況:新增單筆只有 `createOne` 一處,主鍵是否已存在只以主鍵查詢為準(含 scope 外與已軟刪除者,不執行 model 之查詢類 hook)。多筆 `insert` 與 `insertBulk` 經 `runInTx` 包單一交易;`postgres` 之 `insert` 與加密 sqlite 之兩者不包,維持逐筆或單句自動提交。呼叫端給交易者,五個寫入函數一律以其替身(`viewTx`)傳給 sequelize,SAVEPOINT 亦開在替身上,故 model 之 hook 以 `options.transaction` 自開巢狀交易(不論層數,含 `findOrCreate`)時,失敗之多筆 `insert` 與 `insertBulk` 仍一筆不留,呼叫端之交易樹不變;`select`、`selectByPk` 亦以替身(`viewTxRead`)傳給 sequelize,已結束或非交易物件者交本體而由 sequelize 拒絕。連線之 `uuid` 於落定前還原(`resetTxUuid`,上列七個函數);最外層已結束而連線表仍存著同一條連線者:提交或回復尚在進行時只還原 `uuid`,已有結果時(含提交失敗)等該連線關閉並移除其鍵,故其後關閉實例成功,鎖與檔案皆已放開;該連線因未 finalize 之陳述式而關不成者放回連線表,陳述式 finalize 後關閉實例即關閉之。交易物件之判定(`isTx`)含使用端另裝一份 sequelize 所建之交易,處置與一般交易相同。所給之交易或其外之任一層已結束者(`chkTxOpen`),五個寫入函數於寫入前整批 reject。所給者不是交易物件者依實測分兩類:不帶 `sequelize`(`{}`、非空字串、`{ connection }`)者,五個寫入函數於寫入前整批 reject;帶 `sequelize` 與可用之 `connection`(交易之淺複本、包一層之 Proxy)者照常寫入,`insert` 多筆與 `insertBulk` 之 SAVEPOINT 所改之 `uuid` 由 `runInTx` 於結束後還原(成敗皆然),呼叫端其後可結束該交易並關閉實例。sqlite 自開之交易不論成敗,等其連線關閉才返回;關閉失敗者不再等待,返回原結果並輸出一則診斷。`error` 事件之文字與逐筆 `err` 由 `getErrMsg` 同一處組出並遮罩。寫入函數與 `createStorage` 之關閉失敗只進診斷(標籤 `sequelize close failed`)。帳本與經驗已分冊。
- 已知缺口:提交已生效而回覆遺失者無從分辨;sequelize 6 回復曾有子交易之巢狀交易時只回到最近一個子交易開始之處;hook 於交易之連線留有未 finalize 之陳述式者檔案仍被占用;hook 留有未 finalize 之陳述式而呼叫端又於該次呼叫進行中關閉實例者,交易尚未結束時該次呼叫未返回(1.1.103 亦然),hook 已提交而失敗時只有 `insert` 多筆(1.1.103 會 reject)與 `insertBulk`(1.1.103 亦然)未返回;所給者為交易之淺複本(不是交易物件而帶 `sequelize`)時,`insert` 單筆、`save`、`del`、`delAll` 之 hook 以 `options.transaction` 自開巢狀交易者,連線之 `uuid` 不還原,呼叫端結束該交易後連線表留有已關閉之連線(經本套件關閉實例者不受影響;由使用端另一份 sequelize 所建者,關閉該 sequelize 得 `SQLITE_MISUSE`),給交易物件本身者無此情形;INSERT 之後才執行之 hook 拋錯、改寫主鍵之 model、`ON CONFLICT ROLLBACK` 之表不處理(帳本〈已知限制〉);mysql、mariadb、postgres 未實測;`setPk` 刻意不改用 `setOwnKey`(R29);呼叫端自給之 sqlite 交易提交失敗者,須由呼叫端關閉該實例(sequelize 不再處置該連線)。逾時不提供選項,上限見 README〈Waiting limits〉。
- 變異檢查:指定變異 19 項全殺;交易之替身、連線 `uuid` 之還原、已結束之交易與關閉失敗另 33 項殺 32;`resetTxUuid` 之移除鍵、`viewTxRead`、`chkTxOpen` 之訊息、`opt.url` 帳密之檢核、解碼與遮罩 29 項全殺;`resetTxUuid` 之各分支、七個函數各自之呼叫、等待與操作別,交易物件之判定,`opt.url` 之 `@` 個數、另一個 `://` 與各方言之解碼,設定密鑰失敗之關閉與還原 60 項全殺;設定密鑰失敗只操作所建之實例(含七個函數各自之旗標)、關閉失敗者放回連線表、SAVEPOINT 所改之 `uuid`、另一份 sequelize 所建之交易 35 項殺 34,存活 1 項為等價(第一道 `PRAGMA` 改以共用變數執行:與賦值之間沒有等待);前列 33 項之存活 1 項亦為等價(已由 hook 結束之交易仍呼叫 `rollback()`:sequelize 於入口即拋錯,不送出任何敘述,原錯誤不變);`genModelsByTabs.mjs`、`importModels.mjs` 33 項首輪殺 30,存活 3 項處置後全殺。**待辦:`WOrmReladb.mjs` 改動行之自動變異尚未跑。**
- 偶發紅之處置:R18-1(連線空檔中斷)於整機滿載時,連線池先於後端回收閒置連線而情境未觸及;情境檔 `test/tools/connErrScenario.mjs` 已調長閒置回收時限。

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

## 最近一次驗證

- 2026-12-27 主控複驗:`src` 改動全數讀過;`STRING.BINARY` 之數字陣列於四種寫入皆存為位元組,照收;sqlite 隨機操作 400 步與參考模型 0 處不符;外審程式除裁定不改者外不再重現.
- 2026-12-27 修正輪(rb1671b;R39 之 3.、4.、8.–12.;Node 26.15.1、sequelize 6.37.8、tedious 20.6.0、sqlite3 6.0.1、wsemi 1.9.127;SQL Server 2022 容器):`npm test` 全套 12170 passing/0 failing/1280 pending(`npm test --silent -- --no-parallel`),於 `src`、`test` 定稿之後執行.本次改到之測試檔另以未發布之 wsemi 1.9.128 執行:`api-sqlite`、`api-mssql` 之 R25、R35 至 R39 各組 1692 passing,`unit-cvbytes`、`unit-diaglog`、`api-diaglog-wire` 94 passing,`api-dist` 5 passing,皆 0 failing.
- 修前紅(改前 `src` 搭現行測試):sqlite 共用套組與 `unit-cvbytes` 32 案、mssql 共用套組 20 案、`api-dist` 1 案.逐格依規格判定:sqlite 3,264 格、mssql 2,720 格,0 格不符;有效輸入之 setter 與各 hook 之次數於 120 組與 1.1.105 相同(mssql 之 2,720 格於 cloneRow 最後一次改寫之前所得,該改寫只及於事件所帶之列與同一物件重複出現之列).mssql 之二進位欄單列與批次比對 84 格,6 格不同(R39 已知限制;1.1.105 為 25 格).
- 變異檢查:首輪 516 項殺 474,存活 42 項中 29 項補案後轉為被殺,13 項等價;`cloneRow` 改寫後另跑 17 項全殺.
- 2026-12-27(rb1671;R39 之 8.–11.;Node 26.15.1、sequelize 6.37.8、tedious 20.6.0、sqlite3 6.0.1、wsemi 1.9.127;SQL Server 2022 容器):`npm test` 全套 12111 passing/0 failing/1280 pending(`npm test --silent -- --no-parallel`),於 `src`、`test` 定稿之後執行.本次改到之測試檔另以未發布之 wsemi 1.9.128 執行:R37 至 R39 各組(sqlite 與 mssql)、`unit-cvbytes`、`unit-diaglog` 530 passing,`api-diaglog-wire` 等三檔 80 passing,皆 0 failing.
- R39 之 8.–11. 之修前紅(改前 `src` 搭現行測試):R39 各組 212 案中 77 紅(sqlite 34、mssql 43).逐格依規格判定(欄型 × 32 種值 × 四種寫入路徑):sqlite 3,072 格、mssql 2,560 格,0 格不符.新舊對拍:有效輸入於 sqlite 0 處不同,於 mssql 只有規格所要求之 25 格不同.
- 變異檢查(改動行全數 307 個):首輪殺 293;存活 14 個中 8 個補案或以 mssql 重跑後轉被殺,6 個為等價.
- 2026-12-26(R39、R7;Node 26.15.1、sequelize 6.37.8、tedious 20.6.0、sqlite3 6.0.1、wsemi 1.9.127;SQL Server 2022 容器):`npm test` 全套 11997 passing/0 failing/1280 pending(`npm test --silent -- --no-parallel`),於本檔所列各項全部定稿之後執行.本次改到之測試檔另以未發布之 wsemi 1.9.128 執行:`unit-insert-tx`、`unit-diaglog`、`unit-samestored`、`api-sqlite` 全檔 4278 passing/638 pending,`api-mssql` 之 R32 至 R39 各組 397 passing,皆 0 failing.
- R39 之修前紅(改前 `src` 搭現行測試):sqlite 64 案中 55 紅,mssql 58 案中 54 紅;逐點改回 30 項(sqlite 27、mssql 3)全數轉紅.新舊對拍:sqlite 4920 組、mssql 4248 組,位元組值與 `Blob` 以外 0 處不同.
- 2026-12-26(R37、R38;Node 26.15.1、sequelize 6.37.8、tedious 20.6.0、sqlite3 6.0.1;SQL Server 2022 容器):38 個測試檔逐檔依序執行,11875 passing、1280 pending(不適用之格)、0 failing;以現裝之 wsemi 1.9.127 與未發布之 1.9.128 各一次,結果相同.
- R37、R38 之新舊對拍:sqlite 4,008 組、mssql 3,480 組(六種呼叫、autoGenPk 與 useStable 各兩值),預期之差異以外 0 處不同,儲存內容與呼叫端之輸入 0 處不同;逐點改回 52 項,51 項轉紅,1 項為等價(`isSameStored` 對 `null` 之提早返回).
- 未驗:`postgres`、`mysql`、`mariadb` 之 R38 判定(只比對送出之值本身,無對應之測試).
- 2026-12-25(Node 26.15.1、sequelize 6.37.8、tedious 20.6.0、sqlite3 6.0.1、wsemi 1.9.127;SQL Server 2022 容器):`npm test` 全套 11408 passing、1280 pending(不適用之格)、0 failing,於本檔所列各項全部定稿之後執行.
- 全套之外另驗(2026-12-24～25):隨機之交易操作序列(對照同交易之單句寫入;含 hook 以 `options.transaction` 自開一至三層、記憶體與檔案資料庫,22 組種子,約 30,000 個序列)中「對照正確而本套件不正確」為 0;同一交易內連續 15,000 次 `insertBulk`,末 3,000 次之 CPU 為 1.1.103 之 1.05 至 1.15 倍;涉及提交失敗、非交易物件與 hook 自開一層之約束案連跑 20 次、新增之案連跑 5 次,皆無偶發.
- 未驗:本輪新增程式之機械變異.較早各次見 `state_rounds_20261221.md`.
