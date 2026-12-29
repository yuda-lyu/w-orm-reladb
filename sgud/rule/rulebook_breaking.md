# 規則帳本:破壞性變更紀錄

本檔為 `rulebook.md` 之分冊,總說明、索引與已知限制見該檔。

## 破壞性變更紀錄(2026-10-16,run03)

- select 之 `$` 運算子:不支援者(含 `$like` 等 sequelize 名稱、頂層 `$not`)由「部分可用/靜默」改為 reject;`$regex` 由 LIKE 萬用字元改為字面子字串,含未跳脫元字元者 reject;`$in`/`$nin` 含 null 與 `{f:null}` 一致;型別不符之純量 reject。
- delAll 帶 `$` 運算子:由 reject/靜默 n:0/刪錯列改為與 select 一致之刪除。
- 主鍵值型別(run04 定稿,R8):字串主鍵欄收有限數字由「sqlite 命中、mssql reject;insert 存成 '123'」改為兩方言一致視為 `String(v)`(selectByPk/del/save 命中、insert 存成字串、select/delAll 之條件即字串);整數主鍵欄收 `'012'`、`12.4`、`'abc'` 等由「依方言轉型命中(`'012'` 命中 12)或寫入時捨入撞鍵/報錯(`12.4`)」改為型別不符(HEAD 實測見 run04 報告 §5)(selectByPk 回 null、del 該筆 ok:0、save/insert/insertBulk 整批 reject、select/delAll reject);DECIMAL 主鍵欄之標準數字字串由「以字串常值交資料庫轉型」改為數值、非標準者(`'1.250'`)由命中改為型別不符,小數位多於 scale 之數字由「mssql 捨入後撞鍵、sqlite 另存」改為型別不符;±Infinity 由型別不符改為無效(insert/save 於 autoGenPk 為 true 時自動產生主鍵)。
- model 檔不再被改寫。
- README 與範例之 `$options: '$i'` 改為 `'i'`(`'$i'` 過渡期仍視同 `i`)。
- 空 `$and`/`$or`/`$nor` 由「全部/無/全部」改為 reject;非一般物件之 find 由「全部(select)/全刪或 reject(delAll)」改為 reject;DATE 欄之無時區日期字串、DATEONLY 欄之 Date 物件改為 reject。
- model 已有其他主鍵而另有非主鍵之 id 欄者,不再被補成 (主鍵, id) 之複合主鍵(既有之資料表結構不受影響,新建表之 DDL 改變)。

## 破壞性變更紀錄(2026-10-16,審計02 實作與 run04 重構;相對於已發布之 HEAD)

建議版本:minor(含「由放行改為 reject」之行為變動);版本號由主控/使用者決定。

- **欄名非完全相符、attrs 缺之欄、不安全欄名**(嚴格鍵,R4):`attrs` 已給時,鍵須與屬性名或資料庫欄名完全相符,否則 reject `unknown column name [x]`;原由資料庫解析者皆受影響——欄名大小寫變體(`{VALUE:…}`、`{ID:…}`)、全形半形、尾端空白、attrs 未列之欄、sqlite 隱含欄 `rowid`、JSON 路徑鍵(`{'meta.a':1}`)、含引號/方括號/點/前後 `$` 之鍵與 `Object.prototype` 成員名、VIRTUAL 屬性。HEAD 下這些鍵於不分大小寫之資料庫(sqlite、mssql 預設定序)可命中,其中型別不符之值曾使 sqlite 刪除全部非 NULL 列(`{VALUE:{$lt:'abc'}}`、``{'val`ue':{$lt:'abc'}}``、`{rowid:{$lt:'abc'}}`)、整數主鍵 `{ID:'012'}` 兩方言繞過 R8 而刪除 id=12。合法值之完全相符鍵(`{value:{$lt:5}}`、`{age_num:5}`、`{id:'12'}` 轉 12)照常。**依賴「大小寫不拘」之呼叫端須改為完全相符之屬性名或欄名**;錯誤訊息含 `did you mean` 提示。
- **不存在之欄 + 空集合**(`{錯欄:{$in:[]}}`、`{錯欄:{$nin:[]}}`、`{錯欄:[]}`、`Op.in`/`Op.notIn` 空陣列、`$not`/`$nor`/邏輯結合包覆之):由「靜默命中無/全部,`delAll` 可清空全表」改為 reject(attrs 已給者於轉譯階段 `unknown column name`,select 與 delAll 訊息相同;未給 attrs 者由資料庫回報不存在之欄)。依賴「錯欄 + 空集合 = 全表」者屬誤用。
- **屬性之欄名恰為他屬性之名稱(或與他屬性共欄)**(如屬性 `ra`〔DATE,欄 `rb`〕+ 屬性 `rb`〔INTEGER,欄 `rc`〕):以屬性名為鍵之條件由「放行(sequelize 依他屬性之型別序列化值;sqlite 下 `delAll({ra:{$lt:'2026-01-01T00:00:00Z'}})` 刪除全部非 NULL 之 rb 列,直接給 `Date` 者 HEAD 即如此)」改為 reject `ambiguous column name`(不論型別類別是否相同,R4)。
- **`{f:{$options:undefined}}`**(僅有值為 `undefined` 之 `$options`):由「條件消失而成恆真,`delAll` 刪全表」改為 reject(R4)。
- **最終審(run05)新增之 reject**(相對 HEAD 皆為由放行〔或由資料庫報錯〕改為轉譯階段 reject):映射後欄名為空字串、首尾皆 `$` 含單一 `$` 與中間有換行者、`field` 已設而非字串之屬性(R4 欄名解析 b);共用一欄時之先定義者與欄名恰為先定義者名稱之後定義者(R4 c);形狀不符之 `attrs`(`invalid ctx`,R4 d);`$regex`+`i` 於以 `*` 開頭之欄(R4 b);欄位層原生 `Op.values`/`Op.join`、值非兩元素陣列之 `Op.between`/`Op.notBetween`(R2);`delAll` 遇 `defaultScope` 帶 `group`/`having`/非空 `include`/含 `Op.and` 之 `where`(R1)。
- **DATE 欄之極端值**:Date、epoch、ISO 字串換算 UTC 後年份不在 1–9999 者(如 `new Date(253402300800000)`、`'9999-12-31T23:30:00-05:00'`)由「放行(sqlite 以文字比較致 `$gt` 命中並刪除全部日期列;mssql 轉型失敗 reject)」改為 reject。
- **原生 `Op.startsWith`/`Op.endsWith`/`Op.substring` 用於 DATE 欄**:由放行(命中恆為空)改為 reject(R4)。
- 新增(非破壞):`cvFind` 可選 ctx `dateNoTz:'local'`(R4);預設行為不變。DATE 之 ISO 字串年 0001–0099 由拒收(曆法驗證之缺陷)改為放行,與同一瞬間之 Date/epoch 同處置(R4)。

## 破壞性變更紀錄(第 33 項批 1,2026-10-19;條件白名單接線,wsemi ^1.9.20)

「原行為」一律以 HEAD(1.1.9,`c8b6566`)實跑為準(`git archive HEAD src` 取出副本,sqlite,6 列種子〔案例表 `seed()`〕,探測腳本與輸出 `probe-head-breaking.mjs`、`probe-head-breaking.json` 存於 `主控任務夾 20261019163525 之 agent-out/run01-evidence/`);方案 §5.1 之原行為敘述不一致者以此為準。無過渡期(fail-closed)。建議版本:minor 以上(含「由放行改為 reject」),版號由主控/使用者決定。

