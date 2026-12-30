# 累積經驗:審計02、再審 run03、重構 run04、最終審 run05(2026-10-16)

本檔由 `experience_20261021.md` 於 2026-12-30 續拆(只搬移,標題與內容不變),索引見 `experience.md`.內文之「本檔」「上節」「下表」等為拆分前之說法.

## 審計02(2026-10-16,cvFind 欄位引用不變式與 dateNoTz;產物在 `tmp/audit02/`)

- 不變式:cvFind 為欄位層運算子產生之每個子式,其 SQL 都必須含該欄名,資料庫才能回報不存在之欄(R4 把欄名檢核外包資料庫)。常數子式(`1 = 1`、`1 = 0`)只可用於文件層(`{}`,本無欄)。`cvIn` 之空集合曾違反(單一入口 `Op.in`/`Op.notIn`、陣列值、`$not` 包覆皆走同一分支)。驗證法:離線以 `queryGenerator.getWhereConditions` 取 WHERE 文字,Op 全集 × 值 × 結合/包覆窮舉(`tmp/audit02/p1-sql-ref.mjs`)。
- mssql 驅動(tedious 19 + sequelize 6.37)遇同一語句**兩個以上**錯誤(如同一不存在之欄被引用兩次)時,`err.message` 為空字串,訊息在 `err.original.errors[].message`;單一錯誤則 `message` 正常。故讓不存在之欄「恰引用一次」(`f IS NULL AND 1 = 0`),而不用 `f IS NULL AND f IS NOT NULL`。測試讀欄名時兩處都取。
- 欄位解析:cvFind 以屬性名完全相符查 `ctx.attrs`;資料庫不分大小寫(sqlite、mssql 預設定序、mysql)且認資料庫欄名。大小寫變體(`VALUE`、`ID`)與欄名別名(`age_num`)使型別檢核(R4)與主鍵正規化(R8)落空:sqlite 的 `{VALUE:{$lt:'abc'}}` 刪光非 NULL 列,兩方言整數主鍵 `{ID:'012'}` 刪 id=12。判斷條件相關問題時,欄名也要試大小寫與別名。
- sqlite 對未分類型別(`TIME`、`JSON`、`BLOB`)比較型別不符之值不報錯,命中全部非 NULL 列(`TIME` 宣告型別為 NUMERIC 親和);`ENUM`(TEXT 親和)則轉字串比較。mssql 對 `TIME` 轉型失敗而 reject。
- Windows 上 Node 的 `delete process.env.TZ` **不還原**主機時區(仍停在最後設定值);執行期賦值 IANA 名(`process.env.TZ = 'America/New_York'`)可即時生效,啟動時以環境變數給 IANA 名卻不生效(`TZ=America/New_York node …` 仍為本機時區),POSIX 名(`EST5EDT`)可。測試切時區:載入時記 `Intl.DateTimeFormat().resolvedOptions().timeZone`,還原時賦值。
- 既有 `api-suite.mjs` 之 `bads` 迴圈斷言 select 與 delAll 訊息全等,只適用於 cvFind 自拋之訊息;資料庫回報之訊息兩函數不同(sqlite 的 select 為 `users.nocol`、delAll 為 `nocol`),須另設區塊。
- (實作期,外審 opus 實證)sequelize 只在 where 之鍵為屬性名或欄名**完全相符**時才依欄型序列化值(`_findField`,`query-generator.js`);大小寫變體鍵會把字串與 epoch 原樣送出。sqlite 的 DATE 為 `'YYYY-MM-DD HH:mm:ss.SSS +00:00'` 文字,故 `{D:{$gt:epoch}}` 以「TEXT 恆大於 INTEGER」命中全部非 NULL 列。對策:cvFind 自己把通過檢核之 DATE 值轉 `Date`(與鍵拼寫無關)。其他欄型(STRING/TEXT/INTEGER/FLOAT/DOUBLE/DECIMAL/BOOLEAN)變體鍵與屬性名鍵同結果(api 25 案實測)。
- DATE 年份:sequelize 以 `YYYY` 格式化,年 10000 起為 5 位數 `'10000-…'`,sqlite 文字比較下 `'2026…' > '1000…'` 成立,`{d:{$gt:年10000}}` 命中並刪光全部日期列(HEAD 既有,Date/epoch/帶偏移 ISO 皆然);mssql datetimeoffset 範圍 0001–9999,超出則轉型失敗。cvFind 現要求 UTC 年 1–9999。ISO 字串之年 0001–0099 原因 `isCalendarDate` 用 `Date.UTC`(將 0–99 年映射為 1900–1999)而一向拒收,run03 改以 `setUTCFullYear` 驗曆法後放行(與同一瞬間之 Date/epoch 同);`new Date(y,…)` 亦有同樣映射,故 dateNoTz 之本地時間年 0001–0099 仍不收。
- mssql 預設定序(`SQL_Latin1_General_CP1_CI_AS`)的識別字解析不分大小寫**也不分全形半形**:`{ＩＤ:'r1'}` 解析為 `id`;sqlite 只折疊 ASCII(`no such column`)。欄名折疊 run03 起依方言(sqlite 只折 ASCII,其他 NFKC + 去尾端空白 + 小寫),run04 已全部取消,改嚴格鍵(見〈重構 run04〉)。
- 第三方審之派工:`gpt-6.1-sol` 遇 Codex 用量上限(`ERROR: You've hit your usage limit`)8 秒即失敗,離開碼 1,不重派;muse(opencode)提示詞若未禁止 bash,模型會嘗試跑測試,唯讀鎖(`bash:'ask'`)自動拒絕後**整個工作階段中止、報告遺失**(離開碼仍 0、stdout 只有進度句)——提示詞須明寫「沒有 bash 權限,切勿呼叫 bash」。opus(`claude-opus-5-5`,`--effort xhigh --tools Read,Glob,Grep`)約 16 分鐘完成 14 條,含兩條實證為真的高嚴重度。審查簡報放 `tmp/review05/brief.md`,diff 事先落檔、被審者自行讀檔。
- 以原型副本跑 repo 測試而不動 src:`tmp/audit02/run-mocha.mjs <原型目錄> <測試檔…>` 把原型 `src`、現行 `test`、`models` 複製到 `tmp/audit02/run-<原型>/` 再以該夾為 cwd 跑 mocha(`GREP=` 環境變數可濾案);`tmp/audit02/extra-test/` 之檔會覆蓋進 `test/`。審計用臨時 mssql:`worm-audit02-mssql` 埠 9062,`mssql-ctl.mjs setup|stop`。

