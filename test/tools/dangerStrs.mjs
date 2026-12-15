//危險字串語料(表名、欄名、型別名等外來文字之測試輸入): 每項為[標籤, 字串]
//涵蓋: 引號、反斜線、換行與其他控制字元(含NUL與其後接數字)、行分隔與段分隔(U+2028、U+2029)、DEL與C1控制字元、雙向控制字元、孤立與成對之代理字元、
//模板權杖字樣({fields}、{name})、原型相關鍵(__proto__、constructor等)、可令程式碼被執行之寫法(引號收尾後接運算式、註解、換行後接陳述式)
//旗標名一律以__INJ起首: 載入產出檔後, 載入環境之全域不得新增任何鍵(見modelVm.mjs)

let INJ = 'globalThis.__INJ=1'

let DANGER = [
    ['plain', 'abc_1'],
    ['chinese', '使用者表'],
    ['space', 'a b'],
    ['emoji pair', 'a\u{1F600}b'],
    ['single quote', 'o\'k'],
    ['double quote', 'o"k'],
    ['backslash', 'a\\b'],
    ['backslash then quote', 'a\\\'b'],
    ['quote then backslash', 'a\'\\b'],
    ['newline', 'a\nb'],
    ['crlf', 'a\r\nb'],
    ['cr', 'a\rb'],
    ['tab', 'a\tb'],
    ['vtab and formfeed and backspace', 'a\v\f\bb'],
    ['nul', 'a\0b'],
    ['nul then digit', 'a\x001b'],
    ['C0 controls', 'a\x01\x02\x1fb'],
    ['DEL', 'a\x7fb'],
    ['C1 controls', 'a\x80\x85\x9fb'],
    ['U+2028', 'a\u{2028}b'],
    ['U+2029', 'a\u{2029}b'],
    ['U+2028 then statement', `a\u{2028}${INJ}\u{2028}b`],
    ['bidi override', 'a\u{202e}b'],
    ['bidi isolate', 'a\u{2066}b\u{2069}c'],
    ['bidi marks', 'a\u{200e}b\u{200f}c'],
    ['lone high surrogate', 'a\ud800b'],
    ['lone low surrogate', 'a\udc00b'],
    ['reversed surrogates', 'a\udc00\ud800b'],
    ['token fields', 'x{fields}y'],
    ['token name', 'x{name}y'],
    ['token both', '{name}{fields}'],
    ['__proto__', '__proto__'],
    ['constructor', 'constructor'],
    ['prototype', 'prototype'],
    ['toString', 'toString'],
    ['hasOwnProperty', 'hasOwnProperty'],
    ['DataTypes dotted', 'DataTypes.STRING'],
    ['DataTypes quoted', '"DataTypes.TEXT"'],
    ['inject: end quote then expression', `q'+(${INJ})+'`],
    ['inject: end quote then comma', `a': (${INJ}), 'b`],
    ['inject: end double quote', `a"+(${INJ})+"`],
    ['inject: close and statement', `x');${INJ};//`],
    ['inject: close block', `x'}${INJ};{'`],
    ['inject: line comment', `x'//${INJ}`],
    ['inject: block comment', `x'/*${INJ}*/`],
    ['inject: backslash newline', `x\\\n${INJ}//`],
    ['inject: template syntax', `\${${INJ}}`],
    ['backtick', 'a`b'],
    ['markup', '</script><!--'],
    ['percent and dollar', '%s%d$1$&'],
]

//wellFormed, 是否不含孤立代理字元(表名作為檔名時之前提: 孤立代理字元於UTF-8檔名會被改寫為U+FFFD, 不同名稱指向同一檔)
let wellFormed = (s) => {
    for (let i = 0; i < s.length; i++) {
        let n = s.charCodeAt(i)
        if (n >= 0xd800 && n <= 0xdbff) {
            let m = i + 1 < s.length ? s.charCodeAt(i + 1) : 0
            if (m >= 0xdc00 && m <= 0xdfff) {
                i++
                continue
            }
            return false
        }
        if (n >= 0xdc00 && n <= 0xdfff) {
            return false
        }
    }
    return true
}

export { DANGER, INJ, wellFormed }
