# 規則帳本:條件(find)

本檔為 `rulebook.md` 之分冊,總說明、索引與已知限制見該檔。

本檔於 2026-12-30 續拆為 `rulebook_find.md`(本檔)、`rulebook_find_value.md`、`rulebook_date.md`(只搬移,標題與內容不變);各條所在之檔見 `rulebook.md` 之索引,或以條號 Grep 本資料夾.

## R1 條件(find)之單一擁有者與共用

- 規則:select 與 delAll 之 find 一律經 `src/cvFind.mjs` 之 `cvFind(find, { attrs, pk, dialect, dateNoTz })` 轉譯(`pk` 供主鍵欄條件依 R8 正規化;`dialect` 只供取未給精度之 `DECIMAL` 欄之小數位限制〔R4 之 `getColScale`〕,未給者同 mssql;`escape` 於第 33 項批 1 起不再使用〔其唯一用途 `$regex` 已移除〕,深引用者仍可傳入,被忽略);delAll 以 `destroy({ where })` 套用同一 where。同一 find 於兩函數由同一 SQL 謂詞決定命中(系列最小規則①)。
- 頂層(第 33 項批 1 起,〈delAll 與 find 之頂層語意〉;R11):未給、`undefined`、`{}`、`Object.create(null)` 之空物件為全部(規格:250、:407);**其餘非條件物件一律整批 reject**——null、陣列(含 `[]`)、字串、數字、布林、函數、BigInt、Symbol、Date、RegExp、Map、Set、類別實例、`Object.create(proto)`、Proxy 包空物件等。原「非物件 find(undefined 以外)與陣列回 `{}`,select 全部、delAll 全刪(現況保留;Q10)」已移除。
- model 之 `defaultScope` 帶 `limit`/`offset` 者,select 依 scope 之 order 取前幾筆而 sequelize 之限量刪除不採 order,兩者對象分歧,delAll 一律 reject〔sol F15〕。帶 `group`/`having` 者,findAll 套用而 destroy 不套用(having 過濾後只回部分列,卻刪除全部符合 where 者;sqlite 實測 select=[2]、destroy=3);帶非空 `include` 者(required),findAll 以 INNER JOIN 篩列而 destroy 不 JOIN(select=[2]、destroy=3);`where` 含 `Op.and` 者,sequelize 預設以 `Object.assign` 合併 scope 與 cvFind 輸出之 where(`_mergeFunction`,`model.js:626-`),後者頂層恆為 `Op.and` 而覆寫 scope 之條件(delAll 刪到 scope 範圍外之列)——以上亦一律 reject(`has defaultScope with group, having…`;run05 sol F03、opus 疑慮(i)(ii),實測於 `tmp/final/probe4.mjs`;**第 94 項批 B5 起 `where[Op.and]` 之 delAll 拒收為保守維持,不再是越界防線**,見 R16)。scope 之 where 與 cvFind 輸出一律以 AND 結合(R16:Sequelize 實例 `define` 層級 `whereMergeStrategy:'and'`,涵蓋純鍵、`Op.or`、`Op.and`、`Sequelize.literal`、`Sequelize.where`)。select 不拒絕這些 scope,見〈已知限制〉。
- 盤點:`rg -n "where:" src/WOrmReladb.mjs` → 站點全集:select、delAll(`cvFind`);selectByPk、saveOne、del(`{[opt.pk]: 主鍵值}`,其值皆已經 R8 正規化,主鍵函數)。判準:接受呼叫端條件之站點必經 cvFind;已套 2/2。
- 測試:api-suite `find` 段「一致性:…」(select 命中 = delAll 刪除 = 本帳本推得之常數,`n`=`nDeleted`=刪除數);api-models「defaultScope 帶 limit」。

## R2 鍵之迭代、辨識與建構(第 33 項批 1 起由 R11 之共用函數負責)

