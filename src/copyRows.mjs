import { types } from 'util'
import map from 'lodash-es/map.js'
import cloneDeepWith from 'lodash-es/cloneDeepWith.js'
import cloneData from 'wsemi/src/cloneData.mjs'
import { isRow } from './hasRows.mjs'


//本檔於w-orm-reladb與w-orm-mdb逐字相同, 改其一須同步另一者


//copyBytes, 位元組值(以內部槽判定, 來自他領域者亦同)以wsemi之cloneData複製, 其餘回傳undefined, 由cloneDeepWith處理
//緩衝區已分離(內容已轉移至他處)者拋錯而整批拒絕: cloneData將其複製為長度0, 會存成空值而沒有提示
let copyBytes = (v) => {
    let isView = ArrayBuffer.isView(v)
    if (!isView && !types.isAnyArrayBuffer(v)) {
        return undefined
    }
    new Uint8Array(isView ? v.buffer : v) // eslint-disable-line no-new
    return cloneData(v)
}


//cloneValue, 深層複製一值, 位元組值之內容亦為獨立之複本; 不只用cloneDeep: 其不複製BigInt64Array、SharedArrayBuffer等, 打包後之dist內另以slice複製Buffer而與原值共用記憶體
//以[v]複製後取[0]: 函數、Error等無法複製者, 於頂層得空物件而於陣列內保留原值, 須保留原值才能由其後之檢核認出其不是列
//origins, 記入所走訪之各個原物件, 供辨認結果內何者未複製而仍為原物件; self與copy, 走訪遇self者(列內指向該列自己)改用copy
let cloneValue = (v, origins, self, copy) => {
    return cloneDeepWith([v], (x) => {
        if (x !== null && typeof x === 'object') {
            origins.add(x)
        }
        return copy !== undefined && x === self ? copy : copyBytes(x)
    })[0]
}


/**
 * 深層複製一列數據，為列者恆得新物件，位元組值之內容亦為獨立之複本
 *
 * 註: 以同一原型另建一列再逐欄定義，不直接複製：lodash以賦值設各欄，原型上有同名setter者會呼叫該setter而複本少了該欄，只有getter或唯讀者拋錯；
 * 帶自訂標籤者(Symbol.toStringTag)lodash不複製而原樣交回，故自有之標籤不帶入複本；沒有原型者之複本為一般物件(同lodash)；各欄一次複製，令同一列內之共用參照仍為共用
 *
 * @ignore
 * @param {*} v 輸入一列數據
 * @param {WeakSet} [origins] 輸入供記入所走訪之各個原物件之集合
 * @returns {*} 回傳複本，不是列者為其值之深層複本
 */
export let cloneRow = (v, origins = new WeakSet()) => {
    if (!isRow(v)) {
        return cloneValue(v, origins)
    }
    let src = { ...v }
    delete src[Symbol.toStringTag]
    let ks = Reflect.ownKeys(src)
    let r = Object.create(Object.getPrototypeOf(v) ?? Object.prototype)
    let vs = cloneValue(ks.map((k) => src[k]), origins, v, r)
    ks.forEach((k, i) => Object.defineProperty(r, k, { value: vs[i], writable: true, enumerable: true, configurable: true }))
    return r
}


//KEYS_READ, 複製之後會自原型鏈讀取之鍵(主鍵另由呼叫端給予): 型別標籤, 與轉為文字、JSON、日期時所讀者
const KEYS_READ = ['constructor', 'toJSON', 'toISOString', 'valueOf', 'toString', Symbol.toPrimitive, Symbol.toStringTag]


let isData = (d) => Object.hasOwn(d, 'value')


//findData, 自p起沿原型鏈取k鍵之第一個資料屬性之值, 只看描述子而不執行存取器, 無者為undefined
let findData = (p, k) => {
    for (; p !== null; p = Object.getPrototypeOf(p)) {
        let d = Object.getOwnPropertyDescriptor(p, k)
        if (d !== undefined && isData(d)) {
            return d.value
        }
    }
    return undefined
}


