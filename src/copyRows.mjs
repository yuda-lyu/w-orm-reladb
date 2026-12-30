import map from 'lodash-es/map.js'
import isObject from 'lodash-es/isObject.js'
import cloneDeepWith from 'lodash-es/cloneDeepWith.js'
import copyBytes from './copyBytes.mjs'
import { isRow } from './hasRows.mjs'
import hideAccessors from './hideAccessors.mjs'


//本檔於w-orm-reladb與w-orm-mdb逐字相同, 改其一須同步另一者


//KEYS_READ, 複製之後會自原型鏈讀取之鍵(主鍵另由呼叫端給予): 型別標籤, 與轉為文字、JSON、日期時所讀者
const KEYS_READ = ['constructor', 'toJSON', 'toISOString', 'valueOf', 'toString', Symbol.toPrimitive, Symbol.toStringTag]


//cloneRow, 深層複製一列數據, 恆得新物件; 以同一原型另建一列再逐欄定義(同改前), 只有位元組值改用共用之copyBytes
//值為物件之各欄一次複製, 令同一列內之共用參照仍為共用; 其餘之值無須複製, 不交lodash(大批資料時為主要耗時)
//origins, 記入所走訪之各個原物件, 供辨認結果內何者未複製而仍為原物件
let cloneRow = (v, origins) => {
    let src = { ...v }
    delete src[Symbol.toStringTag]
    let ks = Reflect.ownKeys(src)
    let r = Object.create(Object.getPrototypeOf(v) ?? Object.prototype)
    let ksObj = ks.filter((k) => isObject(src[k]))
    if (ksObj.length > 0) {
        let vs = cloneDeepWith([ksObj.map((k) => src[k])], (x) => {
            if (x !== null && typeof x === 'object') {
                origins.add(x)
            }
            return x === v ? r : copyBytes(x)
        })[0]
        ksObj.forEach((k, i) => {
            src[k] = vs[i]
        })
    }
    ks.forEach((k) => Object.defineProperty(r, k, { value: src[k], writable: true, enumerable: true, configurable: true }))
    return r
}


//copyRows, 陣列者為陣列, 其餘為單一值; 不是一列之元素為原物件, 惟位元組值仍複製, 不能讀取者整批拒絕
function copyRows(data, pk) {
    let origins = new WeakSet()
    let rows = []
    let copy = (v) => {
        if (!isRow(v)) {
            return copyBytes(v) ?? v
        }
        let r = cloneRow(v, origins)
        rows.push(r)
        return r
    }
    let rs = Array.isArray(data) ? map(data, copy) : copy(data)
    hideAccessors(rows, { keys: [pk, ...KEYS_READ], origins })
    return rs
}


export let chkRows = (data) => {
    let k = Array.isArray(data) ? data.findIndex((v) => !isRow(v)) : -1
    return k < 0 ? null : `invalid data[${k}]: must be an object`
}


export default copyRows
