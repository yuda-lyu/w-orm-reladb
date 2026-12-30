# 累積經驗(較早之章節)

本檔由 `experience.md` 抽出,索引見該檔。

本檔於 2026-12-30 續拆為 `experience_20261109.md`(本檔)、`experience_diag.md`(只搬移,標題與內容不變);各條所在之檔見 `experience.md` 之索引,或以條號 Grep 本資料夾.

## 第 209/208 項(2026-10-31,連線空檔中斷查證 R18;`genModelsByDB` 失敗改 reject R17-7f;證據在 `主控任務夾 20261031075230 之 agent-out/reladb-evidence/`)

- **「`src` 無 `.on('error'` 故會崩潰」要先問連線物件是誰建的**:本套件不自建驅動連線,全經 sequelize;sequelize 6 於 mssql(tedious)、mysql(mysql2)、mariadb、postgres(pg)之連線管理在連線建立後即永久 `connection.on('error')`(`lib/dialects/<方言>/connection-manager.js`)。同型缺陷(w-orm-postgresql 第 162 項)之前提是自建 `pg.Client`,此處不成立。四方言皆以真後端實測:空檔 `KILL`/`pg_terminate_backend` 後驅動確實發 `error` 事件,但監聽者數 n=1(sequelize 自掛),行程離開碼 0,其後 select 成功。結論不屬實,**不改 `src` 行為**。
- **「驅動確實發了 error」才算打到空檔路徑**:探測以包裝 `EventEmitter.prototype.emit` 記錄每次 `error` 發出時 `listenerCount('error')`(僅觀察,於呼叫原 `emit` 之前先記錄,崩潰前以 `fs.writeSync(1, …)` 同步寫出);`errSeen` 為真且 n≥1 才證明「事件發出且有人接」,只看離開碼 0 可能是根本沒觸發事件。測試以此事件為同步點(不用 `sleep(N)`)。
- **語句進行中與空檔不同**:mysql2 於語句進行中被終止時**無** `error` 事件(語句 reject);pg、mssql、mariadb 兩種情形皆發事件。故守則之「對照組」只斷言「語句 reject、行程存活、n≥1(若有事件)」,不假設各方言皆發事件。
- **負向對照比「還原修正之變異」更直接**:本次無修正可還原,改在情境內以 `connectionManager.getConnection()` 取出池內唯一連線、`removeAllListeners('error')` 後歸還(`strip`),再中斷 → 子行程必崩潰(stderr `Unhandled 'error' event`、n=0)。它證明測試情境確能造成終止,不是空轉;另以暫改 `node_modules/sequelize/.../mssql/connection-manager.js`(`connection.on("error"` 改名)之變異驗證(11 案 5 紅),事後還原並比對雜湊。
- **子行程崩潰時之收尾順序**:負向對照中,KILL 一生效子行程即死,`close` 事件可能早於「KILL 之 sqlcmd 回傳」,父行程取 `killed`(被終止之連線數)須先 `await` 終止之 promise 再 resolve,否則得 `null`。
- **以 `host_process_id` 精準終止**:tedious 登入時回報之 client pid 出現在 `sys.dm_exec_sessions.host_process_id`,子行程於 `READY` 印出 `process.pid`,父行程只 `KILL` 該 pid 之連線,不波及同容器其他套組之連線;語句進行中以 `sys.dm_exec_requests.wait_type = 'WAITFOR'` 輪詢(可觀察條件)確認語句已進伺服器再終止。
- **postgres、mysql、mariadb 之驅動不是本套件依賴**:一次性探測把 `pg`、`mysql2`、`mariadb` 裝在 `./tmp/reladb/drv`(`npm --prefix`),子行程以 `NODE_PATH` 令 sequelize 之 `require('pg')` 解析到它;映像 `postgres:17-alpine`、`mysql:8.4`(本輪新拉,1.12 GB)、`mariadb:11`(本輪新拉)。mysql 之 root 以 `MYSQL_ROOT_PASSWORD` 建,`MYSQL_USER` 需另 `grant`。真後端不入庫(非依賴),入庫者為 mssql 之 `api-connerr` 與讀碼盤點 `unit-connerr`。
- **sqlite 之無 callback 呼叫**:sequelize sqlite `connection-manager.js` 之 `connection.run("PRAGMA KEY=…")`、`connection.run("PRAGMA FOREIGN_KEYS=ON")`、`releaseConnection` 之 `connection.close()` 皆無 callback,sqlite3 於無 callback 時把錯誤以 `error` 事件發給 `Statement`/`Database`(無監聽即崩潰);實測純檔、帶密碼、非資料庫檔(`SQLITE_NOTADB`)均不觸發,故判定未發現路徑,但 `close()` 失敗(SQLITE_BUSY)未能重現,記為讀碼推測。
- **範圍外發現(未修,待裁示)**:sqlite 之 storage 無法開啟(資料夾、無權限)時,sequelize 6.37.1 留下開啟失敗之 `Database`,`sequelize.close()` 永不 settle,本套件各函數於 `finally` 之 `closeSequelize` 卡住,**reject 送不出**(純 sequelize 可重現)。探測 `dirProbe2.mjs`、`closeHang.mjs`。探測時須以保活計時器(`setInterval`)與 `Promise.race` 逾時,否則事件迴圈清空行程靜默結束(離開碼 13,`Detected unsettled top-level await`)而看不出是懸置。`api-diaglog-gen` 之 `storage: dir` 案不受影響(w-auto-sequelize 不等待 close)。
- **w-auto-sequelize 1.0.53 之 reject 對舊測試之影響**:升版後 `api-diaglog-gen`(12 案)原以 `captureConsole(() => genModelsByDB(...))` 取得 resolve 值,reject 時 `captureConsole` 之 `finally` 還原 console 但丟失已擷取輸出;改以 `genByDBRej` 於 `captureConsole` 內 `try/catch` 回傳 `{ rej, out, err, all }`。**`assert.ok(cond, \`…${JSON.stringify(x.ok).slice()}\`)` 之訊息樣板會在條件為真時也先求值**(`ok` 為 undefined 時 `.slice` 拋 TypeError),須改 `if (!cond) assert.fail(...)`。
- **w-auto-sequelize reject 值內憑證之邊界**:`genModelsByDB` 以單次呼叫之帳密連線,w-auto-sequelize 只遮罩單次憑證;建構時之帳密(opt.url)不傳給它,故若測試把建構時之密碼夾進注入之錯誤訊息,reject 值內不會被遮(此為契約:實際連線不用建構時之帳密)。reject 斷言只驗單次憑證已遮。
- **wsemi 1.9.33 語料新增 wire 案 C14、U22、A11**:`api-diaglog-wire` 之「wire 案皆已分類」斷言於升版後失敗,須分類(C14 適用:pg 形態 DatabaseError 之 `errType` 為 `Error` 因本套件 `types` 固定為 sequelize 之 name 系列;U22 不適用:不用 `conns` 來源;A11 不適用:不呼叫 `genDiagFunLog`)。先以 `wireIds.mjs` 列出語料 wire 案全集再比對,避免逐次失敗逐個補。
- **`npm i <套件>@latest` 重寫 `package.json`**:不只補檔尾換行,還把 `author` 改寫、補 `description`、`directories`、`type`、`bugs`、`homepage`(本輪實見);裝完以 Edit 還原為只剩兩個依賴版本號之差異(`git diff package.json`),`package-lock.json` 之 `version` 欄位隨 `package.json` 之 `version`(1.1.18)同步,屬 npm 衍生。單純 `npm i` 不會升已安裝版本(`^` 範圍已滿足),須 `npm i <套件>@latest`。
- **暫換 `node_modules` 做修前紅/變異**:腳本 `mutate.mjs` 先備份(`rename`/`copy`)、套用、跑測試、還原並比對雜湊(`was-apply`/`was-restore`、`seq-apply`/`seq-restore`);w-auto-sequelize 1.0.52 以 `npm pack … --pack-destination` + `tar -C` 取得,不裝進 repo。

