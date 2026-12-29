import isEqual from 'lodash-es/isEqual.js'


//save之[內容相同]以存入後之內容比對(R38): 待寫入之值與預讀所得之現值常為不同之寫法(如sqlite之日期、布林、JSON讀回為文字或數字, mssql之DECIMAL讀回為數字), 直接比對會把同值再存報為已修改.
//判為相同者即不寫入, 故誤判為相同等於漏寫: 只收[必然存成現值]之對應, 分辨不出者一律回傳false而照常寫入.
//各對應以sqlite與mssql實測; 其他方言只比對送出之值本身


//TPS_INT、TPS_STR, sequelize之整數類與字串類型別名
const TPS_INT = ['TINYINT', 'SMALLINT', 'MEDIUMINT', 'INTEGER', 'BIGINT']
const TPS_STR = ['STRING', 'CHAR', 'TEXT', 'CITEXT', 'ENUM']


//decText, 取有效位數15位以內或為安全整數之十進位文字, 其餘(指數寫法、-0、非數字、逾上述範圍者)回傳null: 該範圍內之十進位數各對應唯一之double, 以數值比對不失真
let decText = (x) => {
    let s = Object.is(x, -0) ? '' : String(x)
    if (!/^-?\d+(\.\d+)?$/.test(s)) {
        return null
    }
    let isExact = s.includes('.') ? s.replace(/\D/g, '').replace(/^0+/, '').length <= 15 : Number.isSafeInteger(Number(s))
    return isExact ? s : null
}


//roundDec, 十進位文字以四捨五入(遠離0)取至小數scale位之數值, 同mssql存入DECIMAL欄時之處置
let roundDec = (s, scale) => {
    let [i, f = ''] = s.replace('-', '').split('.')
    let n = BigInt(i + f.slice(0, scale).padEnd(scale, '0')) + (f.charAt(scale) >= '5' ? 1n : 0n)
    return Number(`${s.startsWith('-') ? '-' : ''}${n}e-${scale}`)
}


//isSameNum, 送出之值b(數字或數字文字)存入後是否為現值cur(數字)
let isSameNum = (b, cur, type, dialect) => {
    let s = decText(b)
    if (s === null) {
        return false
    }
    if (TPS_INT.includes(type.key)) {
        return !s.includes('.') && Number(s) === cur
    }
    if (dialect === 'mssql' && type.key === 'DECIMAL') {
        let scale = type._scale || 0
        return Math.abs(cur) < 10 ** (15 - scale) && roundDec(s, scale) === cur //現值逾15位者, 讀回之數字已失真而無從比對
    }
    if (dialect === 'mssql' && type.key === 'REAL') {
        return Math.fround(Number(s)) === cur
    }
    return Number(s) === cur
}


//isSameText, 送出之值b存入後是否為現值cur(文字)
let isSameText = (b, cur, type, dialect) => {
    if (typeof b === 'number') {

        //字串欄收數字: 只收兩方言轉成之文字必與JavaScript相同之範圍, 即整數位9位、小數位5位、合計13位以內, 且絕對值不小於0.0001(或為0);
        //sqlite以17位有效數字轉文字, 逾13位者尾段不一定收回為最短寫法, 逾32位元之整數與小於0.0001者另有寫法(0.00001成為1.0e-05)
        if (TPS_STR.includes(type.key)) {
            return !Object.is(b, -0) && String(b) === cur && /^-?(?=[\d.]{1,14}$)\d{1,9}(\.\d{1,5})?$/.test(cur) && (b === 0 || Math.abs(b) >= 1e-4)
        }

        //mssql之BIGINT讀回為文字
        return type.key === 'BIGINT' && decText(b) === cur
    }

    //mssql之CHAR欄以空白補足長度
    return dialect === 'mssql' && type.key === 'CHAR' && typeof b === 'string' && b.padEnd(type._length) === cur
}


//isSameTime, mssql之TIME欄讀回為1970-01-01該時刻之Date
let isSameTime = (b, cur) => {
    let m = typeof b === 'string' ? /^(\d\d):(\d\d):(\d\d)(?:\.(\d{1,3}))?$/.exec(b) : null
    return m !== null && !cur.nanosecondsDelta && Date.UTC(1970, 0, 1, m[1], m[2], m[3], (m[4] || '').padEnd(3, '0')) === cur.getTime()
}


/**
 * 判定待寫入之值存入該欄後之內容是否與現值相同
 *
 * 註: 現值須為以raw讀回者; 分辨不出者回傳false, 由呼叫端照常寫入
 *
 * @ignore
 * @param {*} v 輸入待寫入之值，須為model之setter與型別轉換後者
 * @param {*} cur 輸入現值
 * @param {Object} type 輸入該欄之sequelize型別物件
 * @param {String} dialect 輸入資料庫種類字串
 * @param {Function} toBind 輸入取送出值之函數，傳入待寫入之值，回傳sequelize實際綁定之值
 * @returns {Boolean} 回傳是否相同布林值
 */
function isSameStored(v, cur, type, dialect, toBind) {
    if (isEqual(v, cur)) {
        return true
    }
    if (v === null || cur === null || cur === undefined) {
        return false
    }

    //b, 送出之值; 布林於兩方言之非布林欄皆存為1、0, bigint以文字送出
    let b = toBind(v)
    if (typeof b === 'boolean') {
        b = Number(b)
    }
    if (typeof b === 'bigint') {
        b = String(b)
    }
    if (isEqual(b, cur)) {
        return true
    }

    if (dialect !== 'sqlite' && dialect !== 'mssql') {
        return false
    }
    if (typeof cur === 'number') {
        return isSameNum(b, cur, type, dialect)
    }
    if (typeof cur === 'string') {
        return isSameText(b, cur, type, dialect)
    }
    return dialect === 'mssql' && type.key === 'TIME' && cur instanceof Date && isSameTime(b, cur)
}


export default isSameStored
