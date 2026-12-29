/* eslint-disable no-template-curly-in-string */ //比對src之原始碼文字與夾具程式碼(含樣板字串之${}字樣), 非筆誤
import fs from 'fs'
import assert from 'assert'
import { scanGen } from './tools/genGuard.mjs'


//第1204項(rd1204, rulebook R29): genModelsByTabs.mjs之結構守門.
//spec句: [寫入模型檔之外來文字(表名、欄名、型別名)只經單一字串字面值出口(wsemi之cvJsStr、cvJsKey與src/json5Text.mjs, 第1238項起); 本檔不得有字串拼接、取代、再解析與模組層可變狀態; 樣板字串之運算式站點為已分類之全集]
//本檔(a)釘住站點全集(逐項人工分類, 新增站點未經審查即失敗); (b)以夾具自測每條規則抓得到、不誤報, 且LF與CRLF結果相同


let FP = './src/genModelsByTabs.mjs'


//EXPECTED_TEMPLATES, 樣板字串運算式站點全集: [所在函數, 運算式, 次數, 分類]
//分類: exit=外來文字(經單一出口或其別名); lib=程式庫自身之字串(DT_NAMES之鍵, 於genModelsByTabs內以DT_NAMES.includes檢查在先);
//const=本套件之固定詞彙、布林; num=筆數與序號; path=輸出之檔案路徑組成(fd為呼叫端指定之輸出資料夾, name已經isModelFileName、type為js或json); composed=由上列已處理之子字串組成
let EXPECTED_TEMPLATES = [
    ['assertReadable', 'name', 1, 'const'], //呼叫端皆傳字面值名稱(fd、tabs、opt)
    ['genModelsByTabs', 'MSG_NAME', 1, 'const'],
    ['genModelsByTabs', 'MSG_TYPE', 1, 'const'],
    ['genModelsByTabs', 'MSG_WRITE', 1, 'const'],
    ['genModelsByTabs', 'badNames.length', 1, 'num'],
    ['genModelsByTabs', 'badNames[0]', 1, 'num'],
    ['genModelsByTabs', 'badTypes.length', 1, 'num'],
    ['genModelsByTabs', 'badTypes[0][0]', 1, 'num'],
    ['genModelsByTabs', 'badTypes[0][1]', 1, 'num'],
    ['genModelsByTabs', 'dir', 1, 'path'],
    ['genModelsByTabs', 'err.message.slice(\'invalid opt.\'.length)', 1, 'const'], //getLoc之固定訊息, 不含所給之值
    ['genModelsByTabs', 'fd', 1, 'path'],
    ['genModelsByTabs', 'k', 1, 'num'],
    ['genModelsByTabs', 'k + 1', 1, 'num'],
    ['genModelsByTabs', 'nFields', 1, 'num'],
    ['genModelsByTabs', 'nTabs', 2, 'num'],
    ['genModelsByTabs', 'name', 1, 'path'],
    ['genModelsByTabs', 'type', 1, 'path'],
    ['getDtRef', 'cvJsStr(dt, { quote: \'"\' })', 1, 'exit'], //明給雙引號(與前版逐位元組相同), 引號之值由運算式文字釘住
    ['getDtRef', 'dt', 1, 'lib'],
    ['getJsFields', 'cvJsKey(k, { quote: \'"\' })', 1, 'exit'], //cvJsKey之預設為單引號, 須明給雙引號(與前版逐位元組相同)
    ['getJsFields', 'f.allowNull', 1, 'const'],
    ['getJsFields', 'f.primaryKey', 1, 'const'],
    ['getJsFields', 'getDtRef(f.type)', 1, 'lib'],
    ['getJsFields', 'rows.join(\',\\n\')', 1, 'composed'],
    ['getJsModel', 'getJsFields(fields)', 1, 'composed'],
    ['getJsModel', 'nm', 2, 'exit'],
    ['getJsonModel', 'fields[k].type', 1, 'lib'],
]

//EXPECTED_EXITS, 單一出口之呼叫與別名全集(外來文字只由此進入檔內之字串)
let EXPECTED_EXITS = [
    ['getDtRef', 'cvJsStr(dt, { quote: \'"\' })', 1],
    ['getJsFields', 'cvJsKey(k, { quote: \'"\' })', 1],
    ['getJsModel', 'alias:nm', 2],
    ['getJsModel', 'cvJsStr(name)', 1],
    ['getJsonModel', 'json5Text({ table: name, fields: fl, options: { tableName: name, }, })', 1],
]

//EXPECTED_BUILDERS, 組字呼叫(join等)全集
let EXPECTED_BUILDERS = [
    ['getJsFields', 'rows.join(\',\\n\')', 1],
]