## 第 210 項(2026-10-31,sqlite storage 無法開啟時各函數永不 settle 之修正 R19;探測與變異腳本在 `./tmp/reladb/` 結案時清除,證據在 `主控任務夾 20261031101856 之 agent-out/reladb-evidence/`)

- **懸置之偵測用事件,不用牆鐘**:懸置之 Promise 不持有事件迴圈,其後迴圈排空而觸發 `beforeExit`(結束碼 13);子行程情境於 `beforeExit` 仍有未 settle 之步驟即回報 `pending`(`test/tools/sqliteOpenScenario.mjs`),修前每案約 0.5 秒即得結果。與第 209 項之探測法相反(那裡以保活計時器加 `Promise.race` 逾時才看得出懸置):二者不衝突,但**含保活計時器者看不到 `beforeExit`**,擇一即可;父行程另設 90 秒外層逾時只防「迴圈被他物撐住」之懸置,不表達規格。
- **一個懸置會拖垮同行程所有實例**:模組層級 `pmq = pmQueue(1)`(`WOrmReladb.mjs:54`)全域共用,第一個永不 settle 之 `select` 占住佇列,其後**任何實例**(含正常檔)之 `useStable` 操作都排在其後而永不執行(`createStorage`、`init` 不經佇列,故不受影響)。同一探測於同一行程連跑各形態會得到「正常檔也 PENDING」之假象,**探測須每形態、每函數各自獨立行程**(測試亦然),否則前一個懸置污染後一個。驗 R19-2 須以 `bg`(只啟動不等待)啟動開啟失敗者,否則依序 `await` 之情境在第一步即停,看不出擋住後續。
- **探測對照組共用同一 storage 檔會互相污染**:首版對照組(正常檔、父資料夾可建立)各函數共用同一檔,並行之子行程之 `insert` 與 `insertBulk` 撞唯一鍵(`Validation error`),誤判為修正無效;各函數各用獨立 storage 路徑(並行子行程之通則)。
- **`:memory:` 在本套件不是記憶體資料庫**:`opt.storage` 經 `path.resolve`(`WOrmReladb.mjs` 建構段),win32 得 `C:\…\:memory:`(非法路徑,`SQLITE_CANTOPEN`,修前懸置),POSIX 得 cwd 下名為 `:memory:` 之檔案。測試之 `:memory:` 案依平台斷言(win32 reject、POSIX resolve),子行程 cwd 設在 `test/_tmp/…` 內以免在 repo 根留下 `:memory:` 檔。**(第 213 項起已改:建構時拒收,兩平台一致,見該節與 R20。)**
- **無權限之造法**:win32 以 `icacls <檔> /deny <網域\使用者>:(R,W)`(`execFileSync`,不經 shell),測試之 `after` 以 `/remove:d` 還原再刪檔(否則含 deny 之檔刪不掉);POSIX 非 root 以 `chmod 000`,root 略過(root 不受檔案權限拘束)。探測腳本若因懸置而未走到 `finally`(結束碼 13)會**遺留 deny 之檔**,須手動 `icacls /remove:d` 再刪(本輪探測 `probe-perm.mjs` 即遇,已還原並回驗)。**寫探測時還原動作須放在父行程或另一道指令,不可只放在可能懸置之同一行程之 `finally`**。
- **修正之判準選 `Database.open === false`,不選逾時、不選預先檢查**:逾時會把慢速之合法關閉當失敗,對寫入函數更會在已提交後 reject;預先檢查(`stat`/`access`)只涵蓋已知形態,`CANTOPEN` 之成因(超長檔名、路徑非法、權限、裝置)無法窮盡(探測 `probe-odd.mjs` 之 10 種古怪形態修後皆 settle,其中含 `<>`、深路徑兩種 `CANTOPEN` 為預先檢查不易預料者)。sqlite3 之 `open` 為 `InstanceAccessor`(`database.cc:28`),缺該屬性時不動(`unit-sqlite-open` R19-5 鎖定);sequelize 之 `connections` 為其連線管理物件之公開欄位(無文件),故以 `unit-sqlite-open` R19-6 盤點為升級哨。
- **CRLF**:`src/WOrmReladb.mjs` 與 `README.md` 之工作樹為 CRLF(索引為 LF,`core.autocrlf=true`),`Edit` 工具保留之;以腳本批次替換時須先正規化為 LF 再套用、寫回時還原 CRLF(變異腳本首版因 `from` 含 `\n` 而 4 個「未套用」,即此)。新檔(LF)與既有 `src/getSqlStmt.mjs`、`test/*` 一致。
- **`path` 含 NUL 之 storage**(範圍外,未修):`chkOrmStr(..., { nul: false })` 刻意不檢 NUL,sqlite3 把 `a\0b.sqlite` 截為檔名 `a`(探測 `probe-nul.mjs` 實測於工作夾得 `["a"]`),與 R13 同類之別名風險,待裁示。**(第 213 項已裁示並修:建構時拒收,見 R20。)**

