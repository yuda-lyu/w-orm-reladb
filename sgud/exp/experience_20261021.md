# 累積經驗(較早之章節)

本檔由 `experience.md` 抽出,索引見該檔。

本檔於 2026-12-30 續拆為 `experience_20261021.md`(本檔)、`experience_20261016.md`(只搬移,標題與內容不變);各條所在之檔見 `experience.md` 之索引,或以條號 Grep 本資料夾.

## 第 33 項批 1(2026-10-19,條件白名單接線;產物證據在 `主控任務夾 20261019163525 之 agent-out/run01-evidence/`)

- SQLite 運算式樹深度上限 1000 對 select 與 delAll **不對稱**:select 之欄位帶表別名(`` `t`.`c` ``,葉高 3)、delAll 不帶(葉高 2),平鋪 `a OR b OR …` 為左深樹,select 最多 998 項、delAll 最多 999 項;故 `cvOrmFind` 之 `maxList: 999` 並不足以保證 DB 不報錯(HEAD 之 999 項 `$or`:select 報錯、delAll 刪 1 列)。另有獨立之右深巢狀遞迴上限(約 830 層,`SQLITE_ERROR: Recursion limit`)。巢狀層數 × 清單長度會累加(32 層 × 每層 33 項平鋪即超限)。對策是對所有 `$and/$or` 清單與並列欄位之隱含 AND 遞迴二分為平衡樹(`cvGroup`,`nFlat = 4`),使全樹深度與層數 × log(項數) 成比例;探測腳本 `probe-depth.mjs`(證據夾)。外審二位(opus、sol)各自獨立找到「單層分組不夠」。
- HEAD 對被拒收之 find 本來就**不送出 SQL**(`initSequelize()` 不 sync,`sequelize` 連線惰性),差別只在 HEAD 先載入 model 檔與建立 sequelize 實例才檢核。故「壞 find 不送 SQL」之測試對檢核順序無辨別力;能辨別順序者是 `cl` 指向不存在之 model 時的錯誤優先序(壞 find 回 `invalid find`、合法 find 回 `can not import model`)。初稿帳本曾寫成「HEAD 先 sync 送 CREATE TABLE」,為不實敘述(被自己之變異測試與兩位外審發現)——**寫「原行為」前先實跑 HEAD**。
- 預檢放在 `initSequelize()` 之前後,`finally` 若仍只看 `instance === null` 就 `closeSequelize`,會關閉**呼叫端先前以 `init()` 持有之共享連線**(`sequelize` 為 `WOrmReladb` 閉包變數);須以 `inited` 旗標只關本次自己建立者。
- 變異測試常見空洞:「檢核移到初始化之後」「delAll 改用原物件」兩種接線變異在初稿全綠。接線測試要對 select 與 delAll **各自**用變值 Proxy(第二次讀取回不同值)驗只讀一次;順序要有可觀察量。
- HEAD 對共享參照指數展開(案例 H19,深度 25)會使行程 OOM 崩潰:HEAD 修前紅與「拿掉 `cvOrmFind`」之變異皆須略去 H19 才跑得完。
- 外審提示詞給 sol 一律中性措辭(本次未被擋);審查副本需 `node_modules` 時以 PowerShell `New-Item -ItemType Junction`(Git Bash 的 `cmd //c mklink` 遇中文路徑失敗);beam-free 約 4 分鐘即交 0 條,且其「文件相符」「變異皆轉紅」之結論不實(未實跑變異),opus 約 48 分、sol 約 18 分各找出可證實之缺陷。

## 第 66 項批 1f(2026-10-20,字串良構 R13;探測、變異、審查包腳本與輸出在 `主控任務夾 20261020172106 之 agent-out/批1-reladb-evidence`;結案時 ./tmp 已清除)