- 鍵之走訪與辨識(`Reflect.ownKeys`、Symbol 鍵/不可列舉/存取器 reject、欄名文法、`length` 之物件當一般欄名)全在 `cvOrmFind`(R11),其輸出為 null 原型複本、僅字串鍵;`cvFind` 之後只走訪複本。不得用 lodash `each`/`forEach`(對具數值 `length` 之物件當陣列樣迭代)、不得 `cloneDeep`(R11 以屬性描述子逐一讀取並建新複本)。
- 欄名文法(R11,系列〈一之三〉6.):`^[\p{L}_][\p{L}\p{M}\p{N}_]*$`、1–128 字元、禁 `__proto__`;`$` 開頭之鍵為運算子(白名單外 reject);空字串、含點/引號/方括號/連字號/空白、前後 `$`(`$x$`)、`p$x` 等皆於 R11 reject。**符合文法而為 `Object.prototype` 成員名者**(`constructor`、`toString`、`valueOf`…)仍由 R4 之 `chkColName` reject(sequelize 以一般物件查表)。
- (已移除,第 33 項批 1)sequelize `Op` Symbol 運算子全集(`Op.and/or/not/eq/ne/gt/gte/lt/lte/in/notIn/between/notBetween/like/startsWith/endsWith/substring`…):Symbol 鍵一律 reject(`symbol key is not allowed`)。原為 sol F5/F6、run05 sol F04 之各項守門(欄位層 `Op.and/or/values/join`、`Op.between` 取值、DATE 欄之 `Op.startsWith`…)因入口已全拒而無對象,隨之刪除。
- 每一約束各自成一子式後以 AND 結合(同欄之 `$gt`、`$lt`… 併入同一欄位物件)。同義之鍵問題(`$gt` 與 `Op.gt`)隨 Symbol 移除而不存在。
- 測試:`test/api-find-whitelist.mjs` 之案例表(T/F/X/H 組);unit「R2 …」;api-suite find 段(`{s,length:0}`、同欄多運算子、bads:Symbol 鍵、空字串欄名、`__proto__`)。

## R3 運算子白名單與恆真恆假(Q6、Q7;第 33 項批 1 起縮為系列白名單,見 R11)

- 文件層:**`$and`、`$or`**(值為非空陣列,元素為非空條件物件)。`$nor`、`$not` 及其他 `$` 鍵 reject。
- 欄位層:**`$eq $ne $gt $gte $lt $lte`(值為純量;`$eq`/`$ne` 另可為 null)、`$in $nin`(值為純量陣列,不含 null、不含 `undefined`;`$in:[]` 允許為恆假,`$nin:[]` reject)**。
- 其他一律 reject `invalid find: unsupported operator [$x] at [路徑]`(訊息由 `cvOrmFind` 產生),含 `$not $nor $regex $options $exists $where $expr $function $like $ilike $type $mod $size $all $elemMatch $custom` 與欄位層 `$and/$or`。
- 因 `{}` 作子式、空 `$and/$or`、空運算子物件、空 `$nin` 皆於 R11 reject,**不再需要恆真常數 `1 = 1`**(原 sol F3、opus F6 之空子式防護隨之無對象,`sqlTrue` 及 `cvAnd`/`cvOr` 之空陣列分支已刪)。**欄位引用不變式**(審計02)維持:欄位層運算子產生之每個子式,其 SQL 必含該欄名,唯一之常數子式為 `$in:[]` 之 `f IS NULL AND 1 = 0`(R5,仍引用欄);`attrs` 已給時不存在之欄於轉譯階段即 reject(嚴格鍵,R4),本不變式保護未給 `attrs` 之路徑(單元測試以不給 attrs 之 ctx 斷言)。
- 測試:unit「R3 …」;`test/api-find-whitelist.mjs` 之 X 組(白名單外運算子)、L 組(`$and/$or` 空陣列、空元素)。

## R5 `$in`/`$nin` 與 NULL(Q1:SQL 三值語意,文件化;第 33 項批 1 起縮為系列白名單)

