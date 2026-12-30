# 規則帳本:破壞性變更紀錄(2026-10-16 至 2026-10-31)

本檔由 `rulebook_breaking.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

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
