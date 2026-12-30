import Sequelize from 'sequelize'
import get from 'lodash-es/get.js'
import cvOrmFind from 'wsemi/src/cvOrmFind.mjs'
import chkOrmStr from 'wsemi/src/chkOrmStr.mjs'
import chkOrmData from 'wsemi/src/chkOrmData.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import isday from 'wsemi/src/isday.mjs'
import istime from 'wsemi/src/istime.mjs'
import istimems from 'wsemi/src/istimems.mjs'
import time2msTZ from 'wsemi/src/time2msTZ.mjs'
import { isRow } from './hasRows.mjs'
import { ownErr, markOwnErr } from './ownErr.mjs'


//查詢條件(find)之轉譯, 供select與delAll共用, 令同一find於兩函數由同一SQL謂詞決定命中
//
//分兩階段(規則見sgud/rule/rulebook_find.md之R11):
//  1. 形狀檢核: 第一步經wsemi之cvOrmFind依系列白名單檢核並回傳全新之null原型深複本(檢查之值即使用之值), 之後只走訪複本;
//     白名單外之運算子、非純量之值、非條件物件之find、異常結構(存取器、Symbol鍵、洞…)一律整批reject, 不靜默忽略、不改變語意、不擴大刪除範圍
//  2. 翻譯: 本模組負責後端專屬之檢核與轉譯——欄名嚴格鍵、依欄位型別檢核純量、主鍵正規化(R8)、DATE範圍與ctx.dateNoTz、
//     空集合之欄位引用($in:[]), 見R3–R5、R8
//歷史: 原select內之cvObj以lodash之each迭代並以Op[k]直譯$鍵, 不支援之運算子成為鍵'undefined'、具數值length之物件被當成陣列樣迭代而丟棄全部條件,
//不得供破壞性之delAll使用, 1.1.7起改自寫白名單; 第33項批1起形狀層改由cvOrmFind單一擁有, 本模組刪除Symbol/Op全集、$not $nor $regex $options $exists、
//RegExp值、陣列值即$in、非物件視為{}等形狀層(破壞性變更見sgud/rule/rulebook_breaking_20261031.md與README)
//主鍵值之正規化(normPk)亦屬本模組, 供主鍵函數與主鍵欄條件共用, 規則見R8
//寫入側之字串良構檢核(chkPkWf、chkWf, 規則見R13)亦屬本模組: 字串之判定單一出處為wsemi之chkOrmStr、chkOrmData, 本模組只負責接線與訊息組裝
//寫入側之主鍵[給了而非字串或有限數字]之拒絕(chkWf之strictPk, 規則見R22)亦屬本模組; 讀取即拋錯之主鍵值一併歸入, 見R23


//Op
let Op = Sequelize.Op


//SQL運算式(Sequelize.fn、literal、col等)之基底類別, 寫入DATE欄之值為此類者由呼叫端明示, 不檢(R12)
let SM = Sequelize.Utils.SequelizeMethod


//形狀檢核之上限(傳給cvOrmFind): $and/$or長度999——SQLite平鋪$or/$and恰1000項即Expression tree is too large(DB錯誤), 本套件使用SQLite故下調(預設1000);
//其餘上限用預設: 邏輯巢狀深度32、$in/$nin長度10000、節點總數100000、欄名128
let optShape = { maxList: 999 }


//$and/$or清單(含同一條件物件內並列欄位之隱含AND)項數超過此值者, 遞迴二分為平衡樹再交sequelize:
//SQLite之運算式樹深度上限1000(Expression tree is too large), 平鋪之a OR b OR …為左深樹(深度隨項數線性成長), select因欄位帶表別名(`t`.`c`)而較delAll少容1項
//(實測平鋪$or: select最多998項、delAll最多999項, 999項時select報DB錯誤而delAll照常刪除, 違反select命中即delAll刪除之對象一致);
//巢狀層數亦會累加(32層 × 每層33項平鋪即超限, 外審sol F1), 另有巢狀遞迴上限(實測右深巢狀OR約830層, SQLITE_ERROR: Recursion limit);
//二分後每個清單之樹深僅約log2(項數)+3, 邏輯巢狀上限32層下全樹深度恆遠低於兩種上限, select與delAll皆可執行
let nFlat = 4


//比較運算子, 值須為純量(null僅$eq與$ne)
let mCmp = {
    $eq: Op.eq,
    $ne: Op.ne,
    $gt: Op.gt,
    $gte: Op.gte,
    $lt: Op.lt,
    $lte: Op.lte,
}


//欄位型別分類, 以sequelize之型別類別判定(各方言之型別皆繼承之), 另以type.key補判
//註: DataTypes.DOUBLE之key為'DOUBLE PRECISION', 只比對key會漏判而不檢型別
let DT = Sequelize.DataTypes
let tpsStr = ['STRING', 'TEXT', 'CHAR', 'UUID', 'CITEXT']
let tpsInt = ['INTEGER', 'BIGINT', 'SMALLINT', 'MEDIUMINT', 'TINYINT']
let tpsNum = ['FLOAT', 'REAL', 'DOUBLE', 'DOUBLE PRECISION', 'DECIMAL', 'NUMBER']
let tpsDate = ['DATE']
let tpsDateOnly = ['DATEONLY']
let tpsBool = ['BOOLEAN']


//嚴格十進位之數值字串, 不收前後空白與0x、0b、0o等寫法(sqlite不認而當成文字比較)
//整數欄只收整數寫法: mssql轉'2.5'、'1e3'、'5.'為int時失敗, sqlite卻以'1e3'命中1000、'5.'命中5, 兩方言分歧
//其他數值欄不收指數與尾端小數點: mssql轉'1e3'為DECIMAL時失敗
let reInt = /^[+-]?\d+$/
let reNum = /^[+-]?(\d+(\.\d+)?|\.\d+)$/


//標準整數寫法, 即String(Number(s))===s之整數字串(無正號、前導零與-0), 供主鍵正規化
let reIntStd = /^(0|-?[1-9]\d*)$/