| find | 原行為(HEAD 實跑) | 現行為 |
|---|---|---|
| 頂層 `null`、`[]`、`[{id:'a'}]`、字串、數字、`true`、函數、`BigInt`、`Symbol`、Proxy 包 `{}` | select 回**全部**、delAll **刪全部**(n=6)(視為 `{}`) | reject `invalid find: condition must be a plain object…`(Proxy 包 `{}`:`an empty find must be an ordinary object`) |
| 頂層 `Map`/class 實例/`Object.create(proto)` | 已 reject(`find must be a plain object`) | reject(訊息改為共用詞彙) |
| `$not`、`$nor`、`$exists` | 支援(`NOT (…)`、`NOT (a OR b)`、IS [NOT] NULL) | reject `unsupported operator` |
| `$regex`/`$options`、RegExp 值 | 字面子字串 LIKE | reject(`unsupported operator [$regex]`/`unsupported value type [RegExp]`) |
| 欄位值為陣列 `{c:[1,2]}`(含 null) | 視為 `$in` | reject `array value is not supported, use $in` |
| sequelize `Op` Symbol 為鍵(`Op.or/in/between/like/and/not`…) | 接受 | reject `symbol key is not allowed` |
| `$in`/`$nin` 含 null | 接受(`IN (…) OR IS NULL`、`NOT IN … AND IS NOT NULL`) | reject `null is not allowed here`;可攜寫法見 R5 |
| `$nin:[]` | 命中**全部**(delAll 刪全部) | reject |
| `$and:[{}]`、`$or:[{}]` | 命中**全部**(delAll 刪全部) | reject `empty condition` |
| getter 欄位、不可列舉欄位、陣列額外屬性、孤立代理字元字串 | 接受(getter 被呼叫並命中;孤立代理字元無命中) | reject |
| `Buffer` 值於未分類型別欄(如 BLOB) | 接受(`= X'…'`;HEAD `chkScalar` 僅對 `kind === 'any'` 收 Buffer) | reject `unsupported value type [Uint8Array]` |
| 含 NUL 之字串 | DB 錯誤(`unrecognized token`) | reject `string contains NUL` |
| `$or` 999 項 | select 報 `Expression tree is too large`、delAll 成功刪除 1 列(不一致) | 接受(分組為平衡樹,select 與 delAll 一致) |
| `$or` 1001 項 | DB 錯誤 | 形狀階段 reject(連線前) |
| `$in` 70000 項 | 接受 | reject `array is too large (> 10000)` |
| 連續 32 層 `$and` | reject(`find is too deep`) | 接受(上限 32 層;33 層 reject) |
| 欄名不符 `^[\p{L}_][\p{L}\p{M}\p{N}_]*$`(如 `p$x`,model 有此欄) | 接受 | reject `unsupported column name` |
| 同一物件重複引用使條件指數展開(深度 20) | DB 錯誤 `no query solution`(深度 25 即案例 H19:行程 OOM 崩潰,見證據 `head-whitelist-suite` 之 HEAD 實跑) | reject `condition is too large` |
| 形狀不合法之 find(含上列)且 model 載入失敗(如 model 檔缺失) | 先載入 model、建立 sequelize 實例,回報 `can not import model: …`(壞 find 被掩蓋) | 先回報 `invalid find: …`(檢核移到載入 model 與建立實例之前;兩者皆不送出 SQL) |

其他:`select(null, connState)`/`delAll(null)` 類呼叫須改為 `{}`;`cvFind` 之 ctx `escape`、`dialect` 不再使用(被忽略);`cvFind` 新增匯出 `chkFindShape`(其餘匯出簽名不變)。`getFindCtx` 不再提供 `escape`、`dialect`。

## 破壞性變更紀錄(第 78 項,2026-10-19;寫入側 DATE 範圍檢核,R12)

建議版本:minor 以上(含「由放行改為 reject」),版號由主控/使用者決定。無過渡期(fail-closed)。「原行為」以 HEAD(1.1.10,`90fee9c`)實跑(sqlite,`tmp/wprobe/p1-write.mjs`、`p2-dateonly.mjs`)為準。

| 寫入(DATE/DATEONLY 欄之值) | 原行為(HEAD 實跑) | 現行為 |
|---|---|---|
| `new Date(8.64e15)`、`8.64e15`(DATE) | 存為 `275760-09-13 00:00:00.000 +00:00` | `insert`/`insertBulk`/`save` 整批 reject `invalid data: date is not a valid time in years 1-9999 at [data[i].欄]`,資料庫不變 |
| `new Date(-8.64e15)`、`-8.64e15`(DATE) | 存為 `-271821-04-20 00:00:00.000 +00:00` | 同上 |
| `new Date('+010000-01-01T00:00:00Z')`、`'+010000-01-01T00:00:00Z'`(DATE) | 存為 `10000-01-01 00:00:00.000 +00:00` | 同上 |
| `new Date('0000-12-31T23:59:59.999Z')`、`'0000-12-31T23:59:59.999Z'`(DATE) | 存為 `0000-12-31 23:59:59.999 +00:00` | 同上 |
| 同上各值(DATEONLY) | 存為 `275760-09-13`、`Invalid date`、`10000-01-01`、`0000-12-31` | 同上 |
| mssql 方言(同上各值) | 資料庫轉型失敗(`Conversion failed when converting date and/or time from character string.`):`insert` reject 但前面合法筆已寫入;`insertBulk` reject、無一筆寫入;`save` resolve,該筆 `ok:0`+該訊息、其餘筆照寫 | 送出前即拒,整批 reject、資料庫不變,訊息與 sqlite 相同 |
| 邊界 `0001-01-01T00:00:00.000Z`、`9999-12-31T23:59:59.999Z` | 接受 | 接受(不變) |
| 無效時間:`Invalid Date`、`NaN`、`1e16`、`''`、`false`、垃圾字串、BigInt、Symbol(外審 Argon F5 採納,**較任務字面多一層,待主控確認**) | sqlite 存為文字 `Invalid date`(字典序大於任何年份,`$gt`/`delAll` 會誤中);mssql 由資料庫報錯(同範圍外值) | 整批 reject(同範圍外值);`0`/`-0`(epoch 0)仍有效 |

其他:資料庫內既有之範圍外日期文字不遷移,`$lt`/`$gt` 對其仍有字典序風險,請自行清理或改寫(README)。`cvFind.mjs` 新增匯出 `inDateRange`、`genDateChecker`(其餘匯出簽名不變)。

## 破壞性變更紀錄(第 66 項批 1f,2026-10-20;字串良構,R13)

建議版本:minor 以上(含「由放行改為 reject」與建構時 throw),版號由主控/使用者決定。無過渡期(fail-closed)。「原行為」以 HEAD(1.1.12)實跑(證據夾之 `head-probe.mjs`,sqlite 與 mssql 容器,輸出見修正報告)為準。

| 輸入 | 原行為(HEAD 實跑) | 現行為 |
|---|---|---|
| `insert` 主鍵含孤立代理(`'a\uD800'`) | sqlite 存為 `'a\uFFFD'`,或該鍵已存在時視為重複而跳過(`nInserted:0`,`ok:1`);mssql 保真存入 | 整批 reject,不寫任何一筆:`invalid id: string contains lone surrogate at [data[i].id]` |
| `insertBulk` 同上 | sqlite 存為 `'a\uFFFD'` 或回 `Validation error`(撞鍵);mssql 存入 | 整批 reject(同訊息) |
| `save` 同上 | sqlite 覆寫 `'a\uFFFD'` 之列;mssql 寫入 | 該筆 `ok:0`+同訊息,其他筆照常 |
| `del` 同上 | sqlite 刪 `'a\uFFFD'` 之列(`ok:1`);mssql 依排序規則刪 | 該筆 `ok:0`+同訊息 |
| `selectByPk` 同上 | sqlite 回 `'a\uFFFD'` 之列 | `null` |
| 主鍵含 NUL | sqlite:`insert` 存入;`insertBulk` reject、`save`/`del` 該筆 `ok:0`、`selectByPk` reject,皆為 `SQLITE_ERROR: unrecognized token`(處置不一致) | 與孤立代理同:`invalid id: string contains NUL at …`;資料值之 NUL 不拒 |
| 資料之字串值/鍵名(含巢狀、陣列、model 外欄位)含孤立代理 | sqlite 存為 U+FFFD(model 外欄位被 sequelize 丟棄);mssql 保真 | `insert`/`insertBulk` 整批 reject,`save` 該筆 `ok:0`:`invalid data: string contains lone surrogate at [data[i].路徑]` |
| `opt.url`/`opt.db`/`opt.cl`/`opt.storage` 含孤立代理 | 接受(路徑經 UTF-8 轉換,不同名稱共用同一檔) | 建構時 throw `invalid opt.<名>: string contains lone surrogate` |
| 去回顯 | `invalid data[0].id[12.4], type does not match pk column [id]`、`invalid id[NaN]`、`invalid id[012], type does not match pk column` | 不含值:`invalid data[0].id, type does not match pk column [id]`、`invalid data[0].id`、`invalid data[0].id, type does not match pk column` |
| 呼叫後立即改動原數據(`insert` 等四函數) | `useStable`(預設)時於佇列輪到才複製,改動影響寫入值 | 呼叫當下同步複製,改動不影響 |

