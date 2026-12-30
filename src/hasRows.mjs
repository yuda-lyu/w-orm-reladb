import { types } from 'util'


//是否為一列, 資料內是否有列, 與內建型別之判定(統一規格T15). 本檔於w-orm系列各套件逐位元組相同, 改其一須各套件同步


//getTag, 取型別標籤(Symbol.toStringTag), 讀取而拋錯者不攔截: 為不可讀之值, 不得當成一列或無數據
let getTag = (v) => {
    return Object.prototype.toString.call(v)
}


//hasSlot, 是否有內建型別之內部槽, 來自他領域(如vm、jest)者亦同
let hasSlot = (v) => {
    return types.isDate(v) || types.isMap(v) || types.isSet(v) || types.isRegExp(v) || types.isNativeError(v) ||
        types.isBoxedPrimitive(v) || ArrayBuffer.isView(v) || types.isAnyArrayBuffer(v) || types.isPromise(v) ||
        types.isWeakMap(v) || types.isWeakSet(v) || types.isArgumentsObject(v)
}


//getValue, 取物件o自己之k之值, 只看描述子而不執行存取器, 不是資料屬性者為undefined
let getValue = (o, k) => {
    return Object.getOwnPropertyDescriptor(o, k)?.value
}


//isGlobalClass, 類別C是否為執行環境以其名稱提供之全域類別(如Blob、URL、DOMException), 不逐一列名: 執行環境所給者皆不可列舉, 使用端自行加於globalThis者可列舉;
//只讀取與C同名之一鍵, 不走訪globalThis: 其部分成員於讀取時才載入模組或印出警告
let isGlobalClass = (C) => {
    let name = getValue(C, 'name')
    return typeof name === 'string' && Object.getOwnPropertyDescriptor(globalThis, name)?.enumerable === false && globalThis[name] === C
}


//isNative, 函數C是否由引擎實作
let isNative = (C) => {
    return Function.prototype.toString.call(C).endsWith('{ [native code] }')
}


//isBuiltinClass, 函數C是否為內建類別, 同一函數只判定一次; EventTarget為供繼承之基底類別, 使用端以其為上層之類別實例仍為一般之類別實例, 不計
let memo = new WeakMap()
let isBuiltinClass = (C) => {
    if (!memo.has(C)) {
        memo.set(C, C !== EventTarget && (isNative(C) || isGlobalClass(C)))
    }
    return memo.get(C)
}


//getProto, 取v之原型, 取得時拋錯(Proxy之陷阱)者視同沒有, 不以原型判定
let getProto = (v) => {
    try {
        return Object.getPrototypeOf(v)
    }
    catch (err) {
        return null
    }
}


//hasBuiltinProto, 原型鏈上是否有內建類別之原型, 供沒有內部槽判定函數可用者(如Blob、URL)使用; 遇Proxy即停
//最上層(Object.prototype, 含他領域者)不計
let hasBuiltinProto = (v) => {
    for (let p = getProto(v); p !== null && p !== Object.prototype && !types.isProxy(p); p = Object.getPrototypeOf(p)) {
        let C = getValue(p, 'constructor')
        if (typeof C === 'function' && !types.isProxy(C) && isBuiltinClass(C) && getValue(C, 'prototype') === p && Object.getPrototypeOf(p) !== null) {
            return true
        }
    }
    return false
}


//isBuiltin, 是否為內建型別之物件或其子類別之實例, 不看可偽造之Symbol.toStringTag; 陣列由呼叫端先以Array.isArray判定, 不以本函數為準
export let isBuiltin = (v) => {
    return hasSlot(v) || hasBuiltinProto(v)
}


//isRow, 是否為一列: 一般物件、類別實例與無原型物件; 是否為陣列只看Array.isArray; 不可讀者拋錯
//有自有可列舉字串鍵者不讀其標籤, 不執行原型上之標籤存取器; 沒有者, 標籤為[object Object]才是一列
export let isRow = (v) => {
    if (v === null || typeof v !== 'object' || Array.isArray(v) || isBuiltin(v)) {
        return false
    }
    return Object.keys(v).length > 0 || getTag(v) === '[object Object]'
}


//isBlank, 不是一列之值v是否為無數據: undefined、null、空字串、NaN與空陣列
let isBlank = (v) => {
    return v === undefined || v === null || v === '' || Number.isNaN(v) || (Array.isArray(v) && v.length === 0)
}


//hasRows, 寫入入口之data是否有列: 至少一個欄位之一列, 或有內容之陣列
//唯一元素為沒有欄位之物件者([{}])為一列沒有主鍵之資料, 不是無數據;
//{}(非陣列)、[]、[null]、['']、[NaN]、[[]]與非物件者為無數據; 不可讀者回false而不拋錯, 由呼叫端另以可讀性檢核區分
let hasRows = (data) => {
    try {
        if (!Array.isArray(data)) {
            return isRow(data) && Object.keys(data).length > 0
        }
        getTag(data) //不可讀者於此拋錯, 不看其值
        if (data.length !== 1) {
            return data.length > 0
        }
        let v = data[0]
        return isRow(v) || !isBlank(v)
    }
    catch (err) {
        return false
    }
}


export default hasRows