//帶時區之ISO 8601日期時間字串; 無時區者依主機時區解析而結果隨主機而變, 故不收
let reIsoTz = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(:(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/


//以下樣式供日期字串之時分秒範圍與日期存在之檢核(R27); 寫入側沿用sequelize受理之各種寫法(new Date之ISO與舊式解析、moment之ISO寫法)
//時分秒: reIsoCompact為ISO 8601之只寫時或無冒號時間(new Date不收, DATEONLY欄之moment受理), 須以ISO日期起首以免誤認年份等數字, 先比之(否則只寫時者其後偏移之'08:00'被當成時間);
//reClockFirst取第一個「時:分[:秒[.小數]]」(時間必在時區偏移之前)
let reClockFirst = /(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:[.,]\d+)?)?/
let reIsoCompact = /^\s*(?:[+-]\d{6}|\d{4})(?:(?:-?W\d{2}(?:-?\d)?|-?\d{2}-?\d{2}|-?\d{3})[T ]|-\d{2}T)(\d{2})(?:(\d{2})(?:(\d{2})(?:[.,]\d+)?)?)?\s*(?:z|[+-]\d{2}(?::?\d{2})?)?\s*$/i
//判定日期是否存在時剔除之時間(含AM/PM與其後之Z或偏移)與時區字樣, 只留日期部分
let reClockSeg = /t?\d{1,2}:\d{1,2}(?::\d{1,2}(?:[.,]\d+)?)?(?:\s*[ap]\.?m\.?)?(?:\s*(?:z|[+-]\d{1,2}(?::?\d{2})?))?/gi
let reZoneWord = /\b(?:utc|ut|gmt)(?:\s*[+-]\d{1,2}(?::?\d{2})?)?\b|\b[ecmp][sd]t\b|(?<=\d)z\b|(?<=\s)[+-]\d{2}:?\d{2}(?!\d)/gi
//可能超出該月天數之日(含前導零)
let reDay29To31 = /(?<!\d)0*(29|30|31)(?!\d)/g


//日期字串, 供DATEONLY欄
let reDateOnly = /^(\d{4})-(\d{2})-(\d{2})$/


//無時區之ISO 8601日期時間字串(秒與小數秒可省), 僅呼叫端以ctx.dateNoTz明示'local'時收
let reIsoNoTz = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/


/**
 * 取主機時區之IANA名稱, 供ctx.dateNoTz為'local'時之換算(R4): 取自Intl.DateTimeFormat().resolvedOptions().timeZone(即執行環境之Date所用之時區; 執行期改設process.env.TZ者隨之), 由cvFind每次轉譯取一次
 * 註: 取不到(Intl不可用或拋錯、名稱非非空字串)者回傳null, 由parseNoTzLocal拒收; 執行環境無法辨識主機之時區設定時(如TZ為Intl不認得之名稱或POSIX字串), Intl回報'Etc/Unknown',
 * 其不為time2msTZ所收而亦拒收(第866項; 修前以new Date之本地分量換算, 此時Date退回UTC而把牆上時間當成UTC, 與主機之設定不符)
 *
 * @ignore
 */
function hostTimeZone() {
    try {
        let z = Intl.DateTimeFormat().resolvedOptions().timeZone
        return isestr(z) ? z : null
    }
    catch (err) {
        return null
    }
}


//time2msTZ之選項(載入時建立, 唯讀使用)
let optTzReject = { disambiguation: 'reject' }
let optTzEarlier = { disambiguation: 'earlier' }
let optTzCompatible = { disambiguation: 'compatible' }
let optTzLater = { disambiguation: 'later' }


/**
 * 依主機時區解析無時區之ISO 8601日期時間字串為Date, 不合法(格式不符、曆法上不存在、年0000–0099、主機時區取不到、換算UTC後年份不在1–9999)者之t為null(R4); 主機時區下不存在與出現兩次者另附原因(R28)
 * 註: 不用Date.parse, 因帶空白分隔等寫法屬實作定義; 本函數只以reIsoNoTz取欄位, 組成wsemi之time2msTZ所收之'YYYY-MM-DDTHH:mm:ss.SSS'(秒省略者補00, 小數秒取前三位截斷至毫秒並補零),
 * 曆法判定(如2026-02-30、24:00:00、60秒皆為null)與主機時區之換算皆由time2msTZ(以Intl取時區偏移, 不經本機Date, 年份不對映為19xx; 第866項)
 * 註: 主機時區下之空窗(不存在, 如夏令起始跳過之時刻、整日跳過之日)與重疊(出現兩次, 如夏令結束回撥之時刻)皆拒收: 兩者皆無從得知所指之瞬間, 不代為選擇其一;
 * time2msTZ之'reject'對兩者皆回null, 故為null者再比'earlier'、'compatible'與'later'以分辨原因: 重疊時'earlier'與'compatible'皆取較早者而相同、'later'取較晚者而不同,
 * 空窗時'earlier'與'compatible'分以空窗後、空窗前之偏移解讀而不同
 * 註: time2msTZ只取牆鐘前後各1日之偏移為候選(同Temporal), 前提為該範圍內至多一次偏移轉換; 48小時內轉換兩次而回原偏移之時區(現行tzdata於1840–2100年無此例, 外審neon實測),
 * 其間之牆鐘時刻無候選而'earlier'、'compatible'、'later'三者相同, 無從分辨原因而不附(同不合法者拒收); 該情形下之重疊亦可能被當成唯一而取較晚者(time2msTZ之限制, 已知)
 * 註: 年0000–0099拒收(R4④, 維持既有規則); 年份判定以所寫之牆上年, 換算後之UTC年另以inDateRange限1–9999
 *
 * @ignore
 * @param {String} s 輸入字串
 * @param {String|null} zone 輸入主機時區名(hostTimeZone之回傳), null為取不到
 * @returns {Object} 回傳{t,why}, t為Date或null, why為主機時區下不存在或出現兩次之原因(固定詞彙), 其餘為null
 */
function parseNoTzLocal(s, zone) {
    let m = s.match(reIsoNoTz)
    if (m === null || zone === null || Number(m[1]) < 100) {
        return { t: null, why: null }
    }
    let w = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] === undefined ? '00' : m[6]}.${m[7] === undefined ? '000' : `${m[7]}00`.slice(0, 3)}`
    let ms = time2msTZ(w, zone, optTzReject)
    if (ms === null) {
        let [e, c, l] = [optTzEarlier, optTzCompatible, optTzLater].map((o) => time2msTZ(w, zone, o)) //曆法上不存在者三者皆為null
        return { t: null, why: e !== c ? 'date-time does not exist in the host time zone' : c !== l ? 'date-time occurs twice in the host time zone' : null }
    }
    return { t: inDateRange(ms) ? new Date(ms) : null, why: null } //牆上時間合法而換算UTC後年份超出1–9999者(如負偏移時區之9999-12-31晚間)為null
}


/**
 * 以UTC分量建構Date(牆上時間分量作為UTC瞬間, 即浮動時間), 曆法上不存在或年不在1–9999者回傳null
 * 註: 分量組成'YYYY-MM-DDTHH:mm:ss.SSS'後以wsemi之istimems逐欄驗證(如2026-02-30、24:00:00、60秒皆為false; 年0–99不對映為19xx; 不經主機時區, 夏令跳過之時刻在浮動空間亦合法),
 * istimems收年0000而本套件不收, 故另以inYearRange限年; 通過者以帶Z之ISO 8601字串建構
 *
 * @ignore
 */
function utcOfParts(y, mo, d, h, mi, sec, ms) {
    let p = (n, w = 2) => String(n).padStart(w, '0')
    let wall = `${p(y, 4)}-${p(mo)}-${p(d)}T${p(h)}:${p(mi)}:${p(sec)}.${p(ms, 3)}`
    return istimems(wall) && inYearRange(y) ? new Date(`${wall}Z`) : null
}


//內建Date.prototype之getTime與本地分量getter, 供toFloating讀Date之內部時間與本地分量(載入時取得, 以call呼叫, 不受後續對原型或物件之覆寫影響)
let dateGetTime = Date.prototype.getTime
let dateGetYear = Date.prototype.getFullYear
let dateGetMonth = Date.prototype.getMonth
let dateGetDate = Date.prototype.getDate
let dateGetHours = Date.prototype.getHours
let dateGetMinutes = Date.prototype.getMinutes
let dateGetSeconds = Date.prototype.getSeconds
let dateGetMs = Date.prototype.getMilliseconds


/**
 * toFloating之本體, 可能因敵意輸入(如getPrototypeOf陷阱拋錯之Proxy)而拋錯, 由toFloating統一轉為null
 *
 * @ignore
 */
function floatOf(v) {
    let inst = null
    if (typeof v === 'string') {
        let m = v.match(reIsoNoTz)
        if (m !== null) {
            let ms = m[7] === undefined ? 0 : Number(`${m[7]}00`.slice(0, 3))
            return utcOfParts(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), m[6] === undefined ? 0 : Number(m[6]), ms)
        }
        let mt = v.match(reIsoTz)
        if (mt === null || !isDayInRange(v.slice(0, 10)) || !isTimeInRange(v)) {
            return null
        }
        inst = new Date(Date.parse(v.replace(' ', 'T')))
    }
    else if (typeof v === 'number') {
        inst = new Date(v)
    }
    else if (typeof v === 'object' && v !== null) {
        //Date以內建getTime讀其內部時間(跨realm之Date亦可; 非Date拋TypeError, 由toFloating轉為null), 並建普通Date複本取本地分量,
        //不使用物件自有或原型上可被覆寫之getTime與本地getter(與條件側經cvOrmFind複製Date同, 兩側認定一致)
        inst = new Date(dateGetTime.call(v))
    }
    if (inst === null || isNaN(dateGetTime.call(inst))) {
        return null
    }
    return utcOfParts(dateGetYear.call(inst), dateGetMonth.call(inst) + 1, dateGetDate.call(inst), dateGetHours.call(inst), dateGetMinutes.call(inst), dateGetSeconds.call(inst), dateGetMs.call(inst))
}


/**
 * 將DATE欄條件值換算為浮動時間(牆上時間分量作為UTC瞬間), 不合法者回傳null; 供ctx.dateNoTz為'floating'時條件側使用, 亦供呼叫端將後端回傳之牆上時間建為記憶體表之DATE值
 * 註: 無時區字串(文法同'local': YYYY-MM-DD[T或單一空白]HH:mm[:ss[.小數]], 純日期不收)直接取其分量, 不經主機時區;
 * Date、epoch與帶時區之ISO字串先得瞬間, 再取其於主機時區之本地分量(Jet等後端將本地分量視為牆上時間), 故new Date(2026,0,1)(本地午夜)恆為2026-01-01T00:00:00Z之浮動值而與主機時區無關
 * 註: 契約(sgud/rule/rulebook_date.md之R14): ①編碼後之浮動Date/epoch不可再當'floating'條件輸入(Date一律被當作瞬間取本地分量, 再次輸入即二次位移);
 * ②回傳null者呼叫端須整批拒收, 不得以原值或NULL代入(NULL使該列於範圍條件不命中、IS NULL命中, 與要修之誤刪同型);
 * ③條件側走'floating'與數據側經本函數須同進同退, 混用之後果為靜默誤命中(資料遺失類)
 * 註: 不拋錯(不合法者一律回傳null); 小數秒取前三位(截斷至毫秒); 牆上年須在1–9999
 *
 * @param {Date|Number|String} v 輸入Date、epoch數值或字串
 * @returns {Date|null} 回傳浮動時間之Date, 不合法者回傳null
 */
function toFloating(v) {
    try {
        return floatOf(v)
    }
    catch (e) {
        return null
    }
}


/**
 * 判定'YYYY-MM-DD'是否為曆法上存在且年在1–9999之日期, 如2026-02-30不存在
 * 註: 曆法判定用wsemi之isday(逐欄驗證, 不經主機時區, 年0001–0099不對映為19xx); isday收年0000而本套件不收, 故另以inYearRange限年
 *
 * @ignore
 */
function isDayInRange(s) {
    return isday(s) && inYearRange(Number(s.slice(0, 4)))
}


/**
 * 剔除括號註解(依巢狀深度, 未閉合者至字串尾), 與舊式解析之忽略方式一致; 線性走訪
 *
 * @ignore
 */
function dropComments(s) {
    let depth = 0
    let r = ''
    for (let c of s) {
        if (c === '(') {
            r += depth === 0 ? ' ' : ''
            depth++
        }
        else if (c === ')' && depth > 0) {
            depth--
        }
        else if (depth === 0) {
            r += c
        }
    }
    return r
}


/**
 * 判定日期字串之時分秒是否在00:00:00–23:59:59(24:00不收), 與無時區之'local'、'floating'路徑一致; 條件側(isKindOk、floatOf)與寫入側(chkWriteDate)共用(R27)
 * 註: 範圍判定用wsemi之istime(同istimeTZ去除時區後之判定; istimeTZ本身不收±hhmm、省秒與任意位數之小數秒); JavaScript與moment把24:00讀作次日00:00(分、秒60與時25以上多數寫法本即解析失敗)
 * 註: 無時間之字串回傳true
 *
 * @ignore
 */
function isTimeInRange(s) {
    let t = dropComments(s)
    let m = t.match(reIsoCompact) || t.match(reClockFirst)
    let p = (v) => (v || '0').padStart(2, '0')
    return m === null || istime(`2000-01-01T${p(m[1])}:${p(m[2])}:${p(m[3])}`)
}


/**
 * 取解析結果t中日為d者之[年, 月]: ISO純日期寫法以UTC解析, 其餘以主機時區解析; t之日非d者回傳null
 *
 * @ignore
 */
function ymOfDay(t, d) {
    if (t.getUTCDate() === d && t.getUTCHours() === 0 && t.getUTCMinutes() === 0) {
        return [t.getUTCFullYear(), t.getUTCMonth() + 1]
    }
    return t.getDate() === d ? [t.getFullYear(), t.getMonth() + 1] : null
}


/**
 * 判定日期字串所寫之日期是否存在(JavaScript對不存在之日期進位, 如2024-02-30讀作03-01), 限寫入側用(R27)
 * 作法: 以轉換器同一解析(new Date)取其對該寫法之年月——把日期部分之29、30、31改為28、27解析, 兩者之日皆隨之改變者即日欄(28日必存在而不進位), 再以wsemi之isday判該年月是否有原日;
 * 不限日期寫法(ISO、斜線、英文月名、兩位數年等), 解析不了者(NaN)不判, 由呼叫端之轉換結果決定
 * 註: 須於轉換器受理該字串後呼叫(受理之字串只含少數數字, 迴圈有界)
 *
 * @ignore
 */
function isWrittenDayExisting(s) {
    //剔括號註解不影響判定(雙探已排除註解內數字), 係為使迴圈次數有界(註解內可放任意多數字)
    let dp = dropComments(s).replace(reClockSeg, ' ').replace(reZoneWord, ' ')
    for (let m of dp.matchAll(reDay29To31)) {
        let at = (d) => ymOfDay(new Date(dp.slice(0, m.index) + d + dp.slice(m.index + m[0].length)), d)
        let ym = at(28)
        if (ym !== null && at(27) !== null && !isday(`${String(ym[0]).padStart(4, '0')}-${String(ym[1]).padStart(2, '0')}-${m[1]}`)) {
            return false
        }
    }
    return true
}


/**
 * 拋出條件錯誤
 *
 * @ignore
 */
function err(msg, path) {
    throw ownErr(`invalid find: ${msg}${path ? ` at [${path}]` : ''}`) //本套件之固定詞彙錯誤(ownErr.mjs)
}


/**
 * 恆假之謂詞, 以明確之SQL表示, 不以空條件表示
 * 註: sequelize會把空條件於OR、NOT內濾除而改變語意; 本模組僅用於$in:[]之f IS NULL AND 1 = 0(仍引用欄位, 見R5)
 *
 * @ignore
 */
function sqlFalse() {
    return Sequelize.literal('1 = 0')
}


/**
 * 取欄位之型別分類: str、int、num、date、bool, 未知或非上列者為any
 *
 * @param {Object} attrs 輸入model之rawAttributes
 * @param {String} field 輸入欄位名
 * @returns {String} 回傳型別分類字串
 */
function getColKind(attrs, field) {
    if (!attrs || !Object.prototype.hasOwnProperty.call(attrs, field)) {
        return 'any'
    }
    let t = attrs[field] && attrs[field].type
    let k = t && t.key
    if (t instanceof DT.INTEGER || tpsInt.indexOf(k) >= 0) {
        return 'int'
    }
    if (t instanceof DT.NUMBER || tpsNum.indexOf(k) >= 0) {
        return 'num'
    }
    if (t instanceof DT.DATEONLY || tpsDateOnly.indexOf(k) >= 0) {
        return 'dateonly'
    }
    if (t instanceof DT.DATE || tpsDate.indexOf(k) >= 0) {
        return 'date'
    }
    if (t instanceof DT.BOOLEAN || tpsBool.indexOf(k) >= 0) {
        return 'bool'
    }
    if (t instanceof DT.STRING || t instanceof DT.TEXT || t instanceof DT.UUID || t instanceof DT.CITEXT || tpsStr.indexOf(k) >= 0) {
        return 'str'
    }
    return 'any'
}


/**
 * 取model屬性之資料庫欄名: attr.field(字串)優先, 否則為屬性名(sequelize define後恆有field, 手造attrs可能缺)
 *
 * @ignore
 */
function colOf(attrs, k) {
    return attrs[k] && typeof attrs[k].field === 'string' ? attrs[k].field : k
}


/**
 * 建立attrs之索引: 資料庫欄名 → 屬性名陣列(依定義順序), 供欄名解析與sequelize反查之核對
 *
 * @ignore
 */
function buildAttrIdx(attrs) {
    let byCol = new Map()
    for (let k of Object.keys(attrs)) {
        let c = colOf(attrs, k)
        let a = byCol.get(c)
        if (a === undefined) {
            a = []
            byCol.set(c, a)
        }
        a.push(k)
    }
    return { byCol }
}


/**
 * 核對attrs為sequelize之rawAttributes形狀: 一般物件(原型為Object.prototype或null)、無Symbol鍵、自有字串鍵皆可列舉
 * 註: sequelize以rawAttributes[鍵]讀取(含原型鏈、Symbol鍵、不可列舉者), 而cvFind以Object.keys建索引、以自有屬性核對; 三者所見之屬性集合不同時,
 * 反查核對與sequelize實際取用之定義分歧(如與Op.and相撞之Symbol屬性使sequelize把邏輯鍵映射為欄而條件消失); 真正之rawAttributes恆符合
 *
 * @ignore
 */
function chkAttrs(attrs) {
    let p = typeof attrs === 'object' ? Object.getPrototypeOf(attrs) : undefined
    if (!(p === Object.prototype || p === null) || Object.getOwnPropertySymbols(attrs).length > 0 || Object.getOwnPropertyNames(attrs).length !== Object.keys(attrs).length) {
        throw ownErr('invalid ctx: attrs must be a plain object (prototype Object.prototype or null) without symbol keys and with enumerable string keys only')
    }
}


/**
 * 核對欄名可安全交sequelize: 下列名稱會被sequelize於轉成SQL前改寫或重新解讀, 使資料庫實際比對之欄不是此名, 一律拒收
 * 註: 空字串者(sequelize之_joinKeyValue遇空鍵只回值, 條件成常數而delAll刪全表)、含反引號/雙引號/單引號/方括號者(quoteIdentifier依方言刪除之, 如sqlite之`val`ue`成value)、含點者(JSON路徑、表.欄)、
 * 前後皆$者($x$被當成欄引用; sequelize之isColString只比首尾字元, 故含換行者與單一$亦是, 不以正規式判定以免.不匹配換行)、
 * Object.prototype之成員名與__proto__(sequelize以一般物件查表與賦值: 查到函數而不依欄型序列化、賦值__proto__使條件遺失而刪全表)
 *
 * @ignore
 */
