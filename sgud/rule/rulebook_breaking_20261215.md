# 規則帳本:破壞性變更紀錄(2026-11-09 至 2026-12-15)

本檔由 `rulebook_breaking.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `rulebook.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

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
