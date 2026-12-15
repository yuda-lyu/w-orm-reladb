import JSON5 from 'json5'
import cvJsStr from 'wsemi/src/cvJsStr.mjs'


//寫入模型檔(json)之外來文字之序列化出口(rulebook R29): 表名、欄名等來自呼叫端(tabs)之文字是資料, 不可信也不保證只含英數;
//json模型檔先建物件再經本檔序列化, 不以字串拼接或權杖取代組出外來文字(genModelsByTabs.mjs有守門測試)
//
//字串字面值之跳脫規則(含須跳脫之字元範圍與寫法)之擁有者為wsemi之cvJsStr(js模型檔之表名與欄名亦經wsemi之cvJsStr、cvJsKey), 本檔不自備;
//本檔只決定[JSON5.stringify輸出中, 哪些字元仍原樣保留而須再跳脫](RE_RAW), 其跳脫寫法由cvJsStr導出: 單一碼元c之跳脫 = cvJsStr(c).slice(1, -1)
//註: 本檔之正則一律以\u{XXXX}(帶u旗標)與\xHH表示, 不用\uXXXX(編輯工具會於寫入時解碼為字元本身)


//RE_RAW, JSON5.stringify輸出中仍原樣保留而須跳脫之字元(JSON5自行跳脫引號、反斜線、C0控制字元與U+2028、U+2029; DEL、C1、雙向控制字元與孤立代理字元則原樣輸出);
//帶u旗標時成對之代理字元為單一碼點, 不會被此範圍命中; 範圍須與cvJsStr之須跳脫範圍一致(有測試逐碼元核對: 輸出內無cvJsStr須跳脫而原樣殘留之字元)
const RE_RAW = /[\x7f-\x9f\u{200e}\u{200f}\u{202a}-\u{202e}\u{2066}-\u{2069}\u{d800}-\u{dfff}]/gu


/**
 * 物件轉為json5文字(縮排4格): 以JSON5.stringify序列化, 其後把仍原樣保留之DEL、C1、雙向控制字元與孤立代理字元改為跳脫寫法(由wsemi之cvJsStr導出),
 * 使檔內無孤立代理字元(寫成utf8時會被改寫為U+FFFD)、無使原始碼顯示與實際內容不同之字元; 此範圍之字元只可能位於字串字面值內(識別字鍵不含之), 故逐字取代安全
 *
 * @ignore
 * @param {Object} obj 輸入待序列化之物件(內含之文字為外來資料, 以物件之值與鍵序列化, 不經字串拼接)
 * @returns {String} 回傳json5文字
 */
function json5Text(obj) {
    let t = JSON5.stringify(obj, null, 4)
    return t.replace(RE_RAW, (c) => cvJsStr(c).slice(1, -1))
}


export default json5Text
