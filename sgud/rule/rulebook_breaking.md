# 規則帳本:破壞性變更紀錄(2026-12-24 起)

本檔為 `rulebook.md` 之分冊,總說明、索引與已知限制見該檔。

本檔於 2026-12-30 續拆為 `rulebook_breaking.md`(本檔)、`rulebook_breaking_20261215.md`、`rulebook_breaking_20261031.md`(只搬移,標題與內容不變);各條所在之檔見 `rulebook.md` 之索引,或以條號 Grep 本資料夾.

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

## 破壞性變更紀錄(2026-12-31,pr1924;適用於 1.1.109 之後之版本;R4、R8、R28、R39、R40、R43、R44;統一規格 T15)

| 項目 | 改前 → 改後 |
|---|---|
| 帶自有欄位之內建值(`Blob`、`File`、`URL`、`AbortSignal` 等與其子類別之實例,及以內建類別之原型為原型之物件)(R44) | 存成一列 → 不是一列:批次內者整批 reject,單獨給予者為沒有資料,`del` 該筆 `ok: 0` |
| 唯一元素之空值判定(R37) | 看標籤 → 不看:標籤為 `Object` 之空 `Map` 由沒有資料改為 reject,帶自訂標籤之空陣列由 reject 改為沒有資料 |
| 緩衝區縮小至容不下之位元組值(R44) | 存成長度 0 → 整批 reject `invalid data: must be a readable value` |
| `opt` 為帶欄位之 `Blob`、`File`、`DOMException` 等內建值(R40) | 讀其欄位為設定 → 建構拋 `invalid opt: must be an object`;標籤為 `Array` 等之一般物件由拒絕改為照收 |
| `del` 之元素不是物件而主鍵為存取器(R44) | 執行之,拋錯者整批 reject → 不讀取,該筆 `ok: 0` |
| 整批拒絕時 `error` 事件之 `data` 內不是物件之元素(R44) | 複本 → 原物件 |
| 由 setter、hook、預設值設入之 `Blob`(R39) | 存成文字 `[object Blob]`、`[object Object]` 或 `{}` → 拒絕,訊息同所給之 `Blob` |
| 有 setter 之 `BLOB` 欄所給之型別陣列、`DataView`、`ArrayBuffer`(R39) | setter 執行兩次,第二次收到 `Buffer` → 一次,收到所給之值;驗證、hook 與事件所見亦同 |
| setter 或 hook 自行產生而設入 `BLOB` 欄之型別陣列等(R39) | 存成文字 `1,2,3` → 存其位元組 |
| `genTransaction()` 而另一次 `init()` 進行中或已失敗(R43) | 可能取到該次之實例而 reject → 取最近一次初始化成功者 |
| postgres 未給精度之 `DECIMAL` 欄,條件或主鍵帶小數(R4、R8) | 拒絕 → 照收 |
| `cvFind` 之 `dateNoTz: 'local'`,主機時區之重疊時刻(R28) | 取較早者 → 拒絕 `invalid find: date-time occurs twice in the host time zone at [<路徑>]` |
| 同上,主機時區下不存在之時刻(R28) | 拒絕,訊息 `does not match column type [date]` → 拒絕,訊息 `date-time does not exist in the host time zone` |
| `createStorage`:model 已載入而建表失敗(R45-4) | 訊息 `can not import model: <cl>, need to use genModelsByDB, …`、診斷標籤 `can not import model` → `can not create table: <cl>`、`can not create table` |
| `sqlite3`(R48) | `dependencies` → `optionalDependencies`;以 `--omit=optional` 安裝者不再裝上 |

不變:公開函數之名稱、引數與回傳形狀,事件之名稱與引數,`dateNoTz: 'floating'`,JSON 欄而自帶 `toJSON` 之 `Blob` 存其內容,EventTarget 之子類別為一般之類別實例。新增可匯入之檔 `src/chkFileName.mjs`(R40)。

## 破壞性變更紀錄(2027-01-01,rt1554;適用於 1.1.110 之後之版本;R49、R50;R21、R45 補充)

| 項目 | 改前 → 改後 |
|---|---|
| mssql 之每一句(R49) | 上限 15 秒 → 5 分鐘(`opt.queryTimeoutMs`) |
| mssql 之連線(R49) | 上限 15 秒 → 30 秒(`opt.connectTimeoutMs`) |
| postgres 之連線與每一句(R49) | 本套件不設上限 → 30 秒、5 分鐘;連線送出 `statement_timeout`,取代角色或資料庫所設者 |
| mysql、mariadb 之連線(R49) | 驅動之預設 → 30 秒 |
| 連線逾時之錯誤(R49) | 驅動之文字 → `connection timeout`,`code` 為 `'TIMEOUT'` |
| 取連線池逾時之錯誤(R49) | `Operation timeout` → `pool timeout`,`code` 為 `'TIMEOUT'` |
| mssql 之寫入逾時(R49) | 驅動之文字與 `ETIMEOUT` → `query timeout`、`commit timeout`,`code` 為 `'TIMEOUT'`(結果不明);多筆寫入已回滾者仍為驅動之錯誤 |
| `createStorage` 逾時(R45-4、R49) | `can not create table: <cl>` → 該逾時錯誤 |
| 重新執行 `genModelsByDB` 之模型檔(w-auto-sequelize 1.0.133) | 各欄之差異見 README〈Breaking changes〉;既有之模型檔不受影響 |
| 上述模型檔之 sqlite 生成欄(R50) | 不在模型檔內 → `select` 回傳;寫入時略去所給之值 |

不變:公開函數之名稱、引數與回傳形狀,事件之名稱與引數,未逾時之一切結果,sqlite 之等待。

## 破壞性變更紀錄(2027-01-01,gt2142;適用於 1.1.111 之後之版本;R45 補充)

| 項目 | 改前 → 改後 |
|---|---|
| `importModels` 之檔案不存在、讀不到(R45-5) | `json`:系統之錯誤;`js`:`require` 之錯誤(不存在者 `code` 為 `MODULE_NOT_FOUND`) → `can not read model file`,`code` 為系統錯誤碼 |
| `importModels` 之 `json` 檔不是 JSON5(R45-5) | json5 之 `SyntaxError` → `invalid model file: must be a valid JSON5 text`,`code` 為 `E_MODEL_PARSE` |
| `importModels` 之 `json` 檔無法定義為 model(R45-5) | `TypeError` 或 sequelize 之錯誤 → `invalid model file: can not define a model from its content`,`code` 為 `E_MODEL_DEFINE` |
| 上列後兩項之診斷摘要 | `errType` 為 `SyntaxError`、`TypeError` 等 → `Error` |

不變:公開函數之訊息與回傳,可載入之檔所得之 model,`js` 格式之檔自身拋出之錯誤。
