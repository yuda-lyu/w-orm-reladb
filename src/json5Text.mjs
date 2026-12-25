import JSON5 from 'json5'
import cvJsStr from 'wsemi/src/cvJsStr.mjs'


//寫入模型檔(json)之外來文字之序列化出口(rulebook R29): 表名、欄名等來自呼叫端(tabs)之文字是資料, 不可信也不保證只含英數;
//json模型檔先建物件再經本檔序列化, 不以字串拼接或權杖取代組出外來文字(genModelsByTabs.mjs有守門測試)
//
//字串字面值之跳脫規則(含須跳脫之字元範圍與寫法)之擁有者為wsemi之cvJsStr(js模型檔之表名與欄名亦經wsemi之cvJsStr、cvJsKey), 本檔不自備;
//本檔只決定[JSON5.stringify輸出中, 哪些字元須再問cvJsStr](RE_ASK), 是否跳脫與跳脫寫法皆由cvJsStr導出: 字元c之寫法 = cvJsStr(c).slice(1, -1), 不須跳脫者得原字元
//註: 本檔之正則一律以\u{XXXX}(帶u旗標)與\xHH表示, 不用\uXXXX(編輯工具會於寫入時解碼為字元本身)


//RE_ASK, JSON5.stringify輸出中, 換行(結構)與可見之ASCII以外之全部字元; 不自列須跳脫之範圍, 使wsemi之範圍改變時隨之改變(JSON5自行跳脫引號、反斜線、C0控制字元與U+2028、U+2029, 其寫法皆為可見之ASCII);
//帶u旗標時成對之代理字元為單一碼點, cvJsStr原樣交還
// eslint-disable-next-line no-control-regex
const RE_ASK = /[^\n\x20-\x7e]/gu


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
    return t.replace(RE_ASK, (c) => cvJsStr(c).slice(1, -1))
}


export default json5Text
