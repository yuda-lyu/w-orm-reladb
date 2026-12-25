# 累積經驗(較早之章節)

本檔由 `experience.md` 抽出,索引見該檔。

## 第 557 項(2026-11-20,主鍵給了而非有效值即拒絕 R22、讀取即拋錯之輸入 R23;探測、變異與修前對照之腳本在 `./tmp/oro557g/` 結案時清除,證據在主控任務夾之 `agent-out/oro557g-evidence/`)

- **共同規則之前提要先對照本庫之主鍵契約**〔第一輪(oro557g)之作法;全族對齊輪(oro557g2)已由主控裁定更正:共同規則一第 6 點「型別化後端之例外」,有限數字維持有效、`new String`/`new Number` 改為拒絕不拆包裝,見下〈全族對齊輪〉〕:全族共同規則一以「主鍵須為字串」為前提(數字、`new String` 亦拒),本庫之主鍵欄型別依 model 為字串、整數、DECIMAL 類(R8),且 `new String`/`new Number` 拆包裝(R13、w-orm-mdb 之 `normPk` 深引用契約)。逐字套用會使整數主鍵欄無法以數字寫入。處置:以「既非字串亦非有限數字」為界(`isGivenNotPk`),訊息以 `not a string` 起首,與全族詞彙可前綴比對;差異列需裁示,不自行改 R8。
- **先實測再補**:修前探測 647 格(入口 × 輸入 × 位置)才確定真正之缺陷:①`autoGenPk` 為 true 時 8 種「給了而非有效」之主鍵(布林、物件、陣列、`NaN`、`Infinity`、`1n`、`Symbol`、`Date`)被換成新主鍵(`snap` 先複製,三種不可讀者死於 `cloneDeep`,到不了 `procPk`);②建構之 10 成員對不可讀之值靜默用預設;③七函數之 `option` 讀取在 try 之外,reject 但不發 `error` 事件。`data` 容器不可讀者**已被 `snap` 之 `cloneDeep` 擋下**(原例外文字、無事件),`iseobj`/`isearr` 之 false 分支只對「複製時可讀、其後才拋錯」之原型存取器可達。
- **探針位置之取捨**:共同規則要求探針置於判斷函數回 false 之後。本庫之 `data` 與 `pk` 不是先經判斷函數才出事,而是複製(`cloneDeep`)與拆包裝(`normPk` 之 `unwrap`)先拋錯,故探針放在**拋錯之後**(`snap` 之 catch、`selectByPk` 之 catch、`chkWf` 之 catch),有效輸入完全不多讀;四入口之 `iseobj`/`isearr` 判無效之分支內仍置同一探針(寫入入口只有經 `useStable` 佇列延後 + 復位旗標之原型存取器可構造)。
- **測試構造「複製後才拋錯」之 data**:`Object.create(proto, { id, name })`,`proto` 之 `Symbol.toStringTag` 存取器於旗標 `armed` 為 false 時回 `'Object'`(`cloneDeep` 須得 `[object Object]` 才複製,回其他標籤會得 `{}`),呼叫 `w.insert(d)` 後同步設 `armed = true`(`pmQueue` 於執行前 `await delay(1)`),函數體內之 `iseobj(複本)` 方才拋錯。非 useStable 之同步路徑構造不出。
- **經原型存取器取得之不可讀 id**:`Object.create({ get id() { return hostile } }, { name })`——`cloneDeep` 只複製自有屬性,`get(v, 'id')` 才觸發存取器;`chkWf` 之 strictPk 於讀取處(`get(v, pk)`、`unwrap`)捕捉任何拋錯(已撤銷之 Proxy、`Symbol.toStringTag` 拋錯、存取器拋錯、自訂 `valueOf` 拋錯)而歸入 R22 之拒絕(固定詞彙,不含原例外文字;共同規則四.2 於 05:5x 更正為「轉固定詞彙」,初版依舊文「維持原文字」,經複審發現後改正);`keysThrow` 可讀而非字串、非數字 → 同拒絕。自有屬性者死於 `cloneDeep`(維持原通道,R23 第③點)。
- **共同規則會在執行中被更新**:任務書指向之 `common-rules.md` 於本輪執行中(05:5x)被主控更正過一條(四.2),我於開工時讀到的是舊版;完成前應再讀一次共同規則並比對差異,而非只靠開工時之理解。複審子代理讀到新版才抓到不符。
- **工作樹行尾不一致**:`src/WOrmReladb.mjs`、`src/genModelsByTabs.mjs`、`README.md` 為 CRLF,`src/cvFind.mjs`、`test/*`、`sgud/*` 為 LF(`git ls-files --eol`);變異腳本之多行 `find` 須依目標檔之行尾轉換(`\n` → `\r\n`),否則整批「未套用」;`Edit` 工具保留各檔既有行尾。測試之原始碼盤點讀檔後先 `replace(/\r\n/g, '\n')`。
- **等價變異**:`isGivenNotPk` 之 `u === ''` 子句多餘(字串於其後之 `typeof u === 'string'` 即回 false),拿掉它之變異必然存活;改以「字串分支回 `u === ''`」變異驗證 `''` 屬未帶。
- **變異副本不經 quiet-run 逐次取鎖**:整支變異腳本包在單一 `quiet-run --lock` 內,腳本自己 `spawnSync` 直接呼叫 `node_modules/mocha/bin/mocha.js`(`--bail` 加速),副本放 `./tmp/oro557g/mut/`(`src`、`models`、新增之測試與輔助),上層之 `node_modules` 經向上查找解析,不需目錄連結。

