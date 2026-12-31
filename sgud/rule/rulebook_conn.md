# 規則帳本:儲存位置與連線設定

本檔為 `rulebook.md` 之分冊,總說明、索引與已知限制見該檔。

本檔於 2026-12-30 續拆為 `rulebook_conn.md`(本檔)、`rulebook_errmsg.md`、`rulebook_diag.md`、`rulebook_diag_wsemi.md`(只搬移,標題與內容不變);各條所在之檔見 `rulebook.md` 之索引,或以條號 Grep 本資料夾.

## R20 sqlite 之 opt.storage:含 NUL 與恰為 `:memory:` 者於建構時拒收(第 213 項,2026-10-31;來源:第 210 項報告 §12 之範圍外發現;主控依專案原則 3〔衝突或歧義時收嚴〕裁定;任務書 `主控任務夾 20261031112322`)

- **規則**:①sqlite 之 `opt.storage` 含 NUL(`\u0000`)→ 建構時 throw `Error('invalid opt.storage: string contains NUL')`;②sqlite 之 `opt.storage` **恰為** `':memory:'`(嚴格相等;判斷用呼叫端原值 `storageRaw`,先於 `path.resolve`)→ 建構時 throw `Error('invalid opt.storage: must be a file path, an in-memory database is not supported')`;③訊息為固定詞彙、不回顯值(dspec 輸入參數之檢測機制 V19、V20),與 R13 之 `invalid opt.<名>: <原因>` 同形(NUL 之原因取 wsemi `chkOrmStr` 之 `string contains NUL`,單一擁有者);④僅 sqlite(含 `useEncryption`)檢查;mssql、mysql、mariadb、postgres 不檢(`opt.storage` 只供 sqlite 使用;給了而不是有內容之字串者與以點結尾者不分方言皆拒絕,見 R40);⑤順序:R13 之孤立代理碼元迴圈(db、cl、url、storage)先於本規則,url 之 dialect 無效者先報 url 之錯(未知 dialect 非 sqlite);⑥拒收時不改動呼叫端之 `opt.storage`(`path.resolve(opt.storage)` 移到判斷之後)、不觸碰檔案系統;⑦**只拒「含 NUL」與「恰為 `:memory:`」**:`./:memory:`、`x:memory:`、`:MEMORY:`、含前後空白者、`file::memory:` 為一般檔名,不拒(明確寫成路徑者即路徑,不屬哨兵值之誤用)。
- **成因**:①sqlite3 於 NUL 截斷檔名,`a\0b.sqlite` 與 `a\0c.sqlite` 指向同一檔 `a`(別名,與 R13 之孤立代理碼元同型);②`opt.storage` 經 `path.resolve`,`:memory:` 於本套件從來不是記憶體資料庫(POSIX 為 cwd 下名為 `:memory:` 之檔、win32 為非法路徑),且各函數每次 `init` 加 `close`,記憶體庫無法跨呼叫保留,語意上不可行。
- **屬實證據(修前,2026-10-31)**:`tmp/reladb/probe-storage.mjs`(結案時隨 `./tmp/` 清除,結果記於報告):①`a\0b.sqlite`、`a\0c.sqlite` 兩實例建構皆成功,經前者 `createStorage` + `insert({ id: 'x1' })`,後者 `select()` 讀得該列;工作夾內只有名為 `a` 之檔。②`path.posix.resolve('/cwd', ':memory:')` → `/cwd/:memory:`、`path.win32.resolve('C:\\cwd', ':memory:')` → `C:\cwd\:memory:`;win32 於 cwd 下建構成功、`createStorage` reject(診斷輸出 `errCode:'SQLITE_CANTOPEN'`)、工作夾無檔;**POSIX 之實際建檔未在本機實跑**(本機 win32,依 `path.posix.resolve` 之結果推得,標 INCONCLUSIVE;拒收判斷為純字串比對,與平台無關,修後兩平台行為一致)。
- **輸入空間表**(軸 A 形態 × 軸 B 方言與設定 × 軸 C 先後與副作用;格內為「應然:證據」):

  | 軸 A 形態 | 軸 B | 軸 C |
  |---|---|---|
  | NUL 於中間、結尾、開頭、僅 NUL、兩處、目錄之後、絕對路徑、副檔名之後、與 emoji 並存(9 形態) | sqlite:throw `…string contains NUL`(`unit-storage` R20-1);useEncryption 之 sqlite 同(R20-3) | 互為別名之兩名(a\0b、a\0c)皆拒(R20-1);api:10 函數 × 1 形態皆 reject 為固定詞彙且不建上層資料夾(`api-sqlite-open` `nul` 10 + R20-9 10) |
  | 恰為 `:memory:` | sqlite:throw `…not supported`(R20-2);不論 `logDetail`/`funLog`/`useStable`/`autoGenPk`/`logging`(R20-2);useEncryption 同(R20-3) | api:10 函數皆 reject 為固定詞彙、cwd 仍空(`memory` 10 + R20-9 10;POSIX 才有「不建檔」之鑑別力) |
  | 邊界(不拒):預設、`a.sqlite`、相對、絕對、`:memory:x`、`x:memory:`、`:MEMORY:`、前後空白、`./:memory:`、`:memory:/a.sqlite`、`file::memory:`、U+FFFD、emoji、CJK、無副檔名、字面反斜線加 0(19 形態) | sqlite:不 throw(R20-4);合格實例具完整 API | 正常檔之對照組仍全 resolve(`api-sqlite-open` `normalFile`、`parentCreatable` 各 10) |
  | 他方言(mssql、mysql、mariadb、postgres)× {NUL、`:memory:`}(8 格) | 不 throw(R20-5) | — |
  | 與 R13 並存 | 孤立代理 + NUL 同在 → 回報孤立代理;db、cl 之孤立代理先於 storage;dialect 無效先報 url(R20-6) | 拒收不改 `opt.storage`、不建任何檔案資料夾(R20-7) |