- 欄位層 `$not` 已移除(R11 reject `unsupported operator [$not]`)。需要否定時改寫為 `$ne`/`$nin`,或以 `$and`/`$or` 組合;需排除或含 NULL 見下「可攜寫法」。
- `$in`/`$nin` 之元素為純量,**不含 null**(R11 reject `null is not allowed here`);`{f:null}`、`$eq:null` → `f IS NULL`,`$ne:null` → `f IS NOT NULL`。`$in:[]` → 恆假;`$nin:[]` reject(`$nin with empty array is always true`)。**空集合須引用其欄位**(審計02 §1,Q-A=A2):`$in:[]` 以 `f IS NULL AND 1 = 0` 表示——`f IS NULL` 恆為二值(永不為 UNKNOWN),整式二值;欄名會出現在 SQL 中,不存在之欄由資料庫回報而 reject(原常數形式使 `delAll({錯欄:{$in:[]}})` 清空全表);`attrs` 已給時改由轉譯階段之嚴格鍵 reject(R4)。mssql 驅動(tedious 19 + sequelize 6.37)遇同一語句 ≥2 個錯誤時 `err.message` 為空字串(訊息在 `err.original.errors[]`),故每個空集合只引用其欄位一次,不用 `f IS NULL AND f IS NOT NULL` 之雙引用形式。入口含 `$in` 與邏輯結合,皆走 `cvIn`。
- SQL 三值語意:`$ne`、`$nin` 不含該欄為 NULL 之列(系列 SQL 族;lmdb/level/lowdb/mongodb 為 MongoDB 式,含 NULL/缺欄列,屬設計);`$gt` 等比較不含 NULL。
- **可攜寫法**(7 後端實測一致,案例表 N11–N14):排除 NULL `{$and:[{f:{$ne:null}},{f:{$ne:x}}]}`,含 NULL `{$or:[{f:null},{f:{$ne:x}}]}`;`$nin:[x, null]` 改寫為 `$nin:[x]`(SQL 三值本即不含 NULL 列),僅 `$nin:[null]` 者改 `{f:{$ne:null}}`;`$in:[x, null]` 改 `{$or:[{f:null},{f:{$in:[x]}}]}`(外審 sol F5:`$nin` 不可套用 `$in` 之 OR 改寫)。
- 測試:`test/api-find-whitelist.mjs` 之 N 組、I 組;api-suite「NULL 一致性」各列(`{t:null}`≡`$eq:null`;`$ne:null`≡`$exists` 已移除改以 `$ne:null`)。

## R6 `$regex`(已移除,第 33 項批 1)

- `$regex`、`$options`、RegExp 值、欄位層 `$not`、`$exists` 皆於 R11 reject `unsupported operator`/`unsupported value type [RegExp]`。原 R6(字面子字串、LIKE 以 `!` 跳脫並帶 `ESCAPE`、`i` 旗標兩側 `LOWER()`、sqlite 之 `LOWER` 只折疊 ASCII、`'$i'` 過渡寫法)隨 `cvRegex`、`regexToLiteral`、`normFlags` 一併刪除。
- 需要子字串/不分大小寫查詢者:`select` 取回後於記憶體過濾,或以 view/計算欄位在資料庫端處理。大小寫之等值比對依資料庫定序(sqlite 二進位區分大小寫、mssql 預設定序不分),屬設計並文件化(R11 已知限制)。
- 測試:`test/api-find-whitelist.mjs` 之 X03–X07、X34、E14;unit 與 api-suite 之 bads(`$regex`/`$options`/RegExp 值 reject)。

## R11 條件(find)之入口檢核:系列白名單(第 33 項批 1,2026-10-19;單一擁有者 wsemi `cvOrmFind`)