//EXPECTED_IMPORTS, 匯入全集(新增匯入須審查; 不得匯入json5, 序列化只經./json5Text.mjs; 字串字面值之出口取自wsemi之cvJsStr.mjs、cvJsKey.mjs)
let EXPECTED_IMPORTS = [
    './chkStoreOpt.mjs',
    './isModelFileName.mjs',
    './json5Text.mjs',
    'lodash-es/each.js',
    'lodash-es/get.js',
    'sequelize',
    'wsemi/src/chkReadable.mjs',
    'wsemi/src/cvJsKey.mjs',
    'wsemi/src/cvJsStr.mjs',
    'wsemi/src/fsCreateFolder.mjs',
    'wsemi/src/fsWriteText.mjs',
    'wsemi/src/getDiag.mjs',
    'wsemi/src/iseobj.mjs',
    'wsemi/src/isestr.mjs',
    'wsemi/src/isfun.mjs',
    'wsemi/src/setOwnKey.mjs',
    'wsemi/src/strright.mjs',
]

let KINDS = ['exit', 'lib', 'const', 'num', 'path', 'composed']

let toCrlf = (s) => s.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n')
let toLf = (s) => s.replace(/\r\n/g, '\n')
let rows = (arr, ks) => arr.map((r) => ks.map((k) => r[k]))