- **修正**:`src/WOrmReladb.mjs`:`storageRaw` 之註解、dialect 驗證之後新增 `if (dialect === 'sqlite') { chkOrmStr(storageRaw) … ; storageRaw === ':memory:' … }`,`opt.storage = path.resolve(opt.storage)` 自 dialect 驗證之前移到判斷之後;類別 JSDoc、`opt.storage` 之 `@param`;README〈Breaking changes: `opt.storage` of sqlite …〉與〈Well formed strings〉表增列。
- **測試**:`test/unit-storage.test.mjs`(51 案,不連線:R20-1 NUL 9 形態 + 別名、R20-2 `:memory:`、R20-3 固定詞彙與 useEncryption、R20-4 邊界 19 形態、R20-5 他方言、R20-6 順序、R20-7 不改動不建檔、R20-8 接線站點掃描〔`:memory:` 字面於 src 程式碼只一處;判斷在 dialect 之後、`path.resolve` 之前〕);`test/api-sqlite-open.test.mjs` 之 R20-9(`memory`、`nul` 形態各 10 函數經子行程,reject 為固定詞彙;不建檔不建夾各 10)與 R20-10(回歸守則:`opt.storage` 仍於建構時以 `path.resolve` 定為絕對路徑,建構後改 cwd 檔案仍落建構時之 cwd;因 `path.resolve` 之位置被搬動而補,變異 M14 由此案與 R20-8 掃描殺死);`test/unit-wellformed.test.mjs` 之盤點案 `chkOrmStr(` 於 `WOrmReladb.mjs` 改為 2 處,其註解去除正則改為只認行首之區塊註解(見已知限制②);`test/unit-diaglog.test.mjs` 之站點全集案:建構期 `throw new Error` 由 2 處改 4 處(本規則之 NUL 與 `:memory:` 為同類之建構期同步檢查,固定詞彙、不經 `diag.err`;**首輪全套唯一之紅即此案**,因改動範圍清單原漏列 `unit-diaglog`,已補)。
- **修前紅**(修前 `src` + 新測試,`quiet-run` 紀錄 `reladb-red`):51 案紅(`unit-storage` 20、`api-sqlite-open` 30〔`memory` 10、`nul` 10、`nul` 無副作用 10〕、`unit-wellformed` 1);綠者為回歸守則(邊界 19 形態與完整 API 1、他方言 8、順序 3、`memory` 無副作用〔win32 修前即不建檔,POSIX 才紅〕、既有案)。
- **變異**(`tmp/reladb/mutate.mjs`,結案時隨 `./tmp/` 清除,結果記於報告;先跑未變異基準〔`unit-storage`+`unit-wellformed`+`unit-diaglog` 514 綠、`api-sqlite-open` 104 綠、`unit-diaglog`+`api-diaglog` 37 綠,基準非全綠即中止:首輪因基準之 `unit-diaglog` 已紅而把 M14 之 api 紅誤判為殺死,補基準後重跑〕,再暫改 `src` 後跑 `unit-storage`+`unit-wellformed`+`unit-diaglog`〔關鍵者加 `api-sqlite-open`〕,事後還原並驗雜湊):15 個全數殺死、存活 0、未套用 0:NUL 判斷關閉、`:memory:` 判斷關閉、sqlite 條件恆真、改比對 `path.resolve` 後、放寬為含有、放寬為不分大小寫、`nul:false`、NUL 訊息回顯、只檢結尾 NUL、`:memory:` 訊息回顯、非 mssql 即檢、useEncryption 不檢、`path.resolve` 移到判斷之前、移除 `path.resolve`、判斷移到 dialect 驗證之前。
- **改動範圍 → 測試**:改 `WOrmReladb.mjs` 建構段(opt 預設值、孤立代理迴圈、dialect/url 解析、`path.resolve`)→ `unit-storage`、`unit-wellformed`、`unit-diaglog`(站點全集:建構期 `throw new Error` 共 6 處;第 557 項增 `readOptMember`、`chkOptReadable` 之 2 處,R23)、`unit-urlerr`、`api-sqlite-open`、`api-diaglog`(診斷輸出之儲存路徑遮罩取 `storageRaw` 與 `opt.storage`)。
- **盤點指令**:`rg -n "storageRaw" src/`(建構段之原值:定義 1、判斷 2、診斷之秘密路徑 1,另有說明註解行)、`rg -n ":memory:" src/ --glob "*.mjs"`(程式碼一處,餘為註解)、`rg -n "chkOrmStr\(" src/`(R13 之 `cvFind.mjs` 2 處,`WOrmReladb.mjs` 2 處)。判準:凡把呼叫端字串用作 sqlite 檔案名稱者,先經上列判斷;新增此類選項須補本節與測試。
- **已知限制**:①POSIX 平台之實跑未做(本機 win32):判斷為純字串比對,與平台無關;`memory` 之「cwd 仍空」案於 POSIX 才有鑑別力。②`unit-wellformed` 與本項新測試之註解去除正則曾為不限位置之 `/\/\*[\s\S]*?\*\//`,會被行註解內之 `<scheme>://***`(含 `/*`)誤觸發而把其後至下一個 `*/` 之程式碼整段吃掉(建構段之新程式碼因此被略過;本項已改兩處為只認行首之區塊註解);**`test/api-diaglog.test.mjs:104` 有同型寫法**(以空白取代註解後掃描 `console`),其盲區涵蓋 `WOrmReladb.mjs` 第 162–256 行(68 行程式碼)——**已於 reladb2(同日)修正**,見 R17-9。③sqlite 之路徑尚有他種不宜之字元(如 win32 之 `<>`、結尾點與空白),其成因為檔案系統限制而非本套件之別名風險,走 R19(開啟失敗 → settle),不在本規則。

