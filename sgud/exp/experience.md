# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.

較早之章節於 2026-12-24、2026-12-30 抽出至下列各檔(只搬移,標題與內容不變;檔名有日期者為所含最後一節之日期),需要時以項次或代號 Grep:

| 檔 | 內容 |
|---|---|
| `experience_20261016.md` | 2026-10-16(審計02、再審 run03、重構 run04、最終審 run05) |
| `experience_20261021.md` | 2026-10-19 至 2026-10-21(第 33、66、78、87、94 項) |
| `experience_20261109.md` | 2026-10-31 至 2026-11-09(連線中斷〔第 209、208 項〕、sqlite storage〔第 210、213 項〕、mssql 加密〔td01〕) |
| `experience_diag.md` | 診斷輸出單一出口(reladb-run01)、`throwUrlErr` 不回顯帳密(run02)、`genModelsByDB` 接上單一出口(run03)、遷移至 wsemi 共用模組(mig-reladb)、註解去除之盲點(reladb2) |
| `experience_20261205.md` | 2026-11-20 至 2026-12-05(主鍵給了即拒絕、自有屬性、曆法判定、主機時區換算) |
| `experience_20261224.md` | 2026-12-15 至 2026-12-24(模型檔外來文字與訊息詞彙〔第 1204 項〕、字串字面值出口〔第 1238 項〕、多筆 `insert` 全有全無〔第 1534 項〕) |

## 條件(find)與 sequelize(2026-10-14 審計 run01 實測)

- sequelize 6 不認字串 `$` 運算子(未設 `operatorsAliases`);無法辨識之物件會被交給**欄型之 stringify**,結果依欄型而異且多為靜默:FLOAT/REAL/DOUBLE→`'NaN'`(`data-types.js:248-263`),INTEGER/DECIMAL→`'[object Object]'`(`:166-174`),DATE→`moment(物件)`=本地今日 00:00(`:331-342`),STRING/TEXT/BOOLEAN→`Invalid value` reject。故「reject 了就安全」不可推廣:同一條件在 DATE 欄會刪錯列並回報成功。判斷條件相關問題時**一定要跨欄型與方言實測**,不可只用字串主鍵欄。
- sqlite 對 `'NaN'`、`'[object Object]'` 只是不命中(靜默 n:0);mssql 對數值欄會轉換失敗而 reject;DATE 欄兩方言都靜默以今日 00:00 比對。
- sequelize 欄位層 `Op.not` 遇物件改為 `Op.ne`(`query-generator.js:1978-1983`),不支援 `{f:{[Op.not]:{[Op.gt]:x}}}`;要否定運算式須提升為頂層 `{[Op.not]:{f:{…}}}`。
- `Op.substring`/`startsWith`/`endsWith` 不跳脫 `%`、`_`(`query-generator.js:2021-2032`);mssql 之 `[ ]` 亦為萬用字元;SQLite LIKE 無預設跳脫字元,須帶 `ESCAPE`。
- lodash `each` 對具數值 `length` 之一般物件當陣列樣迭代;處理使用者給的物件鍵一律用 `Reflect.ownKeys`。lodash `each` 也不走 Symbol 鍵。
- 以 logging 觀察實際 SQL:`wo({...opt, logging: true})` 時 sequelize 以 `console.log` 輸出(並有 SEQUELIZE0002 棄用警告),探測時暫時替換 `console.log` 收集即可(見 `tmp/audit01/probe-sql.mjs` 之作法)。