- 規格:`主控規格 w-orm系列條件語法支援盤點.md`〈一之一〉〈一之三〉(含 6. 定案細節:純量、null、空集合、欄名、上限、異常結構、錯誤格式、單一擁有者);審計與方案 `主控任務夾 20261017093849 之 agent-out/run01-審計與方案.md`(§2.5、§4.5、§4.6、§5.1、§6、§7);共用函數 `wsemi/src/cvOrmFind.mjs`(wsemi ^1.9.20)與契約案例表 `wsemi/src/_cvOrmFindCases.mjs`(`{ columns, seed, cases }`)。
- **白名單**(其餘一律整批 reject,訊息 `invalid find: <原因> at [<路徑>]`,不回顯值):①頂層未給/`undefined`/`{}` 為全部,其餘須為條件物件(R1);②欄位直給 `{欄: 純量|null}`,多欄隱含 AND;③欄位運算子 `$eq $ne $gt $gte $lt $lte`(純量;`$eq/$ne` 另可 null)、`$in $nin`(純量陣列,不含 null;`$in:[]` 恆假、`$nin:[]` reject);④文件層 `$and`、`$or`(非空陣列,元素為非空條件物件);⑤純量 = 字串(無 NUL、無孤立代理)、有限數字、布林、有效 Date;⑥欄名 `^[\p{L}_][\p{L}\p{M}\p{N}_]*$`、≤128、禁 `__proto__`;⑦異常結構(存取器、不可列舉、Symbol 鍵、洞、額外屬性、Proxy 空物件…)reject,每值只讀一次並以全新 null 原型深複本供後續使用;⑧上限:深度 32、`$and/$or` 長度 **999**、`$in/$nin` 長度 10000、節點 100000、欄名 128。
- **`maxList: 999`**:SQLite 平鋪 `$or/$and` 恰 1000 項即 `Expression tree is too large (maximum depth 1000)`(DB 錯誤,批 0 實測;本套件以 `api-find-whitelist` 之邊界案於 reladb 實際 SQL 上重測),故本套件呼叫 `cvOrmFind` 時傳 `{ maxList: 999 }`;mssql 同受此上限(單一常數,不分方言)。
- 單一擁有者與接線:形狀判定只在 `cvOrmFind`,本套件不另寫形狀層。`src/cvFind.mjs` 之 `chkFindShape(find)`(= `cvOrmFind(find, { maxList: 999 })`)為本套件唯一呼叫點;`cvFind(find, ctx)` 第一步 `find = chkFindShape(find)`,其後 `cvDoc`/`cvField` 只走訪複本;`select`、`delAll` 於 `procClosed(instance)` 之後、`initSequelize()` 之前亦呼叫 `chkFindShape`,故形狀不合法者在**載入 model 檔與建立 sequelize 實例之前**即 reject(不連線、不送出任何 SQL;HEAD 亦不送 SQL,因 `initSequelize()` 不 `sync`,差別在於 HEAD 先載入 model 與建實例才檢核,model 載入失敗〔如 model 檔缺失〕與壞 find 並存時 HEAD 先回報 `can not import model`,現先回報 `invalid find`);其後 `cvFind(複本, ctx)` 對複本再檢核一次(冪等;w-orm-mdb 亦如此)。
- 翻譯層(`cvFind` 之後段,**仍由本套件負責**,不屬共用函數):欄名嚴格鍵與 `attrs` 形狀(R4)、依欄型檢核純量(R4)、主鍵正規化(R8)、DATE 範圍與 `ctx.dateNoTz`(R4)、`$in:[]` 之欄位引用(R5)、`defaultScope` 守門(R1)。
- 盤點:`rg -n "cvOrmFind\(|import cvOrmFind" src/` → 僅 `cvFind.mjs` 之 import 與 `chkFindShape` 內 1 處呼叫(共 2 行,其他檔 0);`rg -n "chkFindShape\(find\)" src/` → 定義 1 + `cvFind` 內 1 + `WOrmReladb.mjs` 之 select、delAll 各 1(共 4 行);站點全集:select、delAll(2/2)。判準:`findAll`/`destroy` 所用之 where 只來自 `cvFind` 之輸出;`src/` 內不得再有 `Symbol`/`Op` 全集、`$regex`、`$not`、`$nor`、`$exists`、RegExp、陣列值即 `$in` 之處理(`rg -n "^\s*(let|const|function)\s+(setOp|mSymCmp|regexToLiteral|cvRegex|normFlags|sqlTrue|getItems|isPlainObj|chkRawSym)\b" src/` → 0;註解與 JSDoc 提及「已移除」者不計)。
- 連線所有權:`select`/`delAll` 之 `finally` 只在本次呼叫之 `initSequelize` 已成功時才呼叫該實例之 `close`(`inited` 旗標,其返回後才設);預檢失敗於初始化之前者與初始化失敗者不得關閉呼叫端先前以 `init()` 持有之 instance(外審 sol F2;HEAD 此情形因 `initSequelize` 覆寫閉包內 `sequelize` 變數而不關閉原 instance,但後續以該 instance 呼叫會因 `sequelize` 已被關閉之新實例取代而誤報 closed;混用兩種風格仍屬 README 所載不支援)。
- 測試:`test/api-find-whitelist.mjs`(sqlite 與 mssql 共用;案例表逐案對公開 `select`/`delAll`,每案以 `seed()` 重建:OK/ALL 比對 `ids.sql`〔mssql 之 E25 依預設定序不分大小寫,為 `['a1','a2']`〕、`schema` 案可 reject、`delAll` 刪除集合 = `select` 命中集合且 `n = nDeleted = 命中數`;REJ 案兩函數皆 reject 且訊息以 `invalid find: ` 開頭、資料不變、`error` 事件於 reject 前恰一次、`change` 不發;另含專屬斷言:壞 find 不送出任何 SQL、形狀檢核先於 model 載入與 sequelize 實例建立〔`cl` 指向不存在之 model 時壞 find 回 `invalid find`、合法 find 回 `can not import model`〕、`$or`/`$and` 999 項可而 1000 項 reject、巢狀 × 清單長度〔32 層 × 每層 33/99 項、4 層 × 999 項、32 層 × 每層並列 5 欄之隱含 AND;內層在清單首或末;select 與 delAll 皆須可執行且命中一致〕、預檢失敗不關閉先前持有之 instance、`closed` 先於檢核、複本冪等與「檢查之值即使用之值」〔select 與 delAll 各測〕、匯出簽名不變)。`test/unit-cvfind.test.mjs` 與 `api-suite.mjs` 之舊案:屬形狀層之 reject 案改以新訊息斷言,被移除功能之接受型案翻為 reject 案。
- 變異(須轉紅,結果見實作報告):拿掉 `cvOrmFind` 呼叫;改用原物件而非複本(cvFind 內、select 入口、delAll 入口各一);形狀檢核放到 `initSequelize` 之後;`maxList` 改回 1000;關閉分組(`nFlat` 極大);分組改回每 32 項一組之舊法;拿掉 `inited` 旗標;嚴格鍵失效;`dateNoTz` 失效。
- 已知限制:`cvOrmFind` 之限制(含私有欄位之類別實例改原型為 null、宿主物件無法辨識;Proxy 之 ownKeys 成本)見 wsemi 帳本 R-FIND-01;本套件不另處理。