## 第 557 項全族對齊輪(oro557g2,2026-11-20;A3、A6 與第 528 項;探測、變異、量測之腳本在 `./tmp/oro557g2/` 結案時清除,證據在主控任務夾之 `agent-out/oro557g2-evidence/`)

- **A6 刪 `unwrap` 後讀取面變小**:物件主鍵不再被讀(不讀標籤、不呼叫 `valueOf`),`chkWf` 之 try/catch 只剩原型存取器;`selectByPk` 之不可讀改為 `normPk` 判無效之後才對 object/function 之 pk 以 `chkReadable` 分辨(有效之字串與數字為原始值,不經探針)。上一輪「拆包裝拋錯者歸入拒絕/固定詞彙」之測試全數改釘為「不拆包裝、`valueOf` 不被呼叫、回 `null`/拒絕」。
- **A3 是縮 catch 而非加分辨**:`snap` 之 catch 一律 `procUnreadableData`,複製階段之 `Promise.reject(diag.err(err))` 一路消失,`isUnreadableData` 只剩四寫入入口於「判斷函數判複本無效之後」之探針(複本之元素已是資料屬性,故其「陣列長 1 自讀 `[0]`」分支不可達而移除;只對有狀態之原型存取器、原型為 Proxy 之 `ownKeys` 陷阱可達,以 `armed` 旗標與 `Object.create(new Proxy(...))` 構造)。**連帶相依易漏**:`api-diaglog-wire` 之 snap 案(複製階段外來錯誤經遮罩副本交出)與 `unit-diaglog` 之站點全集案(`diag.err` 5→4 處)皆釘著舊通道;只跑自己改過之測試會漏,改行為前先以 Grep 找釘住舊訊息或舊站點之測試(`snap`、`diag.err`、原例外文字如 `boom`),並於完工前跑全套;唯讀複審者讀碼發現 `api-diaglog-wire` 之遺漏。
- **`cloneDeep` 對包裝物件之複製行為不同**:`new String` 之複製走 `toString`(不呼叫 `valueOf`),`new Number` 之複製會求其 `valueOf`(`new Ctor(object)` 之數值轉換),故「`valueOf` 不被呼叫」只對**主鍵判定階段**成立;`new Number` 帶拋錯 `valueOf` 之 `id` 於複製階段即拋,屬 A3(`invalid data`)而非 R22(`invalid id`)。文件寫「不呼叫」前先讀 `_initCloneByTag.js` 確認範圍。
- **變異之殺死來源要分行為層與原始碼盤點**:變異腳本以 `--bail` 且 unit 先跑時,盤點案(原始碼掃描)先失敗,所有變異都記為「盤點案殺死」而不證明行為測試鑑別得出;另以 `MUT_BEHAVIOR=1`(`--grep 站點盤點 --invert`,行為測試優先)再跑一次,才得行為層結果。
- **第 528 項(mssql 巢狀 `$and` 4 × 999 逾時)之量法**:自建 SQL Server 2022 容器,每次用相異之字面值(防計畫快取),以 `sequelize.query` 直送平鋪 SQL 對照:同欄 `<>` 連鎖之編譯成本約 1000 項以上陡升、近似 n²(1500 項 2.4 秒、3000 項約 10 秒、3992 項約 25 秒);`NOT IN` 展開為同一連鎖故不改善(單層 998 項 `NOT IN` 反慢於 `<>` 連鎖),結論為 SQL Server 編譯成本而非本套件轉譯成本,詳 R24。測試端放寬 tedious 之 `requestTimeout` 不需改 `src`:改 `sequelize.connectionManager.config.dialectOptions` 後 `pool.destroyAllNow()` 汰換連線(連線建立時才讀該設定),以 `WAITFOR DELAY '00:00:20'` 驗證設定生效;容器自建自毀,移除用 `docker rm -f -v` 並回驗。本機有他套件之測試容器並行,量測非嚴格閒置,數字僅供量級。
- **不在測試執行中複製 `./test`**:全套(`mocha --parallel`)執行期間以 `fs.cpSync('./test', …)` 建「修前紅」工作副本,會讀取 `test/_tmp/<案名>/` 內正被測試使用之檔,致 `api-diaglog-gen` 之 `after` hook `EPERM`(Windows 檔案共享衝突);複製之 `filter` 以 `s.includes('/test/_tmp')` 排除無效(Windows 之路徑為 `test\_tmp`,正規化後無前導 `/`)。工作副本應於無測試執行時建立,並以路徑段(`path.sep` 切割)比對排除。另:紅副本須含 `node_modules/wsemi/package.json` 可及之位置(`unit-diaglog` 讀之),否則出現與行為無關之人為紅。
- **變異之執行時間取決於檔案順序**:`--bail` 下殺死者之耗時 = 其前所有通過之測試檔耗時;行為測試優先時應把快的單元檔排前、慢的 `api-*` 排後(`api-readable` 約 1 分、`api-pkgiven` 驅動約 2 分),否則 60 個變異各多耗數分鐘。