其他:`cvFind.mjs` 新增匯出 `chkPkWf`、`chkWf`(其餘匯出簽名不變,`normPk` 之字串分支對不合格字串回 `{kind:'invalid'}`)。`models/twf.js` 為測試用新增 model(版控內)。

## 破壞性變更紀錄(第 87/94 項批 B1、B5,2026-10-21;浮動時間與 defaultScope 合併,R14、R16)

建議版本:minor(B1 新增值域與匯出,預設行為不變;B5 修既有越界缺陷),版號由主控/使用者決定。B2 只增測試,無需發布。「原行為」以 HEAD(1.1.13)實跑為準(修前紅沙箱 `tmp/pre/`)。

| 輸入 | 原行為(HEAD 實跑) | 現行為 |
|---|---|---|
| `cvFind(find, { dateNoTz: 'floating' })` | 拋 `invalid ctx: dateNoTz must be 'local' or undefined, got [floating]` | 受理(R14) |
| `ctx.dateNoTz` 非法值之訊息 | `invalid ctx: dateNoTz must be 'local' or undefined, got [x]` | `invalid ctx: dateNoTz must be 'local', 'floating' or undefined, got [x]`(合法值列表隨值域擴充;前綴不變,仍早於空 find 提前返回;**第 1204 項 RD6 起不回顯值,`, got [x]` 已移除**) |
| `import { toFloating } from 'src/cvFind.mjs'` | 無此匯出 | 新增匯出(其餘匯出簽章不變) |
| model `defaultScope.where` 為 `Sequelize.literal`/`Sequelize.where` | scope 被丟棄:`select` 回出 scope 外之列(連 `select({})` 亦然)、`delAll` 刪到 scope 外、`selectByPk`/`del` 亦不套 scope | scope 與條件一律 AND(R16) |
| model `defaultScope.where` 含 `Op.and` | `select` 不套用該 scope(被頂層 `Op.and` 覆寫);`delAll` 拒收 | `select` 套用;`delAll` 拒收維持 |
| model 自身指定 `whereMergeStrategy:'overwrite'` | 依 model 之策略(scope 可被覆寫/丟棄) | 匯入後強制為 `'and'` |
| `save` 一個已存在於 scope **之外**的主鍵 | `Sequelize.literal`/`Sequelize.where` scope:scope 被丟棄,該列被更新(`nModified:1`);其他 scope:失敗 | 一律失敗:`ok:0`、`can not save data[i].<pk> in 3 tries`,該列不動(見 R16) |
| `selectByPk`/`del`/`save` 之主鍵條件與 scope.where 含同名鍵 | scope 之該鍵被覆寫 | 兩者皆須成立(AND) |

其他:`models/tfloat.js`、`models/tlower.js` 為測試用新增 model(版控內);`package.json` 之 `wsemi` 由 `^1.9.24` 升為 `^1.9.25`(測試 import `wsemi/src/_lowerFindCases.mjs`)。

## 破壞性變更紀錄(第 208 項,2026-10-31;`genModelsByDB` 失敗改為 reject,R17-7f)

- 來源:w-auto-sequelize 1.0.53 起建表清單、描述表、外鍵查詢、連線、建立輸出資料夾與寫檔失敗皆 reject(原 1.0.51–1.0.52 只記錄診斷輸出、以空或部分結果 resolve;輸出資料夾無法建立者永不 settle);本套件 `genModelsByDB` 直接回傳其 promise,故隨之改變。`package.json` 依賴 `w-auto-sequelize` `^1.0.52` → `^1.0.53`、`wsemi` `^1.9.31` → `^1.9.33`(`npm i`;`version` 未動)。
- 行為:`genModelsByDB` 失敗時 reject 後端或 fs 之錯誤(單次呼叫之憑證已遮罩,單獨帳號與儲存路徑不遮),診斷輸出先於 reject 寫出,不寫出任何 models 檔;呼叫端未處理者將得 `unhandledRejection`,須加 `catch`。成功路徑、固定詞彙 reject(`need username` 等)、標籤、串流與遮罩不變;資料庫無表不是失敗(resolve 空結果)。無選項可還原舊行為。
- 文件:README〈Breaking changes: `genModelsByDB` rejects on failure〉;JSDoc `genModelsByDB`;原 README〈Breaking changes: diagnostic output〉內「failure … only reported, not rejected … same as before」一句已更正。
- 對下游:各自有套件根 下他套件之 `src/` 無呼叫 `genModelsByDB` 者(Grep 全庫:僅 w-orm-mdb 之 `queryMemory.mjs` 於錯誤訊息字串提及該名;本套件根目錄 `g-*.mjs` 為註解掉之手動範例);使用端程式(本機未查)呼叫 `genModelsByDB` 者須處理 reject。

## 破壞性變更紀錄(第 210 項,2026-10-31;sqlite storage 無法開啟改為 reject,R19)

- 來源:sequelize 6 於 sqlite 開啟失敗後留下未開啟之 Database,`close()` 永不 settle(第 209 項報告 §10 之範圍外發現);本套件於 `closeSequelize` 先移除未開啟者。`package.json` 之 `version`、依賴皆未動(自有相依已是最新:`wsemi` 1.9.33、`w-auto-sequelize` 1.0.53、`w-package-tools` 1.1.21;`npm-check-updates` 只列非自有之 `tedious` 19→20 major,依規範不動)。
- 行為:sqlite 之 storage 無法開啟(資料夾、檔名超長、無權限、路徑非法如 win32 之 `:memory:`)時,`select`、`selectByPk`、`insert`、`insertBulk`、`save`、`del`、`delAll`、`createStorage`、`genTransaction`、`init()` 之 `close` 由「永不 settle」變為 settle:前者 reject 驅動錯誤(`createStorage` reject `can not import model: …`)。其他方言、可開啟之 storage、已 settle 之失敗(父路徑為檔案等)不變。無選項可還原。
- 文件:README〈Breaking changes: an sqlite storage that cannot be opened rejects instead of never settling〉;JSDoc 類別註與 `closeSequelize`。
- 對下游(2026-10-31 Grep 各自有套件之 `package.json` 與 `*\*\src\**\*.{mjs,js}`):僅 w-orm-mdb 於 `package.json` 依賴 `w-orm-reladb`(`^1.1.18`),其 `src/` 只引用 `genModelsByTabs.mjs`、`ownErr.mjs`(不涉連線與關閉),不受影響;w-serv-orm、w-serv-webdata、w-data-collector 之 `src/` 僅於註解或錯誤訊息字串提及本套件名。使用端應用程式(本機未查)若曾以逾時包住 sqlite 之呼叫、或把「永不回應」當作某種狀態,現會收到 reject。

## 破壞性變更紀錄(第 213 項,2026-10-31;sqlite 之 opt.storage 含 NUL 或恰為 `:memory:` 於建構時拒收,R20)

