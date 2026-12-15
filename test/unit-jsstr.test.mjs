/* eslint-disable no-control-regex */ //夾具之正則含控制字元範圍(以\xHH與\u{XXXX}表示, 非筆誤)
import assert from 'assert'
import vm from 'vm'
import JSON5 from 'json5'
import { jsStr, jsKey, json5Text } from '../src/jsStr.mjs'


//第1204項(rd1204): src/jsStr.mjs 之字串字面值出口之「寫法」規格(rulebook R29)
//往返測試(載入後值相同)分不出「跳脫」與「原樣」: 引號內原樣之U+2028、C1控制字元、雙向控制字元載入後值仍相同, 卻使原始碼之顯示與實際內容不同(特洛伊原始碼之形),
//孤立代理字元寫成utf8時被改寫為U+FFFD; 故另釘文字層之寫法本身:
//  T1 須跳脫之碼元(C0、DEL、C1、U+200E/200F、U+2028/2029、U+202A~U+202E、U+2066~U+2069、孤立代理)一律寫為跳脫: 有簡寫者用簡寫, 其餘<=0xff為\xHH, 以上為\uHHHH
//  T2 不須跳脫之碼元(含緊鄰上列範圍之邊界、成對之代理字元、空白、中文)原樣置於引號內
//  T3 引號: 只跳脫所用之引號
//  T4 jsKey: '__proto__'寫為計算鍵(物件字面值之字串寫法會設定原型而非自有屬性)
//  T5 json5Text: 檔內無須跳脫之字元(JSON5自行跳脫者與仍原樣輸出者一併涵蓋), 解析後與輸入逐字相同; 成對之代理字元與平常文字原樣


let hex = (n, len) => n.toString(16).padStart(len, '0')
let range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
let ch = (n) => String.fromCharCode(n)
//u4, 跳脫寫法之文字\\uHHHH(以組字方式取得, 不在原始碼寫\\uHHHH: 編輯工具會於寫入時將其解碼為字元本身)
let u4 = (n) => `${'\\'}u${hex(n, 4)}`

//NAMED, 有簡寫之跳脫(碼元 -> 跳脫寫法)
let NAMED = { 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r', 92: '\\\\' }

//expectEsc, 單一碼元之預期跳脫寫法
let expectEsc = (n) => NAMED[n] !== undefined ? NAMED[n] : (n <= 0xff ? `\\x${hex(n, 2)}` : `\\u${hex(n, 4)}`)

//各須跳脫之範圍: [標籤, 碼元清單]
let MUST = [
    ['C0控制字元(含NUL、換行、tab)', range(0x00, 0x1f)],
    ['DEL與C1控制字元', range(0x7f, 0x9f)],
    ['U+200E、U+200F(方向標記)', [0x200e, 0x200f]],
    ['U+2028、U+2029(行分隔與段分隔)', [0x2028, 0x2029]],
    ['U+202A~U+202E(雙向嵌入與覆寫)', range(0x202a, 0x202e)],
    ['U+2066~U+2069(雙向隔離)', range(0x2066, 0x2069)],
    ['反斜線', [0x5c]],
]

//各緊鄰須跳脫範圍之邊界, 其本身不須跳脫(原樣): 防止範圍被誤放大
let PLAIN = [
    ['~(0x7e)', 0x7e], ['NBSP(0xa0)', 0xa0], ['ÿ(0xff)', 0xff], ['U+200D(零寬連字)', 0x200d], ['U+2010', 0x2010], ['U+2027', 0x2027],
    ['U+202F', 0x202f], ['U+2030', 0x2030], ['U+2065', 0x2065], ['U+206A', 0x206a], ['空白', 0x20], ['U+FFFD', 0xfffd], ['中文', 0x4e2d],
    ['U+D7FF(緊鄰代理區之前)', 0xd7ff], ['U+E000(緊鄰代理區之後, 私用區)', 0xe000],
]

//RAW_JSON, json檔內不得原樣出現之字元(C0之一般空白類由JSON5.stringify自行處理, 本集合為其後處理須再處理者與JSON5自行跳脫者之全集, 惟排除本檔輸出之換行與縮排)
let RAW_TEXT = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u{200e}\u{200f}\u{2028}\u{2029}\u{202a}-\u{202e}\u{2066}-\u{2069}\u{d800}-\u{dfff}]/u

//evalLit, 以vm求值字串字面值(測試夾具: 輸入為本檔固定之字元, 非外部資料)
let evalLit = (lit) => vm.runInNewContext(lit)