- **只在 `normPk` 加判定不夠**:建議書「`normPk` 字串分支回 `{kind:'invalid'}`」會讓 `autoGenPk:true` 時 `procPk` 把呼叫端所給之不合格 id 當成[未給主鍵]而以 UUID 取代(`isEffPk` 即 `normPk(...).kind !== 'invalid'`)。須先以 `chkWf` 逐筆檢出並整批 reject(save 為逐筆),`normPk` 之 invalid 只是 `selectByPk` 等的第二道防線。看到[沿用既有無效主鍵處置]時要想:既有處置在 `autoGenPk:true` 是補值,不是拒絕。
- **`useStable` 的佇列延後複製**:`ee.insert` 等經 `pmQueue(1)`,其 `run` 內先 `await delay(1)` 才呼叫函數;原函數內之 `cloneDeep(data)` 因此在輪到時才發生,呼叫端於呼叫後立即改動原數據(重用同一陣列)會改變實際寫入值(HEAD 即如此,與良構無關,案例表 `toctou:*:mutate-after-call` 才發現)。修法是在註冊處以 `snap(fn)` 於呼叫當下同步複製(複製拋錯回 rejected promise),函數內不再複製。測 TOCTOU 要用 `useStable` true/false 兩種;`afterCall` 在 `wo[api](...)` 回傳後、await 前同步改動。
- **shared instance 與第二個物件**:同一 `WOrmReladb` 物件混用[給 instance]與[不給 instance]會互相關閉(閉包內單一 `sequelize` 變數),測[不給 instance]必須另建一個物件做呼叫、原物件的 instance 只做驗證讀取;不同物件持有之 instance 不可互傳(會得 `instance is closed`,因 `procClosed` 看的是該物件自己的閉包)。
- **預檢失敗不得關閉先前持有之連線**:與 R11 同型,`insert`/`insertBulk`/`save`/`del` 之 `finally` 原為 `if (instance === null) closeSequelize()`,新增預檢(在 `initSequelize` 之前拋錯)後必須配 `inited` 旗標,否則 `wk.init()` 之後以 `wk.insert(壞資料)`(不給 instance)失敗會把 `wk` 之連線關掉。save/del 另有[全部不合格不連線]:此時 `si` 為 null,後續 `si.err`/`si.mds` 須判 null。
- 去回顯之既有訊息共 4 處:`normPks`、`del` 兩條、`saveOne` 重試耗盡;後者須[預讀見該列且更新連續三次未命中]才可觸發,真實併發構造不出,測試以替身 `ins.mds.twf.findOne`/`update`(測後 `delete` 還原為繼承之靜態方法)構造;首輪變異 W22 存活即因缺此案。
- 實測 HEAD(證據夾 `probe-head-sqlite.txt`、`probe-head-mssql.txt`,腳本 `scripts/head-probe.mjs`:以 `git show HEAD:src/<檔>` 取 HEAD 副本後執行):sqlite 與 mssql 預存 `'a\uFFFD'` 後 `insert('a\uD800')` 皆回 `nInserted:0 ok:1`(視為重複,靜默少寫一筆),`save` 覆寫該列(mssql 還把該列之 id 改成孤立代理),`del` 刪該列,`selectByPk` 回該列;mssql 無預存時保真存入。NUL 主鍵:sqlite 之 `insert` 存入而其餘函數以 `SQLITE_ERROR: unrecognized token` 失敗,mssql 全部存入/不命中而 `del` 回 `n:0`,`a\0` 與 `a` 依排序規則相等(`insert` 回 `nInserted:0`)。`opt.storage` 為 `s\uD800.sqlite` 與 `s\uDC00.sqlite` 的兩個物件實際共用同一檔(`s\uFFFD.sqlite`)。
- 排序規則(D4)實測:`SQL_Latin1_General_CP1_CI_AS` 下 `N'a'`、`N'a'+emoji`、`N'a'+NCHAR(0xFFFD)` 兩兩相等,`Latin1_General_100_BIN2` 下皆不等(證據夾 `collation-probe.txt`;用 `docker exec <容器> sqlcmd -d worm -Q`)。
- 本機 `docker run` 前以 `getFreePort()` 取埠有競爭:他程序(同機其他 agent 之容器)可能在取埠與綁定之間佔用,`api-mssql.test.mjs` 現於綁定失敗(錯誤含 `bind`)時換埠重試至 5 次。容器收尾 `docker rm -f -v`,`stopContainer` 先記下 `.Mounts` 之 volume 名稱,移除後回驗容器與 volume 皆不存在(mssql 2022 映像實測無匿名 volume,仍保留回驗)。
- 案例表逐案在 sqlite 約 3.5 分鐘/全表、mssql 約 4.5 分鐘(每案約 70–110 ms;1100 餘案 x 3 組);變異每個存活者要跑滿 3.5 分鐘,故證據夾 `scripts/mutate.mjs` 並行 4 個、unit 與 api 兩者皆跑並分記[由誰轉紅],以知悉某變異是否只被結構掃描(unit)殺死。
- 工具:harness 會把工具參數內之 `\uFFFD`(及其他良構跳脫)還原成字面字元,孤立代理 `\uD800` 則保留;寫完含 `\uFFFD` 之檔後執行證據夾 `scripts/fix-esc.mjs <檔…>`(把字面 U+FFFD 還原為跳脫文字;使用時複製到 ./tmp)。`Edit` 之 `old_string` 含 `\uFFFD` 時對不上已還原之檔,錨點要避開含該字元之片段。

