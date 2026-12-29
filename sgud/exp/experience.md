# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.

較早之章節於 2026-12-24 抽出至下列各檔(只搬移,標題與內容不變;檔名之日期為所含最後一節之日期),需要時以項次或代號 Grep:

| 檔 | 內容 |
|---|---|
| `experience_20261021.md` | 2026-10-16 至 2026-10-21(審計02、再審、重構、第 33、66、78、87、94 項) |
| `experience_20261109.md` | 2026-10-28 至 2026-11-09(診斷輸出、連線中斷、sqlite storage、mssql 加密) |
| `experience_20261205.md` | 2026-11-20 至 2026-12-05(主鍵給了即拒絕、自有屬性、曆法判定、主機時區換算) |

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

## 第 1204 項(2026-12-15,模型檔外來文字、驗證、opt 只讀、訊息詞彙;R29–R31)

- **寫入程式碼檔之外來文字:單一字串字面值出口,不用權杖取代**:前版以模板內之 `{name}`、`{fields}` 權杖與 `replace` 組檔,表名或欄名恰含權杖字樣即被誤取代;模組層 `fieldsAll` 於呼叫間累積,使後一次呼叫之欄名恰為 `DataTypes.<前次用過之型別>` 時被取代為程式碼。改為每段外來文字各經 `jsStr`/`jsKey` 一次,樣板之其餘部分為固定字串;json 檔先建物件再序列化。守門以 AST 掃描(R29 之站點全集),不以正則核對原始碼。
- **`JSON5.stringify` 不跳脫之字元須後處理**:DEL、C1 控制字元、U+061C、U+200E/200F、U+202A–202E、U+2066–2069 與孤立代理碼元皆原樣輸出;編輯器與日誌顯示會把雙向控制字元與不可見字元當成別的字。`json5Text` 之後處理對換行與可見 ASCII 以外之字元逐一問 `cvJsStr`(不自列範圍:自列者於 wsemi 加入 U+061C 後漏了一個,由逐碼元全掃之案抓到),輸出再以 JSON5 解析須取回原字串(測試對各危險字串逐一往返)。
- **`__proto__` 欄名**:`obj['__proto__'] = v` 設定原型而不建鍵,該欄消失;以 `Object.defineProperty` 建自有鍵,js 檔之鍵寫為計算鍵 `["__proto__"]`(物件字面值之 `__proto__: v` 同樣設原型)。測試語料之 `__proto__` 自有鍵須以 `JSON.parse('{"__proto__":…}')` 構造,物件字面值寫 `'__proto__'` 構造不出。
- **型別名與表名須先驗證再寫,整批拒絕**:`DataTypes` 之函數型鍵取自已安裝之 `Sequelize.DataTypes`(不寫死清單);表名以 wsemi `isFileName` 判可否作檔名,另拒孤立代理碼元(不能無損編為 UTF-8 檔名)。兩項檢查皆先於建立資料夾與任何寫檔,使失敗時不留半批檔案;寫出階段之失敗改為同步 throw 並寫明已寫出幾個。
- **w-auto-sequelize 1.0.118 之行為(已安裝版本實讀)**:失敗一律 reject、不同步 throw;表名非可用檔名者整批 reject;外來文字經 `js-str.js` 跳脫;`directory` 為空字串時不寫檔。本套件之 `genModelsByDB` 不包裝其 promise;其同步 throw 只有 `invalid option` 與 `invalid option.<鍵>`(R40 之 9.)。
- **建構函式不改寫呼叫端 `opt`、各鍵讀一次**:舊寫法在 `opt` 上補鍵;`Object.freeze({})` 於 strict mode 拋 `TypeError`。新寫法 `optIn = opt; opt = {}` 後逐鍵經 `pickOpt` 讀一次;原始值之 `opt`(`5`、`'abc'`)須維持原 `TypeError`(舊寫法於賦值處拋),改寫後以 `optIn.url = undefined` 之賦值保留(否則 `5.url` 為 `undefined` 而靜默通過後續檢查)。存取器鍵之讀取次數與順序以計數存取器測(V11)。
- **對拍之設計要點**:新舊兩版寫到相同之相對輸出路徑(診斷輸出含路徑,路徑不同即全數不同);一般語料(英數、底線、中日韓文字、空白)逐位相同才可談「一般輸出不變」;刻意差異逐項列出而不是以「大致相同」帶過;工具先以「多寫一檔、少寫一檔、改一個數字」三種變異驗證判得出差異。
- **Write/Edit 之 `\uXXXX` 會被解碼**:含 U+2028/2029 之測試語料與跳脫字串改寫為 `\u{2028}`,寫入後 Grep 回驗字面值;否則檔內變成真正之行分隔字元,JS 解析不報錯、測試卻悄悄失去鑑別力。
- **AST 守門之夾具須含「守門應攔下」之案,且夾具本身不得違反守門規則**:夾具裡寫 `k += 1` 被守門(禁用 `+=`)攔下而假失敗,改 `k++`;每條規則各有一個違反之夾具,確認守門轉紅(F 系列)。
- **外審後補修兩處(2026-12-15)**:①`importModels` 以 `models[model.name] = model` 收集時,名為 `__proto__` 之模型檔會設定原型而不建鍵(`Object.values(models)` 少一筆、`models` 之原型被換成該模型);改以 `Object.defineProperty(models, name, { value, writable, enumerable, configurable })` 建自有鍵,測試覆蓋 js 與 json 兩路(原型未被換、自有鍵存在、`Object.values` 長度 1)。②`genModelsByTabs` 之欄位以描述物件 `{ type: … }` 給定,而 `type` 之值為不可讀者(已撤銷之 Proxy)時,原被當成「型別名無效」而拋 `invalid type` 詞彙,與「型別值直接給於欄位」之路徑(拋 `invalid tabs: must be a readable value`)不一致,且讓呼叫端誤以為是型別名寫錯;於 `normFields` 之描述物件分支對非字串之 `type` 值補做可讀性探針(`assertReadable`),不可讀即同步 throw 該固定詞彙(不建夾、不寫檔);字串不多讀。兩處皆先寫紅測試再改。
- **外審所列而未改碼者(查證後歸類)**:①`Symbol.toStringTag` 偽造之物件被 wsemi `isobj`/`isarr`/`isarr0`(依 `Object.prototype.toString` 之標籤)與舊 `Array.isArray`/`typeof` 判得不同——主控裁示改用 wsemi 判斷函數,故不改碼,於帳本 R31 與 README 已知限制註明;②wsemi `isFileName` 無長度檢查(253 字元之 js 表名、251 字元之 json 表名附副檔名後逾 Windows 單一名稱 255 上限,250 以內正常):屬 wsemi 範圍,列回饋不在本套件繞過;③`__proto__`/`constructor`/`prototype` 欄名於 Sequelize sync 階段被丟棄,屬 Sequelize/lodash 行為,本套件只保證檔案內容正確,列需裁示。
- **變異檢查暴露之測試盲點(首輪 66 個自訂變異,10 個預期被殺而存活)**:①**往返測試分不出「跳脫」與「原樣」**:把 `jsStr` 之正則範圍縮小(C1、雙向控制字元、U+2028/2029 不再跳脫),引號內原樣之該字元載入後值仍相同,所有往返測試照綠;須另釘文字層之寫法(逐碼元之預期跳脫寫法、檔內無原樣之須跳脫字元、成對代理與中文原樣、簡寫跳脫),並以範圍端點變異(上界少一、下界加一)驗其鑑別力。②**陣列 tabs 與輸出夾為連結**兩個分支無案(變異「鍵不轉字串」「不跟隨連結」皆存活):分支存在於程式、描述於規則,就要有案。③**縱深防禦之訊息於公開入口不可達**:`cvFind` 之 `number must be finite` 與 `value must be a string…` 二訊息,上游 wsemi `cvOrmFind` 已先以 `number is not finite`、`unsupported value type [<型別>]` 拒收,以行為案餵不進;只能以 AST 結構守門(掃 `err(…)` 第一引數),且須不分模板或串接——先前之守門只掃模板字串,字串串接為已知盲點(變異 `'…[' + v + ']'` 即落此盲點)。④**判斷「等價」前先查有無結構層之殺法**:`DataTypes[${jsStr(dt, '"')}]` 改拼接,行為等價(鍵取自已驗證之白名單),但同改動由結構守門殺死;兩個變異並列才完整。
- **自動抽樣變異之存活者先查「所選測試檔有無涵蓋該處之既有案」**:`--test-files` 為加速只選部分測試檔時,存活者常是「涵蓋它的測試不在所選之列」(本輪 20 個存活中 9 個如此:`delAll` 之 `group`/`having` 判斷在 `api-models`、DATEONLY 之 `_sanitize` 取得在 `unit-date-write`、`shadowPk` 在 `unit-pkown`、`logging` 承接在 `api-diaglog-gen`);先以 Grep 找涵蓋該處之測試檔,改選後以 `--rerun <前輸出夾> --ids …` 重跑,不要先補案。真缺口才補(`fdModels` 預設值無案;`PRAGMA key` 缺 `await` 因既有案令第一道 PRAGMA 即失敗而到不了第二道,補「第一道成功、第二道失敗」之案,並以 sqlite3 代替未安裝之 sqlcipher、替換 `Sequelize.prototype.query` 實跑)。
- **較廣測試檔之重跑每變異即一次全量**:32 檔基準約 5 分鐘,14 個變異逾 1 小時;被強制結束(`TaskStop`)後須 `mutcheck --restore <輸出夾>` 並以 journal 之 sha256 逐檔回驗 src。變異另會使測試寫出版控內之檔(`genModelsByDB` 之 `directory` 變 `undefined` 時上游改用預設 `./models`,寫入 `models/users.js`),每次跑完查 `git status` 並以 `git checkout -- <檔>` 還原;測試端宜令 `fdModels`/`option.fdModels` 一律指向 `test/_tmp/<案名>/`。
- **全套基準**:修前基準(HEAD 快照)10007 passing / 1280 pending / 0 failing;pending 之 1280 為既有之矩陣型案(名稱形如 `val:save:insert:key:EMOJI …`,同名各 6 筆),`quiet-run` 之紀錄尾端逐案列出;改前改後比對 passing 與 pending 兩數並逐筆對照名單(列出名單之雜湊後比較)。
- **sgud 檔過長**:本檔逾 90KB,依 `role-writer-for-sgud` §3 應整理(抽出舊經驗為 `experience_<年月日>.md`);本輪不屬範圍,未動,列於報告待辦。

