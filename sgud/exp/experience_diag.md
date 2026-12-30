# 累積經驗:診斷輸出與遮罩(2026-10-28 至 2026-10-31)

本檔由 `experience_20261109.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `experience.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

## reladb-run01(2026-10-28,診斷輸出之單一出口 R17;Gitea issue #12 同型;產物 `tmp/reladb-run01/` 已清除,證據在 `主控任務夾 20261028054319 之 agent-out/reladb-run01-evidence/`)

- **盤點站點要連「sequelize 之 `logging` 選項」一起看**:`opt.logging = (opt.logging === true)` 傳給 sequelize 後,sequelize 以 `console.log` 輸出 SQL 全文(另有 SEQUELIZE0002 deprecation 警告);實測(sqlite)`SELECT/DELETE` 之 where 值為**內嵌**(含主鍵與欄位值),`INSERT/UPDATE` 為 `$n` 綁定不含值(`logQueryParameters` 預設 false)。傳函數給 `logging` 時,sequelize 以 `(sql, 查詢選項)` 呼叫,**第二引數含綁定參數值,不可取用**;傳 `true` 且 `benchmark` 為真時另有行為。
- **console 站點與錯誤文字之來源**:`emitChange`/`emitError` 之 catch 印的是**使用端訂閱函數拋的錯誤**(訊息常含資料);`initSequelize` 之 `console.log(r)` 印 model 檔載入錯誤(含絕對路徑)或驅動連線錯誤(含主機、登入名)。`genModelsByTabs.mjs` 之 TEXT 主鍵提示原不可達(`o.type` 恆為 `DataTypes.xxx`,與 `'TEXT'` 比對恆假;第 1204 項已修,現主鍵 `TEXT` 改 `STRING` 並提示,見 R29——是帳本之預期功能未生效,不是死碼)。
- **dist 打包不可引用 Node 內建模組**:`toolg/gDistRollup.mjs` 之 `external` 只列 fs/path/module,故 `getDiag.mjs` 不 import `util`(不能用 `util.types.isProxy/isNativeError`);改用 `instanceof Error`、描述子與自身內建 getter 比對。
- **不要用 `Object.prototype.toString.call(e)` 判 Error**:會執行 `Symbol.toStringTag` getter(使用端程式);`e.stack` 於 Node 24 為自有內建存取器,只在 `d.get === STACK_GETTER`(同 realm 新建 Error 之描述子 getter)時讀取;`instanceof Error` 不執行 getter。
- **遮罩拷貝不可沿用原型**:`Object.create(Object.getPrototypeOf(v))` 之副本會帶出繼承屬性,且繼承之 `util.inspect.custom` 於 `console.log` 格式化時執行並可印出未遮罩資料(外審 F8);副本一律普通物件/內建 `Error`(`name` 取原型鏈上之資料屬性)。
- **遮罩順序與細節(外審逐條實證)**:先辨識 `PRAGMA key` 語法再取代已知秘密(帳密恰為 `key` 時,先取代會破壞語法);`scheme://帳密@` 之帳密含 `@` 取至最後一個 `@`;屬性鍵與 Symbol 描述亦可含憑證;數字密碼在 `parameters`/`errCode` 為數值型別(只比字串會漏);帳號單獨遮罩須至少 3 字元(單元測試實測 `u` 會把 `users` 變 `***sers`、`count` 變 `co***nt`);`sqlite://:` 無帳密仍列為秘密(外審認定連線字串一律不得出現)。
- **回傳契約測試要有固定預期值**:同一份程式之各設定互比會把「所有設定共同之回歸」當成相等(外審 F13,變異 `nDeleted + 999` 存活);改為以**修改前 git HEAD** 程式跑同一情境產生 golden(`test/tools/diagGolden.json`)。產生法:複製 `src`/`models`,用 `git show HEAD:<檔>` 覆蓋被改之兩檔、刪 `getDiag.mjs`,以 `test/tools/diagScenario.mjs` 執行(腳本隨 `./tmp/` 清除,作法即本條)。
- **既有測試以 console 擷取偵測 SQL 時**:`test/api-find-whitelist.mjs:155` 用 `logging:true` 且斷言輸出含 `Executing`;R17 後需加 `logDetail:true`(此為唯一被動修改之既有測試)。
- **mssql 巢狀大條件案偶發逾時(15s)**:全套首輪 `巢狀 × 清單長度: $and 32層 × 每層99項`、`$and 4層 × 每層999項` 兩案逾時;未改碼第 2、3 輪全過,但這兩案在通過時仍耗 13.1~20.5 s(一案含 select 與 delAll 兩個請求,單請求逾時 15 s,sqlite 同案僅 1.4~4.9 s),本就貼近臨界,機器負載(全套 parallel、其他套件並行任務)一高即偶發逾時(推測,未證實根除;3 輪中 1 輪出現)。與診斷輸出無關。
- **mssql 連線空檔中斷案 `R18-3` 偶發紅(2026-12-15,第 1204 項之全套第 3 輪)**:`test/api-connerr.mjs` 之 `after1應成功(重新取得連線)` 得 `socket hang up`(後端 `KILL` 連線後,第一個操作取到被終止之連線),同一份程式其餘 5 輪全綠;單獨重跑 R18 組(`api-mssql.test.mjs --grep R18`,5 案)於現行碼與修前基準複本各 2 次皆綠(20–31 s),無法重現。與巢狀大條件逾時同屬「真容器上之時序敏感案,全套負載下偶發」;**遇此紅先單獨重跑該組並與修前基準複本對照,再整套重跑**,不要先改碼。「連續 3 輪全綠」之判準遇此類偶發紅時,於紅輪之後追加輪次補足連續,並於報告列出全部輪次(含紅輪),不隱瞞、不重算。歸因「重連時序」為推論,未驗證。
- **外審派工事實**:terra(`gpt-6.1-terra`/`model_reasoning_effort="max"`/`workspace-write`,cwd = 審查包夾,`work/` 放倉庫副本、`base/` 放 HEAD 之兩檔、`out/` 放產出)約 15 分完成 20 條(審查者自評高 5、中 15;我核對後皆屬實或部分屬實,其中 F4 之百分比解碼半條為誤報〔本套件不解碼 `opt.url`〕、F17 為範圍外之 sequelize 固定警告,採納修正 16 條);先做讀寫探測(以 `rg` 讀中文檔第 1 行並寫檔)通過再正式派;其強項是以獨立探測腳本證實遮罩漏洞(PRAGMA 順序、鍵名、繼承屬性、`toStringTag` getter、未捕獲例外之 stderr)與 5 個存活變異。**提示詞以功能正確性措辭、明寫探測限在 `work/` 或自建夾具**,未遇內容審查。
- **變異腳本之錨點**:CRLF 檔(`WOrmReladb.mjs`)之多行錨點須把 `\n` 換成 `\r\n`;相同縮排之重複行(`nDeleted: nDel,` 出現 2 次)要加前導換行區別;改過原碼後,舊錨點會「出現 0 次」被略過,**須檢查「未套用」數為 0**,否則以為全殺實為沒施加。

