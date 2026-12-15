import JSON5 from 'json5'
import isstr from 'wsemi/src/isstr.mjs'


//寫入模型檔(js與json)之外來文字之單一出口(rulebook R29): 表名、欄名等來自呼叫端(tabs)之文字是資料, 不可信也不保證只含英數;
//寫入模型檔之每一段外來文字一律經本檔函數轉為字串字面值, 其內容永遠只是字串, 不會成為程式碼; genModelsByTabs.mjs內不得以字串拼接或權杖取代組出外來文字(有守門測試)
//
//跳脫規則同w-auto-sequelize(src/js-str.js)之jsStr: 反斜線、所用之引號、控制字元(C0含NUL與換行、DEL、C1)、行分隔與段分隔(U+2028、U+2029)、雙向控制字元
//(U+200E、U+200F、U+202A~U+202E、U+2066~U+2069, 使原始碼顯示與實際內容不同)與單獨之代理字元(成對者原樣保留); 不含上列字元之文字(英數、底線、空白、中文)原樣置於引號內
//註: 兩套件共用同一規則, 為可提wsemi之候選(wsemi目前無等價函數, 本套件不深層匯入他套件之內部檔, 故於此自備單一檔案出口)
//註: 本檔之正則一律以\u{XXXX}(帶u旗標)與\xHH表示, 不用\uXXXX(編輯工具會於寫入時解碼為字元本身)


//RE_ESC, 需跳脫之字元(逐字元判斷, 無g旗標故不帶狀態)
// eslint-disable-next-line no-control-regex
const RE_ESC = /[\\\x00-\x1f\x7f-\x9f\u{200e}\u{200f}\u{2028}\u{2029}\u{202a}-\u{202e}\u{2066}-\u{2069}]/u

//RE_RAW, JSON5.stringify輸出中仍原樣保留而須跳脫之字元(JSON5自行跳脫引號、反斜線、C0控制字元與U+2028、U+2029; DEL、C1、雙向控制字元與孤立代理則原樣輸出); 帶u旗標時成對之代理字元為單一碼點, 不會被此範圍命中
const RE_RAW = /[\x7f-\x9f\u{200e}\u{200f}\u{202a}-\u{202e}\u{2066}-\u{2069}\u{d800}-\u{dfff}]/gu

//NAMED, 有簡寫之跳脫(其餘一律\xHH或\uHHHH; NUL不用\0, 以免其後接數字時成為八進位跳脫)
const NAMED = Object.freeze({ '\b': '\\b', '\t': '\\t', '\n': '\\n', '\v': '\\v', '\f': '\\f', '\r': '\\r', '\\': '\\\\' })


//hex, 轉為固定位數之小寫十六進位
function hex(n, len) {
    return n.toString(16).padStart(len, '0')
}


//esc, 單一碼元之跳脫(RE_ESC已判定須跳脫者與孤立代理): 有簡寫者用簡寫, 其餘<=0xff為\xHH, 以上為\uHHHH
function esc(c) {
    let n = c.charCodeAt(0)
    if (Object.prototype.hasOwnProperty.call(NAMED, c)) {
        return NAMED[c]
    }
    return n <= 0xff ? `\\x${hex(n, 2)}` : `\\u${hex(n, 4)}`
}


/**
 * 文字轉為js字串字面值(含起訖引號)
 *
 * @ignore
 * @param {String} v 輸入文字字串(非字串者拋錯, 呼叫端保證傳入字串)
 * @param {String} [quote='\''] 輸入引號字元, '\''或'"'，其餘值視為'\''
 * @returns {String} 回傳字串字面值
 */
function jsStr(v, quote) {
    if (!isstr(v)) {
        throw new TypeError('jsStr: input must be a string')
    }
    let q = quote === '"' ? '"' : '\''
    let out = ''
    for (let i = 0; i < v.length; i++) {
        let c = v[i]
        let n = v.charCodeAt(i)
        if (c === q) {
            out += `\\${q}`
        }
        else if (n >= 0xd800 && n <= 0xdbff) {
            //高代理字元: 其後接低代理字元者成對保留, 否則單獨者跳脫
            let m = i + 1 < v.length ? v.charCodeAt(i + 1) : 0
            if (m >= 0xdc00 && m <= 0xdfff) {
                out += c + v[i + 1]
                i++
            }
            else {
                out += esc(c)
            }
        }
        else if (n >= 0xdc00 && n <= 0xdfff) {
            out += esc(c)
        }
        else if (RE_ESC.test(c)) {
            out += esc(c)
        }
        else {
            out += c
        }
    }
    return q + out + q
}


/**
 * 物件字面值之屬性名: 一律為字串字面值; '__proto__'於物件字面值之字串寫法會設定原型而非自有屬性, 故改為計算鍵['__proto__']
 *
 * @ignore
 * @param {String} name 輸入屬性名字串
 * @param {String} [quote='"'] 輸入引號字元
 * @returns {String} 回傳屬性名之原始碼
 */
function jsKey(name, quote = '"') {
    let lit = jsStr(name, quote)
    return name === '__proto__' ? `[${lit}]` : lit
}


/**
 * 物件轉為json5文字(縮排4格): 以JSON5.stringify序列化, 其後把仍原樣保留之DEL、C1、雙向控制字元與孤立代理字元改為跳脫寫法,
 * 使檔內無孤立代理字元(寫成utf8時會被改寫為U+FFFD)、無使原始碼顯示與實際內容不同之字元; 此範圍之字元只可能位於字串字面值內(識別字鍵不含之), 故逐字取代安全
 *
 * @ignore
 * @param {Object} obj 輸入待序列化之物件(內含之文字為外來資料, 以物件之值與鍵序列化, 不經字串拼接)
 * @returns {String} 回傳json5文字
 */
function json5Text(obj) {
    let t = JSON5.stringify(obj, null, 4)
    return t.replace(RE_RAW, (c) => esc(c))
}


export { jsStr, jsKey, json5Text }