- 來源:第 210 項報告 §12 之範圍外發現,主控依專案原則 3 裁定收嚴;專案原則 14 不做舊版相容。`package.json` 之 `version`、依賴皆未動(自有相依已是最新:`wsemi` 1.9.33、`w-auto-sequelize` 1.0.53、`w-package-tools` 1.1.21;`npm-check-updates` 只列非自有之 `tedious` 19→20 major,依規範不動)。
- 行為:sqlite 之 `opt.storage` 含 NUL → 建構時 throw `invalid opt.storage: string contains NUL`(原:接受,sqlite3 於 NUL 截斷檔名,不同名稱共用同一檔);恰為 `':memory:'` → 建構時 throw `invalid opt.storage: must be a file path, an in-memory database is not supported`(原:接受,POSIX 為 cwd 下名為 `:memory:` 之檔,win32 為 `SQLITE_CANTOPEN`)。其他方言、其他 `opt.storage`(含 `./:memory:` 等形似者)不變。訊息不回顯值。無選項可還原。
- 文件:README〈Breaking changes: `opt.storage` of sqlite: a `NUL` or the literal `':memory:'` is refused by the constructor〉、〈Well formed strings〉表增列、〈Breaking changes: an sqlite storage that cannot be opened …〉移除 `:memory:` 之說明;JSDoc 類別註與 `opt.storage` 之 `@param`;R13、R19 內相關句已更正。
- 對下游(2026-10-31 Grep 各自有套件根):`src/` 內以 `w-orm-reladb` 為依賴者只有 w-orm-mdb(`package.json` 依賴 `^1.1.18`),其 `src/` 只 import `genModelsByTabs.mjs`、`ownErr.mjs`、`cvFind.mjs`、`requireModel.js`,不建構 `WOrmReladb`,其自有 `opt.storage`(`WOrmMdb`,mdb 檔路徑)不經本規則——不受影響;w-serv-orm、w-serv-webdata 之 `src/` 僅於註解提及本套件名;w-orm-mdb 之 `queryMemory.mjs` 之 `:memory:` 為其自建之 sequelize 記憶體 sqlite(不經 `WOrmReladb`),不受影響。使用端應用程式(本機未查)若以 `storage: ':memory:'` 或含 NUL 之名稱建構,現於建構時 throw。

## 破壞性變更紀錄(td01,2026-11-09;`tedious` 升至 20.3.8,MSSQL 連線於伺服器不協商加密時改為失敗,R21)

- 來源:主控 2026-11-09 外部依賴跨主版號升級(原則:有新版且沒問題就升,破壞性更新連動更新);`tedious` 19.2.2 有安全公告 GHSA-wj7m-ffj3-574h(預設 `encrypt: true` 下伺服器不協商加密時,驅動靜默不啟 TLS 並以明文送出 LOGIN7)。`package.json` 之 `tedious` `^19.2.2` → `^20.3.8`(`npm i tedious@20.3.8`;`version` 未動);`package-lock.json` 隨之更新(tedious 之依賴樹:`@azure/*` 升、`sprintf-js` 移除、新增 `@azure/core-process`、`agent-base`、`http-proxy-agent`、`https-proxy-agent` 等,皆為 tedious 之依賴)。
- 行為:①連至不協商加密之 SQL Server(PRELOGIN 回報不支援或不加密,或省略加密欄)者,原靜默以明文登入而可運作,**現連線失敗**(`EENCRYPT`),各函數 reject;②Node >= 22(tedious 20 之 `engines`,本機 v24.22.1);③協商加密之伺服器(含 SQL Server 2022 容器映像)行為不變。**本套件之預設連線選項未改**(仍為驅動預設之加密),亦**未新增關閉加密之選項**(無選項可還原舊行為)。其餘方言(sqlite、mysql、mariadb、postgres)不受影響。
- 文件:README〈Connection encryption of `mssql`〉、〈Breaking changes: `tedious` 20, a server that does not negotiate encryption fails the connection〉。
- 對下游:本輪未重查(使用端應用程式連至舊版或不協商加密之 MSSQL 者會受影響);w-orm-mdb 依 2026-10-31 之查證(第 213 項紀錄)只引用純函數、不建構 `WOrmReladb`,不涉 MSSQL 連線。

## 破壞性變更紀錄(第 557 項,2026-11-20;主鍵給了而非字串或有限數字即拒絕、讀取即拋錯之輸入依原失敗通道拒絕,R22、R23)

- 來源:主控第 557 項「w-orm-* 全族統一」(共同規則 `主控任務夾 20261120043625 之 common-rules.md`);`package.json` 之 `version` 未動(發布由使用者/主控負責)、`wsemi` 已為 `^1.9.70`(`chkReadable` 自 1.9.70 起)。
- 行為(相對於 1.1.47):①`insert`、`insertBulk`、`save` 對**給了而非字串或有限數字**之主鍵(布林、物件、陣列、`NaN`、`±Infinity`、`BigInt`、`Symbol`、`Date`、函數、`new Boolean`、`Map` 等):修前 `autoGenPk` 為 true 時**被當成未帶而寫入新產生之主鍵**,為 false 時以 `invalid data[k].id, autoGenPk is false` 拒絕(`save` 整批);現一律拒絕(`insert`/`insertBulk` 整批 reject、同批不寫入,`save` 該筆 `ok:0`),訊息 `invalid id: not a string or finite number at [data[k].id]`,不隨 `autoGenPk` 改變;未帶(`undefined`、`null`、`''`、無鍵)、有效主鍵(字串、有限數字)、`select`、`delAll` 不變。**全族對齊輪(同日,主控裁定 oro557g〈需裁示〉1)更正:`new String`、`new Number` 等包裝物件於 1.1.47 拆包裝為原始值而視為有效(`new String('')` 視為未帶而補新主鍵),現為物件而不拆包裝、一律拒絕**:`insert`/`insertBulk`/`save` 同上拒絕(`valueOf` 不被主鍵判定呼叫),`del` 該筆 `ok:0`(`invalid data[k].id`;1.1.47 刪除其原始值所指之列),`selectByPk` 回 `null`(1.1.47 命中原始值所指之列)。②不可讀之輸入(已撤銷之 Proxy、`Symbol.toStringTag`/`ownKeys` 陷阱拋錯者等):建構之 10 個成員修前靜默用預設,現同步 throw `invalid opt.<名>: must be a readable value`;`opt` 容器本身不可讀 → `invalid opt: …`;七函數之 `option` 不可讀 → reject `invalid option: …`(修前原例外文字、`error` 事件 0 次;現 `error` 事件恰一次、`data` 為 `null`);存取器拋錯者(`opt.<成員>`、`option.<成員>`、`genModelsByDB`/`genModelsByTabs` 之成員)修前為原例外文字(七函數之 `option` 讀取另不發 `error` 事件),現轉固定詞彙(`invalid opt.<成員>`、`invalid option.<成員>`、`invalid pk`、`invalid option`、`invalid tabs`、`invalid opt.type`;寫入入口之主鍵(原型存取器)讀取拋錯歸入 R22 之拒絕;**資料內之巢狀不可讀值**〔`id` 屬性、列之成員、陣列元素、`u8a` 欄為已撤銷之 Proxy 或拋錯之存取器,及無法複製者如原型為 `null` 之 `Date`、過深巢狀〕於 1.1.47 為原例外文字且 `error` 事件 0 次〔長度 1 之陣列元素存取器例外:已為固定詞彙〕,**全族對齊輪起與 `data` 本身不可讀同一處置**:固定詞彙 `invalid data: must be a readable value`、`error` 事件恰一次、`data` 為 `null`、資料庫不變,複製處不分辨頂層或巢狀、不可讀或無法複製,長度 1 與 ≥ 2 之陣列元素存取器一致;`selectByPk` 之包裝物件不拆包裝而回 `null`〔自訂 `valueOf` 拋錯者不再 reject〕)、`error` 事件恰一次;`genModelsByTabs` 先讀取全部資料表再建立資料夾與寫檔(失敗不留部分產出);`data` 容器不可讀 → reject `invalid data: …`(修前複製拋原例外、`error` 事件 0 次);`selectByPk` 之不可讀 `pk` → reject `invalid pk: …`(修前原例外、無事件;可讀而非字串者仍回 `null`);`genModelsByDB` 之 `option`、`genModelsByTabs` 之 `fd`/`tabs`/欄位型別/`opt` 不可讀 → 同步 throw 固定詞彙。可讀而型別不符者行為不變。
- 文件:README〈Primary keys you supply: a key that is neither a string nor a finite number is refused〉、〈Breaking changes: a supplied key that is neither a string nor a finite number〉、〈Input that cannot be read〉、〈Breaking changes: input that cannot be read〉;JSDoc(類別說明之「注意」、`select`/`selectByPk`/`insert`/`insertBulk`/`save`/`del`/`delAll` 之 `@param`、`genModelsByDB`、`chkWf`)。
- 對下游(2026-11-20 Grep 各自有套件根):見第 557 項報告〈下游盤點〉:`genModelsByTabs.mjs` 為 w-orm-mdb、w-data-collector 所引用(只有不可讀輸入改為同步 throw);`cvFind.mjs` 之 `chkWf` 新增之第 4 參數預設 `false`,深引用者(w-orm-mdb 只引 `cvFind` 預設函數、`getColKind`、`toFloating`)不受影響。