## reladb-run02(2026-10-28,`throwUrlErr` 不回顯帳密 R17-6;證據在 `主控任務夾 20261028054319 之 agent-out/reladb-run02-evidence/`)

- **`opt.url` 的解析語意決定可回顯什麼**:`split(opt.url, '://')` 取第 0、1 段(第二個 `://` 之後被丟棄);`split(u, '@')` 取**第一個** `@` 前為帳密、第二段為 host(多個 `@` 時第二段被當 host);無 `@` 時整段(如 `host:1433`)被當成 `帳號:密碼`,host 為空。故例外回顯不能照「解析結果」挑欄位(無 `@` 時 host:port 其實是帳密),要用獨立的純函數 `maskUrl` 依字面結構遮罩:最後一個 `@` 之前一律 `***`。
- **7 個呼叫點用「探測腳本」先確認每個測試 URL 真的落在宣告的呼叫點**(`tmp/reladb-run02/sites.mjs`,證據目錄 `sites-probe.mjs`):如 `mssql://host:1433` 落在 `invalid host`(不是 `invalid username or password`),`user:pass@host`(無 `://`)落在 `invalid dialect`(因 dialect 取整串),`://u:p@h` 落在 `no dialect`。測試表若憑直覺標呼叫點會標錯。
- **建構階段沒有 `diag`/`getSecrets`**:`throwUrlErr` 在 `diag` 建立之前呼叫(帳密尚未解析),所以遮罩函式必須是不依賴物件的純函數(`maskUrl`),不能用 `maskText(…, getSecrets(…))`。
- **主機段要用樣式白名單而非「@ 之後原樣照回」**:反向筆誤 `host:port@user:pass` 時 `@` 之後是帳密;`^(?:host|[IPv6])?(?::\d{0,5})?$` 擋掉非數字密碼,但 ≤5 位純數字密碼仍合 `主機:port` 樣式而被回顯(已文件化,待裁示是否連 host 也不回顯)。
- **未捕獲例外的 stderr 要用子行程實測**:`test/tools/urlerrWorker.mjs` 以 `execFile(process.execPath, …, { windowsHide: true })` 建構且不捕獲,斷言 stderr 含新訊息、不含帳密標記;只測 `try/catch` 取得的 `err.message` 不能證明 Node 實際印出的內容(堆疊首行含訊息)。
- **清理 `./tmp/` 前先以 lstat 遞迴列連結**(不跟進):`readdirSync(withFileTypes)` + `lstatSync().isSymbolicLink()`(Windows 連接點亦回 true),遇連結只記錄不下探;列出結果見報告。刪除用 `rm -rf`(對連結本身刪除、不跟進)前須確認無連結,或先以 `cmd //c rmdir` 拆連結並回驗目標。

