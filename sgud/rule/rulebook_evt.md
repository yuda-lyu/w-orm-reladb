# 規則帳本:事件、呼叫當下之快照與資料之複製

本分冊之 R41、R42、R44 與 w-orm-mdb 之 R-EVSEND-01、R-CALLSNAP-01、R-OWNDATA-01、R-ROWSHAPE-01 為同一作法;`src/hasRows.mjs`、`src/copyRows.mjs` 於兩套件逐字相同,改其一須兩套件同步。

## R41 事件之發送:每個監聽函數皆被呼叫,其出錯不影響操作(2026-12-29,kb1774)

- **狀態**:已套(晚於 1.1.108)。
- **依據**:監聽函數為使用端之程式,其拋錯與拒絕不得影響其他監聽函數與操作之結果。
- **規則**(編號同測試之 R41-1 至 R41-4):
  1. **每個監聽函數都被呼叫**,不因前者同步拋錯而中止;引數與次數同未出錯時。`change`、`error` 一律經 wsemi `evEmit(ee, 名稱, 引數, { funError })` 發送,不直接呼叫 `ee.emit`;`emitChange`、`emitError` 為唯二之出口。
  2. **監聽函數出錯**(同步拋錯、回傳之原生 Promise 被拒絕)各輸出一次診斷 `change handler threw`、`error handler threw`(摘要為 `mode` 與 `errType`,去向見 R17),不成為未處理之拒絕,不另發事件。
  3. **操作之結果與資料庫內容不受影響**,含交易內與逐筆發送者。沒有監聽函數者不複製亦不輸出。
  4. **不等待**:發送後即續行,故監聽函數內呼叫本套件之函數而不等待其結果者可正常完成。
  5. **引數**:`change` 為 `(mode, data, res)`,`res` 為複本(R35);`error` 為 `(mode, data, err)`。逐筆發出者(`save`、`del`)之列為複本(`evRow`,同樣遮蔽原型上之存取器,R44);巢狀過深而無法再複製者 `data` 為 `null`,同不可讀之數據(R23),同批其後各筆照常處理。
  6. **時機**:`change` 於操作整批成功後、函數回傳前發出一次,含 0 筆異動,實際筆數看 `res`;`save` 逐筆新增時另發之 `insert` 於該筆寫入後發出。整批 reject 者不發 `change`。
- **站點**:`rg -n "evEmit\(" src/WOrmReladb.mjs` → 2 處(`emitChange`、`emitError`);`rg -n "\bee\.emit\(" src/` → 0 處。
- **測試**:`test/api-evthandler.test.mjs`(情境於 `test/tools/evtScenario.mjs`,以子行程執行並計未處理之拒絕,須為 0):一個監聽函數(同步拋錯、`async` 拒絕)、多個(前者拋錯而後者照收)、`once`、`error` 監聽函數自己拒絕、交易中與逐筆發送、監聽函數內呼叫 `select` 而不等待。

## R42 引數於呼叫當下取快照(2026-12-29,kb1774)

- **狀態**:已套(晚於 1.1.108)。
- **成因**:`opt.useStable` 為 `true` 時各呼叫排隊執行,輪到時才讀取 `find` 與 `option`;呼叫後隨即改動同一物件者,執行時所見為改動後之內容,`delAll` 可能刪除非所指之列。
- **規則**(編號同測試之 R42-1、R42-2):
  1. **`data`、`find`、`selectByPk` 之主鍵、`option` 於函數被呼叫之當下、進佇列之前取快照**:其後呼叫端改值、刪鍵、加鍵、對 `$in` 之陣列加元素、改動 `Date`,皆不影響該次操作,不論佇列是否忙碌。`data` 經 `copyRows`(R44);`find` 經 `chkFindShape`(wsemi `cvOrmFind`),檢核與複製為同一次走訪。
  2. **`option` 只取第一層**(`KS_OPT` 所列之成員),`instance`、`transaction` 為原參考。**失敗之通道、訊息與次序不變**:不合法之 `find`、不可讀之 `option` 成員於快照時記下其錯誤,於原處(`takeFind`、`getOpt`)才拋出;`data` 不可讀者整批拒絕(R23)。
  3. **`find` 不先以通用之深層複製取複本再檢核**:複製時會去除不可列舉之鍵並把存取器變為值,原應拒絕之條件因而變寬(實測:只有不可列舉之鍵者成為 `{}`,即全部資料),`delAll` 會多刪。
  4. **其他公開函數**:`createStorage`、`init`、`genTransaction` 沒有引數;`genModelsByDB` 於呼叫當下展開 `option`;`genModelsByTabs` 為同步函數。
- **站點**:`rg -n "= snap\(" src/WOrmReladb.mjs` → 14 處(七個函數於 `useStable` 兩種值各 1);`rg -n "getOpt\(option, '" src/WOrmReladb.mjs` → 16 處;`rg -n "\bget\(option, " src/WOrmReladb.mjs` → 1 處(`snapOpt`);`rg -n "takeFind\(" src/WOrmReladb.mjs` → 3 處 = 定義 1 + `select`、`delAll` 各 1。判準:新增收取呼叫端物件之非同步函數者,須於第一個 `await` 與進佇列之前取快照。
- **測試**:`test/api-callsnap.mjs`(經 `api-callsnap-sqlite.test.mjs`、`api-mssql.test.mjs`):七個函數 × 改值、刪鍵、加鍵、`$in` 加元素 × 佇列空、佇列忙。

