# 規則帳本:輸入之列

本檔由 `rulebook_write.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

## R37 一批之列、沒有資料、同批同主鍵(2026-12-26;統一規格 2026-12-26 增訂)

- **規則**:
  1. **陣列之每一元素為一列**。同一物件出現多次而未帶主鍵者各自補值:`snapData` 經 `copyRows(data, pk)` 逐列各自複製(R44;整個陣列一次複製者會保留列間之共用參照,於其上補主鍵即數列同鍵)。呼叫端之物件不變。
  2. **`[{}]` 為一列沒有主鍵之資料**,與較長陣列內之同一元素同處置:`insert`、`insertBulk`、`save` 依 `opt.autoGenPk` 補值或整批 reject,`del` 該筆 `ok: 0`。只有繼承欄之元素亦同。不在陣列內之單一 `{}` 仍為沒有資料。
  3. **「有沒有資料」之唯一判定為 `hasRows(data)`**(`src/hasRows.mjs`,統一規格 T15.2;至少一個欄位之一列,或有內容之陣列,或唯一元素為列者;列之定義見 R44);`isearr([{}])` 為 `false`,故不得單用 `isearr`。
  4. **沒有資料者仍檢核選項**:順序為 `isUnreadableData`(R23)→ 讀取 `option` 各成員 → `procClosed` → `chkTxOpen` → `viewTx` → 所給實例之 `getMd` → 回空結果。各步與有資料時為同一段程式,故判定、訊息、`error` 事件次數相同;不連線、不載入 model。新增選項之檢核須置於 `if (!bRows)` 之前。
  5. **同批同主鍵依序套用**:`insert` 以首筆寫入,`insertBulk` 整批 reject,`save` 各欄以最後一筆所給者為準,`del` 首筆刪除而其後為未命中。
- **站點**(四個寫入函數皆套用;`delAll` 之第一個參數為條件,不適用):

| 入口 | `hasRows` | 選項檢核於空結果之前 | `getMd` |
|---|---|---|---|
| `insert` | 已套 | 已套(含 `returnList`) | 已套 |
| `insertBulk` | 已套 | 已套 | 已套 |
| `save` | 已套 | 已套(含 `autoInsert`) | 已套 |
| `del` | 已套 | 已套 | 已套 |

- **盤點**:`rg -n "hasRows\(" src/WOrmReladb.mjs` → 4 處(四入口各 1;定義於 `src/hasRows.mjs`);`rg -n "!bRows\) \{" src/WOrmReladb.mjs` → 4 處;`rg -n "getMd\(si\)" src/WOrmReladb.mjs` → 9 處 = 定義 1 + 四入口各 2;`rg -n "copyRows\(" src/WOrmReladb.mjs` → 1 處(`snapData`)。
- **測試**:`test/api-rowinput.mjs`(sqlite 與 mssql 共用,由 `api-sqlite.test.mjs`、`api-mssql.test.mjs` 引入)之 R37-1 至 R37-4 各段。選項檢核以「同一份 `option` 給有資料者與七種沒有資料者,結果與事件逐項相同」斷言。
- **已知限制**:`option.instance` 為另一物件所建者(其內沒有本物件之 `opt.cl`),有資料時因取不到 model 而失敗,沒有資料時不檢出。

## R38 值為 `undefined` 之欄、`save` 之內容相同、欄之取代(2026-12-26;統一規格〈insert〉〈save〉2026-12-26 增訂)

- **規則**:
  1. **值為 `undefined` 之欄視為未給**:寫入前一律經 `dropUndef(v)` 去除。新增由資料表之預設值決定(沒有者為 `NULL`),更新保留現值且不算改動。sequelize 於 SQL 內本即略過此類欄,惟新增時仍以 `undefined` 呼叫 model 之 setter,其所設之值會被存入,故須先去除而不得倚賴 sequelize。JSON 欄內層之 `undefined` 不處置,由 `JSON.stringify` 決定(物件之鍵不存,陣列之元素存 `null`),比對亦以序列化後之文字為準,故再存同值為內容相同。
  2. **內容相同以存入後之內容判定**(`isSameRow(md, v, cur)`):先直接比對;不同者以 `md.build` 取得 setter 與型別轉換後之值,再以該方言之 `queryGenerator.format` 取得更新時實際綁定之值,交 `isSameStored` 與現值比對。**不增加查詢**。相同者不執行更新(不觸發更新類 hook,`updatedAt` 不變)。model 有 setter 者不得直接比對所給之值:所給之值恰等於現值而經 setter 後不同者須寫入。比對之範圍為 model 之欄位與其 `setterMethods` 所定之鍵(可不是欄位而設他欄,只取欄位即漏寫);`VIRTUAL` 欄與其餘之鍵不寫入,不算改動。
  3. **誤判為相同即漏寫**,故 `isSameStored`(`src/isSameStored.mjs`)只收必然存成現值之對應,分辨不出者回 `false` 而照常寫入。各對應以 sqlite 與 mssql 實測;其他方言只比對值與送出之值本身。新增一種對應時,須同時補「值相近而存入後不同」之反例。
  4. **給定之欄整個取代現值**,JSON 欄之物件與陣列不合併內層(關聯式後端之合併深度,規格〈save〉)。
  5. **`autoInsert` 僅嚴格 `false` 不新增**,其餘(含 `null`、`0`、`''`、`'false'`)視為未給(R30)。
- **`isSameStored` 之對應表**:

| 現值之形態 | 送出之值 | 判為相同之條件 | 方言 |
|---|---|---|---|
| 任意 | 任意 | 所給之值或實際綁定之值(布林作 `1`、`0`,`BigInt` 作文字)與現值全等 | 全部 |
| 數字 | 數字或數字文字(有效位數 15 位內或安全整數) | 數值相等;整數類欄不收帶小數點之文字 | sqlite、mssql |
| 數字,`DECIMAL` | 同上 | 四捨五入至該欄小數位後相等,且現值於該小數位下不逾 15 位 | mssql |
| 數字,`REAL` | 同上 | `Math.fround` 後相等 | mssql |
| 文字,字串類欄 | 數字(整數 9 位、小數 5 位、合計 13 位內,且為 0 或絕對值不小於 0.0001;2026-12-29) | `String(v)` 相等 | sqlite、mssql |
| 文字,`BIGINT` | 數字 | `String(v)` 相等 | mssql |
| 文字,`CHAR(n)` | 文字 | 補空白至 n 後相等 | mssql |
| `Date`,`TIME` | `HH:mm:ss[.SSS]` | 為 1970-01-01 之該時刻 | mssql |

- **字串類欄收數字之範圍**(2026-12-29 實測,sqlite3 6.0.1、tedious 20.6.0;依據為「存成之文字必與 `String(值)` 相同」):sqlite 以 17 位有效數字轉文字,上表範圍內掃描 450 萬筆 0 處不同;絕對值小於 0.0001 者改用指數而全部不同(`0.00001` 存為 `1.0e-05`),合計 14 位者 90,000 筆中 37,915 筆不同。mssql 2,978 筆 0 處不同。數值欄以同組數字覆核:sqlite 之 `REAL`、`BIGINT`、`DECIMAL` 0 處不同;mssql 之 `REAL` 為 `Math.fround`、`BIGINT` 只收整數、`DECIMAL` 四捨五入至其小數位,與上表相符。

- **站點**:`insert`(`createOne` 之引數)、`insertBulk`(`bulkCreate` 之引數)、`saveOne`(更新用之 `vOwn`、新增之引數)皆套 `dropUndef`;`del` 不讀取其他欄,不適用。盤點:`rg -n "dropUndef" src/WOrmReladb.mjs` → 5 處 = 定義 1 + 站點 4;`rg -n "isSameRow\(" src/WOrmReladb.mjs` → 2 處 = 定義 1 + `saveOne` 1;`rg -n "md\.create\(|bulkCreate\(" src/WOrmReladb.mjs` 之各處引數皆已去除 `undefined`(`createOne` 由其呼叫端去除)。
- **測試**:`test/unit-samestored.test.mjs`(判定表,含反例與其他方言)、`test/api-rowinput.mjs` 之 R38-1 至 R38-4(真資料庫:同值與另一寫法再存不呼叫 `md.update`、內容不變;不同值所存者等同於另一列直接新增所存者)。
- **已知限制**(同值再存仍為 `nModified: 1`,內容不變):`DECIMAL` 逾 15 位有效位數;sqlite 之 `BIGINT` 以文字或 `BigInt` 給而逾安全整數;字串類欄收上表範圍外之數字;`beforeValidate`、`beforeUpdate` 等 hook 或觸發器改寫寫入值者;實際欄型別與 model 不一致者(如實為 `uniqueidentifier` 而讀回為大寫、`datetime` 之 1/300 秒進位);`postgres`、`mysql`、`mariadb`(未實測)讀回之形態與送出者不同者。sqlite 之 `BIGINT` 逾安全整數而以數字給者,現值讀回即已失真,相鄰之數可能判為相同(既有,該值以 JavaScript 數字本即無法分辨)。鍵名為「JSON 欄名.鍵名」者不視為欄位:只給此類鍵時不寫入;另有他欄改動時,sequelize 於該次更新把該 JSON 欄整個取代為只含該鍵之物件(既有)。

## R39 `BLOB` 欄之位元組值、`Blob` 不可存入(2026-12-26;2026-12-27 增 8.–12.:mssql 之二進位欄給 `null`、字串、陣列,文字等欄不可存入位元組值,所給之位元組為獨立之複本;2026-12-31 改 2.、3.、10.:`Blob` 於產生語句時判定,setter 收到所給之值)

- **規則**:
  1. **`BLOB` 欄收到之型別陣列、`DataView`、`ArrayBuffer`、`SharedArrayBuffer` 一律換為 `Buffer`**(所指範圍之位元組,含 `byteOffset` 不為 0 與長度 0;二進位欄皆然,其範圍見 9.),`Buffer`、字串、數字陣列不動。sequelize 之 `BLOB` 只認 `Buffer` 與陣列,其餘取 `toString()` 之文字存入而不報錯。非 `BLOB` 欄之位元組值依 9.;JSON 欄內層依 `JSON.stringify`。
  2. **會存入資料庫之 `Blob`(含 `File`)一律拒絕**,固定詞彙 `invalid data: a Blob can not be stored at [data[k].<欄>]`(不回顯值):`insert`、`insertBulk` 整批 reject,`save` 該筆 `ok: 0`。判定以實際存入之值為準(見 10.),故由 setter、hook、預設值設入者同。例外為不會存入 `Blob` 者:`VIRTUAL` 欄、非 model 之鍵、由 setter 轉為他值者、JSON 欄而自帶 `toJSON` 者(存其內容)。
  3. **欄有 setter 者,setter 收到所給之值**,其所設入者於產生寫入語句時才換為 `Buffer`(`toStored`,見 10.);無 setter 之二進位欄於寫入前即換(`src/cvBytes.mjs`),故其驗證與 hook 所見為 `Buffer`。無 setter 之欄所給之 `Blob` 先行拒絕(`DATE`、`DATEONLY` 欄於建立實例時會換為無效日期,並由 moment 輸出棄用警告至 console)。**不為判定而建立實例**:建立實例會使 setter 多執行一次。唯一例外為 `STRING.BINARY`、`CHAR.BINARY` 欄:sequelize 之驗證先於產生語句而拒絕 `Buffer` 以外者,故 model 有此種欄與 setter,而該列有須轉換之值者,以 `md.build` 取得 setter 設入之值,原樣設入者改以 `Buffer` 寫入,setter 因此再以 `Buffer` 執行一次.
  4. **不就地改寫列**:有異動者另建新物件;逐筆失敗之 `error` 事件仍給換算前之列(複本,見 12.)。
  5. **次序**:`normPks` → `procBytes` → `chkDates` → 寫入。先於 `chkDates`,令 `DATE` 欄之 `Blob` 於 `save` 為該筆失敗而非整批 reject。
  6. **判定用 `instanceof`,不用 wsemi 之 `isab`、`isblob`**:每列每欄皆判定一次,後兩者每次需數微秒。
  7. **mssql 之長度 0**:驅動以值之長度宣告參數,長度 0 之 `Buffer` 宣告為 `varbinary(0)` 而整句被拒。以 sequelize 之 `beforeQuery` hook(`fixEmptyBinary`)於該次查詢物件改宣告長度 1,值仍為長度 0;不改動 sequelize 與驅動之共用物件。
  8. **mssql 之二進位欄:`null`,與 `insertBulk` 之值同 `insert`**(`src/fixWriteSql.mjs`,於產生寫入語句時處置)。①單列新增與更新之 `null` 以字面值 `NULL` 送出(驅動將 `null` 宣告為 `nvarchar`,伺服器不隱含轉為 `varbinary`;亦無單一型別可隱含轉為全部欄型)。②`insertBulk` 之語句 sequelize 不套欄位型別,故以**單列新增所送出者**為準:以 `queryGenerator.format` 取得單列會綁定之值(`toSingle`),為位元組者照換(`BLOB` 欄之字串、陣列、數字、布林、日期、物件,`STRING.BINARY` 欄之字串),單列不換者(`CHAR.BINARY`、以字串所寫之型別)照舊。③`STRING.BINARY` 欄之陣列,兩方言之四種寫入一律於寫入前換為 `Buffer`(`cvBytes`):sequelize 之驗證於單列以其不是字串而拒絕(`string violation`),`insertBulk` 不驗證;令單列與批次相同之唯一作法為先行轉換。二進位欄見 9.
  9. **文字、數值、日期、布林欄不可存入位元組值**(`Buffer`、型別陣列、`DataView`、`ArrayBuffer`、`SharedArrayBuffer`),固定詞彙 `invalid data: bytes can not be stored at [data[k].<欄>]`(不回顯值):`insert`、`insertBulk` 整批 reject 且不寫入任何一筆,`save` 該筆 `ok: 0`,同批他筆照常。欄位型別之分類只在 `cvBytes.mjs`:二進位欄(`isBinCol`)為 `BLOB`、`STRING`/`CHAR` 之 `BINARY`,與 model 內以字串所寫而名稱含 `BLOB`、`BINARY`、`IMAGE` 者(引號內之文字不計,`ENUM('image')` 不是二進位欄);不可存入位元組值之欄(`isNoBytesCol`)為 `TPS_NOBYTES`(sequelize 於 sqlite、mssql 可用之文字、數值、日期、布林型別),與以字串所寫而名稱屬該四類者(`RE_NOBYTES`,以型別名之開頭比對,含 SQLite 官方文件所列之型別名全數〔如 `UNSIGNED BIG INT`、`INT2`、`VARYING CHARACTER`、`NATIVE CHARACTER`〕與 `CITEXT`、`ENUM`、`SET`;由資料表產生之 model 對 sequelize 無對應之型別即以字串所寫,如 `NCHAR(10)`、`MONEY`、`SMALLDATETIME`)。兩者皆非而不檢核者:`JSON`、`JSONB`、`VIRTUAL`,與名稱認不出之字串型別(`BIT`、`XML` 等)。原已由 sequelize 或驅動拒絕者(`string violation: …`、`Invalid value …`)一併改為本訊息:原訊息因路徑與方言而異,`string violation: <欄> cannot be an array or an object` 且與所給之值不符。
  10. **位元組值與 `Blob` 皆以實際存入之值判定,於產生寫入語句時為之**(`fixWriteSql.mjs`;setter、驗證與 hook 皆已執行,所得即存入者;預設值為 `Blob` 者,sequelize 建立實例時以 `cloneDeep` 換為 `{}`,故於匯入 model 後以 `keepBlobDefaults` 帶住之,產生語句時取出;只含本次會寫出之欄,`save` 更新既有列時不含未給之欄之預設值);`insert`、`insertBulk` 於交易內,故整批回復。寫入前(`cvBytes.mjs`)只判**由所給之值即可確定者**,且不為判定而建立實例(有效輸入之 setter 與 hook 之執行次數須與 1.1.105 相同):①`DATE`、`DATEONLY` 欄:sequelize 於 setter 與 hook 之前即換算為日期(`new Uint8Array([1, 2, 3])` 成為 2003 年 1 月 2 日),其後看不出原為位元組值。②無 setter 之 `BOOLEAN` 欄,內容為單一位元組 0 或 1 之 `Buffer` 以外者(`isBit`):建立實例時單一位元組之 `Buffer` 即換為該數字,`02` 於 sqlite 存成 2。③model 之任一欄皆無 setter,亦無可改寫存入值之 hook(`HOOKS`)者之各欄:所給之值即存入之值;於此先判,令不包交易之 `insert`(`postgres`、加密 sqlite)亦不寫入任何一筆,`save` 不讀取資料庫。hook 以 `set` 設入日期、布林欄之位元組值由 sequelize 先換算,存入者為換算後之值,不拒絕。
  11. **只及於本套件對該 model 之寫入**:`fixWriteSql` 取代 sequelize 實例所屬 `queryGenerator` 之 `insertQuery`、`updateQuery`、`bulkInsertQuery`,只處置選項帶 `WRITE` 標記(Symbol,值為目標 model)而語句之欄位屬該 model 者(`isOf`:以欄位定義物件比對,`bulkCreate` 交給 `bulkInsertQuery` 之容器每次另建,不可比對容器);hook 把所得 options 轉交他 model 之寫入者、使用端自行以 model 寫入者照 sequelize 原行為,轉交同一 model 者照本規則判定。有異動者另建新列,不改寫 model 實例之值。錯誤之索引與欄名(`cvBytesErr`):`beforeBulkCreate` 開啟批次驗證時之聚合錯誤展開後取索引最小者;`insertBulk` 之索引依序取 所給之值所在之列 → 語句內之位置(該列主鍵相符)→ 主鍵相符之列 → 該位置(`getInd`;同批可有相同之主鍵,hook 可改列之次序與主鍵)。
  12. **所給之位元組值與事件所帶者皆為獨立之複本**(`src/copyRows.mjs`,深層複製用 wsemi `cloneData`,R44;原 `src/cloneData.mjs` 已刪除):入口以 `copyRows` 複製,寫入途中發出之逐筆事件(`save` 之新增 `change` 與 `error`、`del` 之 `error`)以 `evRow` 給複本,無訂閱者時不複製;呼叫端於呼叫後、訂閱函數於事件內改動 `Buffer`,皆不影響存入之內容。不用 lodash 之 `cloneDeep`:打包後之 dist 以 `buffer.slice()` 複製 `Buffer` 而與原值共用記憶體(直接使用 src 時則否,故另以 dist 驗證),`SharedArrayBuffer`、`BigInt64Array`、`BigUint64Array`、`Float16Array` 則原樣交回。一般物件之列以其自有可列舉欄位另建後換回原型:以賦值複製者(lodash)會呼叫原型上之同名 setter,事件內之列即少了該欄(補入之主鍵)。`insert`、`insertBulk`、`delAll` 沒有寫入途中之事件;全部寫入後才發者給原數據。
  13. **`toBuffer` 供 w-orm-mdb 使用**(2026-12-27 起由 `src/cvBytes.mjs` 具名匯出):位元組值換為其所指範圍之 `Buffer`,所得與原值**共用記憶體**,須獨立者由呼叫端自行複製;數字陣列為新配置之 `Buffer`。不檢核所給之值,須先以 `isBytes` 判定。判準與共用記憶體由 `unit-cvbytes`〈toBuffer〉釘住,改動即影響該套件。
- **站點**:`insert`、`insertBulk`、`save` 三處皆已套;`del`、`selectByPk` 只讀主鍵,`select`、`delAll` 之條件由 `cvFind` 拒收位元組值,不適用。盤點:`rg -n "procBytes\(" src/WOrmReladb.mjs` → 4 處 = 定義 1 + 站點 3;`rg -n "fixEmptyBinary" src/WOrmReladb.mjs` → 3 處 = 註解 1 + 定義 1 + 登記 1;`rg -n "\[WRITE\]: md" src/WOrmReladb.mjs` → 3 處 = 單列新增(`insert` 與 `save` 共用)、`insertBulk`、`save` 之更新各 1,經 model 寫入之新路徑須帶此標記;`rg -n "keepBlobDefaults\(" src/WOrmReladb.mjs` → 1 處(匯入 model 之後);`rg -n "toStored\(|isBlobAt\(" src/fixWriteSql.mjs` → 2 處(`cvRow` 內);`rg -n "cvBytesErr\(" src/WOrmReladb.mjs` → 4 處 = 定義 1 + 站點 3;`rg -n "evRow\(" src/WOrmReladb.mjs` → 8 處 = 定義 1 + `save` 3 + `del` 4,新增寫入途中之事件須經此(`unit-diaglog` 釘住全集);`rg -n "cloneDeep\(" src/WOrmReladb.mjs` → 1 處 = `emitChange` 之 `res`,數據之複製不得用之。
- **測試**:`test/api-rowinput.mjs` 之 R39-5(有效輸入之 setter、hook 次數,省略欄之預設值,hook 轉交 options)、R39-6(同批重複主鍵、hook 改主鍵與次序、聚合錯誤之索引與欄名)、R39-7(呼叫後與事件途中改動位元組值),`test/api-dist.test.mjs`(同 R39-7,經打包之 dist);`test/api-rowinput.mjs` 之 R39-3(`null`、字串、陣列於 `BLOB` 欄)、R39-4(文字等 21 欄〔mssql 20〕 × 8 種位元組值 × 四種寫入路徑、setter、各 hook、交易、使用端自行寫入);`test/unit-cvbytes.test.mjs`(不連線:欄位型別之分類、`cvBytes`、`fixWriteSql` 產生之語句);`test/api-diaglog-wire.test.mjs`〈密碼為stored…〉(訊息為固定詞彙,不受遮罩改動);`api-rowinput.mjs` 之 R39-1、R39-2(sqlite 與 mssql 共用;12 種型別陣列、`DataView`、兩種 `ArrayBuffer`、`Buffer`、長度 0 × 四種寫入路徑,應存之位元組由測試自行列出;同值再存不呼叫 `md.update`)。
- **已知限制**:文字欄所給之型別陣列、`DataView`、`ArrayBuffer` 由驗證之後之 hook(`beforeCreate` 等)才轉為文字者仍被拒,須給 `Buffer` 或於 `beforeValidate` 轉換;`Blob` 只認執行環境之全域類別,其他實作(如 jsdom)者為一般物件(`ArrayBuffer`、`SharedArrayBuffer`、型別陣列與 `DataView` 自 2026-12-29 起皆同本領域之值,R44)。不包交易之 `insert`(`postgres`、加密 sqlite)而 model 有 setter 或 hook 者,拒絕時其前各筆可能已寫入。sqlite 之 `STRING.BINARY`、`CHAR.BINARY`、以字串所寫之二進位欄給字串者存為文字。mssql 之 `CHAR.BINARY` 與以字串所寫之二進位欄,下列三種值於 `insertBulk` 與 `insert` 之結果不同(照 sequelize 原行為;真 SQL Server 84 格中之 6 格):單一數字之陣列,`insertBulk` 存為四個位元組之整數而 `insert` 拒絕;布林,`insertBulk` 存為四個位元組(`00000001`)而 `insert` 存為一個(`01`);`IMAGE` 欄之日期,`insertBulk` 存為其文字之位元組而 `insert` 拒絕。`postgres`、`mysql`、`mariadb` 未實測。