## reladb-run03(2026-10-28,`genModelsByDB` 診斷輸出接上單一出口 R17-7;w-auto-sequelize 1.0.51;證據在 `主控任務夾 20261028054319 之 agent-out/reladb-run03-evidence/`)

- **只升依賴不改碼並不會讓建構設定生效**:w-auto-sequelize 1.0.51 預設 `logging:false`、無 console,所以升版後 `genModelsByDB` 的預設輸出已靜默(「預設無輸出」案修前也是綠,屬回歸守則);但建構時的 `logging`/`logDetail`/`funLog` 完全不被承接(探測:建構 `logging:true` 無任何輸出)、失敗摘要沒有 `genModelsByDB ` 前綴、`opt.url` 不遮罩。修前紅的是「承接」「前綴」「遮罩 opt.url」這幾類案,不是「預設靜默」。
- **`genModelsByDB` 的 `directory`/`database`**:2026-12-15 前取建構時的 `opt.fdModels`/`opt.db`(`option.fdModels`/`option.db` 被無條件蓋掉);第 1204 項(RD5)起 `option.db`、`option.fdModels` 為非空字串者優先,型別不符或未給者沿用建構時之值(R30)。測試若建構時 `fdModels: './models'` 而未給 `option.fdModels`,仍會把產出之 model 檔寫回專案 `models/`、覆寫版控中的檔;測試一律把建構時 `fdModels` 或 `option.fdModels` 指到 `test/_tmp/<案名>/` 內夾。
- **w-auto-sequelize 的 `funLog` 只要給了函數,其 `logDetail` 就不被使用**(`getDiag` 在 `funLog !== null` 時先 return):故 `genModelsByDB` 的 `logDetail` 實際生效處是本套件 `diagCall`(以合併後的 `optLogCall` 建立),傳給 w-auto-sequelize 的 `logDetail` 只是語意一致(變異 W13 預期為等價存活)。
- **單次覆寫要能分辨「未給」與「給 false」**:`getOptLog` 回傳預設值(`logDetail:false`),無法分辨,所以另寫 `mergeOptLog(base, opt)`:型別正確才覆寫,型別錯誤沿用 base(不放寬也不關閉)。`funLog` 無法於單次呼叫改回無(`null` 視同未給),README 已寫。
- **兩層 `cpMask` 的顯示差異**:w-auto-sequelize 的錯誤副本保留建構子名稱(`ConnectionError [SequelizeConnectionError]`),本套件 `cpMask` 再複製一次後變成 `Error [SequelizeConnectionError]`;訊息、堆疊、`parent`/`original` 欄位內容不變。測試用 `/SQLITE_CANTOPEN: unable to open database file/` 判斷,不比類別前綴。
- **外鍵查詢失敗的注入法**:`import Sequelize from 'sequelize'`(與 w-auto-sequelize 同一份模組實例,`node_modules/w-auto-sequelize/node_modules` 不存在),暫換 `Sequelize.prototype.query`,遇 `foreign_key_list` 回 reject(帶 `code:'SQLITE_ERROR'` 與夾帶憑證的訊息),`finally` 還原;建表清單失敗則把 `storage` 指到資料夾(真實 `SQLITE_CANTOPEN`)。
- **`npm i <套件>@<版本>` 會在 `package.json` 檔尾補換行**(原檔無結尾換行),`git diff package.json` 多出 `\ No newline at end of file` 差異:裝完用 Edit 去掉,只留 `w-auto-sequelize` 版本號一行與 lock 的版本欄位。
- **測試鎖被他套件長時間占用時**:`quiet-run --lock` 會排隊(最多 3 小時),排隊期間指令尚未讀 `src/`,故不能同時改 src;做法是把修前 `src/` 與新測試複製到 `./tmp/<輪>/pre/`(inside repo,`node_modules` 向上解析仍可用),用一支腳本在**一次取鎖內**依序跑「修前快照(紅)」與「現行(綠)」。
- **殘留警示**:`import * as G from '../src/getDiag.mjs'` 取命名空間可讓「修前不存在的新匯出」的測試個別失敗(TypeError)而非整檔 import 失敗,修前紅的統計才有意義。