## 破壞性變更紀錄(第 569 項,2026-11-20;主鍵只認自有可列舉之資料屬性,R25)

- 來源:主控第 569 項「w-orm-* 全族:列之主鍵為繼承或自有不可列舉者視為未帶」(規則 `主控任務夾 20261120123046 之 rules-569.md`);`package.json` 之 `version` 未動(發布由使用者/主控負責)。
- 行為:①`insert`、`insertBulk`、`save` 對主鍵欄為**繼承**(原型鏈上,含類別原型之 getter、frozen 原型,不論繼承值之型別)或**自有不可列舉**之列:修前讀得繼承值即視為已帶並寫成自有後寫入(無同值列時以繼承值為主鍵新增、有同值列時 `insert` 跳過、`insertBulk` 撞鍵 reject、`save` 更新該列);類別 `get id()` 與 frozen 原型則以原生 `TypeError` reject;現視為**未帶**:`autoGenPk` 為 true 補新主鍵(列以新主鍵寫入、既有列不動)、為 false 整批 reject `invalid data[k].<pk>, autoGenPk is false`;②`del` 對此類列:修前**刪除與繼承值同值之列**(類別 getter/frozen 原型為原生 `TypeError`),現該筆 `ok:0` 附 `invalid data[k].<pk>`、不送查詢;③繼承值為物件、含 `NUL` 之字串者,修前於 `chkWf` 以 `invalid id: …` 拒絕,現同為未帶;**經原型存取器取得之不可讀物件**(已撤銷之 Proxy、`Symbol.toStringTag`/`ownKeys` 陷阱拋錯者)於 R22 之測試(`api-pkgiven` 之「經原型存取器取得且為 revoked/tagThrow/keysThrow」18 案 × 2 後端)原預期以 `invalid id: not a string or finite number` 拒絕,**依本規則(繼承不論值之型別)更正為視為未帶**(`autoGenPk` 為 true 補新主鍵寫入、為 false 以 `autoGenPk is false` 拒絕,不外洩原例外文字);讀取即拋錯之存取器(無從判定其值)仍依 R22/R23 拒絕;④不變:自有可列舉之主鍵(含自有存取器、自有遮蔽繼承者)、非主鍵欄之繼承欄位、非物件之列、鍵全在原型上之單一物件、`selectByPk`。
- 文件:README〈Primary keys you supply: only an own, enumerable property counts〉、〈Breaking changes: only an own, enumerable key counts〉;JSDoc(類別說明之「注意」、`opt.autoGenPk`、`insert`/`insertBulk`/`save`/`del` 之註、`setPk`、`procPk`、`isOwnPk`、`chkWf`)。README/JSDoc **未寫版號**(未改 `version`)。
- 對下游:`src/cvFind.mjs` 新增匯出 `isOwnPk`(既有匯出之簽章不變),`chkWf` 對繼承或自有不可列舉之主鍵之處置改變(見 R25〈對 w-orm-mdb〉);w-orm-mdb 之 `flatRow` 先攤平繼承可列舉鍵,不受影響;其不可列舉之繼承主鍵由 mdb 自身之同項修正處置。

## 破壞性變更紀錄(第 846 項補輪,2026-12-04;日期字串之日期與時分秒須合法,R27)

| 入口 | 舊 → 新 |
|---|---|
| `select`/`delAll`(DATE 欄)、`cvFind` 各 `dateNoTz`、`toFloating` | 帶時區之 `'2024-02-29T24:00:00Z'` 等視為次日 00:00 → reject `invalid find`(`toFloating` 回 `null`);不存在之日期原即拒收 |
| `insert`/`insertBulk`/`save`(DATE、DATEONLY 欄)、`genDateChecker` | 不存在之日期(任一受理寫法,帶或不帶時區;DATEONLY 欄之 ISO 8601 寫法原即拒收)進位寫入次月、`24:00`(帶或不帶時區)存為次日 → 整批 reject `invalid data: date is not a valid time …`,不寫入 |

深引用者 w-orm-mdb:匯出集合不變;其條件經本套件 `cvFind`(帶時區 `24:00` 之條件改拒收),其資料列經 `toFloating`(Jet 回傳無時區字串,不受影響)。

## 破壞性變更紀錄(第 866 項,2026-12-04;`'local'` 改經 wsemi `time2msTZ`,R28)

| 入口 | 舊 → 新 |
|---|---|
| `cvFind` 之 `dateNoTz:'local'`,主機時區名不為 Intl 所收(`TZ` 為執行環境不認得之名稱或 POSIX 字串:Intl 回報 `Etc/Unknown`,`Date` 退回 UTC) | 牆上時間被當成 UTC 換算 → reject `invalid find: value does not match column type [date]`(第 1204 項起不回顯值) |
| `cvFind` 之 `dateNoTz:'local'`,少數時區之偏移轉換(Africa/Tunis 1943-03-29、Europe/Riga 1944-10-02、Europe/Simferopol 1944-04、Africa/El_Aaiun 1976-04、Asia/Gaza 與 Asia/Hebron 2040–2086) | 結果可依同一行程先前換算過之日期而變(空窗時刻被受理、存在之時刻被拒收) → tzdata 之答案,各行程相同 |

其餘輸入(418 個時區之對拍)不變;本套件之 `select`/`delAll` 不用 `'local'`,不受影響;`cvFind` 之匯出集合與簽章不變(`chkScalar`、`cvIn` 為內部函數,增一參數)。深引用者 w-orm-mdb:若仍以 `'local'` 呼叫,受上表影響。

## 破壞性變更紀錄(第 1204 項 rd1204,2026-12-15;模型檔外來文字、型別名與表名驗證、opt 只讀、訊息不回顯值,R29–R31)

