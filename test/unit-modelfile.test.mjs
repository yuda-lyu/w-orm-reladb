import fs from 'fs'
import path from 'path'
import assert from 'assert'
import JSON5 from 'json5'
import get from 'lodash-es/get.js'
import Sequelize from 'sequelize'
import isFileName from 'wsemi/src/isFileName.mjs'
import getDiag from 'wsemi/src/getDiag.mjs'
import genModelsByTabs from '../src/genModelsByTabs.mjs'
import { DANGER, INJ, wellFormed } from './tools/dangerStrs.mjs'
import { runJsModel, DT_KEYS } from './tools/modelVm.mjs'


//第1204項(rd1204): genModelsByTabs寫入模型檔之外來文字(表名、欄名、型別名)一律經單一出口轉為字串字面值, 不拒收含引號、反斜線、換行、U+2028與U+2029之名稱(欄名), 表名須為有效檔名
//規格句(任務書裁示1、2):
//  S1 產出之js模型檔載入成功, 表名、欄名與輸入原文逐字相同, 載入環境之全域未被設定(執行外來文字即現形為新增之全域鍵)
//  S2 json模型為先建物件再序列化, 以json5解析(importModels所用之同一解析器)驗結構
//  S3 型別名須為sequelize之DataTypes之既有鍵, 否則同步throw固定詞彙(不回顯值), 不寫出任何檔
//  S4 表名不是有效檔名(wsemi之isFileName, 另含孤立代理字元)者整批拒絕固定詞彙(不回顯名稱, 以筆數與序號定位), 先於建立資料夾: 夾內夾外皆無檔
//  S5 TEXT型別之主鍵改為STRING並發出提示(原意, 原程式比對恆假)
//  S6 無跨呼叫累積之狀態; 欄名或表名之字樣不被當成權杖取代
//  S7 寫檔失敗與建立資料夾失敗以同步throw固定詞彙表達(診斷輸出照舊先寫出); 同批內先全部組好再寫, 已寫出者不回復
//  S8 平常名稱之產出與修前逐位元組相同(golden取自修前版)
//  S9 檔案文字層: 須跳脫之字元(C0、DEL、C1、方向標記、行分隔與段分隔、雙向控制字元、孤立代理)不原樣出現於檔內; 成對代理與中文原樣; 簡寫跳脫(往返測試分不出跳脫與原樣, 故另釘; 字元層級之寫法見unit-jsstr)
//  S10 tabs或欄位清單為陣列: 鍵一律轉字串(表名與欄名為索引字串)
//  S11 輸出資料夾本身為指向資料夾之連結: 視為已存在, 檔寫入連結目標
//  S12 以importModels與真實sequelize載入(端對端)

let BASE = 'test/_tmp/unit-modelfile'
let seq = 0
let nextDir = () => `${BASE}/c${++seq}`

let mkDiag = () => {
    let rec = []
    let diag = getDiag({ funLog: (label, safe, detail) => rec.push({ label, safe, detail }) }, { safeKeys: ['name', 'type'] })
    return { diag, rec }
}

let msgName = (m, n, i) => `invalid table name: not usable as a file name (${m} of ${n} tables, first at index ${i}), no model file written`
let msgType = (m, n, i, j) => `invalid type: not a sequelize DataTypes name (${m} of ${n} fields, first at table index ${i}, field index ${j}), no model file written`

let okName = (s) => isFileName(s) && wellFormed(s)

let readAll = (fd) => {
    let r = {}
    for (let f of fs.readdirSync(fd)) {
        r[f] = fs.readFileSync(`${fd}/${f}`, 'utf8')
    }
    return r
}

let throwsFixed = (fn, msg, tag) => {
    let e = null
    try {
        fn()
    }
    catch (err) {
        e = err
    }
    assert.ok(e !== null, `${tag}: 未拋錯`)
    assert.strictEqual(e.message, msg, tag)
    return e
}

let F_ID = { type: 'STRING', pk: true }
let EXPECT_FIELD = (dt, pk = false) => ({ type: { dt }, primaryKey: pk, allowNull: !pk, autoIncrement: false, comment: null })