## 再審 run03(2026-10-16,外審修正輪之聚焦再審;產物在 `tmp/review06/`)

- sequelize `mapWhereFieldNames`(`utils.js:156`)把屬性名之鍵改成其欄名 f 後,`_findField(f)`(`query-generator.js:1824`)取型別的順序是 `rawAttributes[f]`(**名稱為 f 之屬性**)、再 `fieldRawAttributesMap[f]`(欄名為 f 之屬性,同欄多個取最後定義者);故「屬性 A 之欄名 f 恰為屬性 B 之名稱」時,A 之值以 B 之型別序列化。實測:`ra`(DATE,欄 `rb`)+ `rb`(INTEGER,欄 `rc`),sqlite 下 `{ra:{$lt:'2026-01-01T00:00:00Z'}}` 的 select 與 destroy 都命中並刪光 `rb` 欄之全部非 NULL 列(`NUMBER._stringify` 對 `Date` 回傳 `Date.toString` 文字,`'2…' < 'T…'` 恆真);直接給 `Date` 者 HEAD 即如此。重現:`tmp/review06/p6-clash-demo.mjs <cvFind檔>`。對策:`resolveAttr` 之①核對反查屬性之型別類別(`chkSeqAttr`),不同者 reject。`mk()` 之 `whereDb` 可離線看到映射後之 SQL。
- mssql 識別字等價(定序 `SQL_Latin1_General_CP1_CI_AS`、`Latin1_General_100_CS_AS`,`tmp/review06/collation-probe.sql` 以 T-SQL 迴圈列舉 BMP 全部字元):尾端空白(任意個,含全形空白 U+3000 因寬度不敏感)被忽略 → `{'id ':'012'}` 命中 id=12(R8 繞過);CI 定序另有 U+026A(`ɪ`)等同 `i`、`id` 後附加大批未定義/可忽略字元(如 U+FEFF)等同 `id`;CS_100 定序之可忽略集合不同。折疊無法窮盡此集合,故 `resolveAttr` 解析不到者視為 `'any'`(已知限制),mssql 對不符之值多轉型失敗而 reject,只有前導零等寬鬆轉型可繞過 R8,不致誤刪全表。尾端空白最可能因人為疏忽出現,已納入折疊(以迴圈去除,不用 `/ +$/` 以免長鍵回溯)。
- sqlite 識別字只對 ASCII 不分大小寫:欄 `i` 與 `ｉ`、`Éa` 與 `éa` 可在同一張表共存,NFKC+小寫折疊會把 `{I:5}`、`{ÉA:'x'}` 誤判歧義而拒收合法查詢(opus [2],實測 `{ÉA:'e'}` sqlite 命中 `Éa` 欄)。折疊須依方言。
- mssql CS_AS 資料庫(`CREATE DATABASE wcs COLLATE Latin1_General_100_CS_AS`)實測:屬性名/欄名完全相符之合法查詢(含 `ab`/`aB` 兩欄)皆不誤拒;`resolveAttr` ③ 只處理資料庫本就會拒收之鍵(腳本 `tmp/review06/p3-mssql-cs.mjs`、輸出 `out-p3-mssql-cs.txt`)。同一 `mssql-ctl.mjs setup` 建 `worm`(預設)與 `wcs`(CS)兩庫,埠 9063。
- 原生 `Op.startsWith/endsWith/substring` 於 sequelize 以 JS 樣板字串插值(`query-generator.js:2021-2033`),`Date` 值成為 `Date.toString()` 文字(隨主機時區與語系而變);DATE 欄上此三運算子命中原即恆為空,現 reject。
- `Date.parse(v.replace(' ','T'))` 與 moment 對通過 `reIsoTz` 與曆法驗證之字串結果相同(`tmp/review06/p1-parse-vs-moment.mjs`;不同者皆為 `Date.parse` 回 NaN 而被拒收,或曆法驗證已擋之 2-29)。
- 工具提醒:本 harness 會把工具參數內之 `\uXXXX` 字面還原為實際字元(`U+3000` 之跳脫寫法 變成全形空白而被 ESLint `no-irregular-whitespace` 抓到;孤立代理 `\uD800` 則保留);需要在檔內寫跳脫文字時,以 `String.fromCharCode(92)` 組出反斜線再以 node 腳本替換。測試用字元優先以字串跳脫寫,事後 `grep` 確認未變成字面字元。
- 派工:opus(`claude-opus-5-5`,xhigh,唯讀)約 16.5 分鐘出 6 條(高 1、中 1、低 4)+ 4 疑慮,其中疑慮 1(mssql 尾端空白)經實測為真;muse(提示詞明寫無 bash)約 6.9 分鐘出 5 條(中 1、低 4);sol 再遇用量上限(8 秒失敗)。`tmp/review06/dispatch.mjs <opus|sol|muse>` 為派工腳本(同 review05)。
- 修前紅證據:`tmp/review06/run-mocha.mjs <原型目錄> <測試檔…>`(同 audit02 之作法);原型 `tmp/review06/proto-pre/` 由 `git show HEAD:src/cvFind.mjs` 套 `diff-src.patch` 重建(行尾為 CRLF,HEAD 之 blob 為 CRLF 而工作檔為 LF,比對時先 `tr -d '\r'`)。

