import fs from 'fs'
import path from 'path'
import Module from 'module'
import assert from 'assert'
import Sequelize from 'sequelize'
import getDiag from 'wsemi/src/getDiag.mjs'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'
import wo from '../src/WOrmReladb.mjs'
import { parseModule, nodesOf } from './tools/astWalk.mjs'


//第1204項(rd1204)RD4: sqlcipher之PRAGMA key敘述中, 使用者名稱與密碼之單引號須以兩個單引號跳脫(SQL字串字面值之唯一跳脫規則)
//規格句:
//  S1 getPragmaKeySql(username, password)回傳 PRAGMA key = '<使用者名稱>:<密碼>', 其中每個單引號改為兩個單引號; 其餘字元(反斜線、換行、引號以外之符號、中文、空白)原樣
//  S2 組出之敘述中, 字面值內之單引號一律成對(不會提早結束字面值而使其後文字成為敘述)
//  S3 WOrmReladb僅經getPragmaKeySql組此敘述(src內他處不得再有PRAGMA key之組字), 且以username、password為引數
//  S4 組出之敘述於錯誤訊息中仍被診斷出口遮蔽(wsemi之pragmaKey樣式涵蓋成對單引號)
//  S5 initSequelize於sqlite加密時依序執行兩道PRAGMA(cipher_compatibility完成後才送PRAGMA key, 且送出者為轉義後之敘述), 任一道失敗即使init reject(不被當成功而續行)
//本機未安裝sqlcipher, 故不實跑加密連線; 以組出之敘述逐字比對與接線掃描代之, S5以sqlite3代替sqlcipher並替換Sequelize.prototype.query記錄兩道PRAGMA(不開啟sqlite連線)

let load = async () => {
    let m = await import('../src/getPragmaKeySql.mjs')
    return m.default
}

let cases = [
    ['一般', 'u', 'p', 'PRAGMA key = \'u:p\''],
    ['密碼含單引號', 'u', 'p\'w', 'PRAGMA key = \'u:p\'\'w\''],
    ['帳號含單引號', 'o\'k', 'pw', 'PRAGMA key = \'o\'\'k:pw\''],
    ['兩者皆含', 'o\'k', 'p\'w', 'PRAGMA key = \'o\'\'k:p\'\'w\''],
    ['連續單引號', 'u', 'a\'\'b', 'PRAGMA key = \'u:a\'\'\'\'b\''],
    ['單引號在首尾', 'u', '\'pw\'', 'PRAGMA key = \'u:\'\'pw\'\'\''],
    ['注入嘗試', 'u', 'x\'; DROP TABLE t; --', 'PRAGMA key = \'u:x\'\'; DROP TABLE t; --\''],
    ['反斜線與換行原樣', 'u', 'a\\b\nc', 'PRAGMA key = \'u:a\\b\nc\''],
    ['雙引號與空白原樣', 'u s', 'p"w x', 'PRAGMA key = \'u s:p"w x\''],
    ['中文原樣', '使用者', '密碼', 'PRAGMA key = \'使用者:密碼\''],
    ['冒號在密碼', 'u', 'a:b', 'PRAGMA key = \'u:a:b\''],
]

//字面值本體(去掉PRAGMA key = ' 與結尾之')
let bodyOf = (sql) => sql.slice('PRAGMA key = \''.length, -1)


//runEnc, 以sqlite3代替未安裝之@journeyapps/sqlcipher(Module._resolveFilename), 替換Sequelize.prototype.query使兩道PRAGMA各延遲20ms後依failOn(cipher|key|none)成功或失敗,
//記錄各PRAGMA送出時cipher_compatibility是否已完成(cipherDone); 其他敘述原樣; 不開啟sqlite連線; 回傳{ seen, err }(err為init之reject值, 無則null)
let runEnc = async (failOn, user, pw) => {
    let oldRes = Module._resolveFilename
    let oldQuery = Sequelize.prototype.query
    let sqlite3Path = Module.createRequire(path.resolve('package.json')).resolve('sqlite3')
    let seen = []
    let cipherDone = false
    Module._resolveFilename = function(request, ...rest) {
        return request === '@journeyapps/sqlcipher' ? sqlite3Path : oldRes.call(this, request, ...rest)
    }
    Sequelize.prototype.query = function(sql, ...rest) {
        if (typeof sql === 'string' && sql.indexOf('PRAGMA ') === 0) {
            let isKey = sql.indexOf('PRAGMA key') === 0
            seen.push({ sql, cipherDone })
            return new Promise((resolve, reject) => {
                setTimeout(() => {
                    if (!isKey) {
                        cipherDone = true
                    }
                    if (failOn === (isKey ? 'key' : 'cipher')) {
                        reject(new Error(`PRAGMA-FAIL-${failOn}`))
                    }
                    else {
                        resolve([[], 0])
                    }
                }, 20)
            })
        }
        return oldQuery.call(this, sql, ...rest)
    }
    try {
        let w = wo({ url: `sqlite://${user}:${pw}@:`, db: 'worm', cl: 'users', fdModels: './test/_tmp/pragmakey-wire/models', storage: './test/_tmp/pragmakey-wire/w.sqlite', useEncryption: true })
        let err = null
        try {
            await w.init()
        }
        catch (e) {
            err = e
        }
        return { seen, err }
    }
    finally {
        Module._resolveFilename = oldRes
        Sequelize.prototype.query = oldQuery
    }
}


