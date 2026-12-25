/* eslint-disable no-control-regex */ //夾具之正則含控制字元範圍(以\xHH與\u{XXXX}表示, 非筆誤)
import fs from 'fs'
import assert from 'assert'
import JSON5 from 'json5'
import Sequelize from 'sequelize'
import cvJsStr from 'wsemi/src/cvJsStr.mjs'
import cvJsKey from 'wsemi/src/cvJsKey.mjs'
import isFileName from 'wsemi/src/isFileName.mjs'
import getDiag from 'wsemi/src/getDiag.mjs'
import genModelsByTabs from '../src/genModelsByTabs.mjs'
import json5Text from '../src/json5Text.mjs'
import { runJsModel } from './tools/modelVm.mjs'


//第1204項(rd1204)起、第1238項改寫: 寫入模型檔之外來文字之字串字面值出口(rulebook R29)
//第1238項前, 跳脫規則由本套件之src/jsStr.mjs自備(逐碼元之寫法測試即本檔舊內容); 第1238項起規則之擁有者為wsemi之cvJsStr、cvJsKey(其測試為wsemi之cvJsStr.test.mjs、cvJsKey.test.mjs),
//本檔不再重複驗跳脫寫法, 只驗兩件本套件自己負責之事:
//  W 接線案: genModelsByTabs內四個使用處確實接上wsemi之函數, 且引號之選擇與前版相同(表名單引號, 欄名與型別名之鍵雙引號),
//    產出之js檔以vm求值、json檔以JSON5解析後, 表名與欄名與原文逐字相同; 文字層之寫法以字面值釘住(往返相同分不出跳脫與原樣)
//      W1 getJsModel之表名(define與tableName兩處, cvJsStr單引號)
//      W2 getJsFields之欄名(cvJsKey明給雙引號; __proto__為計算鍵而保留為自有鍵)
//      W3 getDtRef之型別名(鍵名帶空白者, cvJsStr明給雙引號)
//      W4 json5Text之表名與欄名(先建物件再序列化)
//  T json5Text(本套件自有): JSON5.stringify輸出中仍原樣保留之字元(DEL、C1、雙向控制字元、孤立代理)改為跳脫, 其寫法由cvJsStr導出(單一碼元c之跳脫 = cvJsStr(c).slice(1, -1));
//    是否跳脫由cvJsStr決定(逐碼元核對: 輸出內無cvJsStr會跳脫而原樣殘留之字元)


let BASE = 'test/_tmp/unit-jsstr'
let seq = 0
let nextDir = () => `${BASE}/c${++seq}`
let ch = (n) => String.fromCharCode(n)
let hex = (n, len) => n.toString(16).padStart(len, '0')
let range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

//mkDiag, 診斷輸出經funLog收走(不印console)
let mkDiag = () => getDiag({ funLog: () => {} }, { safeKeys: ['name', 'type'] })

//gen, 產出模型檔(js或json)並讀回全部檔案文字
let gen = (tabs, type) => {
    let fd = nextDir()
    genModelsByTabs(fd, tabs, { type }, mkDiag())
    let r = {}
    for (let f of fs.readdirSync(fd)) {
        r[f] = fs.readFileSync(`${fd}/${f}`, 'utf8')
    }
    return r
}

//TAB_NAMES, 表名(須為各平台皆有效之檔名: 不含引號"、分隔字元、控制字元C0與孤立代理; 含單引號、行分隔、段分隔、雙向控制字元、DEL、C1、成對代理、__proto__)
let TAB_NAMES = [
    ['單引號', 'o\'k'],
    ['行分隔U+2028', `a${ch(0x2028)}b`],
    ['段分隔U+2029', `a${ch(0x2029)}b`],
    ['雙向覆寫U+202E', `a${ch(0x202e)}b`],
    ['雙向隔離U+2066', `a${ch(0x2066)}b`],
    ['方向標記U+200E', `a${ch(0x200e)}b`],
    ['DEL', 'a\x7fb'],
    ['C1', 'a\x85b'],
    ['成對代理(emoji)', 'a\u{1F600}b'],
    ['__proto__', '__proto__'],
    ['中文與空白', '使用者 表'],
]