- sequelize 之 where 還有下列靜默行為(2026-10-16 外審 sol 實測、本人核對):空條件(`{}`、空 `Op.and`)於 OR、NOT 內被濾除(`$nor:[{}]` 會變全部),故恆真恆假要以 `literal('1 = 1')`/`literal('1 = 0')` 明寫;非 `Op` 成員之 Symbol 鍵被丟棄(`utils.js` 之 getOperators);欄位名 `''` 經 `_joinKeyValue` 變成常數 `WHERE 1`;欄位層 `Op.or`/`Op.and` 會提前 return 而丟棄同層其他運算子;`Sequelize.col(屬性名)` 不做屬性→欄名映射。
- sqlite 比較不同型別不報錯(INTEGER < TEXT 恆真),型別不符之條件在 sqlite 會變成全刪,mssql 則轉型失敗 reject——條件值一定要依 model 欄型檢核。
- sqlite 之 `LOWER()` 只折疊 ASCII;mssql 依定序(實測 `SQL_Latin1_General_CP1_CI_AS` 之 `LOWER('É')` 可配 `é`)。
- model `defaultScope` 之 limit/order 會套進 findAll,但 sqlite 之限量 destroy 用 rowid 子查詢而不採 order。
- `ESCAPE '!'`:`!` 在 sqlite、mssql、postgres、mysql 字串常值皆無特殊意義,可免依方言跳脫 ESCAPE 子句本身;mssql 下 `![` 可跳脫字元類。
- mssql 比較「欄位 vs 字串常值」時把字串轉成欄型:DECIMAL(10,2) 對 `'1.254'` 四捨五入而命中 1.25;INTEGER 對 `'2.5'`、`'1e3'`、`'5.'` 轉型失敗;sqlite 則依型別親和(`'1e3'` 命中 1000、`'5.'` 命中 5)。數值字串要依欄型用嚴格正則並檢 DECIMAL 之 scale(`type._scale`,未指定為 undefined)。
- DATE 欄給 |epoch| > 8.64e15 之數值,sequelize 會 stringify 為 `'Invalid date'`;無時區之日期字串由 moment 依主機時區解析(CI 為 UTC、本機 UTC+8,結果不同)。驗證要另以 `TZ=UTC` 跑一次。
- 外審派工時我仍在改檔,三位審查者都自行快照比對(opus 之 snap/snap2、deepseek 記 md5)——下次可在任務書寫明「工作樹可能變動,以快照為準」,或先凍結再派。

## 主鍵型別(2026-10-16 run04 實測)

- 系列規則:主鍵值依主鍵欄型別「轉型」而非拒收(字串主鍵欄之 123 即 `'123'`),與 w-orm-mdb 之 `normPk`、上游 w-serv-orm 一致;判斷主鍵型別之處置前先讀 w-orm-mdb `src/pk.mjs`(只讀)。
- 送出前不檢查時(run03 碼之紅燈實測):整數主鍵欄之 `'012'` 於 sqlite、mssql 皆轉為 12 而 selectByPk 命中、del 刪掉 12;del `12.4` 兩方言皆 ok 1、未刪(`12.4` 之 insert 行為未單獨觀察)。
- mssql 之 DECIMAL(10,2) 主鍵收 1.254:寫入時捨入為 1.25 而撞既有鍵(insert 回 nInserted 0、save 該筆 ok 0),selectByPk(1.254) 卻回 null;sqlite 另存 1.254。凡「寫入會改變鍵」之值都要在送出前判為型別不符。
- HEAD 實測(`tmp/run04/accept-*-head.json`):mssql 之 nvarchar 主鍵欄以數字比較時把**欄位**轉成 int,表中只要有一列非數字(如 `'1.5'`)即 `Conversion failed` 而 reject;sequelize 把 `Infinity` 原樣寫進 SQL 而成欄名錯誤(`no such column: Infinity`),sqlite insert 則存成 `'Inf'`。
- BIGINT 讀回:sqlite3 驅動回 JS 數值(`9007199254740993` 讀成 `9007199254740992`,失精度),tedious 回字串。驗收比對時只比結果類別,不比讀回表示。
- 驗收腳本範本 `tmp/run04/accept.mjs`(4 種主鍵欄 × 輸入 × 7 函數,mssql 自建 `worm-audit04-mssql` 埠 9064 並移除);結案隨 `./tmp/` 清除時,作法即本條。
- eslint 之 no-new-wrappers 禁 `new String`;測包裝物件改用 `Object('a')`、`Object(5)`。

## model 檔與 importModels

- `modifyModel` 每次操作都 `writeFileSync` 呼叫端之 model 檔(並 trim 每行、刪空行、CRLF 變 LF);多行程併發會把檔截為 0 位元組。探測或測試時**一律把 model 複製到 `./tmp/` 或 `test/_tmp/`** 再以 `fdModels` 指過去,否則會動到版控中之 `models/users.js`(至少改 mtime)。
- `requireModel` 用 CommonJS `require`,同一行程內有快取:model 檔被毀後本行程仍可運作,新行程才失敗——驗證 model 檔問題要另起行程。
- 2026-10-16 起改為不寫 model 檔:`id` 缺 `primaryKey` 時於記憶體內補(暫以實例自有屬性包裝 `sequelize.define`,`finally` 內 `delete` 即回復原型方法)。照搬 w-orm-mdb 之「需要時寫檔後 rename」仍會在第一次讀取時寫檔(違反 T9),故不採。`requireModel.js` 與 `genModelsByTabs.mjs` 被 w-orm-mdb、w-data-collector 深層引用,勿改簽章或路徑。