## R21 MSSQL 連線預設加密:伺服器不協商加密時連線須失敗,不得以明文登入;測試設定之 `encrypt:false` 須註明原因(td01,2026-11-09;來源:外部依賴升版調研之 tedious 19.2.2 安全公告 GHSA-wj7m-ffj3-574h;依賴升至 `tedious ^20.3.8`)

- **規則**:①本套件所有 MSSQL 連線(站點全集見下表)**不設定、不外露任何連線加密選項**(`src/` 無 `dialectOptions`、`encrypt`、`trustServerCertificate`、`tedious`),實際值為依賴之預設:`encrypt: true`(tedious 之 Connection 預設選項,`tedious/lib/connection.js`)、`trustServerCertificate: true`(sequelize 6 之 mssql connection-manager 於 `connect()` 設定,**不驗證伺服器憑證**:防被動竊聽,不防主動中間人);②`tedious` 不得低於 20.3.7(`package.json` 宣告 `^20.3.8`;tedious 20 要求 Node >= 22);③伺服器於 PRELOGIN 回報不支援加密(NOT_SUP)、不加密(OFF)或省略 ENCRYPTION 欄時,連線失敗(驅動錯誤碼 `EENCRYPT`),各連線函數 reject(`createStorage` 為固定訊息 `can not create table: …`,R45-4),**不得送出 LOGIN7**(內含帳密);④**不得為了讓測試通過而把本套件預設改為不加密**;測試設定若須對驅動顯式 `encrypt: false`,僅限對照案(證明偵測器有效、證明查詢能分辨加密與否)或不支援加密之後端,並於該行或其前 3 行註明 `R21-8 encrypt:false: <原因>`,且 `src/` 不得出現該設定;本機測試容器(SQL Server 2022-latest)支援加密(實測 `encrypt_option = TRUE`),故測試設定不需 `encrypt:false`;⑤本套件未外露加密選項,呼叫端無法連至不支援加密之 MSSQL(使用端若有此需求,須另案新增**明確之選項**,預設仍加密;不在本規則)。
- **2027-01-01 更正(R49)**:`src/setLimits.mjs` 起給 `dialectOptions`,只含逾時之鍵(mssql 為 `connectTimeout`、`requestTimeout`、`cancelTimeout`);①之其餘與本條各項不變,不得加入任何加密選項。以下「無 `dialectOptions`」為 1.1.110 以前之情形。
- **成因**:tedious 20.3.7 前,預設 `encrypt: true` 下若伺服器於 PRELOGIN 回報 OFF/NOT_SUP 或省略 ENCRYPTION,驅動靜默不啟 TLS,以明文送出 LOGIN7(帳號、密碼為簡單編碼而非加密),`trustServerCertificate: false` 亦無法緩解,中間人可降級;20.3.7 起改為報錯。
- **各連線處之加密選項表**(站點全集;2026-11-09 讀碼與實測,依賴為 sequelize 6.37.1、tedious 20.3.8〔修前 19.2.2〕、w-auto-sequelize 1.0.62):

  | 站點 | 傳給 `new Sequelize` 之選項 | 實際 `encrypt` | 實際 `trustServerCertificate` | 升級後(伺服器不協商加密時) |
  |---|---|---|---|---|
  | `src/WOrmReladb.mjs:652` `initSequelize`(`new Sequelize(opt.db, username, password, optSeq)`;`optSeq` 為 `{ dialect, host, port, storage, logging, logQueryParameters, define }`,無 `dialectOptions`):`select`、`selectByPk`、`insert`、`insertBulk`、`save`、`del`、`delAll`(首次查詢時連線)、`createStorage`(`sync` 時連線)、`init()`(只建構 sequelize,不連線)、`genTransaction`(`sequelize.transaction()` 取連線) | 無 | `true`(tedious 預設) | `true`(`sequelize/lib/dialects/mssql/connection-manager.js:36`) | reject `SequelizeConnectionError`(`parent`/`original` 之 `code` 為 `EENCRYPT`);`createStorage` 為固定訊息;修前:靜默明文登入 |
  | `w-auto-sequelize` `src/auto-sequelize.js:29`(`new Sequelize(database, username, password, _.assign({}, options, { logging }))`;`options` 為 `{ dialect, directory, host, port, storage }`,`WAutoSequelize.mjs:72-82`),由本套件 `genModelsByDB`(`WOrmReladb.mjs:2130`)呼叫 | 無 | 同上 | 同上 | `genModelsByDB` reject(同上錯誤碼);修前:同上 |
  | 測試 `test/api-mssql.test.mjs`(經 `WOrmReladb`,url 不含選項;容器內 `sqlcmd -C` 只是 sqlcmd 自身之連線) | 無 | `true` | `true` | 容器支援加密:`api-tdsencrypt-real` 實測 `encrypt_option = TRUE` |
  | 手動腳本 `g-mssql*.mjs`(經 `WOrmReladb`,連 `localhost:1433`) | 無 | `true` | `true` | 未實連(本輪不動 `mssql-worm` 容器);其容器為同一 SQL Server 2022 映像,預期同上 |

