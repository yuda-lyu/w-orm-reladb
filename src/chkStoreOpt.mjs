import isestr from 'wsemi/src/isestr.mjs'
import chkOrmStr from 'wsemi/src/chkOrmStr.mjs'
import chkReadable from 'wsemi/src/chkReadable.mjs'


//決定儲存位置之設定(統一規格T14): 建構之opt本身, 與opt.url、opt.db、opt.cl. 給了而無效者拒絕, 不改用預設, 否則資料寫進沒有人指定之位置而沒有任何提示;
//undefined、null為未給, 取預設. 皆於建構時同步拋錯, 先於建立任何檔案、資料夾與開啟資料庫; 訊息為固定詞彙, 不回顯輸入值


//reBuiltin, 內建型別之標籤
let reBuiltin = /^\[object (\w*Array|\w*ArrayBuffer|DataView|(Weak)?(Map|Set)|String|Number|Boolean|Symbol|BigInt|Date|RegExp|Error|Promise|Arguments|URL(SearchParams)?)\]$/


//isObj, 是否為物件: 類別實例、無原型物件、模組命名空間(import * as opt)與自訂標籤之物件皆是, 故不用wsemi之isobj(只收標籤為[object Object]者);
//null亦回true(未給). 標籤讀取拋錯者不在此判定, 由其後各鍵之讀取決定
let isObj = (v) => {
    if (typeof v !== 'object') {
        return false
    }
    try {
        return !reBuiltin.test(Object.prototype.toString.call(v))
    }
    catch (err) {
        return true
    }
}


//fail, 拒絕v: 不可讀者(已撤銷之Proxy等)為must be a readable value, 其餘為want
let fail = (name, v, want) => {
    throw new Error(`invalid ${name}: ${chkReadable(v) === '' ? want : 'must be a readable value'}`)
}


//chkOpt, 檢核opt本身, 先於讀取其任何鍵
export let chkOpt = (opt) => {
    if (!isObj(opt)) {
        fail('opt', opt, 'must be an object')
    }
}


//chkPath, 檢核組成路徑之名稱, 回傳null(合格)或固定原因字串: 任一段以點結尾者, Windows去除該點而與另一名稱落到同一處; 段落為.或..者為有效路徑;
//以/與\分段, 開頭之磁碟代號不計(C:./k之第一段為.), 不隨平台改變
let chkPath = (v) => {
    let isBad = v.split(/^[a-z]:|[\\/]/i).some((s) => s.endsWith('.') && s !== '.' && s !== '..')
    return isBad ? 'must not end with a dot' : null
}


//getLoc, 由已讀得之值v取opt.<key>之儲存位置名稱, 未給者為def
//含孤立代理字元者拒絕: 經檔案系統UTF-8化後被改寫為U+FFFD, 不同名稱將落到同一位置; 名稱不檢NUL
//chk為名稱之檢核函數, 回傳null(合格)或固定原因字串, 預設chkPath; 名稱不組成路徑者由呼叫端給自己之檢核
export let getLoc = (key, v, def, chk = chkPath) => {
    if (v === undefined || v === null) {
        return def
    }
    if (!isestr(v)) {
        fail(`opt.${key}`, v, 'must be a non-empty string')
    }
    let r = chkOrmStr(v, { nul: false }) ?? chk(v)
    if (r !== null) {
        throw new Error(`invalid opt.${key}: ${r}`)
    }
    return v
}