## R15 `_lowerFindCases` 契約表(第 94 項批 B2,2026-10-21;wsemi ^1.9.25)

- 來源:wsemi `src/_lowerFindCases.mjs`(IR 契約案例表,85 案,每案手寫 `find`/`ir`/`hits`)。本套件**不採 IR**(複審裁示 B3 不做),但 85 案之 `hits` 是 SQL 三值族對公開 `select`/`delAll` 之共同期望,作為日後任何翻譯層變更之守門。
- 規則:依 `columns` 建 model `models/tlower.js`(`id` 整數主鍵、`s` 字串、`n` 整數、`b` 布林、`d` 日期),`seed()` 6 列,逐案對**公開** `select` 與 `delAll` 驗:非 `schema` 案兩函數須**皆接受**,`select` 命中 id 集合 = `hits`、`delAll` 實際刪除之 id 集合 = `hits`(`hits:[]` 為恆假);`hits:null`(字串順序比較依 collation)只驗兩函數一致;`schema:true` 案可 reject(型別化後端因欄位型別拒收亦合格),但兩函數須一致 reject、訊息以 `invalid find: ` 起頭、資料不變,未 reject 時須 = `hits`。
- 防空轉:案數 ≥ 85;非 `schema` 案不得 reject(任一正常案全部 reject 即紅);被接受且 `hits` 非空之案數有下限。
- 依賴風險(外審 minimax F4,接受不處置):`wsemi ^1.9.25` 允許 1.x 次版本,測試 import 其內部模組 `_lowerFindCases.mjs`;若 wsemi 次版本新增或調整案例使本測試轉紅,即系列契約表變動之訊號(自有套件,契約表為系列共同期望),**不以案例表指紋鎖定**(鎖定會使新案被靜默忽略),遇紅先比對案例表差異,再決定修本套件或回報 wsemi。實測 `_lowerFindCases.mjs` 之 85 案中 `id` 皆為字串(含 `find()` 回 `undefined` 之案,其 `id` 為字串 `'undefined'`;外審 minimax F8 誤讀為 `undefined`,屬誤報)。
- 測試:`test/api-lower-cases.mjs`(sqlite 與 mssql 共用)。

## R24 mssql 編譯同一語句內大量同欄 `<>` 條件之成本(第 528 項,2026-11-20;SQL Server 之編譯成本,本套件不改寫 SQL;`test/api-find-whitelist.mjs` 該案放寬 `requestTimeout`)

- **2027-01-01 更正(R49)**:每句之上限改由 `opt.queryTimeoutMs` 決定,預設 5 分鐘。以下「預設 15 秒」為 1.1.110 以前之情形;重案已不需放寬 `requestTimeout`,測試內之 `withRequestTimeout` 已移除,於預設上限內完成。