- **輸入空間表**(軸 A 伺服器之 PRELOGIN 加密欄 × 軸 B 連線處 × 軸 C 驅動版本):A ∈ {NOT_SUP、OFF、省略(假伺服器)、ON(真容器)};B ∈ {`select`、`selectByPk`、`insert`、`insertBulk`、`save`、`del`、`delAll`、`createStorage`、`genTransaction`(經 `init()`)、`genModelsByDB`(假伺服器各 3 × 10 = 30 格;`init()` 本身不連線,探測 conns 0)、`init()` + `genTransaction`(真容器 1 格)};C ∈ {20.3.8(修後)、19.2.2(修前,以 `node --require` 導向)}。另 A × {驅動直連預設 3 格、驅動直連顯式 `encrypt:false` 對照 3 格}。**未涵蓋(刻意)**:`ENCRYPT_REQ`(伺服器要求加密)之假伺服器案(TLS 握手需完整實作,以真容器之 ON 路徑代表);TDS 8.0 `encrypt: 'strict'`(本套件不設);postgres、mysql、mariadb(驅動非本套件依賴)。
- **測試**:`test/api-tdsencrypt.test.mjs`(36 案,不需 docker:假 TDS 伺服器 `test/tools/fakeTds.mjs` 只回應 PRELOGIN;R21-1 對照 3、R21-2 驅動預設 3、R21-3 各連線函數 30;判定式為「伺服器只收到 PRELOGIN 封包 0x12,未收到 LOGIN7 0x10,收到之位元組不含編碼後與未編碼之密碼」,另斷言錯誤碼 `EENCRYPT`)、`test/api-tdsencrypt-real.mjs`(R21-7,自 `api-mssql.test.mjs` 以其容器呼叫:本套件之連線 `sys.dm_exec_connections.encrypt_option = 'TRUE'`,對照直連顯式 `encrypt:false` 者為 `'FALSE'`)、`test/unit-tdsencrypt.test.mjs`(14 案,不連線:R21-4 版本下限、R21-5 預設來源升級哨、R21-6 站點全集與無加密選項之 `src` 盤點含負向對照、R21-8 測試設定 `encrypt:false` 須註明原因)。
- **修前紅**(以 `node --require tmp/td01/redirect.cjs` 把 `require('tedious')` 導向 `npm i tedious@19.2.2 --prefix` 之副本,不動 `node_modules`):`api-tdsencrypt.test.mjs` 36 案中 33 紅(R21-2 3、R21-3 30;核心斷言「伺服器不應收到 LOGIN7」)、3 綠(R21-1 對照:證明修前確會送出且偵測器抓得到)。
- **盤點指令**:`rg -n "new Sequelize\(" src/`(須恰 1 處,`WOrmReladb.mjs`)、`rg -n "encrypt|trustServerCertificate|tedious" src/ --glob "*.mjs"`(程式碼須 0 處,註解不計)、`rg -n "dialectOptions" src/ --glob "*.mjs"`(程式碼只在 `setLimits.mjs`)、`rg -n "encrypt\s*:\s*false" test/`(僅 `api-tdsencrypt.test.mjs`、`api-tdsencrypt-real.mjs`,且各有 `R21-8 encrypt:false:` 註明;`unit-tdsencrypt.test.mjs` 內為判定式之範例字串)、`rg -n "new Sequelize\(" node_modules/w-auto-sequelize/src/`(須恰 1 處且無加密選項)、`rg -n '"version"' node_modules/tedious/package.json`(須 ≥ 20.3.7)。判準:新增或修改任何 MSSQL 連線處(含傳 `dialectOptions`、改 `optSeq`、新增連線函數、升 sequelize/tedious/w-auto-sequelize)須先更新上表並補測試。
- **已知限制**:①`trustServerCertificate: true` 為 sequelize 6 之預設,本套件未外露、未改:連線加密但不驗伺服器憑證,主動中間人(出示自有憑證者)不被偵測;②診斷輸出之 `safe.errCode` 對 `EENCRYPT` 目前為空(wsemi 之 mssql 錯誤碼清單 `_diagCodes.mjs` 無 `EENCRYPT`,只出 `errType: 'SequelizeConnectionError'`),原錯誤文字在 `opt.logDetail`/`opt.funLog` 之細節(已回饋,見 `sgud/feedback/feedback.md`);③`createStorage` 對連線失敗一律為 `can not create table: …`(R45-4),`EENCRYPT` 之連線失敗亦然;④`ENCRYPT_REQ` 假伺服器案與 TDS 8.0 strict 未涵蓋。