## 第 1238 項(2026-12-15,字串字面值出口改接 wsemi `cvJsStr`/`cvJsKey`;R29 之第 1238 項段)

- **改接之三個差異點**:①wsemi 之 `cvJsStr`/`cvJsKey` 對非字串一律拋 `invalid v: must be a string`(自備版 `jsStr` 對非字串先 `String(v)`);②引號由第二參數之字串改為 `opt.quote`;③**`cvJsKey` 之預設引號為單引號**,本套件自備之 `jsKey` 為雙引號——漏給 `{ quote: '"' }` 時 `getJsFields` 之輸出全檔皆變(對拍之「`cvJsKey` 未明給雙引號」變異在磁碟模式 182 案、擷取模式 193,017 案轉紅)。
- **`isFileName` 對數字回 `true`**(`123`、`0`、`10n`),去掉 `chkOrmStr` 時不得連 `isstr` 一併去掉;測試 `unit-ismodelfilename` S3 斷言此前提,wsemi 日後改為回 `false` 時該案轉紅,屆時可移除 `isstr`。
- **`json5Text` 之 `RE_RAW` 仍須自備**:`JSON5.stringify` 輸出之字串不經 `cvJsStr`,DEL、C1、雙向控制字元、孤立代理仍原樣輸出,故以 `RE_RAW` 取出須跳脫者,其跳脫寫法再委由 `cvJsStr(c).slice(1, -1)`(去掉包夾之引號)取得;不另備跳脫表,使跳脫規則只有 wsemi 一個擁有者。`RE_RAW` 之範圍若少一端點(曾植入少 U+202E)對拍即紅。
- **對拍作法**:改前 `src/` 複製為可執行副本(須同帶 `node_modules`,以複製不以連結),同一批輸入分兩種模式比對:①磁碟模式(實際呼叫 `genModelsByTabs` 寫檔後逐檔雜湊,552 案);②擷取模式(以記憶體 fs 替身擷取各寫出之檔內容,394,392 案,涵蓋 U+0000–U+FFFF 全碼元於表名、欄名、型別名之各位置)。工具之鑑別力以多寫一檔、少寫一檔、改一個數字及三項針對 wsemi 接線之變異驗過,6 項皆抓到。
- **測試分工**:跳脫規則之逐碼元案(原 `unit-jsstr` T1–T5)改由 wsemi 之測試擁有;本套件只留接線案——四個呼叫點各自以含引號、反斜線、換行、U+2028、雙向控制字元、孤立代理、`__proto__` 之名稱產檔,經 `vm` 或 JSON5 求值後與原文逐字比對,另以 `json5Text` 單元案釘「跳脫寫法等於 `cvJsStr(c).slice(1, -1)`」。