- **現象**:`api-find-whitelist` 之 mssql「巢狀 × 清單長度: `$and` 4 層 × 每層 999 項」(每層 998 個 `{ g: { $ne: … } }` 加 1 個內層,共 **3992 個同欄 `<>`**,以 `AND` 連鎖)之 `select`、`delAll` 各約 **25 秒**,逾 tedious 預設 `requestTimeout`(15000 ms)而 `Request failed to complete in 15000ms`(修前 HEAD 3/3 紅、第 557 項第一輪修後 3/3 紅;與主鍵/可讀性改動無關)。`$or` 4 層 × 每層 999 項(同形)僅約 1.1 秒;`$and` 單層 999 項約 0.12–0.3 秒。
- **查明**(2026-11-20,自建 SQL Server 2022 容器,`tmp/oro557g2/mssql-528.mjs`、`mssql-528b.mjs`〔結案清除;證據在主控任務夾 `agent-out/oro557g2-evidence/`〕,`requestTimeout` 放寬至 600 秒,每項 2–3 次):①**成本在伺服器端編譯,與本套件之轉譯無關**:以 `sequelize.query` 直送同欄 `[g] <> N'…'` 平鋪 AND 鏈,耗時隨條件總數超線性增長——500 項 ≤0.1 秒、998 項 0.01–0.25 秒、**1500 項 2.3–2.5 秒、2000 項 4.4–4.8 秒、2500 項 6.4–8.0 秒、3000 項 9.7–10.9 秒、3992 項 22.9–26.1 秒**(約 1000 項以上陡升後近似 n²);產品之 `$and` 4 × 999 之 `select` 25.1–26.0 秒、`delAll` 25.7–26.0 秒,與平鋪 3992 項同量級。②**同欄 `$ne` 併為 `NOT IN` 不成立**:同欄 `NOT IN (3992 個值)` 單一清單 3 次皆逾 15 秒;每層 `NOT IN (998 個值)` 四層巢狀 3 次皆逾 15 秒(產品 `{ g: { $nin: [998 項] } }` 4 層同);`NOT IN (998 個值)` 單層 0.9–1.1 秒反慢於 998 個 `<>` 之 0.01–0.25 秒——SQL Server 將 `NOT IN` 清單展開為同一連鎖,故併欄不減少條件數、不縮短編譯。③NULL 語意不需另證:`NOT IN` 不採用(無收益),`$ne` 維持 `<>`(SQL 三值邏輯,`NULL` 欄不命中,同 R4/R11)。④以衍生表(`VALUES`)反半連接取代連鎖在原理上可避開連鎖編譯,但須跨 `$and` 陣列元素合併同欄 `$ne`(AST 轉換)、另證 `NULL`(`g IS NOT NULL AND NOT EXISTS …` 才同語意)與定序等價,且 `VALUES` 有列數上限,**未實測、本輪不採**(改動面大,收益僅限單一語句內同欄逾約 1000 個 `<>` 之極端形狀)。
- **同族之第二案**:「巢狀 × 清單長度: `$and` 32 層 × 每層 99 項」(共 32 × 98 = **3136 個同欄 `<>`**)閒置約 11 秒/次(上述量測:3000 項 9.7–10.9 秒),全套於多套件並行(本機同時有他套件之測試容器)時 `select` 逾 15 秒(2026-11-20 全套實測逾時一次,`Request failed to complete in 15000ms`;第一輪全套同案曾綠)——與 4 × 999 同屬「同欄 `<>` 總數」之問題,故一併放寬;`$and` 32 × 33(1024 個)等其餘案閒置不足 0.3 秒,不需放寬。
- **處置**:產品不改。該等測試案(僅 mssql;判準:同欄 `<>` 總數 ≥ `HEAVY_NE` = 2000,以 `countNe(op, levels, width)` 計,不含並列 5 欄之 `extra` 案)於案內以 `withRequestTimeout(300000, …)` 暫時放寬 tedious 之 `requestTimeout`(手法:改 sequelize 連線管理員之 `config.dialectOptions.options.requestTimeout` 後 `pool.destroyAllNow()` 汰換連線,結束即復原並再汰換)並 `this.timeout(900000)`;只作用於該兩案,他案(含同檔其餘巢狀案、`$or` 4 × 999)維持預設逾時,不外露連線選項、不改 `src`。**不得以此掩蓋產品效能問題**:本條即其記載——超過約 2800 個同欄 `<>`(預設 15 秒內)之單一語句於 mssql 會逾時,屬 SQL Server 編譯成本之限制,呼叫端應分批(每語句 ≤ 約 1000 個同欄條件,編譯 ≤0.25 秒)。
- **驗證(修後)**:兩案於 `api-mssql.test.mjs`(真 SQL Server 2022 容器,`--grep 放寬requestTimeout`)皆綠:`$and` 32 × 99 為 27.3 秒、`$and` 4 × 999 為 41.6 秒(各含 `reset`、`select`、`delAll`;另一次單跑 4 × 999 為 47.1 秒);修前 4 × 999 於 15 秒逾時 3/3 紅(自建容器逐項量測 3/3 逾時)。耗時為本機有他套件之測試容器並行時所量(非嚴格閒置),數字隨負載而增。
- **盤點指令**:`rg -n "withRequestTimeout|HEAVY_NE" test/` → 定義 1 + 使用 1(`slow = ci && !extra && countNe(…) >= HEAVY_NE`,只限 mssql 之重案)。判準:新增放寬逾時之測試案須同樣以量測定門檻、限定案例、附實測耗時與原因,並更新本條。

