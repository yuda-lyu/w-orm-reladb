import cloneDeepWith from 'lodash-es/cloneDeepWith.js'
import isObject from 'lodash-es/isObject.js'
import { isBytes } from './cvBytes.mjs'


//copyBuf, 複製ArrayBuffer或SharedArrayBuffer之一段為同種類者; 不用slice: 長度0之SharedArrayBuffer會拋錯(V8)
let copyBuf = (ab, offset = 0, len = ab.byteLength) => {
    let r = ab instanceof SharedArrayBuffer ? new SharedArrayBuffer(len) : new ArrayBuffer(len)
    new Uint8Array(r).set(new Uint8Array(ab, offset, len))
    return r
}


//copyBytes, 複製位元組值所指之範圍, 不與原值共用記憶體
let copyBytes = (v) => {
    if (Buffer.isBuffer(v)) {
        return Buffer.from(v)
    }
    if (ArrayBuffer.isView(v)) {
        return new v.constructor(copyBuf(v.buffer, v.byteOffset, v.byteLength))
    }
    return copyBuf(v)
}


/**
 * 深層複製數據，位元組值(Buffer、型別陣列、DataView、ArrayBuffer、SharedArrayBuffer)之內容亦為獨立之複本(R39)
 *
 * 註: lodash之cloneDeep對位元組值不足以脫勾：BigInt64Array、BigUint64Array、Float16Array、SharedArrayBuffer原樣交回；
 * Buffer於打包後之dist以buffer.slice()複製，與原值共用記憶體，呼叫端於呼叫後改動原Buffer者，存入者即為改動後之內容(直接使用src時則不共用，故只測src看不出)
 * 註: 其餘同cloneDeep：Blob、函數、帶自訂標籤之物件等不複製者原樣交回
 *
 * @ignore
 * @param {*} data 輸入數據
 * @returns {*} 回傳複本
 */
function cloneData(data) {
    return cloneDeepWith(data, (v) => (isBytes(v) ? copyBytes(v) : undefined))
}


/**
 * 深層複製一列數據，為物件者恆得新物件
 *
 * 註: 一般物件以其自有可列舉欄位另建一列再換回原型，不直接複製：lodash以賦值設各欄，原型上有同名setter者會呼叫該setter而複本少了該欄(補入之主鍵即為此)；
 * lodash不複製而原樣交回者(帶自訂標籤，即類別以原型之Symbol.toStringTag所定)同此處置
 *
 * @ignore
 * @param {*} v 輸入一列數據
 * @returns {*} 回傳複本，非物件者原樣回傳
 */
function cloneRow(v) {
    if (!isObject(v)) {
        return v
    }

    //c, 內建種類(Date、Map、陣列等)之複本
    let c = Object.prototype.toString.call(v) === '[object Object]' ? v : cloneData([v])[0]

    return c === v ? Object.setPrototypeOf(cloneData({ ...v }), Object.getPrototypeOf(v)) : c
}


export default cloneData
export { cloneRow }