| 入口 | 舊 → 新 |
|---|---|
| `genModelsByTabs`:型別名 | 任何字串皆以 `DataTypes.<字串>` 之程式碼寫入檔:js 檔之 `STRING(100)`、`ENUM('a','b')` 原可載入(json 檔從不可),`DataTypes.STRING` 寫成 `DataTypes.DataTypes.STRING` 而載入即壞,不存在之名稱亦載入時才壞(2026-12-15 外審以修前版實測)→ 須為 `Sequelize.DataTypes` 之函數型鍵,否則整批同步 throw `invalid type: not a sequelize DataTypes name (…), no model file written`(不回顯型別名)。帶引數之寫法因此不再收,須改寫為鍵名(長度、精度、ENUM 之值於產出檔內手改);需要引數之鍵(`ENUM`、`ARRAY`)仍通過檢查而裸寫,載入時由 sequelize 報缺引數(與前版相同) |
| `genModelsByTabs`:表名 | 任何字串皆組路徑並寫檔(含 `..`、分隔字元、保留名)→ 須為可作檔名者(wsemi `isFileName`,且無孤立代理碼元),否則整批同步 throw `invalid table name: not usable as a file name (…), no model file written`(不回顯表名、不建資料夾、不寫任何檔) |
| `genModelsByTabs`:含引號、反斜線、換行、U+2028/2029 之表名與欄名 | 單引號使 js 檔語法錯誤或可注入程式碼、json 路徑拋錯;`fieldsAll` 跨呼叫累積使後一次呼叫之欄名可被誤取代為程式碼 → 皆為資料,經單一出口跳脫;無模組層可變狀態。`__proto__` 欄名保留為自有鍵 |
| `genModelsByTabs`:`DOUBLE PRECISION` 等含空白之型別名 | js 檔寫為 `DataTypes.DOUBLE PRECISION`(語法錯誤)→ `DataTypes["DOUBLE PRECISION"]`;json 檔仍為 `'DataTypes.DOUBLE PRECISION'` |
| `genModelsByTabs`:`TEXT` 主鍵 | 比對恆假,不提示、不改型別 → 改 `STRING` 並以固定標籤提示(RD1) |
| `genModelsByTabs`:`tabs` 為陣列 | 表名為數字索引,模板取代之第 3 引數非字串而寫出空檔 → 鍵一律轉字串(`0`、`1`…),寫出正常之模型,診斷中之 `name` 亦為字串 |
| `genModelsByTabs`:建立資料夾或寫檔失敗 | 只記錄、繼續寫其後之表(fail-open)→ 建立資料夾失敗同步 throw `invalid fd: can not create the folder`;寫檔失敗同步 throw `can not write model file (file k of n, w written before it)`,已寫出者不回復、其後不寫(經 `genModelsByDB` 時為 reject,上游 w-auto-sequelize 之失敗通道不變) |
| `importModels`(`createStorage`、`init`):`cl` 不是可用之檔名 | 組路徑並嘗試載入 → `pm.reject(ownErr('invalid model name: not usable as a file name, no model file loaded'))`,不載入任何檔案(對外之 `can not import model: …` 不變) |
| `genModelsByDB`:`option.db`、`option.fdModels` | 被建構時之 `opt.db`、`opt.fdModels` 無條件蓋掉 → 非空字串者優先於建構時之值,檔寫於 `option.fdModels` 所指之資料夾(RD5);型別不符或未給者沿用建構時之值 |
| 建構函式:呼叫端之 `opt` | 寫入呼叫端之物件(新增 `url`、`db`、`cl` 等鍵;凍結之物件拋 `TypeError`)→ 不改動(V9);各鍵恰讀一次且業務鍵先於 `logDetail`、`funLog`(V11)。**後果**:實例不再與呼叫端之 `opt` 共用同一物件,建構後更改 `opt.cl` 等不再影響既有實例(前版實例直接用呼叫端之物件,更改於下一次呼叫即生效;2026-12-15 外審實測 `select` 之表由 `south` 變回建構時之 `north`);要換表或儲存位置須建新實例 |
| `cvFind` 之 `invalid find` 等訊息 | 帶出條件值(`[secretABC]`)→ 只帶欄位種類與路徑(RD6/K9):`number must be finite`、`value must be a string, finite number, boolean, Date or null`、`value does not match column type [<kind>]`、`invalid ctx: dateNoTz must be 'local', 'floating' or undefined` |
| `genTransaction()` 於未 `init`:reject 之值 | 字串 `'invalid sequelize'` → `Error('invalid sequelize')`(訊息不變;RD7) |
| sqlite 加密:`PRAGMA key` | 帳號或密碼含單引號即語句斷裂(可注入)→ 單引號加倍轉義(RD4) |
| 手寫型別判斷(OR4、OR11–OR16、OR18) | 各站點對一般之值判定結果不變(`isobj`、`isarr0` 對不可讀之值回 `false` 而不拋錯);差異限於偽造 `Symbol.toStringTag` 之值(見 R31) |

其餘入口與回傳形狀不變:公開簽章、`need <鍵>` 等既有訊息、診斷標籤與遮罩、條件語法支援範圍、型別對映表、`genModelsByTabs` 同步之形式皆不變。一般名稱(英數、底線、中日韓文字、空白)之輸出經修前後逐位對拍,樹雜湊相同(20 案、115 檔,0 處不同);差異只在上表所列之輸入。

## 破壞性變更紀錄(第 1534、1499、1518、1346 項,2026-12-24;適用於 1.1.103 之後之版本;R7、R25、R29、R30、R32–R36)

| 入口 | 舊 → 新 |
|---|---|
| `insert`:新主鍵而違反其他約束(唯一欄位;sqlite 另含 `CHECK`、`NOT NULL`、觸發器) | 該列靜默未寫而回 `ok:1`、無 `error` 事件 → 整批 reject,一筆不寫;原因在 `err.parent.message`(R32) |
| `insert` 多筆:中途失敗 | 其前各筆留下 → 一筆不寫(加密之 sqlite 與 `postgres` 除外);整批期間持有鎖(R33) |
| `insert` 多筆:model 之 hook 內未帶 `options.transaction` 而讀寫資料庫 | 於各筆之間執行 → 交易在另一條連線,互等至鎖逾時而整批 reject(R33) |
| `insert` 多筆:呼叫端自行以 `sequelize.query('BEGIN')` 管理交易 | sqlite 之各列屬該交易 → 等到鎖逾時而 reject;呼叫端尚未持有鎖者各列即時提交,不受其 `ROLLBACK` 影響;須改以 `option.transaction` 傳入(R33) |
| `insert`:主鍵欄有 setter 或 `beforeCreate` 改寫主鍵,再次新增同一筆 | 略過 → 不支援,reject(R32) |
| `insertBulk`:呼叫端給巢狀交易 | 其後回復該層時先前各次呼叫之列留下;該層已提交者 reject 且其列被回復 → 回復該層即回復各次呼叫之列;已結束者 reject 而不改動任何列(R33) |
| `insert`(不分筆數)、`insertBulk`、`save`、`del`、`delAll`:所給之交易未結束而其外之某一層已提交或回復 | 照常寫入或刪除,落在仍開啟之更外層;最外層已結束者 sqlite 為 `SQLITE_MISUSE` → 整批 reject,`error` 事件恰一次,不改動任何列(R33) |
| `save`、`del`:所給之交易本身已提交或回復 | resolve 而逐筆 `ok:0` 附 `err`,每筆一個 `error` 事件 → 整批 reject,`error` 事件恰一次(R33) |
| `save`、`del`:`option.transaction` 不是交易物件(`{}`、非空字串、`true` 等) | resolve 而逐筆 `ok:0` 附 `err`,每筆一個 `error` 事件 → 整批 reject,`error` 事件恰一次(R33) |
| `insert`(單筆與多筆)、`save`、`del`、`delAll`:`option.transaction` 為只帶某交易之 `connection` 而不帶 `sequelize` 之物件(`{ connection }`) | 皆寫入或刪除成功,落在該連線 → 整批 reject,`error` 事件恰一次,不改動任何列(R33);`insertBulk` 前後皆 reject。改法:給交易物件本身,即 `genTransaction()` 所得者,或 `init()` 所得實例之 `transaction()`(`instance.mds.<表名>.sequelize.transaction()`)所得者 |
| 所給之交易已結束之錯誤 | sequelize 之錯誤(訊息另含 `The rejected query is attached …`,有 `sql` 屬性) → 本套件之錯誤,訊息止於 `you can no longer use it`,無 `sql` 屬性(R33) |
| `save`、`del` 之逐筆 `err` | `Validation error` 或 `can not save data[k].id in 3 tries` → 資料庫所給之訊息,可能含資料值(R7) |
| 取不到訊息之錯誤 | `Error`、`null`、`[object Object]` 或無關之 `TypeError` → `unknown error`;hook 拋出之值不是 `Error` 者為整個值之 JSON;沒有訊息之 `AggregateError` 為其 `errors` 各項之訊息以 `; ` 相接,有訊息者只取訊息(wsemi 1.9.127;R7) |
| 寫入函數與 `createStorage`:關閉連線失敗 | 已寫入而 reject、無事件 → resolve 原結果,診斷輸出一則 `sequelize close failed`(R34) |
| `insertBulk`(sqlite):hook 於交易之連線留有未 finalize 之陳述式 | 關閉失敗成為未捕捉例外 → 返回原結果,診斷輸出一則 `sequelize close failed`(R33) |
| `insertBulk` 給 `option.transaction` 而失敗:hook 以 `options.transaction` 自開巢狀交易(含 `findOrCreate`) | 該次呼叫之部分列或 hook 所寫者留在呼叫端之交易內 → 一筆不留(R33) |
| `insert` 單筆、`save`、`del`、`delAll` 給 `option.transaction` 時,hook 所得之 `options.transaction` | 所給之物件本身 → 替身,不是同一物件且 `id` 不同,寫在其上之自訂屬性不及於所給之物件;連線、`afterCommit`、`commit`、`rollback` 與自訂屬性之讀取照常(R33) |
| `insert` 多筆給 `option.transaction` 時,hook 所得之 `options.transaction` | 所給之物件本身 → 與 `insertBulk` 相同,為該次呼叫之 SAVEPOINT:於其上登記之 `afterCommit` 於 `insert` 返回前執行、呼叫端其後回復亦不撤回,`commit`、`rollback` 只及於該 SAVEPOINT,讀不到呼叫端設於交易上之自訂屬性;須改於呼叫端自己之交易上登記 `afterCommit`(R33) |
| `insertBulk` 給 `option.transaction` 時,hook 所得之 `options.transaction` | 該次呼叫之 SAVEPOINT,`id` 與所給之交易相同 → 仍為該 SAVEPOINT,`id` 不同(R33) |
| `select`、`selectByPk` 給 `option.transaction` 時,讀取類 hook(`beforeFind` 等)所得之 `options.transaction` | 所給之物件本身;hook 自開巢狀交易(含 `findOrCreate`)後,呼叫端回復其所給之巢狀交易時留下先前之列 → 替身,`id` 不同;回復即全部撤回(R33) |
| `save`:更新既有列而欄位為繼承者 | 寫入繼承值 → 只寫自有可列舉之欄位(R25) |
| `save`:`option.autoInsert` 為 `null`、`0`、`''` | 視為 `false` → 視為未給而用 `true` |
| 建構函式:`opt.url` 之埠號不是 1 至 65535 之整數 | 接受 → 拋 `invalid port in opt.url`(R30) |
| 建構函式:`opt.modelType` 非 `'js'`、`'json'` | 載入時當作 js 而訊息指向不存在之副檔名 → 視為未給而用 `'js'`(R30) |
| 建構函式:`opt.url` 之帳號或密碼含 `%` | 照原樣使用 → 以百分比編碼解碼後使用,`%` 須寫為 `%25`(加密之 sqlite 亦同);無法解碼或解碼後含 NUL 者拋 `invalid username or password in opt.url`(R36) |
| 建構函式:`opt.url` 之帳號或密碼含 `@`、`:` | 無法使用(拋錯或主機取錯) → 以編碼書寫即可使用(R36) |
| 建構函式:加密之 sqlite 其 `opt.url` 有 `@`,或方言之後另有 `://` | 該處起之內容靜默略去 → 拋 `invalid username or password in opt.url`;既有檔實際之密鑰為 `@` 或 `://` 之前之部分,以該部分開啟(R36) |
| 建構函式:非 sqlite 之 `opt.url` 於埠之後另有 `@` 或 `://` | 其後之內容靜默略去而可使用 → 拋 `invalid username or password in opt.url`(R36) |
| 加密之 sqlite 於設定密鑰失敗 | 連線不關閉,檔案占用至行程結束 → 關閉後才 reject,訊息不變(R36) |
| `change` 事件之訂閱函數改寫結果 | 呼叫端得到被改寫之結果 → 訂閱函數所得為複本(R35) |
| `genModelsByTabs`:寫檔失敗之 `logDetail` 細節;目標為硬連結 | 系統原文;一併改到另一名稱之內容 → `operation failed (code <碼>)`;另一名稱不變(R29) |

