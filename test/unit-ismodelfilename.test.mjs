/* eslint-disable no-new-wrappers */ //包裝物件(new String)為被測之輸入, 非筆誤
import fs from 'fs'
import assert from 'assert'
import Sequelize from 'sequelize'
import isFileName from 'wsemi/src/isFileName.mjs'
import isModelFileName from '../src/isModelFileName.mjs'
import importModels from '../src/importModels.mjs'


//第1238項: src/isModelFileName.mjs之判定(須為原始字串, 且為wsemi之isFileName所接受)
//第1238項前為isFileName(v) && chkOrmStr(v) === null; 孤立代理與NUL之判定已由wsemi之isFileName涵蓋(1.9.115起), 故移除chkOrmStr之第二道;
//但isFileName會把有限數字與bigint字串化而回true(實測: isFileName(123)、isFileName(0)、isFileName(10n)皆true), 本判定須維持[非字串一律false](原由chkOrmStr之not a string擋下)
//規格句:
//  S1 有效檔名(英數、空白、中文、含點、含單引號與成對代理)回true
//  S2 無效之字串(空、單點、雙點、含分隔字元、含NUL、含孤立代理)回false
//  S3 非字串(數字、bigint、null、undefined、物件、包裝物件、陣列、布林、Symbol、已撤銷之Proxy)一律false且不拋錯
//  S4 經importModels: 名稱為數字者reject固定詞彙, 同名之檔(123.js)不被載入執行

let BASE = 'test/_tmp/unit-ismodelfilename'
let FD = `${BASE}/models`
let MSG = 'invalid model name: not usable as a file name, no model file loaded'
let ch = (n) => String.fromCharCode(n)

let revoked = () => {
    let p = Proxy.revocable({}, {})
    p.revoke()
    return p.proxy
}


describe('unit-ismodelfilename', function() {

    before(function() {
        fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        fs.mkdirSync(FD, { recursive: true })
        //名稱為數字123時會被字串化為123.js: 檔存在而被載入即現形(全域旗標)
        fs.writeFileSync(`${FD}/123.js`, 'module.exports = function(sequelize, DataTypes) {\n    globalThis.__MFN1238 = 1\n    return sequelize.define(\'123\', { id: { type: DataTypes.STRING, primaryKey: true } }, { tableName: \'123\' })\n}\n', 'utf8')
    })

    afterEach(function() {
        delete globalThis.__MFN1238
    })

    after(function() {
        fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })


    it('S1 有效檔名回true', function() {
        for (let s of ['users', 'ok x', '使用者', 'a.b', 'a\'b', 'a\u{1F600}b', '..a', 'plain_1', '123']) {
            assert.strictEqual(isModelFileName(s), true, JSON.stringify(s))
        }
    })

    it('S2 無效之字串回false(孤立代理與NUL由wsemi之isFileName判定)', function() {
        for (let s of ['', '.', '..', 'a/b', 'a\\b', '../x', 'a\0b', `a${ch(0xd800)}b`, `a${ch(0xdc00)}b`, `${ch(0xdc00)}${ch(0xd800)}`, `a${ch(0xd800)}`]) {
            assert.strictEqual(isModelFileName(s), false, JSON.stringify(s))
        }
    })

    it('S3 非字串一律false且不拋錯(isFileName對有限數字與bigint回true, 此處須為false)', function() {
        //夾具之前提: isFileName會把這些值當成名稱(不成立即令測試失敗, 提示本判定之字串檢查已無意義或wsemi行為已變)
        assert.strictEqual(isFileName(123), true, '前提: isFileName(123)為true')
        assert.strictEqual(isFileName(0), true, '前提: isFileName(0)為true')
        assert.strictEqual(isFileName(10n), true, '前提: isFileName(10n)為true')
        for (let v of [123, 0, -1, 1.5, 10n, NaN, Infinity, null, undefined, {}, [], ['a'], true, false, Symbol('a'), new String('a'), Object('a'), () => 'a', revoked()]) {
            let r
            assert.doesNotThrow(() => {
                r = isModelFileName(v)
            }, `不拋錯: ${typeof v}`)
            assert.strictEqual(r, false, `${typeof v}`)
        }
    })

    it('S4 經importModels: 名稱為數字者reject固定詞彙, 同名之檔不被載入執行', async function() {
        for (let type of ['js', 'json']) {
            let sq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false, define: { timestamps: false } })
            try {
                let e = null
                try {
                    await importModels(FD, sq, 123, { type })
                }
                catch (err) {
                    e = err
                }
                assert.ok(e !== null, `${type}: 應reject`)
                assert.strictEqual(e.message, MSG, `${type}: 訊息應為固定詞彙`)
                assert.strictEqual(typeof globalThis.__MFN1238, 'undefined', `${type}: 123.js被載入執行`)
                assert.deepStrictEqual(Object.keys(sq.models), [])
            }
            finally {
                await sq.close()
            }
        }
    })

})