## R36 `opt.url` 之帳密以百分比編碼書寫,建構時各自解碼(第 1534 項,2026-12-24)

- **規則**:用到帳密者(非 sqlite 之四方言,與 `opt.useEncryption` 之 sqlite)依序:①方言之後不得另有 `://`,且以 `@` 切開,非 sqlite 須恰一個 `@`、加密之 sqlite 須沒有(無主機);②帳密段以 `:` 切開須恰兩段;③帳號、密碼各以 `decodeURIComponent` 解碼;④解碼失敗、解碼後含 NUL 或孤立代理碼元(wsemi `chkOrmStr`)者拒收。①至④皆拋 `invalid username or password in opt.url`,訊息經 `throwUrlErr` 而不含帳密。解碼後為空字串者沿用 `invalid username in opt.url`、`invalid password in opt.url`。主機與埠不解碼。
- **理由**:未編碼之 `@`、`:`、`://` 會使密碼被截短或主機取錯,其後之內容被靜默略去;同類驅動(`pg-connection-string`、`mongodb`)與下游組網址之寫法皆為編碼書寫。
- **加密之 sqlite 於設定密鑰失敗**:連線於第一道 `PRAGMA` 即已開啟,`initSequelize` 於 `catch` 內關閉所建之實例(`closeSq`),再拋出原錯誤(遮罩後);不關閉者檔案占用至行程結束。關閉失敗只輸出一則診斷(R34),不取代原錯誤。建構 `Sequelize` 即失敗者沒有新連線,不關閉任何實例。
  - **只操作所建之實例**:兩道 `PRAGMA`、匯入 model 與關閉皆以區域變數 `sq` 執行。沒有共用之實例變數(R43),故失敗時沒有需要還原者。
  - **範圍**:九個呼叫 `initSequelize` 之函數(`init`、`createStorage` 與未給 `option.instance` 之七函數)皆同:失敗後,呼叫端先前以 `init()` 取得之實例與其進行中之交易仍可使用與關閉,同時進行之其他呼叫不受影響。七函數之 `finally` 不關閉任何實例(`inited` 於初始化成功之後才設)。
