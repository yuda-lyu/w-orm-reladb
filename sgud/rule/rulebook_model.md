# 規則帳本:model 檔、發布產物與建構設定

本檔為 `rulebook.md` 之分冊,總說明、索引與已知限制見該檔。

## R9 model 檔(E1;規格 T9)

- 任何函數皆不寫 model 檔。model 完全沒有主鍵設定而有 `opt.pk` 欄(預設 `id`)者,於記憶體內把該欄補為主鍵(2026-12-15 起依 `opt.pk`,前版寫死 `id`:主鍵另名而 model 未標主鍵時,sequelize 會自行加上資料表所無之 `id` 欄;已有其他主鍵者不改動,否則成為複合主鍵而使主鍵去重失效〔opus F14〕):js 格式於呼叫定義函數期間暫以實例自有屬性包裝 `sequelize.define`,結束即刪除該屬性;json 格式於 `define` 前補上(`src/importModels.mjs`)。原 `src/modifyModel.mjs` 已刪除〔sol F16:照搬 w-orm-mdb 之「需要時寫檔」於第一次讀取仍會寫檔〕。
- **`src/importModels.mjs` 為系列內匯入 model 檔之單一實作**:w-orm-mdb 深層引用之(原自備一份且會改寫使用者之 model 檔,2026-12-15 移除),簽章與路徑不得擅改;型別取自傳入之 sequelize 實例所屬之類別(`sequelize.constructor`),不另引入 sequelize,使兩套件各裝一份 sequelize 時型別仍與實例同源。
- **其後之增訂**(2026-12-29):載入失敗之訊息與改寫後之重新載入見 R45;`opt.fdModels` 之解析時點見 R46。
- 盤點:`rg -n "writeFileSync|renameSync|unlinkSync" src/` → 只可命中 `src/genModelsByTabs.mjs`(專屬函數,產生 model 檔為其用途,刻意保留);七函數、createStorage、init 之路徑不得命中。
- 測試:`unit-importmodels-name` S5、S6(`opt.pk` 五種情形 × js/json、經 WOrmReladb);api-models(含縮排、空行、CRLF 之 model 經八個函數後位元組與 mtime 不變;缺主鍵設定之 model 亦不寫檔且 id 為主鍵;4 行程併發各 51 次操作後 model 檔不變且全部成功)。

## R10 發布產物(dist)之可用性:model 檔之動態載入

- `package.json` 之 `main` 為 `dist/w-orm-reladb.umd.js`(`toolg/gDistRollup.mjs` 經 w-package-tools 之 rollup 建置,含 `@rollup/plugin-commonjs`);經 main 使用者,預設 `modelType:'js'` 之 `importModels` 與七函數、`createStorage` 須與經 `src` 使用時同樣可用。
- 成因(修正前;`git log -S"Could not dynamically require" -- dist/w-orm-reladb.umd.js` 顯示此樁自 2021-05-12 之 `ec401c5` 進入 dist 後未曾移除):`src/requireModel.js` 之 `require(fn)` 引數非字面值,commonjs 外掛將之換成必拋 `Could not dynamically require "<fn>"` 之樁;`importModels` 再被 `initSequelize` 轉成誤導訊息 `can not import model: …`(見 CLAUDE.md 除錯要點),測試只跑 `src` 而未發現。
- 規則:打包進 dist 之原始碼(`src/` 與其引用之相依)不得有引數非字面值之 `require`;要依執行期路徑載入 CommonJS 檔,一律以 Node 內建 `module` 之 `createRequire(絕對路徑)` 產生 require 函數(其解析與模組快取同 `require`)。`src/` 所匯入之 Node 內建模組(`fs`、`path`、`util`、`module`)皆列入 `toolg/gDistRollup.mjs` 之 `external` 與 `globals`;新增匯入時同改,建置輸出不得有該模組之 `could not be resolved`、`No name was provided` 警告。不得改用 `import.meta` 之 `url` 以外屬性,不得於頂層宣告 `__filename`/`__dirname`(UMD 輸出之 `import.meta` 墊片只有 `url`,頂層 `__filename` 與墊片同名而 TDZ;w-package-tools 新版將拒絕)。
- 單一擁有者:`src/requireModel.js`(簽章 `requireModel(fn, sequelize, DataTypes)` 與路徑不變,被 w-orm-mdb、w-data-collector 深層引用;呼叫端皆以 `path.resolve` 給絕對路徑)。
- 盤點:`rg -n "require\(" src/` → 只可命中 `src/requireModel.js` 之 `require('module')`(字面值)與 `module.exports` 外之 `req(fn)`(createRequire 所產生者,commonjs 外掛不改寫);`rg -n "import\.meta|__dirname|__filename|import\(" src/` → 0。建置產物不得含 `Could not dynamically require`(含被打包之相依)。
- 下游:w-orm-mdb 之 dist 打包本套件之 `src/requireModel.js`,升級相依後重建即修正;其 `gDistRollup.mjs` 宜同樣把 `module` 列入 external/globals(未列時 rollup 以 browser 模式解析不到而當成 external 並發警告,產物仍 `require('module')`)。
- 測試:`test/api-dist.test.mjs`(由目前 `src` 以 `toolg/gDistRollup.mjs` 原檔設定只換輸出夾建至 `test/_tmp/api-dist/…/node_modules/w-orm-reladb/dist` → 以套件名 `require` → js 型 model 跑 createStorage、insert、select、selectByPk、del → 斷言結果與 error 事件為空,且產物不含 `Could not dynamically require`)。

