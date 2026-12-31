# 規則帳本:各等待之上限

本檔為 `rulebook.md` 之分冊,總說明、索引與已知限制見該檔。

## R49 等待資料庫之各步皆有上限,逾時之錯誤說得出是否確定未生效(2027-01-01;rt1554)

- **狀態**:已套(晚於 1.1.110)。
- **成因**:mssql 之連線與每句皆為驅動之預設 15 秒而使用端改不了,較久之查詢必失敗;驅動回報之逾時對寫入而言不能證明未生效,使用端無從得知可否重送;伺服器連取消都不回應時,`save`、`del` 逐筆各等一次。postgres、mysql、mariadb 之每句沒有上限。
- **規則**:
  1. **選項**:`opt.connectTimeoutMs`(預設 30000)、`opt.queryTimeoutMs`(預設 300000;每一句,不是整個呼叫)。有效值為 1 至 2147483647 之整數或其數字字串(wsemi `iseint` 之 `use: 'timer'`),其餘一律用預設,不表示無上限;讀取即拋錯者建構時拒絕(R23);建構時取值,其後改 `opt` 無效。名稱與預設同 w-orm-postgresql、w-orm-mongodb。
  2. **上限屬實例**:施於建立該實例時之 sequelize(連線管理與 `dialect.Query` 之逐實例覆寫,不改 sequelize 與驅動本身),故 `option.instance`、`option.transaction` 由他物件建立者依其建立時之設定。
  3. **兩層不同時到期,相差 `GAP` 5 秒**:每一句由伺服器(postgres `statement_timeout`)或驅動(mssql `requestTimeout`)於 `queryTimeoutMs` 先取消,取消之回覆再 5 秒仍未到者由本套件中斷連線。連線則由本套件於 `connectTimeoutMs` 先到,驅動自己之連線上限設為加 5 秒。同時到期會把確定未生效者變成不明。選項逾 2147483647 減 `GAP` 者,先到之一層以該差值計,使兩層皆在計時器上限內。
  4. **錯誤分兩類**:
     - `code` 為 `'TIMEOUT'` 者為本套件之逾時,訊息為固定詞彙:`connection timeout`、`pool timeout`(未送出)、`query timeout`、`commit timeout`(結果不明,須先查)。沿用 sequelize 之錯誤類別(`ConnectionError`、`ConnectionAcquireTimeoutError`、`DatabaseError`)。
     - 確定未生效者原樣轉出:postgres 之 `57014`;mssql 之 `ETIMEOUT` 只限未寫入資料之語句(`SELECT`、`BEGIN`),以及已由本套件回滾之多筆 `insert`、`insertBulk`(`toCanceled`)。
     - **mssql 單句寫入之驅動取消為 `query timeout`**:驅動於取消送達後丟棄該句之結果,語句恰於取消前完成者所得之錯誤相同(於語句將完成之際取消,得 `ETIMEOUT` 者 94 次中 35 次資料已寫入;SQL Server 2022),故無從分辨,以保守一側處理。連線未中斷,照常使用。
  5. **是否為本套件之逾時以物件身分判定**(`WeakSet`),由 wsemi `pmTimeout` 之 `onTrace` 之 `timeout` 事件登記;不比對 `err.code`,驅動或使用端拋出之值也可能帶同樣代碼。
  6. **連線階段**含登入、連線後 sequelize 自送之設定(postgres)與首次連線之版本查詢(mssql);以任何原因失敗者皆中斷該連線,驅動與 sequelize 於此階段失敗時不一定關閉。
  7. **連線因逾時中斷後**:該連線之其後語句立即拋同一錯誤而不送出;池內於其前建立之閒置連線不再使用(伺服器停擺時各條皆須再等一次)。呼叫端之交易內者,交易隨連線作廢,`save`、`del` 整批 reject(`isBatchLevelError`);未給交易者只有該筆 `ok: 0`,其餘以新連線照常;無法再連線者整批 reject,不逐筆各等一次。
  8. **同一連線之語句依序執行**,前一句落定才開始計時,排隊之時間不計入。
  9. **關閉**:postgres 逾 5 秒者銷毀連線,視為已關閉而只輸出一則 `sequelize close failed` 診斷;mssql 之關閉為直接銷毀,不須等待。
  10. **取連線池**:上限為 60 秒(sequelize 之預設),`connectTimeoutMs` 加 5 秒較長者用之;等待連線池含建立連線之時間,較短則連線上限到不了。
  11. **`createStorage` 逾時者**交出該錯誤,其他原因之建表失敗仍為固定文字(R45-4)。
  12. **sqlite 不適用**:鎖定之等待為 sequelize 之重試(約 6 秒),不給任何設定,行為不變。**mysql、mariadb** 只把 `connectTimeoutMs` 傳給驅動之 `connectTimeout`,不由本套件中斷(驅動未隨本套件安裝,無從實測)。**`genModelsByDB`** 之連線由 w-auto-sequelize 建立,兩選項傳不進去,依驅動之預設。
- **等待 × 資料庫之全表**(由誰執行、到時之結果與代碼、連線是否可用)載於 README〈Waiting limits〉,改動任一格須同改該表。
- **單一擁有者**:`src/setLimits.mjs`(`getLimitOpts` 給設定、`setLimits` 接線、`isTimeout`、`isConnCut`、`toCanceled` 供 `src/WOrmReladb.mjs` 判讀)。`dialectOptions` 只含逾時之鍵,不得加入加密選項(R21)。
- **盤點指令**(各須恰為所註之數):
  - `rg -n "pmTimeout\(" src` → 1(`setLimits.mjs`)
  - `rg -n "getLimitOpts\(|setLimits\(" src/WOrmReladb.mjs` → 2(皆於 `initSequelize`)
  - `rg -n "isBatchLevelError\(" src/WOrmReladb.mjs` → 3(定義 1、`save` 與 `del` 各 1)
- **測試**:
  - `test/unit-timeout.test.mjs`:驅動之替身(`test/tools/stubDrivers.mjs`)與假時鐘,驗到期之時刻、結果與連線之處置;選項之邊界;mssql、postgres 各一輪,mysql、mariadb 只驗所傳之設定。
  - `test/api-timeout.test.mjs`:真 tedious 對不回應之假伺服器(`test/tools/fakeTds.mjs` 之 `startMuteTds`;連線、登入、語句、取消、提交五種)× 公開函數,各於獨立子行程;`genModelsByDB` 依驅動預設落定。
  - `test/api-timeout-real.mjs`(由 `api-mssql.test.mjs` 引入):真 SQL Server 之鎖定等候、`WAITFOR DELAY`、多筆寫入中途逾時一筆不留、逾時後同一實例與交易可用。
- **已知限制**:
  1. 呼叫端未提交亦未回滾之交易,`instance.close()` 一直等它歸還連線,沒有上限(sequelize 之行為;改前亦同)。
  2. postgres 之多筆 `insert` 不包交易(R33),中途逾時者其前各筆已寫入。
  3. postgres 以真 `pg` 8.23.1 與 PostgreSQL 17 一次性實測(上限、取消、交易內、連線不回應、取消不回應),不在自動測試內;關閉不回應只有替身之案。mysql、mariadb 未實測。
- **升級時**:改 sequelize、tedious 之版本,或改 `initSequelize`、`runInTx`、`isBatchLevelError` → 上列三檔與 `api-mssql`。`setLimits` 依賴 sequelize 6 之 `connectionManager.getConnection/connect/disconnect/validate/lib/pool` 與 `dialect.Query` 之逐實例性質。