## R44 列之形狀、複製與檢核:檢核之值即寫入之值,不執行呼叫端之程式(2026-12-29,kb1774)

- **狀態**:已套(晚於 1.1.108)。
- **規則**(編號同測試之 R44-1 至 R44-3):
  1. **只看自有可列舉之欄位,檢核所見即寫入之值**:複製、日期檢核(`genDateChecker`)、位元組值檢核與寫入皆只看之。自有存取器於複製時恰讀一次而成資料屬性。**原型上之存取器一律不執行**:複本以同一原型建立,原型鏈上之存取器(可列舉者、主鍵欄、型別標籤與轉文字或日期時所讀之鍵)於複本各層以不可列舉之資料屬性遮蔽,故其後之檢核(wsemi `chkOrmData` 會走訪繼承之可列舉鍵)與 sequelize 皆讀不到之;由其取得之主鍵、日期、文字視為未帶。作法為統一規格 T15.4,由共用之 `src/hideAccessors.mjs` 為之,本套件所給之 `keys` 為主鍵欄與 `src/copyRows.mjs` 之 `KEYS_READ`。例外:列內巢狀物件之 `constructor` 與型別標籤,於複製時由 lodash 讀取。原型上之資料屬性不寫入(R25 ⑤),其字串仍受良構檢核(R13)。
  2. **`insert`、`insertBulk`、`save` 之批次含有不是物件之元素者整批拒絕**:先於補主鍵、檢核字串與任何寫入,訊息 `invalid data[<索引>]: must be an object`(索引最小者),`error` 事件恰一次,與 `opt.autoGenPk` 無關。`null`、數字、字串、陣列、函數、`Map`、`Date` 等皆屬之。`del` 維持逐筆 `ok: 0`,不讀取該元素之主鍵欄(`chkWf` 亦同)。不是一列之元素不複製、不讀取其成員,`error` 事件之 `data` 內為原物件;位元組值除外,照常複製而不能讀取者整批拒絕。沒有資料者(`[]`、`[null]`、`['']`、`[NaN]`、`[[]]`,R37)不變,回空結果。
  3. **是否為陣列只看 `Array.isArray`**:以 `Symbol.toStringTag` 標示為 `Array` 之物件為一列。判準為統一規格 T15.2:內建型別之物件(含 `Blob`、`File`、`URL` 與以內建類別之原型為原型者)不論有無自有欄位皆不是一列。判斷使用端所給之列者一律用 `isRow`,不用 wsemi 之 `isobj`、`iseobj`。
  4. **深層複製用 wsemi `cloneData`**:一列之各欄一次複製,同一列內之共用參照與循環參照照原樣,列內指向該列自己之參照改指向新列;各列彼此獨立。位元組值由共用之 `src/copyBytes.mjs` 複製(統一規格 T15.3),不能讀取者(已分離,或緩衝區縮小至容不下)整批拒絕(R23)。他領域(vm、jest)之 `ArrayBuffer`、`SharedArrayBuffer`、型別陣列、`Map`、`Set`、`Date` 之結果同本領域同類之值。
- **單一擁有者**:共用檔 `src/hasRows.mjs`(`isRow`、`hasRows`、`isBuiltin`)、`src/copyBytes.mjs`、`src/hideAccessors.mjs`,於 w-orm 系列各套件逐位元組相同(統一規格 T15.1);`src/copyRows.mjs`(`copyRows`、`chkRows`)與 w-orm-mdb 逐字相同。改其一須同步。
- **站點**:`rg -n "copyRows\(|chkRows\(" src/WOrmReladb.mjs` → 3 處(`snapData`、`evRow`、`assertRows` 各 1);`rg -n "assertRows\(" src/WOrmReladb.mjs` → 4 處 = 定義 1 + `insert`、`insertBulk`、`save` 各 1。
- **由列另建之物件**:交給監聽函數者,遮蔽不得失去。站點全集二處:`evRow`(經 `copyRows`)與 `cvBytes`(以 `Object.getOwnPropertyDescriptors` 另建,帶同不可列舉之屬性);`dropUndef`、`fixWriteSql` 之 `cvRow`、`shadowPk` 所建者不交給監聽函數。
- **測試**:`test/unit-hasrows.test.mjs`、`unit-copybytes`、`unit-hideaccessors`(共用檔之行為)、`test/unit-rowshape.test.mjs`(判定與遮蔽之直接單元測試)、`test/unit-cvbytes.test.mjs`(複製與遮蔽)、`test/api-callsnap.mjs`(存取器於被讀取時改寫自有欄位〔日期、主鍵、文字〕者寫入內容與檢核所見相同且被呼叫 0 次、偽造標籤、批次中不是物件之元素、他領域與已分離之緩衝區)、`test/api-rowinput.mjs`(自有存取器恰讀一次)、`test/api-pkgiven.mjs`、`test/api-pkown.mjs`。
- **已知限制**:帶自訂標籤之物件作為欄位值(不是列)時,深層複製原樣交回而與呼叫端共用;`Map` 之鍵亦不複製。