不變:主鍵已存在者略過且不覆寫、同批重複主鍵只計首筆、`returnList` 等長同序、寫入順序、`insertBulk` 對主鍵衝突整批 reject、`save` 與 `del` 單筆失敗不中斷整批、reject 之值(原錯誤或其遮罩複本)、`select` 與 `selectByPk` 之結果與次序、對已結束交易之錯誤訊息、關閉失敗之 reject;`opt.url` 之帳密不含 `%` 而原可使用者(含非 ASCII 字元)與未加密之 sqlite。

## 破壞性變更紀錄(2026-12-26;統一規格 2026-12-26 增訂;適用於 1.1.104 之後之版本;R37–R39、R7)

| 站點與輸入 | 改前 → 改後 |
|---|---|
| `insert`、`insertBulk`、`save`:同一物件於陣列內出現多次而未帶主鍵 | 各列得同一個自動產生之主鍵(`insert` 只寫一列,`insertBulk` 整批 reject,`save` 只寫一列) → 各自補值,各為一列(R37) |
| `insert`、`insertBulk`、`save`:`[{}]` | 空結果 → 一列沒有主鍵之資料:補值而新增一列,`autoGenPk` 為 `false` 者整批 reject(R37) |
| `del`:`[{}]` | `[]` → 該筆 `ok:0` 附 `err`,`error` 事件一次(R37) |
| `insert`、`insertBulk`、`save`、`del`:沒有資料而 `option` 或其成員不可讀、實例已關閉或為載入 model 失敗者、交易已結束或不是交易物件 | 空結果(`insert` 之 `option.returnList` 不可讀者原即 reject) → 整批 reject,`error` 事件恰一次,與有資料時相同(R37) |
| `save`:值為 `undefined` 之欄(更新) | 算改動,`nModified:1` 且送出更新 → 視為未給,不算改動(R38) |
| `insert`、`insertBulk`、`save` 之新增:值為 `undefined` 而該欄有 setter | setter 以 `undefined` 被呼叫,其所設之值被存入 → 不呼叫(R38) |
| `save`:所給之值與現值寫法不同而存入後相同(sqlite 之日期、布林、JSON;數字文字;捨入後之 `DECIMAL`;mssql 之 `BIGINT`、`TIME`、`CHAR`;經 setter 轉換者),或另給 `VIRTUAL` 欄 | `nModified:1`,重寫該列,觸發更新類 hook,`updatedAt` 更新 → `nModified:0`,不執行更新(R38) |
| `save`:所給之值恰等於現值,而 setter 會轉換為另一值 | 略過,`nModified:0` → 寫入轉換後之值,`nModified:1`(R38) |
| `save`:唯一之改動為 model 之 `setterMethods` 所定而本身不是欄位之鍵(由其 setter 設他欄) | 略過,`nModified:0` → 寫入所設之欄,`nModified:1`(R38) |
| `insert`、`insertBulk`、`save`:`BLOB` 欄之型別陣列、`DataView`、`ArrayBuffer`、`SharedArrayBuffer` | 靜默存成文字(mssql 之 `insertBulk` 為 reject) → 存入所指之位元組(R39) |
| 同上三函數:會存入資料庫之 `Blob`、`File` | 靜默存成 `[object Blob]` 或 `{}`(字串類欄、mssql 之 `insertBulk` 與整數欄原即以他種訊息拒絕) → `insert`、`insertBulk` 整批 reject,`save` 該筆 `ok:0`(R39) |
| mssql 之 `insert`、`save`:`BLOB` 欄之長度 0 內容 | 由伺服器以通訊協定錯誤拒絕 → 存為長度 0(R39) |
| 整批之 `error` 事件文字:拋出之值取不到文字(已撤銷之 Proxy) | `***` → `unknown error`,同逐筆 `err`(R7) |

不變:各函數回傳之形狀、存入之內容(上列各項除外)、沒有資料而選項皆合格者之空結果、同批同主鍵之處置、`save` 給定之欄整個取代現值、`autoInsert` 只有 `false` 不新增。

## 破壞性變更紀錄(2026-12-27;適用於 1.1.105 之後之版本;R39)