## 第 78 項(2026-10-19,寫入側 DATE 範圍檢核 R12;探測在 `tmp/wprobe/`、`tmp/head/`、`tmp/mut/`、`tmp/mdbprobe/`、`tmp/review78/`)

- sequelize 寫入 DATE 之實際轉換(6.37.1 `data-types.js`):`DATE._sanitize` 對 truthy 非 Date 值做 `new Date(值)`,falsy(`''`、`false`、`NaN`)不轉;無效時間不報錯,存為文字 `Invalid date`(`Validator.isDate` 在 create 路徑並未擋)。`DATEONLY._sanitize` 以 `moment(值).format('YYYY-MM-DD')` 依**本地時間**格式化;`new Date(8.64e15)` 得 `275760-09-13`、`new Date(-8.64e15)` 得 `-271821-04-20`(之後查詢階段 `_stringify` 對該文字再過一次 moment,負年份變 `Invalid date` 才真正存入),`'+010000-01-01'` 得 `10000-01-01`。故 DATEONLY 要判「`_sanitize` 所得文字」而非存入文字;`_sanitize` 不產生 `Invalid date` 於有效時間(曾寫的 `isTimeLike` 分支為死碼,變異 M23 存活而發現並刪除)。
- 本套件 `select` 對 DATE 欄回 raw 文字(sqlite:`YYYY-MM-DD HH:mm:ss.SSS +00:00`;mssql:Date),測試讀回要正規化(`normD`),年份 > 4 位數之 sqlite 文字也要能解(`\d{4,6}`)。
- mssql 修前(HEAD)對範圍外值之實跑:`Conversion failed when converting date and/or time from character string.`——`insert` 逐筆 create 無回滾(前面合法筆已寫入而 reject)、`insertBulk` 因交易無一筆寫入、`save` resolve 且該筆 `ok:0`、其餘照寫。表示 HEAD 在 mssql 即非「整批」;現行於送出前整批拒,兩方言一致。探測法:複製 `api-mssql.test.mjs` 之容器啟停程式,換成自訂 describe(`tmp/wprobe/mkprobe-mssql.mjs`)。
- 修前紅法:`tmp/wprobe/mkhead.mjs` 以 `git show HEAD:src/<檔>` 取 HEAD 之 src 放 `tmp/head/src`、現行 test/models 複製過去,以 `quiet-run --cwd tmp/head` 跑 mocha(`node ../../node_modules/mocha/bin/mocha.js`,靠祖先目錄解析 repo 之 node_modules)。**失敗的測試不得留下開啟中的交易**(sqlite 會鎖庫,連累同 describe 後續案成 `SQLITE_BUSY` 的 before-each hook 失敗而整組中止,紅燈數被低估)——測試內交易一律 try/finally 回滾。
- 變異法:`tmp/wprobe/mutate.mjs` 把 src/test/models 複製到 `tmp/mut/<名>/`、副本一律轉 LF 後以字串錨點套單一變異,unit + sqlite 並行 3 個,M04(只檢 sqlite)另需 mssql 容器。src 檔行尾:`WOrmReladb.mjs` 為 CRLF、`cvFind.mjs` 為 LF(Edit 工具保留原行尾),字串錨點含換行時須先正規化。
- w-orm-mdb 實測(已發布 1.0.37,Jet 4.0,主機 Asia/Taipei;`tmp/mdbprobe/`):範圍外 `Date(±8.64e15)`、`+010000-01-01`、UTC 年 9999 末刻(本地已跨 10000 年)皆被 Jet 以 `Syntax error in date in query expression '#…#'` 拒收(fail-closed,訊息為資料庫層);但**年 1–99 被靜默改年**(`0001-06-15` 存成 `2015-01-06`、`0029`→`2029`、`0050`→`1950`、`0099`→`1999`;`0100` 起正確),屬 Jet 日期字面常值之兩位數年解讀。Jet 日期為數值,無字典序問題($lt/$gt 對成功寫入者依時間序)。npm 安裝時 sqlite3 的 install script 被擋(`allowScripts`),把 repo 已編好之 `node_modules/sqlite3/build` 複製過去即可;mdb 依 `path.resolve()`(cwd)找 `src/connMDB.exe` 或 `node_modules/w-orm-mdb/src/`,故探測要以 cwd = 安裝夾執行(`quiet-run --cwd`)。
- 外審:`codex`(sol)於 22:05 左右回 `You've hit your usage limit`(約 22:41 恢復)→ 依規改派 Gemini 4 Argon(`gemini-4-argon-high`,`skipPermissions:true`,`addDirs:[repo]`);探測 27 秒通過。審查者有執行權限時,提示詞須禁 docker/`npm install`/git 改動,並在派工前後各存 repo 檔案 md5 比對(`tmp/review78/hash-before.json`)。