## 第 569 項(2026-11-20,主鍵只認自有可列舉之資料屬性 R25;探測、變異與修前對照之腳本在 `./tmp/orl569/` 結案時清除,證據在主控任務夾之 `agent-out/orl569-evidence/`)

- **他庫之缺陷形狀不可直接套**:lowdb 之缺陷是「寫入無 id 欄之列」(序列化只存自有屬性);本庫之 `normPks` 以 `v[opt.pk] = r.v` 把讀得之繼承值**寫成自有屬性**,故缺陷形狀是「以繼承值為主鍵寫入、更新、刪除」,另有類別 `get id()` / frozen 原型之**原生 `TypeError`**(寫回賦值)。先以探針對 HEAD 副本(`git archive HEAD src models | tar -x -C tmp/<輪>/old`,探針以參數指向 `src` 路徑)實測修前,再依實測定處置,不憑參考實作。
- **「繼承 ≡ 鍵不存在」是最強之鑑別式**:探針對每個 (入口, autoGenPk, 有無同值列) 比對各繼承/不可列舉形狀與「鍵不存在」之結果(`invariant.mjs`),修後 160 格 0 差;修前 124 格差。測試亦以此為斷言基礎(預期由規格推出,非現狀指紋)。自有可列舉形狀另以修前修後逐格相同(64 格)釘住「規則以外不變」。
- **站點全集**:讀取列之主鍵欄共 5 處(`chkWf`、`procPk`、`normPks`、`saveOne`、`del` 迴圈);`normPks`、`saveOne` 於 `procPk` 之後讀,已為自有值,故只改 `chkWf`(遮蔽)、`procPk`(補值)、`del` 迴圈(拒絕)三處與 `setPk`。`chkWf` 先於 `procPk`,故必須在 `chkWf` 內遮蔽繼承值,否則繼承之 `NUL` 字串/物件會先被 R13/R22 拒絕(與鍵不存在之處置不同)。
- **「判定不多讀」之測法**:①直接呼叫 `chkWf`,以 `Proxy` 之 `getOwnPropertyDescriptor` 陷阱計描述子查詢(未帶值 0 次、給了 1 次)與 `get` 陷阱計讀取;②經公開入口(列已被 `snap` 複製,Proxy 不保留)以暫時替換 `Object.prototype.propertyIsEnumerable` 計「以主鍵欄名查具探針標記之列」之次數(`autoGenPk` 為 false 且值未帶者必為 0)。順序變異(先查描述子)於三站點各被殺死。
- **只跑自己新增之測試會漏既有測試之連帶紅**:第一版(只在 `chkWf` 遮蔽 `pv`)時,自己新增之 1652 案全綠,全套卻有 36 紅,皆在 `api-pkgiven`「經原型存取器取得且為 revoked/tagThrow/keysThrow」(18 案 × 2 後端)——原型之**可列舉**存取器回傳不可讀物件時,`chkOrmData` 走訪繼承之可列舉屬性而讀取該值,拋原例外文字(甚至含 `KEYS-SECRET`)或成功寫入。改動「讀值」之判定前,先 Grep 釘住舊行為之既有測試(本次之關鍵字:`原型存取器`、`get id()`、`HOSTILE`),並於完工前跑全套。處置:`chkWf` 對繼承者以 `shadowPk` 檢視餵給 `chkOrmData`(自有同名遮蔽繼承者為其既有語意),該 18 案依規則更正為「視為未帶」。
- **`chkOrmData` 走訪含繼承可列舉屬性**:類別原型之 getter 為不可列舉,不受影響;物件字面值原型上之 getter 與繼承之資料屬性為可列舉,會被走訪(含巢狀)。Map/Set/Error/陣列依內部槽判型,`Object.create` 後會失去內部槽,故 `shadowPk` 只對 `[object Object]` 之非陣列物件建立檢視,其餘維持原走訪(以 Map 子類別單元測試釘住;去除守衛之變異 M17 轉紅)。
- **行尾**:`src/WOrmReladb.mjs`、`README.md` 為 CRLF,`src/cvFind.mjs`、`test/*`、`sgud/*` 為 LF;`Edit` 保留各檔既有行尾(改後以 Grep `\r$` 計數核對 CRLF 檔全為 CRLF)。變異腳本之 `from` 字串皆為單行,不受行尾影響。
- **變異之安排**:16 個變異包在 2 次 `quiet-run --lock`(各約 7 分鐘,不超過 15 分鐘),腳本自行 `spawnSync` mocha(sqlite 版 `api-pkown` + `unit-pkown`,約 40 秒/個),副本 `tmp/orl569/mut/`。`M09`(`hasOwnProperty` 取代 `propertyIsEnumerable`)於 API 層為等價(`cloneDeep` 不複製不可列舉鍵),靠 `unit-pkown` 之不可列舉形狀殺死。