describe('unit-jsstr', function() {

    describe('T1 須跳脫之碼元一律寫為跳脫(逐碼元)', function() {
        for (let [label, ns] of MUST) {
            it(`${label}: jsStr(單引號)`, function() {
                for (let n of ns) {
                    let s = `a${ch(n)}b`
                    let lit = jsStr(s)
                    assert.strictEqual(lit, `'a${expectEsc(n)}b'`, `U+${hex(n, 4)}`)
                    assert.strictEqual(evalLit(lit), s, `U+${hex(n, 4)}往返`)
                }
            })
            it(`${label}: jsStr(雙引號)`, function() {
                for (let n of ns) {
                    let s = `a${ch(n)}b`
                    let lit = jsStr(s, '"')
                    assert.strictEqual(lit, `"a${expectEsc(n)}b"`, `U+${hex(n, 4)}`)
                    assert.strictEqual(evalLit(lit), s)
                }
            })
        }

        it('孤立代理字元: 高代理、低代理、顛倒、結尾之高代理、其後非低代理者皆跳脫', function() {
            let H = 0xd800
            let L = 0xdc00
            let cases = [
                [`a${ch(H)}b`, `'a${u4(H)}b'`],
                [`a${ch(L)}b`, `'a${u4(L)}b'`],
                [`a${ch(L)}${ch(H)}b`, `'a${u4(L)}${u4(H)}b'`],
                [`a${ch(H)}`, `'a${u4(H)}'`],
                [`${ch(H)}a`, `'${u4(H)}a'`],
                [`${ch(0xd83d)}`, `'${u4(0xd83d)}'`],
                [`${ch(0xdbff)}${ch(0xdbff)}`, `'${u4(0xdbff)}${u4(0xdbff)}'`],
                [`${ch(0xdfff)}`, `'${u4(0xdfff)}'`],
            ]
            for (let [s, expected] of cases) {
                assert.strictEqual(jsStr(s), expected)
                assert.strictEqual(evalLit(jsStr(s)), s)
            }
        })

        it('NUL後接數字: 寫為\\x00(不寫\\0, 以免成為八進位跳脫)', function() {
            assert.strictEqual(jsStr('a\x001b'), '\'a\\x001b\'')
            assert.strictEqual(evalLit(jsStr('a\x001b')), 'a\x001b')
        })
    })


    describe('T2 不須跳脫者原樣', function() {
        for (let [label, n] of PLAIN) {
            it(`${label}原樣`, function() {
                let s = `a${ch(n)}b`
                assert.strictEqual(jsStr(s), `'${s}'`)
                assert.strictEqual(jsStr(s, '"'), `"${s}"`)
            })
        }

        it('成對之代理字元(emoji)原樣, 不寫為\\uXXXX\\uXXXX', function() {
            assert.strictEqual(jsStr('a\u{1F600}b'), '\'a\u{1F600}b\'')
            assert.strictEqual(jsStr('\u{1F600}\u{1F600}'), '\'\u{1F600}\u{1F600}\'')
            assert.strictEqual(jsStr('\u{10000}'), '\'\u{10000}\'')
            assert.strictEqual(jsStr('\u{10FFFF}'), '\'\u{10FFFF}\'')
        })

        it('平常名稱(英數、底線、空白、中文)原樣', function() {
            for (let s of ['abc_1', 'a b', '使用者表', 'Ünï-cödé', '']) {
                assert.strictEqual(jsStr(s), `'${s}'`)
            }
        })
    })


    describe('T3 引號', function() {
        it('只跳脫所用之引號: 單引號版跳脫單引號、不動雙引號; 雙引號版相反', function() {
            assert.strictEqual(jsStr('a\'b"c'), '\'a\\\'b"c\'')
            assert.strictEqual(jsStr('a\'b"c', '"'), '"a\'b\\"c"')
        })
        it('quote為單引號與雙引號以外之值: 視為單引號', function() {
            assert.strictEqual(jsStr('a\'b', undefined), '\'a\\\'b\'')
            assert.strictEqual(jsStr('a\'b', '`'), '\'a\\\'b\'')
            assert.strictEqual(jsStr('a\'b', 5), '\'a\\\'b\'')
        })
        it('反斜線接引號: 兩者各自跳脫', function() {
            assert.strictEqual(jsStr('a\\\'b'), '\'a\\\\\\\'b\'')
            assert.strictEqual(evalLit(jsStr('a\\\'b')), 'a\\\'b')
        })
        it('非字串輸入拋TypeError(呼叫端保證傳入字串)', function() {
            for (let v of [undefined, null, 5, {}, [], true, Symbol('x')]) {
                assert.throws(() => jsStr(v), TypeError)
            }
        })
    })


    describe('T4 jsKey', function() {
        it('一般鍵為雙引號字串字面值', function() {
            assert.strictEqual(jsKey('a'), '"a"')
            assert.strictEqual(jsKey('a"b'), '"a\\"b"')
            assert.strictEqual(jsKey('a\'b'), '"a\'b"')
            assert.strictEqual(jsKey('a\'b', '\''), '\'a\\\'b\'')
        })
        it('__proto__為計算鍵, 其餘含__proto__字樣者不是', function() {
            assert.strictEqual(jsKey('__proto__'), '["__proto__"]')
            assert.strictEqual(jsKey('__proto__x'), '"__proto__x"')
            assert.strictEqual(jsKey('x__proto__'), '"x__proto__"')
            assert.strictEqual(jsKey('constructor'), '"constructor"')
        })
        it('以物件字面值求值: __proto__為自有鍵', function() {
            //於vm內求值並以JSON回傳(避免跨領域之原型不同)
            let r = JSON.parse(evalLit(`(function() { var o = { ${jsKey('__proto__')}: 1, ${jsKey('a')}: 2 }; return JSON.stringify([Object.keys(o), Object.getPrototypeOf(o) === Object.prototype]) })()`))
            assert.deepStrictEqual(r, [['__proto__', 'a'], true])
        })
    })


    describe('T5 json5Text', function() {
        let danger = MUST.filter(([label]) => label !== '反斜線' && label.indexOf('C0') < 0).flatMap(([, ns]) => ns)

        it('DEL、C1、方向標記、行分隔與段分隔、雙向控制字元: 值與鍵皆無原樣之須跳脫字元, 解析後逐字相同', function() {
            for (let n of danger) {
                let s = `a${ch(n)}b`
                let t = json5Text({ k: s, [s]: 1 })
                assert.ok(!RAW_TEXT.test(t), `U+${hex(n, 4)}原樣殘留`)
                let j = JSON5.parse(t)
                assert.strictEqual(j.k, s, `U+${hex(n, 4)}值往返`)
                assert.deepStrictEqual(Object.keys(j), ['k', s], `U+${hex(n, 4)}鍵往返`)
            }
        })

        it('DEL與C1之跳脫寫法為\\xHH, 其餘為\\uHHHH(後處理之寫法, 非JSON5自身所出)', function() {
            assert.ok(json5Text({ k: 'a\x7fb' }).indexOf('a\\x7fb') >= 0)
            assert.ok(json5Text({ k: 'a\x85b' }).indexOf('a\\x85b') >= 0)
            assert.ok(json5Text({ k: 'a\x9fb' }).indexOf('a\\x9fb') >= 0)
            assert.ok(json5Text({ k: 'a\x80b' }).indexOf('a\\x80b') >= 0)
            assert.ok(json5Text({ k: 'a\u{202e}b' }).indexOf(`a${u4(0x202e)}b`) >= 0)
            assert.ok(json5Text({ k: 'a\u{200e}b' }).indexOf(`a${u4(0x200e)}b`) >= 0)
            assert.ok(json5Text({ k: 'a\u{2069}b' }).indexOf(`a${u4(0x2069)}b`) >= 0)
        })

        it('孤立代理字元: 檔內無孤立代理字元, 解析後逐字相同; 成對者原樣', function() {
            for (let s of [`a${ch(0xd800)}b`, `a${ch(0xdc00)}b`, `a${ch(0xdc00)}${ch(0xd800)}b`, `a${ch(0xd800)}`, `${ch(0xd83d)}`]) {
                let t = json5Text({ k: s, [s]: 1 })
                assert.ok(!RAW_TEXT.test(t), `孤立代理字元原樣殘留: ${JSON.stringify(s)}`)
                let j = JSON5.parse(t)
                assert.strictEqual(j.k, s)
                assert.deepStrictEqual(Object.keys(j), ['k', s])
            }
            let ek = '\u{1F600}'
            let t = json5Text({ k: 'a\u{1F600}b', [ek]: 1 })
            assert.ok(t.indexOf('a\u{1F600}b') >= 0, '成對之代理字元須原樣')
            assert.deepStrictEqual(Object.keys(JSON5.parse(t)), ['k', '\u{1F600}'])
        })

        it('平常內容之輸出形狀(縮排4格、鍵不加引號、字串用單引號)', function() {
            assert.strictEqual(json5Text({ a: 'b', c: { d: 1 } }), '{\n    a: \'b\',\n    c: {\n        d: 1,\n    },\n}')
            assert.strictEqual(json5Text({ 'a b': '使用者表' }), '{\n    \'a b\': \'使用者表\',\n}')
        })

        it('邊界字元(緊鄰須跳脫範圍者)原樣', function() {
            for (let [label, n] of PLAIN) {
                if (n === 0x20) {
                    continue
                }
                let s = `a${ch(n)}b`
                let t = json5Text({ k: s })
                assert.ok(t.indexOf(s) >= 0, `${label}不應被跳脫: ${t}`)
                assert.strictEqual(JSON5.parse(t).k, s)
            }
        })
    })

})