- **不適用**:未加密之 sqlite 不使用帳密,不解析帳密段,不檢亦不解碼;`sqlite://`、`sqlite://:`、`sqlite://a:b` 皆可(2026-12-29,1.1.108 以前 `sqlite://` 被拒);只有方言名而沒有 `://` 者(`sqlite`)照舊拒絕。加密者照舊必須有帳密。`genModelsByDB` 之 `option.username`、`option.password` 不是網址之一部分,不解碼。
- **遮罩**:`getDiagSecrets` 之 `username`、`password` 各給陣列 `[網址內所寫者, 解碼後者]`,依索引成對,兩種形式於診斷細節、`error` 事件、逐筆 `err` 與 reject 之值皆遮(R17)。
- **對拍**(`pg-connection-string` 2.14.1、`mongodb` 7.10.1):以編碼書寫之 11 種密碼(`@ : / ? # % +`、空白、中文、單引號、字面之 `%40`)三者取得之帳密相同。未編碼之書寫不求一致:`%` 後非兩位十六進位者,本套件與 `mongodb` 拒收而 `pg` 照原樣;`%00` 只有本套件拒收。
- **盤點**:`rg -n "decodeURIComponent\(" src/` → 2 處(帳號、密碼,同一 `try` 內);`rg -n "credRaw" src/` → 程式碼 2 處(取原樣、`cfg.secrets`);`rg -n "opt\.url" src/WOrmReladb.mjs` 之讀取站點只在建構段。`rg -n "isCut" src/` → 2 處(取值、檢核)。判準:新增由網址取得之帳密用途者,一律用解碼後之變數,不再自 `opt.url` 切取。
- **測試**:`test/unit-urlcred.test.mjs`(五種方言解碼後交給 sequelize 之值〔於 `Sequelize` 建構之初取得,不需驅動〕、加密 sqlite 之 `PRAGMA key`、兩種形式之遮罩、`genModelsByDB` 不解碼、設定密鑰失敗時關閉連線、九個函數各於持有實例與進行中之交易時失敗、`init()` 失敗與另一次呼叫同時進行、兩次 `init()` 同時失敗;加密 sqlite 而 `storage` 開不了時九個函數皆 reject 而不停住、model 檔不存在時八個函數自行開啟之連線皆已關閉;不連網)、`test/unit-urlerr.test.mjs` S3(四種非 sqlite 方言與加密 sqlite 之 `@` 個數與另一個 `://`、無法解碼、NUL;訊息不含帳密)、`test/api-urlcred-real.mjs`(經 `api-mssql.test.mjs`,真實伺服器以含特殊字元之帳密登入成功、密碼錯誤而兩種形式皆不外帶)。
- **已知限制**:加密 sqlite 之案以未加密之驅動代替 `@journeyapps/sqlcipher`(預設不安裝),驗所送出之 `PRAGMA key` 敘述,未以真加密檔驗證。

## R40 決定儲存位置之設定給了而無效者拒絕,不改用預設(建構與 `genModelsByDB`;2026-12-27;統一規格 T14)

