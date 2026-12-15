/* eslint-disable no-template-curly-in-string */ //夾具程式碼(以AST核對cvFind之訊息組成式)含樣板字串之${}字樣, 非筆誤
import assert from 'assert'
import fs from 'fs'
import Sequelize from 'sequelize'
import cvFind from '../src/cvFind.mjs'
import { parseModule, nodesOf } from './tools/astWalk.mjs'


//RD6(iv1200 第111-125列; dspec 輸入參數之檢測機制 K9): 查詢條件之值不得出現在拒收訊息, 只以欄位型別與路徑定位
//固定詞彙: `invalid find: value does not match column type [<kind>]<scale> at [<path>]`、`invalid ctx: dateNoTz must be 'local', 'floating' or undefined`

let sq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false, define: { timestamps: false } })
let md = sq.define('tnoecho', {
    id: { type: Sequelize.INTEGER, primaryKey: true },
    s: Sequelize.STRING,
    i: Sequelize.INTEGER,
    d: Sequelize.DATE,
    dec: Sequelize.DECIMAL(10, 2),
    p: Sequelize.DOUBLE,
}, { tableName: 'tnoecho' })
let ctx = { attrs: md.rawAttributes, dialect: 'sqlite' }


//各案之敏感值(取自查詢條件之值), 逐筆相異且帶可辨識之字樣
let SECRET_STR = 'secretABC_7f3'
let SECRET_CJK = '機密值]注入[x'
let SECRET_NUM = 7654321 //字串欄收數值
let SECRET_DATE = new Date(Date.UTC(2031, 6, 7, 8, 9, 10)) //整數欄收Date, String(v)含2031
let SECRET_TZ = 'secretTZ_9q1'
let SECRET_FN = function secretFn() {
    return 1
} //function值(函式名為可辨識字樣, String(fn)含其原始碼)


//cvFind回傳之where物件以Symbol鍵Op.and包裝各條件
function andOf(where) {
    return where[Sequelize.Op.and]
}


function msgOf(f) {
    try {
        f()
    }
    catch (e) {
        return e && e.message
    }
    return null
}


//以字串碼點窮舉比對敏感值是否出現於訊息(不依賴單一子字串)
function leaks(msg, tokens) {
    return tokens.filter((t) => String(msg).indexOf(t) >= 0)
}