## 發布產物(dist)

- 測試只跑 `src` 時,打包才出現之缺陷完全看不到:`require(fn)`(非字面值)被 commonjs 外掛換成必拋 `Could not dynamically require` 之樁,自 2021-05-12 起所有 dist 之 js 型 model 皆不可用,2026-10-16 才由主控轉來 w-package-tools 審計之發現。判斷「經 main 可用」只能以建出之產物在「已安裝佈局」(`app/node_modules/w-orm-reladb/{package.json,dist}`,由 app 以套件名 `require`)實跑,`require(main)` 成功只是必要條件(本例 require 成功,呼叫 importModels 才拋)。作法見 `test/api-dist.test.mjs`:複製 `toolg/gDistRollup.mjs` 只換 `fdTar`,於專案根目錄以子行程執行(babel.config.js 與 package.json 才與發布一致),約 5–15 秒。
- 打包後之樁被 `initSequelize` 轉成 `can not import model: …`;真正原因只在 `console.log(r)` 之輸出內。看到此訊息而 src 正常時,先查 dist 是否含 `Could not dynamically require`。
- gDistRollup 未給 `runin`,w-package-tools 以 browser 模式解析(`preferBuiltins:false`):Node 內建模組(`fs`、`path`、`module`)須列入 `external`,未列者解析不到而被當成 external 並發警告,產物仍 `require` 之。
- 以 sequelize 建構期例外測試錯誤管道:本套件不相依 mysql2、pg、mariadb、@journeyapps/sqlcipher,`mysql://`、`postgres://`、`mariadb://`、`useEncryption:true` 之 sqlite 皆於 `new Sequelize` 拋 `Please install … package manually`/`Unable to find dialect at …`,不需連線(2026-10-16 實測)。

## 測試與環境

- `npm test` 約 1.5 分鐘(2026-10-16,含 api-dist 之建置;474 案),mssql 由 `test/api-mssql.test.mjs` 自建自刪容器 `worm-test-mssql`(需 docker daemon 已啟動)。
- 臨時方言實測:可用使用者機器上既有之映像起容器,條件為不拉新映像、埠 9060–9079、`--rm`、容器名以 `worm-audit` 開頭、用完即移除並記錄;不得動 `mssql-worm`、`postgresql-worm`(主控 2026-10-16 裁定)。腳本範本 `tmp/audit01/mssql-ct.mjs`(審計結案後隨 `./tmp/` 清除時,其作法即本條)。
- 本機僅有 `sqlite3`、`tedious` 驅動;mysql/mariadb/postgres 無驅動無法實測(sequelize 建構即需驅動)。
- 系列語意參照可用 w-orm-lmdb 之 `node_modules/mingo`(`createRequire('<w-orm-lmdb 套件根>/package.json')('mingo')`),只讀。
- 比對修前行為:以 `execFileSync('git', ['show', 'HEAD:src/WOrmReladb.mjs'])` 取原碼副本放 `./tmp/`,不用 stash/checkout。

## 2026-12-26(一批之列、`undefined` 欄、`save` 之內容相同;R37、R38)

- **預讀以 `raw: true` 取得者不是寫入時之形態**:sqlite 之 DATE、JSON 讀回為文字,BOOLEAN 為 `1`、`0`;mssql 之 BIGINT 讀回為文字,DECIMAL 為數字,TIME 為 1970-01-01 之 `Date`,CHAR 補滿空白。直接與所給值比較,同值再存即一律算改動;此類問題只看 STRING、INTEGER 欄之案看不出來,須以「欄型別 × 值」之矩陣同值再存一次。
- **要知道存入後之內容而不多查一次**:`md.build(值)` 執行 setter 與型別轉換,`queryGenerator.format(值, 欄, { context: 'UPDATE' }, (r) => r)` 給出實際綁定之值,兩者皆不連線。`ins.changed()` 另含 setter 所設之他欄,不含預設值。
- **判為相同即不寫入,故寧可漏判**:驗證以「甲後存乙,與另一列直接存乙」兩者之庫內位元組相比,有不同而回 `nModified: 0` 者即為漏寫。相近值(恰為進位邊界之小數、相鄰之大整數、大小寫、前後空白)才驗得出,隨機值幾乎不會碰到。
- **sequelize 6 寫入時自行略過 `undefined` 之欄**,但新增時仍以 `undefined` 呼叫自訂 setter;setter 若設了值(如 `String(v)` 得 `'undefined'`)就會存入。
- **`cloneDeep` 保留陣列內之共用參照**:`[r, r]` 複製後兩個元素仍為同一物件,於其上補主鍵即兩列同鍵。
- **`isearr([{}])` 為 `false`**(wsemi 之「有效陣列」要求元素非空),拿它判定「有沒有資料」會把一列空物件當成沒有資料。
- **連線網址用 `localhost` 而容器只綁 `127.0.0.1` 者**:Windows 之 `localhost` 先解析為 `::1`,每次連線先被拒一次才改走 IPv4;測試一律寫 `127.0.0.1`。