describe('unit-gen-guard', function() {

    let text = fs.readFileSync(FP, 'utf8')

    describe('genModelsByTabs.mjs之守門', function() {

        it('S1 規則: 無違規(無取代與再解析、無字串拼接、無動態執行、無模組層可變狀態、型別名與表名之檢查在位)', function() {
            let r = scanGen(text)
            assert.deepStrictEqual(r.violations, [])
        })

        it('S2 匯入全集(不得匯入json5與wsemi之replace; 新增匯入須審查)', function() {
            assert.deepStrictEqual(scanGen(text).imports, EXPECTED_IMPORTS)
        })

        it('S3 樣板字串之運算式站點全集與分類(新增或改動之站點未入此表即失敗)', function() {
            let r = scanGen(text)
            let act = r.templateSites.map((x) => [x.fn, x.expr, x.n])
            let exp = EXPECTED_TEMPLATES.map((x) => [x[0], x[1], x[2]])
            assert.deepStrictEqual(act, exp)
            for (let x of EXPECTED_TEMPLATES) {
                assert.ok(KINDS.includes(x[3]), `分類須為${KINDS.join('、')}之一: ${x.join('|')}`)
            }
        })

        it('S4 分類exit之站點確為單一出口之呼叫或其別名; 單一出口與組字之呼叫為已釘住之全集', function() {
            let r = scanGen(text)
            assert.deepStrictEqual(rows(r.exitCalls, ['fn', 'call', 'n']), EXPECTED_EXITS)
            assert.deepStrictEqual(rows(r.builderCalls, ['fn', 'call', 'n']), EXPECTED_BUILDERS)
            for (let x of EXPECTED_TEMPLATES.filter((v) => v[3] === 'exit')) {
                let hit = r.exitCalls.some((c) => c.fn === x[0] && (c.call === x[1] || c.call === `alias:${x[1]}`))
                assert.ok(hit, `分類exit之站點須為單一出口之呼叫或其別名: ${x.join('|')}`)
            }
        })

        it('S5 LF與CRLF之掃描結果相同(守門不受換行影響)', function() {
            let a = scanGen(toLf(text))
            let b = scanGen(toCrlf(text))
            assert.deepStrictEqual(b, a)
            assert.ok(toCrlf(text).includes('\r\n') && !toLf(text).includes('\r'))
        })

    })

    describe('夾具自測(每條規則抓得到、不誤報、換行無關)', function() {

        //fx, 以(夾具文字)掃描, LF與CRLF兩種換行之結果須相同, 回傳違規清單
        let fx = (s) => {
            let a = scanGen(s)
            let b = scanGen(toCrlf(s))
            assert.deepStrictEqual(b, a, 'LF與CRLF結果須相同')
            return a.violations
        }
        let has = (vs, re) => vs.some((x) => re.test(x))
        //含GUARD: 夾具內補齊必要之守衛呼叫, 使違規清單只反映被測規則
        let G = 'export default function genModelsByTabs(a) {\n    if (!DT_NAMES.includes(a)) { return 1 }\n    if (!isModelFileName(a)) { return 2 }\n'
        let wrap = (body, pre = '') => `${pre}\nconst DT_NAMES = Object.freeze(['A'])\nlet isModelFileName = () => true\n${G}${body}\n}\n`

        it('F0 乾淨之夾具無違規(含區域可變、Object.freeze常數、${k + 1}、與模組層同名之區域遮蔽)', function() {
            let s = wrap('    let rows = []\n    rows.push(1)\n    let k = 0\n    k++\n    let o = {}\n    o.x = `${k + 1}`\n    let A = 1\n    A = 2\n    return rows', 'const A = 1')
            assert.deepStrictEqual(fx(s), [])
        })

        it('F1 取代: .replace與.replaceAll與wsemi之replace皆抓得到', function() {
            assert.ok(has(fx(wrap('    return a.replace(\'x\', \'y\')')), /forbidden member: \.replace$/))
            assert.ok(has(fx(wrap('    return a.replaceAll(\'x\', \'y\')')), /forbidden member: \.replaceAll$/))
            assert.ok(has(fx(wrap('    return replace(a, \'x\', \'y\')', 'import replace from \'wsemi/src/replace.mjs\'')), /forbidden identifier: replace$/))
            assert.ok(has(fx(wrap('    return a[\'replace\'](\'x\', \'y\')')), /forbidden member: \['replace'\]$/))
        })

        it('F2 再解析與切分重組: JSON5.parse、JSON.parse、split+join皆抓得到', function() {
            assert.ok(has(fx(wrap('    return JSON5.parse(a)', 'import JSON5 from \'json5\'')), /forbidden member: \.parse$/))
            assert.ok(has(fx(wrap('    return JSON5.parse(a)', 'import JSON5 from \'json5\'')), /forbidden identifier: JSON5$/))
            assert.ok(has(fx(wrap('    return JSON.parse(a)')), /forbidden identifier: JSON$/))
            assert.ok(has(fx(wrap('    return a.split(\'x\').join(\'y\')')), /forbidden member: \.split$/))
        })

        it('F3 字串拼接: +(無數字字面值運算元)與+=抓得到, 數字運算不誤報', function() {
            assert.ok(has(fx(wrap('    return \'x\' + a')), /string concatenation with \+/))
            assert.ok(has(fx(wrap('    return a + b')), /string concatenation with \+/))
            assert.ok(has(fx(wrap('    let s = \'\'\n    s += a\n    return s')), /\+= /))
            assert.deepStrictEqual(fx(wrap('    return a + 1')), [])
            assert.deepStrictEqual(fx(wrap('    return 1 + a')), [])
        })

        it('F4 標記樣板字串與動態執行: String.raw、eval、new Function、require抓得到', function() {
            assert.ok(has(fx(wrap('    return String.raw`x${a}`')), /tagged template/))
            assert.ok(has(fx(wrap('    return eval(a)')), /forbidden identifier: eval$/))
            assert.ok(has(fx(wrap('    return new Function(a)')), /forbidden identifier: Function$/))
            assert.ok(has(fx(wrap('    return require(a)')), /forbidden identifier: require$/))
        })

        it('F5 模組層可變狀態: 頂層let/var、以指派或可變操作改動模組層繫結、非常數之const抓得到', function() {
            let vs = fx('let acc = {}\nexport default function genModelsByTabs(a) {\n    acc[a] = 1\n}\n')
            assert.ok(has(vs, /module-level let \(mutable state\): acc/), vs.join('|'))
            assert.ok(has(vs, /mutation of module-level binding: acc\[a\] = 1/), vs.join('|'))
            let vs2 = fx('var n = 0\nexport default function genModelsByTabs() {\n    n++\n}\n')
            assert.ok(has(vs2, /module-level var \(mutable state\): n/) && has(vs2, /mutation of module-level binding: n\+\+/), vs2.join('|'))
            let vs3 = fx('const A = []\nexport default function genModelsByTabs(a) {\n    A.push(a)\n}\n')
            assert.ok(has(vs3, /mutating call on module-level binding: A\.push\(a\)/), vs3.join('|'))
            let vs4 = fx('const M = new Map()\nexport default function genModelsByTabs(a) {\n    return M.get(a)\n}\n')
            assert.ok(has(vs4, /module-level const with a non-constant initializer: M/), vs4.join('|'))
            let vs5 = fx('const { a } = { a: 1 }\nexport default function genModelsByTabs() {\n    return a\n}\n')
            assert.ok(has(vs5, /module-level destructuring/), vs5.join('|'))
        })

        it('F6 必要之守衛: 缺DT_NAMES.includes或isModelFileName即失敗', function() {
            let vs = fx('export default function genModelsByTabs(a) {\n    return a\n}\n')
            assert.ok(has(vs, /missing guard: DT_NAMES\.includes/) && has(vs, /missing guard: isModelFileName/), vs.join('|'))
        })

        it('F7 站點全集之分類: 函數歸屬(具名函數、賦值之箭頭、匿名回調歸外層)與別名', function() {
            let s = 'import cvJsStr from \'wsemi/src/cvJsStr.mjs\'\n' +
                'import cvJsKey from \'wsemi/src/cvJsKey.mjs\'\n' +
                'let f1 = (k) => `${cvJsKey(k)}`\n' +
                'function f2(a) {\n    let nm = cvJsStr(a)\n    return [1].map((x) => `${nm}${x}`)\n}\n'
            let r = scanGen(s)
            assert.deepStrictEqual(rows(r.templateSites, ['fn', 'expr', 'n']), [['f1', 'cvJsKey(k)', 1], ['f2', 'nm', 1], ['f2', 'x', 1]])
            assert.deepStrictEqual(rows(r.exitCalls, ['fn', 'call', 'n']), [['f1', 'cvJsKey(k)', 1], ['f2', 'alias:nm', 1], ['f2', 'cvJsStr(a)', 1]])
        })

    })

})