## 重構 run04(2026-10-16,欄名解析改嚴格鍵;產物在 `tmp/review07/`)

- 結構性根因:同一個鍵由三方各自解析——cvFind、sequelize(`mapWhereFieldNames` 映射、`_findField` 反查、`quoteIdentifier` 改寫、`whereItemQuery` 之 JSON 路徑與 `$x$` 欄引用)、資料庫(依定序折疊)。後兩者之規則不可窮盡,三輪外審各查出高嚴重度(每輪皆為「再模擬一條規則」)。**安全性取決於「解析不到時怎麼辦」(fail-open 或 fail-closed),不取決於是否模擬**(opus):改為 attrs 已給時完全相符才收、其餘 reject,模擬即消失。
- sequelize 識別字改寫(`query-generator.js` 之 `quoteIdentifier`):sqlite/mysql 刪反引號(`sqlite/query-generator.js:358`)、mssql 刪 `[`、`]`、`'`(`mssql/query-generator.js:819`)——``{'val`ue':{$lt:'abc'}}`` 實送 `` `value` < 'abc' ``,sqlite 刪光全部非 NULL 列(實測);前輪 `tmp/audit02/p6-names.mjs` 之 ``a`b`` 刪字後成 `ab`(表無此欄)而誤判「由資料庫 reject」。sqlite 隱含欄 `rowid`:`{rowid:{$lt:'abc'}}` 判為 any 交資料庫,刪光全部列(實測,含 NULL 列)。
- sequelize `where` 對「完全相符」欄名之再解讀(sol H3、H4,實測 `tmp/review07/p1-sol-holes.mjs`):含 `.` 且前綴為 JSON 屬性 → JSON 路徑;前後 `$` → 欄引用;`field:'__proto__'` → `mapWhereFieldNames` 賦值遺失條件而 `{value:1}` 命中全部列並刪全表(表須以原生 SQL 建,sequelize `sync` 建不出該欄);`rawAttributes[欄名]` 取到 `Object.prototype` 成員(實測 sqlite 為 `s.replace is not a function` 崩潰,safe,但仍列入 reject)。`VIRTUAL` 屬性與同名欄僅大小寫不同時,完全相符收下而資料庫解析到實欄(opus [8],實測)。
- `{f:{$options:undefined}}`:`$options` 為 undefined 視同未給,物件無任何子式 → 條件消失成恆真,`delAll` 刪全表(實測 select 全部、刪 3/3);HEAD 既有。修:運算子物件須至少產生一個子式。
- 設計取捨(外審收斂):S1 嚴格鍵為 opus、sol 一致推薦;**DATE 值轉 `Date`(④)應保留**(令 SQL 與 sequelize 之欄位查找無關;原型拿掉後 opus [2]、sol H2 在理論上重開缺口,實測 sqlite 為崩潰而非刪除);`chkSeqAttr` 改為「反查所得須即本屬性」(不比型別類別:opus [7] 指 `'any'` 類別如 TIME/BLOB 之序列化可能不同);cvRegex 之 LOWER 欄名由 resolveAttr 之解析結果帶出(原以原鍵再查 attrs)。不採 T(鍵正規化:CS 庫靜默改派)、N(自行序列化:`Sequelize.col` 亦經 quote 改寫)、W2(ASCII 封閉:全形 schema 欄仍可繞過 R8)、Z(只查欄名不免除 attrs=表)。
- 深引用者 w-orm-mdb 之接線風險(與選哪個方案無關,已寫入帳本〈深引用者接線契約〉):`castPkFind` 與 `size(keys(find))===0` 以 lodash `each`/`keys` 迭代,丟棄 Symbol 鍵、具 `length` 之物件、非一般物件而在 cvFind 之前使條件變 `{}`;嚴格鍵只收完全相符之主鍵名,與其 `k === pk` 一致(其他路線之近似鍵會繞過 Jet 之等值判定);ctx.attrs 須取執行端(記憶體 sqlite)model 之 `rawAttributes`;兩份 sequelize(reladb 6.37.1、mdb 6.37.8)之 `SequelizeMethod` 互不 `instanceof`(疑慮,未證實)。
- 派工:opus 約 21 分(10 發現含 2 高 + mdb 2 高)、sol 約 18 分(額度未用盡,5 高含 H1 孤立 `$options` 全刪)、muse 逾 70 分無輸出(opencode 行程仍在、`~/.local/share/opencode/log/opencode.log` 為全機共用,其中 17:57 之 `Rate limit exceeded` 屬他人之 muse 行程;本次之 opencode 子行程為派工腳本 node 之子行程,以 `Get-CimInstance Win32_Process` 查父行程辨別)。
- 工具:`quiet-run --cwd <repo根>` 可在 shell cwd 被誤改時仍把 log 落在 repo 之 `tmp/quiet-run/`;Bash 工具之 cwd 被 `cd` 改過後會於下一次呼叫被 harness 重置;`node -e` 內巢狀引號易誤,多行改檔以 `tmp/` 下之 `.mjs` 腳本做。

## 最終審 run05(2026-10-16,對 S1′ 最終程式碼之獨立審;產物在 `tmp/review08/`、`tmp/final/`)

- 外審對「實作」比對「方案」更能找到細縫:S1′ 的核心(完全相符才收)未被推翻,縫隙全在**「完全相符且通過 chkColName 之名稱,sequelize 仍另有處理」**與**「attrs 形狀/scope/原生 Symbol 等周邊假設」**。派工:opus 約 19 分(9 條 + 4 疑慮)、sol 約 18 分(7 實作 + 2 測試 + 1 文件)。opus 只有 Read/Glob/Grep,結論標「推得」;sol 在 read-only 沙箱以 `:memory:` sqlite 實測,故其實測格最可信(F01–F07 皆附實際 SQL 與命中集合)。
- `isColString`(`utils.js:196`)只比首尾字元,正規式 `/^\$.*\$$/` 之 `.` 不匹配換行:`field:'$a\nb$'` 被當欄引用而比對 `a\nb` 欄,而 `$regex`+`i` 走 `Sequelize.col` 引用完整欄名——**同一 find 因旗標而命中不同列**(實測)。判定須與被模擬者逐字相同:改為 `n[0]==='$' && n[n.length-1]==='$'`。
- 空欄名:`_joinKeyValue(key='')` 只回值(`query-generator.js:1942`),`WHERE (5)` 常數謂詞;sqlite 下 sync 以 `field||name` 建欄、`mapWhereFieldNames` 卻映射為 `''`,`delAll({a:5})` 刪全表;**mssql 的 `sync()` 會把 `rawAttributes.a.field` 由 `''` 正規化為屬性名**(實測,api 測試因此僅 sqlite 實跑)。
- 共用一欄:實體欄型別由**最後定義者**決定(sync 以欄名為鍵後者覆寫),sequelize 的 `where` 序列化卻依 `rawAttributes[欄名]`(先定義者若名稱即該欄名);「反查即本屬性」不足,須再要求本屬性為該欄之最後定義者。
- 原生 Symbol:`Op` 40 個成員中 `values`、`join` 不在各方言 `OperatorMap`,欄位層遇之退回等值並把整個物件交欄型 stringify(DATEONLY 成**查詢當日**、DATE 成現在);防空轉測試用 `qg.OperatorMap` 動態列出缺席者。`Op.between` 以 `value[0]`/`value[1]` 取值,字串逐字元、短陣列補 NULL(`NOT BETWEEN` 可命中全部非 NULL 列)。其餘缺席於 sqlite/mssql 之原生 Op(`&&`、`@>`、`~*`…)皆為語法錯,fail-closed;`Op.strictLeft/Right` 於 sqlite 為位元位移(語意無意義但屬呼叫端自負)。
- `defaultScope` 對 `findAll` 與 `destroy` 不對稱:`group`/`having`、required `include` 只套用於 `findAll`(實測 select=[2] destroy=3);`where` 含 `Op.and` 時 `_mergeFunction` 以 `Object.assign` 合併,cvFind 輸出之頂層 `Op.and` 覆寫 scope 條件。`chkScopeForDelAll` 原只查 limit/offset。
- attrs 周邊:`rawAttributes[Op.and]`(Symbol 屬性)使 `mapWhereFieldNames` 把邏輯鍵映射為欄;原型上之定義被 `rawAttributes[欄名]` 讀到而自有屬性核對看不到;不可列舉屬性使 `Object.keys` 索引與 `hasOwnProperty` 分歧——以 `chkAttrs` 形狀守門(一般物件、無 Symbol 鍵、自有字串鍵皆可列舉)一次排除。
- 測試判別力:SQL 字串比較不能鎖住「cvFind 必須轉 Date」(欄型可查得時 sequelize 自行序列化成相同 SQL,76/76 格相同)——直接走訪 cvFind 輸出斷言 Date;別名正向案之預期集合不可取自同一實作之另一入口(雙方同錯仍綠),須由 seed 數據獨立推得。
- 工具:Edit 工具會把 `old_string`/`new_string` 內之 `\u2028`/`\u2029` 轉成字面字元(eslint `no-multi-str` 報錯),改以 `tmp/final/fix-ls.mjs` 腳本還原;`node -e` 內之 `\u2028` 亦被 harness 展開——含此類字元之檔案修改一律用 `.mjs` 腳本且以 `String.fromCharCode` 組字。
