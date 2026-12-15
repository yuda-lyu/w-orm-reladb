/* eslint-disable no-template-curly-in-string */ //夾具程式碼(以AST核對Promise.reject之引數形狀)含樣板字串之${}字樣, 非筆誤
import fs from 'fs'
import assert from 'assert'
import wo from '../src/WOrmReladb.mjs'
import { isOwnErr } from '../src/ownErr.mjs'
import { parseModule, nodesOf } from './tools/astWalk.mjs'


//第1204項(rd1204)RD7: genTransaction於未初始化(無sequelize)時之reject值由字串改為Error物件(本套件之固定詞彙錯誤, ownErr登記), 訊息維持invalid sequelize
//依據: 本套件各函數之固定詞彙reject皆為Error物件(ownErr, R-DIAG D3; 如invalid find、invalid data), 僅此一處為字串; dspec〈輸入參數之檢測機制〉§5.1「reject值依套件宣告之單一型式」
//規格句:
//  S1 genTransaction於未init時reject, 值為Error且訊息恰為invalid sequelize, 並為ownErr所登記者(不經診斷出口遮蔽)
//  S2 src內不得再有以字串字面值或模板字串呼叫Promise.reject之處

describe('unit-rejectshape', function() {

    it('S1 genTransaction未init: reject為ownErr登記之Error, 訊息invalid sequelize', async function() {
        let w = wo({ url: 'sqlite://u:p@:', storage: 'test/_tmp/unit-rejectshape/x.sqlite' })
        let got = null
        let thrown = false
        try {
            got = await w.genTransaction()
        }
        catch (err) {
            thrown = true
            got = err
        }
        assert.ok(thrown, '應reject')
        assert.ok(got instanceof Error, `reject值應為Error, 實得: ${typeof got}`)
        assert.strictEqual(got.message, 'invalid sequelize')
        assert.ok(isOwnErr(got), '應為ownErr登記之固定詞彙錯誤')
        assert.ok(!fs.existsSync('test/_tmp/unit-rejectshape/x.sqlite'), '不應建立資料庫檔')
    })

    it('S2 src內無以字串字面值或模板字串呼叫Promise.reject', function() {
        let dir = new URL('../src/', import.meta.url)
        let files = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') || f.endsWith('.js'))
        assert.ok(files.length > 5)
        let hits = []
        for (let f of files) {
            let ast = parseModule(fs.readFileSync(new URL(f, dir), 'utf8'))
            for (let n of nodesOf(ast)) {
                if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed &&
                    n.callee.object.type === 'Identifier' && n.callee.object.name === 'Promise' && n.callee.property.name === 'reject') {
                    let a = n.arguments[0]
                    if (a && ((a.type === 'Literal' && typeof a.value === 'string') || a.type === 'TemplateLiteral')) {
                        hits.push(`${f}:${n.loc.start.line}`)
                    }
                }
            }
        }
        assert.deepStrictEqual(hits, [])
    })

    it('S2自測: 掃描法抓得到字串與模板字串之Promise.reject', function() {
        let ast = parseModule('Promise.reject(\'x\')\nPromise.reject(`a${b}`)\nPromise.reject(new Error(\'x\'))\r\nPromise.reject(e)')
        let n = nodesOf(ast).filter((x) => {
            if (!(x.type === 'CallExpression' && x.callee.type === 'MemberExpression' && x.callee.object.name === 'Promise' && x.callee.property.name === 'reject')) {
                return false
            }
            let a = x.arguments[0]
            return (a.type === 'Literal' && typeof a.value === 'string') || a.type === 'TemplateLiteral'
        })
        assert.strictEqual(n.length, 2)
    })

    after(function() {
        fs.rmSync('test/_tmp/unit-rejectshape', { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })

})