//FIELD_NAMES, 欄名(任意字串皆可, 含雙引號、反斜線、換行、NUL、孤立代理); 非整數樣式, 物件鍵序即插入序
let FIELD_NAMES = [
    ['單引號', 'o\'k'],
    ['雙引號', 'a"b'],
    ['反斜線', 'a\\b'],
    ['反斜線接引號', 'a\\\'b'],
    ['換行', 'a\nb'],
    ['NUL接數字', 'a\x001b'],
    ['行分隔U+2028', `a${ch(0x2028)}b`],
    ['段分隔U+2029', `a${ch(0x2029)}b`],
    ['雙向覆寫U+202E', `a${ch(0x202e)}b`],
    ['DEL', 'a\x7fb'],
    ['C1', 'a\x85b'],
    ['孤立高代理', `a${ch(0xd800)}b`],
    ['孤立低代理', `a${ch(0xdc00)}b`],
    ['顛倒之代理', `a${ch(0xdc00)}${ch(0xd800)}b`],
    ['成對代理(emoji)', 'a\u{1F600}b'],
    ['__proto__', '__proto__'],
    ['中文與空白', '使用者 表'],
]

//RAW_TEXT, json檔內不得原樣出現之字元(C0之一般空白類由JSON5.stringify自行處理, 本集合為其後處理須再處理者與JSON5自行跳脫者之全集, 惟排除本檔輸出之換行與縮排)
let RAW_TEXT = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u{61c}\u{200e}\u{200f}\u{2028}\u{2029}\u{202a}-\u{202e}\u{2066}-\u{2069}\u{d800}-\u{dfff}]/u

//DANGER_RAW, JSON5.stringify不自行跳脫而須由json5Text後處理之碼元(DEL、C1、方向標記、雙向嵌入覆寫與隔離)
let DANGER_RAW = [...range(0x7f, 0x9f), 0x61c, 0x200e, 0x200f, ...range(0x202a, 0x202e), ...range(0x2066, 0x2069)]

//PLAIN, 緊鄰須跳脫範圍之邊界, 其本身不須跳脫(原樣): 防止範圍被誤放大
let PLAIN = [
    ['U+061B', 0x61b], ['U+061D', 0x61d],
    ['~(0x7e)', 0x7e], ['NBSP(0xa0)', 0xa0], ['ÿ(0xff)', 0xff], ['U+200D(零寬連字)', 0x200d], ['U+2010', 0x2010], ['U+2027', 0x2027],
    ['U+202F', 0x202f], ['U+2030', 0x2030], ['U+2065', 0x2065], ['U+206A', 0x206a], ['U+FFFD', 0xfffd], ['中文', 0x4e2d],
    ['U+D7FF(緊鄰代理區之前)', 0xd7ff], ['U+E000(緊鄰代理區之後, 私用區)', 0xe000],
]


