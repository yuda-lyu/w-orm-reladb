import path from 'path'
import Sequelize from 'sequelize'
import cloneDeep from 'lodash-es/cloneDeep.js'
import get from 'lodash-es/get.js'
import map from 'lodash-es/map.js'
import size from 'lodash-es/size.js'
import split from 'lodash-es/split.js'
import keys from 'lodash-es/keys.js'
import pick from 'lodash-es/pick.js'
import omit from 'lodash-es/omit.js'
import isEqual from 'lodash-es/isEqual.js'
import isObject from 'lodash-es/isObject.js'
import some from 'lodash-es/some.js'
import union from 'lodash-es/union.js'
import evem from 'wsemi/src/evem.mjs'
import evEmit from 'wsemi/src/evEmit.mjs'
import genPm from 'wsemi/src/genPm.mjs'
import genIDSeq from 'wsemi/src/genIDSeq.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import isarr0 from 'wsemi/src/isarr0.mjs'
import isearr from 'wsemi/src/isearr.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isnum from 'wsemi/src/isnum.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import iseint from 'wsemi/src/iseint.mjs'
import cint from 'wsemi/src/cint.mjs'
import arrHas from 'wsemi/src/arrHas.mjs'
import pmSeries from 'wsemi/src/pmSeries.mjs'
import pm2resolve from 'wsemi/src/pm2resolve.mjs'
import pmQueue from 'wsemi/src/pmQueue.mjs'
import chkOrmStr from 'wsemi/src/chkOrmStr.mjs'
import chkReadable from 'wsemi/src/chkReadable.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import getDiag from 'wsemi/src/getDiag.mjs'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'
import maskDiagUrl from 'wsemi/src/maskDiagUrl.mjs'
import WAutoSequelize from 'w-auto-sequelize/src/WAutoSequelize.mjs'
import importModels from './importModels.mjs'
import _genModelsByTabs from './genModelsByTabs.mjs'
import getSqlStmt from './getSqlStmt.mjs'
import dropUnopenedConn from './dropUnopenedConn.mjs'
import mergeOptLog from './mergeOptLog.mjs'
import getPragmaKeySql from './getPragmaKeySql.mjs'
import isSameStored from './isSameStored.mjs'
import hasRows, { isRow } from './hasRows.mjs'
import copyRows, { chkRows } from './copyRows.mjs'
import cvBytes, { isBlobAt, isBytes, isNoBytesCol, toStored } from './cvBytes.mjs'
import fixWriteSql, { WRITE, BytesErr, keepBlobDefaults } from './fixWriteSql.mjs'
import setLimits, { getLimitOpts, isTimeout, isConnCut, toCanceled } from './setLimits.mjs'
import { omitGen, learnGen } from './genCols.mjs'
import { ownErr, isOwnErr } from './ownErr.mjs'
import { chkOpt, getLoc } from './chkStoreOpt.mjs'
import chkFileName from './chkFileName.mjs'
import cvFind, { getColKind, getColScale, normPk, chkWf, isOwnPk, chkFindShape, genDateChecker } from './cvFind.mjs'


//DIALECTS, opt.url可用之資料庫種類(scheme); 建構期錯誤訊息回顯opt.url時只回顯其中之scheme(maskDiagUrl)
const DIALECTS = ['mssql', 'sqlite', 'mysql', 'mariadb', 'postgres']

//ERR_TYPES, 診斷摘要errType可照列之錯誤類別名(sequelize建構時設this.name為'Sequelize…', wsemi之getDiagBriefErr取原型鏈首個name資料屬性); 未列者一律'Error'
const ERR_TYPES = ['SequelizeBaseError', 'SequelizeDatabaseError', 'SequelizeValidationError', 'SequelizeUniqueConstraintError', 'SequelizeForeignKeyConstraintError',
    'SequelizeExclusionConstraintError', 'SequelizeUnknownConstraintError', 'SequelizeTimeoutError', 'SequelizeConnectionError', 'SequelizeConnectionRefusedError',
    'SequelizeAccessDeniedError', 'SequelizeHostNotFoundError', 'SequelizeHostNotReachableError', 'SequelizeInvalidConnectionError', 'SequelizeConnectionTimedOutError',
    'SequelizeConnectionAcquireTimeoutError', 'SequelizeEagerLoadingError', 'SequelizeEmptyResultError', 'SequelizeInstanceError', 'SequelizeOptimisticLockError',
    'SequelizeQueryError', 'SequelizeScopeError', 'SequelizeAssociationError', 'SequelizeBulkRecordError']

//SAFE_KEYS, 診斷摘要safe會用到之鍵(errType與errCode由wsemi恆含; 白名單外之鍵丟棄): stmt(sql敘述種類)、mode(操作別)、cl(表名)、name與type(genModelsByTabs之表名與檔案類型)
const SAFE_KEYS = ['stmt', 'mode', 'cl', 'name', 'type']

//TX, 交易替身記其本體之鍵(見viewTx)
const TX = Symbol('tx')

//KS_OPT, 各函數所讀之option成員, 依其讀取之次序(見snapOpt)
const KS_OPT = {
    select: ['instance', 'transaction'],
    selectByPk: ['instance', 'transaction'],
    insert: ['returnList', 'instance', 'transaction'],
    insertBulk: ['instance', 'transaction'],
    save: ['instance', 'transaction', 'autoInsert'],
    del: ['instance', 'transaction'],
    delAll: ['instance', 'transaction'],
}

//closeds, 各實例是否已關閉(R43), 以其close函數為鍵: 淺複本與由另一個操作物件取得者亦認得; 值為{ closed }
let closeds = new WeakMap()


//放置於全域宣告, 若使用useStable=true才可於當創建多實例時仍能全域控管
let pmq = pmQueue(1)


//getUnreadableMsg, 呼叫端給的值不可讀(讀取即拋錯, 經wsemi之chkReadable判定)之固定詞彙(第557項, R23): invalid <名稱>: must be a readable value; 名稱為該輸入之名稱(opt、opt.url、option、data、pk等), 不含原例外文字與值
let getUnreadableMsg = (name) => {
    return `invalid ${name}: must be a readable value`
}


//readOpt, 取建構設定opt之成員(同步throw, 同建構期其他檢核之通道; 共同規則四.1、四.2):
//opt容器本身不可讀(已撤銷之Proxy、get陷阱與Symbol.toStringTag拋錯者, 讀其成員即拋錯; 經chkReadable判定)者拋固定詞彙invalid opt;
//容器可讀而該成員為存取器且拋錯(chkReadable不呼叫存取器)者, 於此讀取處捕捉並轉固定詞彙invalid opt.<成員>(存取器拋出之文字由呼叫端之物件決定, 可能含機敏字串, 不外帶)
let readOpt = (opt, k) => {
    try {
        return opt[k]
    }
    catch (err) {
        if (chkReadable(opt) !== '') {
            throw new Error(getUnreadableMsg('opt'))
        }
        throw new Error(getUnreadableMsg(`opt.${k}`))
    }
}


//pickOpt, 讀取建構設定optIn之成員k恰一次(含存取器, 第1204項V11): 經判斷函數isOk(isestr、isbol)判為有效者取用; 判為無效者以chkReadable分辨[不可讀]與[型別不符](R23):
//不可讀者(已撤銷之Proxy、Symbol.toStringTag拋錯者等)拋固定詞彙, 不被當成未給而改用預設; 可讀而型別不符者(含未給)回傳預設值def(依既有行為); 結果由呼叫端寫入本套件自有之物件, 不寫回optIn(V9)
let pickOpt = (optIn, k, isOk, def) => {
    let v = readOpt(optIn, k)
    if (isOk(v)) {
        return v
    }
    if (chkReadable(v) !== '') {
        throw new Error(getUnreadableMsg(`opt.${k}`))
    }
    return def
}


//pickLoc, 讀取決定儲存位置之設定之原值(R40): 可讀者一律取用, 給了而無效者留待getLoc拒絕, 不改用預設
let pickLoc = (optIn, k) => pickOpt(optIn, k, (v) => chkReadable(v) === '')


//noPath, 不組成路徑之名稱之檢核函數(見getLoc)
let noPath = () => null


//getStorage, 由已讀得之值v取sqlite之檔案位置(R40), 未給者為'./worm.db'; file:開頭者不檢路徑(維持原處置)
let getStorage = (v) => {
    let def = './worm.db'
    if (isestr(v) && v.startsWith('file:')) {
        return getLoc('storage', v, def, noPath)
    }
    return getLoc('storage', getLoc('storage', v, def), def, chkFileName)
}


//chkStorageSqlite, 檢核sqlite之storage(所給之原值)為可指向實體檔案之路徑(第213項, R20), 含NUL者與恰為':memory:'者拋錯; 僅sqlite, 其他方言不用storage:
//①含NUL: sqlite3於NUL截斷檔名(a\0b.sqlite開出名為a之檔), 不同名稱(a\0b、a\0c)會指向同一檔, 與孤立代理碼元(R13)同型之別名; 原因取wsemi之chkOrmStr(孤立代理已由getLoc檢出, 此處只會是NUL)
//②':memory:'為sqlite之記憶體資料庫哨兵值, 但本套件各函數每次init+close, 記憶體庫無法跨呼叫保留, 且經path.resolve後已非哨兵值(POSIX為cwd下名為:memory:之檔, win32為非法路徑), 故須於path.resolve之前以原值判斷
//訊息為固定詞彙, 不回顯值(dspec輸入參數之檢測機制V20); 明確之檔案路徑寫法(如./:memory:)、形似者(:memory:x、:MEMORY:)為一般檔名, 不拒
let chkStorageSqlite = (v) => {
    let why = chkOrmStr(v)
    if (why === null && v === ':memory:') {
        why = 'must be a file path, an in-memory database is not supported'
    }
    if (why !== null) {
        throw new Error(`invalid opt.storage: ${why}`)
    }
}


//fixEmptyBinary, sequelize之beforeQuery hook, 只用於mssql: 驅動以值之長度宣告參數, 長度0之Buffer宣告為varbinary(0)而整句被伺服器拒收; 改宣告長度1, 所送之值仍為長度0(R39);
//只換該次查詢物件自身之取型別函數, 不改動sequelize與驅動之共用物件
let fixEmptyBinary = (options, query) => {
    let getType = query.getSQLTypeFromJsType
    query.getSQLTypeFromJsType = function(value, ...rest) {
        let r = getType.call(this, value, ...rest)
        return Buffer.isBuffer(value) && value.length === 0 ? { ...r, typeOptions: { ...r.typeOptions, length: 1 } } : r
    }
}


/**
 * 操作關聯式資料庫
 *
 * 注意: 各model內id欄位不是主鍵(primary key)時需要強制更改成為主鍵，否則sequelize無法匯入
 *
 * 注意: 決定儲存位置之設定(R40): opt.url、opt.db、opt.cl、opt.storage、opt.fdModels給了而不是有內容之字串者(空字串、數字、包裝物件等)，不論資料庫種類是否用到該鍵，建構時同步拋出invalid opt.<名>: must be a non-empty string；
 * opt.storage、opt.fdModels之任一段以點結尾者(如'./k.'、'a./b'；'.'與'..'除外)為invalid opt.<名>: must not end with a dot，因Windows去除該點而與另一名稱為同一處，'file:'開頭之opt.storage不在此列；opt.storage之最末段(檔名)以半形空白結尾者(如'./k '；'file:'開頭者除外)為invalid opt.storage: must not end with a space，理由同上，資料夾之名稱以空白結尾者照收；opt給了而不是物件者(字串、陣列、Map、函數等)為invalid opt: must be an object。
 * 不改用預設，否則資料會寫進沒有人指定之資料庫；undefined與null為未給，取預設。皆先於任何連線與檔案之建立，不回顯輸入值
 *
 * 注意: opt.url、opt.db、opt.cl、opt.storage、opt.fdModels(儲存位址名稱與路徑)含孤立代理碼元(UTF-16代理對被拆開後只剩一半，String.prototype.isWellFormed()為false)者，
 * 建構時即拋出invalid opt.<名>: string contains lone surrogate(不回顯值)：UTF-8轉換會把孤立代理碼元改寫為U+FFFD，不同名稱將指向同一儲存
 *
 * 注意: 寫入與主鍵查詢之字串須良構(第66項)：主鍵不得含孤立代理碼元或NUL，insert、insertBulk、save之數據字串值與鍵名(含巢狀、陣列元素)不得含孤立代理碼元(值之NUL不拒)；
 * 不合格者insert與insertBulk整批reject、save與del該筆ok為0附err、selectByPk回傳null，詳見各函數說明與README。
 * 註: mssql預設排序規則(如SQL_Latin1_General_CP1_CI_AS)下字串相等由排序規則決定，良構字串亦可能相等('a'、'a'+emoji、'a'+U+FFFD)，屬資料庫語意不在檢核範圍，
 * 需精確比對時請以二進位排序規則(如Latin1_General_100_BIN2)建表
 *
 * 注意: 各函數reject之值、error事件之錯誤訊息與逐筆結果之err，凡來自後端、驅動、model檔或呼叫端數據之getter(外來值)者，其中之憑證(密碼至少4字元、帳號:密碼、連線字串之帳密、PRAGMA key之值)以***遮罩：
 * 含憑證者為遮罩後之副本(instanceof同類、其餘屬性保留)，無憑證者為原物件；單獨帳號與儲存路徑不遮(dspec〈診斷輸出與遮罩〉Q3)。本套件以固定詞彙自行產生之訊息(如invalid find: …、can not import model: …)原樣交出
 *
 * 注意: 連線被後端或網路於空檔(無進行中語句，如伺服器重啟、連線被KILL、閒置逾時、網路斷線)中斷時，驅動於連線物件發出之'error'事件由sequelize之連線管理接手(連線建立後即永久掛監聽並自連線池移除該連線)，不使行程終止、不輸出後端錯誤原文；
 * 以該連線進行之操作(含以失效之transaction進行者)以其既有之失敗通道回報(reject)，其後之操作自連線池取得新連線。本套件不自建驅動連線、亦不掛驅動之監聽(R18)；此行為依賴sequelize 6於mssql、mysql、mariadb、postgres之連線管理(sqlite為本機檔案，無此種連線)
 *
 * 注意: sqlite之opt.storage含NUL字元、或恰為':memory:'者，建構時即拋出invalid opt.storage: <原因>(不回顯值；第213項, R20)：sqlite3於NUL截斷檔名，不同名稱(如a\0b、a\0c)會指向同一檔；
 * opt.storage經path.resolve，故':memory:'不是記憶體資料庫(POSIX為cwd下名為:memory:之檔案，win32為非法路徑)，且各函數每次初始化與關閉，記憶體資料庫無法跨呼叫保留，故不支援。僅sqlite檢查，其他方言不使用opt.storage
 *
 * 注意: sqlite之opt.storage無法開啟(SQLITE_CANTOPEN: 路徑為資料夾、檔名超長、無權限、路徑非法等)時，需連線之各函數(select、selectByPk、insert、insertBulk、save、del、delAll、createStorage、genTransaction與init回傳之close)以既有失敗通道回報(reject；createStorage為can not create table訊息)，不會永不settle(第210項, R19)：
 * sequelize 6把開啟失敗之Database留在連線表，其close()永不回呼，本套件於關閉前先移除未開啟(Database.open嚴格為false)者(dropUnopenedConn)。reject之訊息不帶連線憑證。
 *
 * 注意: 主鍵[給了而非字串或有限數字](第557項, R22): insert、insertBulk、save對主鍵之[未帶]只有undefined、null、空字串(含鍵不存在)，opt.autoGenPk為true時自動產生、為false時整批reject(invalid data[索引].主鍵欄, autoGenPk is false)；
 * 給了而非字串或有限數字者(布林、物件、陣列、NaN、±Infinity、BigInt、Symbol、Date、函數、new String、new Number、new Boolean等包裝物件，及讀取主鍵時拋錯之值)一律拒絕，不得靜默換成自動產生之主鍵，不隨opt.autoGenPk改變：
 * insert與insertBulk整批reject(同批皆不寫入)、save該筆ok為0附err，訊息invalid id: not a string or finite number at [data[索引].主鍵欄]，不回顯值。有限數字為有效主鍵(R8, 依主鍵欄型別正規化，與僅收字串主鍵之同系列套件不同)；new String與new Number為物件，不拆包裝(只收原始值)而拒絕；del該筆ok為0、selectByPk回傳null
 *
 * 注意: 主鍵只認自有可列舉之資料屬性(第569項, R25): 數據物件之主鍵欄(opt.pk)為繼承(原型鏈上，如Object.create({ id })之原型、類別原型上之get id()或資料屬性，不論繼承值之型別)或自有不可列舉者，一律視為[未帶]，
 * 與鍵不存在同處置：insert、insertBulk、save於opt.autoGenPk為true時補新主鍵(以Object.defineProperty設為自有可列舉之資料屬性，不用賦值，故原型之主鍵欄為frozen或僅有getter者亦可)、為false時整批reject(invalid data[索引].主鍵欄, autoGenPk is false)；
 * del該筆ok為0並附invalid data[索引].主鍵欄，不得刪除庫內與繼承值相同之列；save不得以繼承值更新同值之列，insert與insertBulk不得因繼承值而跳過、撞鍵或寫入以繼承值為主鍵之列。
 * 修前讀得繼承值即視為已帶而寫入、更新或刪除該值所指之列。自有可列舉者不變(含自有存取器於複製階段轉為資料屬性、自有主鍵遮蔽原型上之同名屬性)；非主鍵欄之繼承欄位於新增與更新皆不寫入(save之更新亦只比對與寫入自有可列舉之欄位)；selectByPk收純量，不適用
 *
 * 注意: 讀取即拋錯之輸入(第557項, R23): 已撤銷之Proxy、Symbol.toStringTag或ownKeys陷阱拋錯之物件、成員為存取器而拋錯者，經wsemi之chkReadable分辨後依原失敗通道拒絕，訊息為固定詞彙invalid <名稱>: must be a readable value(不含原例外文字)：
 * 建構之opt與其成員(opt.url、db、cl、fdModels、modelType、pk、storage、autoGenPk、useStable、useEncryption、connectTimeoutMs、queryTimeoutMs、logging)同步throw(invalid opt、invalid opt.<成員>)，不被當成未給而改用預設；
 * 七函數之option(invalid option、invalid option.<成員>)、data(invalid data)、selectByPk之pk(invalid pk)為reject，error事件恰一次且data為null，不連線、不寫入；genModelsByDB之option與genModelsByTabs之fd、tabs、opt同步throw。
 * 可讀而型別不符者行為不變(建構用預設，決定儲存位置之設定除外、data為5/字串/null/{}/[]回空結果、selectByPk回null)；data內之id屬性、列之成員或陣列元素本身為不可讀之值(或無法複製者，如原型為null之Date、過深之巢狀)於複製階段即失敗，
 * 與data本身不可讀同一通道與詞彙(invalid data: must be a readable value，reject且error事件恰一次、data為null，資料庫不變；複製處不分辨頂層或巢狀、不可讀或無法複製)。
 * 只看自有可列舉之欄位，原型上之存取器不執行，其會拋錯者不影響操作(R44)
 *
 * 注意: 建構時opt只讀不寫(第1204項, V9)：不新增、不改動、不刪除呼叫端opt之任何鍵(凍結、封存、禁止擴充、只有getter之鍵與Proxy之set陷阱皆不影響建構)；各鍵恰讀取一次(存取器不被多讀)，
 * 業務鍵(url至queryTimeoutMs)先於診斷選項(logDetail、funLog)讀取(V11)
 *
 * 注意: sqlite加密(opt.useEncryption)之PRAGMA key為opt.url內之帳號與密碼解碼後之值，含單引號時，以兩個單引號轉義(第1204項, RD4)，不再使指令斷裂
 *
 * 注意: 寫入函數(insert、insertBulk、save、del、delAll)與createStorage於資料庫操作完成後之關閉連線失敗，不改變已確定之結果，只輸出診斷(sequelize close failed)，不發出error事件；操作本身失敗者仍以原錯誤reject(R34)。
 * select、selectByPk與呼叫端自行關閉實例者，關閉失敗仍為reject
 *
 * 注意: change事件於操作整批成功後發出，含0筆異動者，實際筆數看res；所帶之結果為複本，訂閱函數改寫時不影響呼叫端所得之回傳值(R35)
 *
 * 注意: 每個訂閱函數皆被呼叫；訂閱函數同步拋錯或其回傳之Promise被拒絕者，各輸出診斷一次(change handler threw、error handler threw)，不影響操作之結果與其他訂閱函數，亦不成為未處理之拒絕(R41)
 *
 * 注意: 各函數之引數於呼叫當下即取快照(R42)：data、find與pk為深層複本，option只複製第一層(option.instance與option.transaction仍為所給之物件)，呼叫後改動原物件不影響該次操作，不論是否在佇列中等候
 *
 * 注意: 每次init()、createStorage()與各函數自行初始化者，各自持有自己之連線(R43)：close()只關閉自己之實例且可重複呼叫；不給option.instance之呼叫不影響以init()取得之實例。以已關閉之實例呼叫各函數者整批reject
 *
 * 注意: 一列為自有可列舉欄位之物件(含類別實例與無原型物件)，是否為陣列只看Array.isArray(R44)：insert、insertBulk、save之陣列內有不是物件之元素(null、數字、字串、陣列、Date、Map等)者，先於任何寫入整批reject，
 * 訊息為invalid data[索引]: must be an object(索引最小之一筆)，error事件恰一次，與opt.autoGenPk無關；del之該筆ok為0。[]與唯一元素為null者為沒有資料，回空結果
 *
 * 注意: opt.useStable為true時，model之hook、setter、驗證函數內不得等待本套件任何物件之函數(select、save等)：佇列一次執行一件，該函數須等目前之操作結束，目前之操作又等該hook，兩者皆不會完成。
 * hook內須查詢或寫入資料庫者，以hook所得之options.transaction直接使用sequelize之model；不等待其結果者(如於change訂閱函數內呼叫select)不受影響
 *
 * 注意: 除sqlite外各等待皆有上限(R49)，屬建立該實例時之設定，option.instance與option.transaction由他物件建立者亦依其設定：
 * 1. 逾時而錯誤之code為'TIMEOUT'者(訊息connection timeout、pool timeout、query timeout、commit timeout)為本套件不再等候。connection timeout與pool timeout者該句未送出；query timeout與commit timeout者寫入之結果不明，須先查資料庫再決定是否重送
 * 2. 逾時而為驅動或資料庫之原錯誤者(mssql之err.parent.code為'ETIMEOUT'、postgres為'57014')，該句確定未生效，可重送
 * 3. mssql之驅動不能證明被取消之寫入未生效，故單句寫入逾時亦為query timeout；insert多筆與insertBulk已回滾者確定未生效，為驅動之原錯誤
 * 4. save與del逐筆進行，某筆逾時者該筆ok為0且err為其訊息，其餘各筆照常；無法再取得連線者，或於呼叫端之交易內連線已中斷者，整批reject
 * 5. mysql與mariadb只有連線與連線池之上限(驅動未隨本套件安裝，未實測)；genModelsByDB不使用此二選項，依驅動之預設
 *
 * 注意: sqlite之生成欄(GENERATED ALWAYS AS)由資料庫計算(R50)，insert、insertBulk、save之數據帶有該欄者略去該欄而照常寫入，不報錯，故讀回之列修改後可直接再存；mssql之計算欄與postgres之生成欄不略去，由資料庫拒絕
 *
 * @class
 * @param {Object} [opt={}] 輸入設定物件，undefined與null為未給，給了而不是物件者建構時拋出Error('invalid opt: must be an object')，預設{}
 * @param {String} [opt.url='mssql://username:password@localhost:1433'] 輸入連接資料庫字串，資料庫可選'mssql'、'sqlite'、'mysql'、'mariadb'、'postgres'，undefined與null為未給，給了而不是有內容之字串者建構時拋出Error('invalid opt.url: must be a non-empty string')，預設'mssql://username:password@localhost:1433'。埠號須為1至65535之整數(sqlite不檢)。帳號與密碼各以百分比編碼書寫(即encodeURIComponent(帳號)、encodeURIComponent(密碼)；純英數者不變)，本套件解碼後使用，主機與埠不解碼：密碼含@、:、/等字元者須編碼，含%者寫為%25；無法解碼、解碼後含NUL、帳號密碼與主機之間以外另有@(加密之sqlite無主機，故不得有@)、或資料庫種類之後另有://者，建構時拋出Error(訊息前綴invalid username or password in opt.url)。未加密之sqlite不使用帳密，不檢亦不解碼，寫為'sqlite://'即可(R36)。格式不合者建構時拋出Error(訊息前綴如invalid host in opt.url、invalid port in opt.url)，訊息內回顯之url只含scheme：scheme為上列五者之一時為'<scheme>://***'，其餘(含無://者)整段為***，不回顯主機、帳號與密碼(wsemi之maskDiagUrl)
 * @param {String} [opt.storage='./worm.db'] 輸入為sqlite時，資料庫檔案所在位置字串，undefined與null為未給，給了而不是有內容之字串者建構時拋出Error('invalid opt.storage: must be a non-empty string')，任一段以點結尾者與最末段以半形空白結尾者亦拋出(invalid opt.storage: must not end with a dot、invalid opt.storage: must not end with a space，'file:'開頭者除外)，其他資料庫種類亦檢此三項，預設'./worm.db'。須為檔案路徑：含NUL字元(\0)、或恰為':memory:'者建構時拋出Error(訊息invalid opt.storage: string contains NUL、invalid opt.storage: must be a file path, an in-memory database is not supported，不回顯值)；含孤立代理碼元者亦拋出(invalid opt.storage: string contains lone surrogate)
 * @param {Boolean} [opt.useEncryption=false] 輸入為sqlite時是否使用加密套件[@journeyapps/sqlcipher]，型別為布林值，預設false，若是的話因依賴預設不安裝，得自行人工安裝
 * @param {String} [opt.db='worm'] 輸入使用資料庫名稱字串，undefined與null為未給，給了而不是有內容之字串者建構時拋出Error('invalid opt.db: must be a non-empty string')，預設'worm'
 * @param {String} [opt.cl='test'] 輸入使用資料表名稱字串，undefined與null為未給，給了而不是有內容之字串者建構時拋出Error('invalid opt.cl: must be a non-empty string')，預設'test'
 * @param {String} [opt.fdModels='./models'] 輸入資料表設定檔所在資料夾字串，undefined與null為未給，給了而不是有內容之字串者建構時拋出Error('invalid opt.fdModels: must be a non-empty string')，任一段以點結尾者亦拋出(invalid opt.fdModels: must not end with a dot)，預設'./models'。於建構時解析為絕對路徑，其後變更工作目錄不影響(R46)
 * @param {String} [opt.modelType='js'] 輸入資料表設定檔類型字串，可有'js'、'json'(區分大小寫)，預設'js'，其他值視為未給而用預設
 * @param {Boolean} [opt.logging=false] 輸入是否紀錄實際執行的sql指令布林值，預設false。為true時預設只輸出敘述種類(如SELECT)，不輸出sql全文：select、selectByPk、del、delAll之where條件值為內嵌於sql內(含主鍵與欄位值)，需搭配opt.logDetail或opt.funLog才取得sql全文，有洩漏個資之風險，僅供除錯使用
 * @param {Boolean} [opt.logDetail=false] 輸入是否於console輸出遮罩後之細節布林值，預設false，型別錯誤者視同false。診斷輸出(console)預設只含固定標籤與不含個資之摘要(不含資料值、id、後端錯誤原文、路徑)；為true時console輸出(label, 細節)(訂閱函數之錯誤、model載入失敗之原文、opt.logging之sql全文如console.log('sql', sql全文)等)，有洩漏個資之風險，僅供除錯使用。連線字串、帳號、密碼與sqlite檔案路徑於細節皆以***遮罩。出口、遮罩與選項語意同wsemi之getDiag(規則見wsemi之R-DIAG-01)
 * @param {Function} [opt.funLog=null] 輸入診斷輸出函數(label, safe, detail)，預設無，型別錯誤者視同未給。給予時診斷輸出只交給它而不寫console：label為固定標籤字串，safe為不含個資之摘要物件(可能為undefined；鍵限stmt、mode、cl、name、type、errType、errCode)，detail為完整細節之遮罩拷貝(可能無此引數；連線字串、帳號、密碼與sqlite檔案路徑已以***遮罩；拷貝之形態與上限依wsemi之maskDiagCopy，不執行使用端程式)，供使用端遮罩後轉送。函數拋錯或回傳reject之promise皆被吞下，不影響各操作之結果
 * @param {String} [opt.pk='id'] 輸入數據主鍵字串，預設'id'
 * @param {Boolean} [opt.autoGenPk=true] 輸入若數據pk(id)欄位沒給時則自動給予隨機uuid，型別為布林值，預設true。[沒給]只有undefined、null、空字串(含鍵不存在)，以及主鍵欄為繼承(原型鏈上)或自有不可列舉者(R25，主鍵只認自有可列舉之資料屬性)；給了而非字串或有限數字之主鍵一律拒絕而不自動產生(R22)
 * @param {Boolean} [opt.useStable=true] 輸入是否使用穩定模式，使用佇列管理同時只能進行一種操作故會犧牲效能，sqlite需開啟穩定模式才不會有非預期錯誤，型別為布林值，預設true。佇列為同一行程內全部實例共用，createStorage亦經佇列；init、genTransaction、genModelsByDB、genModelsByTabs不經佇列
 * @param {Integer} [opt.connectTimeoutMs=30000] 輸入建立連線(含登入)之上限毫秒數，可為1至2147483647之整數或其數字字串，預設30000。其他值(0、null、Infinity、小數、負數等)視為未給而用預設，不表示無上限。sqlite沒有作用
 * @param {Integer} [opt.queryTimeoutMs=300000] 輸入每一句sql之上限毫秒數，為每句而非整個呼叫，可為1至2147483647之整數或其數字字串，預設300000。其他值視為未給而用預設，不表示無上限。sqlite、mysql、mariadb沒有作用
 * @returns {Object} 回傳操作資料庫物件，各事件功能詳見說明
 */