## 第 94/87 項審計(2026-10-21,IR 採用之第二個 PoC 與浮動時間;產物在 `tmp/poc94/`,報告 `主控任務夾 20261021080241 之 agent-out/run01-審計與方案.md`)

- **以 `lowerFind` 切換 `cvFind` 之結果集等價(兩方言 1940 + 9000 個 find 差異 0),但碼量不減(走訪與發射段 114 → 約 152 行)、CPU +40–120%**;故 IR 採用之價值只在系列契約對齊。結果集等價不等於 where/SQL 等價:同欄 `$in` 與比較之次序、單項展開、同型攤平、`$eq:true` 物件形狀皆變;唯一紅的既有測試是數 where 樹邏輯層數者。
- **where 頂層恆 `Op.and` 是承重的隱含性質**:sequelize `_mergeFunction`(`model.js:626-648`)對 scope 與傳入 where 皆為 plain object 時 `Object.assign`,頂層同名鍵(單葉同欄、`Op.or`)被覆寫而越出 `defaultScope`;scope.where 為 `Sequelize.literal`/`Sequelize.where` 時(非 plain)scope 直接被丟掉(現行即如此,`chkScopeForDelAll` 不擋)。**單一結構修法**:Sequelize 實例 `define` 層級 `whereMergeStrategy:'and'`(5 種 scope × 4 種 find 零越界)。測 scope 要驗**實際被刪主鍵集合**,不只比筆數。
- **負偏移與夏令時區之 DATE 條件**:記憶體 sqlite 以 UTC 文字存 DATE,Jet 牆上 `9999-12-31 23:59:59` 於負偏移時區換算為 UTC 年 10000,字典序小於 `2026-…`,被 `$lt` 誤中而 `delAll` 刪掉;有夏令之 UTC+ 時區(柏林、Lord Howe)於夏令跳過之牆上時刻亦錯。浮動時間(牆上分量作為 UTC 分量,`Date`/epoch/帶時區字串取主機本地分量)解之,且**不依賴 IR**。mdb 現行全套測試於 `TZ=PST8PDT` 亦全綠(對此缺陷零偵測力),須另設時區矩陣測試。
- **時區切換**:Windows 上啟動時 `TZ=<IANA 名>` 不生效但 POSIX 名(`PST8PDT`、`EST5EDT`)可;執行期 `process.env.TZ = '<IANA 名>'` 可即時生效。預言機取牆上分量用 `Intl.DateTimeFormat(timeZone: 名稱)`(ICU),獨立於本地 getter 實作。
- **以副本跑下游套件測試而不動其 repo**:把 mdb 之 `src/`、`test/`、`models/`、`package.json` 複製到 `tmp/poc94/mdb*/`,另建 `node_modules/w-orm-reladb/{package.json,src}` 接現行或試作版,其餘相依由祖先目錄之 repo `node_modules` 解析(單一 sequelize);cwd 設為副本夾,`connMDB.exe` 與真 Jet 可跑(全套約 8 分鐘)。mdb 實際安裝佈局為單一 hoisted sequelize,「兩份 sequelize」只在 npm link/pnpm/並排 repo 出現。
- **差分程式自身須有自測**:外審以注入故障證明早期版本漏檢 delAll 拋錯、只比筆數、兩臂同被拒收、離開碼恆 0;強化後以 `--selftest none-match|delerr|del-other` 驗證會報異常且離開碼非 0。觀測量要含完整列、實際被刪主鍵集合、錯誤類別。
- **外審發現之派工事實**:minimax(opencode)第 1 次派工 8 分多後 exit 0 而無 `findings.md`、stderr 無任何限流字樣,重派時改提示詞「開工 10 分鐘內先建檔、每完成一項即追加」即完成(8 分鐘 13 條);sol 24 分鐘 16 條,擅長以注入故障驗證驗證程式本身。審查者之嚴重度常偏重,須自行重現。
- 發射器 fail-closed 不只擋未知節點型別,也要擋既有節點之未知 `op`(`mOp[op]` 為 undefined 時 sequelize 退回等值並依欄型 stringify,DATE 欄成查詢當日)、旗標非布林、`in` 之 `not=true` 且空 `vs`(契約為不產生,不得靜默發為恆假)。`lowerFind` 對 `$nin:[]` 其實會產生該節點(檔頭「不產生」指上游已拒收)。