## 深引用者(w-orm-mdb,排程第 32 項)之接線契約(run04 外審 opus [3][4][5][6]、sol H5、M1)

`src/cvFind.mjs` 之 `cvFind(find, ctx)` 介面不變。深引用者須遵守:

- **ctx.attrs** 取**實際執行 where 之 model 之 `rawAttributes`**(如 mdb 之記憶體 sqlite model:無來源 `field`、字串類改 CITEXT、含內部序號欄 `keys.wi`),不得傳來源 model 之 attrs 另加內部欄;`dialect` 為實際執行 where 之資料庫種類(未給者對未給精度之 `DECIMAL` 欄依 mssql 只收整數);`escape` 第 33 項批 1 起不再使用(可不傳,傳入被忽略);需無時區日期字串者給 `dateNoTz`:`'local'`(依主機時區解析,於負偏移時區與夏令時區有已知缺陷,R14)或 `'floating'`(牆上時間作為 UTC 瞬間,無時區後端〔Jet〕應用此值,且**數據列須同樣經匯出之 `toFloating`、轉換失敗整批拒收、編碼後之 Date 不可再當條件輸入**,R14 契約①–④;mdb 第③步〔B4〕採用,須待本套件含 B1 之版本發布)。
- **`cvFind` 必須收到呼叫端之原始 find**:呼叫端於 `cvFind` 之前以 lodash `each`/`keys` 迭代 find(如 mdb 之 `castPkFind`、`size(keys(find)) === 0` 之空條件判定)會丟棄 Symbol 鍵、具數值 `length` 之物件、非一般物件而使條件變 `{}`(全表),此屬呼叫端責任;須改用 `Reflect.ownKeys` 與一般物件判定,或先以 `cvFind` 驗證。
- 主鍵條件之處置須與嚴格鍵一致:嚴格鍵只收完全相符之主鍵名,與 mdb `castPkFind` 之 `k === pk` 一致;不得於 `cvFind` 前後另對近似鍵(大小寫、尾端空白)作不同處置(Jet 字串等值不分大小寫且忽略尾端空白,近似鍵於 `$ne` 會誤刪)。
- 本套件 `WOrmReladb` 之 `getFindCtx` 已符合(attrs 取 `md.rawAttributes`、pk、dialect;`escape` 第 33 項批 1 起不再使用)。
- 第 33 項批 1 起 `cvFind` 第一步為 `cvOrmFind`(maxList 999):深引用者(w-orm-mdb 批 2)傳入之 find 一律須在系列白名單內(其主鍵改寫後之序號佔位條件須為 `$in`/`$nin`),`$not`/`$nor`/`$regex`/`$exists`/RegExp/Symbol/陣列值/`$in` 含 null/空 `$nin`/非物件 find 皆 reject;對已檢核之複本再呼叫為冪等(
`chkFindShape` 亦匯出供其預檢)。mdb 傳 `maxIn: 2000` 須自行在 `normFind` 呼叫 `cvOrmFind`(本套件固定 `{ maxList: 999 }`、不提供其他上限之注入)。

## 〔條件(find)之支援範圍〕(主控 2026-10-16 依使用者交辦寫入)