## R29 寫入模型檔之外來文字只經單一字串字面值出口;型別名與表名先驗證再寫(第 1204 項 rd1204,2026-12-15;主控裁示 1、2;來源:iv1200 盤查報告 RD1、RD2、RD3、OR12、OR16;對照 w-auto-sequelize 1.0.118 之 R12)

- **規則**:`genModelsByTabs` 寫入模型檔之每一段取自 `tabs` 之文字(表名〔`define` 與 `tableName` 兩處〕、欄名、其他)皆是資料,不可信也不保證只含英數。js 檔一律經 wsemi 之 `cvJsStr`/`cvJsKey`(`wsemi/src/cvJsStr.mjs`、`wsemi/src/cvJsKey.mjs`,自 1.9.115 起;第 1238 項前為本套件自備之 `src/jsStr.mjs`)轉為字串字面值(轉義:反斜線、C0、DEL、C1、U+061C〔wsemi 1.9.127 起〕、U+200E/200F、U+2028/2029、U+202A–202E、U+2066–2069、孤立代理與引號;命名跳脫 `\b \t \n \v \f \r \\`,其餘 ≤0xFF 為 `\xHH`、以上為 `\uHHHH`;鍵 `__proto__` 為計算鍵 `["__proto__"]`,保留為自有鍵;**跳脫規則之擁有者為 wsemi**,本套件只保留接線與逐位對拍);json 檔先建物件再經 `json5Text`(`src/json5Text.mjs`,`JSON5.stringify(obj, null, 4)` 加後處理:換行與可見 ASCII 以外之每個字元取 `cvJsStr(c).slice(1, -1)`,是否跳脫與寫法皆由 `cvJsStr` 決定,**不自列須跳脫之範圍**〔前版自列,wsemi 加入 U+061C 後即漏一個〕)序列化。**不拒絕**含引號、反斜線、換行、U+2028/2029 之名稱(是資料,不是錯誤);**不用**權杖取代、字串拼接、`replace`、JSON5 文字再 `parse`;**無模組層可變狀態**(前版 `fieldsAll` 於呼叫間累積,後一次呼叫之欄名恰為 `"DataTypes.<先前用過之型別>"` 時被誤取代為程式碼)。單一出口為 wsemi 之 `cvJsStr`/`cvJsKey` 與 `src/json5Text.mjs`(`genModelsByTabs.mjs` 之匯入與呼叫處受 `unit-gen-guard` 守門;不深引用 w-auto-sequelize 之內部檔);兩套件同用 wsemi 之同一份規則(第 1238 項已由候選落實,原「兩套件各有一份」之待辦結案)。
- **驗證在先、整批拒絕**:①型別名須為 `Sequelize.DataTypes` 之函數型鍵(`DT_NAMES`),否則整批同步 throw `invalid type: not a sequelize DataTypes name (m of n fields, first at table index i, field index j), no model file written`,不回顯型別名(`STRING(100)`、`DataTypes.STRING` 因此拒收);鍵名帶空白者(`DOUBLE PRECISION`)js 檔寫為 `DataTypes["DOUBLE PRECISION"]`,json 檔為 `'DataTypes.DOUBLE PRECISION'`(`importModels` 以 lodash `get` 還原);②表名須為 `isModelFileName`(`isstr(v) && isFileName(v)`,`src/isModelFileName.mjs`;wsemi `isFileName` 自 1.9.115 起已拒收孤立代理碼元與 NUL,故不再另加 `chkOrmStr`;**`isFileName` 對數字 `123`、`0`、`10n` 回 `true`,故保留 `isstr` 先擋非字串**,非字串回 `false` 而不拋錯),否則整批同步 throw `invalid table name: not usable as a file name (m of n tables, first at index i), no model file written`,不回顯表名;兩項檢查皆先於建立資料夾與任何寫檔。`importModels`(`createStorage`、`init`)之 `cl` 同一判定,不合者 `pm.reject(ownErr('invalid model name: not usable as a file name, no model file loaded'))`,不組路徑、不載入任何檔案(對外仍為既有之 `can not import model: …`,原因只在診斷細節)。
- **寫檔失敗之通道**(前版 fail-open:只記錄、繼續寫其後之表):先組好全部內容、檢查後才建立資料夾與寫出;建立資料夾失敗(`fsCreateFolder` 回 `error`)→ 同步 throw `invalid fd: can not create the folder`,不寫任何檔;某檔寫出失敗 → 先 `diag('save file catch', …)` 再同步 throw `can not write model file (file k of n, w written before it)`;已寫出者不回復、其後之表不寫;訊息不含路徑與系統錯誤原文。寫檔經 wsemi `fsWriteText`(第 1346 項,2026-12-24;不拋錯而回 `{ error }`,須檢查):既有之模型檔為他檔之硬連結時只取代該名稱,另一名稱之內容不變;`logDetail` 之細節為 `operation failed (code <碼>)`。寫入本套件自建物件之外來鍵經 wsemi `setOwnKey`(`genModelsByTabs.mjs` 2 處、`importModels.mjs` 2 處);`WOrmReladb.mjs` 之 `setPk` **刻意不改用 `setOwnKey`**:後者除 `__proto__` 外以賦值寫入,而呼叫端之列可能帶有唯讀、只有 getter 或有 setter 之原型(R25),賦值會拋錯或觸發 setter。既有之連結(符號連結、junction)指向資料夾者視為已存在(`followLink: true`;與前版相同,檔寫入連結目標)。
- **TEXT 主鍵**(RD1):前版以 `'DataTypes.TEXT'` 比對 `'TEXT'` 恆假,提示與改型別皆不生效;現主鍵且型別為 `TEXT` 者改 `STRING`,並於該表寫檔前以固定標籤提示(`Can not use TEXT type for primary key. It will change type to STRING automatically.`,每個此類欄位一次)。
- **站點全集**(`test/tools/genGuard.mjs` 掃描,期望表在 `test/unit-gen-guard.test.mjs`,新增或改動站點未入表即失敗;重跑:`node node_modules/mocha/bin/mocha.js --no-parallel test/unit-gen-guard.test.mjs`):樣板字串運算式 27 列(以所在函數與運算式為一列,同一運算式多次出現者計次)——外來文字進入處 3 列、共 4 處(`getDtRef` 之 `cvJsStr(dt, { quote: '"' })`〔`dt` 取自 `DT_NAMES`〕、`getJsFields` 之 `cvJsKey(k, { quote: '"' })`〔明給雙引號,wsemi 預設為單引號〕、`getJsModel` 之 `nm`〔= `cvJsStr(name)`,單引號〕於 `define` 與 `tableName` 各一);程式庫字串 3 列(`getDtRef` 之 `dt`、`getJsFields` 之 `getDtRef(f.type)`、`getJsonModel` 之 `fields[k].type`,皆已驗為 `DT_NAMES` 之鍵);本套件常數 6 列(`MSG_NAME`、`MSG_TYPE`、`MSG_WRITE`、`assertReadable` 之名稱、`f.primaryKey`、`f.allowNull`);筆數與序號 9 列;路徑 4 列(`fd`、`dir`、`name`、`type`:`name` 已驗為檔名、`type` 為 `js` 或 `json`);由上列組成之子字串 2 列(`rows.join`、`getJsFields(fields)`)。單一出口之呼叫與別名 5 列、共 6 處(`cvJsStr(dt, …)` 1、`cvJsKey(k, …)` 1、`cvJsStr(name)` 1、別名 `nm` 2、`json5Text` 1),組字呼叫 1 列(`rows.join`)。規則(違者失敗):無 `replace`/`replaceAll`/`split`/`parse`、無 `JSON`/`JSON5`/`eval`/`Function`/`require`、`+` 只許有數字字面值之運算元且無 `+=`、無標記樣板字串、頂層無 `let`/`var`(函數值除外)、頂層 `const` 只許字面值/無運算式之樣板/字面值陣列/`Object.freeze(...)`/函數、無對模組層繫結之指派與可變操作、`DT_NAMES.includes` 與 `isModelFileName` 之守衛在 `genModelsByTabs` 內、匯入全集固定(不得匯入 `json5`)。
- **測試**:`test/unit-modelfile.test.mjs`(各危險字串之 js 檔以 `vm` 載入、json 檔以 JSON5 載入後取回原文;一般名稱之輸出與修前黃金檔 `test/tools/modelGolden.json`〔由修前版產生〕逐位相同;S9 檔案文字層、S10 陣列 tabs、S11 輸出夾為連結)、`test/unit-jsstr.test.mjs`(第 1238 項改為接線案:`getJsModel`〔W1,表名〕、`getJsFields`〔W2,欄名,含 `__proto__` 自有鍵〕、`getDtRef`〔W3,型別名之非識別字鍵〕、`getJsonModel`〔W4,json 名稱〕四處各以含引號、反斜線、換行、U+2028、雙向控制字元、孤立代理、`__proto__` 之名稱產檔,經 `vm` 或 JSON5 求值後與原文逐字相同;另 `json5Text` 之單元案:往返、跳脫寫法等於 `cvJsStr(c).slice(1, -1)`、U+0000–U+FFFF 全掃、輸出形狀、PLAIN 邊界)、`test/unit-ismodelfilename.test.mjs`(S1–S4:合法名、非法字串、非字串〔含前提 `isFileName(123/0/10n) === true`〕、`importModels` 對非字串表名之固定拒收訊息)、`test/unit-gen-guard.test.mjs`(結構守門與夾具自測,LF/CRLF 同結果)、`test/unit-importmodels-name.test.mjs`、`test/api-diaglog.test.mjs`(寫檔失敗之通道與 TEXT 提示)。**往返測試(載入後值相同)分不出「跳脫」與「原樣」**:引號內原樣之 U+2028、C1 控制字元、雙向控制字元載入後值仍相同,卻使原始碼之顯示與實際內容不同;故另以 `unit-jsstr`(逐碼元釘寫法)與 `unit-modelfile` S9(檔內無原樣之須跳脫字元)守文字層(變異檢查於往返測試下有 9 個存活而補案,見 state 〈第 1204 項〉)。
- **已知限制/範圍外**:僅大小寫不同之表名於大小寫不分之檔案系統(Windows、macOS)互相覆蓋,不處理;`can not import model: <cl>, …` 訊息仍回顯 `cl`(既有);欄名為 `__proto__`、`constructor`、`prototype` 者,模型檔仍如實寫出(`__proto__` 為自有鍵)且 `sequelize.define` 後之 `rawAttributes` 保有,但 sequelize 內部整理資料表屬性時(lodash 之路徑賦值擋此三鍵)丟棄該欄,`sync()` 所建之資料表無該欄(以純 sequelize 重現〔與本套件之產出無關〕,前版亦然;屬 sequelize 之行為,列為範圍外,未改);同屬 sequelize/sqlite 之行為:表名與欄名之反引號被丟棄(`a`b` 建為 `ab`)、孤立代理碼元於資料表內變為 U+FFFD(純 sequelize 重現,模型檔內仍逐字保留);已於程序內載入過之 js 模型檔於重新產生後不重讀(`createRequire` 之快取,既有行為,json 檔不受影響);輸出資料夾內既有之連結(符號連結、junction)檔案,讀寫時被跟隨(`isModelFileName` 只約束名稱,不查檔案層級之連結;能於輸出資料夾內放連結者本即能寫入任何模型檔,未改);過長之表名(附副檔名後逾檔案系統之單一名稱上限)通過整批名稱檢查而於寫檔時失敗(以上列固定詞彙 throw,先前之表已寫出;wsemi `isFileName` 無長度檢查,已列回饋);`tabs` 為類陣列物件(有整數 `length`)時 lodash `each` 依索引走訪而略過具名成員、稀疏陣列之空洞得一個無欄位之模型(前後版相同,檔名集合不變)。**外審後已修**:`importModels` 以 `Object.defineProperty` 存放回傳物件之鍵(表名 `__proto__` 前版為改寫原型而不在鍵與值中,`Object.values` 漏掉該 model);欄位型別描述物件內之 `type` 為不可讀之值(已撤銷之 Proxy 等)改報 `invalid tabs: must be a readable value`(與型別值直接給於欄位者一致;原報型別名無效)。
- **第 1238 項(2026-12-15,js1238):字串字面值出口改接 wsemi `cvJsStr`/`cvJsKey`**:①`src/genModelsByTabs.mjs` 匯入 `wsemi/src/cvJsStr.mjs`、`wsemi/src/cvJsKey.mjs`(第 11、12 行),四處改接;`cvJsKey` 之預設引號為單引號,故以 `{ quote: '"' }` 明給雙引號,使輸出與改前**逐位元組相同**;②`src/jsStr.mjs` 刪除(`RE_ESC`、`NAMED`、`hex`、`esc` 全數移除:`rg -n "RE_ESC|NAMED" src/` 為 0),只留 `json5Text` 並更名 `src/json5Text.mjs`(預設匯出);③`isModelFileName` 去掉 `chkOrmStr`(wsemi `isFileName` 1.9.115 起已拒收孤立代理),保留 `isstr`(實測 `isFileName(123)`、`isFileName(0)`、`isFileName(10n)` 皆為 `true`);④**差異點**:wsemi 之 `cvJsStr`/`cvJsKey` 對非字串一律拋 `Error('invalid v: must be a string')`,本套件之四個呼叫點之輸入皆已先驗為字串(表名經 `isModelFileName`、欄名取自物件鍵、型別名取自 `DT_NAMES`),故無新增之拋錯路徑;⑤**逐位元組對拍**(改前 `src/` 之可執行副本對改後):磁碟模式 552 案、擷取模式 394,392 案(U+0000–U+FFFF 全碼元作表名/欄名/型別名之各位置、孤立與成對代理、引號、反斜線、`__proto__`、空字串等),差異 0;鑑別力以 6 項植入變異驗(多寫一檔、少寫一檔、改一個數字、`cvJsKey` 未明給雙引號、`RE_RAW` 少 U+202E、`getDtRef` 未給雙引號),6 項皆被抓到。重跑:對拍腳本隨本輪報告附,不入套件。⑥測試:`unit-jsstr` 改為接線案(見上),跳脫規則本身之逐碼元案改由 wsemi 之 `cvJsStr`、`cvJsKey` 測試擁有;新增 `unit-ismodelfilename`。與 w-auto-sequelize 之 R12 為同一套規則來源(wsemi),兩套件對拍之範圍與結果各見其帳本。

## R30 建構時 opt 只讀不寫、各鍵讀一次;`genModelsByDB` 之 `option.db`、`option.fdModels` 優先(第 1204 項 rd1204,2026-12-15;V9、V11、RD5;輸入參數之檢測機制 V9、V11)

- **V9 不改寫呼叫端 opt**:建構函式把呼叫端之 `opt` 只讀入自有之物件(`optIn` 唯讀、`opt` 為快照),不新增、不改動、不刪除呼叫端 `opt` 之任何鍵;凍結、封存、禁止擴充、只有 getter 之鍵與 Proxy 之 `set` 陷阱皆不影響建構(前版對 `Object.freeze({})` 拋 `TypeError`,且建構後呼叫端之 `{}` 多了 `url`、`db`、`cl` 等鍵)。`opt` 給了而不是物件者拒絕,`null` 為未給(R40;2026-12-27 前為原生 `TypeError`)。
- **V11 讀取次數與順序**:各鍵恰讀一次(前版對無效值於判斷處與探針處各讀一次,存取器被多讀),經 `pickOpt(optIn, k, isOk, def)` 單一出口;業務鍵(`url`、`db`、`cl`、`fdModels`、`modelType`、`logging`、`pk`、`autoGenPk`、`useStable`、`storage`、`useEncryption`)先於診斷選項(`logDetail`、`funLog`)讀取;`logDetail`、`funLog` 讀取拋錯者視同未給(沿用預設,不放寬輸出)。R23 之 `invalid opt…: must be a readable value` 不變。
- **埠號與 `modelType`(第 1499 項,2026-12-24)**:`opt.url` 之埠號須為 1 至 65535 之整數(wsemi `iseint(port, { use: 'port' })`;sqlite 不檢),不合者於建構時拋 `invalid port in opt.url`,合者以 `cint` 轉為整數才交 sequelize——驅動以 `parseInt` 取值,`14x33` 會連到 14、`1e3` 會連到 1。`opt.modelType` 非 `'js'`、`'json'`(區分大小寫)者視為未給而用 `'js'`,使 `can not import model` 之訊息指向實際要找之檔名。`save` 之 `option.autoInsert` 非布林者視為未給而用 `true`。測試:`unit-insert-tx`、`api-constraint` 之 `autoInsert` 段。
- **RD5**:`genModelsByDB` 之 `option.db` 優先於建構時 `opt.db`,`option.fdModels` 優先於建構時 `opt.fdModels`,models 檔寫於 `option.fdModels` 所指之資料夾;未給者(`undefined`、`null`)沿用建構時之值,給了而無效者拒絕(R40 之 9.;2026-12-27 前為沿用建構時之值)(前版 `option.database = opt.db`、`option.directory = opt.fdModels` 無條件蓋掉單次呼叫之值,實測給 `option.fdModels` 時檔仍寫入建構時之資料夾)。
- **測試**:`test/unit-ctor-opt.test.mjs`(逐鍵不變、凍結等、讀取次數與順序;V12:`fdModels` 未給、`null` 皆採預設 `./models`)、`test/api-gendb-option.test.mjs`(sqlite,不動 docker;`option.db`、`option.fdModels` 優先、未給者沿用建構時之值;給了而無效者見 R40)、`test/unit-readable.test.mjs`(建構之 10 個站點皆經 `pickOpt`)。

## R45 model 檔載入失敗之訊息、改寫後之重新載入(2026-12-29,kb1774;第 1698 項)

- **狀態**:已套(晚於 1.1.108;R45-4 晚於 1.1.109;R45-5 晚於 1.1.111)。
- **規則**(編號同測試之 R45-1 至 R45-5):
  1. **檔案存在而載入失敗**(語法錯誤、定義函數拋錯、不合法之 JSON):訊息為 `can not import model: <cl>, failed to load <cl>.<類型>`,不叫使用端去產生 model,不含路徑與原錯誤文字;原錯誤只進診斷輸出(`can not import model`,R17)。
  2. **檔案不存在者訊息不變**(連線、同步失敗者見 4.)。區別由 `importModels` 之 `opt.onLoadErr` 告知:載入失敗且該路徑為檔案時,於 reject 之前呼叫;未給者(w-orm-mdb)行為不變。
  3. **同一行程內改寫 model 檔者,其後之操作用新定義**:`requireModel` 比對檔案內容與上次載入成功時所記者,不同即清除該檔之模組快取而重新載入,相同者沿用而不重複執行檔案;`json` 本即每次讀取,兩者一致。model 檔再以 `require` 載入之其他檔不追蹤(README 載明)。
  4. **model 已載入而建表失敗**(無法連線、無法開啟資料庫檔、資料庫拒絕該語句;2026-12-31):`createStorage` 之訊息為 `can not create table: <cl>`,診斷標籤為 `can not create table`,原錯誤只進診斷輸出(逾時者除外,交出該錯誤,R49);不叫使用端去產生已有之檔。區別由 `importModels` 之 `opt.onSyncErr` 告知,於 reject 之前呼叫;未給者行為不變。
  5. **`importModels` 讀取檔案失敗者以固定訊息 reject,不含路徑與檔案內容,由 `code` 分辨**(2027-01-01;首列兩種格式皆同,其餘兩列只屬 `json`):

     | 情形 | 訊息 | `code` |
     |---|---|---|
     | 不存在、讀不到(含為資料夾) | `can not read model file` | 系統錯誤碼(`ENOENT`、`EISDIR`、`EBUSY` 等;讀檔用 wsemi `fsReadText`) |
     | 不是 JSON5 | `invalid model file: must be a valid JSON5 text` | `E_MODEL_PARSE` |
     | 是 JSON5 而無法定義為 model(`null`、欄位為 `null`、型別不存在、sequelize 拒絕) | `invalid model file: can not define a model from its content` | `E_MODEL_DEFINE` |

     原錯誤置於不可列舉之 `cause`,只供診斷輸出。是 JSON5 而不是物件,或缺 `table`、`fields` 者,由 sequelize 決定接受與否,本套件不另檢核。`js` 格式之檔自身拋出之錯誤(語法錯誤、定義函數拋錯、其再 `require` 之檔不存在)原樣交出(w-orm-mdb 之呼叫端以其分辨成因)。盤點:`git grep -n -e runStep -e fsReadText -- src/importModels.mjs`(匯入 1、定義 1、讀檔 1、`runStep` 呼叫 2)。
- **相容**:`requireModel(fn, sequelize, DataTypes)` 之簽章與路徑、`importModels` 之引數不變(w-orm-mdb 深層引用)。
- **測試**:`test/api-modelload.test.mjs`。

## R46 `opt.fdModels` 之解析時點、`genModelsByTabs` 之 `fd`(2026-12-29,kb1774;第 1698 項)

- **狀態**:已套(晚於 1.1.108)。
- **規則**(編號同測試之 R46-1、R46-2):
  1. **`opt.fdModels` 於建構時解析為絕對路徑**(同 `opt.storage`),其後變更工作目錄不影響;`genModelsByDB`、`genModelsByTabs` 之輸出夾於呼叫當下解析。
  2. **`genModelsByTabs(fd, tabs, opt)` 之 `fd`**:`undefined`、`null` 為未給而用 `./models`;給了而不是有內容之字串(空字串、數字、物件等)、含孤立代理字元、任一段以點結尾者,於建立資料夾之前同步拋出 `invalid fd: ` 開頭之固定訊息,不改用預設。檢核與 `opt.fdModels` 同一份(`src/chkStoreOpt.mjs` 之 `getLoc`)。只有空白之字串照收,同 `opt.fdModels`。
- **測試**:`test/api-modelload.test.mjs`、`test/unit-readable.test.mjs`(`fd` 不可讀者)。

## R48 `sqlite3` 為選用依賴(2026-12-31;第 1483 項)

- **狀態**:已套(晚於 1.1.109)。
- **規則**:
  1. **`sqlite3` 只列於 `optionalDependencies`**:其安裝腳本須連 GitHub,失敗時 npm 只略過它而不使整個安裝失敗;只用其他資料庫者不受影響。升版時以 `npm i sqlite3@<版本> --save-optional`,不得移回 `dependencies`。
  2. **沒有裝上而用到 sqlite 者,各函數 reject `Please install sqlite3 package manually`**(sequelize 所給);建構本身不載入驅動,不拋錯。已裝上而安裝腳本未執行者為 `Could not locate the bindings file`。兩者之補救寫於 README〈Installation〉。
  3. `src` 不得於頂層匯入 `sqlite3`,只由 sequelize 於建立實例時載入。
- **測試**:`test/api-init.test.mjs`。

## R50 sqlite 之生成欄:寫入時略去數據所帶之值(2027-01-01;rt1554)

- **狀態**:已套(晚於 1.1.110)。
- **成因**:`w-auto-sequelize` 1.0.133 起 `genModelsByDB` 所產之模型檔列出 sqlite 之生成欄(`GENERATED ALWAYS AS`),`select` 因而回傳該欄;把讀回之列改一欄再 `save`,即被資料庫以 `cannot UPDATE generated column` 拒絕。舊模型檔不列該欄,所給之值當作模型以外之欄而不寫,沒有此問題。
- **規則**:
  1. **`insert`、`insertBulk`、`save` 之數據帶有生成欄者略去該欄而照常寫入**,不報錯;值由資料庫計算。不改動呼叫端之數據,`change` 事件之數據為所給者。`save` 只給生成欄而與現值不同者為沒有改動(`nModified: 0`)。
  2. **由資料庫拒絕時之訊息得知**(`SQLITE_ERROR: cannot INSERT into generated column "<欄>"` 與 `cannot UPDATE …`;全文比對),記於該 model 後重做,每次得知一欄;同一實例其後不再重做。**判定以該次實際送出之列為準,不看先前是否已得知**:同一實例上並行之呼叫可能在得知前皆已送出,各自重做。模型檔只以註解標示該欄,沒有可讀之標記;不另送查詢表結構之語句,故沒有生成欄或未給該欄者所送之語句不變。
  3. **只略去數據所給之欄**:由 model 之 hook 或觸發器所寫者仍為資料庫之錯誤。略去後仍因該欄被拒者即屬此類(觸發器寫入他表之生成欄而本表有同名之一般欄位時,訊息相同),不記為生成欄,其後之寫入照常存入該值;至多重做一次。
  4. **只限 sqlite**:mssql 之計算欄與 postgres 之生成欄,模型檔原即列出,寫入時由資料庫拒絕,行為不變。
- **取捨**:另一作法為維持資料庫之錯誤並要求使用端自行去除該欄。不採,因重新產生模型檔即使原可運作之「讀回、修改、再存」失敗。
- **單一擁有者**:`src/genCols.mjs`(`omitGen`、`learnGen`;拋出之值為讀取即拋錯者視為其他錯誤,原值照其通道交出,R7),由 `src/WOrmReladb.mjs` 之 `createOne`、`insertBulk`、`saveOne` 呼叫。
- **盤點**:`rg -n "omitGen\(" src/WOrmReladb.mjs` → 3;`rg -n "learnGen\(" src/WOrmReladb.mjs` → 3。
- **測試**:`test/api-gencols.test.mjs`(模型檔由 `genModelsByDB` 產生)。
- **已知限制**:首次得知時該次寫入重做,model 之 hook 可能多執行一次(同 R32、R33 之重試)。