## reladb2(2026-10-31,api-diaglog R17-1 註解去除之盲點 R17-9;只動測試與文件;探測與變異腳本在 `./tmp/reladb2/` 結案時清除,證據在 `主控任務夾 20261031112322 之 agent-out/reladb2-evidence/`)

- **盲區要量,不要憑印象**:以兩種正則各自把註解換成空白,比對「程式碼行在其一為空白、在另一不為空白」之行,得被誤吃者為第 162–256 行共 68 行程式碼(誤配區塊為第 161 行行註解之 `/*` 至第 268 行 JSDoc 之 `*/`);原報告寫「約 161–259」係上一輪新增 R20 區塊前之估計,數字隨 src 改動漂移。腳本 `hidden.mjs`(列出每一被誤吃之行)。
- **變異驗證之設計**:①必含「可見區段」對照位置(CTRL):修前亦須被擊殺,證明偵測機制本身可用;只植隱形位置而全數存活,分不出「測試盲」與「測試根本偵測不到」。②**擊殺以『R17-1 之標題出現在 failing 段』判定,不用整檔離開碼**:修前於隱形位置植入 `console.log(1)`,整檔仍紅 2 案(實測為 `genModelsByTabs` 之兩案:〈檔案路徑預設不輸出…〉與〈寫檔失敗: 預設只列錯誤類別與代碼…〉,它們捕捉 console 輸出,被建構時多出之 `1` 打破;屬附帶擊殺,與 R17-1 無關),若以離開碼判定會把修前誤判為擊殺。③基準(未變異)非全綠即中止(上一輪無基準之變異曾誤判)。④植入點取「函數本體內縮排固定之陳述式之前」並以錨點整行比對恰 1 處,避免植在樣板字串或物件字面值內造成語法錯誤之假擊殺。
- **canary**(R17-1 內):去註解後之 `WOrmReladb.mjs` 須仍含 `let throwUrlErr = (msg) =>` 與 `let diag = getDiag(optLog, cfg)`(皆位於舊盲區內);把正則改回不限位置者即以「掃描已失明」紅(測試端變異實測)。代價是此二片段被重構改名時須更新;較通用之做法(逐檔核對去註解前後行數)未採——複雜度高於本題之價值。
- **為何修掃描端而非 src 端**:盲區之觸發條件是 src 之行註解含 `/*`(此處為遮罩說明之 `<scheme>://***`);任何遮罩樣式說明(`://***`、`*/*`)都可能再現,故掃描端必須行首錨定,不能要求 src 不寫。
- **整批同型盤點之結果**:Grep `[\s\S]*?\*\/` 於 `test/` 得 4 處程式碼,僅 `api-diaglog` 一處不限位置;`unit-diaglog` 本即行首錨定,其餘兩處為前一輪新改/新增。`unit-diaglog` 其餘對 `WOrmReladb.mjs` 之 `readFileSync` 為原文 `indexOf`/正則比對,不去註解,無此問題(其風險方向相反:註解文字可能湊出匹配,但其標的字串皆為程式碼專有)。