## 第 1534 項(2026-12-24,`insert` 只略過主鍵已存在者、多筆全有全無;R32–R35,修訂 R7、R25、R29、R30)

- **`UniqueConstraintError` 不等於主鍵已存在**:sqlite 之唯一、`CHECK`、`NOT NULL`、觸發器於 sequelize 一律轉為此類別,文字固定為 `Validation error`,原因只在 `err.parent.message`。mssql 之 `CHECK` 則為 `DatabaseError`。兩方言之錯誤類別不同,測試須分開寫期望。
- **`err.fields` 不能用來判定撞了哪一欄**:主鍵與他欄同時重複時只列其中一個(實測列的是他欄);mssql 之鍵為約束名而非欄位名。要知道主鍵是否已存在,只能以主鍵查詢。
- **查詢要 `unscoped()` 且 `paranoid: false`**:scope 外與已軟刪除之列查不到,卻仍占用主鍵;漏掉任一個,原本會略過者變成整批 reject。
- **sqlite 之交易連線不在連線池內**:提交或回復失敗時 sequelize 只向連線池銷毀,連線留在 `connectionManager.connections[<交易 id>]` 而鎖不放開。症狀是「他方早已放開鎖,同一實例之寫入仍全部 `SQLITE_BUSY`」,直到關閉實例。改用交易之函數都要處理。
- **`setOwnKey` 是賦值**(只有 `__proto__` 用 `defineProperty`):只適合寫入自己建立之物件。目標可能帶唯讀、只有 getter 或有 setter 之原型者,維持 `Object.defineProperty`。
- **`instanceof` 也會拋錯**:值為已撤銷之 Proxy 時,`err instanceof X` 拋 `TypeError`。在 catch 區塊內判定錯誤類別須另包一層(`isErrOf`),否則原錯誤被取代。
- **埠號給字串時驅動以 `parseInt` 取值**:`'14x33'` 連到 14、`'1e3'` 連到 1,故驗過之後要轉成整數才交出去。
- **測試之實例不可混用**:同一個 `wo` 物件之不帶 `instance` 之呼叫會自行開關連線並把 `sequelize` 設為 `null`,先前 `init()` 所得之實例即作廢(`instance is closed`)。套組內之長駐實例須由另一個專屬物件持有。
- **`useStable: true` 之佇列是模組層共用**:同一行程內各 `wo` 物件之呼叫都排同一佇列,兩個物件之 `Promise.all` 並不會真正交錯。要測並行須給 `useStable: false`,且各物件只有一個進行中之呼叫。
- **真死結之測試以伺服器端狀態同步**:以 `sys.dm_exec_requests` 之 `blocking_session_id` 判定對方已在等候,再送出造成死結之語句,不用固定延時;測試帳號無檢視伺服器狀態之權限時該查詢只看得到自己,須由管理帳號查。他連線須設 `DEADLOCK_PRIORITY HIGH`,犧牲者才會固定為被測之一方;sequelize 之 mssql 語句皆經 `sp_executesql`,`SET` 之值於該批次返回時即還原,故 `SET` 要與造成死結之語句寫在同一次 `query` 內(分成兩次時無效,犧牲者不固定)。
- **測試之 `finally` 內回復交易之失敗不得蓋掉原錯誤**:被選為犧牲者之交易已由伺服器回復,再 `rollback()` 會拋一個沒有文字之錯誤,看不出原因。
- **死結重做另以不連線之替身案釘住次數**:容器案只能證明「會重做」,次數、只限自開之交易、只限 1205 三者以替身 md 計次,變異檢查才不必每次起容器。
- **變異檢查之「全殺」要看 `crash-only` 筆數**:執行中改了所選測試檔(包裝檔),其後每一項都是測試載入即失敗,工具一律記為被殺而離開碼仍為 0(261 項中 249 項為 `crash-only`)。該輪作廢重跑。`crash-only` 遠多於預期(變異本身就使模組載入失敗者只佔少數)時,先看基準指令現在還跑不跑得過。包裝檔改寫全域 `it` 時,略過以「只給標題、不給函式」表示,不可呼叫原 `it.skip`:它內部再呼叫全域之 `it`,成為無限遞迴。
- **連線空檔中斷之案(R18-1)於整機滿載時偶發紅**:sequelize 之連線池預設於閒置 10 秒後正常關閉連線;父行程經容器指令下 `KILL` 晚於此時,連線已正常關閉而無 `error` 事件,子行程之事件迴圈排空(離開碼 13,`Detected unsettled top-level await`)。改由情境檔把 `connectionManager.pool.idleTimeoutMillis` 調長;到期時刻於歸還連線時算定,須於第一次查詢之前設定。驗法:於 `KILL` 前延後 12 秒,改前之情境檔為紅而現行者為綠。
- **sequelize 之巢狀交易會同名,且會改寫上一層之名稱**:名稱為 `<最外層之 id>-sp-<上一層之 savepoints 個數>`,各層各自計數;每開一層或回復一層,上一層物件之 `name` 即改為該層之名稱,而資料庫回復時只回到最近一個同名者。要在呼叫端所給之交易上開 SAVEPOINT 時,逐一補位(開在最外層、補足個數)都會被下一種情形打破:hook 以 `options.transaction` 自開一層(`findOrCreate` 即是),就改掉了本套件所開者之名稱。根治之作法是傳給 sequelize 者一律為替身(`Object.create(交易)`,另給 `id`、`name`、`savepoints`),名稱與改名都落在替身上。並先查每一層之 `finished`,否則會繞過已結束之那一層而寫進外層。
- **以 `Object.create` 作替身時,逐一查哪些屬性會被寫入**:讀取沿原型而得,賦值則落在替身自己身上,本體不知情。`finished` 即是:hook 自行 `rollback()`,或 mysql、mariadb 之驅動層於死結時對 `options.transaction` 設定之,本體仍以為未結束,呼叫端其後之提交會送到已釋放之連線;須以存取器轉至本體。另一方向是替身之值被寫到共用物件:開子層時 `connection.uuid` 被改為替身之 `id`,須自行還原。
- **巢狀交易之正確與否以「換成單句寫入」為對照**:sequelize 自身之回復即有上述限制,拿理想之資料庫語意當期望會把它的限制算成本套件之錯。以同一操作序列,把被測之批次寫入換成同交易之單句寫入,兩者最後之資料相同才算對;窮舉深度 3、長度 6 即可找出手寫案想不到之組合。
- **sqlite3 連線第一次關閉失敗時,在它之前已排入之 `close` 會停住而不回呼**,直到對該連線有下一次操作;失敗之後才呼叫者照常回呼(實測)。未給回呼之 `close()` 失敗時以 `error` 事件送出,無人接收即為未捕捉例外。等待關閉者須同時接事件與回呼;且 sequelize 於 `commit()`、`rollback()` 之內就呼叫 `close()`,接收函數要在呼叫它們之前掛上,返回後才掛者,`afterCommit` 登記費時之函數時就來不及。重現:hook 內以交易之連線 `prepare` 而不 `finalize`。先失敗者若為有回呼之 `close`(關閉實例時 sequelize 所為),`error` 事件亦不會來,只能於等待期間對該連線定時呼叫 `wait` 推動佇列。等待關閉期間該連線在不在連線表,兩種作法各有錯處:先移除鍵者,其間關閉實例看不到它而回成功;原樣留著者,其間關閉實例對已關閉之連線再關一次而得 `SQLITE_MISUSE`。改放一個等本次結果之代替者才兩者皆對。
- **Windows 上關閉失敗之檔案不會自行放開**:陳述式事後 `finalize` 仍得 `EBUSY`,須再對該連線 `close` 一次才可刪除。測試之清理要照此順序。
- **「返回後連線已關閉」之測試要兩種並用**:連續 50 次立即刪檔只在成功路徑穩定轉紅,失敗路徑之連線多半已趕在返回前關閉,把等待拿掉仍可能全綠;另以替身令 `close` 之回呼延後一輪,斷言它排在返回之前,才是決定性的。
- **`row.id = 值` 於 `beforeCreate` 不會改寫主鍵**:sequelize 對已有值之主鍵忽略賦值。要造「主鍵被改寫」之情境須用 `setDataValue` 或欄位之 setter。
- **新版 Node 之 `url.parse` 不收 `sqlite::memory:`**:測試要用記憶體資料庫時以選項物件建構(`{ dialect: 'sqlite', storage: ':memory:' }`)。
- **守「查詢不執行 hook」要兩種 hook**:`beforeFind` 加條件者表現為查不到,`afterFind` 讀未查之欄者表現為拋錯,兩者之修前結果不同,只測一種看不出另一種。
- **「替身照常可用」不可由一個函數類推到其他函數**:同樣給 `option.transaction`,單筆寫入之 hook 所得為所給交易之替身,多筆 `insert` 與 `insertBulk` 之 hook 所得則為 SAVEPOINT 之替身,`afterCommit` 之時點、`commit`、`rollback` 之範圍、自訂屬性之讀取皆不同。寫文件前以「函數 × 用法 × 呼叫端其後提交或回復」逐格實跑,再依結果下筆。
- **初始化中途失敗者,先前已開之連線沒有人關**:加密 sqlite 於第一道 `PRAGMA` 即開啟連線,設定密鑰失敗而只拋錯時,檔案於行程結束前不能刪除(`EPERM`)。須於 `catch` 內先關閉再拋出原錯誤;共用之實例變數隨後還原為先前所持有者,否則呼叫端先前以 `init()` 取得之實例即關不掉(其 `close` 關的是該變數所指者)。測試令第一道敘述真的開檔,才驗得到檔案可否刪除。
- **初始化須等待者,全程以區域變數操作所建之物**:等待期間共用變數可能已被同時進行之另一次呼叫換掉或設為 `null`,以共用變數執行後續步驟即操作到他人之實例,失敗時亦關錯對象。還原共用變數只於其仍指向自己時為之,且所還原者若亦已失敗須續往前取。「已初始化」之旗標於成功返回後才設,否則呼叫端之 `finally` 會關閉不屬於自己之實例。測試以換掉 `Sequelize.prototype.query` 之閘門定出兩次呼叫之先後,不以固定延時。
- **測試「另一份 sequelize 所建之交易」**:換掉 CommonJS 之模組快取再載入一次即得類別不同之另一份,不必另裝;但方言之檔於 `new Sequelize()` 時才載入,建構實例亦須於換上期間執行,否則兩份混用而交易開不成(`test/tools/foreignSequelize.mjs`)。
- **關閉實例失敗後緊接著再關一次可能得 `SQLITE_MISUSE`**:sequelize 以 `Promise.all` 同時關閉連線表內各連線,其一失敗即先行 reject,其餘可能尚在關閉中;測試須等共用之連線之 `close` 事件後再關第二次。
- **自登記表移除鍵不等於釋放資源**:sqlite 交易之連線只列於 sequelize 之連線表,關閉實例時只關表內所列者。為免重複關閉而移除鍵時,該連線若仍開啟(提交得 `SQLITE_BUSY` 而失敗),即成為無人能關之連線,他連線之寫入從此全為 `SQLITE_BUSY`。分辨依 `connection.uuid`:提交失敗後 sequelize 清為 `undefined`,尚在進行者仍有值,不得關閉。測試只查連線表會全綠,須驗連線之 `open`、他連線寫得進、檔案刪得掉。
- **快速造出真實之提交失敗**:由另一條連線於交易內讀取而持有讀取鎖,再對提交者之連線設 `configure('busyTimeout', 1)` 並令 `sequelize.options.retry = { max: 1 }`;不設者每次約等 5.6 秒。把 `busyTimeout` 設大而延後放開讀取鎖,即得「提交尚在進行」之狀態。
- **sequelize 6 之 `beforeInit` 掛鉤拋錯不使建構失敗**:`Sequelize.runHooks` 為 `async`,所拋者成為未處理之拒絕而建構照常進行。測試要取得建構之值並於載入驅動之前停下者(如未安裝驅動之方言),於該段期間換掉 `Sequelize.runHooks` 本身。
- **解碼網址之帳密後,遮罩須同時列兩種形式**:驅動之錯誤帶解碼後之值,網址本身帶編碼者,只列其一即外帶另一種;帳號與密碼須依索引成對,`帳號:密碼` 之組合才正確。
- **測試中等候「某語句正被鎖擋住」者,以長駐連線查伺服器端狀態,不以 `docker exec` 起 `sqlcmd`**:整機滿載時後者一次可逾 15 秒(實測最久 28 秒),而被等候之語句以 15 秒為限(`tedious` 預設),查得時已到期,其後即永遠等不到而拖到案之時限。另以 `Promise.race` 併入被測之呼叫:它先結束者即以其結果失敗,原因直接可見。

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
