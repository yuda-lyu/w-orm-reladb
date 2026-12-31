# 規則帳本

本檔為套件設計與開發階段之規則帳本,為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.

- 規格來源:w-orm-lmdb 之 `w-orm系列套件統一規格.md`(下稱「規格:N」為其第 N 行)、主控裁示 `主控任務夾 20261014065047 之 review/run01-複審.md`(Q1–Q11)、審計回應 `agent-out/run01-審計回應.md`、外審 `tmp/review03/<opus|sol|deepseek>/findings.md`、`tmp/review05`、`tmp/review06`、`tmp/review07/<opus|sol|muse>/report.md`(採納者已併入下列規則,來源以〔外審代號 F#〕或〔run04 opus/sol/muse 編號〕標示)。
- 全部測試:`npm test`(`mocha --parallel "test/*.test.mjs" --timeout 180000`;mssql 由 `test/api-mssql.test.mjs` 自建容器,需 docker daemon)。單檔:`npx mocha test/<檔> --timeout 180000`。
- 第 33 項批 1(2026-10-19,wsemi ^1.9.20 之 `cvOrmFind` 接線):條件改為系列白名單,**R2、R3、R5、R6 之下列舊敘述已被 R11 取代**(以各節開頭之「第 33 項批 1」標註與 R11、〈破壞性變更紀錄(第 33 項批 1)〉為準,舊敘述僅留作 R4 欄名/型別檢核之背景):Symbol/`Op` 全集、`$not $nor $regex $options $exists`、RegExp 值、陣列值即 `$in`、`$in/$nin` 含 null、空 `$nin`、非物件 find 視為 `{}`。
- 測試檔與規則之對應:`test/api-find-whitelist.mjs`(R11;sqlite 與 mssql 共用,由 `api-sqlite.test.mjs`、`api-mssql.test.mjs` 引入,逐案執行 wsemi 之契約案例表 `_cvOrmFindCases.mjs` 對公開 `select`/`delAll`,另含 reladb 專屬斷言)、`test/unit-cvfind.test.mjs`(R1–R6 與 R8 `normPk` 之純函數,不連線;「審計02」組為欄位引用不變式、欄名解析〔嚴格鍵、不安全欄名、撞名、VIRTUAL〕、DATE 年份與轉 `Date`、`ctx.dateNoTz`;「最終審(run05)」組為空/`$..$`/非字串之 field、共用一欄、attrs 形狀、原生 Symbol 全集與 between、`$regex`+`i` 之 `*`)、`test/api-suite.mjs` 之 `find` 段、`dateNoTz` 段、`欄名別名與撞名` 段、`欄名邊界` 段與 `pk type` 段(sqlite 與 mssql 共用,R1–R8)、`test/api-models.test.mjs`(sqlite,R1 之 scope、R8 之 BIGINT、R9)、`test/api-dist.test.mjs`(sqlite,R10 之發布產物)、`test/api-init.test.mjs`(R7 之 initSequelize 例外,不連線)、`test/api-date-write.mjs`(R12;sqlite 與 mssql 共用,由 `api-sqlite.test.mjs`、`api-mssql.test.mjs` 引入,model `models/tdate.js`)、`test/unit-date-write.test.mjs`(R12 之 `inDateRange`/`genDateChecker` 純函數,不連線;輔助 `test/tools/withTz.mjs`)、`test/unit-datecal.test.mjs`(R26 之曆法判定、R27 之日期字串合法性、R28 之 `'local'` 主機時區換算;不連線,輔助 `test/tools/dateTzRunner.mjs`)、`test/api-wellformed.mjs`(R13;sqlite 與 mssql 共用,由 `api-sqlite.test.mjs`、`api-mssql.test.mjs` 引入,model `models/twf.js`,逐案執行 wsemi 之 `_cvOrmStrCases`)、`test/unit-wellformed.test.mjs`(R13 之 `normPk`/`chkPkWf`/`chkWf` 純函數、建構 `opt` 與接線掃描,不連線)、`test/unit-float.test.mjs`(R14;`toFloating` 1460 格輸入空間表、`dateNoTz:'floating'` 之值域/語意/契約①,不連線;輔助 `test/tools/floatTools.mjs`、`test/tools/withTz.mjs`)、`test/api-float.mjs`(R14;sqlite 與 mssql 共用,model `models/tfloat.js`:12 時區矩陣、哨兵、契約①②④)、`test/api-lower-cases.mjs`(R15;sqlite 與 mssql 共用,model `models/tlower.js`,逐案執行 wsemi 之 `_lowerFindCases` 85 案)、`test/api-scope.mjs`(R16;sqlite 與 mssql 共用,於 `test/_tmp/api-scope-<label>/` 動態產生 5 種 defaultScope 之 model)、`test/unit-diaglog.test.mjs`(R17;`src/getDiag.mjs` 純函數,不連線)、`test/api-diaglog.test.mjs`(R17;sqlite,於 `test/_tmp/api-diaglog/` 自建 storage 與壞 model,測後自刪)。

## 分冊索引

2026-12-24 起依類型分冊,2026-12-30 續拆(只搬移,節號、標題與內容不變)。他處所引之「帳本 R<編號>」或舊檔名 `CLAUDE_rulebook.md` 之條號,依下表找到所在之檔。新增規則時,編號續用、寫入所屬分冊,並於本表加一列。各規則之盤點指令與站點全集寫於該規則之內。

| 檔 | 內容 |
|---|---|
| `rulebook.md`(本檔) | 總說明、分冊索引、已知限制 |
| `rulebook_find.md` | 條件(find)之單一擁有者、鍵與運算子、NULL、入口檢核(R1～R3、R5、R6、R11);`_lowerFindCases` 契約表(R15);mssql 大量同欄 `<>` 之編譯成本(R24);深引用者之接線契約、支援範圍、`delAll` 與 find 之頂層語意、系列條件白名單 |
| `rulebook_find_value.md` | 值檢核、型別不符之值不交 sequelize、欄名解析(嚴格鍵)、`ctx.dateNoTz`(R4) |
| `rulebook_date.md` | 無時區浮動時間 `floating` 與 `toFloating`(R14);曆法判定單一出處(R26);日期字串之日期與時分秒須合法(R27);`dateNoTz: 'local'` 之主機時區換算(R28) |
| `rulebook_write.md` | 寫入側 DATE 範圍檢核(R12);defaultScope 與傳入 where 之合併(R16);多筆 `insert`、`insertBulk` 全有全無與死結重做(R33);寫入完成後之關閉失敗(R34);`change` 事件之複本(R35) |
| `rulebook_pk.md` | 主鍵值之正規化與型別(R8);「給了而非字串或有限數字」即拒絕(R22);只認自有可列舉之屬性(R25);`insert` 之「主鍵已存在」只以主鍵查詢為準(R32) |
| `rulebook_str.md` | 主鍵、寫入資料、`opt` 之字串良構(R13) |
| `rulebook_readable.md` | 不可讀之輸入依原失敗通道拒絕(wsemi `chkReadable`)(R23) |
| `rulebook_row.md` | 一批之列、`[{}]`、沒有資料、同批同主鍵(R37);值為 `undefined` 之欄、`save` 之內容相同與欄之取代(R38);`BLOB` 欄之位元組值與 `Blob`(R39) |
| `rulebook_model.md` | model 檔、發布產物與建構設定 |
| `rulebook_conn.md` | 儲存位置與連線設定:`opt.storage` 之拒收(R20)、mssql 預設加密(R21)、`opt.url` 帳密之編碼(R36)、決定儲存位置之設定給了而無效者拒絕(R40)、每次初始化各自持有實例(R43) |
| `rulebook_limit.md` | 等待資料庫之各步之上限:`opt.connectTimeoutMs`、`opt.queryTimeoutMs`,逾時之錯誤與可否重送(R49) |
| `rulebook_errmsg.md` | 錯誤管道、關閉守門、取訊息與逐筆 `err`(R7);連線於空檔被中斷(R18);sqlite 之 storage 無法開啟(R19);診斷與錯誤詞彙之收斂(R31);連線或認證失敗者不留開啟之連線(R47) |
| `rulebook_diag.md` | 診斷輸出之單一出口與預設安全、`logDetail`、`funLog`、SQL 紀錄、`throwUrlErr`、`genModelsByDB`(R17、R17-1～R17-7) |
| `rulebook_diag_wsemi.md` | 遮罩、摘要與出口之現行實作:改用 wsemi `getDiag`、`getDiagSecrets` 之宣告、處置判準與站點全集(R17-8);原始碼掃描之註解去除方式(R17-9) |
| `rulebook_evt.md` | 事件、呼叫當下之快照與資料之複製 |
| `rulebook_breaking.md` | 破壞性變更紀錄:2026-12-24 起 |
| `rulebook_breaking_20261215.md` | 破壞性變更紀錄:2026-11-09 至 2026-12-15(td01、第 557、569、846、866、1204 項) |
| `rulebook_breaking_20261031.md` | 破壞性變更紀錄:2026-10-16 至 2026-10-31(run03、審計02 與 run04、第 33、66、78、87、94、208、210、213 項) |

| 條號 | 主題 | 分冊 |
|---|---|---|
| R1 | 條件(find)之單一擁有者與共用 | `rulebook_find.md` |
| R2 | 鍵之迭代、辨識與建構 | `rulebook_find.md` |
| R3 | 運算子白名單與恆真恆假 | `rulebook_find.md` |
| R4 | 值檢核;欄名解析(嚴格鍵);`ctx.dateNoTz` | `rulebook_find_value.md` |
| R5 | `$in`/`$nin` 與 NULL | `rulebook_find.md` |
| R6 | `$regex`(已移除) | `rulebook_find.md` |
| R7 | 錯誤管道、關閉守門、取訊息與逐筆 `err` | `rulebook_errmsg.md` |
| R8 | 主鍵值之正規化與型別 | `rulebook_pk.md` |
| R9 | model 檔之載入(`importModels`) | `rulebook_model.md` |
| R10 | 發布產物(dist)之可用性 | `rulebook_model.md` |
| R11 | 條件之入口檢核:系列白名單 | `rulebook_find.md` |
| R12 | 寫入側 DATE 範圍檢核 | `rulebook_write.md` |
| R13 | 字串良構 | `rulebook_str.md` |
| R14 | 無時區浮動時間(`floating`、`toFloating`) | `rulebook_date.md` |
| R15 | `_lowerFindCases` 契約表 | `rulebook_find.md` |
| R16 | defaultScope 與傳入 where 之合併 | `rulebook_write.md` |
| R17 | 診斷輸出之單一出口與預設安全(標籤、遮罩) | `rulebook_diag.md`;R17-8、R17-9 在 `rulebook_diag_wsemi.md` |
| R18 | 連線於空檔被中斷不使行程終止 | `rulebook_errmsg.md` |
| R19 | sqlite 之 storage 無法開啟時各函數須 settle | `rulebook_errmsg.md` |
| R20 | sqlite 之 `opt.storage` 之拒收 | `rulebook_conn.md` |
| R21 | mssql 連線預設加密 | `rulebook_conn.md` |
| R22 | 主鍵「給了而非字串或有限數字」即拒絕 | `rulebook_pk.md` |
| R23 | 讀取即拋錯之輸入依原失敗通道拒絕 | `rulebook_readable.md` |
| R24 | mssql 編譯大量同欄 `<>` 條件之成本 | `rulebook_find.md` |
| R25 | 主鍵與寫入欄位只認自有可列舉之屬性 | `rulebook_pk.md` |
| R26 | 日期之曆法判定單一出處 | `rulebook_date.md` |
| R27 | 日期字串之日期與時分秒須合法 | `rulebook_date.md` |
| R28 | `dateNoTz: 'local'` 之主機時區換算 | `rulebook_date.md` |
| R29 | 模型檔外來文字之單一出口;型別名與表名先驗證 | `rulebook_model.md` |
| R30 | 建構 opt 只讀不寫;埠號、`modelType`、`autoInsert` 之無效值 | `rulebook_model.md` |
| R31 | 診斷與錯誤詞彙之收斂 | `rulebook_errmsg.md` |
| R32 | `insert` 之「主鍵已存在」只以主鍵查詢為準 | `rulebook_pk.md` |
| R33 | 多筆 `insert`、`insertBulk` 全有全無;死結重做 | `rulebook_write.md` |
| R34 | 寫入完成後之關閉失敗不改寫結果 | `rulebook_write.md` |
| R35 | `change` 事件之結果為複本 | `rulebook_write.md` |
| R36 | `opt.url` 之帳密以百分比編碼書寫 | `rulebook_conn.md` |
| R37 | 一批之列、`[{}]`、沒有資料時之選項檢核、同批同主鍵 | `rulebook_row.md` |
| R38 | 值為 `undefined` 之欄、`save` 之內容相同與欄之取代 | `rulebook_row.md` |
| R39 | `BLOB` 欄之位元組值與 `null`,文字、數值、日期、布林欄不可存入位元組值,`Blob` 不可存入,數據與事件之位元組為獨立之複本 | `rulebook_row.md` |
| R40 | 決定儲存位置之設定給了而無效者拒絕(建構與 `genModelsByDB`) | `rulebook_conn.md` |
| R41 | 事件之發送:每個監聽函數皆被呼叫,其出錯不影響操作 | `rulebook_evt.md` |
| R42 | 引數於呼叫當下取快照 | `rulebook_evt.md` |
| R43 | 每次初始化各自持有自己之實例,關閉逐實例 | `rulebook_conn.md` |
| R44 | 列之形狀、複製與檢核:檢核之值即寫入之值 | `rulebook_evt.md` |
| R45 | model 檔載入失敗之訊息、改寫後之重新載入 | `rulebook_model.md` |
| R46 | `opt.fdModels` 之解析時點、`genModelsByTabs` 之 `fd` | `rulebook_model.md` |
| R47 | 連線或認證失敗者不留開啟之連線 | `rulebook_errmsg.md` |
| R48 | `sqlite3` 為選用依賴 | `rulebook_model.md` |
| R49 | 等待資料庫之各步皆有上限,逾時之錯誤說得出是否確定未生效 | `rulebook_limit.md` |
| R50 | sqlite 之生成欄:寫入時略去數據所帶之值 | `rulebook_model.md` |

## 已知限制(文件化)

- **`save` 之同值再存仍回 `nModified: 1` 者(R38)**:讀回已失真或 model 看不出之改寫,無從判定而照常寫入,內容不變;範圍見 R38〈已知限制〉。
- **`insertBulk` 各列欄位不一(R38)**:全批為單一語句,同批他列給了某欄者,未給之列存為 `NULL` 而非資料表之預設值(sqlite、mssql 實測;sequelize 之行為)。
- **以前存入文字等欄之位元組值(R39)**:不回頭處理;sqlite 讀回為 `Buffer`,mssql 讀回為他字,須由使用端自來源重寫。
- **model 內以字串所寫而名稱認不出之型別(R39;如 `BIT`、`XML`)**:不檢核位元組值,照 sequelize 與驅動原行為。
- **帶自訂 `Symbol.toStringTag` 之物件作為欄位值(R44)**:深層複製原樣交回而與呼叫端共用;作為列者恆為新物件。
- **hook 內等待本套件之函數(D/1;README〈Do not wait for this package inside a hook〉)**:`useStable` 為 `true` 時該函數排在目前之操作之後,兩者互等而不返回,不偵測;hook 內須查資料庫者以 `options.transaction` 直接用 sequelize 之 model。
- **提交已生效而回覆遺失(R33)**:連線恰於提交時中斷者,`insert`、`insertBulk` 為 reject 而各列已寫,無從分辨。自帶主鍵者以 `insert` 重試不會重複;自動產生主鍵者須先查再決定。
- **`insert` 不包交易之兩種方言(R33)**:`postgres` 與加密之 sqlite 中途失敗時,其前各筆留下。
- **回復曾有子交易之巢狀交易(R33)**:sequelize 6 把上一層改為與最近所開之子交易同名,故回復該層只回到該子交易開始之處,其前之寫入留下,不論由誰寫入(不經本套件亦同,實測)。不處理;須全部回復者回復最外層。
- **關閉失敗之連線(R33)**:hook 於交易之連線留有未 finalize 之陳述式者,本次呼叫照常返回原結果並輸出一則診斷,該連線仍開啟而檔案被占用;陳述式仍在讀取時,其後對同一檔之寫入得 `SQLITE_BUSY`。陳述式須由該 hook 自行 finalize;連線屬呼叫端之交易而其 `commit()` 或 `rollback()` 失敗者,其後關閉實例即關閉之(未 finalize 前關閉實例為 reject,須於 finalize 後再關閉一次),屬本套件自開之交易者須由該 hook 關閉。呼叫端之交易成功結束者,陳述式須於結束該交易之前 finalize:否則 sequelize 所呼叫之關閉失敗而成為未捕捉例外,且該連線已不在連線表,關閉實例亦不關閉之,須由該 hook 自行關閉(同 1.1.103,實測)。
- **呼叫端(或 hook)於函數進行中即提交或回復最外層交易(R33)**:屬誤用,該次呼叫可能中途 reject 而留下部分列。sqlite 於該次呼叫落定時,提交或回復已有結果者(含得 `SQLITE_BUSY` 而失敗者),該交易之連線已關閉,或已由 sequelize 送出關閉;尚在進行者不動,成功後由 sequelize 關閉,失敗者於關閉實例時關閉;例外:最外層結束之後,同一次呼叫內之 hook 又以 `options.transaction` 開巢狀交易者(未開成亦同)視同尚在進行,於關閉實例時關閉。故其後關閉實例成功,鎖已放開而檔案可刪除(實測:七個函數,hook 或呼叫端所為,提交成功或失敗);由 sequelize 關閉者不等待其完成,緊接著刪檔可能得 `EBUSY`(呼叫端自行提交其交易者皆然)。
- **所給者為交易之淺複本等不是交易物件而帶 `sequelize` 者(R33)**:可照常寫入,`insert` 多筆與 `insertBulk` 之後連線之 `uuid` 不變;`insert` 單筆、`save`、`del`、`delAll` 之 hook 以 `options.transaction` 自開巢狀交易者,`uuid` 不還原,呼叫端結束該交易後 sequelize 之連線表留有已關閉之連線:經本套件關閉實例者不受影響,使用端自行關閉其另一份 sequelize 者得 `SQLITE_MISUSE`(實測)。應給交易物件本身。
- **hook 於交易之連線留有未 finalize 之陳述式,而呼叫端又在該次呼叫進行中關閉實例(R33)**:兩種誤用同時發生。hook 只留下陳述式而交易尚未結束者,該次呼叫未返回(七個函數實測,等 4 秒;1.1.103 亦然)。hook 另已提交最外層而得 `SQLITE_BUSY` 者,只有 `insert` 多筆與 `insertBulk` 未返回(1.1.103 之 `insert` 多筆會 reject,`insertBulk` 亦未返回),其餘照常返回;提交失敗之後才以該交易呼叫 `select`、`selectByPk` 者亦照常返回,關閉實例得 `SQLITE_BUSY`,陳述式 finalize 後再關閉一次即可。未返回者不處理。
- **hook 所得之 `options.transaction` 不是呼叫端所給之物件(R33)**:不得以全等或 `id` 辨識該交易,寫在其上之自訂屬性不及於呼叫端之物件;hook 於呼叫進行中結束該交易者,其後 sequelize 之錯誤訊息所列為替身之 `id`。`insert` 單筆、`save`、`del`、`delAll`、`select`、`selectByPk` 為所給交易之替身,`afterCommit`、`commit`、`rollback` 與自訂屬性之讀取皆及於本體;`insert` 多筆與 `insertBulk` 為該次呼叫之 SAVEPOINT,於其上登記之 `afterCommit` 於該次呼叫返回前執行、呼叫端其後回復亦不撤回,`commit`、`rollback` 只及於該 SAVEPOINT,讀不到呼叫端設於交易上之自訂屬性。須待呼叫端提交者,於呼叫端自己之交易上登記 `afterCommit`。
- **mysql、mariadb 之死結未實測**,不重做;失敗時整批已回復,呼叫端可自行重試。
- **整批期間持有鎖(R33)**:他方寫入同一 sqlite 檔或 mssql 同範圍之列者須等候,逾每句之上限即失敗(sqlite 約 6 秒;mssql 為 `opt.queryTimeoutMs`,R49;README〈Waiting limits〉)。
- **呼叫端自給之 sqlite 交易提交失敗**:sequelize 不再處置該連線而鎖不放開,須由呼叫端關閉該實例。失敗之後仍以該交易呼叫 `select`、`selectByPk` 者,該次呼叫即關閉該連線(例外:其 `beforeFind` 等 hook 又以 `options.transaction` 開巢狀交易者,或該連線留有未 finalize 之陳述式者,於關閉實例時才關閉);五個寫入函數於入口拒絕而不處置,仍由關閉實例時關閉。
- **model 之 hook 可能對同一列執行多次**(R32 之重試、R33 之整批重做)。
- **INSERT 之後才執行之 hook 拋錯(R32)**:單筆 `insert` 不包交易,`afterCreate` 等拋錯者為 reject 而該列已寫入;該 hook 拋 `UniqueConstraintError` 者(多筆時亦同)會被當成主鍵已存在,該列留下而 `nInserted` 少計一筆。
- **主鍵須照所給之值存放(R32)**:主鍵欄有 setter 或 `beforeCreate` 改寫主鍵者不在支援範圍;主鍵是否已存在以送入之值查詢,故再次新增同一筆為 reject。
- **`PRIMARY KEY ON CONFLICT ROLLBACK` 之 sqlite 表(R33)**:撞主鍵使資料庫自行回復整個交易,多筆 `insert` 可能 reject 而留下部分資料。不處理。
- **hook 內之讀寫須帶入 `options.transaction`、自行管理之交易須以 `option.transaction` 傳入(R33)**:多筆 `insert` 於另一條連線之交易內進行,否則等到鎖逾時而整批 reject。
- **錯誤文字為資料庫原文(R7)**:`err` 與 `error` 事件之文字只遮憑證,可能含資料值(mssql 之唯一約束訊息含衝突欄位之值)。是否記錄、是否給前端由使用端處理,不得原樣回給遠端。
- **reject 之值本身**:取文字時才產生憑證之外來值(帶 `toJSON` 或 `toString` 者)只有 `error` 事件之文字與逐筆 `err` 被遮罩;reject 之值為原物件(遮罩複本之規則在 wsemi 之 `diag.err`)。wsemi 1.9.128 起 `diag.err` 對此類值改回不含該兩函數之複本,故 reject 之值不再含憑證。`error` 事件之文字與逐筆 `err` 於兩版皆取自原值(R7)。
- **`AggregateError` 之文字**:有訊息者只取其訊息;沒有訊息者取其 `errors` 各項之訊息,以 `; ` 相接(wsemi 1.9.127 起),各項亦無訊息者為 `unknown error`。`errors` 之某項本身又為沒有訊息之 `AggregateError` 時,該項不再往下取。由 wsemi 之 `getErrorMessage` 決定,本套件不自行處理。
- **(已修,第 210 項,見 R19;原為第 209 項查證時之範圍外發現)sqlite 之 storage 無法開啟(路徑為資料夾、無權限等 `SQLITE_CANTOPEN`)時,`select` 等操作永不 settle**:sequelize 6.37.1 sqlite 之 `connectionManager.connections` 保留開啟失敗之 `Database`,`sequelize.close()` 對它呼叫 `close(callback)` 而 callback 永不觸發(sqlite3 於未開啟之 Database 把 close 排入佇列)。純 sequelize(不經本套件)可重現(`query` reject 後 `close()` 6 秒未 settle);本套件各函數於 `finally` 之 `closeSequelize` 即卡住,reject 不會送出(探測 `dirProbe2.mjs`、`closeHang.mjs` 在證據夾)。`genModelsByDB`(w-auto-sequelize)不受影響(其不等待 close)。本套件於 `closeSequelize` 先移除未開啟之 Database 而修正(R19;不採逾時)。
- sequelize 自身於提交失敗時以 `console.warn` 輸出 `Committing transaction <id> failed with error "<驅動訊息>"`(例:sqlite 他方持有讀取鎖而 `COMMIT` 得 `SQLITE_BUSY`;多筆 `insert` 自第 1534 項起亦用交易,出現之機會增加),不經本出口、不攔截;於回滾失敗時亦以 `console.warn` 輸出 `Rolling back transaction <id> failed with error "<驅動訊息>"`(例:連線已被中斷後對交易 `rollback`),不經本出口;訊息含驅動錯誤文字(實測僅見連線狀態訊息與 `ROLLBACK;`,未見資料值),與 R17 已知限制③同類。
- 寫入側 DATE 範圍檢核(R12)只檢屬性本身收到之值:自訂 `set` 轉換(如 VIRTUAL 屬性之 setter 寫入 DATE 屬性、DATE 屬性之 setter 把秒換成毫秒)轉換後之結果不在檢核範圍(sqlite 實測 `VIRTUAL` setter 可把 `new Date(8.64e15)` 寫入 DATE 欄,外審 Argon 亦確認);`Sequelize.fn`/`literal` 等 SQL 運算式由呼叫端明示、放行;**記錄原型鏈上具狀態之 getter**(二次讀取回不同值)不在「檢查之值即使用之值」保證內(自有屬性之物件值已換成標準值,原型鏈屬性只讀不換,因 create/bulkCreate 不讀原型鏈屬性、換成自有屬性會改變其寫入語意;外審 Argon F1 第 4 例);DATEONLY 欄收一般物件(如 `{}`、`{a:1}`)時 moment 視為「現在」而存入今日日期(sequelize/moment 既有行為,非範圍問題,檢核以其所得文字為準而放行);空白分隔之年 0000–0049 字串(`'0000-06-15 12:00:00Z'`)寫入側依 `new Date(值)` 之 V8 舊式解析視為 2000 年(與 sequelize 實際存入一致),條件側 `isKindOk` 先把空白換成 `T` 故視為年 0 而拒收(兩側解析基準不同,各自與其後續使用一致);庫內既有之範圍外日期文字不遷移,仍有字典序風險。
- NULL 依 SQL 三值語意,與 MongoDB/mingo 系兄弟套件不同(Q1)。
- (已移除,第 33 項批 1)陣列值即 `$in`:欄位直給陣列現為 reject(`array value is not supported, use $in`),改寫為 `{f:{$in:[…]}}`。
- (已移除,第 33 項批 1)`$regex` 不再受理;等值/比較之大小寫依資料庫定序(sqlite 二進位區分大小寫;mssql 預設定序不分,故案例表 E25 於 mssql 命中 a1、a2)。
- select/delAll 之一般欄位值不做型別轉換(Q9),型別不符者 reject;主鍵欄依 R8 正規化。
- mysql/mariadb/postgres 條件查詢與寫入未實測(本機無驅動;第 209 項只實測連線空檔中斷,見 R18);審計02 之 A2 表示(`f IS NULL AND 1 = 0`、`f IS NULL OR 1 = 1`,標準 SQL)、`resolveAttr` 欄名解析、`ctx.dateNoTz` 在這些方言之行為為**推測,未實測**。
- 欄名解析以 model 之 attrs 為準(R4):attrs 缺少資料庫實有之欄(含 sqlite 隱含欄 `rowid`/`oid`/`_rowid_`)、VIRTUAL 屬性、非完全相符之拼寫,皆 reject(`unknown column name`);model 應完整列出要查詢之欄(`genModelsByTabs` 產生者即如此);attrs 與資料表不一致(欄名、型別漂移)時嚴格鍵之保證不成立。**未給 `attrs`**(`cvFind` 之可選 ctx,深引用者可不給)時鍵不解析、值不檢型別而交資料庫:sqlite 之 `rowid`(實測 `delAll({rowid:{$lt:'abc'}})` 刪除全部列)、各定序之識別字等價皆可能命中,此為呼叫端選擇,**建議一律給 attrs**。
- 未分類型別欄(`TIME`、`JSON`、`BLOB`、`ENUM`、`GEOMETRY` 等,`getColKind` 為 `'any'`)不檢值型別(R4,Q-E=文件化):sqlite 比較不同型別不報錯,型別不符之值(如 `TIME` 欄給數值)可能命中全部非 NULL 列(2026-10-16 實測 `TIME`、`JSON`、`BLOB` 如此;`ENUM` 為 TEXT 親和而轉字串比較),mssql 則視型別轉型失敗 reject 或照比;呼叫端須自給正確型別。
- 未給 `attrs` 時,mssql 下同一語句**多次**引用不存在之欄,reject 之 `err.message` 為空字串,訊息在 `err.original.errors[].message`(tedious 19 + sequelize 6.37;HEAD 既有,`{nocol:{$gt:1,$lt:5}}` 即如此;reject 與資料不變皆成立,僅可診斷性受影響,`error` 事件之 `err` 亦同)。`attrs` 已給時,不存在之欄於轉譯階段即 reject(嚴格鍵,R4),此項不可達。審計02 Q-D=另案(低優先,涉七函數之錯誤管道 R7)。
- `ctx.dateNoTz:'local'` 遇夏令重疊時刻(如 America/New_York 2026-11-01T01:30:00 出現兩次)取較早者(原為 JS `Date` 之行為,第 866 項起以 `time2msTZ` 求得,R28);無時區字串固有此歧義。主機時區下不存在之時刻(夏令跳過、整日跳過之日)拒收;主機時區名取不到或不為 Intl 所收(`Etc/Unknown`)者一律拒收(R28)。
- 空字串、含 `.`、引號(反引號、雙引號、單引號)、方括號、前後皆 `$`(含單一 `$` 與中間有換行者)、為 `Object.prototype` 成員名或 `__proto__` 之欄名(資料表實有此類欄名者),不支援(R4 `unsupported column name`;第 33 項批 1 起不符欄名文法〔`^[\p{L}_][\p{L}\p{M}\p{N}_]*$`〕者另於形狀階段先 reject,此條僅留 `Object.prototype` 成員名與資料庫欄名〔`attr.field`〕之情形):sequelize 於轉成 SQL 前改寫或重新解讀之(JSON 路徑、表.欄、欄引用、刪除引號字元、查表取到函數、賦值 `__proto__` 使條件遺失),無法保證比對之欄即該欄;需查詢者請改以 view 或欄別名重新命名(run04 外審 opus [1][2]、sol H3、H4)。
- 資料庫識別字之等價(依定序而異,如 mssql 預設定序之 `ɪ`=`i`、尾端空白、可忽略字元,`tmp/review06/collation-probe.sql`)**不再模擬**(R4 嚴格鍵,run04 重構取代 run03 之 `foldName`):attrs 已給時非完全相符之鍵一律 reject。
- (已移除,第 33 項批 1)原生 sequelize `Op` Symbol 與 literal/fn/col 值一律 reject(`symbol key is not allowed`/`unsupported value type`),不再有「呼叫端自負之原生寫法」。
- (已修,第 94 項批 B5,2026-10-21;原為已知限制)model 之 `defaultScope.where` 含 `Op.and` 時,原 select 不套用該條件(cvFind 輸出之頂層 `Op.and` 覆寫之),scope.where 為 `Sequelize.literal`/`Sequelize.where` 時 scope 整個被丟棄(select 與 delAll 皆越界);現 Sequelize 實例以 `whereMergeStrategy:'and'` 建構,scope 與傳入 where 一律以 AND 結合(R16),select 套用 `Op.and` scope;delAll 對 `where[Op.and]` 之拒收維持(R1、R16)。
- 未分類型別欄之值不檢型別(上述)與 attrs 與資料表一致之前提,仍為嚴格鍵之邊界:`attrs` 之 `field` 與實體欄名一致、型別與實體欄一致時,保證才成立(run05 sol、opus 之 F01/[2] 皆為 attrs 與實體表自相矛盾或未涵蓋之形態,現以拒收處理)。
- sequelize 實例之前提:`timezone` 為預設 `+00:00`(DATE 之 UTC 年份判定)、未設 `operatorsAliases`、`quoteIdentifiers` 為預設;呼叫端另設者 cvFind 不處理〔run04 opus K 軸〕。
- mssql 之 `=`/IN 依 ANSI 補空白規則忽略尾端空白,LIKE 與 sqlite 不忽略〔opus F15,依官方文件,未實測〕。
- sqlite 之運算式樹深度上限 1000(第 33 項批 1 實測,HEAD 與現行):平鋪 `a OR b OR …` 為左深樹,葉為 `col = v` 時 delAll(欄位不帶表別名)最多 999 項、**select(欄位帶表別名 `` `t`.`c` ``,葉高 3)最多 998 項**(HEAD 之 `$or` 999 項:select 報 `Expression tree is too large`、delAll 刪除 1 列,違反 select 命中即 delAll 刪除);葉越深可容項數越少。`cvOrmFind` 之 `maxList: 999` 只擋項數,**不足以保證 DB 不報錯**;巢狀層數亦會累加(32 層 × 每層 33 項平鋪即超限,select 報錯而 delAll 成功;外審 sol F1 實證),另有右深巢狀遞迴上限(實測約 830 層,`SQLITE_ERROR: Recursion limit`)。故 `cvFind` 對超過 4 項之 `$and`/`$or` 清單與同一條件物件內並列欄位之隱含 AND,一律遞迴二分為平衡樹(`cvGroup`,`nFlat = 4`;AND/OR 滿足結合律,含 NULL 之三值邏輯亦然;子式順序不變),每個清單之樹深僅約 log2(項數)+3,邏輯巢狀上限 32 層下全樹深度恆約 ≤ 700(32 層 × 每層清單 999 項 + 並列 1000 欄之極端上界)而低於兩種上限,select 與 delAll 皆可執行(`api-find-whitelist` 之「巢狀 × 清單長度」案、`$or`/`$and` 999 可、1000 於形狀階段 reject)。同欄多值仍建議用 `$in`(sqlite 下 1 萬與 5 萬個值可行)。
- (已修,2026-10-16)七函數之 `initSequelize()` 原在 try 之外,其建構期例外 reject 時不發 error 事件〔opus F17 附記〕;已移入 try,見 R7。`createStorage` 之 `initSequelize(true)` 仍在 try 之外(非七函數,規格未要求事件),記錄備查;其拋出時由 `initSequelize` 自行關閉所建之實例(R36)。
