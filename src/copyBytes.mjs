import { types } from 'util'
import cloneData from 'wsemi/src/cloneData.mjs'


//位元組值(ArrayBuffer、SharedArrayBuffer、型別陣列含Buffer、DataView)之判定與複製(統一規格T15). 本檔於w-orm系列各套件逐位元組相同, 改其一須各套件同步
//一律以內建之方法與存取器讀取(載入時取得), 不讀v.buffer、v.byteLength等: 物件可自帶同名之屬性


//readTypedArray, readDataView, 對不能讀取內容者拋錯之內建函數: 緩衝區已分離, 或縮小至容不下該檢視者; 長度為0而可讀者不拋錯
//  型別陣列不用length與byteLength: 不能讀取者亦回0, 與長度為0者無從分辨
let readTypedArray = Object.getPrototypeOf(Uint8Array.prototype).keys
let readDataView = Object.getOwnPropertyDescriptor(DataView.prototype, 'byteLength').get


//isBytes, 是否為位元組值: 以內部槽判定, 他領域(如vm、jest)者亦同
let isBytes = (v) => {
    return ArrayBuffer.isView(v) || types.isAnyArrayBuffer(v)
}


//isUnreadable, 位元組值v之內容是否不能讀取
export let isUnreadable = (v) => {
    try {
        if (types.isTypedArray(v)) {
            readTypedArray.call(v)
        }
        else if (types.isDataView(v)) {
            readDataView.call(v)
        }
        else {
            new Uint8Array(v) // eslint-disable-line no-new
        }
        return false
    }
    catch (err) {
        return true
    }
}


//copyBytes, 位元組值以wsemi之cloneData複製為獨立之一份, 其餘回傳undefined
//不能讀取者拋錯而整批拒絕: cloneData將其複製為長度0或原樣交回, 會存成空值而沒有提示, 或於寫入時才以原例外失敗
let copyBytes = (v) => {
    if (!isBytes(v)) {
        return undefined
    }
    if (isUnreadable(v)) {
        throw new Error('unreadable bytes')
    }
    return cloneData(v)
}


export default copyBytes