## 第 94/87 項實作輪 B1+B2+B5(2026-10-21,浮動時間、`_lowerFindCases` 契約表、`whereMergeStrategy`;產物在 `tmp/pre/`、`tmp/mut/`、`tmp/review/`、`tmp/mutate.mjs`)

- **mocha 同層 `it` 先於子 `describe` 執行**:累計型斷言(如[格數 = 1460])若與被計數的 `it` 巢狀不同層,會在計數前先跑而得 `{}`。把被計數的 `it` 與統計 `it` 放同一層(時區改為 `it` 標題前綴,不開巢狀 `describe`)。
- **修前紅要有資訊量**:新測試 import 了尚不存在的匯出時,整個檔案載入即 `SyntaxError`(紅,但無資訊,且連累同檔其他群組)。作法:複製 `src test models` 到 `tmp/pre/`,於副本 `cvFind.mjs` 末加 `export const toFloating = () => null` 樁,以 `tmp/run-in.mjs tmp/pre <測試檔…>` 跑——得 115 紅:浮動時間全部、literal 與 `Sequelize.where` 兩種 scope 越界(`select({})` 亦回全部列、`selectByPk`/`del` 亦越界)。
- **sequelize `whereMergeStrategy` 可被 model 自身選項蓋過**(`Utils.merge(define 預設, model options)`):只在 `define` 層設 `'and'` 擋不住 model 自己寫 `'overwrite'`;匯入後對 `md.options.whereMergeStrategy` 一律設 `'and'`(sequelize 於查詢時才讀,事後設定即生效)。外審 sol 實證。
- **V8 `Date.parse` 接受曆法不存在之帶時區 ISO**:`Date.parse('2026-02-30T00:00:00Z')` 得 3 月 2 日(不是 NaN),所以帶時區字串必須先 `isCalendarDate` 驗曆法;無時區字串分支另以欄位回驗,兩分支的非法日期都要有測例(首輪變異存活即因測例只走無時區分支)。小數秒需有「截斷與四捨五入結果不同」之值(`.1239`、`.9999`)才抓得到進位變異。
- **測試時區矩陣 ≠ 輸入形式矩陣**:時區是主機維度,輸入字串之偏移(`-08:00`、`+0530`)是輸入維度,兩者要分開交叉;只把主機時區做滿,刪掉負偏移輸入分支仍全綠(sol F3 實證)。
- **`toFloating` 讀 `Date`**:用內建 `Date.prototype.getTime.call(v)` 讀內部槽(跨 realm 之 `Date` 可、非 Date 拋 TypeError 由外層 `try/catch` 轉 `null`),建普通 `Date` 再取本地分量;`v instanceof Date` 會把 `vm` 跨 realm 之 Date 誤判為非 Date,物件自有 `getTime`/`getFullYear` 之覆寫也會改變結果。
- `del()` 回傳**陣列**(單筆也是 `[{n,nDeleted,ok}]`);`save()` 單筆亦回陣列。測試 `r.nDeleted` 會得 `undefined`。
- npm 安裝依賴會把 `package.json` 末尾補換行(原檔無尾端換行),`git diff` 多一行雜訊;改後以腳本去掉。
- Windows `process.env.TZ` 執行期切換:12 個 IANA 時區(含 `Pacific/Chatham`、`Asia/Kathmandu`、`Australia/Lord_Howe`、`Etc/GMT+12`)在 Node 24 皆即時生效,`tzSelfCheck` 以 `getTimezoneOffset` 對 Intl(ICU)偏移自證;api 層 mssql 之 DATE 參數以 sequelize `timezone`(+00:00)格式化,與主機時區無關,故同一矩陣可在 mssql 跑滿。
- **變異驅動補測**:`tmp/mutate.mjs`(21+ 變異,3 並行,每個約 1 分鐘)首輪存活 2 個(毫秒四捨五入、帶時區字串略過曆法驗證),sol 外審另找出 5 個存活(負偏移、無冒號偏移、scope 內 `del`/`save` 空轉),補測後全數轉紅。變異腳本之錨點用 `from`/`to` 字串(`apply` 函數處理同樣的錨點出現多處者,如 save/del 的 `let md = …`)。
- **外審派工事實(本輪)**:sol(`gpt-6.1-sol`/max/`workspace-write`,cwd = 其輸出夾,`work/` 放倉庫副本,Node 依祖先目錄解析 repo 之 node_modules,免 junction)約 31 分出 8 條且自帶還原雜湊、獨立 witness,額度未用盡;其強項是對測試做變異並以獨立 witness 證明存活變異確可觀測。minimax(opencode,`--variant xhigh --print-logs --log-level ERROR`,匿名)第 1 次 exit 0 但無任何發現:模型把工作夾絕對路徑拼錯(`w-orm-reldap`),觸發 `external_directory` 自動拒絕後整個工作階段中止、`findings.md` 只剩標題;**審查包須全部放進其 cwd(brief、diff、帳本、README、倉庫副本),提示詞要求一律用相對路徑、工具被拒時改相對路徑重試、每項完成即追加**;第 2 次同設定約 34 分完成 8 條,其中 F8 為誤讀(案例表該案 `id` 為字串 `'undefined'`)。兩者皆未偵測到的類別:`save` 行為變更由 minimax 提出(sol 的探測列為「未發現越界更新」),sol 的 F2(model 層級覆蓋)則 minimax 的變異恰證實(M9)。
- 派工中途修改 repo 時,審查者讀的是派出當下之副本;其「存活變異」可能已被我之後補的測試殺死(minimax M10 即 define 層策略,我在其快照後才加策略斷言),收回後須以最新程式重跑其變異再核對,不可直接採信。