## 2026-12-27(文字等欄之位元組值、mssql 之 `BLOB` 欄給 `null`;R39)

- **mssql 之 `null` 參數沒有一種型別適用全部欄位**:驅動把 `null` 宣告為 `nvarchar`,`varbinary` 欄拒收;改宣告 `varbinary` 則換成文字欄、日期欄拒收。要依欄型處置,而 sequelize 之 `beforeQuery` 只看得到參數值,看不到欄型,故於產生語句時處置。
- **sequelize 之 `queryGenerator` 為每個實例專有**,取代其函數不影響使用端另建之實例;選項帶 Symbol 鍵者,`Utils.cloneDeep` 與展開皆保留,可用以分辨本套件之寫入與 hook 自行寫入。`insertQuery`、`updateQuery`、`bulkInsertQuery` 被呼叫時,setter、驗證、全部 hook 皆已執行,所得即存入之值。
- **所給之值與存入之值之間有三處會換掉位元組值**:`DATE`、`DATEONLY` 欄於建立實例時即 `new Date(值)`(`new Uint8Array([1, 2, 3])` 之文字 `1,2,3` 成為 2003 年 1 月 2 日),在 setter 與 hook 之前;`BOOLEAN` 欄把長度 1 之 `Buffer` 換為布林;`FLOAT` 類把 `Buffer` 寫成文字 `NaN`。只檢核存入之值會漏掉第一種,只檢核所給之值會誤拒 hook 轉為文字者。
- **sqlite3 驅動收到 `DataView` 時於回呼內拋出 `Invalid argument`**,成為未捕捉例外而整個行程中止,`await` 接不到。逐格探測須每格先記錄再執行並可續跑,否則一格中止即失去全部結果。
- **持有交易之測試案先結束交易再斷言**:斷言先失敗則交易未結束,sqlite 之鎖使其後各案逐一等到上限而失敗,改前紅之案數因此虛增(本次 28 案之外另有 19 案為連帶);mssql 則為該連線不歸還,收尾之關閉一直等到逾時。交易一律於 `finally` 結束。
- **`string violation: <欄> cannot be an array or an object`** 是 sequelize 對文字欄之所有非字串物件之訊息,型別陣列、`DataView` 亦得此句,且 `bulkCreate` 不執行驗證而得驅動之另一句;要單一訊息須自行檢核。
- **新舊對拍之差異不能只看「是否屬預期之類別」**:本次改動處之差異全落在預期之欄與值,仍有 17 格與規格不符(以字串所寫之二進位欄,`insert` 拒絕字串而 `insertBulk` 改後存入;要求為兩者相同)。以另寫之判定腳本逐格依規格句判定(拒絕者之訊息、未寫入、事件;存入者之位元組;兩函數互比)才看出。
- **由資料表產生之 model 會以字串寫型別**(`"VARBINARY(50)"`、`"NCHAR(10)"`),以 `type.key` 分類者一律漏掉;型別全集之測試須含字串型別。

## 2026-12-27 修正輪(判定改於產生語句時、事件之複本;R39)

