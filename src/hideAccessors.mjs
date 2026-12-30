import { types } from 'util'


//於複本之各層物件遮蔽繼承之存取器(統一規格T15), 令其後之檢核與寫入皆不執行呼叫端之程式, 檢核所見即寫入之值
//本檔於w-orm系列各套件逐位元組相同, 改其一須各套件同步; 各套件之差異一律由選項給予


let isData = (d) => Object.hasOwn(d, 'value')


//findData, 自p起沿原型鏈取k之第一個資料屬性之值, 只看描述子而不執行存取器, 無者為undefined; 遇Proxy即停
export let findData = (p, k) => {
    for (; p !== null && !types.isProxy(p); p = Object.getPrototypeOf(p)) {
        let d = Object.getOwnPropertyDescriptor(p, k)
        if (d !== undefined && isData(d)) {
            return d.value
        }
    }
    return undefined
}


//getHidden, 原型proto以上須遮蔽之存取器: 可列舉者(wsemi之chkOrmData讀取之)、keys所列者, 與只於列遮蔽之keysRow所列者
//回傳[鍵, 值, 是否只於列]之陣列, 值為略過存取器後原型鏈上之第一個資料屬性(如Date之toJSON), 無者為undefined; 原型鏈上有Proxy而無從得知其後者為null
let getHidden = (proto, keys, keysRow) => {
    let hides = []
    let seen = new Set()
    for (let p = proto; p !== null; p = Object.getPrototypeOf(p)) {
        if (types.isProxy(p)) {
            return null
        }
        for (let k of Reflect.ownKeys(p)) {
            let d = Object.getOwnPropertyDescriptor(p, k)
            let bAll = d.enumerable || keys.has(k)
            if (!seen.has(k) && !isData(d) && (bAll || keysRow.has(k))) {
                hides.push([k, findData(p, k), !bAll])
            }
            seen.add(k)
        }
    }
    return hides
}


//KINDS, 其後之處理以instanceof或建構函數辨認之內建型別
let KINDS = [[types.isDate, Date], [types.isMap, Map], [types.isSet, Set], [types.isArrayBuffer, ArrayBuffer], [types.isSharedArrayBuffer, SharedArrayBuffer]]


//getViewName, 取型別陣列之類別名稱(由內部槽, 他領域者亦同), DataView為undefined
let getViewName = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), Symbol.toStringTag).get


//classOf, 內建值之本領域同類建構函數, 不屬KINDS、型別陣列與DataView者為undefined
let classOf = (v) => {
    return ArrayBuffer.isView(v) ? globalThis[getViewName.call(v) ?? 'DataView'] : KINDS.find(([fit]) => fit(v))?.[1]
}


//isForeign, 內建值v是否來自他領域(如vm、jest), 即原型鏈上沒有本領域之同類C之原型; Buffer於各領域為同一類別, 不計
let isForeign = (v, C) => {
    return !(v instanceof C) && !Buffer.isBuffer(v)
}


//hideAccessors, 就地遮蔽複本rows之各層並回傳rows: 以自有不可列舉之資料屬性遮蔽, 不改變自有可列舉之欄位; 原型只於下列兩者改換:
//  原型鏈上有Proxy者, 無從遮蔽, 改為本領域同類之原型(陣列、Map、Set、Date、位元組值), 其餘為Object.prototype
//  他領域之內建值(陣列與一般物件除外), 改為本領域同類之原型, 令其結果與本領域者相同
//原型恰為Date.prototype者不遮蔽: 其時刻以內部槽讀取, 而作為主鍵者不得帶自有屬性
//opt.keys, 複製之後會自原型鏈讀取之鍵, 依各套件之序列化或驅動而異, 各層皆遮蔽
//opt.keysRow, 只於列(rows之元素)讀取之鍵, 巢狀值不遮蔽; 給予者rows須為陣列
//opt.origins, 仍為呼叫端之原物件而未複製者之WeakSet, 不得改動, 亦不走訪
//opt.isForeign, (v, C)=>是否改為本領域同類C之原型, 預設如上; 已排除原型鏈上有Proxy者
let hideAccessors = (rows, opt = {}) => {
    let keys = new Set(opt.keys)
    let keysRow = new Set(opt.keysRow)
    let origins = opt.origins ?? new WeakSet()
    let isOther = opt.isForeign ?? isForeign
    let tops = new Set(keysRow.size > 0 ? rows : [])

    //hiddenOf, 同一原型只整理一次
    let memo = new Map()
    let hiddenOf = (proto) => {
        if (!memo.has(proto)) {
            memo.set(proto, proto === Date.prototype ? [] : getHidden(proto, keys, keysRow))
        }
        return memo.get(proto)
    }

    let seen = new Set()
    let stack = [rows]
    while (stack.length > 0) {
        let v = stack.pop()
        if (v === null || typeof v !== 'object' || seen.has(v) || origins.has(v)) {
            continue
        }
        seen.add(v)

        //先排除原型鏈上有Proxy者才用instanceof, 不執行其陷阱
        let C = classOf(v)
        let hides = hiddenOf(Object.getPrototypeOf(v))
        if (hides === null || (C !== undefined && isOther(v, C))) {
            let proto = (Array.isArray(v) ? Array : C ?? Object).prototype
            Object.setPrototypeOf(v, proto)
            hides = hiddenOf(proto)
        }

        //位元組值沒有須走訪之成員
        if (ArrayBuffer.isView(v)) {
            continue
        }

        for (let [k, value, bRow] of hides) {
            if (!Object.hasOwn(v, k) && (!bRow || tops.has(v))) {
                Object.defineProperty(v, k, { __proto__: null, value, writable: true, enumerable: false, configurable: true }) //描述子無原型, 不受Object.prototype上之get、set影響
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


export default hideAccessors