## 第 846 項(2026-12-04,曆法判定改用 wsemi `isday`/`istimems`,R26;探測、對拍、變異腳本在 `./tmp/rwor/` 結案時清除,紀錄在主控任務夾之 `agent-out/rwor-修正報告.md`)

- **換掉自寫判定前先比邊界**:wsemi 之 `isday`/`istimems` 收年 0000(本套件限 1–9999),直接代換會放寬查詢條件,必須併 `inYearRange`;帶時區字串之時分秒仍由 `Date.parse` 判(V8 收 `24:00:00`),不要順手改用 `istimeTZ` 收嚴(會改查詢條件)。
- **`parseNoTzLocal` 換不掉**(當時;wsemi 1.9.98 新增 `time2msTZ` 後已換,見第 866 項):它的拒收(夏令跳過、整日跳過之日)是主機時區之性質,wsemi 之判定函數刻意不經主機時區。
- **子行程多時區之期望值勿釘 sequelize 之 DATEONLY SQL 文字**:sequelize 以 moment 在主機本地時間格式化 DATEONLY,整日跳過之日(Pacific/Apia 2011-12-30)會位移一日(改前碼亦同);只斷言受理與否。
- **「行為不變」之重構怎麼證**:新舊兩版同一程序匯入,固定種子之隨機輸入(含越界年月日時分秒)在 8 個時區子行程對拍,並先以 3 種變異驗工具抓得到差異;修前紅只有結構守門案。
- **打包副作用**:`isday`/`istimems` 之 `assertDayjs` 使 dist 內嵌 dayjs(+約 9 KB)。
- **乾淨目錄驗包**:npm 擋安裝腳本,`sqlite3` 原生 binding 不會自建,`Could not locate the bindings file`;把本套件 `node_modules/sqlite3/build/Release/node_sqlite3.node`(同版)複製過去再跑。

