import { types } from 'util'
import get from 'lodash-es/get.js'
import isfun from 'wsemi/src/isfun.mjs'


//寫入前對一列資料之位元組值與Blob之處置(R39): sequelize之BLOB只認Buffer, 其餘位元組值轉為文字後存入(Uint8Array存成'1,2,3'、DataView存成'[object DataView]'),
//Blob則存成'[object Blob]'(JSON欄為{}), 皆不報錯; 文字、數值、日期、布林欄收到位元組值者存成他值、於sqlite存成型別不合之BLOB值, 或使行程中止(sqlite之DataView)
//位元組值以內部槽判定, 來自他領域(如vm、jest)者亦同; Blob以instanceof而不以wsemi之isblob判定: 每欄之值皆須判定, 後者每次需數微秒


//TPS_NOBYTES, 不可存入位元組值之型別, 為sequelize之文字、數值、日期、布林各型別之key; 其外者為二進位欄(isBinCol)、依JSON序列化者(JSON、JSONB)、不存入者(VIRTUAL)、
//只有postgres、mysql具備之專用型別
const TPS_NOBYTES = [
    'STRING', 'CHAR', 'TEXT', 'CITEXT', 'UUID', 'UUIDV1', 'UUIDV4', 'ENUM',
    'TINYINT', 'SMALLINT', 'MEDIUMINT', 'INTEGER', 'BIGINT', 'FLOAT', 'REAL', 'DOUBLE PRECISION', 'DECIMAL',
    'DATE', 'DATEONLY', 'TIME', 'BOOLEAN',
]


//RE_NOBYTES, 同上, 用於model內以字串所寫之型別: 由資料表產生之model對sequelize無對應者即為此, 如"NCHAR(10)"、"SMALLDATETIME"、"MONEY"; 比對型別名之開頭,
//含SQLite官方文件所列之型別名全數(如"UNSIGNED BIG INT"、"INT2"、"VARYING CHARACTER"、"NATIVE CHARACTER"), 不含BIT(mysql之BIT以Buffer存取)與XML
const RE_NOBYTES = /^\s*(n?(var)?char|character|varying|national|native|(n|tiny|medium|long)?text|citext|n?clob|string|enum|set|uuid|uniqueidentifier|sysname|unsigned|(tiny|small|medium|big)?int|real|float|double|dec|num|(small)?money|bool|(small)?date|time|year)/i


//HOOKS, 寫入之前可改寫存入值之hook; beforeSave於登記時即併入beforeCreate, beforeUpdate須由beforeBulkUpdate開啟才執行, 故不另列
const HOOKS = ['beforeValidate', 'afterValidate', 'beforeCreate', 'beforeBulkCreate', 'beforeBulkUpdate']


//isBytes, 是否為位元組值(Buffer、型別陣列、DataView、ArrayBuffer、SharedArrayBuffer)
let isBytes = (v) => ArrayBuffer.isView(v) || types.isAnyArrayBuffer(v)


//isBlobAt, 是否為存入type型別之欄時不可存入之Blob; JSON欄自帶toJSON者存其內容, 不在此列
let isBlobAt = (v, type) => v instanceof Blob && !(['JSON', 'JSONB'].includes(get(type, 'key')) && isfun(v.toJSON))


//isRaw, 是否為Buffer以外之位元組值
let isRaw = (v) => isBytes(v) && !Buffer.isBuffer(v)


//isBit, 是否為sequelize於BOOLEAN欄會換為布林之位元組值: 內容為單一位元組0或1之Buffer(mysql之BIT(1)讀回即為此); 其他單一位元組者會被換為數字(02成為2)
let isBit = (v) => Buffer.isBuffer(v) && v.length === 1 && v[0] <= 1


/**
 * 將位元組值換為其所指範圍之Buffer
 *
 * 註: 與原值共用記憶體，改動其一即改動另一方，須獨立者由呼叫端自行複製；數字陣列者無可共用，為新配置之Buffer，每個數字一個位元組
 * 註: 不檢核所給之值，須先以isBytes判定，或為數字陣列
 *
 * @ignore
 * @param {Buffer|TypedArray|DataView|ArrayBuffer|SharedArrayBuffer|Array} v 輸入位元組值或數字陣列
 * @returns {Buffer} 回傳Buffer
 */