- **只比存入內容之對拍看不出「多執行一次」**:為判定而先 `md.build(值)` 者,有效輸入之存入內容、回傳、事件皆與改前相同,而 setter 執行兩次(setter 內計次、取號、寫紀錄者即受影響)。有效輸入之對拍須另計 setter 與各 hook 之次數。
- **判定放在產生語句時**(`insertQuery`、`updateQuery`、`bulkInsertQuery`),所得即本次要寫出之欄與值:不必預先建立實例、不會以省略欄之預設值判定、不必猜 hook 之結果。代價為壞列之前各列已送出:多筆 `insert` 包於交易者整批回復,不包者(`postgres` 方言、加密 sqlite)可能已寫入。故由所給之值即可確定者仍於寫入前判定。
- **`bulkCreate` 交給 `bulkInsertQuery` 之欄位表每次另建,各欄位之定義則為 model 內之同一物件**:要認「是不是這個 model」須比對欄位定義物件,比對欄位表本身一律不成立。
- **`validate: true` 之 `bulkCreate` 以 `AggregateError` 拋出**,其 `errors` 為各列之 `BulkRecordError`(`errors`、`record`),驗證函數或 hook 所拋之原錯誤在其內層。
- **打包後之 dist 內,lodash 之 `cloneDeep` 複製 `Buffer` 時與原值共用記憶體**:lodash 見到 `exports` 與 `module` 即改以 `buffer.slice()` 複製,而 `Buffer` 之 `slice` 不複製。直接使用 `src`(ESM)時沒有這兩個變數,故測 `src` 一律正常。呼叫端於呼叫後改動原 `Buffer`,經 dist 使用者存入的是改動後之內容。測法有二:以打包後之 dist 實跑(`api-dist`);於子行程先設 `globalThis.exports`、`globalThis.module` 再載入 lodash(`unit-cvbytes`),並斷言 `cloneDeep` 確已共用,證明條件成立。
- **原給使用端原值之處改給複本,複本須保留原型,且不可以賦值設欄**:lodash 之 `cloneDeep` 以 `複本[欄] = 值` 設各欄,原型上有同名 setter 者會呼叫之,複本即少了該欄。本套件補主鍵用 `defineProperty`,正是為了避開它;事件改給 `cloneDeep` 之複本後,`save` 之 `change` 事件少了主鍵。
- **改共用之輸出路徑者,交件前須跑全部測試檔**:上項由既有之 R25 一案擋下,而先前只跑 R37 至 R39 各組,全綠。
- **判斷兩個 `Buffer` 是否獨立,須清零其一再看另一個**:小 `Buffer` 取自 Node 之共用配置池,`.buffer` 相同不代表共用同一段。
- **長度 0 之 `SharedArrayBuffer` 呼叫 `slice` 會拋 `TypeError`**(V8);複製一律新建後以 `set` 填入。
- **sequelize 之 `set(主鍵, 值)`(含 `row.id = 值`)於主鍵已有值時不作用,也沒有訊息**;hook 內要改主鍵須用 `setDataValue`。以 `set` 寫之「hook 改主鍵」案沒有改到主鍵而照樣全綠,由變異存活才發現;此類案須先斷言前提已成立。
- **每次執行所用之資料庫檔名不可只含行程編號**:變異檢查一輪起數百個行程,編號會重複而撞到先前之檔,`before` 即失敗而被計為「殺」(本次 187 項中 7 項)。檔名另加時刻;判殺須看紅的是哪一案,`before all` 失敗者不算。
- **變異檢查之測試指令一次須在數秒內**:sqlite 每次呼叫皆寫檔,全部 R37 至 R39 一次 44 秒;先以不連線之單元測試跑小檔、以最相關之數組跑主檔,存活者再以較大範圍重跑。

## 2026-12-27 決定儲存位置之設定之修正輪(R40 之 8.、9.;ob1681b)

- **取路徑之最末段不可只切最後一個分隔符**:`k /`、`k /.`、`a/../k ` 經 `path.resolve` 後之檔名皆為 `k `。以 `path.win32.resolve('c:/', v)` 正規化後再看結尾,各平台結果相同,且不受工作目錄影響。
- **共用函數之訊息以 `opt.` 開頭而另一入口須以 `option.` 開頭者**:於該入口以 `try`/`catch` 換前綴再拋,共用檔不動;`catch` 內之 `err` 只會是共用函數所建之 `Error`,故 `try` 內不放其他呼叫。
- **改 `src` 後先單跑釘住站點數之守門測試**:本輪 `getLoc(`、`new Error(`、`chkOrmStr(` 之站點數改變,`unit-diaglog`、`unit-readable`、`unit-wellformed` 共 4 案轉紅,皆為計數而非行為。

## 2026-12-27 決定儲存位置之設定(R40;ob1681)