//getHidden, 原型鏈上須遮蔽之存取器, 回傳[鍵, 值]之陣列: 可列舉者(chkOrmData讀取之)與ks所列者;
//值為略過存取器後, 原型鏈上之第一個資料屬性(如Date之toJSON), 無者為undefined; 原型鏈上有Proxy者無從遮蔽, 回傳null
let getHidden = (proto, ks) => {
    let r = []
    let seen = new Set()
    for (let p = proto; p !== null; p = Object.getPrototypeOf(p)) {
        if (types.isProxy(p)) {
            return null
        }
        for (let k of Reflect.ownKeys(p)) {
            let d = Object.getOwnPropertyDescriptor(p, k)
            if (!seen.has(k) && !isData(d) && (d.enumerable || ks.has(k))) {
                r.push([k, findData(p, k)])
            }
            seen.add(k)
        }
    }
    return r
}


//KINDS, 其後以instanceof或原型鏈辨認之內建型別
const KINDS = [[types.isDate, Date], [types.isMap, Map], [types.isSet, Set], [types.isArrayBuffer, ArrayBuffer], [types.isSharedArrayBuffer, SharedArrayBuffer]]


//toLocal, 複本內來自他領域(如vm、jest)之內建值, 原型改為本領域之同類, 令其結果與本領域者相同
let toLocal = (v) => {
    let kind = KINDS.find(([fit, C]) => fit(v) && !(v instanceof C))
    if (kind !== undefined) {
        Object.setPrototypeOf(v, kind[1].prototype)
    }
}


//hideAccessors, 於複本之各層物件遮蔽繼承之存取器, 令其後之檢核與寫入皆不執行呼叫端之程式, 檢核所見即寫入之值
//以自有不可列舉之資料屬性遮蔽, 不改變自有可列舉之欄位與原型; 惟一般物件之原型鏈上有Proxy者, 原型改為Object.prototype
//origins內者仍為呼叫端之原物件, 不得改動
let hideAccessors = (rows, pk, origins) => {
    let ks = new Set([pk, ...KEYS_READ])
    let memo = new Map()
    let seen = new Set()
    let stack = [rows]
    while (stack.length > 0) {
        let v = stack.pop()
        if (v === null || typeof v !== 'object' || seen.has(v) || ArrayBuffer.isView(v) || origins.has(v)) {
            continue
        }
        seen.add(v)
        toLocal(v)
        let proto = Object.getPrototypeOf(v)
        if (!memo.has(proto)) {
            memo.set(proto, getHidden(proto, ks))
        }
        let hidden = memo.get(proto)
        if (hidden === null && !Array.isArray(v) && !types.isMap(v) && !types.isSet(v) && !types.isDate(v)) {
            Object.setPrototypeOf(v, Object.prototype)
        }
        for (let [k, value] of hidden ?? []) {
            if (!Object.hasOwn(v, k)) {
                Object.defineProperty(v, k, { value, writable: true, configurable: true }) //未給enumerable即為不可列舉
            }
        }

        //Map之鍵不複製, 仍為呼叫端之物件, 故只走訪其值
        if (types.isMap(v)) {
            Map.prototype.forEach.call(v, (e) => stack.push(e))
        }
        if (types.isSet(v)) {
            Set.prototype.forEach.call(v, (e) => stack.push(e))
        }
        for (let k of Object.keys(v)) {
            stack.push(v[k])
        }
    }
    return rows
}


/**
 * 複製寫入入口之數據，其後之檢核、主鍵判定、比對、寫入與事件皆只讀複本
 *
 * 註: 陣列者逐列各自複製，令同一物件於一批內出現多次者各為獨立之列，補主鍵時互不影響，各處之位元組值亦各為獨立之複本
 * 註: 讀取成員而拋錯者、緩衝區已分離者不攔截，由呼叫端轉為其既有之錯誤
 *
 * @ignore
 * @param {*} data 輸入呼叫端所給之數據
 * @param {String} pk 輸入主鍵欄位名
 * @returns {*} 回傳複本，陣列者為陣列，其餘為單一值
 */
function copyRows(data, pk) {
    let origins = new WeakSet()
    let clone = (v) => cloneRow(v, origins)
    return hideAccessors(Array.isArray(data) ? map(data, clone) : clone(data), pk, origins)
}


/**
 * 檢核整批之各元素皆為一列
 *
 * @ignore
 * @param {*} data 輸入數據，不是陣列者為單一列而不檢
 * @returns {String|null} 回傳索引最小者之訊息，皆為列者為null
 */
export let chkRows = (data) => {
    let k = Array.isArray(data) ? data.findIndex((v) => !isRow(v)) : -1
    return k < 0 ? null : `invalid data[${k}]: must be an object`
}


export default copyRows