function chkColName(n, path) {
    if (n === '' || n in Object.prototype || n.indexOf('.') >= 0 || /[`"'[\]]/.test(n) || (n[0] === '$' && n[n.length - 1] === '$')) {
        err(`unsupported column name [${n}]`, path)
    }
}


/**
 * 屬性是否為VIRTUAL(非資料庫欄)
 *
 * @ignore
 */
function isVirtualAttr(at) {
    let t = at && at.type
    return !!t && (t instanceof DT.VIRTUAL || t.key === 'VIRTUAL')
}


/**
 * 將條件之欄名解析為model之屬性名(嚴格鍵): 僅收屬性名完全相符、或資料庫欄名(attr.field)完全相符且唯一者, 其餘一律拒收, 不模擬資料庫之識別字解析
 * 註: 欄名經三方各自解析: cvFind(判型別、主鍵、DATE值)、sequelize(屬性名映射欄名、以映射後之名稱反查屬性型別、引用層改寫字元)、資料庫(依定序折疊);
 * 完全相符之名稱無論資料庫如何折疊皆解析為自己, 故只收完全相符者(另核對sequelize之反查與改寫, 見chkColName與下文), 使三方之解析必然一致, 見sgud/rule/rulebook_find_value.md之R4欄名解析
 * 註: 以model之attrs為準, attrs缺少之欄與VIRTUAL屬性皆拒收; attrs未給者回傳null(不解析, 欄位型別為any, 交資料庫處置)
 *
 * @ignore
 */
function resolveAttr(attrs, idx, field, path) {
    if (!attrs) {
        return null
    }
    chkColName(field, path)

    //①屬性名完全相符; ②資料庫欄名完全相符(多於一個者無從判定)
    let name = null
    if (Object.prototype.hasOwnProperty.call(attrs, field)) {
        name = field
    }
    else {
        let hits = idx.byCol.get(field) || []
        if (hits.length > 1) {
            err(`ambiguous column name [${field}]`, path)
        }
        if (hits.length === 1) {
            name = hits[0]
        }
    }

    //其餘拒收; 提示僅供診斷(不分大小寫相同者), 不影響解析
    if (name === null || isVirtualAttr(attrs[name])) {
        let lf = field.toLowerCase()
        let near = Object.keys(attrs).find((k) => !isVirtualAttr(attrs[k]) && (k.toLowerCase() === lf || colOf(attrs, k).toLowerCase() === lf))
        err(`unknown column name [${field}]${near === undefined ? '' : `, did you mean [${near}]?`}`, path)
    }

    //field已設者須為字串(sequelize保留原值並以String(field)映射, 退回屬性名則二者指向不同欄); 空字串由chkColName拒收
    let at = attrs[name]
    if (at && at.field !== undefined && typeof at.field !== 'string') {
        err(`unsupported column name [${name}], its field must be a string`, path)
    }

    //sequelize把屬性名之鍵映射為其欄名後, 以rawAttributes[欄名](名稱為該欄名之屬性)、其次fieldRawAttributesMap[欄名](欄名為該欄名之屬性, 多個取最後定義者)取得型別序列化值;
    //反查所得須即本屬性, 否則值依他屬性之型別序列化(如DATE之值被INTEGER序列化為Date.toString文字, sqlite以文字比較而命中全部非NULL列), 拒收
    //共用一欄者另須本屬性即最後定義者: 實體欄之型別由最後定義者決定(sync以欄名為鍵而後者覆寫), 先定義者即使反查為自己, sequelize之序列化亦與實體欄不符
    let col = colOf(attrs, name)
    chkColName(col, path)
    let cs = idx.byCol.get(col)
    let last = cs[cs.length - 1]
    let s = Object.prototype.hasOwnProperty.call(attrs, col) ? col : last
    if (s !== name) {
        err(`ambiguous column name [${field}], its column [${col}] resolves to attribute [${s}]`, path)
    }
    if (last !== name) {
        err(`ambiguous column name [${field}], its column [${col}] is shared with attribute [${last}], the last attribute defines the column type`, path)
    }
    return name
}


//DATE可接受之年份範圍, 條件側(isKindOk、parseNoTzLocal)與寫入側(genDateChecker)共用之唯一定義(R4、R12)
let yearMin = 1
let yearMax = 9999


/**
 * 判定年份是否在1–9999
 * 註: sequelize以YYYY格式化DATE, 年10000起為5位數、年0與負年份亦非4位數, sqlite以文字比較致時間序與字典序不一致(哨兵8.64e15被$lt某日期誤中、$gt漏中);
 * mssql之datetimeoffset與date範圍亦為0001–9999
 *
 * @ignore
 */
function inYearRange(y) {
    return y >= yearMin && y <= yearMax
}


/**
 * 判定時間(毫秒)換算UTC後年份是否在1–9999, 供條件側與寫入側共用(R4、R12); 無效時間(NaN、超出Date範圍)為false
 *
 * @param {Number} ms 輸入時間毫秒數
 * @returns {Boolean} 回傳是否在範圍內
 */
function inDateRange(ms) {
    return inYearRange(new Date(ms).getUTCFullYear())
}


/**
 * 取DATEONLY欄把值轉為實際存入之YYYY-MM-DD文字之函數(sequelize之DATEONLY._sanitize)
 * 註: 真正之rawAttributes其type為型別實例; 手造attrs可能給型別建構子(如Sequelize.DATEONLY)或只有key之物件, 此時用sequelize內建DATEONLY之_sanitize(兩者同一函數);
 * 取不到(sequelize版本漂移)時於換算時拋錯, 由chkWriteDate視為無效而拒收(fail-closed, 版本漂移另有單元測試之guard案)
 *
 * @ignore
 */
function getDateOnlySanitizer(type) {
    let t = type && isfun(type._sanitize) ? type : DT.DATEONLY.prototype
    return (v) => t._sanitize(v, {})
}


/**
 * 取new Date(v)所用之原始值: Date(含跨realm)原樣, 其他物件(String包裝、陣列、含自訂valueOf、toString或Symbol.toPrimitive者)依new Date之轉換(ToPrimitive, hint default)取一次,
 * 使寫入側檢核之字串即建構所用者(檢查之值即使用之值); 非物件原樣
 *
 * @ignore
 */
function toDateArg(v) {
    if (v === null || typeof v !== 'object') {
        return v
    }
    try {
        dateGetTime.call(v)
        return v //有時間內部槽者, new Date直接取其時間值, 不做ToPrimitive
    }
    catch (e) {}
    let f = v[Symbol.toPrimitive]
    let p = f === undefined || f === null ? Date.prototype[Symbol.toPrimitive].call(v, 'number') : f.call(v, 'default') //前者為一般物件之valueOf、toString順序
    return p !== null && typeof p === 'object' ? NaN : p //new Date遇ToPrimitive回物件者拋錯, 此處以無效時間表示
}


/**
 * 判定寫入之日期字串: 日期須存在、時分秒須在00:00:00–23:59:59(R27); 須於轉換器受理後呼叫(見isWrittenDayExisting)
 *
 * @ignore
 */
function isWritableDateStr(s) {
    return isTimeInRange(s) && isWrittenDayExisting(s)
}


/**
 * 檢核寫入DATE/DATEONLY欄之單一值(R12), 回傳{ok, v}: ok為是否為「年份在1–9999之有效時間」, v為建議寫回之標準值(undefined表示維持原值)
 * 註: 日期字串(含物件經new Date取得之字串)所寫日期不存在或時分秒超出00:00:00–23:59:59者(JavaScript與moment會進位至次月、次日)一律無效(R27)
 * 註: date——以sequelize之DATE._sanitize同一轉換取得時間(Date原樣, 其餘truthy值new Date(值)), 以inDateRange判定UTC年份;
 * falsy值sequelize不轉換, 僅0(epoch 0)有效, 其餘('', false, NaN)會被存為文字Invalid date而拒收
 * 註: dateonly——sequelize以moment(值)依主機本地時間格式化為YYYY-MM-DD文字存入, 以該型別之_sanitize所得之文字(= 實際存入者)判定:
 * 須為4位數年且在1–9999(範圍外年份之文字形狀為5位以上、帶負號或年0000, 如new Date(8.64e15)得275760-09-13、new Date(-8.64e15)得-271821-04-20), Invalid date文字亦拒收
 * 註: 無效時間(Invalid Date、NaN、無法解析之字串、超出Date範圍之數值、BigInt與Symbol…)一律拒收: sqlite存為文字Invalid date, 其字典序大於任何年份而使$gt命中、delAll誤刪,
 * mssql則由資料庫報錯, 兩方言不一致(外審Argon F5; 與條件側無效Date一律reject同)
 * 註: 檢查之值即使用之值——物件值(Date及其子類別、包裝物件、陣列、含自訂valueOf/toString者)可被sequelize再度求值而得不同結果, 故回傳已檢核之標準值(Date或YYYY-MM-DD文字)供呼叫端換上;
 * 原始值(字串、數值)不可變, 不換
 * 註: Sequelize.fn、literal、col等SQL運算式(SequelizeMethod)由呼叫端明示, sequelize不轉換, 不檢
 *
 * @ignore
 */
function chkWriteDate(v, kind, sanitize) {
    if (v instanceof SM) {
        return { ok: true, v: undefined }
    }
    if (!v) {
        return { ok: v === 0, v: undefined }
    }
    if (typeof v === 'bigint' || typeof v === 'symbol') {
        return { ok: false, v: undefined } //BigInt與Symbol不是時間(new Date(1n)拋錯, moment(1n)卻視為年2001), 一律拒收
    }
    try {
        if (kind === 'date') {
            let x = v instanceof Date ? v : toDateArg(v)
            let ms = (x instanceof Date ? x : new Date(x)).getTime()
            if (!inDateRange(ms) || (typeof x === 'string' && !isWritableDateStr(x))) {
                return { ok: false, v: undefined }
            }
            return { ok: true, v: typeof v === 'object' ? new Date(ms) : undefined }
        }
        let s = sanitize(v)
        let m = typeof s === 'string' ? s.match(reDateOnly) : null
        if (m === null || !inYearRange(Number(m[1]))) {
            return { ok: false, v: undefined }
        }
        //moment只把字串與String包裝物件當字串解析, 其他物件(陣列、物件寫法)為分量寫法, 其不存在之日期本即無效
        if ((typeof v === 'string' || v instanceof String) && !isWritableDateStr(String.prototype.valueOf.call(v))) {
            return { ok: false, v: undefined }
        }
        return { ok: true, v: typeof v === 'object' ? s : undefined }
    }
    catch (err) {
        return { ok: false, v: undefined } //換算時拋錯(Symbol、BigInt、無原型物件等)亦非有效時間
    }
}


/**
 * 產生寫入數據之DATE/DATEONLY欄範圍檢核函數(R12): 回傳之函數對單筆數據(物件)檢核各DATE、DATEONLY屬性之值,
 * 回傳第一個無效或範圍外(年份不在1–9999)之屬性名(依model屬性定義順序), 皆合法回傳null
 * 註: 與條件側共用inDateRange; 只檢核model中型別為DATE(date)與DATEONLY(dateonly)之屬性, 值為null或undefined者不檢;
 * 非物件之記錄回傳null(由呼叫端前段檢核負責)
 * 註: 通過檢核之物件值(Date及其子類別、包裝物件、陣列等)就地換成已檢核之標準值(Date或YYYY-MM-DD文字), 令檢查之值即使用之值(見chkWriteDate)
 * 註: 只看自有可列舉之屬性(R44): 各寫入函數只寫自有欄位, 原型鏈上者不會寫入, 其存取器不得執行
 *
 * @param {Object} attrs 輸入model之rawAttributes, 非物件時回傳恆為null之檢核函數
 * @returns {Function} 回傳檢核函數(rec)=>屬性名字串或null
 */
function genDateChecker(attrs) {
    let cols = []
    if (attrs !== null && typeof attrs === 'object') {
        for (let k of Object.keys(attrs)) {
            let kind = getColKind(attrs, k)
            if (kind === 'date' || kind === 'dateonly') {
                cols.push({ k, kind, san: kind === 'dateonly' ? getDateOnlySanitizer(attrs[k].type) : null })
            }
        }
    }
    return (rec) => {
        if (rec === null || typeof rec !== 'object') {
            return null
        }
        for (let c of cols) {
            let v = isOwnPk(rec, c.k) ? rec[c.k] : undefined
            if (v === null || v === undefined) {
                continue
            }
            let r = chkWriteDate(v, c.kind, c.san)
            if (!r.ok) {
                return c.k
            }
            if (r.v !== undefined) {
                rec[c.k] = r.v
            }
        }
        return null
    }
}


/**
 * 取DECIMAL欄之scale, 非DECIMAL者為null; 未指定精度者依資料庫種類: sqlite與postgres照存小數而不限制, 為null, 其餘為0(mssql之DECIMAL預設為(18,0), mysql與mariadb為(10,0))
 *
 * @param {Object} attrs 輸入model之rawAttributes
 * @param {String} field 輸入欄位名
 * @param {String} [dialect=''] 輸入資料庫種類字串, 未給者同mssql
 * @returns {Number|null} 回傳scale, null代表不限制小數位
 */
function getColScale(attrs, field, dialect = '') {
    if (!attrs || !Object.prototype.hasOwnProperty.call(attrs, field)) {
        return null
    }
    let t = attrs[field] && attrs[field].type
    if (!(t instanceof DT.DECIMAL)) {
        return null
    }
    if (typeof t._scale === 'number') {
        return t._scale
    }
    return ['sqlite', 'postgres'].includes(dialect) && t._precision === undefined ? null : 0
}


/**
 * 判定純量是否符合欄位型別分類
 * 註: sqlite比較不同型別時不報錯而依型別排序, 如INTEGER < 'abc'、DATE < 'garbage'恆為真,
 * 若放行則delAll會刪除全部非NULL之列; mssql則轉型失敗而reject, 兩方言分歧, 故一律於送出前判定
 * 註: 整數欄之數值須在安全整數範圍內, 超出者已失精度而會比對到相鄰之值; 精確之大整數以數值字串給予
 *
 * @param {*} v 輸入純量
 * @param {String} kind 輸入欄位型別分類
 * @returns {Boolean} 回傳是否相符
 */
function isKindOk(v, kind, scale = null) {
    if (kind === 'str') {
        return isstr(v)
    }
    if (kind === 'int' || kind === 'num') {
        if (typeof v === 'number') {
            if (!Number.isFinite(v)) {
                return false
            }
            if (kind === 'int' && Math.abs(v) > Number.MAX_SAFE_INTEGER) {
                return false
            }
            return true
        }
        if (typeof v !== 'string' || !(kind === 'int' ? reInt : reNum).test(v)) {
            return false
        }
        //DECIMAL欄之字串小數位不得多於欄位之scale(未指定為0): mssql把字串轉為欄位型別時四捨五入, '1.254'會命中1.25
        if (scale !== null) {
            let k = v.indexOf('.')
            let nd = k >= 0 ? v.length - k - 1 : 0
            return nd <= scale
        }
        return true
    }
    if (kind === 'date') {
        //所有形式換算UTC後年份須在1–9999(inDateRange)
        if (v instanceof Date) {
            return !isNaN(v.getTime()) && inDateRange(v.getTime())
        }
        if (typeof v === 'number') {
            //須在Date可表示之範圍(±8.64e15毫秒)內, 超出者被stringify為'Invalid date'而以文字比較, sqlite會命中全部日期列
            return Number.isFinite(v) && !isNaN(new Date(v).getTime()) && inDateRange(v)
        }
        if (typeof v !== 'string') {
            return false
        }
        if (!reIsoTz.test(v) || !isDayInRange(v.slice(0, 10)) || !isTimeInRange(v)) {
            return false
        }
        let ms = Date.parse(v.replace(' ', 'T'))
        return !isNaN(ms) && inDateRange(ms)
    }
    if (kind === 'dateonly') {
        //Date物件依主機時區取日期而結果隨主機而變, 故只收日期字串
        if (typeof v !== 'string') {
            return false
        }
        return isDayInRange(v)
    }
    if (kind === 'bool') {
        return typeof v === 'boolean' || v === 0 || v === 1
    }
    return true
}


/**
 * 依主鍵欄型別分類正規化主鍵值, 與w-orm-mdb之normPk同一規則(見rulebook_pk.md之R8)
 *
 * 註: 只收原始值(第557項全族對齊輪, 共同規則一第6點): new String、new Number為物件而非字串或數值, 不拆包裝, 一律為無效(wsemi判斷函數只收原始值, 同一原則);
 * 故本函數不讀物件之任何成員、標籤與valueOf, 物件值亦不會拋錯
 * 註: kind為'ok'(v為正規化後之值)、'invalid'(未給或非有效值, 依規格T6處置)、'mismatch'(與主鍵欄型別不符)
 * 註: 字串類主鍵欄之有限數字以String(v)處置, 與w-serv-orm、w-orm-mdb一致
 * 註: 整數類主鍵欄收安全整數, 以及標準整數寫法之字串(String(Number(s))===s)而轉為數值;
 * 超出安全整數之標準整數寫法字串保留為字串(精確值, 供BIGINT), 超出安全整數之數值已失精度而會命中相鄰主鍵, 視為型別不符;
 * 非整數之數值與其他字串(如'012'、'1e1'、'0x1')寫入時會被資料庫轉型而改變鍵, 視為型別不符
 * 註: 其他數值類主鍵欄收有限數值與標準數字字串(轉為數值), 其他字串視為型別不符;
 * DECIMAL主鍵欄之值小數位多於scale者寫入時會被四捨五入而改變鍵(mssql之DECIMAL(10,2)存1.254為1.25, insert回報已存在而selectByPk(1.254)回null), 視為型別不符
 * 註: 其他型別之主鍵欄不檢型別, 收非空字串與有限數值
 * 註: NaN、±Infinity、空字串、布林、物件(含new String、new Number)、陣列、Date、BigInt、null、undefined為無效
 * 註: 含孤立代理碼元或NUL之字串為無效(第66項, R13; 與條件側同標準): UTF-8存放之資料庫會把孤立代理碼元改寫為U+FFFD而使不同主鍵寫成同一鍵,
 * 回傳形狀不變({kind:'invalid'}), 故沿用各呼叫端對無效主鍵之既有處置; 需區辨[未給]與[不合格字串]者(autoGenPk不得以自動產生之主鍵取代呼叫端所給之不合格字串)用chkPkWf
 *
 * @param {*} v 輸入主鍵值
 * @param {String} kind 輸入主鍵欄之型別分類, 取自getColKind
 * @param {Number|null} [scale=null] 輸入DECIMAL主鍵欄之scale, 取自getColScale, 非DECIMAL者為null
 * @returns {Object} 回傳{kind,v}
 */
function normPk(v, kind, scale = null) {

    //string
    if (typeof v === 'string') {
        if (v === '') {
            return { kind: 'invalid' }
        }
        if (chkOrmStr(v) !== null) {
            return { kind: 'invalid' }
        }
        if (kind === 'int') {
            if (!reIntStd.test(v)) {
                return { kind: 'mismatch' }
            }
            let n = Number(v)
            return { kind: 'ok', v: Number.isSafeInteger(n) ? n : v }
        }
        if (kind === 'num') {
            let n = Number(v)
            if (!Number.isFinite(n) || String(n) !== v) {
                return { kind: 'mismatch' }
            }
            v = n //續由數值判定scale
        }
        else {
            return { kind: 'ok', v }
        }
    }

    //number
    if (typeof v === 'number') {
        if (!Number.isFinite(v)) {
            return { kind: 'invalid' }
        }
        if (kind === 'str') {
            return { kind: 'ok', v: String(v) }
        }
        if (kind === 'int' && !Number.isSafeInteger(v)) {
            return { kind: 'mismatch' }
        }
        if (kind === 'num' && scale !== null && Number(v.toFixed(scale)) !== v) {
            return { kind: 'mismatch' }
        }
        return { kind: 'ok', v }
    }

    return { kind: 'invalid' }
}


/**
 * 檢核主鍵值之字串良構: 字串不得含孤立代理碼元或NUL(第66項, R13)
 *
 * 註: 判定單一出處為wsemi之chkOrmStr(預設連NUL一併檢查, 主鍵與條件側同標準); 非字串回傳null(其有效性由normPk判定)
 * 註: 只收原始值(第557項全族對齊輪): new String等包裝物件非字串, 不拆包裝, 回傳null(其無效由normPk與chkWf之strictPk判定)
 *
 * @param {*} v 輸入主鍵值
 * @returns {String|null} 回傳null(非字串或合格)，或固定原因字串'string contains lone surrogate'、'string contains NUL'
 */
function chkPkWf(v) {
    if (typeof v !== 'string') {
        return null
    }
    return chkOrmStr(v)
}


//WHY_PK_TYPE, 寫入側主鍵[給了而非字串或有限數字]之固定原因詞彙(第557項, R22; 全族之共同詞彙為not a string, 本套件之主鍵欄可為整數類或DECIMAL類故有限數字亦屬有效, 見R8, 詞彙以not a string起首)
const WHY_PK_TYPE = 'not a string or finite number'


/**
 * 判定主鍵值是否為[給了而非字串或有限數字]: 即不是[未帶](undefined、null、空字串), 且不是字串、不是有限數字(包裝物件為物件, 屬之)
 *
 * @ignore
 * @param {*} u 輸入主鍵值(原始值或物件, 不拆包裝)
 * @returns {Boolean} 回傳是否為給了而非字串或有限數字布林值
 */
function isGivenNotPk(u) {
    if (u === undefined || u === null || u === '') {
        return false
    }
    if (typeof u === 'string') {
        return false
    }
    if (typeof u === 'number' && Number.isFinite(u)) {
        return false
    }
    return true
}


/**
 * 判定列(已cloneDeep之複本)之主鍵欄是否為自有可列舉之屬性(第569項, R25): 主鍵只認自有可列舉之資料屬性
 *
 * 註: 繼承(原型鏈上, 如Object.create({ id })之原型、類別原型上之getter或資料屬性)與自有不可列舉者皆非自有可列舉, 視為[未帶]: cloneDeep保留原型而只複製自有可列舉鍵,
 * lodash之get沿原型鏈讀值, 故讀得之值未必是呼叫端於該列上給的主鍵, 寫入後會成為主鍵或與庫內同值之列衝突、覆寫、刪除
 * 註: 只查描述子(propertyIsEnumerable), 不呼叫getter、不讀值; 呼叫端須先以既有路徑取值, 值為未帶(undefined、null、空字串)者免查, 只有值為[給了]才呼叫本函數, 令有效輸入之讀取次序與次數同修前
 *
 * @ignore
 * @param {*} v 輸入列(已cloneDeep之複本)
 * @param {String} pk 輸入主鍵欄位名
 * @returns {Boolean} 回傳主鍵欄是否為自有可列舉之屬性布林值
 */
function isOwnPk(v, pk) {
    if (v === null || v === undefined) {
        return false
    }
    return Object.prototype.propertyIsEnumerable.call(v, pk)
}


/**
 * 回傳遮蔽主鍵欄之檢視, 供資料檢核走訪被視為未帶之繼承主鍵之列(第569項, R25)
 *
 * 註: wsemi之chkOrmData走訪列之自有與繼承(Object.prototype以外原型)之可列舉屬性, 自有同名(含不可列舉)者遮蔽繼承者;
 * 檢視以Object.create(v, { [pk]: 不可列舉之undefined })建立, 其自有之不可列舉主鍵欄遮蔽原型鏈上之繼承值, 其餘屬性仍經原型鏈(即v本身)照常走訪, 不複製、不改動v
 * 註: 只對一列(isRow: 一般物件、類別實例與無原型物件)建立檢視; Map、Set、Error、陣列等依內部槽判型之物件, 於Object.create後會失去內部槽而縮小走訪範圍, 一律回傳原物件(維持原走訪, 見R25已知限制)
 *
 * @ignore
 * @param {*} v 輸入列(已cloneDeep之複本)
 * @param {String} pk 輸入主鍵欄位名
 * @returns {*} 回傳遮蔽主鍵欄之檢視, 或原物件
 */
function shadowPk(v, pk) {
    try {
        if (!isRow(v)) {
            return v
        }
        return Object.create(v, { [pk]: { value: undefined, enumerable: false } })
    }
    catch (err) {
        return v
    }
}


/**
 * 逐筆檢核寫入數據之字串良構(第66項, R13), 回傳與輸入等長之訊息陣列
 *
 * 註: 輸入須為呼叫端數據之cloneDeep複本(檢查之值即使用之值): 本函數對各筆先檢主鍵再(withData為true時)檢資料, 同筆內主鍵先於資料,
 * 資料由wsemi之chkOrmData走訪(鍵名先於值, 含巢狀物件、陣列元素、Map/Set等實存內容; 不論欄位是否在model內, 檢核先於欄位過濾)
 * 註: 訊息為固定詞彙且不回顯值: invalid id: <原因> at [data[<索引>].<主鍵欄>]、invalid data: <原因> at [<路徑>]; 合格者為null
 * 註: 資料之NUL不檢查(值之NUL不拒, 僅主鍵拒NUL)
 * 註: 主鍵值只收原始值, 不拆包裝(第557項全族對齊輪, 共同規則一第6點): new String、new Number為物件, 非字串亦非數值, 於strictPk時拒絕, 於del(非strictPk)由逐筆迴圈依normPk判無效而該筆ok為0
 * 註: 主鍵只認自有可列舉之資料屬性(第569項, R25): 繼承(原型鏈上)或自有不可列舉之主鍵(不論值之型別)視為未帶, 與鍵不存在同處置(不產生訊息, 其後由procPk補值或拒絕), 不檢字串良構亦不拒絕[給了而非字串或有限數字];
 * 先以既有路徑取值, 值為未帶者短路不查描述子(有效輸入之讀取次數不變); 讀取即拋錯者(原型存取器)無從判定其值, 維持R23之處置(strictPk歸入[給了而非字串或有限數字], 非strictPk維持原拋錯);
 * withData時, 被視為未帶之繼承主鍵不屬資料: 資料檢核(chkOrmData走訪含繼承之可列舉屬性)改走遮蔽主鍵欄之檢視(shadowPk), 令繼承之主鍵值不被讀取或檢核(非主鍵欄之繼承欄位照舊走訪)
 *
 * 註: strictPk為true時(供insert、insertBulk、save, 第557項, R22)另拒絕[給了而非字串或有限數字]之主鍵: 非字串、非有限數字, 且不是[未帶](undefined、null、空字串)者(含包裝物件),
 * 訊息為固定詞彙invalid id: not a string or finite number at [data[<索引>].<主鍵欄>], 不回顯值; 令autoGenPk為true時此類主鍵不被當成[未帶]而以自動產生之主鍵取代;
 * 讀取主鍵(原型存取器)而拋錯之值亦屬此類, 訊息同上, 不含原例外文字(R23, 共同規則四.2; 先讀取、拋錯後才歸類, 有效輸入不多讀)。
 * strictPk為false(預設)時行為與第557項以前相同(del不使用, 其無效主鍵另於逐筆迴圈處置; 讀取拋錯維持原錯誤)
 * 註: 不是一列之元素(isRow為false, 如函數、Error、陣列)沒有主鍵, 不讀其成員(R44): 其存取器拋錯者不得令整批失敗
 *
 * @param {Array} data 輸入數據陣列(已cloneDeep)
 * @param {String} pk 輸入主鍵欄位名
 * @param {Boolean} withData 輸入是否一併檢核資料(false只檢主鍵, 供del)
 * @param {Boolean} [strictPk=false] 輸入是否拒絕[給了而非字串或有限數字]之主鍵布林值，預設false
 * @returns {Array} 回傳訊息陣列，合格者為null
 */
function chkWf(data, pk, withData, strictPk = false) {
    let msgs = []
    for (let k = 0; k < data.length; k++) {
        let v = data[k]
        let msg = null

        //pk, 主鍵先於資料; 主鍵值只收原始值(不拆包裝, new String、new Number為物件而於strictPk時歸入[給了而非字串或有限數字])
        //strictPk時讀取主鍵(原型存取器)而拋錯者, 於此讀取處捕捉而歸入[給了而非字串或有限數字](共同規則一.2、四.2; 拋出之文字由呼叫端決定, 不外帶);
        //非strictPk(del)維持原拋錯
        let pv
        let why = null
        let unreadable = false
        let inherited = false
        try {
            pv = isRow(v) ? get(v, pk) : undefined

            //主鍵只認自有可列舉之資料屬性(第569項, R25): 先以既有路徑取值, 值為未帶(undefined、null、空字串)者短路不查描述子; 值為[給了]而非自有可列舉者(繼承、自有不可列舉)視為未帶,
            //不檢字串良構亦不歸入[給了而非字串或有限數字](與鍵不存在同處置, 由其後之procPk補值或拒絕、del之逐筆迴圈判為未帶)
            if (!(pv === undefined || pv === null || pv === '') && !isOwnPk(v, pk)) {
                pv = undefined
                inherited = true
            }

            why = chkPkWf(pv)
        }
        catch (err) {
            if (!strictPk) {
                throw err
            }
            unreadable = true
            why = null
        }
        if (why !== null) {
            msg = `invalid id: ${why} at [data[${k}].${pk}]`
        }
        else if (strictPk && (unreadable || isGivenNotPk(pv))) {
            msg = `invalid id: ${WHY_PK_TYPE} at [data[${k}].${pk}]`
        }

        //data
        if (msg === null && withData) {

            //被視為未帶之繼承主鍵不屬資料(R25): 資料檢核走訪含繼承之可列舉屬性, 以遮蔽主鍵欄之檢視走訪, 令繼承之主鍵值(含不可讀之物件、孤立代理碼元之字串、拋錯之存取器之值)不被讀取或檢核
            let r = chkOrmData(inherited ? shadowPk(v, pk) : v, { root: `data[${k}]` })
            if (r !== null) {
                msg = `invalid data: ${r.reason} at [${r.path}]`
            }
        }

        msgs.push(msg)
    }
    return msgs
}


/**
 * 檢核純量值: 字串、有限數值、布林、有效Date, 以及null(是否允許null已由cvOrmFind依運算子判定); 並須符合欄位型別分類
 * 註: 物件、陣列等不得交sequelize之型別stringify, 否則FLOAT成'NaN'、INTEGER成'[object Object]'、DATE成本地今日00:00而誤刪;
 * 形狀層(cvOrmFind)已保證僅此類值到達, 此處保留型別檢核作為fail-closed之防線(日後上游放寬時不得靜默放行)
 * 註: 主鍵欄(pk為true)之字串類、整數類與其他數值類以normPk正規化後回傳(如字串類主鍵欄之123即'123'), 無效或型別不符者拒收,
 * 令select與delAll對主鍵之認定與selectByPk、del等主鍵函數一致; 非主鍵欄不轉型
 * 註: kind為date且呼叫端以ctx.dateNoTz明示'local'(dateNoTz為'local')時, 無時區日期時間字串依主機時區(zone, 由cvFind每次轉譯取一次)轉為Date回傳(見parseNoTzLocal), 其餘值照舊判定
 * 註: kind為date且dateNoTz為'floating'時, 字串、Date、epoch一律經toFloating換算為浮動時間之Date回傳(見toFloating), 不符者拒收(R14)
 *
 * @ignore
 */
function chkScalar(v, path, kind = 'any', scale = null, pk = false, dateNoTz = undefined, zone = null) {
    if (v === null) {
        return v
    }
    if (typeof v === 'number') {
        if (!Number.isFinite(v)) {
            err('number must be finite', path)
        }
    }
    else if (v instanceof Date) {
        if (isNaN(v.getTime())) {
            err('invalid Date', path)
        }
    }
    else if (typeof v !== 'string' && typeof v !== 'boolean') {
        err('value must be a string, finite number, boolean, Date or null', path)
    }
    if (pk && (kind === 'str' || kind === 'int' || kind === 'num')) {
        let r = normPk(v, kind, scale)
        if (r.kind === 'ok') {
            return r.v
        }
        err(`value does not match column type [${kind}]${scale !== null ? ` with scale [${scale}]` : ''}`, path)
    }
    if (kind === 'date' && dateNoTz === 'floating') {
        //浮動時間(R14): 所有形式皆換算為牆上時間分量再以UTC分量建構(見toFloating), 與主機時區之UTC偏移無關; 不符者拒收
        let t = toFloating(v)
        if (t === null) {
            err(`value does not match column type [${kind}]`, path)
        }
        return t
    }
    if (kind === 'date' && dateNoTz === 'local' && typeof v === 'string') {
        //呼叫端明示之無時區日期時間字串: 依主機時區解析並以Date送出, 與直接給Date同義; 不存在或出現兩次者拒收(R28), 其餘不符者續由isKindOk判定(帶時區者照舊)
        let { t, why } = parseNoTzLocal(v, zone)
        if (why !== null) {
            err(why, path)
        }
        if (t !== null) {
            return t
        }
    }
    if (!isKindOk(v, kind, scale)) {
        err(`value does not match column type [${kind}]${scale !== null ? ` with scale [${scale}]` : ''}`, path)
    }
    if (kind === 'date' && !(v instanceof Date)) {
        //通過檢核之字串與epoch一律轉為Date送出: sequelize只在鍵為屬性名或欄名完全相符時依欄型序列化值, 大小寫變體鍵會原樣送出字串與epoch,
        //sqlite以文字或型別序比較而命中錯列(如{D:{$gt:epoch}}刪光全部日期列); 轉為Date後與鍵之拼寫無關
        return new Date(typeof v === 'string' ? Date.parse(v.replace(' ', 'T')) : v)
    }
    return v
}


/**
 * $in與$nin, 元素為純量(不含null, 已由cvOrmFind保證); 空$in以引用欄位之恆假表示
 * 註: $nin:[]已由cvOrmFind拒收(恆真, 易因清單恰為空而刪全表); 此處再擋以免上游放寬時靜默放行
 *
 * @ignore
 */
function cvIn(field, arr, path, neg, kind, scale, pk, dateNoTz, zone) {
    let vs = []
    for (let i = 0; i < arr.length; i++) {
        if (arr[i] === null) {
            err('null is not allowed here', `${path}[${i}]`)
        }
        vs.push(chkScalar(arr[i], `${path}[${i}]`, kind, scale, pk, dateNoTz, zone))
    }
    if (!neg) {
        if (vs.length === 0) {
            //f IS NULL恆為二值(永不為UNKNOWN), 整式二值, 且欄名會出現在SQL中, 不存在之欄由資料庫回報(R5)
            return { [Op.and]: [{ [field]: null }, sqlFalse()] }
        }
        return { [field]: { [Op.in]: vs } }
    }
    if (vs.length === 0) {
        err('$nin with empty array is always true', path)
    }
    return { [field]: { [Op.notIn]: vs } }
}


/**
 * 欄位層條件, 回傳以AND結合之子式陣列; v為純量、null、Date(等值)或運算子物件(null原型, 鍵為$eq $ne $gt $gte $lt $lte $in $nin)
 *
 * @ignore
 */
function cvField(field, v, path, ctx) {

    //欄名先解析為model之屬性名再判型別與主鍵(R4欄名解析); attrs已給而解析不到者拒收, attrs未給者為any, 交資料庫處置
    let an = resolveAttr(ctx.attrs, ctx.attrIdx, field, path)
    let kind = an === null ? 'any' : getColKind(ctx.attrs, an)
    let scale = an === null ? null : getColScale(ctx.attrs, an, ctx.dialect)
    let pk = ctx.pk !== undefined && an === ctx.pk //主鍵欄之純量依normPk正規化(R8)
    let dateNoTz = ctx.dateNoTz
    let zone = dateNoTz === 'local' ? ctx.hostZone : null //主機時區名, 由cvFind每次轉譯取一次(內部欄位hostZone, 見cvFind)

    //欄位直給(等值)
    if (v === null || typeof v !== 'object' || v instanceof Date) {
        return [{ [field]: chkScalar(v, path, kind, scale, pk, dateNoTz, zone) }]
    }

    //運算子物件
    let simple = {}
    let nSimple = 0
    let cs = []
    for (let k of Object.keys(v)) {
        let kp = `${path}.${k}`
        let x = v[k]
        if (k === '$in' || k === '$nin') {
            if (!Array.isArray(x)) {
                err(`${k} must be an array`, kp)
            }
            cs.push(cvIn(field, x, kp, k === '$nin', kind, scale, pk, dateNoTz, zone))
        }
        else if (Object.prototype.hasOwnProperty.call(mCmp, k)) {
            //同欄之比較運算子併入同一欄位物件, 以AND結合
            simple[mCmp[k]] = chkScalar(x, kp, kind, scale, pk, dateNoTz, zone)
            nSimple++
        }
        else {
            err(`unsupported operator [${k}]`, kp)
        }
    }
    if (nSimple > 0) {
        cs.unshift({ [field]: simple })
    }
    if (cs.length === 0) {
        //不產生任何子式者條件即消失而成恆真, delAll會刪全表; cvOrmFind已拒收空運算子物件, 此處再擋(含非Date之物件值)
        err('operator object has no operator', path)
    }
    return cs
}


/**
 * 文件層條件(含$and、$or), o為cvOrmFind之複本(null原型, 鍵僅字串)
 *
 * @ignore
 */
function cvDoc(o, path, ctx) {
    let cs = []
    for (let k of Object.keys(o)) {
        let x = o[k]
        let kp = `${path}.${k}`
        if (k === '$and' || k === '$or') {
            if (!Array.isArray(x) || x.length === 0) {
                err(`${k} requires a nonempty array`, kp)
            }
            let sub = []
            for (let i = 0; i < x.length; i++) {
                sub.push(cvDoc(x[i], `${kp}[${i}]`, ctx))
            }
            cs.push(cvGroup(k === '$and' ? cvAnd : cvOr, sub))
        }
        else if (k[0] === '$') {
            err(`unsupported operator [${k}]`, kp)
        }
        else {
            cs.push(...cvField(k, x, kp, ctx))
        }
    }
    if (cs.length === 0) {
        err('empty condition', path)
    }
    return cvGroup(cvAnd, cs)
}


/**
 * 以AND結合子式
 *
 * @ignore
 */
function cvAnd(cs) {
    return { [Op.and]: cs }
}


/**
 * 以OR結合子式
 *
 * @ignore
 */
function cvOr(cs) {
    return { [Op.or]: cs }
}


/**
 * 子式過多者遞迴二分為平衡樹, 避免SQLite之運算式樹深度與遞迴上限(見nFlat); 語意不變(AND與OR皆滿足結合律, 含NULL之三值邏輯), 子式順序不變
 *
 * @ignore
 */
function cvGroup(fn, cs) {
    if (cs.length <= nFlat) {
        return fn(cs)
    }
    let k = Math.ceil(cs.length / 2)
    return fn([cvGroup(fn, cs.slice(0, k)), cvGroup(fn, cs.slice(k))])
}


/**
 * 檢核find之形狀(系列白名單, 由wsemi之cvOrmFind單一擁有, 規則見R11)並回傳全新之null原型深複本, 後續一律只使用複本(檢查之值即使用之值)
 * 註: 未給/undefined/{}回傳空物件(全部); 其餘非條件物件、白名單外之運算子與值、異常結構一律throw Error('invalid find: 原因 at [路徑]')
 * 註: maxList傳999(SQLite之運算式樹深度上限); select與delAll於載入model與建立sequelize實例之前先呼叫本函數, 使形狀不合法者不連線、不送出任何SQL
 * 註: 對複本再呼叫為冪等(複本本身符合白名單)
 * 註: cvOrmFind之錯誤恆為固定詞彙(呼叫端之getter、Proxy陷阱等例外一律轉為固定原因, 不轉述其訊息), 故登記為本套件之固定詞彙錯誤(ownErr.mjs), 整批reject時原樣交出
 *
 * @ignore
 * @param {*} find 輸入查詢條件
 * @returns {Object} 回傳null原型之條件複本, 無自有鍵代表全部
 */
function chkFindShape(find) {
    try {
        return cvOrmFind(find, optShape)
    }
    catch (e) {
        throw markOwnErr(e)
    }
}


/**
 * 將查詢條件轉為sequelize之where, 供select與delAll共用, 令同一find於兩函數由同一SQL謂詞決定命中
 *
 * 註: 第一步經chkFindShape(wsemi之cvOrmFind)依系列白名單檢核並取複本, 其後只走訪複本; 白名單: 欄位等值{欄:純量|null}、
 * $eq $ne $gt $gte $lt $lte(純量)、$in $nin(純量陣列)、$and $or(條件物件之非空陣列); 其餘(含$not $nor $regex $options $exists、RegExp、Symbol鍵、陣列值)一律拋錯
 * 註: 未給、undefined或{}回傳{}(全部); 其餘非條件物件(null、陣列、字串、數值等)拋錯, 不再視為{}
 * 註: 與欄位型別不符之純量、不存在之欄一律拋錯, 不得交sequelize之型別stringify(見本檔之chkScalar); NULL依SQL三值邏輯
 *
 * @param {*} find 輸入查詢條件
 * @param {Object} ctx 輸入轉換所需之依賴物件
 * @param {Function} [ctx.escape] 已不使用(原供$regex之LIKE字面常值; 第33項批1移除$regex), 保留接受以相容既有呼叫端
 * @param {Object} [ctx.attrs] 輸入執行where之model之rawAttributes, 供欄名解析(嚴格鍵: 鍵須與屬性名或資料庫欄名完全相符, 其餘拒收)、依欄位型別檢核純量與取得實際欄名; 未給時不解析鍵、不檢型別而交資料庫(見sgud/rule/rulebook_find_value.md之R4)
 * @param {String} [ctx.dialect] 輸入資料庫種類字串, 供取未指定精度之DECIMAL欄之小數位限制(見getColScale), 未給者同mssql
 * @param {String} [ctx.pk] 輸入主鍵欄位名, 該欄之純量條件值依normPk正規化(如字串類主鍵欄之123即'123'), 未給時不正規化
 * @param {String} [ctx.dateNoTz] 輸入無時區日期時間字串之處置, 僅接受undefined(預設, 無時區者拒收)、'local'(依主機時區解析, 與以本地時間分量建構之Date同義; 主機時區名取自Intl.DateTimeFormat().resolvedOptions().timeZone, 取不到或不為Intl所收(如'Etc/Unknown')者拒收; 主機時區下不存在或出現兩次之時刻拒收)或'floating'(浮動時間: 牆上時間分量作為UTC瞬間, 見toFloating), 其餘值拋錯; 僅作用於DATE欄, 供Jet等無時區後端之呼叫端明示啟用; 'local'於負偏移時區與夏令時區有已知缺陷(見README), 此類後端請用'floating', 且數據側須同樣經toFloating
 * @returns {Object} 回傳sequelize之where物件, 條件不合法時拋出錯誤
 */
function cvFind(find, ctx) {

    //check, ctx.dateNoTz須為undefined、'local'或'floating', 其餘值(含拼錯、大小寫不同)拋錯, 不靜默忽略
    if (ctx && ctx.dateNoTz !== undefined && ctx.dateNoTz !== 'local' && ctx.dateNoTz !== 'floating') {
        throw ownErr('invalid ctx: dateNoTz must be \'local\', \'floating\' or undefined')
    }

    //step1, 形狀檢核(R11), 其後一律只使用複本
    let fd = chkFindShape(find)

    //check, 空物件為全部
    if (Reflect.ownKeys(fd).length === 0) {
        return {}
    }

    //check, attrs須為rawAttributes形狀(見chkAttrs)
    if (ctx && ctx.attrs) {
        chkAttrs(ctx.attrs)
    }

    //內部欄位(不屬ctx之介面), 每次轉譯只取一次: attrIdx為attrs之索引; hostZone為主機時區名(dateNoTz為'local'時, 見hostTimeZone, 第866項)
    let local = !!ctx && ctx.dateNoTz === 'local'
    if (ctx && (ctx.attrs || local)) {
        return cvDoc(fd, 'find', { ...ctx, attrIdx: ctx.attrs ? buildAttrIdx(ctx.attrs) : undefined, hostZone: local ? hostTimeZone() : null })
    }
    return cvDoc(fd, 'find', ctx)
}


export { getColKind, getColScale, normPk, chkPkWf, isOwnPk, chkWf, chkFindShape, inDateRange, genDateChecker, toFloating }
export default cvFind