## 第 846 項補輪(2026-12-04,帶時區字串之時分秒,R27)

- **V8 對帶時區字串之超界值**:ISO 寫法只收 `24:00[:00[.000]]`(讀作次日),分/秒 60、時 25 解析失敗;但舊式寫法(`… 23:59:60 GMT`)會把秒 60 吞掉讀成 23:59:00;moment 同樣收 24:00。寫入側(`new Date`/moment)受理之寫法遠多於條件側(`reIsoTz`),時分秒檢核須以「字串結尾之時區指示」認定,不能只套條件側之文法。
- **寫入側物件值**:`new Date(obj)` 走 ToPrimitive(default),陣列、`String` 包裝、自訂 `toString` 都能帶入帶時區字串;檢核與建構須取同一次原始值(`Date.prototype[Symbol.toPrimitive].call(obj, 'number')` 即一般物件之 OrdinaryToPrimitive);跨 realm `Date` 以時間內部槽辨認(否則經 `toString` 遺失毫秒)。
- **同一 `w` 之無 instance 呼叫會關掉共用之 sequelize**:測試套組持有 `ins` 時,所有呼叫都要帶 `cs`,否則其後之案全報 `instance is closed`(新案一條漏帶即連鎖 73 紅)。
- **只測「越界須拒」驗不到取值路徑**:自訂 `Symbol.toPrimitive` 被忽略時會因別的理由照樣被拒,須併「合法值須受理」之案(變異 M12)。

## 第 846 項補輪二次(2026-12-04,寫入側日期字串須合法,R27)