- 系列盤點與處置原則:`主控規格 w-orm系列條件語法支援盤點.md`.
- 轉譯路徑:`src/cvFind.mjs`(1.1.7 起自寫;**第 33 項批 1 起第一步為 wsemi `cvOrmFind` 之系列白名單形狀檢核**,R11),select 與 delAll 共用;再交 sequelize 之 `findAll`/`destroy`.詳見本帳本 R1–R11 與 README〈Condition (`find`) whitelist〉〈Breaking changes〉節.
- 支援範圍(第 33 項批 1 起即系列白名單,R3、R11):欄位直給純量/null;欄位層 `$eq $ne $gt $gte $lt $lte $in $nin`;文件層 `$and $or`.**`$not $nor $regex $options $exists`、RegExp 值、陣列值、sequelize `Op` Symbol、null 於 `$in/$nin`、空 `$nin` 皆已移除(reject)**.
- 不支援之處置:一律 reject(含依 model 欄型之值檢核,R4).
- 語意:SQL 三值邏輯(R5);可攜寫法見 R5;`$regex` 已移除(R6).
- 非物件之 find:第 33 項批 1 起一律 reject(R1;原視為 `{}` 之現況保留已移除).
- **非缺陷聲明**:本套件之支援範圍(運算子集合、NULL、`$regex`、大小寫之語意)屬設計.**不得**僅因「MongoDB 或其他 w-orm 套件支援」而視為缺陷、撰寫建議書或自行擴充;擴充或改變語意須主控同意(有更好之解法,並有全盤矩陣與第三方審佐證時才同意).
- **系列最低要求(違反者才屬缺陷)**:①同一 find 於 select 命中之數據即 delAll 刪除之數據;②不支援之運算子與無法轉譯之值必須 reject,不得靜默忽略、改變語意或擴大刪除範圍;③不得因條件清單恰為空或值為 `undefined` 而刪全表.

## 〔delAll 與 find 之頂層語意〕(主控 2026-10-16 依使用者裁示寫入;全系列規格)

- **`delAll()` 不給條件就是全刪;給條件才是部分刪除.**「不給條件」指:未傳 find、傳 `undefined`、或傳空物件 `{}`——三者皆為全部(select 亦同).
- **傳了值但不是條件物件者一律 reject**(使用者裁示 B):`null`、陣列、字串、數值、布林、函數、Date、RegExp、Map、Set、類別實例等,以整批性錯誤 reject,不得視同 `{}` 而全刪.適用於所有接受 find 之函數.
- 規格出處:`主控規格 w-orm系列條件語法支援盤點.md` 〈一之一〉.本條未實作前,本套件之現況若與此不符,屬待修(排程第 33 項),不得以「現況如此」為由維持.

## 〔系列條件白名單〕(使用者 2026-10-17 裁示;主控寫入)

- 全文與定案細節在 `主控規格 w-orm系列條件語法支援盤點.md`〈一之三〉;本節為摘要,兩者不一致時以 dspec 為準.
- **只支援白名單,其他一律不支援(reject,整批性錯誤,不得靜默忽略)**:
  1. 頂層:未給、`undefined`、`{}` 為全部;其餘須為條件物件,否則 reject(〈delAll 與 find 之頂層語意〉).
  2. 欄位直接等值 `{欄: 純量}`,多欄隱含 AND.
  3. 欄位運算子 `$eq $ne $gt $gte $lt $lte`(純量)、`$in $nin`(純量陣列).
  4. 文件層 `$and`、`$or`(條件物件之陣列).
  5. 其餘(`$not $nor $regex $options $exists $where $expr $function $like $ilike $custom`、子查詢、欄位層 `$and/$or`、sequelize `Op` Symbol、函數值等)一律 reject.
- 純量型別、NULL 語意、空 `$in/$nin`、欄名文法、上限等細節由排程第 33 項審計提案、主控複審後定案,回寫 dspec 與本節.
- **delAll 之 JSDoc 須載明使用須知**(使用者 2026-10-17):不給條件(未給、`undefined`、`{}`)即刪除全部;傳非條件物件會 reject;白名單外運算子會 reject;delAll 須審慎使用、非必要不用.經 w-serv-webdata 資料通道呼叫者語意與本套件一致,不另加限制.
- 狀態:**本套件已實作(第 33 項批 1,2026-10-19,wsemi ^1.9.20)**:R11、〈破壞性變更紀錄(第 33 項批 1)〉.下游 w-orm-mdb(批 2)須待本套件新版發布.
