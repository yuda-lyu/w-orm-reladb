import { types } from 'util'
import iser from 'wsemi/src/iser.mjs'


//getTag, 取型別標籤(Symbol.toStringTag), 讀取而拋錯者不攔截: 為不可讀之值, 不得當成一列或無數據
let getTag = (v) => {
    return Object.prototype.toString.call(v)
}


//isBuiltin, 是否為內建型別之物件: 以內部槽判定, 不看可偽造之Symbol.toStringTag
let isBuiltin = (v) => {
    return types.isDate(v) || types.isMap(v) || types.isSet(v) || types.isRegExp(v) || types.isNativeError(v) ||
        types.isBoxedPrimitive(v) || ArrayBuffer.isView(v) || types.isAnyArrayBuffer(v) || types.isPromise(v) ||
        types.isWeakMap(v) || types.isWeakSet(v) || types.isArgumentsObject(v)
}


//isRow, 是否為一列(帳本R-ROWSHAPE-01): 一般物件、類別實例與無原型物件; 是否為陣列只看Array.isArray;
//自訂標籤(Symbol.toStringTag)之物件須有自有可列舉字串鍵才是一列, 以免URL、Blob等沒有欄位之內建物件存成空列; 不可讀者拋錯
//有自有可列舉字串鍵者不讀其標籤, 不執行原型上之標籤存取器
export let isRow = (v) => {
    if (v === null || typeof v !== 'object' || Array.isArray(v) || isBuiltin(v)) {
        return false
    }
    return Object.keys(v).length > 0 || getTag(v) === '[object Object]'
}


//hasRows, 寫入入口之data是否有列(帳本R-EMPTYROW-01): 至少一個欄位之一列, 或有內容之陣列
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
        return isRow(v) || !iser(v)
    }
    catch (err) {
        return false
    }
}


export default hasRows