describe('unit-jsstr', function() {

    before(function() {
        fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        fs.mkdirSync(BASE, { recursive: true })
    })

    after(function() {
        fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })


    describe('W1 getJsModel之表名: define與tableName兩處皆為cvJsStr之單引號字面值', function() {
        for (let [label, name] of TAB_NAMES) {
            it(`表名[${label}]`, function() {
                assert.ok(isFileName(name), `夾具須為有效檔名: ${JSON.stringify(name)}`)
                let code = gen({ [name]: { id: 'STRING' } }, 'js')[`${name}.js`]
                let lit = cvJsStr(name)
                assert.ok(lit.startsWith('\'') && lit.endsWith('\''), '夾具: cvJsStr之預設引號為單引號')
                assert.ok(code.includes(`sequelize.define(${lit}, `), 'define之表名須為cvJsStr(name)')
                assert.ok(code.includes(`tableName: ${lit}\n`), 'tableName須為cvJsStr(name)')
                let r = runJsModel(code)
                assert.strictEqual(r.calls.length, 1)
                assert.strictEqual(r.calls[0].name, name, 'define之表名與原文逐字相同')
                assert.strictEqual(r.calls[0].options.tableName, name, 'tableName與原文逐字相同')
                assert.deepStrictEqual(r.added, [], '載入環境之全域不得新增任何鍵')
            })
        }

        it('文字層以字面值釘住引號: 含單引號之表名寫為單引號字面值(單引號跳脫), 非雙引號', function() {
            let code = gen({ 'o\'k': { id: 'STRING' } }, 'js')['o\'k.js']
            assert.ok(code.includes('sequelize.define(\'o\\\'k\', '), code)
            assert.ok(code.includes('tableName: \'o\\\'k\'\n'), code)
        })

        it('表名不是有效檔名者(孤立代理、NUL)仍整批拒收(isModelFileName改以wsemi之isFileName單一判定, 第1238項)', function() {
            for (let name of [`a${ch(0xd800)}b`, `a${ch(0xdc00)}b`, 'a\0b', '..', 'a/b']) {
                assert.throws(() => gen({ [name]: { id: 'STRING' } }, 'js'), /^Error: invalid table name: not usable as a file name \(1 of 1 tables, first at index 0\), no model file written$/, JSON.stringify(name))
            }
        })
    })


    describe('W2 getJsFields之欄名: cvJsKey明給雙引號; __proto__為計算鍵而保留為自有鍵', function() {
        it('各欄名: 文字層為cvJsKey(k, 雙引號), 求值後欄位鍵與原文逐字相同(順序同輸入)', function() {
            let tab = {}
            for (let [, k] of FIELD_NAMES) {
                Object.defineProperty(tab, k, { value: 'STRING', writable: true, enumerable: true, configurable: true })
            }
            let code = gen({ t1: tab }, 'js')['t1.js']
            for (let [label, k] of FIELD_NAMES) {
                assert.ok(code.includes(`\n    ${cvJsKey(k, { quote: '"' })}: {\n`), `欄名[${label}]之文字層`)
            }
            let r = runJsModel(code)
            let attrs = r.calls[0].attrs
            assert.deepStrictEqual(Object.keys(attrs), FIELD_NAMES.map(([, k]) => k), '欄位鍵逐字相同')
            assert.ok(Object.prototype.hasOwnProperty.call(attrs, '__proto__'), '__proto__為自有鍵(物件字面值之字串寫法會改為設定原型)')
            assert.deepStrictEqual(r.added, [], '載入環境之全域不得新增任何鍵')
        })

        it('文字層以字面值釘住引號與計算鍵: 單引號欄名為雙引號字面值、雙引號欄名跳脫、__proto__為["__proto__"]', function() {
            let code = gen({ t1: { 'o\'k': 'STRING', 'a"b': 'STRING', ['__proto__']: 'STRING' } }, 'js')['t1.js'] //計算鍵才是自有屬性(字面之'__proto__': v為設定原型)
            assert.ok(code.includes('\n    "o\'k": {\n'), code)
            assert.ok(code.includes('\n    "a\\"b": {\n'), code)
            assert.ok(code.includes('\n    ["__proto__"]: {\n'), code)
        })
    })


    describe('W3 getDtRef之型別名: 鍵名非識別字者(如DOUBLE PRECISION)為DataTypes[雙引號字面值]', function() {
        it('DataTypes之函數型鍵中非識別字者: 文字層為DataTypes["<鍵>"], 求值後取回該型別', function() {
            let keys = Object.keys(Sequelize.DataTypes).filter((k) => typeof Sequelize.DataTypes[k] === 'function' && !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k))
            assert.ok(keys.includes('DOUBLE PRECISION'), `夾具: 須含鍵名帶空白者, 實得: ${keys.join('|')}`)
            for (let k of keys) {
                let code = gen({ t1: { f: k } }, 'js')['t1.js']
                assert.ok(code.includes(`"type": DataTypes["${k}"],\n`), `型別[${k}]之文字層`)
                assert.strictEqual(runJsModel(code).calls[0].attrs.f.type.dt, k, `型別[${k}]求值`)
            }
        })

        it('識別字之型別名為DataTypes.<鍵>(不經字面值出口)', function() {
            let code = gen({ t1: { f: 'STRING' } }, 'js')['t1.js']
            assert.ok(code.includes('"type": DataTypes.STRING,\n'), code)
        })
    })


    describe('W4 json5Text之表名與欄名: 先建物件再序列化, 以JSON5解析後與原文逐字相同, 檔內無原樣之須跳脫字元', function() {
        it('各表名(各一表)', function() {
            for (let [label, name] of TAB_NAMES) {
                let t = gen({ [name]: { id: 'STRING' } }, 'json')[`${name}.json`]
                assert.ok(!RAW_TEXT.test(t), `表名[${label}]: 原樣殘留之須跳脫字元`)
                let j = JSON5.parse(t)
                assert.strictEqual(j.table, name, `表名[${label}]`)
                assert.strictEqual(j.options.tableName, name, `tableName[${label}]`)
            }
        })

        it('各欄名(同一表)', function() {
            let tab = {}
            for (let [, k] of FIELD_NAMES) {
                Object.defineProperty(tab, k, { value: 'STRING', writable: true, enumerable: true, configurable: true })
            }
            let t = gen({ t1: tab }, 'json')['t1.json']
            assert.ok(!RAW_TEXT.test(t), '原樣殘留之須跳脫字元')
            let j = JSON5.parse(t)
            assert.deepStrictEqual(Object.keys(j.fields), FIELD_NAMES.map(([, k]) => k), '欄位鍵逐字相同')
        })
    })


    describe('T json5Text(本套件自有之後處理)', function() {
        it('DEL、C1、方向標記、行分隔與段分隔、雙向控制字元: 值與鍵皆無原樣之須跳脫字元, 解析後逐字相同', function() {
            for (let n of [...DANGER_RAW, 0x2028, 0x2029]) {
                let s = `a${ch(n)}b`
                let t = json5Text({ k: s, [s]: 1 })
                assert.ok(!RAW_TEXT.test(t), `U+${hex(n, 4)}原樣殘留`)
                let j = JSON5.parse(t)
                assert.strictEqual(j.k, s, `U+${hex(n, 4)}值往返`)
                assert.deepStrictEqual(Object.keys(j), ['k', s], `U+${hex(n, 4)}鍵往返`)
            }
        })

        it('後處理之跳脫寫法由cvJsStr導出: 單一碼元c之跳脫 = cvJsStr(c).slice(1, -1)(DEL、C1、雙向控制字元、孤立代理)', function() {
            let ns = [...DANGER_RAW, 0xd800, 0xd83d, 0xdbff, 0xdc00, 0xdfff]
            for (let n of ns) {
                let esc = cvJsStr(ch(n)).slice(1, -1)
                assert.ok(esc.startsWith('\\') && esc.length >= 4, `夾具: cvJsStr須把U+${hex(n, 4)}寫為跳脫`)
                assert.ok(json5Text({ k: `a${ch(n)}b` }).includes(`a${esc}b`), `值: U+${hex(n, 4)}應為${esc}`)
                assert.ok(json5Text({ [`a${ch(n)}b`]: 1 }).includes(`'a${esc}b'`), `鍵: U+${hex(n, 4)}應為${esc}`)
            }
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

        it('範圍一致: 逐碼元(U+0000~U+FFFF)核對, 輸出內無cvJsStr會跳脫而原樣殘留之字元(引號與反斜線為JSON5自身之語法, 換行為結構)', function() {
            let skip = new Set(['\n', '\'', '"', '\\'])
            let plain = new Map() //各字元是否為cvJsStr原樣者(快取, 輸出內之字元多為重複之ASCII)
            let isPlain = (c) => {
                if (!plain.has(c)) {
                    plain.set(c, cvJsStr(c) === `'${c}'`)
                }
                return plain.get(c)
            }
            let bad = []
            for (let n = 0; n <= 0xffff; n++) {
                let t = json5Text({ k: `a${ch(n)}b` })
                for (let c of t) {
                    if (!skip.has(c) && !isPlain(c)) {
                        bad.push(`U+${hex(n, 4)}:U+${hex(c.codePointAt(0), 4)}`)
                        break
                    }
                }
            }
            assert.deepStrictEqual(bad, [], `原樣殘留之須跳脫字元(輸入碼元:殘留碼元): ${bad.slice(0, 10).join(', ')}`)
        })

        it('平常內容之輸出形狀(縮排4格、鍵不加引號、字串用單引號)', function() {
            assert.strictEqual(json5Text({ a: 'b', c: { d: 1 } }), '{\n    a: \'b\',\n    c: {\n        d: 1,\n    },\n}')
            assert.strictEqual(json5Text({ 'a b': '使用者表' }), '{\n    \'a b\': \'使用者表\',\n}')
        })

        it('邊界字元(緊鄰須跳脫範圍者)原樣', function() {
            for (let [label, n] of PLAIN) {
                let s = `a${ch(n)}b`
                let t = json5Text({ k: s })
                assert.ok(t.indexOf(s) >= 0, `${label}不應被跳脫: ${t}`)
                assert.strictEqual(JSON5.parse(t).k, s)
            }
        })
    })

})