## mig-reladb(2026-10-29,遷移至 wsemi 共用診斷模組 R17-8;排程第 161 項第 2 波;腳本與輸出之證據在 `主控任務夾 20261029002013 之 agent-out/mig-reladb-evidence/`)

- **固定詞彙與外來值同一個 catch**:七函數之整批 catch 同時攔得本套件之檢核錯誤(`invalid find`、`invalid data`、`instance is closed`、`can not import model`)與後端錯誤,依內容判斷會誤分(後端訊息也可能以 invalid 開頭);改以**來源登記**:`src/ownErr.mjs` 之 WeakSet(`ownErr` 產生、`markOwnErr` 登記既有物件),字串之 `si.err` 以身分比對。wsemi `cvOrmFind` 之 catch 一律重建 `invalid find: <固定原因>`(實讀其原始碼),故可整批登記;本套件其他會進 catch 之 `new Error` 都要換 `ownErr`,`unit-diaglog` 以「`throw new Error(` 只剩建構期 2 處」鎖住。
- **驗固定詞彙原樣的方式**:以密碼恰為訊息子字串建實例(`invalid`、`import`、`closed`,皆 ≥4 字元才進 reject 清單),並在同一實例上放一個含該字的外來錯誤作對照(仍被遮),才能證明原樣是分流所致而非遮罩沒作用。
- **外來錯誤之注入**:sqlite 測試用 model 檔之 hook(`beforeFind`、`beforeCreate`、`beforeBulkCreate`、`beforeBulkDestroy`)經 `globalThis.__wormWire` 拋出任意值——hook 於取連線前執行,不留 sqlite 檔案控制代碼;save/del 要觸發整批 reject 須拋 `Sequelize.ConnectionError`(`isBatchLevelError`),其他錯誤會變逐筆 err。`initSequelize` 之加密設定路徑:sqlcipher 未安裝,以 `Module._resolveFilename` 把 `@journeyapps/sqlcipher` 暫解析為 sqlite3,並在 `Sequelize.prototype.query` 層讓 `PRAGMA` 失敗(不開連線);`closeSequelize` 以先呼叫原 `close` 再拋錯之方式注入,避免檔案鎖使 `after` 刪不掉 `test/_tmp`。
- **wsemi 之動態秘密**:`maskDiagCopy`/`maskDiagErr` 把錯誤自帶之 `path` 併入該次細節清單,故 `genModelsByTabs` 寫檔失敗之 `logDetail` 輸出不再見到檔名(`open '***'`);舊測試斷言「logDetail 還原路徑」者須改。