| 站點與輸入 | 改前 → 改後 |
|---|---|
| `insert`、`insertBulk`、`save`:文字、數值、日期、布林欄之 `Buffer` | 靜默存成他值(mssql 之 `NVARCHAR` 以 UTF-16 解讀,`UNIQUEIDENTIFIER` 成為他識別碼;sqlite 之文字欄為型別不合之 BLOB 值,`FLOAT` 欄為文字 `NaN`) → `insert`、`insertBulk` 整批 reject 且不寫入任何一筆,`save` 該筆 `ok:0`(R39) |
| 同上三函數:同上各欄之型別陣列、`DataView`、`ArrayBuffer`、`SharedArrayBuffer` | 多以他種訊息拒絕;`DATE` 欄存成由元素換算之日期,sqlite 之 `UUIDV4` 欄存成 `[object Object]`;sqlite 之 `UUID`、`UUIDV4`、`ENUM`、`TIME`、`BOOLEAN` 欄與以字串所寫型別之欄收到 `DataView` 時,驅動使整個行程中止 → 同上(R39) |
| 同上三函數:model 內以字串所寫型別之二進位欄(`VARBINARY(50)`、`IMAGE`、`BLOB` 等)與 `STRING.BINARY`、`CHAR.BINARY` 欄之型別陣列、`DataView`、`ArrayBuffer`、`SharedArrayBuffer` | 被拒、存成其文字,或於 sqlite 使行程中止 → 存入所指之位元組,同 `BLOB` 欄(R39) |
| mssql 之 `insert`、`save`:`BLOB` 欄之 `null` | 由伺服器拒絕,無法以 `save` 清除該欄 → 存為 `NULL`,`save` 之 `nModified` 為 1,現值已是 `NULL` 者為 0(R39) |
| mssql 之 `insertBulk`:`BLOB` 欄之字串、數字陣列,`STRING.BINARY` 欄之字串 | 由伺服器拒絕 → 存入與 `insert` 相同之位元組(R39) |
| mssql 之 `insertBulk`:`BLOB` 欄之數字、布林、物件 | 數字與布林存成整數之位元組(`5` 為 `0x00000005`),物件被拒 → 存入其文字之位元組,同 `insert`(`5` 為 `0x35`)(R39 之 8.) |
| `insert`、`insertBulk`、`save`:`STRING.BINARY` 欄之數字陣列 | `insert`、`save` 以 `string violation` 拒絕,`insertBulk` 於 sqlite、mssql 存成他值或被拒 → 每個數字存為一個位元組(R39 之 8.) |
| 同上三函數:`BOOLEAN` 欄之單一位元組 `Buffer`,內容非 0、1 | sqlite 存成該數字,mssql 存成 `true` → 失敗,同其他位元組值(R39 之 10.) |
| 以打包後之 dist 使用:呼叫後立即改動所給之 `Buffer`,或於 `save` 之 `error`、`change` 事件內改動 | 存入改動後之內容(事件者影響同批其後之各筆) → 存入所給之內容(R39 之 12.) |

不變:非位元組值之存入內容、`BLOB` 欄之位元組值、`Blob` 之訊息、各函數回傳之形狀、事件之名稱與次數。

## 破壞性變更紀錄(2026-12-27;適用於 1.1.106 之後之版本;R40;統一規格 T14)

| 站點與輸入 | 改前 → 改後 |
|---|---|
| 建構:`opt.url`、`opt.db`、`opt.cl`、`opt.storage`、`opt.fdModels` 給了而不是有內容之字串(空字串、數字、包裝物件等) | 忽略而用預設 → 拋 `invalid opt.<鍵>: must be a non-empty string` |
| 建構:`opt` 為字串、數字等原始值 | 原生 `TypeError` → `invalid opt: must be an object` |
| 建構:`opt` 為陣列、函數、`Map`、`Date` 等 | 照收而全部用預設 → `invalid opt: must be an object` |
| 建構:`opt` 為 `null` | 原生 `TypeError` → 視為未給,全部用預設 |
| 建構:`opt.storage`(`file:` 開頭者除外)、`opt.fdModels` 之任一段以點結尾 | 照收(Windows 上與去除該點之名稱為同一處) → `invalid opt.<鍵>: must not end with a dot` |
| 建構:`opt.storage`(`file:` 開頭者除外)之最末段以半形空白結尾 | 照收(Windows 上 sqlite 與去除該空白之名稱為同一檔) → `invalid opt.storage: must not end with a space` |
| 建構:`opt.fdModels` 含孤立代理字元 | 照收 → `invalid opt.fdModels: string contains lone surrogate` |
| `genModelsByDB`:`option.db`、`option.fdModels` 給了而不是有內容之字串 | 沿用建構時之值 → 同步拋 `invalid option.<鍵>: must be a non-empty string` |
| `genModelsByDB`:`option.storage` 給了而不是有內容之字串 | 空字串為工作目錄、其他值為 `path.resolve` 之 `TypeError` → 同上一列;明給 `undefined`、`null` 者原亦為 `TypeError`,改為未給而取 `./worm.db` |
| `genModelsByDB`:上述三鍵為建構之同名鍵所拒之名稱(以點、空白結尾,孤立代理;方言為 sqlite 時之 NUL、`':memory:'`) | 照收 → 同步拋出同一訊息,前綴為 `invalid option.<鍵>: ` |

不變:有效設定下之一切結果與送出之語句、其他鍵之處置、`opt.url` 解析失敗之各訊息、`':memory:'` 與 `file:` 之處置。

## 破壞性變更紀錄(2026-12-29;適用於 1.1.108 之後之版本;R41–R46)

| 項目 | 改前 → 改後 |
|---|---|
| 多個監聽函數而其一拋錯(R41) | 其後之監聽函數不被呼叫 → 每個皆被呼叫 |
| `async` 監聽函數之拒絕(R41) | 本套件不處置 → 輸出一次診斷 |
| 呼叫後隨即改動 `find`、`option`、作為主鍵之物件(R42) | 於佇列等候者用改動後之內容 → 用呼叫當下之內容 |
| `insert`、`insertBulk`、`save` 之批次含不是物件之元素(R44) | 引擎之 `TypeError`、存成只有主鍵之空列,或 `autoGenPk is false`;`save` 之其他筆照寫 → 整批 reject `invalid data[<索引>]: must be an object`,皆未寫入 |
| 帶自訂標籤之單一物件(R44) | 沒有資料,或標籤為 `Array` 者當成陣列 → 有欄位者為一列 |
| 原型上之存取器(R44) | 檢核時讀取 → 不呼叫,視為未帶 |
| 他領域之 `ArrayBuffer`、`Date` 等(R44) | `BLOB` 欄存為文字 `[object ArrayBuffer]`、`insertBulk` 拒絕文字欄之 `Date` → 同本領域之值 |
| 連續 `init()`,或持有實例時呼叫未給 `option.instance` 者(R43) | 關閉其一即令其他皆為已關閉;`useStable: false` 並行者可能留下開啟中之連線 → 各自獨立 |
| `createStorage()` 與其他呼叫同時進行(R43) | 不排隊 → `useStable` 時排隊 |
| model 檔存在而載入失敗(R45) | `need to use genModelsByDB, …` → `failed to load <cl>.<類型>` |
| 行程內改寫 `js` model 檔(R45) | 沿用舊定義 → 內容不同即重新載入 |
| `genModelsByTabs` 之 `fd` 給了而無效(R46) | 用預設 `./models` → 同步拋 `invalid fd: …` |
| 相對之 `opt.fdModels`(R46) | 每次呼叫時解析 → 建構時解析 |
| 未加密之 `sqlite://`(R36) | 拋 `invalid username or password in opt.url` → 照收 |
| sqlite 未給精度之 `DECIMAL` 欄,條件或主鍵帶小數(R4、R8) | 拒絕 → 照收;mssql 不變 |
| 字串類欄再存絕對值小於 0.0001 或逾 13 位之數字(R38) | 可能判為相同而不寫入 → 照常寫入 |

不變:公開函數之名稱、引數與回傳形狀,事件之名稱與引數,診斷標籤,`[]`、`[null]` 為沒有資料,`del` 對沒有主鍵之元素為 `ok: 0`。