describe('unit-modelfile', function() {

    before(function() {
        fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        fs.mkdirSync(BASE, { recursive: true })
    })

    after(function() {
        fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })


    describe('S1 js模型: 表名(define與tableName兩處)', function() {
        for (let [label, s] of DANGER) {
            it(`表名[${label}]`, function() {
                let dir = nextDir()
                let fd = `${dir}/models`
                let { diag } = mkDiag()
                let tabs = { [s]: { id: F_ID, v: 'TEXT' } }
                if (!okName(s)) {
                    throwsFixed(() => genModelsByTabs(fd, tabs, { type: 'js' }, diag), msgName(1, 1, 0), label)
                    assert.ok(!fs.existsSync(dir), '拒收時不得建立資料夾')
                    return
                }
                genModelsByTabs(fd, tabs, { type: 'js' }, diag)
                assert.deepStrictEqual(fs.readdirSync(fd), [`${s}.js`])
                let r = runJsModel(fs.readFileSync(`${fd}/${s}.js`, 'utf8'))
                assert.deepStrictEqual(r.added, [], `載入環境之全域被設定: ${r.added.join(',')}`)
                assert.strictEqual(r.calls.length, 1)
                assert.strictEqual(r.calls[0].name, s, 'define之表名須與輸入逐字相同')
                assert.deepStrictEqual({ ...r.calls[0].options }, { tableName: s }, 'tableName須與輸入逐字相同')
                assert.deepStrictEqual(Object.keys(r.calls[0].attrs), ['id', 'v'])
            })
        }
    })


    describe('S1 js模型: 欄名', function() {
        for (let [label, s] of DANGER) {
            if (s === 'id') {
                continue
            }
            it(`欄名[${label}]`, function() {
                let dir = nextDir()
                let fd = `${dir}/models`
                let { diag } = mkDiag()
                genModelsByTabs(fd, { t1: { id: F_ID, [s]: 'TEXT', z: 'INTEGER' } }, { type: 'js' }, diag)
                let r = runJsModel(fs.readFileSync(`${fd}/t1.js`, 'utf8'))
                assert.deepStrictEqual(r.added, [], `載入環境之全域被設定: ${r.added.join(',')}`)
                assert.strictEqual(r.calls.length, 1)
                assert.deepStrictEqual(Object.keys(r.calls[0].attrs), ['id', s, 'z'], '欄名須與輸入逐字相同(含__proto__為自有鍵)')
                assert.deepStrictEqual({ ...r.calls[0].attrs[s] }, EXPECT_FIELD('TEXT'))
                assert.deepStrictEqual({ ...r.calls[0].attrs.z }, EXPECT_FIELD('INTEGER'))
                assert.deepStrictEqual({ ...r.calls[0].attrs.id }, EXPECT_FIELD('STRING', true))
                assert.strictEqual(r.calls[0].name, 't1')
            })
        }
    })


    describe('S2 json模型: 表名與欄名', function() {
        for (let [label, s] of DANGER) {
            it(`表名[${label}]`, function() {
                let dir = nextDir()
                let fd = `${dir}/models`
                let { diag } = mkDiag()
                let tabs = { [s]: { id: F_ID, v: 'TEXT' } }
                if (!okName(s)) {
                    throwsFixed(() => genModelsByTabs(fd, tabs, { type: 'json' }, diag), msgName(1, 1, 0), label)
                    assert.ok(!fs.existsSync(dir))
                    return
                }
                genModelsByTabs(fd, tabs, { type: 'json' }, diag)
                assert.deepStrictEqual(fs.readdirSync(fd), [`${s}.json`])
                let j = JSON5.parse(fs.readFileSync(`${fd}/${s}.json`, 'utf8'))
                assert.deepStrictEqual(Object.keys(j), ['table', 'fields', 'options'])
                assert.strictEqual(j.table, s)
                assert.strictEqual(j.options.tableName, s)
                assert.deepStrictEqual(Object.keys(j.fields), ['id', 'v'])
            })
            if (s === 'id') {
                continue
            }
            it(`欄名[${label}]`, function() {
                let dir = nextDir()
                let fd = `${dir}/models`
                let { diag } = mkDiag()
                genModelsByTabs(fd, { t1: { id: F_ID, [s]: 'TEXT', z: 'INTEGER' } }, { type: 'json' }, diag)
                let text = fs.readFileSync(`${fd}/t1.json`, 'utf8')
                let j = JSON5.parse(text)
                assert.deepStrictEqual(Object.keys(j.fields), ['id', s, 'z'], '欄名須與輸入逐字相同')
                assert.deepStrictEqual({ ...j.fields[s] }, { type: 'DataTypes.TEXT', primaryKey: false, allowNull: true, autoIncrement: false, comment: null })
                assert.strictEqual(j.table, 't1')
                //孤立代理字元於utf8檔無法保存, 須以跳脫寫出(檔內無孤立代理字元)
                assert.ok(wellFormed(text), '檔內不得含孤立代理字元(寫入utf8時會被改寫)')
            })
        }
    })


    describe('S3 型別名須為DataTypes之既有鍵', function() {
        let valid = DT_KEYS.filter((k) => typeof Sequelize.DataTypes[k] === 'function')

        it('DataTypes之函數型鍵(含鍵名帶空白者)皆可: js載入成功、json經lodash之get取回該型別', function() {
            assert.ok(valid.length >= 30 && valid.indexOf('DOUBLE PRECISION') >= 0, `valid: ${valid.length}`)
            for (let k of valid) {
                let dir = nextDir()
                let { diag } = mkDiag()
                genModelsByTabs(`${dir}/m`, { t1: { id: F_ID, c: k } }, { type: 'js' }, diag)
                let r = runJsModel(fs.readFileSync(`${dir}/m/t1.js`, 'utf8'))
                assert.deepStrictEqual(r.added, [])
                assert.deepStrictEqual({ ...r.calls[0].attrs.c }, EXPECT_FIELD(k), k)
                genModelsByTabs(`${dir}/m`, { t1: { id: F_ID, c: { type: k } } }, { type: 'json' }, diag)
                let j = JSON5.parse(fs.readFileSync(`${dir}/m/t1.json`, 'utf8'))
                assert.strictEqual(j.fields.c.type, `DataTypes.${k}`)
                assert.strictEqual(get(Sequelize, j.fields.c.type, null), Sequelize.DataTypes[k], k)
            }
        })

        let bads = [
            ...DANGER.map(([label, s]) => [`danger:${label}`, s]),
            ['括號參數', 'STRING(100)'],
            ['小寫', 'string'],
            ['尾端空白', 'STRING '],
            ['前綴', 'DataTypes.STRING'],
            ['方言命名空間', 'postgres'],
            ['方言命名空間mssql', 'mssql'],
            ['原型鍵', 'constructor'],
            ['原型鍵toString', 'toString'],
            ['原型鍵hasOwnProperty', 'hasOwnProperty'],
            ['空字串', ''],
            ['數字', 5],
            ['布林', true],
            ['null', null],
            ['空物件', {}],
            ['陣列', ['STRING']],
            ['無type之描述物件', { pk: true }],
            ['type為非鍵之描述物件', { type: 'NOPE', pk: true }],
            ['函式', () => 'STRING'],
            ['Symbol', Symbol('STRING')],
        ]
        for (let [label, t] of bads) {
            it(`無效型別[${label}]: js與json皆同步throw固定詞彙, 不回顯值, 不寫任何檔`, function() {
                for (let type of ['js', 'json']) {
                    let dir = nextDir()
                    let { diag, rec } = mkDiag()
                    let tabs = { good: { id: F_ID }, t1: { a: 'TEXT', c: t } }
                    let e = throwsFixed(() => genModelsByTabs(`${dir}/m`, tabs, { type }, diag), msgType(1, 3, 1, 1), `${label}/${type}`)
                    assert.ok(!fs.existsSync(dir), '拒收時不得建立資料夾亦不寫任何檔(含同批較前之表)')
                    assert.deepStrictEqual(rec.map((v) => v.label), [], '整批拒收時不得有診斷輸出')
                    if (typeof t === 'string' && t.length > 3) {
                        assert.ok(e.message.indexOf(t) < 0, '訊息不得回顯值')
                    }
                }
            })
        }

        it('多個無效型別: 以筆數與首個之序號定位', function() {
            let dir = nextDir()
            let { diag } = mkDiag()
            throwsFixed(() => genModelsByTabs(`${dir}/m`, { a: { x: 'STRING', y: 'NOPE' }, b: { z: 'NOPE2', w: 'INTEGER', v: 'NOPE3' } }, {}, diag), msgType(3, 5, 0, 1), '多個')
        })
    })


    describe('S4 表名須為有效檔名: 整批拒絕固定詞彙, 先於建立資料夾', function() {
        let names = [['上層穿越', '../esc'], ['含/', 'a/b'], ['含反斜線', 'a\\b'], ['空字串', ''], ['單點', '.'], ['雙點', '..'], ['含NUL', 'a\0b'], ['孤立代理', 'a\ud800b'], ['絕對路徑', '/abs'], ['磁碟機路徑', 'C:\\x']]
        for (let [label, nm] of names) {
            for (let type of ['js', 'json']) {
                it(`${label}(${type}): 夾內夾外皆無檔, 資料夾未建立, 訊息不含名稱`, function() {
                    let dir = nextDir()
                    let fd = `${dir}/models`
                    let { diag, rec } = mkDiag()
                    let tabs = { good1: { id: F_ID }, [nm]: { id: F_ID }, good2: { id: F_ID } }
                    let e = throwsFixed(() => genModelsByTabs(fd, tabs, { type }, diag), msgName(1, 3, 1), label)
                    assert.ok(!fs.existsSync(dir), '資料夾不得建立(檢查先於建立資料夾)')
                    assert.ok(!fs.existsSync(`${BASE}/esc.${type}`) && !fs.existsSync(`${dir}/esc.${type}`))
                    assert.deepStrictEqual(rec, [], '整批拒收時不得有診斷輸出')
                    if (nm.length > 2) {
                        assert.ok(e.message.indexOf(nm) < 0, '訊息不得回顯名稱')
                    }
                })
            }
        }

        it('多個無效表名: 筆數與首個序號', function() {
            let dir = nextDir()
            let { diag } = mkDiag()
            throwsFixed(() => genModelsByTabs(`${dir}/m`, { '../a': { id: F_ID }, 'ok': { id: F_ID }, 'b/c': { id: F_ID } }, {}, diag), msgName(2, 3, 0), '多個')
            assert.ok(!fs.existsSync(dir))
        })

        it('無效表名與無效型別並存: 表名先判(同一固定詞彙之先後)', function() {
            let dir = nextDir()
            let { diag } = mkDiag()
            throwsFixed(() => genModelsByTabs(`${dir}/m`, { 'a/b': { x: 'NOPE' } }, {}, diag), msgName(1, 1, 0), '並存')
        })

        it('上層穿越: 以修前行為對照, 夾外之檔不得存在', function() {
            let dir = nextDir()
            let { diag } = mkDiag()
            assert.throws(() => genModelsByTabs(`${dir}/models`, { '../escaped_rd2': { id: F_ID } }, { type: 'js' }, diag))
            assert.ok(!fs.existsSync(`${dir}/escaped_rd2.js`), '夾外不得有檔')
        })
    })


    describe('S5 TEXT主鍵改為STRING並提示(RD1)', function() {
        let NOTICE = 'Can not use TEXT type for primary key. It will change type to STRING automatically.'

        it('js: 主鍵TEXT→STRING且提示一次; 非主鍵TEXT維持; 描述物件之type為TEXT而pk為假者維持', function() {
            let dir = nextDir()
            let { diag, rec } = mkDiag()
            genModelsByTabs(`${dir}/m`, { t1: { id: { type: 'TEXT', pk: true }, s: 'TEXT', k: { type: 'TEXT', pk: false } } }, { type: 'js' }, diag)
            let r = runJsModel(fs.readFileSync(`${dir}/m/t1.js`, 'utf8'))
            assert.deepStrictEqual({ ...r.calls[0].attrs.id }, EXPECT_FIELD('STRING', true))
            assert.deepStrictEqual({ ...r.calls[0].attrs.s }, EXPECT_FIELD('TEXT'))
            assert.deepStrictEqual({ ...r.calls[0].attrs.k }, EXPECT_FIELD('TEXT'))
            assert.deepStrictEqual(rec.map((v) => v.label), [NOTICE, 'generate file:'], '提示先於該表之generate file')
        })

        it('json: 同上', function() {
            let dir = nextDir()
            let { diag, rec } = mkDiag()
            genModelsByTabs(`${dir}/m`, { t1: { id: { type: 'TEXT', pk: true }, s: 'TEXT' } }, { type: 'json' }, diag)
            let j = JSON5.parse(fs.readFileSync(`${dir}/m/t1.json`, 'utf8'))
            assert.strictEqual(j.fields.id.type, 'DataTypes.STRING')
            assert.strictEqual(j.fields.s.type, 'DataTypes.TEXT')
            assert.deepStrictEqual(rec.map((v) => v.label), [NOTICE, 'generate file:'])
        })

        it('提示逐表於該表寫檔前發出(順序不變)', function() {
            let dir = nextDir()
            let { diag, rec } = mkDiag()
            genModelsByTabs(`${dir}/m`, { a: { id: { type: 'TEXT', pk: true } }, b: { id: { type: 'TEXT', pk: true } } }, {}, diag)
            assert.deepStrictEqual(rec.map((v) => v.label), [NOTICE, 'generate file:', NOTICE, 'generate file:'])
            assert.deepStrictEqual(rec.filter((v) => v.label === 'generate file:').map((v) => v.safe.name), ['a', 'b'])
        })
    })


    describe('S6 無跨呼叫累積之狀態; 字樣不被當成權杖取代', function() {
        it('前一次呼叫用過TEXT, 後一次之欄名為"DataTypes.TEXT"字樣者保持為字串', function() {
            let dir = nextDir()
            let { diag } = mkDiag()
            genModelsByTabs(`${dir}/a`, { a1: { x: 'TEXT', y: 'DOUBLE', z: 'DATE' } }, {}, diag)
            genModelsByTabs(`${dir}/b`, { b1: { 'id': F_ID, 'DataTypes.TEXT': 'STRING', '"DataTypes.DATE"': 'STRING', 'DataTypes.DOUBLE': 'INTEGER' } }, {}, diag)
            let r = runJsModel(fs.readFileSync(`${dir}/b/b1.js`, 'utf8'))
            assert.deepStrictEqual(r.added, [])
            assert.deepStrictEqual(Object.keys(r.calls[0].attrs), ['id', 'DataTypes.TEXT', '"DataTypes.DATE"', 'DataTypes.DOUBLE'])
            assert.deepStrictEqual({ ...r.calls[0].attrs['DataTypes.TEXT'] }, EXPECT_FIELD('STRING'))
            assert.deepStrictEqual({ ...r.calls[0].attrs['DataTypes.DOUBLE'] }, EXPECT_FIELD('INTEGER'))
        })

        it('欄名含{name}與{fields}字樣: 表名與欄名皆原文, 不被後一次取代', function() {
            let dir = nextDir()
            let { diag } = mkDiag()
            genModelsByTabs(`${dir}/m`, { 't{fields}x': { 'id': F_ID, '{name}': 'TEXT', '{fields}': 'TEXT' } }, {}, diag)
            let r = runJsModel(fs.readFileSync(`${dir}/m/t{fields}x.js`, 'utf8'))
            assert.strictEqual(r.calls[0].name, 't{fields}x')
            assert.deepStrictEqual({ ...r.calls[0].options }, { tableName: 't{fields}x' })
            assert.deepStrictEqual(Object.keys(r.calls[0].attrs), ['id', '{name}', '{fields}'])
        })

        it('同一程序內連續多次呼叫之產出與單獨呼叫逐位元組相同', function() {
            let tabs = { t1: { id: F_ID, a: 'TEXT', b: 'DOUBLE' } }
            let { diag } = mkDiag()
            let out = []
            for (let k = 0; k < 3; k++) {
                let dir = nextDir()
                genModelsByTabs(`${dir}/m`, { zzz: { q: 'DATE', r: 'BOOLEAN' } }, {}, diag) //穿插他次呼叫
                genModelsByTabs(`${dir}/m`, tabs, {}, diag)
                out.push(fs.readFileSync(`${dir}/m/t1.js`, 'utf8'))
            }
            assert.strictEqual(out[0], out[1])
            assert.strictEqual(out[1], out[2])
        })
    })


    describe('S7 寫檔失敗與建立資料夾失敗: 同步throw固定詞彙, 診斷輸出先寫出', function() {
        it('寫檔失敗: throw固定詞彙(含序號與已寫出筆數); save file catch先寫出; 已寫出者留存、其後之表不寫', function() {
            let dir = nextDir()
            let fd = `${dir}/m`
            fs.mkdirSync(`${fd}/t2.js`, { recursive: true }) //以同名資料夾使writeFileSync失敗(EISDIR)
            let { diag, rec } = mkDiag()
            let tabs = { t1: { id: F_ID }, t2: { id: F_ID }, t3: { id: F_ID } }
            let e = throwsFixed(() => genModelsByTabs(fd, tabs, { type: 'js' }, diag), 'can not write model file (file 2 of 3, 1 written before it)', 'write')
            assert.ok(e.message.indexOf('t2') < 0 && e.message.indexOf('EISDIR') < 0)
            assert.ok(fs.existsSync(`${fd}/t1.js`) && fs.statSync(`${fd}/t1.js`).isFile(), '已寫出者不回復')
            assert.ok(!fs.existsSync(`${fd}/t3.js`), '失敗後之表不寫')
            assert.deepStrictEqual(rec.map((v) => v.label), ['generate file:', 'save file catch'])
            assert.strictEqual(rec[1].safe.errCode, 'EISDIR')
            assert.strictEqual(rec[1].safe.name, 't2')
            assert.strictEqual(rec[1].safe.type, 'js')
        })

        it('既有之模型檔與他檔為硬連結: 只取代模型檔, 另一名稱之內容不變', function() {
            let fd = nextDir()
            fs.mkdirSync(fd, { recursive: true })
            fs.writeFileSync(`${fd}/keep.txt`, 'keep', 'utf8')
            fs.linkSync(`${fd}/keep.txt`, `${fd}/t1.js`)
            let { diag } = mkDiag()
            genModelsByTabs(fd, { t1: { id: F_ID } }, { type: 'js' }, diag)
            assert.strictEqual(fs.readFileSync(`${fd}/keep.txt`, 'utf8'), 'keep')
            assert.ok(fs.readFileSync(`${fd}/t1.js`, 'utf8').indexOf('module.exports') >= 0)
        })

        it('建立資料夾失敗(fd為既有檔案): throw固定詞彙, 不寫任何檔', function() {
            let dir = nextDir()
            fs.mkdirSync(dir, { recursive: true })
            let fd = `${dir}/isfile`
            fs.writeFileSync(fd, 'x', 'utf8')
            let { diag, rec } = mkDiag()
            throwsFixed(() => genModelsByTabs(fd, { t1: { id: F_ID } }, {}, diag), 'invalid fd: can not create the folder', 'mkdir')
            assert.strictEqual(fs.readFileSync(fd, 'utf8'), 'x')
            assert.deepStrictEqual(rec, [])
        })

        it('tabs為空: 建立資料夾而不寫檔(維持既有行為)', function() {
            let dir = nextDir()
            let { diag } = mkDiag()
            genModelsByTabs(`${dir}/m`, {}, {}, diag)
            assert.deepStrictEqual(fs.readdirSync(`${dir}/m`), [])
        })

        it('組內容階段失敗(後一表型別無效): 同批較前之表亦不寫出(先全部組好再寫)', function() {
            let dir = nextDir()
            let { diag, rec } = mkDiag()
            assert.throws(() => genModelsByTabs(`${dir}/m`, { a: { id: { type: 'TEXT', pk: true } }, b: { x: 'NOPE' } }, {}, diag))
            assert.ok(!fs.existsSync(dir))
            assert.deepStrictEqual(rec, [], 'TEXT主鍵提示亦不得先行發出')
        })
    })


    describe('S8 平常名稱之產出與修前逐位元組相同(golden取自修前版)', function() {
        let G = JSON.parse(fs.readFileSync('test/tools/modelGolden.json', 'utf8'))

        it('js與json: 英數、底線、中文、空白、單引號之表名與欄名', function() {
            let dir = nextDir()
            let { diag } = mkDiag()
            genModelsByTabs(`${dir}/m`, G.tabs, { type: 'js' }, diag)
            genModelsByTabs(`${dir}/m`, G.tabs, { type: 'json' }, diag)
            assert.deepStrictEqual(Object.keys(readAll(`${dir}/m`)).sort(), Object.keys(G.gold).sort())
            for (let [f, c] of Object.entries(G.gold)) {
                assert.strictEqual(fs.readFileSync(`${dir}/m/${f}`, 'utf8'), c, f)
            }
        })

        it('golden之鑑別力: 含TEXT與非TEXT、主鍵與非主鍵、空欄位表、含單引號之欄名', function() {
            let s = Object.values(G.gold).join('\n') //取原文(JSON.stringify會把內層引號轉義而找不到)
            assert.ok(s.indexOf('DataTypes.TEXT') >= 0 && s.indexOf('DataTypes.STRING') >= 0 && s.indexOf('"primaryKey": true') >= 0 && s.indexOf('"o\'k"') >= 0 && s.indexOf('empty1') >= 0)
        })
    })


    describe('S9 檔案文字層: 須跳脫之字元不原樣出現在檔內(往返測試分不出跳脫與原樣, 故另釘)', function() {
        //檔內不得原樣出現者: C0(扣除換行、CR、tab不會出現於本檔之輸出, 一併列入)、DEL、C1、方向標記、行分隔與段分隔、雙向控制字元
        // eslint-disable-next-line no-control-regex
        let RAW_FILE = /[\x00-\x1f\x7f-\x9f\u{61c}\u{200e}\u{200f}\u{2028}\u{2029}\u{202a}-\u{202e}\u{2066}-\u{2069}]/u
        let strip = (t) => t.replace(/\r?\n/g, '') //樣板之換行不計
        let check = (text, label) => {
            assert.ok(!RAW_FILE.test(strip(text)), `${label}: 檔內有原樣之須跳脫字元`)
            assert.ok(wellFormed(text), `${label}: 檔內有孤立代理字元`)
            assert.ok(text.indexOf('\u{fffd}') < 0, `${label}: 檔內有U+FFFD(孤立代理字元被改寫之痕跡)`)
        }

        for (let [label, s] of DANGER) {
            it(`欄名[${label}]: js與json檔皆無原樣之須跳脫字元`, function() {
                let dir = nextDir()
                let { diag } = mkDiag()
                genModelsByTabs(`${dir}/m`, { t1: { id: F_ID, [s]: 'TEXT' } }, { type: 'js' }, diag)
                genModelsByTabs(`${dir}/m`, { t1: { id: F_ID, [s]: 'TEXT' } }, { type: 'json' }, diag)
                check(fs.readFileSync(`${dir}/m/t1.js`, 'utf8'), 'js')
                check(fs.readFileSync(`${dir}/m/t1.json`, 'utf8'), 'json')
            })
            if (!okName(s)) {
                continue
            }
            it(`表名[${label}]: js與json檔皆無原樣之須跳脫字元`, function() {
                let dir = nextDir()
                let { diag } = mkDiag()
                genModelsByTabs(`${dir}/m`, { [s]: { id: F_ID } }, { type: 'js' }, diag)
                genModelsByTabs(`${dir}/m`, { [s]: { id: F_ID } }, { type: 'json' }, diag)
                check(fs.readFileSync(`${dir}/m/${s}.js`, 'utf8'), 'js')
                check(fs.readFileSync(`${dir}/m/${s}.json`, 'utf8'), 'json')
            })
        }

        it('成對之代理字元(emoji)與中文於檔內原樣(不寫為\\uXXXX對)', function() {
            let dir = nextDir()
            let { diag } = mkDiag()
            let s = '使用者\u{1F600}'
            genModelsByTabs(`${dir}/m`, { t1: { id: F_ID, [s]: 'TEXT' } }, { type: 'js' }, diag)
            genModelsByTabs(`${dir}/m`, { t1: { id: F_ID, [s]: 'TEXT' } }, { type: 'json' }, diag)
            assert.ok(fs.readFileSync(`${dir}/m/t1.js`, 'utf8').indexOf(`"${s}"`) >= 0)
            assert.ok(fs.readFileSync(`${dir}/m/t1.json`, 'utf8').indexOf(`'${s}'`) >= 0)
        })

        it('簡寫跳脫(換行、tab、反斜線)於js檔內為\\n、\\t、\\\\', function() {
            let dir = nextDir()
            let { diag } = mkDiag()
            let k = 'a\nb\tc\\d'
            genModelsByTabs(`${dir}/m`, { t1: { id: F_ID, [k]: 'TEXT' } }, { type: 'js' }, diag)
            let t = fs.readFileSync(`${dir}/m/t1.js`, 'utf8')
            assert.ok(t.indexOf('"a\\nb\\tc\\\\d"') >= 0, '應為簡寫跳脫')
            assert.ok(t.indexOf('\\x0a') < 0 && t.indexOf('\\x09') < 0 && t.indexOf('\\x5c') < 0, '不得改寫為\\xHH')
        })
    })


    describe('S10 tabs為陣列: 鍵一律轉字串(表名為索引字串)', function() {
        it('js: 寫出0.js、1.js, define之表名為字串, 診斷之name為字串', function() {
            let dir = nextDir()
            let { diag, rec } = mkDiag()
            genModelsByTabs(`${dir}/m`, [{ id: F_ID, a: 'TEXT' }, { id: F_ID, b: 'INTEGER' }], { type: 'js' }, diag)
            assert.deepStrictEqual(fs.readdirSync(`${dir}/m`).sort(), ['0.js', '1.js'])
            let r0 = runJsModel(fs.readFileSync(`${dir}/m/0.js`, 'utf8'))
            let r1 = runJsModel(fs.readFileSync(`${dir}/m/1.js`, 'utf8'))
            assert.strictEqual(r0.calls[0].name, '0')
            assert.strictEqual(r1.calls[0].name, '1')
            assert.deepStrictEqual(Object.keys(r0.calls[0].attrs), ['id', 'a'])
            assert.deepStrictEqual(Object.keys(r1.calls[0].attrs), ['id', 'b'])
            let names = rec.filter((v) => v.label === 'generate file:').map((v) => v.safe.name)
            assert.deepStrictEqual(names, ['0', '1'], '診斷之name須為字串')
        })

        it('json: 寫出0.json、1.json, table為字串', function() {
            let dir = nextDir()
            let { diag } = mkDiag()
            genModelsByTabs(`${dir}/m`, [{ id: F_ID, a: 'TEXT' }, { id: F_ID, b: 'INTEGER' }], { type: 'json' }, diag)
            assert.deepStrictEqual(fs.readdirSync(`${dir}/m`).sort(), ['0.json', '1.json'])
            let j0 = JSON5.parse(fs.readFileSync(`${dir}/m/0.json`, 'utf8'))
            assert.strictEqual(j0.table, '0')
            assert.strictEqual(j0.options.tableName, '0')
            assert.deepStrictEqual(Object.keys(j0.fields), ['id', 'a'])
        })

        it('欄位清單為陣列: 欄名為索引字串', function() {
            let dir = nextDir()
            let { diag } = mkDiag()
            genModelsByTabs(`${dir}/m`, { t1: ['TEXT', 'INTEGER'] }, { type: 'js' }, diag)
            let r = runJsModel(fs.readFileSync(`${dir}/m/t1.js`, 'utf8'))
            assert.deepStrictEqual(Object.keys(r.calls[0].attrs), ['0', '1'])
        })
    })


    describe('S11 輸出資料夾本身為指向資料夾之連結: 視為已存在, 檔寫入連結目標(與前版相同)', function() {
        it('junction(非Windows為符號連結): 不throw, 檔落在目標夾, 移除連結後目標夾完好', function() {
            let dir = nextDir()
            let real = `${dir}/real`
            let link = `${dir}/link`
            fs.mkdirSync(real, { recursive: true })
            fs.symlinkSync(path.resolve(real), link, 'junction')
            let { diag } = mkDiag()
            try {
                genModelsByTabs(link, { t1: { id: F_ID } }, { type: 'js' }, diag)
                assert.deepStrictEqual(fs.readdirSync(real), ['t1.js'], '檔須寫入連結目標')
            }
            finally {
                fs.unlinkSync(link) //只移除連結本身
            }
            assert.deepStrictEqual(fs.readdirSync(real), ['t1.js'], '移除連結後目標夾須完好')
        })
    })


    describe('S12 以importModels與真實sequelize載入(端對端)', function() {
        it('js與json: 含引號、反斜線、換行、U+2028之欄名經真實sequelize定義後屬性名逐字相同', async function() {
            let { default: importModels } = await import('../src/importModels.mjs')
            let cols = ['o\'k', 'q"k', 'b\\s', 'n\nl', 's\u2028p', 'u\u202ev', 'a b', '使用者']
            for (let type of ['js', 'json']) {
                let dir = nextDir()
                let { diag } = mkDiag()
                let fields = { id: F_ID }
                for (let c of cols) {
                    fields[c] = 'STRING'
                }
                genModelsByTabs(`${dir}/m`, { 'o\'brien 表': fields }, { type }, diag)
                let sq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false, define: { timestamps: false } })
                let models = await importModels(`${dir}/m`, sq, 'o\'brien 表', { type })
                let md = models['o\'brien 表']
                assert.deepStrictEqual(Object.keys(md.rawAttributes), ['id', ...cols], type)
                assert.strictEqual(md.tableName, 'o\'brien 表')
                await sq.close()
            }
        })

        it('注入字樣之欄名經真實sequelize載入後不執行', async function() {
            let { default: importModels } = await import('../src/importModels.mjs')
            let dir = nextDir()
            let { diag } = mkDiag()
            let inj = `a': (${INJ}), 'b`
            genModelsByTabs(`${dir}/m`, { t1: { id: F_ID, [inj]: 'STRING' } }, { type: 'js' }, diag)
            let sq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false, define: { timestamps: false } })
            try {
                let models = await importModels(`${dir}/m`, sq, 't1', { type: 'js' })
                assert.deepStrictEqual(Object.keys(models.t1.rawAttributes), ['id', inj])
                assert.strictEqual(typeof globalThis.__INJ, 'undefined', '載入後全域被設定')
            }
            finally {
                delete globalThis.__INJ
                await sq.close()
            }
        })
    })

})
