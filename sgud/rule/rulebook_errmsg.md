# 規則帳本:錯誤管道、連線中斷與開啟失敗

本檔由 `rulebook_conn.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

## R7 錯誤管道與關閉守門(規格 T4、T10.3)

- select、delAll:`procClosed(instance)` → **形狀檢核 `chkFindShape(find)`(R11,不連線)** → 初始化 → `cvFind` → 查詢,皆在同一 try 內(實例已關閉者先回 closed 訊息,其後才檢核 find);任何錯誤於 reject 前發一次 `error` 事件;條件不合法時不刪除任何數據。七函數皆有 `procClosed`。
- 七函數之內部初始化(`instance` 為 null 時之 `initSequelize()`)皆在該函數之主 try 內(2026-10-16 修正;原在 try 之外,其建構期例外如驅動缺失會 reject 而不發 `error` 事件〔opus F17 附記〕):`initSequelize()` 本身拋出者與 `si.err`(匯入 model 失敗)同為整批性錯誤,於 reject 前發一次 `error` 事件,`mode` 為該函數名、`err` 與 reject 之訊息一致。匯入 model 失敗者,已建構之 sequelize 由該函數之 finally 關閉;`initSequelize()` 拋出者由其自行關閉所建之實例(R36、R43),該函數之 finally 不關閉任何實例。`createStorage`、`init` 不在七函數之列(規格 T10.3 只要求七函數),不發 `error` 事件。
- **「實例已關閉」逐實例判定**(2026-12-29,R43):`procClosed` 查該實例自己之狀態,不看本物件是否另有開啟之實例。
- **取訊息(第 1499 項,2026-12-24)**:對外之錯誤文字只由 `getErrMsg(err, own)` 組出:取 wsemi `getErrorMessage(err)`,取不到(空字串)者為固定詞彙 `unknown error`,其餘經 `diag.mask`;`own` 為 `true` 者(本套件之固定詞彙、已遮罩之文字)不遮,因挖空固定字串可反推短密碼。不自寫轉字串,因 `String(err)` 對 `Object.create(null)` 等會拋錯,使原錯誤被無關之 `TypeError` 取代或漏發 `error` 事件。`instanceof` 對已撤銷之 Proxy 亦拋錯,故錯誤類別一律以 `isErrOf(err, cls)` 判定。
- **`error` 事件之文字與逐筆 `err` 同一條遮罩**:`emitError` 收到字串(逐筆 `err`、model 載入失敗之訊息)或 `ownErr` 登記者時以 `own` 傳入,其餘皆遮。`outErr` 之 `diag.err` 不能取代此步:取文字時才執行之 `toJSON`、`toString` 所給之文字不在其檢查範圍內。**文字一律取自原值(2026-12-26)**:`diag.err` 回傳複本者,複本可能不含該兩函數而讀不到原因(wsemi 1.9.128 起),故 `outErr` 於交出複本時以 `outTexts`(WeakMap,鍵為複本)記下 `getErrMsg(原值)`,`emitError` 先取之;交出原物件者不記,由 `emitError` 直接取文字。取不到文字之值(已撤銷之 Proxy)因此於整批與逐筆皆為 `unknown error`,reject 之值則為 `Error('***')`。對內之比對(`isBatchLevelError`)則用未遮罩之訊息,否則密碼恰為比對文字之一部分時會判錯。
- **逐筆 `err` 帶資料庫所給之原因(第 1499 項,2026-12-24)**:`save`、`del` 之逐筆 `err` 一律由 `getRowErr(err)` 產生:`UniqueConstraintError` 且 `message` 恰為 sequelize 之固定文字 `Validation error` 者取 `err.parent` 之訊息(取不到才用 `err` 之訊息),其餘取 `err` 之訊息;皆經 `getErrMsg` 而遮罩。model 自訂 `unique.msg` 者 `message` 不是該固定文字,維持不變。`can not save data[k].<主鍵> in 3 tries` 只用於主鍵已存在而更新連續未命中者(scope 外之既有主鍵、更新前後該列反覆被刪除)。
- 盤點(取訊息與逐筆 `err`):`rg -n "getRowErr\(" src/WOrmReladb.mjs` → 3 處 = 定義 1 + `saveOne` 1 + `del` 1;`rg -n "getErrorMessage\(" src/` → 3 處 = `getErrMsg`、`getRowErr`(判定資料庫是否給了訊息)、`isBatchLevelError` 各 1;`rg -n "getErrMsg\(" src/` → 5 處 = 定義 1 + `outErr` 1 + `getRowErr` 2 + `emitError` 1;`rg -n "outTexts" src/` → 3 處 = 宣告 1 + `outErr` 1 + `emitError` 1(另 2 處為註解);`rg -n "evEmit\(ee, 'error'" src/` → 1 處(`emitError`,R41);`rg -n "isErrOf\(" src/` → 5 處 = 定義 1 + `getRowErr`、`createOne`、`isBatchLevelError`、`isTx` 各 1;`rg -n "String\(err\)|get\(err, 'message'\)" src/` → 0。測試:`api-constraint` 之〈逐筆 err〉段、`unit-insert-tx` 之遮罩案、`unit-diaglog` 之站點全集。
- 盤點:`rg -n "procClosed\(instance\)" src/WOrmReladb.mjs` → 9 處 = 函數定義 1 + 七函數之呼叫 8(selectByPk 於入口與 try 內各一處);七函數皆須命中。`rg -n "si = await initSequelize\(\)" src/WOrmReladb.mjs` → 7 處,皆須位於 `procClosed(instance)` 之後、同一 try 內(判準:該行之前最近之 `try {` 與 `procClosed(instance)` 同屬一區塊),其次一行須為 `inited = true`(初始化成功之後才設;先設者於初始化失敗時會關閉呼叫端持有之實例)。
- 測試:api-suite `closed instance`(select 訊息含 `instance is closed`);find 段 bads(兩函數 reject 同訊息、各發一次 error 事件、資料表不變);api-init(以本套件不相依之 mysql2 缺失觸發建構期例外:`mysql://` 之七函數皆 reject 且於 reject 前各發一次 `error`,`mode`、`data`、`err` 依 T10.3;環境另裝 mysql2 時前提不成立,斷言訊息會指出)。

## R18 連線於空檔被中斷:不使行程終止(第 209 項,2026-10-31;查證不屬實,未改 `src` 行為,只加守則測試與文件)

- **規則**:連線被後端或網路於**空檔**(連線完成後、無進行中語句;含 `genTransaction` 開啟交易後等下一語句)中斷時,驅動於連線物件(EventEmitter)發 `error` 事件;無監聽者之 `error` 事件即未捕捉例外而使行程終止(同型缺陷之參照:w-orm-postgresql 1.0.40 第 162 項,該套件自建 `pg.Client` 而無監聽,確會崩潰)。本套件之要求:①`src/` 不自建驅動連線(盤點:`Grep "require\(|from '(tedious|sqlite3|pg|mysql2|mariadb)|new Sequelize|createConnection|new Connection" src/` 僅 `WOrmReladb.mjs` 之 `new Sequelize`〔`initSequelize`〕,w-auto-sequelize 亦只 `new Sequelize`);②行程存活依賴 sequelize 連線管理之永久 `error` 監聽;③該次操作以既有失敗通道(reject)回報,其後操作自連線池取得新連線;④不得在本套件新增自建之驅動連線而不掛監聽。2027-01-01 起 `src/setLimits.mjs` 以子類別取得 sequelize 所建之驅動連線物件,供逾時者中斷(R49),仍由 sequelize 建立與監聽。
- **逐方言查證**(sequelize 6.37.1,2026-10-31;讀碼 + 真後端實測,`node_modules` 唯讀):

  | 方言 / 驅動(版本) | sequelize 之永久監聽 | 實測:空檔 / 交易閒置 / 語句進行中(行程離開碼) |
  |---|---|---|
  | mssql / tedious 19.2.2 | `lib/dialects/mssql/connection-manager.js:77` `connection.on("error")`(ESOCKET、ECONNRESET 時 `pool.destroy`) | 空檔:`error`(ESOCKET `Connection lost - socket hang up`)n=1 監聽;交易閒置:同,以交易之 select 與 rollback reject;語句進行中:語句 reject `session is in the kill state`、`error` 事件亦發出而 n=1。三者離開碼 0,其後 select 成功(**入庫測試 `api-connerr`**,真 SQL Server 2022 容器) |
  | postgres / pg 8.23.1 | `postgres/connection-manager.js:158`(`_invalid = true; pool.destroy`) | 空檔:`error`(57P01 `terminating connection due to administrator command`)n=1;交易閒置:同,`Client has encountered a connection error and is not queryable`;語句進行中:語句 reject 後端訊息,事件 `Connection terminated unexpectedly` n=1。離開碼 0,其後成功(一次性探測,`postgres:17-alpine`) |
  | mysql / mysql2 3.24.6 | `mysql/connection-manager.js:74`(PROTOCOL_CONNECTION_LOST 等時 `pool.destroy`) | 空檔:`error`(PROTOCOL_CONNECTION_LOST)n=1;交易閒置:同,`Can't add new command when connection is in closed state`;語句進行中:語句 reject `Connection lost`,**無** `error` 事件。離開碼 0,其後成功(探測,`mysql:8.4`) |
  | mariadb / mariadb 3.5.4 | `mariadb/connection-manager.js:74`(同 mysql) | 空檔:`error`(ER_SOCKET_UNEXPECTED_CLOSE)n=1;交易閒置:同,`Cannot execute new commands: connection closed`;語句進行中:語句 reject、事件 n=1。離開碼 0,其後成功(探測,`mariadb:11`) |
  | sqlite / sqlite3 6.0.1 | 無(本機檔案,無網路連線;sqlite3 之 `Database`/`Statement` 僅於**無 callback** 時以 `error` 事件交出錯誤) | 讀碼:sequelize sqlite `connection-manager.js` 僅 3 處無 callback 呼叫(`:58` `PRAGMA KEY`、`:61` `PRAGMA FOREIGN_KEYS=ON`、`:69` `releaseConnection` 之 `close()`);實測 storage 為純檔、帶密碼、非資料庫檔(`SQLITE_NOTADB`)、帶密碼之非資料庫檔,離開碼 0 且無任何 `error` 事件;`close()` 失敗(SQLITE_BUSY)未能重現。判定:**未發現使行程終止之路徑**(讀碼推測 + 上列實測,非窮盡證明) |

  各探測以 `EventEmitter.prototype.emit` 包裝記錄每次 `error` 事件發出時之監聽者數(僅觀察,不改行為),證據(探測腳本與輸出)在任務證據夾 `reladb-evidence/`。
- **判定**:假設(`src` 無 `.on('error'` 故空檔中斷會使行程終止)**不屬實**:`src` 無監聽是因連線物件不由本套件持有,sequelize 已掛;mssql、postgres、mysql、mariadb 皆實測空檔中斷不崩潰,sqlite 無此路徑。故**不新增監聽**(新增即為對 sequelize 內部連線物件之侵入,且 `pool.destroy` 之語意已由 sequelize 擁有)。
- **測試**(守則,非修正之回歸):`test/api-connerr.mjs`(suite 定義,自 `api-mssql.test.mjs` 以其容器呼叫;`test/tools/connErrScenario.mjs` 為獨立子行程情境)——R18-0 對照(不中斷)、R18-1 空檔、R18-2 交易閒置、R18-3 語句進行中(對照組)、R18-4 負向對照(移除連線上之 `error` 監聽 → 行程終止、事件發出時 n=0,證明情境確能造成終止);`test/unit-connerr.test.mjs`——R18-5 四個網路方言之 connection-manager 皆有永久監聽(依賴盤點,讀碼)與 sequelize 主版本為 6、R18-6 判定式之負向對照。**變異**:移除 sequelize mssql connection-manager 之永久監聽(暫改 `node_modules`,事後還原並驗雜湊)→ 11 案中 5 紅(`unit-connerr` 之 R18-5 mssql、R18-6;`api-connerr` 之 R18-1、R18-2、R18-3),R18-0 與負向對照 R18-4 不變。postgres、mysql、mariadb 之驅動非本套件依賴,不入庫真後端測試(R18-5 之讀碼盤點為其升級哨)。
- **修前紅**:不適用(假設不屬實,無可重現之崩潰;R18-4 即「若無監聽」之情境,於本套件實證其為紅〔崩潰〕)。
- **改動範圍 → 測試**:升級 sequelize 或其驅動、改 `initSequelize`/`closeSq`/`genTransaction` → `unit-connerr`、`api-mssql`(含 `api-connerr`)。

## R19 sqlite 之 storage 無法開啟:各函數須 settle,不得永不 settle(第 210 項,2026-10-31;來源:第 209 項報告 §10 之範圍外發現)

- **規則**:①sqlite 之 `opt.storage` 無法開啟(`SQLITE_CANTOPEN`:路徑為資料夾、檔名超長、無權限、路徑非法等;第 213 項起 `:memory:` 與含 NUL 者於建構時拒收,不屬此形態,見 R20)時,需連線之各函數——`select`、`selectByPk`、`insert`、`insertBulk`、`save`、`del`、`delAll`、`createStorage`、`genTransaction`、`init()` 回傳之 `close`——皆須 settle,失敗以各函數**既有**之失敗通道回報(`ConnectionError` 屬整批性錯誤〔`isBatchLevelError`〕:`select` 等 reject 驅動錯誤並於 reject 前發 `error` 事件,`createStorage` reject `can not create table: …`〔R45-4;`importModels` 之 `sync()` 失敗,診斷輸出 `errCode:'SQLITE_CANTOPEN'`〕,`save`/`del` 亦 reject,`genTransaction` reject);②一個開啟失敗不得擋住同行程之其他實例(模組層級 `pmq`〔`WOrmReladb.mjs:54`〕全域共用);③reject 之訊息與診斷輸出不帶 `opt.url` 之帳密;④不以牆鐘逾時掩蓋(判準為 `Database.open === false`,見下)。
- **屬實證據(修前,2026-10-31)**:`tmp/reladb/probe-hang.mjs`(各形態各以獨立行程跑 8 函數,6 秒未 settle 即 PENDING):資料夾、`:memory:`(win32:`path.resolve(':memory:')` → `C:\…\:memory:`,非法路徑)兩形態之 8 函數全 PENDING;正常檔、父資料夾不存在而可建立者全 resolve;父路徑為檔案者(`fs.mkdirSync` 於建立 Database 之前即拋 `EEXIST`)全已 settle。`probe-exit.mjs`:懸置時事件迴圈排空(`beforeExit` 於 96 ms 觸發、結束碼 13〔unsettled top-level await〕),故懸置可由事件判定。`probe-perm.mjs`:win32 以 `icacls /deny <使用者>:(R,W)` 拒絕讀寫之檔,`select` 同樣懸置。同行程內先有懸置者,其後**正常檔**之 `select`/`insert`……亦全 PENDING(全域 `pmq` 被占住;同一探測於獨立行程則正常)。
- **根因(檔案:行號;sequelize 6.37.1、sqlite3 6.0.1)**:`sequelize/lib/dialects/sqlite/connection-manager.js:50` 先把 `new this.lib.Database(...)` 存入 `this.connections` 再等開啟回呼,`:51-52` 開啟失敗只 reject、不移除登記;`sequelize.close()` → `_onProcessExit`(`:21-24`)對 `connections` 內每個 Database 呼叫 `close(callback)`;`sqlite3/src/database.cc:94-113`(`Schedule`)於 `!open && !locked` 時把 close 排入佇列等開啟完成,開啟已失敗,callback 永不觸發。本套件各函數之 `finally` 以 `await closeSequelize(…)` 等它(`WOrmReladb.mjs:826、954、1145、1323、1643、1853、1981、2014`),reject 因而送不出。純 sequelize(不經本套件)可重現。
- **修正**:`src/dropUnopenedConn.mjs`(新;純函數)於 `closeSq` 之 `sq.close()` 前,對 sqlite 把 `sequelize.connectionManager.connections` 內 `open` **嚴格為 `false`** 之 Database 移除(缺 `open` 屬性、`null`、讀 `open` 拋錯者不動:不誤丟仍開啟之連線)。不採逾時(逾時會把慢速之合法關閉誤判為失敗,且對寫入函數會在已提交後 reject);不採「開啟前檢查 storage」(只能涵蓋已知形態,無法窮盡 `CANTOPEN` 之成因)。
- **輸入空間表**(軸 A 形態 × 軸 B 函數 × 軸 C 實例關係;格內為「應然:現況證據」):

  | 軸 A 形態 | 軸 B:8 函數 + initClose + txClose(10) | 軸 C:同行程他實例 / 同實例再呼叫 |
  |---|---|---|
  | 資料夾(`dir`) | reject(`initClose`/`txClose`:close settle 且內層 reject):`api-sqlite-open` 10 案 | 他實例照常:R19-2;同實例再呼叫:R19-2b |
  | 檔名超長(`longName`,元件 300 字元,兩平台皆失敗) | 同上 10 案 | 由同一 closeSequelize 路徑涵蓋(不另列) |
  | 無權限(`noPermission`:win32 `icacls /deny`、POSIX 非 root `chmod 000`;root 略過) | 同上 10 案 | 同上 |
  | 父路徑為檔案(`parentIsFile`;修前已 settle,迴歸對照) | reject;`save`/`del` 逐筆 `ok:0` 附 `err`(非連線層錯誤,`EEXIST`):10 案 | — |
  | `:memory:`(原:win32 為非法路徑 → reject;POSIX 為 cwd 下名為 `:memory:` 之檔 → resolve;**第 213 項起建構時拒收,移至 R20-9,兩平台一致**) | 〔R20〕reject 為建構之固定詞彙:10 案 | — |
  | 正常檔、父資料夾不存在而可建立(對照組) | 全 resolve:各 10 案 | — |
  | 探測形態(不入庫,`tmp/reladb/probe-odd.mjs`):NUL 裝置、`con`、路徑含 NUL 字元〔第 213 項起建構時拒收,見 R20〕、結尾為點與空白、含 `<>`、深路徑、UNC 不存在、磁碟機不存在、非資料庫檔、磁碟根目錄 | 皆 settle(修後);其中含 `<>`、深路徑為 `SQLITE_CANTOPEN`,其餘為 `mkdir` 錯誤、`SQLITE_NOTADB` 或照常開啟 | — |
  | `useEncryption`(sqlcipher,依賴預設不安裝) | **未測**(判準 `open === false` 假設其為 sqlite3 之分叉而有同一存取器;缺該屬性者不動) | — |

- **測試**:`test/api-sqlite-open.test.mjs`(104 案〔第 213 項:`memory` 形態改為建構拒收、增 `nul` 形態各 10 案、R20-9 無副作用 20 案、R20-10 回歸守則 1 案,餘 73 案不變〕;每個〔形態 × 函數〕各一個子行程,`test/tools/sqliteOpenScenario.mjs`;**懸置以事件判定**:子行程於 `beforeExit` 仍有未 settle 之步驟即回報 `pending`,父行程另有 90 秒外層逾時只防「迴圈被他物撐住」之懸置;R19-1/3 形態 × 函數、R19-2 `bg` 啟動之開啟失敗者不擋後續之 `createStorage`/`insert`/`select`、R19-2b 同實例再呼叫、R19-4 輸出不含帳密)、`test/unit-sqlite-open.test.mjs`(11 案:R19-5 `dropUnopenedConn` 之嚴格判準與容錯、R19-6 依賴盤點〔sequelize 主版本 6、sqlite3 `open` 存取器、connection-manager 之登記與 close 寫法〕、R19-7 真實 sequelize 開啟失敗後 `open===false`、移除後 `close()` settle、正常連線不被移除)。
- **修前紅**:`api-sqlite-open` 72 案(當時未含 R19-2b)41 紅 31 綠(紅:資料夾 10、檔名超長 10、無權限 10、`:memory:`〔win32〕10、R19-2 1;綠為對照組與父路徑為檔案者及 R19-4)。
- **變異**(`tmp/reladb/mutate.mjs`,套用於 src 後跑兩檔,事後還原並驗雜湊):13 個全數殺死、存活 0、未套用 0(以最終版測試〔84 案〕:移除呼叫、方言條件改 mssql、呼叫移到 close 之後、只在加密時處理 → 各 42 案紅;判準改 `!== true`、`=== true`、全部移除、不實際刪除、不計數、移除首個後返回、移除連線表守門、移除 try/catch、移除 sequelize 守門 → 由 `unit-sqlite-open` 與 `api-sqlite-open` 殺死)。
- **改動範圍 → 測試**:改 `closeSq`、`dropUnopenedConn.mjs`、`initSequelize`,或升級 sequelize、sqlite3 → `unit-sqlite-open`、`api-sqlite-open`、`api-sqlite`、`api-init`、`api-dist`(無瀏覽器 e2e)。
- **已知限制**:①僅 sqlite;mssql、mysql、mariadb、postgres 之連線失敗另有機制(連線建立時即 reject,連線管理器不留未開啟之連線;未於本項重測)。②`@journeyapps/sqlcipher` 未測。③(**已修,第 213 項,見 R20**)路徑含 NUL 字元之 `opt.storage` 被 sqlite3 截斷(探測 `a\0b.sqlite` 開啟了名為 `a` 之檔,與 R13 同類之別名風險):原範圍外未修,現於建構時拒收;`:memory:` 亦同。

## R31 診斷與錯誤詞彙之收斂:條件值不回顯、reject 一律 `Error`、PRAGMA key 之跳脫、手寫型別判斷改用 wsemi(第 1204 項 rd1204,2026-12-15;RD4、RD6、RD7、OR4、OR11–OR16、OR18;輸入參數之檢測機制 K9)

- **RD6 條件值不回顯**:`cvFind` 之訊息只帶欄位種類與路徑,不帶值:`invalid find: value does not match column type [<kind>][ with scale [<n>]] at [<路徑>]`、`number must be finite`、`value must be a string, finite number, boolean, Date or null`、`invalid ctx: dateNoTz must be 'local', 'floating' or undefined`(前版回顯 `[secretABC]` 等)。路徑含欄位名與運算子(`find.age.$gt`)屬位置而非值,保留;`unknown column name [..]`、`unsupported operator [..]` 回顯之是條件之鍵(位置),不是值,保留(K9)。守門:`test/unit-cvfind-noecho.test.mjs`(危險字串逐路徑、AST 掃描 `cvFind.mjs` 之訊息樣板不得含值運算式,允許表 `isWrittenDayExisting: 2`〔日期組字,非訊息〕;另掃 `err(…)` 第一引數不得含條件值、`ctx`、`String()`、`toString`,不分模板或串接〔補模板掃描對串接之盲點〕)。`chkScalar` 內 `number must be finite` 與 `value must be a string, finite number, boolean, Date or null` 二站點於公開入口不可達:上游 `cvOrmFind` 先拒收,公開入口實際之訊息為 `number is not finite`、`unsupported value type [<型別>]`(皆只帶型別與路徑,已以案釘住),故該二站點只有結構守門、無行為層案。
- **RD7 reject 之形狀**:`genTransaction()` 於未 `init` 時 `Promise.reject(ownErr('invalid sequelize'))`——`Error` 物件(訊息不變,並以 `ownErr` 登記為本套件固定詞彙,同 `invalid find`、`invalid data`);前版為字串。守門:`test/unit-rejectshape.test.mjs`(src 內無以字串或樣板字串呼叫 `Promise.reject`)。
- **RD4**:sqlite 加密之 `PRAGMA key = '<帳號>:<密碼>'`,帳號與密碼內之單引號以兩個單引號轉義(`src/getPragmaKeySql.mjs`;前版不轉義,含單引號之密碼使指令斷裂,也有 SQL 注入面);測試 `test/unit-pragmakey.test.mjs`(S1–S4 以 sqlite3 實跑轉義後之語句取回原字串;S5 以 sqlite3 代替未安裝之 sqlcipher、替換 `Sequelize.prototype.query`,斷言 `initSequelize` 先 `cipher_compatibility` 後 `PRAGMA key`、送出者為轉義後之敘述、任一道失敗即 `init` reject)。
- **OR4、OR11–OR16、OR18**:手寫之型別判斷改用 wsemi 之判斷函數(`isarr0`、`isbol`、`isfun`、`isestr`、`isstr`、`isobj`),各站點對一般之值判定結果與前版相同(`isbol`、`isfun`、`isstr`、`isestr` 即 `typeof` 比較;`isobj`、`isarr0` 於不可讀之值回傳 `false` 而不拋錯)。**差異限於偽造 `Symbol.toStringTag` 之值**(2026-12-15 外審以實測指出,原稿「判定結果完全相同」過度):`isarr0`、`isobj` 依內部標籤(`Object.prototype.toString`)判型,`isarr0`(OR4,`WOrmReladb.mjs` 之 `chkScopeForDelAll` 讀 sequelize 自身產生之 scope)對標籤自設為 `'Array'` 且 `length` 為 0 之一般物件回 `true`、對標籤自設為他值之真陣列回 `false`,與前版 `Array.isArray` 相反;`isobj`(OR18,`cvFind.mjs` 之 `shadowPk` 讀已 `cloneDeep` 之輸入列)對標籤自設為 `'Object'` 之真陣列回 `true`(前版明排除陣列);本套件各站點之值皆非此類,任務書指定改用 wsemi 之判斷函數,故不另保留 `Array.isArray`。未列入清單之其餘手寫判斷維持現狀(範圍外):`WOrmReladb.mjs` 5 處、`cvFind.mjs` 19 處,以站點數釘住(`test/unit-typeidioms.test.mjs`),新增或消失即失敗而須回頭逐站判定。

## R47 連線或認證失敗者不留開啟之連線(2026-12-29,kb1774;第 1698 項)

- **量測結論**(`src` 未改):mssql 於伺服器回登入失敗而不斷線時,驅動於回報錯誤後自行關閉連線,不待 sequelize;於交握失敗時,八個函數回報後開啟中之連線皆為 0。sqlite 之檔案不是資料庫時,八個函數回報後該檔即可刪除。
- **測試**:`test/api-connfail.test.mjs`(假 TDS 伺服器 `test/tools/fakeTds.mjs`,只聽 127.0.0.1;不需 docker)。
- **未驗**:`postgres`、`mysql`、`mariadb`(驅動不在本套件之開發相依內)。