- **讀取與檢核分兩段**:先依原次序讀五鍵(只擋不可讀者),再依 db、cl、url、storage、fdModels 檢核。併成「讀一鍵、檢一鍵」者,多個鍵同時無效時先報之訊息會改變,既有之次序案轉紅。
- **於 Sequelize 之 `beforeInit` hook 內拋錯不會中止建構**(hook 以非同步執行,錯誤成為未處理之拒絕)。要證明「沒有建立 Sequelize」,改於 hook 內記錄後 `delete opt.dialect`,建構即同步拋錯。
- **Windows 上 sqlite 之檔名結尾空白會被去除**:`k` 與 `k ` 為同一檔,而資料夾段之結尾空白為另一處。Node 之 `fs` 則兩者皆為另一處,故不可由 `fs` 之結果推論 sqlite。
- **`file:` 開頭之 `storage` 經 `path.resolve` 後為替代資料流**(Windows):`file:m` 之內容寫在名為 `file` 之檔內,列出資料夾只看到 0 位元組之 `file`;`file:m` 與 `file:m.`、`file:n` 與 `file:n ` 為同一處。
- **SQL Server 比對資料庫名稱時忽略結尾空白與大小寫**:`ab` 與 `ab ` 為同一資料庫(SQL Server 2022 實測)。
- **對拍工具之植入須確認真的植入**:固定植入於「第 2 個操作之回傳值」時,該操作恰被拒絕即沒有植入,得 0 處不同而看似工具失靈。改為植入於第一個有回傳值之操作,沒有植入成功者拋錯。
- **改某鍵無效值之處置時,既有測試須以值之寫法搜,不只以鍵名搜**:釘住舊行為之案散在網址形態表、選項總表、可讀性總表內,以 `new String(`、`Object(`、`''`、`5` 等值搜才找得全。

## 2026-12-29 事件發送、快照、逐實例之開關、model 載入(R41–R47;kb1774)

- **條件先深層複製再檢核,會把原應拒絕者變寬**:複製去除不可列舉之鍵並把存取器變為值;只有不可列舉之鍵之條件複製後成為 `{}`,`delAll` 即刪除全部。快照須由檢核本身產出(wsemi `cvOrmFind` 檢核兼回傳全新複本)。
- **以一個變數存放「目前之實例」者,所有收尾都要防它被別人換掉**:還原先前之實例、連鎖還原、不還原為已關閉者,每一條皆為此而生。改為各次初始化以區域變數持有、關閉函數綁定自己之實例後,這些情形不再存在,程式亦較短。
- **連線洩漏要以刪檔驗**:`useStable: false` 之並行呼叫,改前之資料與回傳全部正確,只有全部結束後刪除 sqlite 檔得 `EPERM` 才看得出有連線未關閉。
- **匯出函數加選用參數須給預設值**:`Function.length` 不計有預設值之參數,下游以 `length` 釘住簽名者才不轉紅。
- **判斷標籤之前先看有沒有自有欄位**:`Object.prototype.toString.call(v)` 會讀原型上之 `Symbol.toStringTag`,原型為存取器或 `Proxy` 時即執行呼叫端之程式。以自有可列舉字串鍵之有無先行判定,有欄位者不讀標籤。
- **逐列另建物件時,列內指向該列自己之參照須改指新列**:否則複本仍連回呼叫端之原物件。各欄放進同一個陣列一次複製,才能保留欄位間之共用參照。
- **sqlite 以 17 位有效數字把數字轉為文字**:字串欄存入之文字與 JavaScript 相同者,限絕對值不小於 0.0001、整數 9 位、小數 5 位且合計 13 位以內;14 位起即有尾段不同者(90,000 筆中 37,915 筆)。只驗小數位數與整數位數各自之上限會漏掉合計位數。
- **mssql 登入失敗而伺服器不斷線時,tedious 於回報錯誤後自行關閉連線**;以只聽本機之假 TDS 伺服器計開啟中之連線數即可量得,不需容器。
- **比對兩個 `Buffer` 之 `.buffer` 判定是否共用會誤報**:小 `Buffer` 取自同一配置池;本輪之比對工具再次踩到,改以清零其一後看另一個。
- **測試執行期間不要對 `test/` 整夾跑 eslint**:會掃到 `test/_tmp/` 內刻意寫壞之 model 檔而報錯。
- **lodash `cloneDeep` 於複製巢狀物件時讀取其 `constructor` 與 `Symbol.toStringTag`**:原型上為存取器者會被執行。頂層之列另建而逐欄定義則不讀;「存取器一律不執行」之敘述須寫明此例外。
- **改回檢查只跑最相近之測試檔時,「未轉紅」可能是檔選錯**:加密 sqlite 初始化失敗之關閉由 `unit-urlcred` 之 S7 釘住,對 `api-connfail` 則不轉紅。未轉紅者先以被改之敘述搜尋測試目錄,再判斷是否缺案。
- **只在端對端驗遮蔽時,「不可列舉之存取器」不轉紅**:其影響要由特定之鍵(`id`、`toJSON`、`valueOf`)才看得出,須對複製函數另寫直接之單元測試。
- **附加文字之腳本不可重跑**:以同名檔再次執行即重複附加。附加前先檢查標題是否已在檔內。
- **「有幾個才處置」之判斷,個數為 1 者另立一案**:`dropUndef` 之「沒有 `undefined` 欄即原樣交回」誤寫為「只有一個即原樣交回」時,既有之案皆給三個以上而全綠,由變異檢查才發現。
- **`src` 新匯入 Node 內建模組而未改打包設定,測試不會轉紅**:rollup 只印警告而仍產出可用之檔。匯入異動時一併看建置輸出(R10)。
- **等價之證據以「變異加哨兵」附上**:同一處變異另加輸出,案例走到該處而仍全綠,才分得出「沒有影響」與「沒有走到」。