describe('unit-cvfind-noecho', function() {

    after(async function() {
        await sq.close()
    })

    describe('RD6 純量值不回顯(chkScalar三處: 主鍵欄、浮動時間、一般欄)', function() {

        //[spec: RD6/K9] 訊息不帶值, 保留欄型與路徑: `invalid find: value does not match column type [int] at [find.i.$gt]`
        let cases = [
            ['整數欄$gt收字串', { i: { $gt: SECRET_STR } }, {}, 'invalid find: value does not match column type [int] at [find.i.$gt]', [SECRET_STR]],
            ['整數欄直給字串', { i: SECRET_STR }, {}, 'invalid find: value does not match column type [int] at [find.i]', [SECRET_STR]],
            ['整數欄$in之第2元素', { i: { $in: [1, SECRET_STR] } }, {}, 'invalid find: value does not match column type [int] at [find.i.$in[1]]', [SECRET_STR]],
            ['整數欄收含]與CJK之字串', { i: SECRET_CJK }, {}, 'invalid find: value does not match column type [int] at [find.i]', [SECRET_CJK, '機密', '注入']],
            ['整數欄收Date', { i: SECRET_DATE }, {}, 'invalid find: value does not match column type [int] at [find.i]', ['2031', 'GMT', 'Jul']],
            ['整數欄收true', { i: true }, {}, 'invalid find: value does not match column type [int] at [find.i]', ['true']],
            ['字串欄收數值', { s: SECRET_NUM }, {}, 'invalid find: value does not match column type [str] at [find.s]', [String(SECRET_NUM)]],
            ['DOUBLE欄收字串', { p: SECRET_STR }, {}, 'invalid find: value does not match column type [num] at [find.p]', [SECRET_STR]],
            ['DECIMAL欄收字串(帶scale)', { dec: SECRET_STR }, {}, 'invalid find: value does not match column type [num] with scale [2] at [find.dec]', [SECRET_STR]],
            ['DATE欄(預設)收字串', { d: SECRET_TZ }, {}, 'invalid find: value does not match column type [date] at [find.d]', [SECRET_TZ]],
            ['DATE欄(local)收字串', { d: SECRET_TZ }, { dateNoTz: 'local' }, 'invalid find: value does not match column type [date] at [find.d]', [SECRET_TZ]],
            ['DATE欄(floating)收字串', { d: SECRET_TZ }, { dateNoTz: 'floating' }, 'invalid find: value does not match column type [date] at [find.d]', [SECRET_TZ]],
            ['DATE欄(floating)收不存在之日期字串', { d: '2026-02-30T00:00:00Z' }, { dateNoTz: 'floating' }, 'invalid find: value does not match column type [date] at [find.d]', ['2026-02-30']],
            ['DATE欄(floating)$in之第1元素', { d: { $in: [new Date(0), SECRET_TZ] } }, { dateNoTz: 'floating' }, 'invalid find: value does not match column type [date] at [find.d.$in[1]]', [SECRET_TZ]],
            ['主鍵欄(整數)收字串', { id: SECRET_STR }, { pk: 'id' }, 'invalid find: value does not match column type [int] at [find.id]', [SECRET_STR]],
            ['主鍵欄(整數)$in之元素', { id: { $in: [SECRET_CJK] } }, { pk: 'id' }, 'invalid find: value does not match column type [int] at [find.id.$in[0]]', [SECRET_CJK, '機密']],
            ['主鍵欄(DECIMAL, 帶scale)收字串', { dec: SECRET_STR }, { pk: 'dec' }, 'invalid find: value does not match column type [num] with scale [2] at [find.dec]', [SECRET_STR]],
            //非有限數值與非純量(bigint、symbol、function)於公開入口由上游先拒收(訊息亦只帶型別與路徑); chkScalar內同類之二條訊息屬縱深防禦, 以scanErrArgs守門(見下)
            ['整數欄收NaN', { i: NaN }, {}, 'invalid find: number is not finite at [find.i]', ['NaN']],
            ['DOUBLE欄$in之Infinity', { p: { $in: [1, Infinity] } }, {}, 'invalid find: number is not finite at [find.p.$in[1]]', ['Infinity']],
            ['主鍵欄(整數)收-Infinity', { id: -Infinity }, { pk: 'id' }, 'invalid find: number is not finite at [find.id]', ['Infinity']],
            ['整數欄收bigint', { i: 7654321n }, {}, 'invalid find: unsupported value type [bigint] at [find.i]', ['7654321']],
            ['字串欄收Symbol', { s: Symbol('secretSym') }, {}, 'invalid find: unsupported value type [symbol] at [find.s]', ['secretSym']],
            ['字串欄$in收function', { s: { $in: [SECRET_FN] } }, {}, 'invalid find: unsupported value type [function] at [find.s.$in[0]]', ['secretFn']],
        ]
        for (let [label, find, extra, expected, tokens] of cases) {
            it(`${label}: 訊息固定且不含條件值`, function() {
                let m = msgOf(() => cvFind(find, { ...ctx, ...extra }))
                assert.ok(m !== null, '應拒收而未拒收')
                assert.strictEqual(m, expected, `訊息應為固定詞彙, 實得: ${m}`)
                assert.deepStrictEqual(leaks(m, tokens), [], `訊息不得含條件值, 實得: ${m}`)
            })
        }

        //[spec: RD6 不改既有行為] 合法值照舊通過, 回傳之where物件不變
        it('合法值仍通過(整數、字串、日期、主鍵、DECIMAL)', function() {
            assert.deepStrictEqual(andOf(cvFind({ i: 5 }, ctx)), [{ i: 5 }])
            assert.deepStrictEqual(andOf(cvFind({ s: 'x' }, ctx)), [{ s: 'x' }])
            assert.deepStrictEqual(andOf(cvFind({ id: '12' }, { ...ctx, pk: 'id' })), [{ id: 12 }])
            assert.deepStrictEqual(andOf(cvFind({ dec: '12.5' }, ctx)), [{ dec: '12.5' }])
            let r = andOf(cvFind({ d: '2026-01-02T03:04:05Z' }, { ...ctx, dateNoTz: 'floating' }))
            assert.ok(r[0].d instanceof Date)
        })

    })

    describe('RD6 ctx.dateNoTz之時區值不回顯', function() {

        let EXPECTED = 'invalid ctx: dateNoTz must be \'local\', \'floating\' or undefined'
        let bad = [
            ['字串', SECRET_TZ, [SECRET_TZ]],
            ['大小寫不同', 'LOCAL', ['LOCAL']],
            ['含CJK與括號', SECRET_CJK, [SECRET_CJK, '機密']],
            ['數值', 8675309, ['8675309']],
            ['布林', true, ['true']],
            ['物件', { secretKey: 'v' }, ['secretKey', 'object']],
            ['null', null, ['null']],
            ['Symbol', Symbol('secretSym'), ['secretSym']],
            ['無原型物件(String()會拋TypeError)', Object.create(null), []],
            ['toString會拋錯之物件', {
                toString() {
                    throw new Error('secretBoom')
                },
            }, ['secretBoom']],
        ]
        for (let [label, v, tokens] of bad) {
            it(`${label}: 拒收且訊息固定、不含該值`, function() {
                let m = msgOf(() => cvFind({ i: 1 }, { ...ctx, dateNoTz: v }))
                assert.ok(m !== null, '應拒收而未拒收')
                assert.strictEqual(m, EXPECTED, `訊息應為固定詞彙, 實得: ${m}`)
                assert.deepStrictEqual(leaks(m, tokens), [], `訊息不得含該值, 實得: ${m}`)
            })
        }

        it('合法值(undefined、local、floating)仍受理', function() {
            assert.deepStrictEqual(andOf(cvFind({ i: 1 }, { ...ctx, dateNoTz: undefined })), [{ i: 1 }])
            assert.deepStrictEqual(andOf(cvFind({ i: 1 }, { ...ctx, dateNoTz: 'local' })), [{ i: 1 }])
            assert.deepStrictEqual(andOf(cvFind({ i: 1 }, { ...ctx, dateNoTz: 'floating' })), [{ i: 1 }])
        })

    })

    describe('RD6 守門: cvFind.mjs之訊息模板不得內插條件值', function() {

        //以AST掃描全檔之模板字串: 內插式之子樹含識別字v(條件值)、ctx(呼叫端設定)、String(…)呼叫、.toString成員者即違規
        //盲點: 值先存入他名變數再內插者以識別字v/ctx為界, 改名者須同步更新FORBID_IDS; 以字串串接(+)組訊息者不在模板掃描內, 由下方scanErrArgs(掃err第一引數)補上
        let FORBID_IDS = ['v', 'ctx']

        //isBad, 運算式之子樹是否含條件值(v)、呼叫端設定(ctx)、String(…)呼叫或.toString成員
        let isBad = (ex) => nodesOf(ex).some((s) => {
            if (s.type === 'Identifier' && FORBID_IDS.includes(s.name)) {
                return true
            }
            if (s.type === 'CallExpression' && s.callee.type === 'Identifier' && s.callee.name === 'String') {
                return true
            }
            if (s.type === 'MemberExpression' && !s.computed && s.property.name === 'toString') {
                return true
            }
            return false
        })

        //scanErrArgs, 另掃err(…)呼叫之第一引數(訊息): 子樹含條件值等者即違規, 不分模板字串、串接(+)或其他組法, 回傳違規位置[{ line }];
        //補scanTemplates只掃模板字串之盲點(變異: err('number must be finite [' + v + ']', path)於模板掃描下無從發現, 該二站點於cvFind公開入口亦走不到: 上游cvOrmFind已先拒收非有限數值與非純量)
        function scanErrArgs(text) {
            let hits = []
            for (let s of nodesOf(parseModule(text))) {
                if (s.type === 'CallExpression' && s.callee.type === 'Identifier' && s.callee.name === 'err' && s.arguments.length >= 1 && isBad(s.arguments[0])) {
                    hits.push({ line: s.loc.start.line })
                }
            }
            return hits
        }

        //回傳違規之模板字串位置[{ line, fn }], fn為最內層之具名函式宣告名(無則null)
        function scanTemplates(text) {
            let ast = parseModule(text)
            let hits = []
            let visit = (node, fn) => {
                if (!node || typeof node.type !== 'string') {
                    return
                }
                let cur = node.type === 'FunctionDeclaration' && node.id ? node.id.name : fn
                if (node.type === 'TemplateLiteral') {
                    for (let ex of node.expressions) {
                        if (isBad(ex)) {
                            hits.push({ line: node.loc.start.line, fn: cur })
                        }
                    }
                }
                for (let k of Object.keys(node)) {
                    if (k === 'loc') {
                        continue
                    }
                    let c = node[k]
                    if (Array.isArray(c)) {
                        c.forEach((x) => visit(x, cur))
                    }
                    else if (c && typeof c.type === 'string') {
                        visit(c, cur)
                    }
                }
            }
            visit(ast, null)
            return hits
        }

        //ALLOW, 非訊息之模板字串(以函式名釘住內插式數): isWrittenDayExisting以String(ym[0])、String(ym[1])(年與月)補零組日期字串餵isday, 非錯誤訊息, 共2個內插式
        let ALLOW = { isWrittenDayExisting: 2 }

        //盲點自測: 各寫法之正例須抓得到(含CRLF夾具)
        let fixtures = [
            ['${v}', 'err(`number must be finite, got [${v}]`, path)'],
            ['${String(v)}', 'err(`value [${String(v)}] bad`, path)'],
            ['${Object.prototype.toString.call(v)}', 'err(`got [${Object.prototype.toString.call(v)}]`, path)'],
            ['${String(ctx.dateNoTz)}', 'throw ownErr(`got [${String(ctx.dateNoTz)}]`)'],
            ['${ctx.dateNoTz}', 'throw ownErr(`got [${ctx.dateNoTz}]`)'],
            ['巢狀模板', 'err(`a ${k ? `x ${v}` : \'\'}`, path)'],
            ['先存變數再用', 'let m = `bad ${String(v)}`\nerr(m, path)'],
            ['.toString()成員', 'err(`bad ${x.toString()}`, path)'],
            ['CRLF夾具', 'let a = 1\r\nerr(`bad [${v}]`, path)\r\nlet b = 2\r\n'],
        ]
        for (let [label, code] of fixtures) {
            it(`自測: 抓得到 ${label}`, function() {
                assert.ok(scanTemplates(code).length >= 1, `掃描器漏抓: ${label}`)
            })
        }
        it('自測: 不誤報路徑、欄型與刻度之內插', function() {
            let code = 'err(`value does not match column type [${kind}]${scale !== null ? ` with scale [${scale}]` : \'\'}`, path)\r\nlet p = `${path}.${k}`\r\n'
            assert.deepStrictEqual(scanTemplates(code), [])
        })

        it('掃描範圍: 讀到cvFind.mjs且模板字串多於10個(範圍壞掉時為0)', function() {
            let text = fs.readFileSync(new URL('../src/cvFind.mjs', import.meta.url), 'utf8')
            let n = nodesOf(parseModule(text)).filter((x) => x.type === 'TemplateLiteral').length
            assert.ok(n > 10, `模板字串數異常: ${n}`)
        })

        it('src/cvFind.mjs 之模板字串皆不內插條件值(v)、ctx、String()、toString', function() {
            let text = fs.readFileSync(new URL('../src/cvFind.mjs', import.meta.url), 'utf8')
            let hits = scanTemplates(text)
            let viol = hits.filter((h) => h.fn === null || !Object.prototype.hasOwnProperty.call(ALLOW, h.fn))
            assert.deepStrictEqual(viol, [], `cvFind.mjs第 ${viol.map((h) => h.line).join(', ')} 行之模板字串內插條件值或呼叫端設定(K9: 訊息不得回顯值)`)
            //允許之站點數須恰等於釘住之數(多或少皆失敗)
            for (let [fn, n] of Object.entries(ALLOW)) {
                assert.strictEqual(hits.filter((h) => h.fn === fn).length, n, `${fn}之允許站點數`)
            }
        })

        //err(…)第一引數之掃描: 各寫法之正例須抓得到, 反例(路徑、欄型、刻度、固定字串)不誤報
        let errFixtures = [
            ['字串串接條件值', 'err(\'number must be finite [\' + v + \']\', path)'],
            ['串接String(v)', 'err(\'bad \' + String(v), path)'],
            ['concat', 'err(\'bad \'.concat(v), path)'],
            ['直接傳條件值', 'err(v, path)'],
            ['串接ctx之成員', 'err(\'bad \' + ctx.dateNoTz, path)'],
            ['串接.toString()', 'err(\'bad \' + x.toString(), path)'],
            ['三元式之分支', 'err(k ? \'a\' : \'b \' + v, path)'],
            ['CRLF夾具', 'let a = 1\r\nerr(\'x [\' + v + \']\', path)\r\n'],
        ]
        for (let [label, code] of errFixtures) {
            it(`自測(err第一引數): 抓得到 ${label}`, function() {
                assert.strictEqual(scanErrArgs(code).length, 1, `掃描器漏抓: ${label}`)
            })
        }
        it('自測(err第一引數): 不誤報固定字串、欄型與刻度之模板、第二引數之路徑', function() {
            let code = 'err(\'number must be finite\', path)\r\nerr(`value does not match column type [${kind}]`, path)\r\nerr(\'null is not allowed here\', `${path}[${i}]`)\r\nlet m = \'x \' + v\r\n'
            assert.deepStrictEqual(scanErrArgs(code), [])
        })

        it('掃描範圍: cvFind.mjs內err(…)呼叫多於15個(範圍壞掉時為0)', function() {
            let text = fs.readFileSync(new URL('../src/cvFind.mjs', import.meta.url), 'utf8')
            let n = nodesOf(parseModule(text)).filter((x) => x.type === 'CallExpression' && x.callee.type === 'Identifier' && x.callee.name === 'err').length
            assert.ok(n > 15, `err呼叫數異常: ${n}`)
        })

        it('src/cvFind.mjs 之err(…)第一引數皆不含條件值(v)、ctx、String()、toString(不分模板或串接)', function() {
            let text = fs.readFileSync(new URL('../src/cvFind.mjs', import.meta.url), 'utf8')
            let hits = scanErrArgs(text)
            assert.deepStrictEqual(hits, [], `cvFind.mjs第 ${hits.map((h) => h.line).join(', ')} 行之err第一引數含條件值或呼叫端設定(K9: 訊息不得回顯值)`)
        })

        it('自測: 允許表只依函式名, 他函式內之同形站點仍違規', function() {
            let code = 'function isWrittenDayExisting() { return `${String(a)}` }\nfunction other() { return `${String(a)}` }\r\n'
            let hits = scanTemplates(code)
            assert.deepStrictEqual(hits.map((h) => h.fn), ['isWrittenDayExisting', 'other'])
        })

    })

})
