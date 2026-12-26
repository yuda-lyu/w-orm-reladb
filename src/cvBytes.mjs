import get from 'lodash-es/get.js'
import isfun from 'wsemi/src/isfun.mjs'


//寫入前對一列資料之位元組值與Blob之處置(R39): sequelize之BLOB只認Buffer, 其餘位元組值轉為文字後存入(Uint8Array存成'1,2,3'、DataView存成'[object DataView]'),
//Blob則存成'[object Blob]'(JSON欄為{}), 皆不報錯
//以instanceof而不以wsemi之isab、isblob判定: 每欄之值皆須判定, 後者每次需數微秒


//isRaw, 是否為Buffer以外之位元組值
let isRaw = (v) => !Buffer.isBuffer(v) && (ArrayBuffer.isView(v) || v instanceof ArrayBuffer || v instanceof SharedArrayBuffer)


//toBuffer, 換為所指範圍之Buffer, 與原值共用記憶體
let toBuffer = (v) => (ArrayBuffer.isView(v) ? Buffer.from(v.buffer, v.byteOffset, v.byteLength) : Buffer.from(v))


/**
 * 將一列資料之BLOB欄之位元組值換為Buffer，並找出會存入Blob之欄
 *
 * 註: 欄有setter者以存入之值判定：欄之setter與model之setterMethods可將所給之值轉為他值或設他欄，故含此類值之列先以model建立實例取得存入之值；
 * setter已轉為他值者不更動所給之值，原樣設入BLOB欄者才換為Buffer。不含此類值之列不建立實例，原樣回傳
 * 註: 不改寫傳入之列，有異動者回傳新物件(cloneDeep不複製之列為呼叫端之物件)；非BLOB欄(JSON欄等)之位元組值不更動
 * 註: VIRTUAL欄與非model之鍵不存入；JSON欄之Blob自帶toJSON者存其內容，不視為Blob
 *
 * @ignore
 * @param {Object} md 輸入資料表model物件
 * @param {Object} v 輸入數據物件
 * @returns {Object} 回傳{v,col}，v為處置後之數據物件，col為會存入Blob之欄名，無則null
 */
function cvBytes(md, v) {

    //ks, 值為Buffer以外之位元組值或Blob之鍵
    let ks = Object.keys(v).filter((k) => isRaw(v[k]) || v[k] instanceof Blob)
    if (ks.length === 0) {
        return { v, col: null }
    }

    let attrs = get(md, 'rawAttributes', {})
    let tpOf = (k) => get(attrs, [k, 'type', 'key'])
    let cols = Object.keys(attrs).filter((k) => tpOf(k) !== 'VIRTUAL')
    let hasSetter = (k) => isfun(get(attrs, [k, 'set'])) || isfun(get(md, ['options', 'setterMethods', k]))
    let isBlobAt = (x, k) => x instanceof Blob && !(['JSON', 'JSONB'].includes(tpOf(k)) && isfun(x.toJSON))

    //無setter之欄所給之Blob, 於建立實例前判定: DATE、DATEONLY欄於建立實例時會換為無效日期, 並由moment輸出棄用警告至console
    let col = cols.find((k) => ks.includes(k) && !hasSetter(k) && isBlobAt(v[k], k))
    if (col !== undefined) {
        return { v, col }
    }

    //ds, 各欄存入之值; 值為undefined之欄視為未給而不傳入(R38); 建立實例拋錯(setter拋錯)者於寫入時亦同樣拋錯, 交由寫入回報
    let ds = null
    try {
        ds = md.build(Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined))).dataValues
    }
    catch (err) {
        return { v, col: null }
    }

    //col, 經setter存入Blob之欄
    col = cols.find((k) => isBlobAt(ds[k], k))
    if (col !== undefined) {
        return { v, col }
    }

    //raws, 原樣設入BLOB欄之位元組值; 所給之鍵為其他欄者不更動, 該欄自身亦存入該值
    let raws = cols.filter((k) => tpOf(k) === 'BLOB').map((k) => ds[k]).filter(isRaw)
    let isTo = (k) => [undefined, 'VIRTUAL', 'BLOB'].includes(tpOf(k)) && raws.includes(v[k])
    if (!ks.some(isTo)) {
        return { v, col: null }
    }
    let r = Object.create(Object.getPrototypeOf(v))
    for (let k of Object.keys(v)) {
        Object.defineProperty(r, k, { value: isTo(k) ? toBuffer(v[k]) : v[k], enumerable: true, writable: true, configurable: true })
    }
    return { v: r, col: null }
}


export default cvBytes