function WOrmReladb(opt = {}) {
    let ss
    let u

    //sqOpens, 經init()初始化成功而尚未關閉之sequelize實例, 依初始化完成之先後, 進行中與失敗者(含回傳err者)不列入(R43); 只供genTransaction取用與認不出之實例之判定(見procClosed)
    let sqOpens = new Set()


    //optIn, 呼叫端所給之opt只讀不寫(第1204項V9): 各鍵恰讀一次(含存取器, V11), 結果寫入本套件自有之物件opt(本函數內與各函數所用之opt皆為此快照), 不新增、不改動、不刪除呼叫端opt之任何鍵
    //(凍結、封存、禁止擴充、只有getter之鍵與Proxy之set陷阱皆不影響建構); 讀取順序: 業務鍵(url至queryTimeoutMs)先於診斷選項(logDetail、funLog, 見mergeOptLog之呼叫處)
    //opt給了而不是物件者拒絕, null同undefined為未給(R40)
    chkOpt(opt)
    let optIn = opt ?? {}
    opt = {}

    //default
    //第557項(R23): 各成員經readOpt讀取(opt容器不可讀 → invalid opt; 成員為存取器而拋錯 → invalid opt.<名>; 皆同步throw固定詞彙), 經判斷函數(isestr、isbol)判為無效後再以chkReadable分辨[不可讀]與[型別不符],
    //不可讀者同步throw固定詞彙invalid opt.<名>: must be a readable value, 不被當成未給而改用預設; 可讀而型別不符者照舊用預設, 惟決定儲存位置之五鍵(url、db、cl、fdModels、storage)此處只取原值, 於下方檢核(R40)
    opt.url = pickLoc(optIn, 'url')
    opt.db = pickLoc(optIn, 'db')
    opt.cl = pickLoc(optIn, 'cl')
    opt.fdModels = pickLoc(optIn, 'fdModels')
    opt.modelType = pickOpt(optIn, 'modelType', isestr, 'js')
    if (!arrHas(opt.modelType, ['js', 'json'])) {
        opt.modelType = 'js' //非預期之值('jsonn'、'JSON'等)視為未給而改用預設, 與importModels實際載入者一致, 令載入失敗之訊息指向實際要找之檔名
    }
    opt.logging = (readOpt(optIn, 'logging') === true)
    opt.pk = pickOpt(optIn, 'pk', isestr, 'id')
    opt.autoGenPk = pickOpt(optIn, 'autoGenPk', isbol, true)
    opt.useStable = pickOpt(optIn, 'useStable', isbol, true)
    opt.storage = pickLoc(optIn, 'storage') //storage, only use for sqlite


    //決定儲存位置之設定(R40): 未給者(undefined、null)取預設, 給了而不是有內容之字串者拒絕, 不論資料庫種類是否用到該鍵;
    //含孤立代理碼元者拒絕(第66項, R13): 路徑與名稱經UTF-8轉換後孤立代理碼元被改寫為U+FFFD, 不同名稱會指向同一儲存(如兩個不同之storage路徑共用同一個sqlite檔);
    //組成路徑者(storage、fdModels)之任一段以點結尾者亦拒絕(Windows去除該點而與另一名稱為同一處), storage之最末段以空白結尾者同, 惟file:開頭之storage維持原處置;
    //須先於opt.url之解析(其錯誤訊息會回顯opt.url); 訊息為固定詞彙且不回顯值, 此處不檢NUL(名稱之NUL不屬本規則; sqlite之opt.storage之NUL另於dialect確定後檢, 見R20)
    opt.db = getLoc('db', opt.db, 'worm', noPath)
    opt.cl = getLoc('cl', opt.cl, 'test', noPath)
    opt.url = getLoc('url', opt.url, 'mssql://username:password@localhost:1433', noPath)
    opt.storage = getStorage(opt.storage)
    opt.fdModels = path.resolve(getLoc('fdModels', opt.fdModels, './models')) //於建構時解析為絕對路徑, 其後變更工作目錄不影響(R46)

    let storageRaw = opt.storage //呼叫端所給之形式(相對路徑等), 供診斷輸出之秘密(儲存路徑)使用與sqlite之拒收判斷(R20); opt.storage於dialect確定後才path.resolve
    opt.useEncryption = pickOpt(optIn, 'useEncryption', isbol, false)


    //各等待之上限(R49): 無效者(0、null、Infinity、小數等)用預設, 不表示無上限; sqlite沒有作用
    let isMs = (v) => iseint(v, { use: 'timer', min: 1 })
    opt.connectTimeoutMs = Number(pickOpt(optIn, 'connectTimeoutMs', isMs, 30000))
    opt.queryTimeoutMs = Number(pickOpt(optIn, 'queryTimeoutMs', isMs, 300000))


    //ee, 採wsemi之evem(即eventemitter3), 其於'error'無監聽者時僅回傳false而不拋出,
    //故本套件之操作行為不因呼叫端有無註冊監聽而改變; Node內建之EventEmitter具該拋出語義, 不可用
    let ee = evem()


    //opt.url解析失敗一律拋出, 因其屬呼叫端未履行契約, 且解析失敗後各函數皆無從運作,
    //建構為同步而無從以Promise.reject回報, 拋出即為reject之同步對應;
    //若僅console.log而回傳未綁定各函數之ee, 錯誤不經任何管道抵達呼叫端, 呼叫端僅得到
    //[w.select is not a function]之無關訊息, 與本規格[錯誤不得靜默]之通則相違;
    //訊息前綴與Error型態不變, 回顯之opt.url經wsemi之maskDiagUrl(R17-6, dspec Q2): 只回顯宣告之scheme(<scheme>://***), 不回顯主機、帳號與密碼(未捕獲時Node會把訊息印到stderr); maskDiagUrl為純函數, 不依賴尚未建立之diag
    let throwUrlErr = (msg) => {
        throw new Error(`${msg}, opt.url[${maskDiagUrl(opt.url, { schemes: DIALECTS })}]`)
    }


    //dialect
    let dialect
    ss = split(opt.url, '://')
    dialect = get(ss, 0, null)
    if (!dialect) {
        throwUrlErr('no dialect in opt.url')
    }
    if (!arrHas(dialect, DIALECTS)) {
        throwUrlErr('invalid dialect in opt.url')
    }


    //sqlite之opt.storage須為可指向實體檔案之路徑(R20)
    if (dialect === 'sqlite') {
        chkStorageSqlite(storageRaw)
    }
    opt.storage = path.resolve(opt.storage)


    u = get(ss, 1, '') //另存給後面使用
    let isCut = size(ss) > 2 //方言之後另有://, 其後之內容不在u內
    let isBare = size(ss) < 2 //只有方言名而沒有://


    //username, password; 用到帳密者(sqlite僅加密時)其值以百分比編碼書寫, 各自解碼後使用(R36, 同pg與mongodb之驅動), 主機與埠不解碼
    let username
    let password
    let useCred = dialect !== 'sqlite' || opt.useEncryption
    ss = split(u, '@')
    if (useCred && (isCut || size(ss) !== (dialect === 'sqlite' ? 1 : 2))) { //未編碼之://與@使密碼被截短或主機取錯, 故://只容許於方言之後, @只容許為帳密與主機之分隔者(sqlite無主機而不得有)
        throwUrlErr('invalid username or password in opt.url')
    }
    u = get(ss, 1, '') //另存給後面使用
    ss = get(ss, 0, '')
    ss = split(ss, ':')
    if (isBare || (useCred && size(ss) !== 2)) {
        throwUrlErr('invalid username or password in opt.url')
    }
    username = get(ss, 0, '')
    password = ss.slice(1).join(':') //用到帳密者恰為一段; 不用到者只供診斷輸出之遮罩
    let credRaw = { username, password } //網址內所寫之形式, 供診斷輸出之秘密使用
    if (useCred) {
        try {
            username = decodeURIComponent(username)
            password = decodeURIComponent(password)
        }
        catch (err) {
            throwUrlErr('invalid username or password in opt.url')
        }
        if (chkOrmStr(username) !== null || chkOrmStr(password) !== null) { //解碼後含NUL者, 驅動或SQL字串會截斷之
            throwUrlErr('invalid username or password in opt.url')
        }
        if (username === '') {
            throwUrlErr('invalid username in opt.url')
        }
        if (password === '') {
            throwUrlErr('invalid password in opt.url')
        }
    }


    //host, port
    let host
    let port
    ss = split(u, ':')
    host = get(ss, 0, null)
    port = get(ss, 1, null)
    if (dialect !== 'sqlite') {
        if (!host) {
            throwUrlErr('invalid host in opt.url')
        }
        if (!iseint(port, { use: 'port' })) { //1至65535之整數; 未給者為null而不合
            throwUrlErr('invalid port in opt.url')
        }
        port = cint(port) //換成整數才交sequelize: 驅動以parseInt取值, '1e3'會成為1
    }


    //diag, 診斷輸出之單一出口(R17, wsemi之getDiag, 規則見wsemi之R-DIAG-01): src內所有console輸出與傳給sequelize之SQL紀錄函數皆經此, src不得直接呼叫console;
    //預設只輸出固定標籤與不含個資之摘要, opt.logDetail輸出遮罩後細節, opt.funLog取代console; 建構時取快照optLog(各選項型別錯誤者用預設), 其後各路徑共用, 不再讀取使用端的opt
    //cfg為本套件之宣告: 秘密(opt.url、帳號、密碼; sqlite另含資料庫檔案路徑)、樣式pragmaKey(sqlite加密時PRAGMA key之值)、代碼集合、錯誤類別名、巢狀錯誤鍵(sequelize包裝驅動錯誤之original、parent)、safe之鍵;
    //細節以detail清單遮罩(憑證、單獨帳號、儲存路徑), 對外之錯誤值(diag.err、diag.mask)以reject清單遮罩(只含憑證, dspec Q3)
    //logDetail與funLog於全部業務鍵之後才由optIn讀取(各恰一次, V11); 讀取拋錯者視同未給(沿用預設, 不放寬輸出, 同mergeOptLog之處置); logging取自上方業務鍵之快照(不再讀optIn)
    let readDiag = (k) => {
        try {
            return optIn[k]
        }
        catch (err) {
            return undefined
        }
    }
    let optLog = mergeOptLog({ logging: false, logDetail: false, funLog: null }, { logging: opt.logging, logDetail: readDiag('logDetail'), funLog: readDiag('funLog') })
    let cfg = {
        secrets: getDiagSecrets({ urls: [opt.url], username: [credRaw.username, username], password: [credRaw.password, password], paths: dialect === 'sqlite' ? [storageRaw, path.normalize(storageRaw), opt.storage] : [] }),
        patterns: ['pragmaKey'],
        codes: ['sqlite', 'mysql', 'mssql', 'sqlstate'],
        types: ERR_TYPES,
        nested: ['original', 'parent'],
        safeKeys: SAFE_KEYS,
    }
    let diag = getDiag(optLog, cfg)


    //logSql, 傳給sequelize之logging函數: sequelize以(sql全文, 查詢選項)呼叫, 查詢選項含綁定參數值故不取用, 只取第一個引數;
    //預設只輸出敘述種類, 完整sql(select等之where條件值為內嵌)為細節(logDetail時console.log('sql', sql全文)); logQueryParameters維持關閉, 故insert、update之綁定參數值($1…)不進sql紀錄
    let logSql = (sql) => {
        diag('sql', { stmt: getSqlStmt(sql) }, () => sql)
    }


    //outTexts, 遮罩後之錯誤副本與其原值之文字(已遮罩), 由outErr寫入、emitError讀取
    let outTexts = new WeakMap()


    /**
     * 整批reject、error事件交出之錯誤值(R-DIAG, dspec D3)
     * 註: 本套件以固定詞彙自行產生者(ownErr登記之檢核與狀態錯誤、model載入失敗之訊息si.err)原樣交出: 固定字串經遮罩挖空即可反推短密碼
     * 註: 其餘(後端、驅動、model檔之hook、呼叫端數據之getter等外來值)經diag.err: 含憑證者為遮罩後之副本(instanceof同類、屬性保留), 無憑證者為原物件
     * 註: 副本可能不含原值之toJSON、toString而讀不到其文字，故交出副本時於outTexts記下原值之文字(已遮罩)，供emitError使用，令error事件之文字與逐筆err一致
     *
     * @ignore
     * @param {*} err 輸入攔得之錯誤值
     * @param {Object|null} si 輸入本次使用之實例(其err為model載入失敗之固定訊息), 無則null
     * @returns {*} 回傳交出之錯誤值
     */
    function outErr(err, si) {
        let own = isOwnErr(err)
        if (!own && si !== null) {
            try {
                own = err === si.err
            }
            catch (e) {
                //讀取實例拋錯者視為外來值
            }
        }
        if (own) {
            return err
        }
        let r = diag.err(err)
        if (r !== err && isObject(r)) {
            outTexts.set(r, getErrMsg(err))
        }
        return r
    }


    /**
     * 取對外之錯誤訊息字串，error事件之文字與逐筆結果之err皆只由此組出(R7)
     * 註: 拋出之值不限於Error(model之hook可拋任意值)，故經wsemi之getErrorMessage，於任何輸入皆不拋錯；取不到訊息者回傳固定詞彙unknown error
     * 註: 外來值之文字一律經diag.mask(R-DIAG)：取文字時可能執行該值之toJSON或toString，所得文字不在diag.err之檢查範圍內；
     * 固定詞彙(unknown error，以及own所指者)不遮，挖空固定字串可反推短密碼
     *
     * @ignore
     * @param {*} err 輸入錯誤值
     * @param {Boolean} [own=false] 輸入是否為本套件之固定詞彙或已遮罩之文字布林值，預設false
     * @returns {String} 回傳錯誤訊息字串
     */
    function getErrMsg(err, own = false) {
        let msg = getErrorMessage(err)
        if (msg === '') {
            return 'unknown error'
        }
        return own ? msg : diag.mask(msg)
    }


    /**
     * 判定錯誤值是否為sequelize之某錯誤類別；判定交易物件者亦用之(見isTx)
     * 註: 拋出之值為讀取即拋錯者(已撤銷之Proxy)時instanceof亦拋錯，視為否，令原錯誤值照其通道交出
     *
     * @ignore
     * @param {*} err 輸入錯誤值
     * @param {Function} cls 輸入錯誤類別
     * @returns {Boolean} 回傳是否為該類別布林值
     */
    function isErrOf(err, cls) {
        try {
            return err instanceof cls
        }
        catch (e) {
            return false
        }
    }


    /**
     * 判定錯誤值是否為mssql之死結(錯誤碼1205)
     * 註: 讀取即拋錯之值視為否，理由同isErrOf
     *
     * @ignore
     * @param {*} err 輸入錯誤值
     * @returns {Boolean} 回傳是否為死結布林值
     */
    function isDeadlock(err) {
        try {
            return get(err, 'parent.number') === 1205
        }
        catch (e) {
            return false
        }
    }


    /**
     * 取逐筆結果(save、del)之err欄位
     * 註: sequelize對唯一約束(sqlite另含CHECK、NOT NULL、觸發器)之錯誤只給固定文字Validation error，看不出原因，故改取資料庫所給之訊息(err.parent)；
     * model自訂unique.msg者其文字非該固定文字，維持不變；資料庫未給訊息者取err本身之訊息
     *
     * @ignore
     * @param {*} err 輸入錯誤值
     * @returns {String} 回傳錯誤訊息字串
     */
    function getRowErr(err) {
        if (isErrOf(err, Sequelize.UniqueConstraintError) && err.message === 'Validation error' && getErrorMessage(err.parent) !== '') {
            return getErrMsg(err.parent)
        }
        return getErrMsg(err, isOwnErr(err))
    }


    /**
     * 將寫入時所得之位元組值或Blob不可存入之錯誤換為本套件之固定詞彙(R39)，其他錯誤原樣回傳
     * 註: 此類錯誤有二: 產生寫入語句時所拋之BytesErr；以及sequelize驗證字串類欄時對Blob與Buffer以外之位元組值所拋者，其所稱之型別(陣列或物件)不是所給者，故一併換掉
     * 註: 驗證錯誤須屬本model，不含由hook寫入他model而拋出者；多列新增而由beforeBulkCreate開啟驗證者(options.validate)，sequelize將各列之驗證錯誤併為一個聚合錯誤，取索引最小之列
     *
     * @ignore
     * @param {Object} md 輸入資料表model物件
     * @param {*} err 輸入錯誤值
     * @param {Function} getInd 輸入取得該列於輸入陣列之索引之函數，引數為{value,pk,ind}：該欄之值、該列待寫入之主鍵值、該列於語句內之位置(無從得知者為undefined)
     * @returns {*} 回傳錯誤值
     */
    function cvBytesErr(md, err, getInd) {

        //whatOf, 驗證錯誤所指之值不可存入其欄者之名稱, 其餘為null
        let whatOf = (e) => {
            let tp = get(md, ['rawAttributes', get(e, 'path'), 'type'])
            let v = get(e, 'value')
            return isBlobAt(v, tp) ? 'a Blob' : isBytes(v) && isNoBytesCol(tp) ? 'bytes' : null
        }

        //toItem, 取一個錯誤內之欄名、值、值之名稱、主鍵值與位置, 不屬此類錯誤者為undefined
        let toItem = (err) => {
            if (isErrOf(err, BytesErr)) {
                return { col: err.col, value: err.value, what: err.what, pk: err.row[get(md, ['rawAttributes', opt.pk, 'field'])], ind: err.ind } //row之鍵為資料庫欄名
            }
            let e = isErrOf(err, Sequelize.ValidationError) && isarr(err.errors)
                ? err.errors.find((e) => whatOf(e) !== null && isErrOf(get(e, 'instance'), md))
                : undefined
            return e && { col: e.path, value: e.value, what: whatOf(e), pk: e.instance.dataValues[opt.pk] }
        }

        let errs = isErrOf(err, Sequelize.AggregateError) ? map(err.errors, 'errors') : [err]
        let [r] = errs.map(toItem)
            .filter((it) => it !== undefined)
            .map((it) => ({ ...it, ind: getInd(it) }))
            .sort((a, b) => a.ind - b.ind)
        return r === undefined ? err : ownErr(`invalid data: ${r.what} can not be stored at [data[${r.ind}].${r.col}]`)
    }


    /**
     * 取寫入途中所發事件(save、del之逐筆事件)之數據，為獨立之複本，含位元組值之內容，並同樣遮蔽原型上之存取器(R44)
     * 註: 事件發出時同批其後各筆尚未寫入，訂閱函數改動所得之數據(如將Buffer清零)不得影響存入之內容，故不直接交出待寫入之列；全部寫入後所發者不須複製
     * 註: 無訂閱者時不複製；複製時拋錯者(巢狀過深)給null，同不可讀之數據(R23)，不得使同批其後各筆不寫入
     *
     * @ignore
     * @param {String} ev 輸入事件名稱字串
     * @param {Object} v 輸入該筆數據物件
     * @returns {Array|null} 回傳只含該筆數據之陣列
     */
    function evRow(ev, v) {
        try {
            return ee.listenerCount(ev) > 0 ? copyRows([v], opt.pk) : [v]
        }
        catch (err) {
            return null
        }
    }


    /**
     * 發出change事件，操作整批成功後發出，含0筆異動者(實際筆數看res)
     * 註: 每個訂閱函數皆被呼叫，其同步拋錯與回傳之Promise被拒絕者各輸出診斷一次，不影響本次操作之結果，亦不成為未處理之拒絕(R41)
     * 註: 結果以複本交給訂閱函數，訂閱函數改寫時不影響呼叫端所得之回傳值；無訂閱者時不複製；寫入途中所發者，data由呼叫處以evRow取複本
     *
     * @ignore
     * @param {String} mode 輸入操作別字串
     * @param {Object|Array|null} data 輸入本次操作之數據
     * @param {Object|Array} res 輸入本次操作之結果
     * @returns {undefined} 無回傳值
     */
    function emitChange(mode, data, res) {
        let funError = (err) => diag('change handler threw', { mode, ...diag.brief(err) }, () => err)
        if (ee.listenerCount('change') > 0) {
            evEmit(ee, 'change', [mode, data, cloneDeep(res)], { funError })
        }
    }


    /**
     * 發出error事件，操作發生錯誤時發出，錯誤訊息一律轉為字串
     * 註: 事件僅為附加通知，所送出之資訊必另有正規管道——整批性錯誤經Promise.reject，逐筆失敗經該筆之err欄位
     * 註: 每個訂閱函數皆被呼叫，其出錯之處置同emitChange(R41)
     * 註: 正常結果不得發出本事件，如insert全數已存在、save合併後內容相同、del主鍵未命中、selectByPk查無數據
     * 註: err須為已處置之值(R-DIAG): 外來值已經diag.err(整批之outErr)或為逐筆err, 本套件之固定詞彙原樣, 與reject之值或逐筆err同源; data為呼叫端之輸入, 屬回傳契約不遮罩
     * 註: 字串者(逐筆err、model載入失敗之固定訊息、經diag.err之外來字串)與ownErr登記者不再遮罩; 其餘為外來之錯誤值, 其文字由getErrMsg遮罩, 為遮罩後之副本者取outErr所記之原值文字
     *
     * @ignore
     * @param {String} mode 輸入操作別字串
     * @param {Object|Array|null} data 輸入本次操作之數據
     * @param {Error|String} err 輸入已處置之錯誤物件或字串
     * @returns {undefined} 無回傳值
     */
    function emitError(mode, data, err) {
        let funError = (errEmit) => diag('error handler threw', { mode, ...diag.brief(errEmit) }, () => errEmit)
        evEmit(ee, 'error', [mode, data, outTexts.get(err) || getErrMsg(err, isstr(err) || isOwnErr(err))], { funError })
    }


    /**
     * 入口階段(option與data之讀取)之整批性拒絕: 依原失敗通道, error事件恰一次後reject, 不寫入、不連線(第557項, R23)
     * 註: error事件之data傳null(不把不可讀之值交給訂閱函數); 本套件自身之錯誤(固定詞彙, ownErr)原樣, 其餘(如option成員為存取器而拋錯)經outErr
     *
     * @ignore
     * @param {String} mode 輸入操作別字串
     * @param {Error} err 輸入錯誤物件
     * @returns {Promise} 回傳rejected Promise
     */
    function rejectIn(mode, err) {
        let res = outErr(err, null)
        emitError(mode, null, res)
        return Promise.reject(res)
    }


    /**
     * 於呼叫當下讀取option各成員而成快照(R42)：其後呼叫端改動option，不影響本次操作
     * 註: 只取第一層，instance、transaction為原參考；依各函數讀取之次序，有不可讀者即止，其錯誤由getOpt於取用時拋出，令失敗之通道與先後不變
     * 註: option本身讀取拋錯而經chkReadable判為不可讀者(已撤銷之Proxy、get陷阱與Symbol.toStringTag拋錯者)為固定詞彙invalid option: must be a readable value;
     * 容器可讀而該成員為存取器且拋錯(chkReadable不呼叫存取器)者為invalid option.<成員>: must be a readable value(存取器拋出之文字由呼叫端之物件決定, 可能含機敏字串, 不外帶; 共同規則四.2)
     *
     * @ignore
     * @param {String} mode 輸入操作別字串
     * @param {*} option 輸入呼叫端給的option
     * @returns {Object} 回傳快照，鍵為成員名，值為{v}或{err}
     */
    function snapOpt(mode, option) {
        let r = {}
        for (let k of KS_OPT[mode]) {
            try {
                r[k] = { v: get(option, k) }
            }
            catch (err) {
                r[k] = { err: ownErr(getUnreadableMsg(chkReadable(option) !== '' ? 'option' : `option.${k}`)) }
                break
            }
        }
        return r
    }


    /**
     * 自option之快照取成員值(第557項, R23)
     * 註: 不可讀者拋出快照所記之錯誤(本套件之固定詞彙, ownErr), 由呼叫端經rejectIn處置; 取用須於各函數之預檢階段、不得遲於任何連線與寫入
     *
     * @ignore
     * @param {Object} option 輸入snapOpt所得之快照
     * @param {String} key 輸入成員名
     * @param {*} def 輸入預設值
     * @returns {*} 回傳成員值
     */
    function getOpt(option, key, def) {
        let { v, err } = option[key]
        if (err !== undefined) {
            throw err
        }
        return v === undefined ? def : v
    }


    /**
     * 於呼叫當下檢核並複製查詢條件而成快照(R42)：其後呼叫端改動條件，不影響本次操作
     * 註: 檢核與複製為同一次走訪(cvOrmFind)：先以通用之深層複製取複本再檢核者，不可列舉之鍵於複製時即消失而存取器變為值，原應拒絕之條件會變寬而命中他列(如只有不可列舉之鍵者成為{}，即全部)
     * 註: 不合法者之錯誤由takeFind於取用時拋出，令失敗之通道與先後不變(已關閉之實例先於條件)
     *
     * @ignore
     * @param {*} find 輸入呼叫端給的查詢條件
     * @returns {Object} 回傳{v}或{err}
     */
    function snapFind(find) {
        try {
            return { v: chkFindShape(find) }
        }
        catch (err) {
            return { err }
        }
    }


    /**
     * 自查詢條件之快照取條件，不合法者拋出其錯誤
     *
     * @ignore
     * @param {Object} find 輸入snapFind所得之快照
     * @returns {Object} 回傳檢核後之條件複本
     */
    function takeFind(find) {
        if (find.err !== undefined) {
            throw find.err
        }
        return find.v
    }


    /**
     * 判定data(insert、insertBulk、save、del之資料容器)是否不可讀(第557項, R23), 供四入口於hasRows判複本為沒有資料之後呼叫
     * (複製階段之拋錯不經本函數, 一律由snapData轉固定詞彙; 本函數只對[複製時可讀、其後才拋錯]之有狀態存取器可達)
     * 註: 不可讀指原型鏈上之ownKeys等陷阱拋錯者、有狀態之Symbol.toStringTag拋錯者; 探針只置於判斷為無效之後(有效輸入不多讀)
     * 註: 自有鍵與原型鏈(iseobj之for...in讀取)只於標籤為[object Object]時探針,
     * 型別陣列、Buffer等非物件者iseobj不列舉其鍵, 此處亦不可列舉其全部索引(chkReadable之ownKeys對其列舉全部索引)
     * 註: 輸入為複本, 其自有屬性(含陣列元素與巢狀值)皆已為資料屬性, 故不另自讀陣列之[0]; 複製階段之巢狀不可讀值由snapData統一轉固定詞彙(A3, 見R23)
     *
     * @ignore
     * @param {*} data 輸入呼叫端給的data
     * @returns {Boolean} 回傳data是否不可讀布林值
     */
    function isUnreadableData(data) {
        try {

            //標籤、陣列之長度與[0](isearr之讀取)
            if (chkReadable(data, { elements: 'first' }) !== '') {
                return true
            }

            //自有鍵與原型鏈(iseobj之for...in讀取)
            if (Object.prototype.toString.call(data) === '[object Object]' && chkReadable(data, { ownKeys: true }) !== '') {
                return true
            }

        }
        catch (err) {
            return true //探針自身之讀取拋錯(如有狀態之存取器於探針期間才拋錯)亦屬不可讀
        }
        return false
    }


    /**
     * 檢核批次內各元素皆為物件，有不是者(null、數字、字串、陣列等)拋出而整批拒絕(R44)
     *
     * @ignore
     * @param {Object|Array} data 輸入數據之複本
     * @returns {undefined} 無回傳值
     */
    function assertRows(data) {
        let msg = chkRows(data)
        if (msg !== null) {
            throw ownErr(msg)
        }
    }


    /**
     * data不可讀之整批性拒絕(第557項, R23): error事件恰一次(data為null)後reject, 訊息invalid data: must be a readable value
     *
     * @ignore
     * @param {String} mode 輸入操作別字串
     * @returns {Promise} 回傳rejected Promise
     */
    function procUnreadableData(mode) {
        return rejectIn(mode, ownErr(getUnreadableMsg('data')))
    }


    /**
     * 判定主鍵值是否有效(與主鍵欄型別無關之判定)
     * 註: select以外之五函數對主鍵之認定一律以本函數與normPkOf為準，令selectByPk之[命中]與insert、save、del內對既有數據之認定一致
     * 註: 有效即非空字串或有限數值(含0); new String與new Number為物件, 不拆包裝而為無效(只收原始值, 第557項全族對齊輪); NaN、±Infinity、布林、物件等為無效(見cvFind.mjs之normPk)
     * 註: 含孤立代理碼元或NUL之字串亦為無效(第66項, R13)，故selectByPk回null；寫入側(insert、insertBulk、save、del)於procPk之前即由chkWf逐筆檢出，
     * 令autoGenPk為true時呼叫端所給之不合格字串不被當成[未給主鍵]而以自動產生之主鍵取代
     *
     * @ignore
     * @param {*} v 輸入主鍵值
     * @returns {Boolean} 回傳主鍵值是否有效布林值
     */
    function isEffPk(v) {
        return normPk(v, 'any').kind !== 'invalid'
    }


    /**
     * 新增單筆，主鍵已存在者不寫入；insert與save之新增皆經此
     * 註: 主鍵是否已存在只以主鍵查詢為準，不看錯誤內容：UniqueConstraintError亦來自其他唯一欄位(sqlite另含CHECK、NOT NULL、觸發器)，
     * 而其fields於主鍵與他欄同時重複時只列其中一個，於mssql為約束名而非欄位名
     * 註: 查詢不套用model之預設scope(unscoped)，並含已軟刪除者(paranoid:false)：兩者之主鍵皆仍在資料表內
     * 註: 查詢不執行model之查詢類hook(hooks:false)：beforeFind加上條件者會查不到既有之主鍵，afterFind讀取其他欄位者會因只查主鍵欄而拋錯
     * 註: 撞主鍵之後、查詢之前該列可能已被他方刪除，故查無主鍵時重試新增；次數用盡即拋最後一次之錯誤，此時原因為其他約束
     *
     * @ignore
     * @param {Object} md 輸入資料表model物件
     * @param {Object} v 輸入已補齊並正規化主鍵之數據物件
     * @param {Object} setting 輸入sequelize之查詢設定物件，新增與查詢使用同一個交易
     * @returns {Promise} 回傳Promise，resolve回傳是否已寫入布林值，主鍵已存在者為false，reject回傳錯誤訊息
     */
    async function createOne(md, v, setting) {

        //nTry, 新增之次數上限
        let nTry = 3

        for (let i = 1; ; i++) {
            let vSend = omitGen(md, v)
            try {
                await md.create(vSend, { ...setting, [WRITE]: md })
                return true
            }
            catch (err) {

                //check, 數據帶有sqlite之生成欄者略去後重做, 不計入次數(R50)
                if (learnGen(md, [vSend], err)) {
                    i--
                    continue
                }

                //check, 非約束衝突者往外拋
                if (!isErrOf(err, Sequelize.UniqueConstraintError)) {
                    throw err
                }

                //check, 主鍵已存在
                let r = await md.unscoped().findOne({ ...setting, where: { [opt.pk]: get(v, opt.pk) }, attributes: [opt.pk], raw: true, paranoid: false, hooks: false })
                if (r !== null) {
                    return false
                }

                //check
                if (i >= nTry) {
                    throw err
                }

            }
        }

    }


    /**
     * 關閉sqlite交易之連線，並等到真正關閉；供自開之交易，與所給之交易已結束而連線仍留於連線表者(見resetTxUuid)
     * 註: 每個sqlite交易各用一條連線。正常結束者sequelize雖呼叫其close但不等待完成，返回後檔案仍可能被占用(緊接著刪除或搬移會得EBUSY)；
     * 提交或回復失敗者sequelize只向連線池銷毀該連線，而sqlite之連線不在池內、存於connectionManager.connections[交易id]，故未被關閉而鎖不放開，其後同一實例與他連線之寫入會全部SQLITE_BUSY
     * 註: 對已關閉或關閉中之連線再呼叫close，sqlite3於其關閉完成後才回呼(帶SQLITE_MISUSE)，故兩種情形同一寫法
     * 註: 關閉可能失敗(如hook於此連線上留有未finalize之陳述式，得SQLITE_BUSY)：sequelize所呼叫之close未給回呼，其失敗以error事件送出，未接者成為未捕捉例外；
     * 且sqlite3於第一次關閉失敗之前已排入之close會停住而不回呼，直到對該連線有下一次操作(失敗之後才呼叫者照常回呼)。故先接error事件，回呼與事件任一先到即結束等待，並移除該接收函數
     * 註: 排在本次之前者亦可能為關閉實例所送出之close(其失敗經自己之回呼而無error事件)，故等待期間定時以空等待(wait)推動該佇列；
     * 等待期間連線表仍留該鍵而改放代替者，令其間關閉實例者等本次之結果：已關閉者即成功(再關一次會得SQLITE_MISUSE)，仍開啟者由其再關一次而得其錯誤；
     * 若先移除該鍵，其間關閉實例者看不到該連線而回成功，關閉失敗時該連線即無人能關
     * 註: 資料庫之結果此時已確定，故關閉失敗不改寫結果，只進診斷輸出一則，與closeAfterWrite同一標籤與形狀
     * 註: 記憶體資料庫之連線為整個實例所共用，關閉即失去全部資料，不得關閉
     *
     * @ignore
     * @param {Object} sq 輸入sequelize實例
     * @param {Object} t 輸入已結束之交易物件
     * @param {String} mode 輸入操作別字串
     * @returns {Promise} 回傳Promise，恆resolve
     */
    async function closeTxConn(sq, t, mode) {
        let c = t.connection
        if (c.filename === ':memory:') {
            return
        }
        let conns = sq.connectionManager.connections

        //pmClosed, 落定為關閉之錯誤, 成功者為null或undefined
        let pmClosed = new Promise((resolve) => {
            let timer = setInterval(() => {
                c.wait?.(() => {}) //推動佇列, 單元測試之替身可無此方法
            }, 100)
            let done = (e) => {
                clearInterval(timer)
                c.removeListener('error', done)
                resolve(e)
            }
            c.once('error', done)
            c.close(done)
        })

        //代替者, 只供sequelize關閉實例時呼叫其close
        if (conns[t.id] === c) {
            conns[t.id] = {
                close: (cb) => {
                    pmClosed.then(() => (c.open ? c.close(cb) : cb(null)))
                },
            }
        }

        let err = await pmClosed
        delete conns[t.id]
        if (err && err.code !== 'SQLITE_MISUSE') {
            diagCloseFailed(mode, err)
        }
    }


    /**
     * 取交易物件之本體，非替身(見viewTx)者即其本身
     *
     * @ignore
     * @param {*} x 輸入交易物件
     * @returns {*} 回傳交易物件之本體
     */
    function rawTx(x) {
        return get(x, TX, x)
    }


    /**
     * 產生交易物件之替身，供傳給sequelize；五個寫入函數、select、selectByPk與runInTx皆不得以呼叫端之交易物件或所開之SAVEPOINT本身傳入(讀取者之例外見viewTxRead)
     * 註: sequelize以<上一層之id>-sp-<上一層之savepoints個數>為巢狀交易之名稱，整棵交易樹共用最外層之id而各層各自計數，故會同名；且每開一層或回復一層，皆把上一層之name改為該層之名稱。
     * 資料庫回復時只回到最近一個同名者，故model之hook以options.transaction自開巢狀交易時，會使本套件或呼叫端其後之回復留下先前之寫入
     * 註: 替身另有自己之id、name與savepoints，hook所開者之編號與改名皆落在替身上，既不與呼叫端之交易樹同名，亦不改動之；上述前提於sequelize升版後是否成立由test/unit-insert-tx.test.mjs釘住
     * 註: 其餘(connection、parent、options、afterCommit之登記等)以原型繼承沿用本體；finished讀寫皆轉至本體，
     * 因hook可能自行結束該交易，mysql與mariadb之驅動層於死結時亦會對options.transaction設定之
     *
     * @ignore
     * @param {*} transaction 輸入交易物件，未給交易者之值原樣回傳
     * @returns {*} 回傳替身
     */
    function viewTx(transaction) {
        if (!transaction) {
            return transaction
        }
        let raw = rawTx(transaction)

        //id, 由所屬方言產生而長度依方言(mssql之SAVEPOINT名稱上限為32字元); 所給者不是交易物件時於此拋錯, 屬整批性錯誤
        let id = raw.sequelize.getQueryInterface().queryGenerator.generateTransactionId()

        let view = Object.create(raw, {
            finished: {
                get: () => raw.finished,
                set: (v) => {
                    raw.finished = v
                },
            },
        })
        return Object.assign(view, {
            [TX]: raw,
            id,
            name: raw.name,
            savepoints: [],
        })
    }


    /**
     * 判定是否為sequelize之交易物件(含替身)
     * 註: 使用端可能另裝有一份sequelize，由其所建之交易不是本套件所引用之Transaction之實例，故亦以該交易自己之sequelize所帶之Transaction判定；兩者之處置相同
     * 註: 交易之淺複本、僅含connection或sequelize之物件視為否；讀取即拋錯之值(如陷阱拋錯之Proxy)亦視為否，見isErrOf
     *
     * @ignore
     * @param {*} x 輸入任意值
     * @returns {Boolean} 回傳是否為交易物件布林值
     */
    function isTx(x) {
        if (isErrOf(x, Sequelize.Transaction)) {
            return true
        }
        try {
            return x instanceof x.sequelize.constructor.Transaction
        }
        catch (err) {
            return false //沒有sequelize、其建構子不帶Transaction、讀取即拋錯者
        }
    }


    /**
     * 產生讀取函數所用之替身，供select與selectByPk傳給sequelize：讀取類hook(如beforeFind)亦可能以options.transaction自開巢狀交易，故與寫入函數同樣須給替身
     * 註: 所給者本身已結束，或不是交易物件者，不產生替身而以本體交給sequelize，由其自行拒絕，錯誤訊息即為sequelize所給者；替身之id與所給者不同，會使該訊息所列之id不是呼叫端之交易
     *
     * @ignore
     * @param {*} transaction 輸入呼叫端所給之交易物件
     * @returns {*} 回傳替身，或所給者之本體
     */
    function viewTxRead(transaction) {
        let raw = rawTx(transaction)
        if (!isTx(raw) || raw.finished) {
            return raw
        }
        return viewTx(raw)
    }


    /**
     * 取呼叫端所給之交易與其外之各層，由所給者起至最外層；只走訪而不判斷是否已結束(見chkTxOpen)
     *
     * @ignore
     * @param {*} transaction 輸入呼叫端所給之交易物件，無則null
     * @returns {Array} 回傳各層之交易物件(本體)陣列，未給交易者為空陣列
     */
    function getTxLayers(transaction) {
        let xs = []
        for (let x = rawTx(transaction); x && xs.indexOf(x) < 0; x = rawTx(x.parent)) { //所給者不是交易物件時, 其parent可為任意值而循環
            xs.push(x)
        }
        return xs
    }


    /**
     * 取呼叫端所給之交易之最外層，供結束時還原連線之uuid(見resetTxUuid)
     *
     * @ignore
     * @param {*} transaction 輸入呼叫端所給之交易物件，無則null
     * @returns {Object|null} 回傳最外層之交易物件(本體)，未給交易者回傳null
     */
    function getTxRoot(transaction) {
        return getTxLayers(transaction).pop() || null
    }


    /**
     * 檢查呼叫端所給之交易仍可使用；所給者或其外之任一層已提交或回復者即拋錯
     * 註: 五個寫入函數皆於入口經此，令其於任何寫入之前整批reject
     * 註: sequelize只檢查所給者本身是否已結束，故其外層已結束而所給者未結束時仍可寫入，資料會落到呼叫端以為已結束之交易之外層
     * 註: 已結束之交易使後續所有筆數皆失敗，依T4屬整批性錯誤，故save與del亦整批reject而不降為逐筆ok為0；select與selectByPk為唯讀，不經此
     *
     * @ignore
     * @param {Object|null} transaction 輸入呼叫端所給之交易物件，無則null
     * @returns {undefined} 無回傳值
     */
    function chkTxOpen(transaction) {
        for (let x of getTxLayers(transaction)) {
            if (x.finished) {
                throw ownErr(`${x.finished} has been called on this transaction(${x.id}), you can no longer use it`) //訊息之開頭同sequelize對已結束之交易所給者
            }
        }
    }


    /**
     * 將交易連線之uuid還原為最外層交易之id；五個寫入函數、select與selectByPk於落定之前皆經此，不論成敗
     * 註: sequelize於開巢狀交易時把連線之uuid改為該巢狀交易之id，開在替身上者其id與最外層不同；
     * sqlite於最外層結束時以uuid為鍵移除連線表內之連線，未還原者移除不到，其後關閉實例即因再次關閉該連線而失敗
     * 註: 最外層已結束者(如hook或呼叫端於呼叫進行中結束，或驅動層於死結時結束)其連線可能已歸還連線池而為他人所用，不得改動；
     * 只有sqlite之連線表仍以最外層之id存著同一條連線者才處置：
     * uuid仍有值者，提交或回復尚在進行，還原為最外層之id而由sequelize自行釋放；
     * uuid為undefined者，已以他鍵釋放(連線關閉中)，或提交、回復失敗而仍開啟並握鎖，此時sequelize不再處置該連線，故等其關閉並移除該鍵；
     * 關閉失敗而仍開啟者(連線上留有未finalize之陳述式)放回連線表，令其後關閉實例時再關一次；只移除鍵而未關閉者，實例關閉時亦關不到該連線，鎖與檔案占用至行程結束
     * 註: 例外: 同一次呼叫內於最外層結束之後，hook又以options.transaction開巢狀交易者，uuid再次有值而被視為尚在進行，不關閉亦不移除，該連線於關閉實例時才關閉
     * 註: 所給者不是交易物件(空值以外)者，其connection屬呼叫端，不讀取亦不改動
     * 註: 於finally內呼叫，拋錯會取代函數本身之結果或錯誤，故不得拋錯；關閉失敗只進診斷輸出(見closeTxConn)
     *
     * @ignore
     * @param {*} root 輸入最外層之交易物件(本體)，未給交易者為null
     * @param {String} mode 輸入操作別字串
     * @returns {Promise} 回傳Promise，恆resolve
     */
    async function resetTxUuid(root, mode) {

        //check
        if (!isTx(root) || !root.connection) {
            return
        }

        //c
        let c = root.connection

        //check, 未結束
        if (!root.finished) {
            c.uuid = root.id
            return
        }

        //check, 已自連線表移除, 或非以連線表管理者
        if (get(root, 'sequelize.connectionManager.connections', {})[root.id] !== c) {
            return
        }

        //check, 提交或回復尚在進行
        if (c.uuid !== undefined) {
            c.uuid = root.id
            return
        }

        await closeTxConn(root.sequelize, root, mode)

        //check, 關閉失敗而仍開啟
        if (c.open) {
            root.sequelize.connectionManager.connections[root.id] = c
        }

    }


    /**
     * 於單一交易內執行寫入函數，成功即提交，失敗即回復並拋原錯誤；insert(多筆)與insertBulk皆經此
     * 註: 呼叫端未給交易時自開；已給時以巢狀交易(SAVEPOINT)包覆，令回復範圍限於本次呼叫，提交與否仍由呼叫端決定
     * 註: SAVEPOINT開在呼叫端所給交易之替身上，寫入函數所得者又為該SAVEPOINT之替身：其名稱於整棵交易樹中不重複，且不因hook另開巢狀交易而改變，故回復必回到本次呼叫之起點
     * 註: 自開之交易為最外層者，回復時整個回復而與名稱無關，故不須替身
     * 註: 開SAVEPOINT時sequelize把連線之uuid改為替身之id，故結束後(成敗皆然，含SAVEPOINT開不成者)還原為原值：所給者不是交易物件而帶sequelize者(如交易之淺複本)不經resetTxUuid，
     * 未還原則呼叫端其後結束該交易時移除不到連線表之鍵，關閉實例即失敗；只還原由本次之替身所改者，其間已釋放(undefined)或已為他人所用者不動
     * 註: mssql之死結(錯誤碼1205)已由伺服器回復整個交易，自開之交易可整批重做，至多3次；呼叫端所給之交易則整個作廢，只能由呼叫端重做
     *
     * @ignore
     * @param {Object} md 輸入資料表model物件
     * @param {Object|null} transaction 輸入呼叫端所給之交易之替身，無則null
     * @param {String} mode 輸入操作別字串
     * @param {Function} fun 輸入寫入函數，引數為含交易之查詢設定物件；重做時會再次執行
     * @returns {Promise} 回傳Promise，resolve回傳寫入函數之結果，reject回傳錯誤訊息
     */
    async function runInTx(md, transaction, mode, fun) {

        //isOwn, 呼叫端未給交易而自開者
        let isOwn = !transaction

        //isOwnConn, 須由本函數關閉其連線者; 呼叫端所給之交易其連線屬呼叫端, 不得關閉
        let isOwnConn = isOwn && dialect === 'sqlite'

        //nTry, 執行之次數上限
        let nTry = isOwn && dialect === 'mssql' ? 3 : 1

        //onErr, 接住連線關閉失敗之error事件: sequelize於提交、回復時即關閉連線, 而該二者於執行afterCommit之登記後才返回, 其間未接者會成為未捕捉例外; 其結果由closeTxConn取得
        let onErr = () => {}

        //c, uuid, 呼叫端所給之交易之連線與其原本之uuid
        let c = isOwn ? null : transaction.connection
        let uuid = get(c, 'uuid')

        //ids, 所給之替身與SAVEPOINT之替身之id: 開SAVEPOINT與hook於其上開巢狀交易時, sequelize把連線之uuid改為其中之一
        let ids = [get(transaction, 'id')]

        try {
            for (let i = 1; ; i++) {
                let t = await md.sequelize.transaction(isOwn ? {} : { transaction })
                let tv = isOwn ? t : viewTx(t) //傳給寫入函數者
                ids.push(tv.id)
                let r = null
                let err = null
                let isErr = false

                try {
                    r = await fun({ transaction: tv })
                }
                catch (e) {
                    isErr = true
                    err = e
                }

                //onErr, 每次執行掛一個, 連線關閉後移除; 使用端自己掛在該連線者不動
                if (isOwnConn) {
                    t.connection.on('error', onErr)
                }

                try {
                    if (!isErr) {
                        await t.commit()
                    }
                    else if (!t.finished) {
                        await t.rollback()
                        err = toCanceled(err) //已回復者確定未生效(R49)
                    }
                }
                catch (e) {

                    //check, 提交失敗者交易已結束而不可再回復; 回復失敗不取代原錯誤
                    if (!isErr) {
                        isErr = true
                        err = e
                    }

                }

                //closeTxConn, 不論成敗皆等連線關閉才返回
                if (isOwnConn) {
                    await closeTxConn(md.sequelize, t, mode)
                    t.connection.removeListener('error', onErr)
                }

                //check
                if (!isErr) {
                    return r
                }

                //check, 死結
                if (i < nTry && isDeadlock(err)) {
                    continue
                }

                throw err
            }
        }
        finally {

            //還原連線之uuid
            if (c && ids.includes(c.uuid)) {
                c.uuid = uuid
            }

        }

    }


    /**
     * 檢查呼叫端所給之實例是否已關閉，已關閉者拋出令各函數於入口快速失敗
     * 註: 實例已關閉為終態，後續操作必然失敗，屬影響全部數據之整批性錯誤，
     * 故不得降為逐筆ok為0而整批resolve，亦不得以正常空結果(null、未命中、空陣列)回應——
     * 後者使[已關閉]與[查無資料]同形，去重類呼叫端將把每筆判為未存在而靜默fail-open
     * 註: 逐實例判定(R43)：是否已關閉記於closeds，以實例之close函數為鍵，不看由哪一個操作物件取得，亦不倚賴驅動層之錯誤訊息；
     * 認不出者(不是init()所得之物件)以本物件有無尚未關閉之實例判定
     * 註: 內部自行初始化者(instance為null)每次呼叫各自開關連線，不受本檢查影響
     *
     * @ignore
     * @param {Object|null} instance 輸入呼叫端所給之實例物件
     * @returns {undefined} 無回傳值
     */
    function procClosed(instance) {

        //check
        if (instance === null) {
            return
        }

        //isClosed
        let state = closeds.get(get(instance, 'close'))
        let isClosed = state === undefined ? sqOpens.size === 0 : state.closed

        //check
        if (isClosed) {
            throw ownErr(`instance is closed, need to use init() to get a new instance`)
        }

    }


    /**
     * 取實例內opt.cl之model，載入model失敗之實例拋出其錯誤；四個寫入函數(insert、insertBulk、save、del)皆經此
     * 註: 沒有資料時亦以此檢查呼叫端所給之實例，令其與有資料時之判定相同(R37)
     *
     * @ignore
     * @param {Object} si 輸入init所得之實例物件
     * @returns {Object} 回傳資料表model物件
     */
    function getMd(si) {
        if (si.err) {
            throw si.err
        }
        return si.mds[opt.cl]
    }


    /**
     * 判定錯誤是否影響後續所有筆數而應視為整批性錯誤
     * 註: 依T4之判別原則，錯誤只影響該筆資料者為逐筆失敗，影響後續所有筆數者為整批性錯誤；
     * 連線層錯誤屬後者，故於逐筆函數內攔得時須往外拋而不得降為該筆ok為0
     * 註: 連線管理器關閉後所拋者為原生Error而非sequelize之ConnectionError，故另以訊息辨識
     * 註: 每句逾時而連線已中斷者，於呼叫端所給之交易內屬整批性錯誤：該交易隨連線作廢，先前各筆亦不會生效；未給交易者其餘各筆另取連線，仍為逐筆失敗(R49)
     *
     * @ignore
     * @param {Error} err 輸入錯誤物件
     * @param {Object|null} transaction 輸入呼叫端所給之交易物件，無則null
     * @returns {Boolean} 回傳是否為整批性錯誤布林值
     */
    function isBatchLevelError(err, transaction) {

        //check, 交易已隨連線作廢
        if (transaction !== null && isConnCut(err)) {
            return true
        }

        //check, sequelize之連線層錯誤家族
        if (isErrOf(err, Sequelize.ConnectionError)) {
            return true
        }

        //msg, 只供比對而不對外, 故取未遮罩者(密碼恰為比對文字之一部分時, 遮罩會使其對不上)
        let msg = getErrorMessage(err)

        //check
        if (msg.indexOf('connection manager was closed') >= 0) {
            return true
        }
        if (msg.indexOf('SQLITE_MISUSE') >= 0) {
            return true
        }

        return false
    }


    /**
     * 取cvFind所需之依賴物件
     * 註: attrs供欄名解析(嚴格鍵)與依欄位型別檢核條件之純量, pk令主鍵欄之條件值依normPk正規化而與主鍵函數一致
     *
     * @ignore
     * @param {Object} md 輸入資料表model物件
     * @returns {Object} 回傳{attrs, pk, dialect}
     */
    function getFindCtx(md) {
        return {
            attrs: get(md, 'rawAttributes', {}),
            pk: opt.pk,
            dialect,
        }
    }


    /**
     * 檢查model之預設scope是否會使select與delAll之對象分歧
     * 註: defaultScope帶limit或offset時, select依其order取前幾筆, 而sequelize之限量刪除不採order(sqlite為rowid IN子查詢),
     * 兩者命中之數據不同而會刪錯列, 故delAll遇此類model即拒絕
     * 註: defaultScope帶group或having時, findAll套用而destroy不套用(having過濾後只回部分列, 卻刪除全部符合where者);
     * 帶非空之include時, findAll以INNER JOIN篩列(required)而destroy不JOIN; 兩者亦拒絕
     * 註: defaultScope.where含Op.and者, delAll一律拒絕(維持既有處置): 原因為sequelize預設以Object.assign合併scope與cvFind輸出之where而被頂層Op.and覆寫,
     * delAll會刪到scope範圍外之列; 自R16起建構時設定whereMergeStrategy:'and', 兩者一律以AND結合(select亦正確套用該scope), 此拒絕為保守維持, 不再是越界之防線
     *
     * @ignore
     * @param {Object} md 輸入資料表model物件
     * @returns {undefined} 無回傳值
     */
    function chkScopeForDelAll(md) {
        let sc = get(md, '_scope', {})
        let bads = []
        for (let k of ['limit', 'offset']) {
            if (get(sc, k) !== undefined) {
                bads.push(k)
            }
        }
        for (let k of ['group', 'having']) {
            let v = get(sc, k)
            if (v !== undefined && v !== null && !isarr0(v)) {
                bads.push(k)
            }
        }
        if (isearr(get(sc, 'include'))) {
            bads.push('include')
        }
        let w = get(sc, 'where')
        if (w !== null && typeof w === 'object' && Object.prototype.hasOwnProperty.call(w, Sequelize.Op.and)) {
            bads.push('where[Op.and]')
        }
        if (bads.length > 0) {
            throw ownErr(`model [${opt.cl}] has defaultScope with ${bads.join(', ')}, delAll can not delete the same rows as select`)
        }
    }


    /**
     * 正規化各筆數據之主鍵值並就地寫回, 型別不符者整批拋出
     * 註: 須於procPk之後、任何寫入之前一次完成; 已給主鍵而型別不符屬呼叫端未履行契約, 不以自動產生之主鍵取代
     * 註: 正規化值寫回數據, 令寫入值與其後各函數之比對值一致(如字串類主鍵欄之123存為'123'), 事件之數據亦為實際寫入者
     * 註: 訊息只含筆數索引與主鍵欄名, 不回顯主鍵值(第66項, R13)
     *
     * @ignore
     * @param {Object} md 輸入資料表model物件
     * @param {Array} data 輸入已補齊主鍵之數據陣列
     * @param {Array} [bads=[]] 輸入chkWf之逐筆訊息陣列, 非null者(save之不合格筆, 已另行處置為逐筆失敗)略過
     * @returns {undefined} 無回傳值
     */
    function normPks(md, data, bads = []) {
        data.forEach((v, k) => {
            if (get(bads, k, null) !== null) {
                return
            }
            let r = normPkOf(md, get(v, opt.pk))
            if (r.kind !== 'ok') {
                throw ownErr(`invalid data[${k}].${opt.pk}, type does not match pk column [${opt.pk}]`)
            }
            v[opt.pk] = r.v
        })
    }


    /**
     * 檢核各筆數據之DATE、DATEONLY欄值是否為年份在1–9999之有效時間(見cvFind.mjs之genDateChecker與inDateRange), 範圍外或無效者整批拋出
     * 註: 通過檢核之物件值(Date及其子類別、包裝物件、陣列等)由檢核函數就地換成已檢核之標準值(Date或YYYY-MM-DD文字)，令檢查之值即使用之值；操作對象為cloneDeep後之複本，呼叫端數據不變
     * 註: 須於normPks之後、任何寫入之前對全部筆數一次完成, 令拋錯時同批之有效筆數亦不會被寫入, 資料庫不變; 與條件側共用同一範圍判定
     * 註: 訊息只含筆數索引與欄名, 不回顯值; 同筆多欄範圍外者回報model屬性定義順序之第一個, 多筆範圍外者回報索引最小者
     * 註: sqlite以文字存DATE, 範圍外年份之文字與時間序不一致(哨兵new Date(8.64e15)存為275760-09-13…, 被$lt某日期誤中而遭delAll刪除), 故寫入時即拒收;
     * mssql之datetimeoffset、date範圍亦為0001–9999, 本函數於送出前即拒, 不依賴資料庫報錯, 兩方言行為一致
     *
     * @ignore
     * @param {Object} md 輸入資料表model物件
     * @param {Array} data 輸入已補齊並正規化主鍵之數據陣列
     * @param {Array} [bads=[]] 輸入chkWf之逐筆訊息陣列, 非null者(save之不合格筆, 已另行處置為逐筆失敗)略過
     * @returns {undefined} 無回傳值
     */
    function chkDates(md, data, bads = []) {
        let chk = genDateChecker(get(md, 'rawAttributes', {}))
        data.forEach((v, k) => {
            if (get(bads, k, null) !== null) {
                return
            }
            let col = chk(v)
            if (col !== null) {
                throw ownErr(`invalid data: date is not a valid time in years 1-9999 at [data[${k}].${col}]`)
            }
        })
    }


    /**
     * 將各筆數據之二進位欄之位元組值換為Buffer, 並檢核有無由所給之值即可確定不可存入之Blob與位元組值(R39, 見cvBytes.mjs);
     * 其餘(欄有setter, 或由hook、預設值所設者)於產生寫入語句時判定與轉換(見fixWriteSql.mjs)
     * 註: 須於normPks之後、任何寫入之前對全部筆數一次完成; 先於chkDates, 令DATE欄之Blob與位元組值亦依本規則處置
     * 註: 給bads者(save)有此類值之筆記入bads為該筆失敗, 未給者整批拋出; 訊息只含筆數索引與欄名, 不回顯值
     *
     * @ignore
     * @param {Object} md 輸入資料表model物件
     * @param {Array} data 輸入已補齊並正規化主鍵之數據陣列
     * @param {Array|null} [bads=null] 輸入逐筆訊息陣列, 非null之筆(已另行處置為逐筆失敗)略過
     * @returns {Array} 回傳處置後之數據陣列
     */
    function procBytes(md, data, bads = null) {
        return map(data, (v, k) => {
            if (get(bads, k, null) !== null) {
                return v
            }
            let r = cvBytes(md, v)
            if (r.col === null) {
                return r.v
            }
            let msg = `invalid data: ${r.what} can not be stored at [data[${k}].${r.col}]`
            if (bads === null) {
                throw ownErr(msg)
            }
            bads[k] = msg
            return v
        })
    }


    /**
     * 依model之主鍵欄型別正規化主鍵值
     * 註: 規則見cvFind.mjs之normPk(與w-orm-mdb同一規則), 用於selectByPk、del、save、insert與insertBulk,
     * 並與select、delAll之主鍵欄條件共用, 令各函數對主鍵之命中判定一致; 字串類主鍵欄之有限數字以String(v)處置,
     * 整數類收安全整數與標準整數寫法之字串, DECIMAL之小數位不得多於scale, 型別不符者即規格之[主鍵值無效(型別不符)]而不送查詢
     *
     * @ignore
     * @param {Object} md 輸入資料表model物件
     * @param {*} v 輸入主鍵值
     * @returns {Object} 回傳{kind,v}, kind為'ok'、'invalid'或'mismatch'
     */
    function normPkOf(md, v) {
        let attrs = get(md, 'rawAttributes', {})
        return normPk(v, getColKind(attrs, opt.pk), getColScale(attrs, opt.pk, dialect))
    }


    /**
     * 於數據物件(已cloneDeep之複本)補上主鍵值(第569項, R25)
     * 註: 主鍵欄非自有可列舉者(缺此屬性、繼承者)以Object.defineProperty定義為自有可列舉之資料屬性, 遮蔽原型上之值;
     * 不得以賦值(v[opt.pk] = id): 原型上之主鍵欄為唯讀(frozen)或僅有getter(類別之get id())者, 嚴格模式下賦值會拋TypeError, 賦值亦會觸發原型上之setter而不產生自有屬性
     * 註: 自有可列舉者(含值為undefined、null、空字串)與非物件之列維持賦值, 令insert([5])一類既有之原生TypeError不變
     *
     * @ignore
     * @param {Object} v 輸入數據物件(已cloneDeep之複本)
     * @param {String} id 輸入主鍵值
     * @returns {undefined} 無回傳值
     */
    function setPk(v, id) {
        if (v !== null && (typeof v === 'object' || typeof v === 'function') && !isOwnPk(v, opt.pk)) {
            Object.defineProperty(v, opt.pk, { value: id, writable: true, enumerable: true, configurable: true })
            return
        }
        v[opt.pk] = id
    }


    /**
     * 檢查並補齊單筆數據之主鍵
     * autoGenPk為true時未帶有效主鍵者自動產生，為false時往外拋
     * 註: 未帶有效主鍵屬呼叫端未履行契約而非某一筆資料本身之問題，故為整批性錯誤而不降級為該筆ok為0，
     * 若降級為逐筆結果，呼叫端易於整批resolve之下漏看，使[忘了給主鍵]靜默變成[少寫了幾筆]
     * 註: 主鍵只認自有可列舉之資料屬性(第569項, R25): 繼承(原型鏈上, 不論值之型別)或自有不可列舉者視為未帶, 與鍵不存在同處置(補值或拒絕);
     * 先以既有路徑取值, 值無效(未帶或無效值)即短路不查描述子, 只有值有效才查是否自有可列舉, 故有效輸入之讀取次序與次數同修前
     * 註: 本函數須於任何寫入之前一次對全部數據完成，令拋錯時同批之有效筆數亦不會被寫入
     * 註: 自動產生之主鍵值為字串，故補值前檢查主鍵欄位確為字串類型，不符者以明確訊息拋出，
     * 而非任由資料庫回報型別錯誤; 本套件之model定義於手上得知主鍵型別，故不適用T6之[套件無從得知主鍵型別]例外
     *
     * @ignore
     * @param {Object} md 輸入資料表model物件
     * @param {Object} v 輸入數據物件
     * @param {Number} k 輸入數據於陣列內之索引
     * @returns {Object} 回傳補齊主鍵之數據物件
     */
    function procPk(md, v, k) {

        //check, 有效且為自有可列舉者視為已帶(&&短路: 值無效時不查描述子)
        if (isEffPk(get(v, opt.pk)) && isOwnPk(v, opt.pk)) {
            return v
        }

        //check, autoGenPk為false時主鍵須由呼叫端自備
        if (!opt.autoGenPk) {
            throw ownErr(`invalid data[${k}].${opt.pk}, autoGenPk is false`)
        }

        //at
        let at = get(md, `rawAttributes.${opt.pk}`)
        if (!iseobj(at)) {
            throw ownErr(`can not find pk column [${opt.pk}] in model [${opt.cl}]`)
        }

        //check, 自動產生之主鍵值為字串, 主鍵欄位須為字串類型方能容納
        let tp = get(at, 'type.key', '')
        if (!arrHas(tp, ['STRING', 'TEXT', 'CHAR', 'UUID', 'CITEXT'])) {
            throw ownErr(`autoGenPk is true but pk column [${opt.pk}] in model [${opt.cl}] is [${tp}], auto generated pk is a string, need to set autoGenPk to false and supply pk by caller`)
        }

        //genIDSeq, 為UUIDv7格式而具單調遞增性, 主鍵接近順序遞增可減少索引頁面分裂; 以setPk補值(非自有可列舉者以defineProperty定義自有屬性)
        setPk(v, genIDSeq())

        return v
    }


    /**
     * 初始化sequelize
     *
     * 註: 每次呼叫各自建立並持有自己之實例(R43)：所得之close只關閉該實例，可重複呼叫，不影響其他實例與同時進行之其他呼叫；關閉後以該實例呼叫各函數者整批reject
     * 註: 初始化失敗(建構、加密設定、整理models等拋錯)者只關閉本次所建之實例；匯入model失敗者不拋錯而以回傳之err交出，其實例由呼叫本函數者關閉
     *
     * @memberOf WOrmReladb
     * @param {Boolean} [sync=false] 輸入當importModels匯入models時是否使用同步方式，將models資料變更至資料庫當中，此功能提供給createStorage之用
     * @returns {Promise} 回傳Promise，resolve回傳實例物件{mds,err,close}，close為關閉該實例之函數，reject回傳錯誤訊息
     */
    async function initSequelize(sync = false, isOut = false) { //isOut, 是否由init()交給呼叫端持有
        let err = null

        //optSeq
        let optSeq = {
            dialect,
            host,
            port,
            storage: opt.storage,
            logging: opt.logging ? logSql : false, //為函數時sequelize不再以console.log輸出(並免去logging:true之deprecation警告)
            logQueryParameters: false, //維持關閉(sequelize預設): 開啟時sql紀錄會附上綁定參數值
            define: {
                //underscored: false,
                //freezeTableName: false,
                //syncOnAssociation: true,
                //charset: 'utf8',
                //dialectOptions: {
                //  collate: 'utf8_general_ci'
                //},
                timestamps: false,
                //model之defaultScope.where與select、delAll等傳入之where一律以AND結合(R16): sequelize預設為overwrite, 同名頂層鍵後者覆寫,
                //scope.where為Sequelize.literal或Sequelize.where(非一般物件)時scope直接被丟棄, 致select與delAll越出scope
                whereMergeStrategy: 'and'
            },
            // pool: {
            //     max: 20,
            //     min: 0,
            //     idle: 10000 //The maximum time, in milliseconds, that a connection can be idle before being released.
            // },
            //sync: { force: true }, //強制同步
            ...getLimitOpts(dialect, opt.connectTimeoutMs, opt.queryTimeoutMs), //dialectOptions與pool, 只含逾時之設定
        }
        if (opt.useEncryption && dialect === 'sqlite') {
            optSeq.dialectModulePath = '@journeyapps/sqlcipher' //sqlite加密版
        }

        //mds
        let mds = null

        //sq, 本次所建之實例
        let sq = null

        //建構(缺少驅動等同步拋出)與sqlite加密設定之例外為外來值(加密設定失敗之錯誤含PRAGMA key敘述, 即帳號:密碼), 經diag.err後拋出(R-DIAG);
        //init之reject與各函數之整批reject皆源於此, 由各函數之outErr再經diag.err時已無憑證而回原物件
        try {
            sq = new Sequelize(opt.db, username, password, optSeq)
            fixWriteSql(sq, dialect)
            if (dialect !== 'sqlite') {
                setLimits(sq, dialect, opt.connectTimeoutMs, opt.queryTimeoutMs, (err) => diagCloseFailed('disconnect', err))
            }
            if (dialect === 'mssql') {
                sq.addHook('beforeQuery', fixEmptyBinary)
            }
            if (opt.useEncryption && dialect === 'sqlite') {
                await sq.query('PRAGMA cipher_compatibility = 4') //設置sqlite密鑰相容性
                await sq.query(getPragmaKeySql(username, password)) //設置slqite密碼為${username}:${password}, 為使用者名稱與密碼用冒號分隔, 其中單引號改為兩個單引號(SQL字串字面值之跳脫, 第1204項RD4)
            }

            //importModels, model完全沒有主鍵設定時以opt.pk欄為主鍵(只於記憶體內補上), 否則sequelize無法匯入(有id欄)或自行加上資料表所無之id欄(無id欄); 其錯誤只進診斷輸出之細節, 對外為本套件之固定訊息err
            let at = null //失敗之處: load為model檔存在而載入失敗, sync為model已載入而建表失敗, 其餘為null
            let onLoadErr = () => {
                at = 'load'
            }
            let onSyncErr = () => {
                at = 'sync'
            }
            let r = await pm2resolve(importModels)(opt.fdModels, sq, opt.cl, { sync, type: opt.modelType, pk: opt.pk, onLoadErr, onSyncErr })

            //check, model檔存在而載入失敗者, 與model已載入而建表失敗者, 各有訊息(R45): 檔案已有, 不應叫使用端去產生
            if (r.state === 'error' && at === 'sync') {
                diag('can not create table', { cl: opt.cl, ...diag.brief(r.msg) }, () => r)
                err = isTimeout(r.msg) ? outErr(r.msg, null) : `can not create table: ${opt.cl}` //逾時者交出該錯誤, 令呼叫端得以分辨(R49)
            }
            else if (r.state === 'error') {
                diag('can not import model', { cl: opt.cl, ...diag.brief(r.msg) }, () => r)
                let file = `${opt.cl}.${opt.modelType}`
                err = `can not import model: ${opt.cl}, ${at === 'load' ? `failed to load ${file}` : `need to use genModelsByDB, genModelsByTabs or create ${file}`}`
            }

            //mds
            mds = r.msg

            //model自身指定whereMergeStrategy時以model選項為準而蓋過上列define預設(scope又被覆寫或丟棄), 故匯入後一律設為'and'(R16)
            if (err === null) {
                for (let md of Object.values(mds)) {
                    md.options.whereMergeStrategy = 'and'
                    keepBlobDefaults(md)
                }
            }

        }
        catch (errSeq) {

            //check, 建構失敗者無新實例; 其餘只關閉sq, 加密設定失敗時其連線已開啟, 不關閉則檔案被占用
            if (sq !== null) {
                try {
                    await closeSq(sq)
                }
                catch (err) {
                    diagCloseFailed('init', err)
                }

            }

            throw diag.err(errSeq)
        }

        //sqOpens, 至此才為可用之實例
        if (isOut && err === null) {
            sqOpens.add(sq)
        }

        return { mds, err, close: genClose(sq) }
    }


    /**
     * 產生關閉指定sequelize實例之函數
     * 註: 可重複呼叫(R43)：已關閉者直接resolve，關閉進行中者共用同一次；關閉失敗者仍視為未關閉，可再呼叫
     *
     * @ignore
     * @param {Object} sq 輸入sequelize實例
     * @returns {Function} 回傳關閉函數，其回傳之Promise，resolve代表關閉成功，reject回傳錯誤訊息
     */
    function genClose(sq) {
        let state = { closed: false }
        let pmClose = null
        let run = async () => {
            try {
                await closeSq(sq)
                state.closed = true
                sqOpens.delete(sq)
            }
            finally {
                pmClose = null
            }
        }
        let close = async () => {
            if (!state.closed) {
                pmClose = pmClose ?? run()
                await pmClose
            }
        }
        closeds.set(close, state)
        return close
    }


    /**
     * 關閉指定之sequelize實例
     * 註: sqlite之storage無法開啟(資料夾、檔名超長、無權限、路徑非法等SQLITE_CANTOPEN)時，sequelize仍把開啟失敗之Database留在連線表，其close()永不回呼而使sequelize.close()永不settle(各函數隨之永不settle)；
     * 故sqlite於close前先移除未開啟之Database(dropUnopenedConn，R19)，使開啟失敗之錯誤得以既有通道交出
     *
     * @ignore
     * @param {Object} sq 輸入sequelize實例
     * @returns {Promise} 回傳Promise，resolve代表關閉成功，reject回傳錯誤訊息
     */
    async function closeSq(sq) {
        try {
            if (dialect === 'sqlite') {
                dropUnopenedConn(sq)
            }
            await sq.close()
        }
        catch (err) {
            throw diag.err(err) //驅動之關閉錯誤為外來值(R-DIAG); 各實例之close與initSequelize失敗時皆經此
        }
    }


    /**
     * 輸出關閉失敗之診斷，用於關閉失敗不得改寫結果或取代原錯誤之處
     *
     * @ignore
     * @param {String} mode 輸入操作別字串
     * @param {*} err 輸入關閉失敗之錯誤值
     * @returns {undefined} 無回傳值
     */
    function diagCloseFailed(mode, err) {
        diag('sequelize close failed', { mode, ...diag.brief(err) }, () => err)
    }


    /**
     * 寫入函數與createStorage結束時關閉其自行初始化之實例，關閉失敗只進診斷輸出
     * 註: 此時資料庫之結果已確定，若以關閉之錯誤reject，呼叫端會誤判為未寫入而重做；操作本身失敗者，原錯誤亦不得被關閉之錯誤取代
     * 註: select、selectByPk與呼叫端自行關閉實例者不經此，關閉失敗仍為reject
     *
     * @ignore
     * @param {Object} si 輸入initSequelize所得之實例物件
     * @param {String} mode 輸入操作別字串
     * @returns {Promise} 回傳Promise，恆resolve
     */
    async function closeAfterWrite(si, mode) {
        try {
            await si.close()
        }
        catch (err) {
            diagCloseFailed(mode, err)
        }
    }


    /**
     * 產生交易transaction狀態物件，當使用transaction時資料庫會上鎖，只能供調用的連線操作處理
     *
     * 註: 開於最近一次初始化成功而尚未關閉之init()實例(R43)，須與該實例一併傳入各函數；初始化進行中與失敗者(含回傳err者)不計，沒有此種實例者reject(invalid sequelize)
     *
     * @memberOf WOrmReladb
     * @returns {Promise} 回傳Promise，resolve回傳交易transaction物件，reject回傳錯誤訊息
     */
    async function genTransaction() {
        let t
        let sq = [...sqOpens].pop()
        if (sq !== undefined) {
            try {
                t = await sq.transaction() //使用Unmanaged transaction (then-callback)
            }
            catch (err) {
                throw outErr(err, null) //開啟交易失敗(連線等)為外來值(R-DIAG); 本套件之逾時錯誤與'invalid sequelize'為固定詞彙, 不經遮罩
            }
            // t.afterCommit(() => {
            //     console.log('afterCommit')
            // })
        }
        else {
            return Promise.reject(ownErr('invalid sequelize')) //本套件各函數之固定詞彙reject皆為Error物件(ownErr登記, 同invalid find、invalid data), 第1204項RD7由字串改為Error(訊息不變)
        }
        return t
    }


    /**
     * 查詢數據
     *
     * 使用須知(條件find為系列白名單, 規則同delAll, 見sgud/rule/rulebook_find.md之R11):
     * 1. 不給條件即查詢全部數據: find未給、為undefined或為{}時回傳全部數據; 給了條件才是部分查詢。
     * 2. 傳了值卻不是條件物件(null、陣列含[]與[{...}]、字串、數值、布林、函數、Date、RegExp、Map、Set、類別實例等)
     *    一律整批reject, 不視為{}。
     * 3. 條件僅支援系列白名單: 欄位等值{欄:純量}(多欄為AND)、欄位運算子$eq $ne $gt $gte $lt $lte(值為純量)與
     *    $in $nin(值為純量陣列)、文件層$and $or(值為條件物件之非空陣列, 最多999項)。純量為字串、有限數字、布林、有效Date;
     *    null僅可用於欄位等值、$eq、$ne。白名單外之運算子($not $nor $regex $options $exists $where $expr $like $ilike等)、
     *    sequelize之Op Symbol、RegExp值、陣列值(請改用$in)、欄位層$and/$or、函數值、Symbol鍵、undefined值、空的$nin/$and/$or等
     *    一律整批reject, 訊息為invalid find: 原因 at [路徑], 且於載入model與連線前即檢核。
     * 4. 欄名須完全等於model之屬性名或資料庫欄名(區分大小寫), 且為字母或底線開頭之字母/數字/底線(最多128字元);
     *    純量須符合欄位型別(如數值欄給'abc'會reject); 主鍵欄之條件值依主鍵欄型別正規化(字串類主鍵欄之{id:123}即{id:'123'})。
     * 5. 與delAll共用同一檢核與同一條件, select(find)命中之數據即delAll(find)刪除之數據。
     * 6. 語意差異(SQL式): $ne/$nin不命中欄位為NULL之數據(三值邏輯)。需明確表達時可用可攜寫法:
     *    排除NULL為{$and:[{f:{$ne:null}},{f:{$ne:x}}]}, 含NULL為{$or:[{f:null},{f:{$ne:x}}]}; 字串比對之大小寫依資料庫定序。
     *
     * 註: 恆回傳陣列, 無符合數據回傳空陣列
     * 註: option不可讀(已撤銷之Proxy等)或其成員instance、transaction為存取器而拋錯者，於入口階段整批reject(invalid option: must be a readable value、invalid option.<成員>: must be a readable value)，error事件恰一次且data為null，不連線(第557項, R23)
     *
     * @memberOf WOrmReladb
     * @param {Object} [find={}] 輸入查詢條件物件(系列白名單, 規則同delAll之使用須知第1-4點); 未給、undefined或{}回傳全部數據; 非條件物件或白名單外運算子整批reject
     * @param {Object} [option={}] 輸入設定物件，預設為{}
     * @param {Object} [option.instance=null] 輸入實例instance物件，預設為null
     * @param {Object} [option.transaction=null] 輸入交易(transaction)物件，預設為null
     * @returns {Promise} 回傳Promise，resolve回傳數據陣列，reject回傳錯誤訊息
     */
    async function select(find, option) { //find、option為呼叫當下之快照(見snapFind、snapOpt)

        //instance, transaction, option讀取拋錯(容器不可讀或成員為存取器而拋錯)者於入口階段整批reject, error事件恰一次(R23)
        let instance = null
        let transaction = null
        try {
            instance = getOpt(option, 'instance', null)
            transaction = getOpt(option, 'transaction', null)
        }
        catch (err) {
            return rejectIn('select', err)
        }

        //check
        if (opt.useEncryption && dialect === 'sqlite') {
            if (transaction !== null) {
                diag('@journeyapps/sqlcipher can not support transaction.')
            }
        }

        //isErr, res
        let isErr = false
        let res = null

        //si
        let si = instance

        //inited, 本次呼叫是否已完成初始化(僅此時finally才關閉sequelize; 預檢失敗於其前者與初始化失敗者皆不得關閉呼叫端先前持有之連線, 後者所建之實例已由initSequelize關閉)
        let inited = false

        //txRoot, 所給之交易之最外層, 供落定前還原其連線之uuid
        let txRoot = null

        try {

            //check, 實例已關閉屬整批性錯誤, 於入口快速失敗
            procClosed(instance)

            //takeFind, 條件形狀不合法者(系列白名單, R11)於載入model與建立sequelize實例之前即拋錯: 不連線、不送出任何SQL, reject並發出error事件; 其後只使用檢核後之複本
            let fd = takeFind(find)

            //initSequelize, 內部自動初始化須在try內: 其例外(如驅動缺失)與si.err同屬整批性錯誤, 方能於reject前發出error事件, model匯入失敗者其sequelize由finally關閉
            if (instance === null) {
                si = await initSequelize()
                inited = true
            }

            //check, 連線或匯入models失敗影響本次操作之全部數據, 屬整批性錯誤
            if (si.err) {
                throw si.err
            }

            //md
            let md = si.mds[opt.cl]

            //useFind, 與delAll共用cvFind(對複本再檢核一次, 冪等), 欄名、欄位型別等翻譯層不合法者於此拋錯而reject並發出error事件
            let useFind = cvFind(fd, getFindCtx(md))

            //setting, raw令回傳純數據物件而不含資料庫內部欄位
            let setting = {
                where: useFind,
                raw: true,
            }
            if (transaction !== null) {
                txRoot = getTxRoot(transaction)
                setting.transaction = viewTxRead(transaction) //令讀取類hook以options.transaction所開之巢狀交易不影響呼叫端之交易樹(R33)
            }

            //findAll, 恆回傳陣列, 無符合數據為空陣列
            res = await md.findAll(setting)
            if (!isarr(res)) {
                res = []
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err, si) //外來值經diag.err, 本套件之固定詞彙原樣; reject之值與error事件同源
        }
        finally {

            //resetTxUuid
            await resetTxUuid(txRoot, 'select')

            //close
            if (instance === null && inited) { //內部自動初始化得close
                await si.close()
            }

        }

        //check
        if (isErr) {
            emitError('select', null, res)
            return Promise.reject(res)
        }

        return res
    }


    /**
     * 由主鍵查詢單筆數據，因由資料庫依主鍵索引取值且僅回傳單筆，不需如select提取全部符合數據再處理，故數據量大時效能較佳
     *
     * 註: 主鍵欄位取自opt.pk，預設為id，支援由呼叫端指定
     * 註: 主鍵未命中或主鍵值無效皆回傳null而不reject，[命中]之判定基準與insert、save、del內對既有數據之認定一致
     * 註: 含孤立代理碼元或NUL之字串主鍵為無效而回傳null，不連線、不送查詢(第66項, R13): UTF-8存放之資料庫會把孤立代理碼元改寫為U+FFFD，若照送會命中他筆
     * 註: new String與new Number為物件，不拆包裝(只收原始值)而為無效，回傳null(第557項全族對齊輪)
     * 註: 主鍵值依主鍵欄型別正規化後查詢: 字串類主鍵欄之有限數字以String(v)處置(selectByPk(123)即查'123'), 整數類主鍵欄之標準整數寫法字串轉為數值;
     * 型別不符(整數類主鍵欄給'012'、12.4、'abc'等)亦屬主鍵值無效而回傳null
     * 註: 不可讀之pk(已撤銷之Proxy、Symbol.toStringTag拋錯者等，經wsemi之chkReadable判定)與不可讀之option(同select)為整批性錯誤: reject(invalid pk: must be a readable value、invalid option…)，error事件恰一次且data為null；可讀而非字串、非數字者(含new String、new Number)仍回傳null(第557項, R23)
     * 註: 本函數不得有副作用，故不創建資料表
     *
     * @memberOf WOrmReladb
     * @param {String|Number} pk 輸入主鍵值，即數據內opt.pk欄位之值
     * @param {Object} [option={}] 輸入設定物件，預設為{}
     * @param {Object} [option.instance=null] 輸入實例instance物件，預設為null
     * @param {Object} [option.transaction=null] 輸入交易(transaction)物件，預設為null
     * @returns {Promise} 回傳Promise，resolve回傳數據物件，若無此主鍵或主鍵值無效則回傳null，reject回傳錯誤訊息
     */
    async function selectByPk(pk, option) { //pk、option為呼叫當下之快照(見snapPk、snapOpt)

        //instance, transaction, option讀取拋錯(容器不可讀或成員為存取器而拋錯)者於入口階段整批reject, error事件恰一次(R23)
        let instance = null
        let transaction = null
        try {
            instance = getOpt(option, 'instance', null)
            transaction = getOpt(option, 'transaction', null)
        }
        catch (err) {
            return rejectIn('selectByPk', err)
        }

        //check, 實例已關閉之判定須先於[主鍵值無效回null], 否則兩者同形而使[已關閉]被誤讀為[查無資料]
        try {
            procClosed(instance)
        }
        catch (err) {
            emitError('selectByPk', null, err)
            return Promise.reject(err)
        }

        //check, 未給有效主鍵值視為查無數據, 不送查詢以免無效值被轉為null而誤中其他數據;
        //含孤立代理碼元或NUL之字串亦為無效(R13); 只收原始值: 包裝物件(new String、new Number)為物件而非字串或數值, 不拆包裝而為無效(第557項全族對齊輪)
        //無效者(normPk不讀取物件之任何成員)再以chkReadable分辨[不可讀]與[可讀而非有效](有效之字串與有限數字不多讀): 不可讀之主鍵值(已撤銷之Proxy、Symbol.toStringTag拋錯者等)為整批性錯誤:
        //reject且error事件恰一次、data為null, 訊息固定詞彙invalid pk: must be a readable value(R23; 共同規則四.5); 可讀而非字串、非數字者(含包裝物件)仍回null(不變)
        let r0 = normPk(pk.v, 'any')
        if (r0.kind !== 'ok') {
            if (!pk.isReadable) {
                return rejectIn('selectByPk', ownErr(getUnreadableMsg('pk')))
            }
            return null
        }
        pk = r0.v

        //check
        if (opt.useEncryption && dialect === 'sqlite') {
            if (transaction !== null) {
                diag('@journeyapps/sqlcipher can not support transaction.')
            }
        }

        //isErr, res
        let isErr = false
        let res = null

        //si
        let si = instance

        //inited, 本次呼叫是否已完成初始化(僅此時finally才關閉sequelize; 初始化失敗者所建之實例已由initSequelize關閉, 不得關閉呼叫端先前持有之連線)
        let inited = false

        //txRoot, 所給之交易之最外層, 供落定前還原其連線之uuid
        let txRoot = null

        try {

            //check, 實例已關閉屬整批性錯誤, 於入口快速失敗
            procClosed(instance)

            //initSequelize, 內部自動初始化須在try內: 其例外(如驅動缺失)與si.err同屬整批性錯誤, 方能於reject前發出error事件, model匯入失敗者其sequelize由finally關閉
            if (instance === null) {
                si = await initSequelize()
                inited = true
            }

            //check
            if (si.err) {
                throw si.err
            }

            //md
            let md = si.mds[opt.cl]

            //normPkOf, 依主鍵欄型別正規化, 型別不符即主鍵值無效而回null且不送查詢(送出時兩方言皆會把整數欄之'012'轉為12而命中)
            let r = normPkOf(md, pk)
            if (r.kind !== 'ok') {
                res = null
            }
            else {

                //setting
                let setting = {
                    where: { [opt.pk]: r.v },
                    raw: true,
                }
                if (transaction !== null) {
                    txRoot = getTxRoot(transaction)
                    setting.transaction = viewTxRead(transaction) //令讀取類hook以options.transaction所開之巢狀交易不影響呼叫端之交易樹(R33)
                }

                //findOne
                let v = await md.findOne(setting)

                //check, 判定基準與insert、save、del內對既有數據之認定一致
                if (iseobj(v)) {
                    res = v
                }
                else {
                    //不存在主鍵, 回傳null
                    res = null
                }

            }

        }
        catch (err) {
            isErr = true
            res = outErr(err, si) //外來值經diag.err, 本套件之固定詞彙原樣; reject之值與error事件同源
        }
        finally {

            //resetTxUuid
            await resetTxUuid(txRoot, 'selectByPk')

            //close
            if (instance === null && inited) { //內部自動初始化得close
                await si.close()
            }

        }

        //check
        if (isErr) {
            emitError('selectByPk', null, res)
            return Promise.reject(res)
        }

        return res
    }


    /**
     * 插入數據，僅於主鍵不存在時寫入，已存在者跳過且不覆寫
     *
     * 由資料庫於主鍵之唯一約束上原子完成[檢查主鍵不存在]與[寫入]，併發時同一主鍵僅有一次成功
     *
     * 註: 只有主鍵已存在者才跳過(含model之defaultScope以外、與已軟刪除而仍在資料表內者)；其他約束之衝突(如他欄之唯一約束、CHECK、NOT NULL、觸發器)為整批reject且同批皆不寫入，
     * reject之值為sequelize之錯誤物件，資料庫所給之原因在err.parent.message(R32)
     * 註: 多筆時全有全無(R33)：於單一交易內寫入，任一筆失敗即回復本次呼叫；已給option.transaction者以巢狀交易(SAVEPOINT)包覆，只回復本次呼叫而不影響交易內先前之寫入，提交與否由呼叫端決定。
     * 例外: postgres與加密之sqlite(opt.useEncryption)不包交易，逐筆自動提交，中途失敗時其前各筆已寫入(以相同主鍵重試即可)
     * 註: 所給之option.transaction或其外之任一層已提交或回復者，不分筆數一律整批reject，不寫入，error事件恰一次(R33)
     * 註: mssql遇死結(錯誤碼1205)時，本函數自開之交易整批重做，至多3次；於呼叫端所給之交易內者不重做，整個交易已由伺服器回復，須由呼叫端重做
     * 註: 提交已生效而回覆遺失(如提交當下斷線)者亦為reject，此時各筆可能已寫入；以相同主鍵重試不會重複，由本函數自動產生主鍵者則會
     * 註: 多筆時之交易在另一條連線上：model之hook內自行讀寫資料庫者須帶入options.transaction，自行以sequelize.query('BEGIN')管理交易者須改以option.transaction傳入，否則互等對方之鎖至逾時而整批reject
     * 註: 多筆時hook所得之options.transaction為本次呼叫之SAVEPOINT(未給option.transaction者為本函數自開之交易)，與insertBulk相同：hook以之自開巢狀交易(如findOrCreate)者，本次呼叫失敗時其所寫者一併回復；
     * 於其上登記之afterCommit於insert返回前即執行，呼叫端其後回復亦不撤回；commit、rollback只及於該SAVEPOINT；讀不到呼叫端設於所給交易上之自訂屬性。須待呼叫端提交才執行者，於呼叫端自己之交易上登記afterCommit(R33)
     * 註: 單筆(以及上列不包交易之兩種方言，不分筆數)而已給option.transaction者，hook所得之options.transaction為所給交易之替身：連線、是否已結束、afterCommit、commit、rollback與讀取自訂屬性皆及於所給之交易，但不是同一物件且id不同，故不得以全等或id辨識，
     * hook於其上設定之自訂屬性呼叫端亦讀不到；save、del、delAll，以及select與selectByPk之讀取類hook(如beforeFind)亦同(R33)
     * 註: 主鍵是否已存在以送入之主鍵值查詢，查詢不執行model之查詢類hook；主鍵欄有setter或於beforeCreate改寫主鍵者不在支援範圍
     * 註: 單筆之[reject即未寫入]不含INSERT之後才執行之hook(如afterCreate)拋錯者，此時該列已寫入；該hook拋UniqueConstraintError者(多筆時亦同)會被當成主鍵已存在而少計一筆
     * 註: n為輸入筆數即本次嘗試插入之基準，nInserted為實際插入筆數，全數已存在而nInserted為0屬正常結果
     * 註: 同批含重複主鍵時僅首筆計入nInserted，其餘視為已存在
     * 註: opt.autoGenPk為true(預設)時未帶有效主鍵者自動產生，為false時未帶有效主鍵即reject且同批皆不寫入
     * 註: 主鍵值依主鍵欄型別正規化後寫入(字串類主鍵欄之123存為'123')；型別不符(整數類主鍵欄給'012'等)即reject且同批皆不寫入，不以自動產生之主鍵取代
     * 註: DATE、DATEONLY欄之值(Date、epoch數值、日期字串)換算後年份須在1–9999(DATE依UTC，DATEONLY依存入之日期文字)，範圍外者(如new Date(8.64e15)、'+010000-01-01T00:00:00Z')即reject且同批皆不寫入，
     * 錯誤訊息為invalid data: date is not a valid time in years 1-9999 at [data[索引].欄名]，不回顯值；sqlite以文字存日期，範圍外年份之文字與時間序不一致，會使以日期為條件之delAll刪錯列，
     * 故兩方言一律於送出前拒收；無效時間(Invalid Date、NaN、無法解析之字串、空字串等，sqlite會存為字典序大於任何年份之文字Invalid date，mssql則由資料庫報錯)亦一併reject；
     * 日期字串所寫日期不存在或時分秒超出00:00:00–23:59:59者(如'2024-02-30'、'2024-02-29T24:00'，JavaScript會進位至次月、次日)亦視為無效時間；
     * 庫內既有之範圍外日期不遷移，須自行清理或改寫(見README)
     * 註: 主鍵與數據之字串須良構(第66項, R13): 主鍵不得含孤立代理碼元(UTF-16代理對被拆開後只剩一半, UTF-8存放時被改寫為U+FFFD而使不同主鍵寫成同一鍵)或NUL，
     * 數據之字串值與鍵名(含巢狀物件、陣列元素、Map/Set等，不論欄位是否在model內)不得含孤立代理碼元(值之NUL不拒)；U+FFFD本身與成對代理(emoji等)為良構，照常接受。
     * 任一筆不合格即reject且同批皆不寫入，訊息為invalid id: 原因 at [data[索引].主鍵欄]或invalid data: 原因 at [data[索引].路徑]，不回顯值；
     * 不隨opt.autoGenPk改變(autoGenPk為true時亦不以自動產生之主鍵取代呼叫端所給之不合格主鍵)，檢核先於連線與model載入，作用於複本
     * 註: 主鍵[給了而非字串或有限數字](布林、物件、陣列、NaN、±Infinity、BigInt、Symbol、Date、函數、new String、new Number、new Boolean等包裝物件，及讀取時拋錯之值)整批reject且同批皆不寫入，不被當成[未帶]而以自動產生之主鍵取代，不隨opt.autoGenPk改變，
     * 訊息為invalid id: not a string or finite number at [data[索引].主鍵欄]，不回顯值(第557項, R22); [未帶]只有undefined、null、空字串(含鍵不存在)
     * 註: data不可讀(已撤銷之Proxy等)或option不可讀/其成員為存取器而拋錯者，整批reject(invalid data: must be a readable value、invalid option…)，error事件恰一次且data為null，不連線(第557項, R23); data為可讀而型別不符之值(5、字串、null、{}、[]等)維持回傳空結果
     * 註: 主鍵只認自有可列舉之資料屬性(第569項, R25): 主鍵欄為繼承(原型鏈上，不論值之型別)或自有不可列舉者視為[未帶]，與鍵不存在同處置(autoGenPk為true補新主鍵、為false整批reject)，
     * 不得因繼承值而跳過、撞鍵或寫入以繼承值為主鍵之列；補值以Object.defineProperty設為自有可列舉之資料屬性(不用賦值)
     * 註: option.returnList開啟時改回與輸入等長且保序之逐筆結果陣列[{n,nInserted,ok}]，
     * 聚合計數只答得出[有幾筆是新的]而答不出[是哪幾筆]，而後者正是去重之產出物；
     * 逐筆元素之n與ok恆為1，資訊由nInserted承載，不變式為
     * 陣列長度等於輸入筆數且filter(v => v.nInserted === 1).length等於聚合模式之nInserted
     * 註: 陣列之每一元素為一列(R37)：同一物件於陣列內出現多次而未帶主鍵者各自補值；[{}]為一列沒有主鍵之資料，依opt.autoGenPk補值或整批reject，不視為沒有資料
     * 註: 沒有資料({}、[]等)者仍檢核選項(R37)：option之讀取、實例已關閉、交易已結束等之判定與有資料時相同，不合格者整批reject且error事件恰一次；皆合格者回傳空結果，不連線
     * 註: 值為undefined之欄視為未給(R38)：不寫入亦不呼叫該欄之setter，由資料表之預設值決定，沒有預設值者為NULL；null則存為NULL。JSON欄內層之undefined依JSON序列化：物件之鍵不存，陣列之元素存為null
     * 註: BLOB欄可收位元組之各種形式(R39)：Buffer、型別陣列、DataView、ArrayBuffer、SharedArrayBuffer，存入其所指範圍之位元組，讀回為Buffer；該欄有setter者，setter收到所給之值；給null者存為NULL，字串存其UTF-8位元組，數字陣列每個數字一個位元組。STRING.BINARY欄之位元組值與數字陣列同此；將字串換為UTF-8位元組者只有BLOB欄，其餘二進位欄(STRING.BINARY、CHAR.BINARY、以字串所寫之型別)請給Buffer。JSON欄內層之位元組值依JSON.stringify之結果存入
     * 註: 文字、數值、日期、布林欄不可存入位元組值(R39)：整批reject且不寫入任何一筆，訊息為invalid data: bytes can not be stored at [data[索引].欄名]，須先自行轉為文字(如buf.toString('utf8')或buf.toString('base64'))；以setter與hook執行後實際存入之值判定(DATE、DATEONLY欄與無setter之BOOLEAN欄以所給之值；BOOLEAN欄只有內容為單一位元組0或1之Buffer存為布林)，VIRTUAL欄、非model之鍵、由setter或hook轉為文字者不在此限
     * 註: Blob(含File)之內容只能以非同步讀取，不可存入任何欄位(R39)：整批reject且不寫入任何一筆，訊息為invalid data: a Blob can not be stored at [data[索引].欄名]；以實際存入之值判定，故由setter、hook、預設值設入者同；VIRTUAL欄、非model之鍵、由setter轉為他值者、JSON欄而自帶toJSON函數者不在此限
     *
     * @memberOf WOrmReladb
     * @param {Object|Array} data 輸入數據物件或陣列
     * @param {Object} [option={}] 輸入設定物件，預設為{}
     * @param {Object} [option.instance=null] 輸入實例instance物件，預設為null
     * @param {Object} [option.transaction=null] 輸入交易(transaction)物件，預設為null
     * @param {Boolean} [option.returnList=false] 輸入是否改回逐筆結果陣列布林值，預設false
     * @returns {Promise} 回傳Promise，resolve回傳插入結果{n,nInserted,ok}，或於returnList開啟時回傳[{n,nInserted,ok}]，reject回傳錯誤訊息
     */
    async function insert(data, option) { //data為呼叫當下之複本, option為呼叫當下之快照(見copyRows、snapOpt)

        //returnList, 回傳形式之切換為靜態, 僅由本選項之取值決定, 不因數據內容或執行結果而變
        //option讀取拋錯(容器不可讀或成員為存取器而拋錯)者於入口階段整批reject, error事件恰一次(R23)
        let returnList = false
        try {
            returnList = getOpt(option, 'returnList', false) === true
        }
        catch (err) {
            return rejectIn('insert', err)
        }

        //check, 判為沒有資料後以探針分辨[不可讀]與[型別不符](R23): 不可讀者整批reject(error事件恰一次), 可讀者於選項檢核之後才回傳空結果(R37)
        let bRows = hasRows(data)
        if (!bRows && isUnreadableData(data)) {
            return procUnreadableData('insert')
        }

        //instance, transaction
        let instance = null
        let transaction = null
        try {
            instance = getOpt(option, 'instance', null)
            transaction = getOpt(option, 'transaction', null)
        }
        catch (err) {
            return rejectIn('insert', err)
        }

        //check
        if (opt.useEncryption && dialect === 'sqlite') {
            if (transaction !== null) {
                diag('@journeyapps/sqlcipher can not support transaction.')
            }
        }

        //isErr, res
        let isErr = false
        let res = null

        //si
        let si = instance

        //inited, 本次呼叫是否已完成初始化(僅此時finally才關閉sequelize; 預檢失敗於其前者與初始化失敗者皆不得關閉呼叫端先前持有之連線, 後者所建之實例已由initSequelize關閉)
        let inited = false

        //txRoot, 所給之交易之最外層, 供落定前還原其連線之uuid
        let txRoot = null

        try {

            //check, 實例已關閉屬整批性錯誤, 於入口快速失敗
            procClosed(instance)

            //check, 所給之交易其任一層已結束亦屬整批性錯誤, 於任何寫入之前拒絕
            chkTxOpen(transaction)
            txRoot = getTxRoot(transaction)

            //viewTx, 其後一律以替身傳給sequelize, 令hook以options.transaction所開之巢狀交易不影響呼叫端之交易樹(R33)
            transaction = viewTx(transaction)

            //check, 沒有資料者: 選項之檢核與有資料時相同, 至此才回傳空結果; 不連線(R37)
            if (!bRows) {
                if (si !== null) {
                    getMd(si)
                }
                return returnList ? [] : { n: 0, nInserted: 0, ok: 1 }
            }

            //chkWf, 主鍵與資料之字串良構(孤立代理碼元、主鍵之NUL)逐筆檢核(R13): 先於連線、model載入與任何寫入, 檢查之物件即cloneDeep後之複本且其後只使用該複本;
            //任一筆不合格即整批拋出(以索引最小者為準)而不寫入任何一筆, 不隨autoGenPk改變, 不以自動產生之主鍵取代不合格之主鍵;
            //strictPk(R22): 主鍵[給了而非字串或有限數字](布林、物件、陣列、NaN、±Infinity、BigInt、Symbol、Date等)同屬不合格, 不被當成[未帶]而以自動產生之主鍵取代; [未帶]只有undefined、null、空字串
            assertRows(data) //先於主鍵與字串之檢核(R44)
            let bads = chkWf(Array.isArray(data) ? data : [data], opt.pk, true, true)
            let iBad = bads.findIndex((v) => v !== null)
            if (iBad >= 0) {
                throw ownErr(bads[iBad])
            }

            //initSequelize, 內部自動初始化須在try內: 其例外(如驅動缺失)與si.err同屬整批性錯誤, 方能於reject前發出error事件, model匯入失敗者其sequelize由finally關閉
            if (instance === null) {
                si = await initSequelize()
                inited = true
            }

            //md
            let md = getMd(si)

            //check
            if (!Array.isArray(data)) {
                data = [data]
            }

            //procPk, 須於任何寫入之前一次完成, 令autoGenPk為false而拋錯時同批之有效筆數亦不會被寫入
            data = map(data, (v, k) => {
                return procPk(md, v, k)
            })

            //normPks, 主鍵值依主鍵欄型別正規化後寫回, 型別不符者整批reject且不寫入任何一筆, 令insert對既有數據之認定與selectByPk一致
            normPks(md, data)

            //procBytes, BLOB欄之位元組值換為Buffer; 有會存入資料庫之Blob, 或文字等欄有位元組值者, 整批reject且不寫入任何一筆(R39)
            data = procBytes(md, data)

            //chkDates, DATE、DATEONLY欄之值須為年份在1–9999之有效時間, 範圍外或無效者整批reject且不寫入任何一筆(與條件側共用範圍判定, 見R12)
            chkDates(md, data)

            //nAll, n之基準為輸入筆數
            let nAll = size(data)

            //setting
            let setting = { }
            if (transaction !== null) {
                setting.transaction = transaction
            }

            //ins, 逐筆新增以取得精確之nInserted, 主鍵已存在者跳過, 其餘錯誤往外拋
            //註: 不採bulkCreate配合ignoreDuplicates, 因mssql未宣告該能力而選項會被靜默忽略仍撞唯一約束,
            //且bulkCreate無從回報實際插入筆數; 單筆INSERT本即由主鍵之唯一約束原子完成檢查與寫入
            let ins = (st) => {
                return pmSeries(data, (v, k) => {
                    return createOne(md, dropUndef(v), st)
                        .catch((err) => {
                            throw cvBytesErr(md, err, () => k)
                        })
                })
            }

            //useTx, 多筆於單一交易內寫入令其全有全無(R33); 單筆之單句本身即是; sqlcipher不支援transaction;
            //postgres於交易內任一句失敗後整個交易即作廢, 無法略過主鍵已存在者, 故維持逐筆自動提交
            let useTx = nAll > 1 && dialect !== 'postgres' && !(opt.useEncryption && dialect === 'sqlite')

            //bInss, 逐筆判定, 與輸入等長且保序, 供returnList直接包裝而不須另行推導
            let bInss = useTx ? await runInTx(md, transaction, 'insert', ins) : await ins(setting)

            if (returnList) {

                //res, 與輸入等長且保序之逐筆結果; 各筆之n恆為1(該筆主鍵或為命中既有或經插入而產生),
                //ok恆為1(insert之任何錯誤皆屬整批性錯誤而reject), 資訊由nInserted承載
                res = map(bInss, (bIns) => {
                    return {
                        n: 1,
                        nInserted: bIns ? 1 : 0,
                        ok: 1,
                    }
                })

            }
            else {

                //res, 全數已存在而nInserted為0屬正常結果, 不視為錯誤
                res = {
                    n: nAll,
                    nInserted: size(bInss.filter((v) => v === true)),
                    ok: 1,
                }

            }

        }
        catch (err) {
            isErr = true
            res = outErr(err, si) //外來值經diag.err, 本套件之固定詞彙原樣; reject之值與error事件同源
        }
        finally {

            //resetTxUuid
            await resetTxUuid(txRoot, 'insert')

            //close
            if (instance === null && inited) { //內部自動初始化得close
                await closeAfterWrite(si, 'insert')
            }

        }

        //check
        if (isErr) {
            emitError('insert', data, res)
            return Promise.reject(res)
        }

        //emit, 須於結果定案後發出
        emitChange('insert', data, res)

        return res
    }


    /**
     * 批次插入數據，全批視為一個單位：全部插入成功，或一筆都不寫入
     *
     * 本函數非insert之加速版，兩者衝突政策不同：insert於主鍵已存在時跳過該筆且整批ok為1，
     * 本函數則整批reject且不寫入任何一筆，同批含重複主鍵者亦視為衝突。
     * 確無衝突時兩者之可觀察結果完全相同，差異僅於有衝突時顯現。
     *
     * 註: n為輸入筆數即本次嘗試插入之基準；nInserted於成功時恆等於n，雖無額外資訊仍保留，
     * 令呼叫端得與insert共用同一段結果處理程式碼
     * 註: 不提供逐筆結果，故不出現ok為0與err；需要跳過已存在者改用insert，需要逐筆處置者改用save
     * 註: 加密之sqlite(opt.useEncryption)不包交易，以單一語句寫入
     * 註: mssql遇死結之重做、提交已生效而回覆遺失、所給之交易或其外之任一層已結束、hook內須帶入options.transaction，皆同insert(R33)
     * 註: opt.autoGenPk為true(預設)時未帶有效主鍵者自動產生，為false時未帶有效主鍵即reject且同批皆不寫入
     * 註: 主鍵值依主鍵欄型別正規化後寫入(字串類主鍵欄之123存為'123')；型別不符(整數類主鍵欄給'012'等)即reject且同批皆不寫入
     * 註: DATE、DATEONLY欄之值換算後年份須在1–9999，範圍外或無效者(如new Date(8.64e15)、new Date(NaN)、不存在之日期字串或'…T24:00')即reject且同批皆不寫入，訊息為invalid data: date is not a valid time in years 1-9999 at [data[索引].欄名]，
     * 不回顯值，兩方言一致於送出前拒收，規則同insert
     * 註: 主鍵與數據之字串須良構(孤立代理碼元、主鍵之NUL)，不合格者整批reject且同批皆不寫入，規則同insert(第66項, R13)
     * 註: 主鍵[給了而非字串或有限數字]者整批reject且同批皆不寫入(規則同insert，第557項, R22)；data或option不可讀者整批reject(規則同insert，R23)
     * 註: 主鍵只認自有可列舉之資料屬性(規則同insert，第569項, R25): 繼承或自有不可列舉之主鍵視為[未帶]，不得因繼承值而撞庫內同值之列
     * 註: [全有全無]為獨立於T7之額外要求——T7僅保證每筆之[檢查主鍵不存在]與[寫入]為原子，不保證整批。
     * mssql因綁定參數數量上限會由驅動層自動拆為多語句送出，實測1000筆之批次於末筆撞主鍵時已有946筆落盤，
     * 故一律以交易包覆並於失敗時回滾；呼叫端已給transaction時改以巢狀交易(SAVEPOINT)包覆，
     * 令回滾範圍限於本次呼叫而不影響呼叫端交易內先前之寫入
     * 註: 陣列之每一元素為一列、[{}]、沒有資料時之選項檢核、值為undefined之欄、二進位欄之位元組值與null、字串、數字陣列、文字等欄之位元組值、Blob，皆同insert(R37–R39)；惟全批以單一語句寫入，同批另有他列給該欄者，未給之列存為NULL而非資料表之預設值
     *
     * @memberOf WOrmReladb
     * @param {Object|Array} data 輸入數據物件或陣列
     * @param {Object} [option={}] 輸入設定物件，預設為{}
     * @param {Object} [option.instance=null] 輸入實例instance物件，預設為null
     * @param {Object} [option.transaction=null] 輸入交易(transaction)物件，預設為null
     * @returns {Promise} 回傳Promise，resolve回傳插入結果{n,nInserted,ok}，reject回傳錯誤訊息
     */
    async function insertBulk(data, option) { //data為呼叫當下之複本, option為呼叫當下之快照(見copyRows、snapOpt)

        //check, 判為沒有資料後以探針分辨[不可讀]與[型別不符](R23): 不可讀者整批reject(error事件恰一次), 可讀者於選項檢核之後才回傳空結果(R37)
        let bRows = hasRows(data)
        if (!bRows && isUnreadableData(data)) {
            return procUnreadableData('insertBulk')
        }

        //instance, transaction, option讀取拋錯(容器不可讀或成員為存取器而拋錯)者於入口階段整批reject, error事件恰一次(R23)
        let instance = null
        let transaction = null
        try {
            instance = getOpt(option, 'instance', null)
            transaction = getOpt(option, 'transaction', null)
        }
        catch (err) {
            return rejectIn('insertBulk', err)
        }

        //check
        if (opt.useEncryption && dialect === 'sqlite') {
            if (transaction !== null) {
                diag('@journeyapps/sqlcipher can not support transaction.')
            }
        }

        //isErr, res
        let isErr = false
        let res = null

        //si
        let si = instance

        //inited, 本次呼叫是否已完成初始化(僅此時finally才關閉sequelize; 預檢失敗於其前者與初始化失敗者皆不得關閉呼叫端先前持有之連線, 後者所建之實例已由initSequelize關閉)
        let inited = false

        //txRoot, 所給之交易之最外層, 供落定前還原其連線之uuid
        let txRoot = null

        try {

            //check, 實例已關閉屬整批性錯誤, 於入口快速失敗
            procClosed(instance)

            //check, 所給之交易其任一層已結束亦屬整批性錯誤, 於任何寫入之前拒絕
            chkTxOpen(transaction)
            txRoot = getTxRoot(transaction)

            //viewTx, 其後一律以替身傳給sequelize, 令hook以options.transaction所開之巢狀交易不影響呼叫端之交易樹(R33)
            transaction = viewTx(transaction)

            //check, 沒有資料者: 選項之檢核與有資料時相同, 至此才回傳空結果; 不連線(R37)
            if (!bRows) {
                if (si !== null) {
                    getMd(si)
                }
                return { n: 0, nInserted: 0, ok: 1 }
            }

            //chkWf, 主鍵與資料之字串良構(孤立代理碼元、主鍵之NUL)逐筆檢核(R13): 先於連線、model載入與任何寫入, 檢查之物件即cloneDeep後之複本且其後只使用該複本;
            //任一筆不合格即整批拋出(以索引最小者為準)而不寫入任何一筆, 不隨autoGenPk改變, 不以自動產生之主鍵取代不合格之主鍵; strictPk見insert(R22)
            assertRows(data) //先於主鍵與字串之檢核(R44)
            let bads = chkWf(Array.isArray(data) ? data : [data], opt.pk, true, true)
            let iBad = bads.findIndex((v) => v !== null)
            if (iBad >= 0) {
                throw ownErr(bads[iBad])
            }

            //initSequelize, 內部自動初始化須在try內: 其例外(如驅動缺失)與si.err同屬整批性錯誤, 方能於reject前發出error事件, model匯入失敗者其sequelize由finally關閉
            if (instance === null) {
                si = await initSequelize()
                inited = true
            }

            //md
            let md = getMd(si)

            //check
            if (!Array.isArray(data)) {
                data = [data]
            }

            //procPk, 須於任何寫入之前一次完成, 令autoGenPk為false而拋錯時同批皆不會被寫入
            data = map(data, (v, k) => {
                return procPk(md, v, k)
            })

            //normPks, 主鍵值依主鍵欄型別正規化後寫回, 型別不符者整批reject且不寫入任何一筆
            normPks(md, data)

            //procBytes, BLOB欄之位元組值換為Buffer; 有會存入資料庫之Blob, 或文字等欄有位元組值者, 整批reject且不寫入任何一筆(R39)
            data = procBytes(md, data)

            //chkDates, DATE、DATEONLY欄之值須為年份在1–9999之有效時間, 範圍外或無效者整批reject且不寫入任何一筆(與條件側共用範圍判定, 見R12)
            chkDates(md, data)

            //nAll, n之基準為輸入筆數
            let nAll = size(data)

            //useTx, sqlcipher不支援transaction, 該情形下改倚賴sqlite單一語句之原子性
            let useTx = !(opt.useEncryption && dialect === 'sqlite')

            //setting
            let setting = {}
            if (transaction !== null) {
                setting.transaction = transaction
            }

            //ins, bulkCreate未加任何跳過選項, 故任一筆撞主鍵即整句失敗, 同批重複主鍵亦於此被偵測為衝突; 不得經createOne(會略過主鍵已存在者)
            let ins = (st) => {
                let rows = map(data, (v) => omitGen(md, dropUndef(v)))
                return md.bulkCreate(rows, { ...st, [WRITE]: md })
                    .catch((err) => {
                        if (learnGen(md, rows, err)) {
                            return ins(st) //略去sqlite之生成欄後重做(R50)
                        }
                        throw cvBytesErr(md, err, getInd)
                    })
            }

            //getInd, 取不可存入之位元組值所屬列於data之索引; hook可改變列之次序與主鍵, 同批亦可有相同之主鍵
            let getInd = ({ value, pk, ind = -1 }) => {
                let isPk = (v) => get(v, opt.pk) === pk
                let i = data.findIndex((v) => keys(v).some((k) => v[k] === value)) //為所給之值者即該列: 複製數據時各處之位元組值皆為獨立之複本
                if (i === -1 && !isPk(data[ind])) {
                    i = data.findIndex(isPk)
                }
                return i === -1 ? Math.max(ind, 0) : i
            }

            //runInTx, 呼叫端未給交易時自開; 已給時以巢狀交易(SAVEPOINT)包覆令回滾範圍限於本次呼叫(R33)
            if (useTx) {
                await runInTx(md, transaction, 'insertBulk', ins)
            }
            else {
                await ins(setting)
            }

            //res, 全有全無故成功時nInserted恆等於n
            res = {
                n: nAll,
                nInserted: nAll,
                ok: 1,
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err, si) //外來值經diag.err, 本套件之固定詞彙原樣; reject之值與error事件同源
        }
        finally {

            //resetTxUuid
            await resetTxUuid(txRoot, 'insertBulk')

            //close
            if (instance === null && inited) { //內部自動初始化得close
                await closeAfterWrite(si, 'insertBulk')
            }

        }

        //check
        if (isErr) {
            emitError('insertBulk', data, res)
            return Promise.reject(res)
        }

        //emit, 須於結果定案後發出
        emitChange('insertBulk', data, res)

        return res
    }


    /**
     * 去除一列內值為undefined之欄位，令其與未給相同(R38)
     * 註: sequelize寫入時自行略過值為undefined之欄，惟新增時仍以undefined呼叫model自訂之setter，其所設之值會被存入，故先去除
     * 註: 沒有此類欄位者原樣回傳
     *
     * @ignore
     * @param {Object} v 輸入數據物件
     * @returns {Object} 回傳數據物件
     */
    function dropUndef(v) {
        let ks = keys(v).filter((k) => v[k] === undefined)
        if (ks.length === 0) {
            return v
        }
        let r = { ...v }
        for (let k of ks) {
            delete r[k]
        }
        return r
    }


    /**
     * 判定將數據合併進現值並存入之後，內容是否與現值相同(R38)，供save判斷是否略過寫入
     * 註: 合併取淺層，與後端整欄取代之寫入行為一致，令nModified忠實反映資料庫端是否真的寫入
     * 註: 先直接比對；不同者再以更新時實際送出之值比對(isSameStored)，令寫法不同而存入後相同者(如日期、布林、JSON、自訂setter)亦判為相同
     * 註: 送出之值由model自身產生：build執行setter與型別轉換，其所改動之各欄(含setter所設之他欄)即更新時所寫者；model有setter者，所給之值不是存入之值，故不直接比對
     * 註: 取得送出之值而拋錯者，與不可存入位元組值之欄有位元組值者(R39)，皆視為不同，照常更新，由該次更新回報錯誤
     *
     * @ignore
     * @param {Object} md 輸入資料表model物件
     * @param {Object} v 輸入數據物件，須只含自有可列舉且值不為undefined之欄位
     * @param {Object} cur 輸入現值物件，須為以raw讀回者
     * @returns {Boolean} 回傳是否相同布林值
     */
    function isSameRow(md, v, cur) {

        //attrs, stms, vt, 只取model之欄位與其setterMethods所定之鍵(可不是欄位而設他欄), 主鍵不比對
        let attrs = get(md, 'rawAttributes', {})
        let stms = keys(get(md, 'options.setterMethods'))
        let vt = pick(omit(v, opt.pk), [...keys(attrs), ...stms])

        //check, 直接比對
        let hasSetter = stms.length > 0 || some(attrs, (at) => isfun(get(at, 'set')))
        let isBad = (x, k) => isBytes(x) && isNoBytesCol(get(attrs, [k, 'type']))
        if (!hasSetter && keys(vt).every((k) => isEqual(vt[k], cur[k]) && !isBad(vt[k], k))) {
            return true
        }

        try {
            let ins = md.build(vt)
            let qg = md.sequelize.getQueryInterface().queryGenerator
            return union(keys(vt), ins.changed() || []).every((k) => {

                //check, setter未設值者、非實體欄(VIRTUAL)者與主鍵皆不寫入
                let tp = get(attrs, [k, 'type'])
                let x = toStored(ins.dataValues[k], tp) //有setter之二進位欄, 所設入之位元組值於寫入時才換為Buffer(R39)
                if (k === opt.pk || x === undefined || get(tp, 'key') === 'VIRTUAL') {
                    return true
                }

                return !isBad(x, k) && isSameStored(x, cur[k], tp, dialect, (u) => qg.format(u, attrs[k], { context: 'UPDATE' }, (r) => r))
            })
        }
        catch (err) {
            return false
        }
    }


    /**
     * 儲存單筆數據
     *
     * 採條件寫入配合衝突偵測與重試: 每次寫入本身為單一條件式原子語句——插入由主鍵之唯一約束判定、
     * 更新由WHERE主鍵之比對判定，皆非由預讀值決定其成敗；預讀僅用於選擇發出哪一條語句，
     * 選錯不會產生錯誤結果，只會被偵測並重試(插入撞既有主鍵、更新未命中任何列)，故縱使預讀值已過期，
     * 最終結果仍與該次操作單獨執行時相同。
     * 註: 不採sequelize之upsert，因sqlite無從於單一語句內回報本次係插入或更新(其created恆為null)，
     * 而insert與save之規格要求nInserted精確，兩者於sqlite互斥，故改採本形式
     * 註: [內容相同]之判定見isSameRow，相同則不寫入而nModified為0
     *
     * @ignore
     * @param {Object} md 輸入資料表model物件
     * @param {Object} v 輸入數據物件
     * @param {Boolean} autoInsert 輸入是否於查無數據時自動改以插入處理布林值
     * @param {Object|null} transaction 輸入交易(transaction)物件
     * @param {Number} k 輸入數據於陣列內之索引，供訊息使用(訊息不回顯主鍵值)
     * @returns {Promise} 回傳Promise，resolve回傳本筆儲存結果，本筆失敗時亦resolve並以ok為0回報
     */
    async function saveOne(md, v, autoInsert, transaction, k) {

        //nTry, 預測錯誤時重試, 給予有限次數令其收斂
        let nTry = 3

        //rest
        let rest = null

        //inserted, 供結果定案後發出insert事件用
        let inserted = false

        //pkv
        let pkv = get(v, opt.pk)

        //vOwn, 更新只比對與寫入自有可列舉之欄位, 與新增一致: sequelize之update與lodash之omit皆會讀入原型鏈上之欄位(R25); 值為undefined之欄視為未給(R38)
        let vOwn = dropUndef({ ...v })

        //setting
        let settingRead = {
            where: { [opt.pk]: pkv },
            raw: true,
        }
        let settingUpd = {
            where: { [opt.pk]: pkv },
        }
        let settingIns = {}
        if (transaction !== null) {
            settingRead.transaction = transaction
            settingUpd.transaction = transaction
            settingIns.transaction = transaction
        }

        for (let i = 0; i < nTry; i++) {

            try {

                //omitGen, 須先於內容是否相同之判斷: 只有生成欄與現值不同者為沒有改動(R50)
                vOwn = omitGen(md, vOwn)

                //預讀, 供判斷內容是否相同之快速路徑, 其結果不用於決定寫入內容
                let _v = await md.findOne(settingRead)

                if (iseobj(_v)) {
                    //主鍵存在

                    //check, 內容相同者不寫入
                    if (isSameRow(md, vOwn, _v)) {
                        rest = {
                            n: 1,
                            nInserted: 0,
                            nModified: 0,
                            ok: 1,
                        }
                        break
                    }

                    //update, 單一UPDATE語句由WHERE主鍵原子完成查找與更新
                    let rr = await md.update(vOwn, { ...settingUpd, [WRITE]: md })
                    let nAff = get(rr, 0, 0)

                    if (nAff > 0) {
                        rest = {
                            n: 1,
                            nInserted: 0,
                            nModified: 1,
                            ok: 1,
                        }
                        break
                    }

                    //該列已被他方刪除, 重試改走插入
                    continue
                }

                //主鍵不存在且未開啟autoInsert則不寫入以免無中生有
                if (!autoInsert) {
                    rest = {
                        n: 0,
                        nInserted: 0,
                        nModified: 0,
                        ok: 1,
                    }
                    break
                }

                //createOne, 單一INSERT語句由主鍵之唯一約束原子完成檢查與寫入; 其他約束之衝突往外拋而成為本筆失敗
                let bIns = await createOne(md, dropUndef(v), settingIns)

                if (bIns) {
                    rest = {
                        n: 1,
                        nInserted: 1,
                        nModified: 0,
                        ok: 1,
                    }
                    inserted = true
                    break
                }

                //他方已插入同一主鍵, 重試改走更新
                continue
            }
            catch (err) {

                //check, 連線層錯誤影響後續所有筆數, 依T4屬整批性錯誤, 往外拋而不降為本筆ok為0
                if (isBatchLevelError(err, transaction)) {
                    throw err
                }

                //check, 數據帶有sqlite之生成欄者略去後重做, 不計入次數(R50)
                if (learnGen(md, [vOwn], err)) {
                    i--
                    continue
                }

                //其餘錯誤視為本筆失敗, 不中斷整批, 由呼叫端以ok與err判讀; err為後端之外來值, 建立時即由getRowErr經diag.mask(R-DIAG), 令回傳值與error事件同源
                rest = {
                    n: 1,
                    nInserted: 0,
                    nModified: 0,
                    ok: 0,
                    err: getRowErr(cvBytesErr(md, err, () => k)),
                }
                break
            }

        }

        //check, 重試耗盡仍未定案
        if (rest === null) {
            rest = {
                n: 1,
                nInserted: 0,
                nModified: 0,
                ok: 0,
                err: `can not save data[${k}].${opt.pk} in ${nTry} tries`,
            }
        }

        //emit, 須於本筆結果定案後發出, 避免訂閱函數拋錯影響本筆結果
        if (inserted) {
            emitChange('insert', evRow('change', v), rest)
        }
        if (rest.ok === 0) {
            emitError('save', evRow('error', v), rest.err)
        }

        return rest
    }


    /**
     * 儲存數據，以主鍵為準更新既有數據，未給之欄位保留；主鍵不存在且option.autoInsert為true(預設)時改為插入
     *
     * 註: 回傳陣列恆與輸入等長，輸入單一物件亦回傳長度1之陣列
     * 註: n為主鍵命中筆數，值為0或1，命中(不論內容有無變更)或經插入而產生皆為1；nInserted與nModified恆同時出現
     * 註: [內容相同]之判定基準為將待寫入物件合併進現值並存入之後與現值相同，非待寫入物件與現值全等，
     * 故只給部份欄位且該些欄位值皆與現值相同時，合併結果等於現值，nModified為0，且不執行更新(hook與updatedAt亦不觸發、不變動)
     * 註: 所給之值與現值寫法不同而存入後相同者(日期字串與Date、數字與數字文字、sqlite之布林與JSON、經model之setter轉換者等)亦為內容相同；
     * 讀回之數字已失真而無從判定者(DECIMAL逾15位有效位數、sqlite之BIGINT逾安全整數等)照常寫入而nModified為1(R38)
     * 註: 所給之欄整個取代現值，JSON欄之物件與陣列不合併內層(R38)
     * 註: 值為undefined之欄視為未給(R38)：更新時保留現值且不算改動，新增時同insert
     * 註: BLOB欄之位元組值同insert(R39)，以所指範圍之位元組判定內容相同；含Blob(含File)之筆，或文字、數值、日期、布林欄會存入位元組值之筆，為該筆失敗，ok為0並附err(訊息同insert)，不寫入，同批其他筆照常
     * 註: 同批同主鍵者依序套用，各欄以最後一筆所給者為準(R37)
     * 註: 所給之option.transaction或其外之任一層已提交或回復者整批reject，不寫入，不降為逐筆ok為0，error事件恰一次(R33)
     * 註: 本筆失敗不中斷整批，該筆以ok為0並附err回報；撞唯一約束者(sqlite另含CHECK、NOT NULL、觸發器)err為資料庫所給之訊息(model自訂unique.msg者為該文字)，取不到訊息者為unknown error
     * 註: 只比對與寫入自有可列舉之欄位，繼承之欄位(如類別原型上者)於新增與更新皆不寫入(R25)
     * 註: opt.autoGenPk為true(預設)時未帶有效主鍵者自動產生，為false時未帶有效主鍵即reject且同批皆不寫入
     * 註: 主鍵值依主鍵欄型別正規化(字串類主鍵欄之123即'123')；型別不符(整數類主鍵欄給'012'等)屬呼叫端未履行契約，整批reject且同批皆不寫入
     * 註: DATE、DATEONLY欄之值換算後年份須在1–9999，範圍外或無效者(如new Date(8.64e15)、new Date(NaN)、不存在之日期字串或'…T24:00')屬呼叫端未履行契約，整批reject且同批皆不寫入(含autoInsert為false而不會寫入者；不降為該筆ok為0)，
     * 訊息為invalid data: date is not a valid time in years 1-9999 at [data[索引].欄名]，不回顯值，兩方言一致於送出前拒收，規則同insert
     * 註: 主鍵[給了而非字串或有限數字]者(規則同insert，第557項, R22)為該筆失敗，ok為0並附err(invalid id: not a string or finite number at [data[索引].主鍵欄]，不回顯值)，同批其他筆照常，不隨opt.autoGenPk改變(修前autoGenPk為false時整批reject)；
     * data或option不可讀者整批reject(invalid data: must be a readable value、invalid option…)，error事件恰一次且data為null(R23)
     * 註: 主鍵只認自有可列舉之資料屬性(規則同insert，第569項, R25): 繼承或自有不可列舉之主鍵視為[未帶](autoGenPk為true補新主鍵而新增一列、為false整批reject)，不得以繼承值更新庫內同值之列
     * 註: 主鍵與數據之字串須良構(孤立代理碼元、主鍵之NUL；規則同insert, 第66項, R13)，但不合格者為該筆失敗而非整批reject：該筆ok為0並附err(invalid id: 原因 at [data[索引].主鍵欄]或invalid data: 原因 at [data[索引].路徑]，不回顯值)，
     * 不讀取資料庫、不寫入(含autoInsert為false)，同批其他筆照常處理；不隨opt.autoGenPk改變。全部筆數皆不合格時不連線
     * 註: 陣列之每一元素為一列(R37)：同一物件於陣列內出現多次而未帶主鍵者各自補值；[{}]為一列沒有主鍵之資料，依opt.autoGenPk補值或整批reject，不視為沒有資料
     * 註: 沒有資料({}、[]等)者仍檢核選項(R37)：option之讀取、實例已關閉、交易已結束等之判定與有資料時相同，不合格者整批reject且error事件恰一次；皆合格者回傳空陣列，不連線
     *
     * @memberOf WOrmReladb
     * @param {Object|Array} data 輸入數據物件或陣列
     * @param {Object} [option={}] 輸入設定物件，預設為{}
     * @param {Object} [option.instance=null] 輸入實例instance物件，預設為null
     * @param {Object} [option.transaction=null] 輸入交易(transaction)物件，預設為null
     * @param {boolean} [option.autoInsert=true] 輸入是否於儲存時發現原本無數據，則自動改以插入處理，預設為true，只有false不插入，非布林值視為未給而用預設
     * @returns {Promise} 回傳Promise，resolve回傳與輸入等長之儲存結果陣列[{n,nInserted,nModified,ok}]，reject回傳錯誤訊息
     */
    async function save(data, option) { //data為呼叫當下之複本, option為呼叫當下之快照(見copyRows、snapOpt)

        //check, 判為沒有資料後以探針分辨[不可讀]與[型別不符](R23): 不可讀者整批reject(error事件恰一次), 可讀者於選項檢核之後才回傳空陣列(R37)
        let bRows = hasRows(data)
        if (!bRows && isUnreadableData(data)) {
            return procUnreadableData('save')
        }

        //instance, transaction, autoInsert, option讀取拋錯(容器不可讀或成員為存取器而拋錯)者於入口階段整批reject, error事件恰一次(R23)
        let instance = null
        let transaction = null
        let autoInsert = true
        try {
            instance = getOpt(option, 'instance', null)
            transaction = getOpt(option, 'transaction', null)
            autoInsert = getOpt(option, 'autoInsert', true)
            if (!isbol(autoInsert)) {
                autoInsert = true //非布林值(null、0、''等)視為未給而用預設(dspec輸入參數之檢測機制V5)
            }
        }
        catch (err) {
            return rejectIn('save', err)
        }

        //check
        if (opt.useEncryption && dialect === 'sqlite') {
            if (transaction !== null) {
                diag('@journeyapps/sqlcipher can not support transaction.')
            }
        }

        //isErr, res
        let isErr = false
        let res = null

        //si
        let si = instance

        //inited, 本次呼叫是否已完成初始化(僅此時finally才關閉sequelize; 預檢失敗於其前者與初始化失敗者皆不得關閉呼叫端先前持有之連線, 後者所建之實例已由initSequelize關閉)
        let inited = false

        //txRoot, 所給之交易之最外層, 供落定前還原其連線之uuid
        let txRoot = null

        try {

            //check, 實例已關閉屬整批性錯誤, 於入口快速失敗
            procClosed(instance)

            //check, 所給之交易其任一層已結束亦屬整批性錯誤, 於任何寫入之前拒絕
            chkTxOpen(transaction)
            txRoot = getTxRoot(transaction)

            //viewTx, 其後一律以替身傳給sequelize, 令hook以options.transaction所開之巢狀交易不影響呼叫端之交易樹(R33)
            transaction = viewTx(transaction)

            //check, 沒有資料者: 選項之檢核與有資料時相同, 至此才回傳空結果; 不連線(R37)
            if (!bRows) {
                if (si !== null) {
                    getMd(si)
                }
                return []
            }

            //chkWf, 主鍵與資料之字串良構(孤立代理碼元、主鍵之NUL)逐筆檢核(R13): 先於連線、model載入與任何讀取、寫入、刪除, 檢查之物件即cloneDeep後之複本且其後只使用該複本;
            //不合格者為該筆失敗(ok為0附err, 同批其他筆照常), bads為逐筆訊息(合格者為null); 不隨autoGenPk改變; strictPk見insert(R22): 給了而非字串或有限數字之主鍵亦為該筆失敗
            assertRows(data) //先於主鍵與字串之檢核(R44)
            let bads = chkWf(Array.isArray(data) ? data : [data], opt.pk, true, true)
            let nOk = bads.filter((v) => v === null).length

            //initSequelize, 內部自動初始化須在try內: 其例外(如驅動缺失)與si.err同屬整批性錯誤, 方能於reject前發出error事件, model匯入失敗者其sequelize由finally關閉; 全部不合格者無須連線
            if (instance === null && nOk > 0) {
                si = await initSequelize()
                inited = true
            }

            //md
            let md = si === null ? null : getMd(si)

            //check
            if (!Array.isArray(data)) {
                data = [data]
            }

            //procPk, 須於任何寫入之前一次完成, 令autoGenPk為false而拋錯時同批之有效筆數亦不會被寫入
            data = map(data, (v, k) => {
                return bads[k] !== null ? v : procPk(md, v, k)
            })

            //normPks, 主鍵值依主鍵欄型別正規化後寫回, 型別不符者整批reject且不寫入任何一筆
            normPks(md, data, bads)

            //procBytes, BLOB欄之位元組值換為Buffer; 有會存入資料庫之Blob, 或文字等欄有位元組值者, 為該筆失敗, 記入bads(R39)
            data = procBytes(md, data, bads)

            //chkDates, DATE、DATEONLY欄之值須為年份在1–9999之有效時間, 範圍外或無效者整批reject且不寫入任何一筆(含autoInsert為false而不會寫入者; 與條件側共用範圍判定, 見R12)
            chkDates(md, data, bads)

            //pmSeries
            res = await pmSeries(data, async(v, k) => {

                //check, 字串不合格、含Blob、文字等欄有位元組值之筆為該筆失敗: 不讀取資料庫、不寫入, 同批其他筆照常
                if (bads[k] !== null) {
                    emitError('save', evRow('error', v), bads[k])
                    return {
                        n: 1,
                        nInserted: 0,
                        nModified: 0,
                        ok: 0,
                        err: bads[k],
                    }
                }

                return saveOne(md, v, autoInsert, transaction, k)
            })

        }
        catch (err) {
            isErr = true
            res = outErr(err, si) //外來值經diag.err, 本套件之固定詞彙原樣; reject之值與error事件同源
        }
        finally {

            //resetTxUuid
            await resetTxUuid(txRoot, 'save')

            //close
            if (instance === null && inited) { //內部自動初始化得close
                await closeAfterWrite(si, 'save')
            }

        }

        //check
        if (isErr) {
            emitError('save', data, res)
            return Promise.reject(res)
        }

        //emit, 須於結果定案後發出
        emitChange('save', data, res)

        return res
    }


    /**
     * 刪除數據
     *
     * 註: 回傳陣列恆與輸入等長，各筆之n與nDeleted皆為主鍵命中筆數，值為0或1，未命中為0且屬正常結果
     * 註: 判斷某筆是否真的被刪除一律以nDeleted為準
     * 註: 所給之option.transaction或其外之任一層已提交或回復者整批reject，不刪除，不降為逐筆ok為0，error事件恰一次(R33)
     * 註: 本筆失敗(如外鍵約束)不中斷整批，該筆ok為0並附err，err之取法同save
     * 註: 未帶有效主鍵者為該筆之輸入問題，回ok為0與err且不送查詢條件(以免無效值被轉為null而誤中其他數據)，
     * 不中斷其餘筆數，以此與[主鍵未命中]之ok為1區辨；主鍵值與主鍵欄型別不符者(整數類主鍵欄給'012'等)亦同
     * 註: 主鍵值依主鍵欄型別正規化後刪除(字串類主鍵欄之123即'123')，正規化值寫回該筆數據
     * 註: 給了而非字串或有限數字之主鍵(布林、物件、陣列等)本即為該筆失敗(ok為0並附invalid data[索引].主鍵欄)，第557項核實不變；data或option不可讀者整批reject(invalid data: must be a readable value、invalid option…)，error事件恰一次且data為null(R23)
     * 註: 本函數不受opt.autoGenPk影響，於任一設定下皆不補值
     * 註: 主鍵只認自有可列舉之資料屬性(第569項, R25): 主鍵欄為繼承(原型鏈上，不論值之型別)或自有不可列舉者視為未給主鍵，該筆ok為0並附err(invalid data[索引].主鍵欄)，不送查詢，不得刪除庫內與繼承值相同之列
     * 註: new String與new Number為物件，不拆包裝(只收原始值)而為無效主鍵，該筆ok為0並附err(invalid data[索引].主鍵欄…；第557項全族對齊輪)
     * 註: 主鍵含孤立代理碼元或NUL者(UTF-8存放之資料庫會把孤立代理碼元改寫為U+FFFD而刪到他筆)為該筆失敗，ok為0並附err(invalid id: 原因 at [data[索引].主鍵欄]，不回顯值)，
     * 不送查詢，同批其他筆照常；只檢主鍵，其他欄位不檢(第66項, R13)；全部筆數皆不合格時不連線。其他無效主鍵之err亦不回顯主鍵值(invalid data[索引].主鍵欄…)
     * 註: [{}]為一列沒有主鍵之資料，該筆ok為0並附err，不視為沒有資料(R37)
     * 註: 沒有資料({}、[]等)者仍檢核選項(R37)：option之讀取、實例已關閉、交易已結束等之判定與有資料時相同，不合格者整批reject且error事件恰一次；皆合格者回傳空陣列，不連線
     *
     * @memberOf WOrmReladb
     * @param {Object|Array} data 輸入數據物件或陣列，會查找各數據的opt.pk值，有存在者就刪除
     * @param {Object} [option={}] 輸入設定物件，預設為{}
     * @param {Object} [option.instance=null] 輸入實例instance物件，預設為null
     * @param {Object} [option.transaction=null] 輸入交易(transaction)物件，預設為null
     * @returns {Promise} 回傳Promise，resolve回傳與輸入等長之刪除結果陣列[{n,nDeleted,ok}]，reject回傳錯誤訊息
     */
    async function del(data, option) { //data為呼叫當下之複本, option為呼叫當下之快照(見copyRows、snapOpt)

        //check, 判為沒有資料後以探針分辨[不可讀]與[型別不符](R23): 不可讀者整批reject(error事件恰一次), 可讀者於選項檢核之後才回傳空陣列(R37)
        let bRows = hasRows(data)
        if (!bRows && isUnreadableData(data)) {
            return procUnreadableData('del')
        }

        //instance, transaction, option讀取拋錯(容器不可讀或成員為存取器而拋錯)者於入口階段整批reject, error事件恰一次(R23)
        let instance = null
        let transaction = null
        try {
            instance = getOpt(option, 'instance', null)
            transaction = getOpt(option, 'transaction', null)
        }
        catch (err) {
            return rejectIn('del', err)
        }

        //check
        if (opt.useEncryption && dialect === 'sqlite') {
            if (transaction !== null) {
                diag('@journeyapps/sqlcipher can not support transaction.')
            }
        }

        //isErr, res
        let isErr = false
        let res = null

        //si
        let si = instance

        //inited, 本次呼叫是否已完成初始化(僅此時finally才關閉sequelize; 預檢失敗於其前者與初始化失敗者皆不得關閉呼叫端先前持有之連線, 後者所建之實例已由initSequelize關閉)
        let inited = false

        //txRoot, 所給之交易之最外層, 供落定前還原其連線之uuid
        let txRoot = null

        try {

            //check, 實例已關閉屬整批性錯誤, 於入口快速失敗
            procClosed(instance)

            //check, 所給之交易其任一層已結束亦屬整批性錯誤, 於任何寫入之前拒絕
            chkTxOpen(transaction)
            txRoot = getTxRoot(transaction)

            //viewTx, 其後一律以替身傳給sequelize, 令hook以options.transaction所開之巢狀交易不影響呼叫端之交易樹(R33)
            transaction = viewTx(transaction)

            //check, 沒有資料者: 選項之檢核與有資料時相同, 至此才回傳空結果; 不連線(R37)
            if (!bRows) {
                if (si !== null) {
                    getMd(si)
                }
                return []
            }

            //chkWf, 主鍵之字串良構(孤立代理碼元、主鍵之NUL)逐筆檢核(R13): 先於連線、model載入與任何讀取、寫入、刪除, 檢查之物件即cloneDeep後之複本且其後只使用該複本;
            //不合格者為該筆失敗(ok為0附err, 同批其他筆照常), bads為逐筆訊息(合格者為null); 不隨autoGenPk改變
            let bads = chkWf(Array.isArray(data) ? data : [data], opt.pk, false)
            let nOk = bads.filter((v) => v === null).length

            //initSequelize, 內部自動初始化須在try內: 其例外(如驅動缺失)與si.err同屬整批性錯誤, 方能於reject前發出error事件, model匯入失敗者其sequelize由finally關閉; 全部不合格者無須連線
            if (instance === null && nOk > 0) {
                si = await initSequelize()
                inited = true
            }

            //md
            let md = si === null ? null : getMd(si)

            //check
            if (!Array.isArray(data)) {
                data = [data]
            }

            //pmSeries
            res = await pmSeries(data, async(v, k) => {

                //rest
                let rest = null

                //check, 主鍵字串不合格之筆為該筆失敗: 不送查詢, 同批其他筆照常
                if (bads[k] !== null) {
                    rest = {
                        n: 0,
                        nDeleted: 0,
                        ok: 0,
                        err: bads[k],
                    }
                    emitError('del', evRow('error', v), rest.err)
                    return rest
                }

                //pkv, 不是物件之元素沒有主鍵(R44)
                let pkv = isRow(v) ? get(v, opt.pk) : undefined

                //check, 未帶有效主鍵者不補值亦不送查詢, 直接視為該筆無法處理; 主鍵只認自有可列舉之資料屬性(第569項, R25):
                //繼承(原型鏈上)或自有不可列舉者視為未帶, 不得以讀得之繼承值刪除庫內同值之列; 先以既有路徑取值, 值無效即短路不查描述子
                if (!isEffPk(pkv) || !isOwnPk(v, opt.pk)) {

                    //rest
                    rest = {
                        n: 0,
                        nDeleted: 0,
                        ok: 0,
                        err: `invalid data[${k}].${opt.pk}`,
                    }

                    //emit
                    emitError('del', evRow('error', v), rest.err)

                    return rest
                }

                //normPkOf, 主鍵值與主鍵欄型別不符亦屬未帶有效主鍵, 不送查詢(送出時兩方言皆會把整數欄之'012'轉為12而誤刪)
                let r = normPkOf(md, pkv)
                if (r.kind !== 'ok') {

                    //rest
                    rest = {
                        n: 0,
                        nDeleted: 0,
                        ok: 0,
                        err: `invalid data[${k}].${opt.pk}, type does not match pk column`,
                    }

                    //emit
                    emitError('del', evRow('error', v), rest.err)

                    return rest
                }

                //寫回正規化值, 令事件之數據與實際送出者一致
                v[opt.pk] = r.v

                //setting
                let setting = {
                    where: { [opt.pk]: r.v },
                }
                if (transaction !== null) {
                    setting.transaction = transaction //destroy的說明寫不需transaction但實際需要 (2020/10/07)
                }

                //destroy, 單一DELETE語句即可取得命中筆數, 不另行findOne以免多一次往返且與刪除間存在競態
                await md.destroy(setting)
                    .then((r) => {

                        //nDel, n與nDeleted皆為主鍵命中筆數, 未命中為0且屬正常結果
                        let nDel = isnum(r) ? r : 0

                        //rest
                        rest = {
                            n: nDel,
                            nDeleted: nDel,
                            ok: 1,
                        }

                    })
                    .catch((err) => {

                        //check, 連線層錯誤影響後續所有筆數, 依T4屬整批性錯誤, 往外拋而不降為本筆ok為0
                        if (isBatchLevelError(err, transaction)) {
                            throw err
                        }

                        //rest, 本筆失敗不中斷整批; err為後端之外來值, 建立時即由getRowErr經diag.mask(R-DIAG), 令回傳值與error事件同源
                        rest = {
                            n: 1,
                            nDeleted: 0,
                            ok: 0,
                            err: getRowErr(err),
                        }

                        //emit
                        emitError('del', evRow('error', v), rest.err)

                    })

                return rest
            })

        }
        catch (err) {
            isErr = true
            res = outErr(err, si) //外來值經diag.err, 本套件之固定詞彙原樣; reject之值與error事件同源
        }
        finally {

            //resetTxUuid
            await resetTxUuid(txRoot, 'del')

            //close
            if (instance === null && inited) { //內部自動初始化得close
                await closeAfterWrite(si, 'del')
            }

        }

        //check
        if (isErr) {
            emitError('del', data, res)
            return Promise.reject(res)
        }

        //emit, 須於結果定案後發出
        emitChange('del', data, res)

        return res
    }


    /**
     * 依條件刪除多筆數據(破壞性操作, 須審慎使用, 非必要不用; 刪除單筆請用del), 需與del分開，避免未傳數據導致直接刪除全表
     *
     * 使用須知:
     * 1. 不給條件即刪除全部數據: find未給、為undefined或為{}時, 刪除資料表內全部數據, 不另行確認。給了條件才是部分刪除。
     * 2. 傳了值卻不是條件物件(null、陣列含[]與[{...}]、字串、數值、布林、函數、Date、RegExp、Map、Set、類別實例等)
     *    一律整批reject, 不視為{}, 不刪除任何數據。
     * 3. 條件僅支援系列白名單: 欄位等值{欄:純量}(多欄為AND)、欄位運算子$eq $ne $gt $gte $lt $lte(值為純量)與
     *    $in $nin(值為純量陣列)、文件層$and $or(值為條件物件之非空陣列, 最多999項)。純量為字串、有限數字、布林、有效Date;
     *    null僅可用於欄位等值、$eq、$ne。白名單外之運算子($not $nor $regex $options $exists $where $expr $like $ilike等)、
     *    sequelize之Op Symbol、RegExp值、陣列值(請改用$in)、欄位層$and/$or、子查詢、函數值、Symbol鍵、undefined值、
     *    空的$nin/$and/$or等一律整批reject, 訊息為invalid find: 原因 at [路徑], 且不刪除任何數據。
     * 4. 與select共用同一檢核與同一條件, select(find)命中之數據即本函數刪除之數據; 建議先以select(find)確認命中範圍再刪除。
     *    欄名須完全等於model之屬性名或資料庫欄名(區分大小寫); 純量須符合欄位型別; 主鍵欄之條件值依主鍵欄型別正規化。
     * 5. 條件值若來自可能為undefined、null或空陣列之變數, 呼叫端須先自行判斷; undefined值會reject而非被忽略,
     *    空的$nin會reject, $in:[]則為恆假(刪除0筆)。
     * 6. 語意差異(SQL式): $ne/$nin不命中欄位為NULL之數據(三值邏輯)。需明確表達時可用可攜寫法:
     *    排除NULL為{$and:[{f:{$ne:null}},{f:{$ne:x}}]}, 含NULL為{$or:[{f:null},{f:{$ne:x}}]}; 字串比對之大小寫依資料庫定序。
     *
     * 註: n與nDeleted皆為實際刪除筆數，兩者恆相等，n不得取全表筆數
     * 註: 條件無命中時回{n:0,nDeleted:0,ok:1}，不視為錯誤
     * 註: 所給之option.transaction或其外之任一層已提交或回復者整批reject，不刪除，error事件恰一次(R33)
     * 註: option不可讀或其成員instance、transaction為存取器而拋錯者，於入口階段整批reject(invalid option…)，error事件恰一次且data為null，不刪除任何數據(第557項, R23)
     *
     * @memberOf WOrmReladb
     * @param {Object} [find={}] 輸入刪除條件物件(系列白名單, 見使用須知)，不給予find則代表刪除全部數據
     * @param {Object} [option={}] 輸入設定物件，預設為{}
     * @param {Object} [option.instance=null] 輸入實例instance物件，預設為null
     * @param {Object} [option.transaction=null] 輸入交易(transaction)物件，預設為null
     * @returns {Promise} 回傳Promise，resolve回傳刪除結果{n,nDeleted,ok}，reject回傳錯誤訊息
     */
    async function delAll(find, option) { //find、option為呼叫當下之快照(見snapFind、snapOpt)

        //instance, transaction, option讀取拋錯(容器不可讀或成員為存取器而拋錯)者於入口階段整批reject, error事件恰一次(R23)
        let instance = null
        let transaction = null
        try {
            instance = getOpt(option, 'instance', null)
            transaction = getOpt(option, 'transaction', null)
        }
        catch (err) {
            return rejectIn('delAll', err)
        }

        //check
        if (opt.useEncryption && dialect === 'sqlite') {
            if (transaction !== null) {
                diag('@journeyapps/sqlcipher can not support transaction.')
            }
        }

        //isErr, res
        let isErr = false
        let res = null

        //si
        let si = instance

        //inited, 本次呼叫是否已完成初始化(僅此時finally才關閉sequelize; 預檢失敗於其前者與初始化失敗者皆不得關閉呼叫端先前持有之連線, 後者所建之實例已由initSequelize關閉)
        let inited = false

        //txRoot, 所給之交易之最外層, 供落定前還原其連線之uuid
        let txRoot = null

        try {

            //check, 實例已關閉屬整批性錯誤, 於入口快速失敗
            procClosed(instance)

            //check, 所給之交易其任一層已結束亦屬整批性錯誤, 於任何寫入之前拒絕
            chkTxOpen(transaction)
            txRoot = getTxRoot(transaction)

            //viewTx, 其後一律以替身傳給sequelize, 令hook以options.transaction所開之巢狀交易不影響呼叫端之交易樹(R33)
            transaction = viewTx(transaction)

            //takeFind, 條件形狀不合法者(系列白名單, R11)於載入model與建立sequelize實例之前即拋錯: 不連線、不送出任何SQL、不刪除任何數據; 其後只使用檢核後之複本
            let fd = takeFind(find)

            //initSequelize, 內部自動初始化須在try內: 其例外(如驅動缺失)與si.err同屬整批性錯誤, 方能於reject前發出error事件, model匯入失敗者其sequelize由finally關閉
            if (instance === null) {
                si = await initSequelize()
                inited = true
            }

            //check
            if (si.err) {
                throw si.err
            }

            //md
            let md = si.mds[opt.cl]

            //useFind, 與select共用cvFind(對複本再檢核一次, 冪等), 令刪除之數據即select命中之數據; 翻譯層不合法者於此拋錯而不刪除任何數據
            let useFind = cvFind(fd, getFindCtx(md))

            //chkScopeForDelAll, model之預設scope會使刪除對象與select分歧者拒絕
            chkScopeForDelAll(md)

            //setting
            let setting = {
                where: useFind,
            }
            if (transaction !== null) {
                setting.transaction = transaction //destroy的說明寫不需transaction但實際需要 (2020/10/07)
            }

            //destroy, n與nDeleted皆為實際刪除筆數, 條件無命中時為0且屬正常結果
            let r = await md.destroy(setting)
            let nDel = isnum(r) ? r : 0

            //res
            res = {
                n: nDel,
                nDeleted: nDel,
                ok: 1,
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err, si) //外來值經diag.err, 本套件之固定詞彙原樣; reject之值與error事件同源
        }
        finally {

            //resetTxUuid
            await resetTxUuid(txRoot, 'delAll')

            //close
            if (instance === null && inited) { //內部自動初始化得close
                await closeAfterWrite(si, 'delAll')
            }

        }

        //check
        if (isErr) {
            emitError('delAll', null, res)
            return Promise.reject(res)
        }

        //emit, 須於結果定案後發出
        emitChange('delAll', null, res)

        return res
    }


    /**
     * 創建sqlite資料庫檔案
     *
     * 註: opt.useStable為true時經佇列執行，可與其他函數同時呼叫(R43)
     *
     * @memberOf WOrmReladb
     * @returns {Promise} 回傳Promise，resolve回傳創建結果，reject回傳錯誤訊息
     */
    async function createStorage() {

        //pm
        let pm = genPm()

        //initSequelize
        let si = await initSequelize(true)

        //close
        await closeAfterWrite(si, 'createStorage')

        //check
        if (si.err) {
            pm.reject(si.err)
        }
        else {
            pm.resolve('created')
        }

        return pm
    }


    /**
     * 由指定資料庫生成各資料表的models資料
     *
     * 目前僅能產生js檔格式，且mssql欄位為nvarchar(MAX)無法自動轉成TEXT格式
     *
     * include from: [w-auto-sequelize](https://github.com/yuda-lyu/w-auto-sequelize)
     *
     * 失敗一律reject(w-auto-sequelize 1.0.53起，本函數直接回傳其promise)：建表清單、描述表、外鍵查詢、連線、建立輸出資料夾與寫出models檔失敗皆reject，不再只記錄診斷輸出而以空或部分結果resolve(亦不再有永不settle者)；除寫出某個models檔本身失敗者(已寫出之檔不回復)外，失敗時不寫出任何models檔；診斷輸出照舊先於reject寫出。資料庫沒有任何資料表不是失敗，resolve空結果{ tables: {}, foreignKeys: {} }
     *
     * 表名不可作為檔名(wsemi之isFileName判定：含路徑分隔字元、為.或..、含NUL，Windows另含<>:"|?*與控制字元，或為空)者，w-auto-sequelize 1.0.118起整批reject固定字串invalid table name: not usable as a file name (m of n tables, first at index i), no model file written(不含該表名，只以筆數與序號定位)，先於建立輸出資料夾、不寫任何檔；
     * 寫入models檔之表名與欄名由w-auto-sequelize轉為字串字面值，含引號、反斜線、換行等字元者不再使整個檔案無法載入(本函數不改其產出)
     *
     * opt.connectTimeoutMs與opt.queryTimeoutMs不適用於本函數：連線由w-auto-sequelize建立，等待之上限依驅動之預設(mssql為連線15秒、每句15秒；postgres為無上限)
     *
     * 診斷輸出(sql紀錄與建表、外鍵查詢失敗)經本套件單一出口：預設承接建構時之opt.logging、opt.logDetail、opt.funLog，標籤加前綴'genModelsByDB '(如'genModelsByDB sql'、'genModelsByDB tables catch')，option內給予者(型別正確)覆寫單次呼叫；連線字串、帳號、密碼與sqlite檔案路徑(含opt.url、option.username、option.password、option.storage)於細節皆以***遮罩
     *
     * option不可讀(已撤銷之Proxy、ownKeys陷阱或Symbol.toStringTag拋錯之物件)或其成員為存取器而拋錯者，展開時即同步throw固定詞彙invalid option: must be a readable value(不含原例外文字，不連線；第557項, R23)
     *
     * reject之值為w-auto-sequelize所給(其固定詞彙如need username原樣；後端錯誤中單次呼叫之憑證已由w-auto-sequelize遮罩)；w-auto-sequelize 1.0.118起參數無效亦reject、不同步拋出(本函數不包裝、不吞掉其promise)，
     * 本函數自身之同步throw只有option不可讀之invalid option: must be a readable value，與下列決定儲存位置之三鍵無效者
     *
     * option.db與option.fdModels優先於建構時之opt.db與opt.fdModels，models檔寫於option.fdModels所指之資料夾；option.db、option.fdModels、option.storage為undefined或null者為未給，前二者沿用建構時之值，option.storage為'./worm.db'。
     * 三鍵給了而不是有內容之字串者(空字串、數字、包裝物件等)同步throw Error('invalid option.<鍵>: must be a non-empty string')，不改用建構時之值或預設，否則會讀取或寫入沒有人指定之位置(R40)；不可讀、含孤立代理碼元者同為拒絕。
     * option.fdModels之任一段以點結尾者為must not end with a dot；option.storage之限制同建構之opt.storage(另有最末段以空白結尾之must not end with a space，與option.dialect為'sqlite'時之NUL與':memory:')。拒絕皆先於任何連線與建立資料夾，訊息不含所給之值
     *
     * @memberOf WOrmReladb
     * @param {Object} [option={}] 輸入設定物件，預設{}
     * @param {String} [option.storage='./worm.db'] 輸入sqlite資料庫檔案位置字串，未給(undefined、null)者為預設，給了而無效者同步throw，限制同建構之opt.storage，預設'./worm.db'
     * @param {String} [option.db] 輸入資料庫名稱字串，優先於建構時之opt.db(預設'worm')，未給(undefined、null)者沿用建構時之opt.db，給了而不是有內容之字串者同步throw
     * @param {String} [option.username='username'] 輸入使用者名稱字串，預設'username'。為直接給值，不以百分比解碼(與opt.url內者不同)
     * @param {String} [option.password='password'] 輸入密碼字串，預設'password'。為直接給值，不以百分比解碼(與opt.url內者不同)
     * @param {String} [option.dialect='mssql'] 輸入資料庫種類字串，預設'mssql'，可選'mssql', 'sqlite', 'mysql', 'mariadb', 'postgres'
     * @param {String} [option.fdModels] 輸入models儲存的資料夾名稱字串，優先於建構時之opt.fdModels(預設'./models')，未給(undefined、null)者沿用建構時之opt.fdModels，給了而不是有內容之字串者與任一段以點結尾者同步throw
     * @param {String} [option.host='localhost'] 輸入連線主機host位址字串，預設'localhost'
     * @param {Integer} [option.port=1433] 輸入連線主機port整數，預設1433
     * @param {Boolean} [option.logging] 輸入是否紀錄實際執行的sql指令布林值，預設承接建構時之opt.logging，型別錯誤者沿用建構時之設定。為true時預設只輸出敘述種類(如'genModelsByDB sql { stmt: 'SELECT' }')，sql全文需搭配logDetail或funLog
     * @param {Boolean} [option.logDetail] 輸入是否於console輸出遮罩後之細節布林值，預設承接建構時之opt.logDetail，型別錯誤者沿用建構時之設定。為true時console輸出(label, 細節)：sql全文以console.log('genModelsByDB sql', sql全文)、建表或外鍵查詢失敗之錯誤物件副本以console.error('genModelsByDB tables catch', 錯誤)等，有洩漏個資之風險，僅供除錯使用，連線字串、帳密與sqlite檔案路徑仍遮罩
     * @param {Function} [option.funLog] 輸入診斷輸出函數(label, safe, detail)，預設承接建構時之opt.funLog，非函數者沿用建構時之設定。給予時診斷輸出只交給此函數(不寫console)：label為'genModelsByDB sql'、'genModelsByDB foreign keys catch'、'genModelsByDB tables catch'，safe為不含個資之摘要(如{ stmt: 'SELECT' }、{ errType: 'SequelizeConnectionError', errCode: 'SQLITE_CANTOPEN' })，detail為完整細節(帳密與sqlite檔案路徑已遮罩為***)
     * @returns {Promise} 回傳Promise，resolve回傳產生的models資料{ tables, foreignKeys }，reject回傳錯誤(缺必填等w-auto-sequelize自身之檢查為固定字串如need username；建表清單、描述表、外鍵查詢、連線、建立資料夾與寫檔失敗為後端或fs之錯誤，其中單次呼叫之憑證已遮罩)
     */
    function genModelsByDB(option = {}) {

        //default
        let def = {
            username: 'username',
            password: 'password',
            dialect: 'mssql',
            host: 'localhost',
            port: 1433,
            storage: './worm.db',
        }

        //merge, 展開option讀其自有鍵與值: 容器不可讀(已撤銷之Proxy、ownKeys陷阱與Symbol.toStringTag拋錯者)或成員為存取器而拋錯者(拋出之文字由呼叫端決定, 不外帶; 共同規則四.1、四.2),
        //一律同步throw固定詞彙invalid option: must be a readable value(R23; 本函數既有之同步拋出通道不變; 展開無從得知是哪一個成員, 名稱用容器名)
        try {
            option = {
                ...def,
                ...option,
            }
        }
        catch (err) {
            throw ownErr(getUnreadableMsg('option'))
        }

        //database, directory, storageCallRaw: option.db、option.fdModels、option.storage未給者依序為建構時之opt.db、opt.fdModels與'./worm.db', 給了而無效者拒絕(R40);
        //檢核與建構同一份, 其訊息以opt.開頭, 改為option.
        let storageCallRaw
        try {
            option.database = getLoc('db', option.db, opt.db, noPath)
            option.directory = path.resolve(getLoc('fdModels', option.fdModels, opt.fdModels)) //於呼叫當下解析(R46)
            storageCallRaw = getStorage(option.storage)
            if (option.dialect === 'sqlite') {
                chkStorageSqlite(storageCallRaw)
            }
        }
        catch (err) {
            throw ownErr(err.message.replace('invalid opt.', 'invalid option.'))
        }

        //storage
        option.storage = path.resolve(storageCallRaw)

        //optLogCall, 診斷設定(R17-7): 預設承接建構時之快照optLog(opt.logging、opt.logDetail、opt.funLog), option內型別正確者覆寫單次呼叫
        let optLogCall = mergeOptLog(optLog, option)

        //diagCall, 單次呼叫之出口: 本套件之宣告cfg(建構時之連線字串與帳密)以diag.with併入單次呼叫之帳號、密碼與sqlite檔案路徑(dspec §6.2第7點)
        let pathsCall = option.dialect === 'sqlite' ? [storageCallRaw, path.normalize(storageCallRaw), option.storage] : []
        let diagCall = getDiag(optLogCall, cfg).with({ username: option.username, password: option.password, paths: pathsCall })

        //funLogForAuto, w-auto-sequelize一律給funLog(其輸出不再自寫console), 經此轉入本套件出口, 使輸出遵守logDetail與funLog, 細節(w-auto-sequelize已以單次之帳密遮罩之副本)再經diagCall遮罩(含opt.url);
        //label只用固定詞彙: w-auto-sequelize之'sql'、'foreign keys catch'、'tables catch'加前綴'genModelsByDB ', 其他(未知)為'genModelsByDB diag'; sql走stdout, 兩個錯誤標籤走stderr(level 'error', 舊版為console.error)
        let labels = {
            'sql': 'genModelsByDB sql',
            'foreign keys catch': 'genModelsByDB foreign keys catch',
            'tables catch': 'genModelsByDB tables catch',
        }
        let funLogForAuto = (label, safe, detail) => {
            let lb = typeof label === 'string' && Object.prototype.hasOwnProperty.call(labels, label) ? labels[label] : 'genModelsByDB diag'
            diagCall(lb, safe, detail === undefined ? undefined : () => detail, label === 'sql' ? 'log' : 'error')
        }

        //WAutoSequelize, 其reject與同步拋出之值不再經本套件遮罩: w-auto-sequelize已於其catch站點以單次呼叫之帳密經diag.err(建構時之帳密不傳給它, 不會出現於其錯誤),
        //且其固定詞彙之reject(need username等)若再經遮罩, 帳密恰為其子字串時會被切碎(dspec D3)
        return WAutoSequelize({
            ...option,
            logging: optLogCall.logging,
            logDetail: optLogCall.logDetail,
            funLog: funLogForAuto,
        })

    }


    /**
     * 由資料表物件生成各資料表的models資料
     *
     * 診斷輸出(產生之檔案路徑、寫檔失敗之錯誤)經本實例之單一出口(遵守opt.logDetail、opt.funLog)：標籤為'generate file:'、'save file catch'，預設只輸出{ name, type }與錯誤類別、代碼，路徑與錯誤原文為細節；主鍵為TEXT型別之欄位改為STRING並以固定標籤提示(第1204項RD1)
     *
     * 寫入模型檔之外來文字(表名、欄名)一律轉為字串字面值(js)或先建物件再序列化(json)，含引號、反斜線、換行、U+2028、U+2029等字元者只是資料，不會成為程式碼(第1204項, R29)；
     * 型別名須為sequelize之DataTypes之鍵(如STRING、INTEGER、'DOUBLE PRECISION'；不接受STRING(100)、DataTypes.STRING等寫法)，表名須可作為檔名(wsemi之isFileName，且不含孤立代理碼元)：
     * 有任一不合者整批同步throw固定詞彙(invalid type: not a sequelize DataTypes name、invalid table name: not usable as a file name，含筆數與首個序號、no model file written，不回顯名稱與型別名)，先於建立資料夾與寫出任何檔案
     *
     * 建立資料夾失敗同步throw invalid fd: can not create the folder(不寫任何檔)；某檔寫出失敗則先記錄診斷輸出再同步throw can not write model file (file 第幾個 of 共幾個, 其前已寫出幾個)，已寫出者不回復、其後之表不寫(前版只記錄而繼續，呼叫端無從得知)，訊息不含路徑與系統錯誤原文
     *
     * fd為undefined或null者為未給而用預設；給了而不是有內容之字串(空字串、數字、物件等)、含孤立代理字元、任一段以點結尾者，於建立資料夾之前同步throw固定詞彙invalid fd: must be a non-empty string、string contains lone surrogate、must not end with a dot(R46)
     *
     * fd、tabs、tabs內之欄位型別與opt不可讀(已撤銷之Proxy、Symbol.toStringTag或ownKeys陷阱拋錯之物件，或成員為存取器而拋錯者)時，於建立資料夾與寫出任何檔案之前同步throw固定詞彙invalid fd、invalid tabs、invalid opt、invalid opt.type: must be a readable value(不含原例外文字；第557項, R23)，不被當成未給而寫入預設資料夾，亦不把不可讀之值當型別字串寫入models檔
     *
     * @memberOf WOrmReladb
     * @param {String} [fd='./models'] 輸入models儲存的資料夾名稱字串，未給(undefined、null)者為預設'./models'，給了而無效者同步throw
     * @param {Object} [tabs={}] 輸入各資料表物件，預設{}
     * @param {Object} [opt={}] 輸入設定物件，預設{}
     * @param {String} [opt.type='js'] 輸入資料表類型字串，預設'js'
     */
    function genModelsByTabs(...input) {
        _genModelsByTabs(input[0], input[1], input[2], diag)
    }


    //bind
    ee.genModelsByDB = genModelsByDB
    ee.genModelsByTabs = genModelsByTabs
    ee.init = (sync) => {
        return initSequelize(sync, true)
    }
    ee.genTransaction = genTransaction


    //snapPk, selectByPk之主鍵於呼叫當下之快照(R42): 有效者為原始值而不會被改動, 其餘只須於呼叫當下判定可讀與否
    let snapPk = (pk) => {
        let isObj = pk !== null && (typeof pk === 'object' || typeof pk === 'function')
        return { v: pk, isReadable: !isObj || chkReadable(pk) === '' }
    }

    //snap, 引數於呼叫當下即同步取快照(R13、R42): useStable時各函數經佇列延後執行(pmQueue於執行前delay), 若於函數內才讀取,
    //呼叫端於呼叫後立即改動原物件(如重用同一陣列)會影響實際檢核與執行之值; 函數內只使用快照, 檢核與寫入皆作用於同一份複本
    //snapArg, 第一個引數取快照之函數; 其餘為option
    let snap = (mode, snapArg, fn) => {
        return function(arg, option) {
            let a
            try {
                a = snapArg(arg)
            }
            catch (err) {
                return procUnreadableData(mode)
            }
            return fn(a, snapOpt(mode, option))
        }
    }

    //snapData, 數據之快照: 各列之深層複本, 繼承之存取器已遮蔽(見copyRows)
    //第557項全族對齊輪(R23, A3): 複製拋錯者, 不論data容器本身不可讀(已撤銷之Proxy、ownKeys陷阱與Symbol.toStringTag拋錯者等)、
    //巢狀值不可讀(id屬性、列之成員、陣列元素、u8a等欄為已撤銷之Proxy或拋錯之存取器)、或可讀而無法複製(原型為null之Date、緩衝區已分離之位元組值、過深之巢狀等), 一律轉固定詞彙invalid data: must be a readable value,
    //走與頂層不可讀相同之通道(整批reject, error事件恰一次且data為null, 不連線、不寫入、資料庫不變), 不補值; 不分辨頂層與巢狀、不可讀與無法複製,
    //不轉出呼叫端數據所拋之文字(共同規則四.2、四.3)
    let snapData = (data) => {
        return copyRows(data, opt.pk)
    }

    if (opt.useStable) {
        //用佇列(同時最大執行數1且先進先執行)處理高併發之情形
        //若沒管控:
        //mssql就是先執行先贏
        //Sqlite有機會無法儲存, 或是出錯[Error: SQLITE_MISUSE: bad parameter or other API misuse]或[Error: SQLITE_MISUSE: Database handle is closed]
        let queue = (fn) => (...args) => pmq(fn, ...args)
        ee.createStorage = queue(createStorage)
        ee.select = snap('select', snapFind, queue(select))
        ee.selectByPk = snap('selectByPk', snapPk, queue(selectByPk))
        ee.insert = snap('insert', snapData, queue(insert))
        ee.insertBulk = snap('insertBulk', snapData, queue(insertBulk))
        ee.save = snap('save', snapData, queue(save))
        ee.del = snap('del', snapData, queue(del))
        ee.delAll = snap('delAll', snapFind, queue(delAll))
    }
    else {
        ee.createStorage = createStorage
        ee.select = snap('select', snapFind, select)
        ee.selectByPk = snap('selectByPk', snapPk, selectByPk)
        ee.insert = snap('insert', snapData, insert)
        ee.insertBulk = snap('insertBulk', snapData, insertBulk)
        ee.save = snap('save', snapData, save)
        ee.del = snap('del', snapData, del)
        ee.delAll = snap('delAll', snapFind, delAll)
    }

    return ee
}


export default WOrmReladb