## 2026-12-31 系列共用檔、`Blob` 之判定時點、重疊時刻、postgres 之 `DECIMAL`(R4、R28、R39、R40、R43、R44;pr1924)

- **sequelize 對預設值一律 `cloneDeep`**:建立實例時除 `SequelizeMethod` 外皆複製,`Blob` 即成沒有內容之 `{}`,產生語句時已看不出。要辨認者須在 model 之取值函數處帶住原物件(`keepBlobDefaults`)。只驗 setter 與 hook 者會漏掉這一路。
- **換值之時點往後移,比對內容相同之處須一併換**:二進位欄之位元組值改於產生語句時才換為 `Buffer` 後,`isSameRow` 仍以實例之值比對者,再存同一內容即被判為有改動;兩處共用 `toStored`。
- **逐欄執行之判斷,先看值再查欄位型別**:十萬列乘八欄即八十萬次,把 `get(attrs, [k, 'type'])` 寫在引數上,一般值之列亦付此成本,入口處理慢約四成五。既有寫法之短路次序是成本考量,重寫時須保留並註明。
- **深層複製只交有物件之欄**:列之各欄多為原始值,全部交給 lodash 者為入口處理之主要耗時;只交物件值之欄(同一次呼叫,保留共用參照)後約為原來之四成。
- **lodash 複製時會以 `in` 檢查原型鏈**:原型為 `Proxy` 者其 `has` 陷阱於 `cloneDeep` 內執行,發生在遮蔽之前。「陷阱執行 0 次」之斷言只能用於複製之後。
- **`isRow` 以 `Object.keys` 判定有無欄位,使描述子各多讀一次**:釘住描述子次數之測試須隨之更新,值之讀取次數不變。
- **save 之對象列與現值相同時不送語句**:「資料庫拒絕」之案須另改一欄。
- **共用測試套組新增 model 者,兩種資料庫各跑一次該組**:只在 sqlite 跑過之 model,於 mssql 可能建不出表。sequelize 於 mssql 為 `CHAR.BINARY` 欄產生 `CHAR(4) BINARY`,伺服器不收,`createStorage` 失敗於 `before` 掛勾,使該組在 mssql 之 280 案全數沒有執行,而摘要只列 1 failing。改以自寫之 `CREATE TABLE`(`BINARY(4)`)建表。
- **`can not import model: <cl>, need to use genModelsByDB, …` 亦含建表失敗**:model 檔存在且載入成功、而 `sync` 之 `CREATE TABLE` 被伺服器拒絕者,同以此訊息 reject。看到此訊息而檔案確實存在時,先查欄型於該資料庫之語法。

## 2027-01-01 各等待之上限、sqlite 之生成欄(R49、R50;rt1554)