## 第 213 項(2026-10-31,sqlite 之 opt.storage 含 NUL 或恰為 `:memory:` 於建構時拒收 R20;探測與變異腳本在 `./tmp/reladb/` 結案時清除,證據在 `主控任務夾 20261031112322 之 agent-out/`)

- **同一標準分兩段檢**:建構迴圈(db、cl、url、storage)在 dialect 未知時執行,只能檢孤立代理(`nul:false`);sqlite 專用之 NUL 與 `:memory:` 須等 dialect 確定後(`throwUrlErr('invalid dialect …')` 之後)才檢,故 `chkOrmStr` 在 `WOrmReladb.mjs` 有兩處呼叫(`unit-wellformed` 盤點案已改 2)。若把 NUL 併入第一道迴圈,他方言之 `opt.storage`(不使用)會被誤拒,違反「其他方言不受影響」。
- **`:memory:` 判斷必須在 `path.resolve` 之前、且用呼叫端原值**:`opt.storage = path.resolve(...)` 原在建構段最前,判斷放其後即永不命中(`:memory:` 已變成 `<cwd>/:memory:`)。故把 `path.resolve` 搬到判斷之後(同時使拒收時呼叫端之 `opt` 不被改寫);變異 M4(比對 `path.resolve` 後)與 M13(`path.resolve` 移回判斷之前)由此二案殺死。
- **註解去除正則之盲區(測試工具之陷阱)**:`unit-wellformed` 之 `src()` 以不限位置之 `/\/\*[\s\S]*?\*\//g` 去區塊註解,但 `WOrmReladb.mjs` 約第 161 行之**行註解**含 `<scheme>://***`(其中 `//*` 含 `/*`),正則自該處起吃到下一個 `*/`(約第 259 行 JSDoc 尾),其間之程式碼對掃描**全部隱形**:新增之判斷區塊落在此區間,掃描案回報 `chkOrmStr(` 只有 1 處、`:memory:` 0 處,看似「接線遺失」實為掃描器之盲區。**判別法**:掃描結果與預期不符時,先印出去註解後之文字或逐一列 `/*`、`*/` 位置(`tmp/reladb/scan.mjs`)。修法:只認行首之區塊註解 `/^[ \t]*\/\*[\s\S]*?\*\//gm`,再去行尾註解(`unit-diaglog.test.mjs:19` 本即如此)。`api-diaglog.test.mjs:104` 有同型寫法,盲區涵蓋建構段與 `diag` 定義附近約 100 行,當輪未改,**已由 reladb2 修正**(見下節)。
- **平台無關之測試優於平台分支**:第 210 項之 `memory` 形態依平台斷言(win32 reject、POSIX resolve,POSIX 分支未能實跑);改為建構拒收後兩平台同結果,斷言與平台無關(唯「cwd 仍空」之無副作用案於 POSIX 才有鑑別力)。
- **拒收之 NUL 路徑經 argv 傳子行程**:`JSON.stringify` 把 `\u0000` 寫成六字元跳脫,經 `spawn` 之 argv 不被 NUL 截斷,子行程 `JSON.parse` 還原成含 NUL 之字串(`api-sqlite-open` 之 `nul` 形態);若直接把含 NUL 之字串當 argv 傳,Node 會拒絕(`ERR_INVALID_ARG_VALUE`)。
- **同一支變異腳本包在單一 `quiet-run --lock` 內**:腳本自己 `spawnSync` 跑 mocha(直接呼叫 `node_modules/mocha/bin/mocha.js`,不再經 quiet-run),一次取鎖、一次釋放;15 個變異約 1 分 47 秒(關鍵者另跑 `api-sqlite-open` 約 25 秒)。`from` 含換行者以 `fx()` 依檔案之 CRLF 轉換,並要求恰好比對 1 處,否則記 NOT-APPLIED。