describe('unit-pragmakey', function() {

    describe('S1 逐字比對', function() {
        for (let [label, u, p, expected] of cases) {
            it(label, async function() {
                let f = await load()
                assert.strictEqual(f(u, p), expected)
            })
        }
    })

    describe('S2 字面值內之單引號成對', function() {
        for (let [label, u, p] of cases) {
            it(label, async function() {
                let f = await load()
                let sql = f(u, p)
                assert.ok(sql.startsWith('PRAGMA key = \'') && sql.endsWith('\''), sql)
                let body = bodyOf(sql)
                //去掉成對之單引號後不得再有單引號
                assert.strictEqual(body.split('\'\'').join('').indexOf('\''), -1, `字面值內有未成對之單引號: ${sql}`)
                //還原後等於 使用者名稱:密碼
                assert.strictEqual(body.split('\'\'').join('\''), `${u}:${p}`)
            })
        }
    })

    describe('S3 接線: WOrmReladb僅經getPragmaKeySql組PRAGMA key敘述', function() {
        let dir = new URL('../src/', import.meta.url)
        let files = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') || f.endsWith('.js'))

        it('掃描範圍: src內之js檔數>5', function() {
            assert.ok(files.length > 5, `files: ${files.length}`)
        })

        it('除getPragmaKeySql.mjs外, src內之字串與模板字串皆不含PRAGMA key', function() {
            let hits = []
            for (let f of files) {
                if (f === 'getPragmaKeySql.mjs') {
                    continue
                }
                let ast = parseModule(fs.readFileSync(new URL(f, dir), 'utf8'))
                for (let n of nodesOf(ast)) {
                    let s = null
                    if (n.type === 'Literal' && typeof n.value === 'string') {
                        s = n.value
                    }
                    else if (n.type === 'TemplateElement') {
                        s = n.value.cooked
                    }
                    if (typeof s === 'string' && /PRAGMA\s+key\s*=/i.test(s)) {
                        hits.push(`${f}:${n.loc.start.line}`)
                    }
                }
            }
            assert.deepStrictEqual(hits, [])
        })

        it('WOrmReladb.mjs於initSequelize內恰一次呼叫getPragmaKeySql(username, password)', function() {
            let ast = parseModule(fs.readFileSync(new URL('WOrmReladb.mjs', dir), 'utf8'))
            let calls = nodesOf(ast).filter((n) => n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'getPragmaKeySql')
            assert.strictEqual(calls.length, 1)
            let a = calls[0].arguments
            assert.deepStrictEqual(a.map((x) => x.type === 'Identifier' ? x.name : x.type), ['username', 'password'])
        })
    })

    describe('S4 組出之敘述於錯誤訊息中被診斷出口遮蔽', function() {
        for (let [label, u, p] of cases.slice(0, 7)) {
            it(label, async function() {
                let f = await load()
                let sql = f(u, p)
                let diag = getDiag({ funLog: () => {} }, { secrets: getDiagSecrets({ username: u, password: p }), patterns: ['pragmaKey'] })
                let e = diag.err(new Error(`SQLITE_ERROR: near "x": syntax error in ${sql}`))
                let m = e.message
                for (let s of [p, `${u}:${p}`]) {
                    if (s.length >= 4) {
                        assert.ok(m.indexOf(s) < 0, `遮蔽後仍含[${s}]: ${m}`)
                    }
                }
            })
        }
    })

    describe('S5 initSequelize之加密設定: 兩道PRAGMA依序執行, 失敗即init reject', function() {

        it('PRAGMA key失敗: init以該錯誤reject(PRAGMA key須被await), 先cipher_compatibility後key, key為轉義後之敘述', async function() {
            let r = await runEnc('key', 'o\'k', 'p\'w')
            assert.deepStrictEqual(r.seen.map((v) => v.sql), ['PRAGMA cipher_compatibility = 4', 'PRAGMA key = \'o\'\'k:p\'\'w\''])
            assert.strictEqual(r.seen[1].cipherDone, true, 'PRAGMA key須於cipher_compatibility完成後才送出')
            assert.ok(r.err instanceof Error && r.err.message === 'PRAGMA-FAIL-key', String(r.err && r.err.message))
        })

        it('cipher_compatibility失敗: init以該錯誤reject, 且不送出PRAGMA key(cipher_compatibility須被await)', async function() {
            let r = await runEnc('cipher', 'u', 'p')
            assert.deepStrictEqual(r.seen.map((v) => v.sql), ['PRAGMA cipher_compatibility = 4'])
            assert.ok(r.err instanceof Error && r.err.message === 'PRAGMA-FAIL-cipher', String(r.err && r.err.message))
        })

    })

})