- **mssql 驅動之「已取消」不能證明寫入未生效**:tedious 於 `requestTimeout` 送出取消,其後丟棄該句之結果,不論伺服器是取消了該句,還是已先完成。於語句將完成之際取消(SQL Server 2022),得 `ETIMEOUT` 者 94 次中有 35 次資料已寫入;協定內之錯誤位元亦分不出。寫入只有在交易內且已回滾時才確定未生效。
- **兩層上限不可相同**:外層與伺服器同時到期時,已由伺服器取消(確定未生效)者有時被外層先判為結果不明。外層固定晚 5 秒,替身與真資料庫皆由內層先到。
- **判定是否為自己的逾時不可看 `code`**:驅動、網路層與使用端之 hook 皆可能拋出 `code: 'TIMEOUT'`。以 `pmTimeout` 之 `onTrace` 得知本層到期,錯誤以物件身分登記。
- **`sequelize` 於連線成功後才交出連線物件**:登入不回應者,由外部無從取得該連線去關閉。以子類別包住驅動之連線類別,建構時即記下。
- **首條連線另有一次版本查詢**(mssql 送出以 `DECLARE` 開頭之查詢,postgres 取自連線參數),其後該連線即關閉,另開一條。以替身計連線數或關閉次數時,須把這一條算入。
- **postgres 之多筆 `insert` 不包交易,`statement_timeout` 於中途到期者先前各筆已寫入**;`insertBulk` 為單一語句而一筆不留(PostgreSQL 17 實測)。
- **升級產生模型檔之套件,須以「讀回、修改、再存」驗**:只驗讀取與新增時全綠,sqlite 之生成欄於 `save` 才被拒。
- **sqlite 之生成欄可由錯誤訊息得知而不必查表結構**:訊息含欄名且格式固定。觸發器寫入他表之生成欄時訊息相同而不含表名,分辨之法為略去後是否仍被拒;仍被拒者須撤回該項記錄,否則其後之寫入會漏存同名之一般欄位。
- **「失敗後記下原因再重做」之判定不可用「先前是否已記下」**:同一實例上並行之兩個呼叫皆於記下前送出,先失敗者記下後重做,後失敗者因「已記下」而被當成其他錯誤拋出。改以該次實際送出之內容判定。只逐一呼叫之測試全綠,須另立並行之案。
- **新增讀取錯誤物件之處,須防拋出之值為讀取即拋錯者**(R7):`err?.parent?.message` 對已撤銷之 `Proxy` 仍拋錯,使原值被另一個錯誤取代。由既有之 `unit-insert-tx` 抓到。
- **`node:test` 之 `mock.timers` 於懸置之案不會還原**:`finally` 沒有執行到,其後同一行程之各測試檔所用之 `setTimeout` 皆為假時鐘,不相關之檔連帶逾時而看似另有錯誤。於 `afterEach` 一律 `mock.timers.reset()`。
- **測試所用之密碼不可與檔名相同之字**:密碼取為 `timeout` 而檔名含該字者,錯誤之呼叫堆疊即含密碼,遮罩後為複本,以物件身分比對之斷言轉紅。
- **守門測試以字面搜尋識別字**:新函數取名 `isCut` 與既有區域變數同名而使盤點難辨,改為 `isConnCut`。命名前先搜全 `src`。
- **驗「依序執行」只看結果之值會漏掉[語句根本沒送出]**:替身回空陣列,未送出者亦得空陣列。同理,重做後「資料正確」看不出是否仍在呼叫端之交易內,須以回復後查無該列驗之。兩者皆由變異檢查之存活者得知。
- **以 `save` 驗[寫入之錯誤不被誤判]者,須先放行其預讀**:第一句為讀取,令每一句皆失敗時到不了寫入,該變異照樣存活。

## 2027-01-01 `json` 格式 model 檔之失敗訊息(R45-5;gt2142)

- **解析器之訊息會帶出檔案內容**:JSON5 對無效字元之訊息含該字元,sequelize 對不合法欄位之訊息含表名與欄名;讀、解析、定義三步各包一層才擋得完,只包解析者漏後者。
- **原錯誤放 `cause` 時以 `new Error(msg, { cause })` 設定**:如此為不可列舉,`JSON.stringify` 與物件展開不會帶出;以 `Object.assign` 設者可列舉。
- **`js` 格式之檔不存在時,`require` 之訊息亦帶完整路徑**,但 `MODULE_NOT_FOUND` 也可能出自該檔再載入之他檔:以該檔本身讀不讀得到分辨,只在讀不到時改拋固定訊息;已載入而後被刪除者沿用模組快取,其定義函數拋出之錯誤仍須原樣交出.
- **新測試須含有效檔之對照(含檔首 BOM)**:換用讀檔函數時,BOM 之去留可能改變而失敗案看不出來。