## td01(2026-11-09,tedious 升 20.3.8,MSSQL 連線預設加密 R21;探測與修前對照腳本在 `./tmp/td01/` 結案時清除,證據在主控任務夾之 `agent-out/td01-evidence/`)

- **本套件之連線加密預設其實來自兩個依賴**:sequelize 6 之 mssql connection-manager 只設 `trustServerCertificate: true`、不設 `encrypt`,故 `encrypt` 取 tedious 預設 `true`;本套件與 w-auto-sequelize 皆不傳 `dialectOptions`,呼叫端無從設定。讀碼要讀到 `sequelize/lib/dialects/mssql/connection-manager.js:33-47`,不能只看本套件 `optSeq`。
- **「伺服器不協商加密」可用二十行假 TDS 伺服器造出**(`test/tools/fakeTds.mjs`):只回應 PRELOGIN(type 0x12 → 回 0x04,ENCRYPTION 選項填 NOT_SUP/OFF 或省略),以「是否收到 LOGIN7(0x10)與編碼後密碼位元組(UTF-16LE,每位元組高低半互換再 XOR 0xA5)」判定是否明文登入;收到 LOGIN7 即斷線,令舊驅動即時失敗而非等 15 秒逾時。必配**對照案**(驅動顯式 `encrypt:false` → 伺服器確收到 LOGIN7),否則「沒收到」之綠分不出偵測器失效。真 SQL Server 2022 容器支援加密(`sys.dm_exec_connections.encrypt_option = TRUE`;對照直連 `encrypt:false` 為 `FALSE`),故測試設定不需 `encrypt:false`;容器之 `sqlcmd` 加 `-C` 只是 sqlcmd 自身信任憑證。
- **修前對照不必動 `node_modules`**:`npm i tedious@19.2.2 --prefix ./tmp/td01/old` 另裝一份,以 `node --require ./tmp/td01/redirect.cjs`(覆寫 `Module._resolveFilename`,把 `'tedious'` 導向該副本)跑同一測試檔;測試檔以 `createRequire` 載入 tedious(ESM 之 `import` 不經 `Module._resolveFilename`,導向不生效)。
- **斷言順序**:核心性質(伺服器未收到 LOGIN7)置於錯誤碼斷言之前,修前紅之訊息才指向「明文登入」而非 `ESOCKET`(舊驅動送出 LOGIN7 後因假伺服器斷線而得 ESOCKET)。
- **`npm i tedious@20.3.8` 之連動**:`package-lock.json` 之 `@azure/*`、`agent-base` 等為 tedious 自身依賴樹更新;`sqlite3` 之 `install-scripts blocked` 警告為既有之 allowScripts 設定,其原生檔未被動到(裝後仍可載入),**不要為此跑 `npm ci`**(會清空 `node_modules` 而不執行被擋之腳本)。
- **診斷摘要缺 `errCode`**:wsemi 之 mssql 錯誤碼清單無 `EENCRYPT`,`createStorage` 等之 `funLog` 摘要只見 `errType`;已列回饋(`sgud/feedback/feedback.md`)。
- **原始碼盤點測試之註解剝除**:行內 `//` 註解裡出現 `://***` 會含 `/*`,若先以 `/\*[\s\S]*?\*/` 剝區塊註解會從該處吃到下一個 JSDoc 結尾,把中間的程式碼(如 `throwUrlErr`)整段當註解;改為只認行首之 `/*`。
- **變異時原始碼盤點不計**:`unit-diaglog` 讀 cwd 之 `./src`,變異副本在 `./tmp/mig-reladb/mut/src`,故變異結果之「殺死」皆來自行為測試(`api-diaglog-wire` 等),盤點測試另行鎖站點。
- **測試鎖**:同時有 2 套件跑全套且佇列 4～6 筆時,排隊可超過 20 分;背景指令(10 分鐘後即被收)會失去佇列位置,改以 `nohup node quiet-run --lock -- node tmp/<輪>/run-all.mjs` 啟動,一次取鎖內依序跑「受影響測試 → 全綠才跑修前紅與變異」。