let toBuffer = (v) => (ArrayBuffer.isView(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : Buffer.from(v))


//isBinCol, 欄位型別是否為二進位欄: BLOB、STRING與CHAR之binary(mssql為BINARY), 與以字串所寫者(由資料表產生之model對VARBINARY、IMAGE與sqlite之BLOB即為此); ENUM('image')等引號內之文字不是型別名
let isBinCol = (type) => (typeof type === 'string' ? /blob|binary|image/i.test(type.replace(/'[^']*'/g, '')) : get(type, 'key') === 'BLOB' || get(type, '_binary') === true)


//isNoBytesCol, 欄位型別是否不可存入位元組值
let isNoBytesCol = (type) => !isBinCol(type) && (typeof type === 'string' ? RE_NOBYTES.test(type) : TPS_NOBYTES.includes(get(type, 'key')))


//isStrBinCol, 是否為STRING.BINARY、CHAR.BINARY欄: sequelize於單列新增與更新之驗證, 對此二者拒絕字串與Buffer以外之值, 先於產生寫入語句
let isStrBinCol = (type) => ['STRING', 'CHAR'].includes(get(type, 'key')) && isBinCol(type)


//isRawAt, 是否為存入type型別之欄時須換為Buffer之值; STRING.BINARY欄之數字陣列亦是, 其餘欄之陣列由sequelize或驅動處置; 每欄之值皆須判定, 故先看值才看型別
let isRawAt = (v, type) => (isRaw(v) || (Array.isArray(v) && get(type, 'key') === 'STRING')) && isBinCol(type)


//toStored, 取存入type型別之欄之值: 二進位欄之位元組值換為Buffer, 其餘原樣
let toStored = (v, type) => (isRawAt(v, type) ? toBuffer(v) : v)


/**
 * 將一列資料之二進位欄之位元組值換為Buffer，並找出由所給之值即可確定不可存入Blob或位元組值之欄
 *
 * 註: 實際存入之值(經setter、hook、預設值所設者)由產生寫入語句時判定與轉換(見fixWriteSql.mjs)；此處只處置所給之值即可確定者，不為判定而建立實例(否則setter多執行一次)
 * 註: 無setter之欄，其Blob於此判定：DATE、DATEONLY欄於建立實例時即換為無效日期，並由moment輸出棄用警告至console
 * 註: 位元組值於此判定者：
 * 1. DATE、DATEONLY欄：所給之值於hook與setter之前即換算為日期(Uint8Array [1,2,3]成為2003年1月2日)，其後已看不出原為位元組值
 * 2. 無setter之BOOLEAN欄，isBit以外者：建立實例時單一位元組02即換為數字2，其後亦看不出
 * 3. model沒有setter，亦沒有可改寫存入值之hook(HOOKS)者：所給之值即存入之值；於此先判，令不包交易之寫入亦不寫入任何一筆，save不讀取資料庫
 * 註: 二進位欄無setter者於此換為Buffer；有setter者不更動，令其收到所給之值，其所設入者於產生寫入語句時才換
 * 註: STRING.BINARY、CHAR.BINARY欄除外：sequelize之驗證先於產生寫入語句，故model有此種欄與setter，而所給之列有須轉換之值者，以model建立實例取得經setter存入之值，
 * 原樣設入此種欄者於此換為Buffer(setter因此再以Buffer執行一次)，setter已轉為他值者不更動
 * 註: 不改寫傳入之列，有異動者回傳新物件(列亦為事件所用之數據)；其他欄(JSON欄等)之位元組值不更動
 * 註: VIRTUAL欄與非model之鍵不存入
 *
 * @ignore
 * @param {Object} md 輸入資料表model物件
 * @param {Object} v 輸入數據物件
 * @returns {Object} 回傳{v,col,what}，v為處置後之數據物件，col為不可存入之欄名，無則null，what為該欄之值之名稱('a Blob'或'bytes')
 */
function cvBytes(md, v) {

    let attrs = get(md, 'rawAttributes', {})
    let typeOf = (k) => get(attrs, [k, 'type'])

    //ks, 須判定之鍵: 值為Blob、位元組值, 或須換為Buffer之陣列; 二進位欄之Buffer原樣存入而除外, 其餘之值不查欄位型別
    let isTodo = (x, k) => {
        if (isBytes(x)) {
            return !Buffer.isBuffer(x) || !isBinCol(typeOf(k))
        }
        return x instanceof Blob || (Array.isArray(x) && isRawAt(x, typeOf(k)))
    }
    let ks = Object.keys(v).filter((k) => isTodo(v[k], k))
    if (ks.length === 0) {
        return { v, col: null }
    }

    let stms = get(md, 'options.setterMethods', {})
    let tpOf = (k) => get(typeOf(k), 'key')
    let hasSetter = (k) => isfun(get(attrs, [k, 'set'])) || isfun(get(stms, [k]))
    let cols = Object.keys(attrs).filter((k) => tpOf(k) !== 'VIRTUAL')

    //無setter之欄所給之Blob
    let col = cols.find((k) => ks.includes(k) && !hasSetter(k) && isBlobAt(v[k], typeOf(k)))
    if (col !== undefined) {
        return { v, col, what: 'a Blob' }
    }

    //isAsGiven, 是否各欄皆存入所給之值
    let bSetter = [...Object.keys(attrs), ...Object.keys(stms)].some(hasSetter)
    let isAsGiven = !bSetter && !HOOKS.some((h) => md.hasHook(h) || md.sequelize.hasHook(h))

    //所給之位元組值即可確定不可存入者
    let isBad = (k) => {
        let tp = tpOf(k)
        if (tp === 'DATE' || tp === 'DATEONLY') {
            return true
        }
        if (tp === 'BOOLEAN') {
            return !hasSetter(k) && !isBit(v[k])
        }
        return isAsGiven && isNoBytesCol(attrs[k].type)
    }
    col = cols.find((k) => ks.includes(k) && isBytes(v[k]) && isBad(k))
    if (col !== undefined) {
        return { v, col, what: 'bytes' }
    }

    //raws, 經setter原樣設入STRING.BINARY、CHAR.BINARY欄而須換為Buffer之值
    let raws = []
    let strBins = cols.filter((k) => isStrBinCol(typeOf(k)))
    if (bSetter && strBins.length > 0 && ks.some((k) => isRaw(v[k]) || Array.isArray(v[k]))) {
        try {
            let ds = md.build(Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined))).dataValues //值為undefined之欄視為未給而不傳入(R38)
            raws = strBins.map((k) => ds[k]).filter((x, i) => isRawAt(x, typeOf(strBins[i])))
        }
        catch (err) {} //setter拋錯者於寫入時亦同樣拋錯, 交由寫入回報
    }

    //tos, 須於此換為Buffer之鍵: 無setter之二進位欄, 與所給之值經setter原樣設入上述欄者; 所給之鍵為其他欄者不更動, 該欄自身亦存入該值
    let tos = ks.filter((k) => (!hasSetter(k) && isRawAt(v[k], typeOf(k))) || ((!cols.includes(k) || strBins.includes(k)) && raws.includes(v[k])))
    if (tos.length === 0) {
        return { v, col: null }
    }
    let props = Object.getOwnPropertyDescriptors(v) //含遮蔽繼承之存取器用之不可列舉屬性(見copyRows.mjs)
    for (let k of tos) {
        props[k] = { value: toBuffer(v[k]), enumerable: true, writable: true, configurable: true }
    }
    return { v: Object.create(Object.getPrototypeOf(v), props), col: null }
}


export default cvBytes
export { isBytes, isBinCol, isNoBytesCol, isBlobAt, toBuffer, toStored }