- **狀態**:已套(2026-12-27,ob1681 與修正輪 ob1681b,第 1681 項;晚於 1.1.106)。
- **成因**:`opt.url`、`opt.db`、`opt.cl`、`opt.storage`、`opt.fdModels` 給了而不是有內容之字串(數字、`URL` 物件、設成空字串之環境變數)時,原忽略而用預設,資料寫進預設之資料庫或 `./worm.db` 而沒有任何提示。
- **規則**:
  1. **未給**:`opt` 與五鍵為 `undefined`、`null` 者取預設。
  2. **五鍵無效**:給了而不是有內容之字串者拋 `invalid opt.<鍵>: must be a non-empty string`,不論方言是否用到該鍵。只有空白之字串照收。
  3. **`opt` 無效**:給了而不是物件者拋 `invalid opt: must be an object`。類別實例、無原型物件、模組命名空間、自訂標籤之物件與 `Proxy` 照收,繼承之鍵照讀;陣列、函數、`Map`、`Date`、包裝物件等內建型別不收。
  4. **時機與訊息**:建構時同步拋 `Error`,先於建立 `Sequelize`、任何連線與任何檔案;固定詞彙,不回顯輸入值。不可讀者(R23)、孤立代理(R13)、`opt.url` 解析失敗(R17-6)之訊息不變。
  5. **次序**:不可讀者於讀取各鍵時先報;其後依 db、cl、url、storage、fdModels 之序檢核本規則與孤立代理;再後為 `opt.url` 之解析與 R20。
  6. **每鍵只讀一次**:`pickLoc` 讀得之原值即檢核之值與使用之值(R30 V11)。
  - 規則 6 之補充(2026-12-29,R46):`opt.fdModels` 檢核後於建構時解析為絕對路徑(同 `opt.storage`);`genModelsByDB` 之輸出夾於呼叫當下解析;`genModelsByTabs` 之 `fd` 依同一檢核。
  7. **以點結尾之名稱**:`opt.storage`、`opt.fdModels` 之任一段(以 `/` 與 `\` 分段)以點結尾者拋 `invalid opt.<鍵>: must not end with a dot`,全平台一律;段落為 `.`、`..` 者照收。`opt.url`、`opt.db`、`opt.cl` 不組成路徑,不套。
  8. **以空白結尾之檔名**:`opt.storage` 之最末段以半形空白結尾者拋 `invalid opt.storage: must not end with a space`,全平台、各方言一律——Windows 上 sqlite 開檔時去除檔名之結尾空白,`k` 與 `k ` 為同一檔。最末段依 Windows 之路徑規則取(`path.win32.resolve`),`k /`、`k /.` 亦屬之。資料夾之名稱以空白結尾者(`a /k`)為另一處,照收;`opt.fdModels` 只為資料夾,不套。與規則 7 皆不合者報規則 7。
  9. **`genModelsByDB(option)` 之 `option.db`、`option.fdModels`、`option.storage`**:`undefined`、`null` 為未給,依序取建構時之 `opt.db`、`opt.fdModels` 與 `./worm.db`(R30 RD5);給了者之檢核與建構之同名鍵同一份(規則 2、7、8、10 與孤立代理;`option.dialect` 為 `sqlite` 時另有 R20),訊息以 `invalid option.<鍵>: ` 開頭。同步拋出(與該函數 `option` 不可讀者之通道相同),先於任何連線與建立資料夾,依 db、fdModels、storage 之序。
  10. **`file:` 開頭之 `opt.storage` 不套規則 7、8**,仍如原來經 `path.resolve`;`':memory:'` 之處置不變(R20)。
  11. **不適用**:`modelType`、`pk`、`autoGenPk`、`useStable`、`useEncryption`、`logging`、`logDetail`、`funLog`,可讀而型別不符者仍忽略並用預設。
- **單一擁有者**:`src/chkStoreOpt.mjs` 之 `chkOpt`、`getLoc`,與測試案例表 `test/tools/storeOptCases.mjs` 於 w-orm 系列各套件逐位元組相同(統一規格 T15),改其一須各套件同步;`opt` 是否為物件依 T15.5,內建型別之物件不收而不看標籤。不套規則 7 者由呼叫端以 `getLoc` 之第 4 引數(`noPath`)指定,不改共用檔。規則 8 為 `src/chkFileName.mjs`(預設匯出,供 w-orm-mdb 匯入,同 `chkStoreOpt.mjs`、`cvFind.mjs`),`getStorage` 為 `storage` 之唯一入口(建構與 `genModelsByDB` 共用),R20 之判定在 `chkStorageSqlite`。
- **盤點**:`rg -n "chkOpt\(|getLoc\(" src/WOrmReladb.mjs`(`chkOpt(` 1 處,先於各鍵之讀取;`getLoc(` 9 處:`getStorage` 內 3、建構 4、`genModelsByDB` 2;`src/genModelsByTabs.mjs` 另 1 處);`rg -n "getStorage\(|chkStorageSqlite\(" src/WOrmReladb.mjs`(呼叫各 2 處:建構與 `genModelsByDB`);`rg -n "must not end with a space'" src`(1,於 `src/chkFileName.mjs`);共用檔與他套件以統一規格 T15.1 之比對指令核對。
- **測試**:`test/unit-storeopt.test.mjs`(383 案,mssql 與 sqlite 各一輪:五鍵 × 無效值 15 種、`opt` 35 種、未給、照收之 `opt` 形式、名稱 24 種、`file:` 開頭者、`':memory:'`、每鍵讀取次數、多鍵次序;每一拒絕案同時斷言沒有建立 `Sequelize`、沒有連線、沒有建出檔案;檔名與資料夾名之結尾空白、`file:` 開頭而含孤立代理字元者)、`test/unit-gendb-loc.test.mjs`(106 案:規則 9 之三鍵 × 無效值、未給、照收者、次序、拒絕時沒有連線與資料夾);`unit-ctor-opt`、`unit-readable`、`unit-wellformed`、`unit-storage` 之相關案依本規則改寫。
- **已知限制**(不檢;①②載於 README):①Windows 上只有大小寫不同之 `opt.storage` 為同一檔。②SQL Server 比對資料庫名稱時不計結尾空白,`ab` 與 `ab ` 為同一資料庫。③`file:` 開頭之 `opt.storage` 於 Windows 上寫入名為 `file` 之檔之替代資料流,不同名稱仍可能為同一處。

## R43 每次初始化各自持有自己之實例,關閉逐實例(2026-12-29,kb1774)

- **狀態**:已套(晚於 1.1.108)。
- **成因**:原以一個共用變數存放目前之 sequelize 實例:關閉其一或未給 `option.instance` 之呼叫結束後,其他實例即被判為已關閉;`useStable` 為 `false` 而並行者,後開者蓋掉前者而使前者不被關閉,sqlite 檔無法刪除。
- **規則**(編號同測試之 R43-1 至 R43-3):
  1. **每次 `init()`、`createStorage()` 與各函數自行初始化者各自持有自己之實例**(`initSequelize` 內之區域變數 `sq`),`close()` 只關閉自己之實例,可重複呼叫:已關閉者直接返回,關閉進行中者共用同一次,關閉失敗者仍視為未關閉而可再呼叫。
  2. **「實例已關閉」逐實例判定**:狀態記於模組層之 `closeds`(WeakMap,鍵為實例之 `close` 函數,故其淺複本與由另一個操作物件取得者亦認得);認不出者以本物件有無尚未關閉之實例判定。`genTransaction` 取最近一次**初始化成功**之 `init()` 而仍開啟者(`sqOpens`,於初始化成功後才列入:進行中者與失敗者〔含回傳 `{ err }` 者〕皆不計),沒有者為既有之 `invalid sequelize`。
  3. **`createStorage()` 於 `useStable` 時進佇列**;`init()`、`genTransaction()` 不進佇列(持有交易或 hook 內須能呼叫)。並行者皆正常完成,結束後沒有開啟中之連線。
- **原共用變數與 `sqPrevs` 所守住之情形,於新結構下皆不發生**:①初始化失敗須還原呼叫端先前之實例——沒有共用變數,先前之實例不受影響;②兩次 `init()` 同時失敗之連鎖還原——各自關閉自己之 `sq`;③不得還原為已關閉者——不還原;④關閉時之實例可能已被另一次呼叫換掉——關閉函數綁定自己之 `sq`。前二者由 `unit-urlcred` 之九函數各於持有實例與進行中之交易時失敗、兩次 `init()` 同時失敗之案守住。
- **站點**:`rg -n "initSequelize\(" src/WOrmReladb.mjs` → 10 處 = 定義 1 + 七函數與 `createStorage`、`init` 各 1;`rg -n "closeSq\(" src/WOrmReladb.mjs` → 3 處 = 定義 1 + 初始化失敗 1 + `genClose` 1。
- **測試**:`test/api-callsnap.mjs` 之〈逐實例之開關〉段(經 `api-callsnap-sqlite.test.mjs`、`api-mssql.test.mjs`)、`test/unit-urlcred.test.mjs`。