- **JavaScript 進位之寫法遠多於 ISO**:`2024/02/30`、`02/30/2024`、`30 Feb 2024`、`Feb 30, 24`、`+002024-02-30` 全被寫成 03-01;上一輪只列了兩例,需先實測「受理寫法 × 不存在日期」之全表再定範圍。
- **不解析寫法而判日期存在**:把日期部分之 29/30/31 換成 28(與 27)交同一解析器,兩次之日皆隨之改變即為日欄(28 日必存在),取其年月再以 `isday` 判原日;只做一次替換會把年份欄 31 誤當日欄(`2/28/31`)。時間與時區字樣須先剔除(否則時區換算使日偏移,負偏移時區才現形——本機 +8 之單元測試看不出,要子行程多時區)。
- **「結果等價」的步驟可能是效能必需**:剔括號對結果無影響,但不剔時註解內大量數字使迴圈次數無界。
- **覆蓋檢查比對拍更能抓漏**:產生器自帶「此值是否合法」,要求不合法者新版零受理(escape=0);首跑 1488 個漏網全是產生器自身之判定錯(寫法未寫出秒、V8 把 32 當年份),須逐一看樣本才能改產生器而非改判準。

## 第 866 項(2026-12-04,`'local'` 改經 wsemi `time2msTZ`,R28;對拍、變異、探測腳本在 `./tmp/or866/` 結案時清除,紀錄在主控任務夾之 `agent-out/or866-修正報告.md`)

- **`'reject'` 不能單用**:它對空窗與重疊皆回 `null`,本套件規格是「空窗拒收、重疊取較早者」;`'earlier'` 與 `'compatible'` 只在空窗時不同,故以「`'reject'` 為 null 時比此兩者」區分。**另須比 `'later'`**(外審 neon F1):`time2msTZ` 只取 ±1 日之偏移為候選,48 小時內轉換兩次而回原偏移之時區(合成)會使三者相同而被誤當重疊、回傳錯誤瞬間;真重疊時 `'later'` 必不同。合成時區以替換 `Intl.DateTimeFormat`(帶該名稱之有參數呼叫回傳自訂 `formatToParts`)即可重現。
- **主機時區名每次呼叫取很貴**:`Intl.DateTimeFormat().resolvedOptions()` 本機實測約 0.12 毫秒/次、`time2msTZ` 約 0.04 毫秒/次(舊 `new Date` 約 0.0003 毫秒);逐值取名時 `$in` 一萬筆即多 1 秒以上,改為每次轉譯取一次。
- **Intl 不認得之 TZ**:Windows 上 `TZ=Foo/Bar`、POSIX 字串(`XYZ-3`)、空字串時 `resolvedOptions().timeZone` 為 `Etc/Unknown`(Intl 不收)而 `Date` 退回 UTC;舊寫法因此把牆上時間當 UTC,新寫法拒收。Linux 上 ICU 可能改讀 `/etc/localtime`,測試依子行程回報之名稱是否可用定期望,兩支皆斷言。
- **對拍出現之差異先問「舊值穩不穩定」**:全時區對拍 163 組不同,看似新版錯;以全新子行程逐組重跑舊版,163 組皆等於新值——舊版 `new Date(本地分量)` 之結果依同一行程先前之 `Date` 存取(V8 日期快取)而變。對拍工具若在同一行程連跑大量時區與轉換,舊版之「基準」本身可能不是定值。
- **單元測試替換 `Intl.DateTimeFormat`**:只攔無參數呼叫(取主機時區名),有參數者轉給原建構子(wsemi 之 `time2msTZ` 以 `new Intl.DateTimeFormat('en-US', {...})` 建格式器並快取),`finally` 還原;可決定性地測「取不到」之各形態與「每次轉譯取一次」之次數。

## 第 913 項(2026-12-05,依賴下限斷言之版號位數)

- **版本下限不以「假設位數」之正則判**:原斷言只認兩位數修訂號,`wsemi` 升到 1.9.103 即誤紅(`^2.0.0`、`^1.10.0` 同樣誤紅);改解析宣告之 `x.y.z` 逐段數值比較。
- **`strCompareForVersion` 取字串中第一個 `x.y.z`**:直接餵 `package.json` 宣告,`<1.9.103` 或帶版號之 git 網址會被當成下限而假綠;須先以首尾錨定之樣式取出下限,取不到即判失敗(單點變異:去掉錨點則 4 種寫法假綠)。
