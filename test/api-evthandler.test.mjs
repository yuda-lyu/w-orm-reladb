import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import assert from 'assert/strict'
import wo from '../src/WOrmReladb.mjs'


//監聽函數出錯不影響操作(rulebook R41; sqlite, 不需外部資料庫)
//規格句:
//  R41-1 change、error之每個監聽函數都被呼叫, 不因前者同步拋錯而中止; 引數與次數同未出錯時
//  R41-2 同步拋錯與回傳之原生Promise被拒絕者, 各輸出一次診斷(change handler threw、error handler threw, 摘要為mode與errType), 不成為未處理之拒絕
//  R41-3 操作之結果與資料庫內容不受影響(含交易內與逐筆發送者); 沒有監聽函數者不輸出
//  R41-4 監聽函數內呼叫本套件之函數而不等待者, 可正常完成
//情境於子行程執行(test/tools/evtScenario.mjs), 以process.on('unhandledRejection')計數


let fd = path.resolve('./test/_tmp/api-evthandler')


describe('監聽函數出錯(R41)', function() {

    let res = null

    before(async function() {
        fs.mkdirSync(fd, { recursive: true })
        let out = await new Promise((resolve, reject) => {
            execFile(process.execPath, ['./test/tools/evtScenario.mjs', path.join(fd, 'child')], { windowsHide: true, timeout: 120000, maxBuffer: 5e7 }, (err, stdout, stderr) => {
                if (err) {
                    reject(new Error(`${err.message}\n${stderr}`))
                    return
                }
                resolve(stdout)
            })
        })
        res = JSON.parse(out.split('\n').find((v) => v.startsWith('RESULT ')).slice(7))
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })

    it('全部情境結束後, 未處理之拒絕為0', function() {
        //R41-2
        assert.ok(res.cases.length >= 100, `情境數${res.cases.length}`)
        assert.equal(res.nUnhandled, 0)
    })

    it('操作之結果與資料庫內容同沒有監聽函數時, 沒有監聽函數者不輸出', function() {
        //R41-3
        for (let c of res.cases) {
            assert.deepEqual(c.r, c.base, c.name)
            assert.deepEqual(c.baseLogs, [], c.name)
        }
    })

    it('每個監聽函數都被呼叫, 所得之引數相同; once者只被呼叫一次', function() {
        //R41-1
        for (let c of res.cases) {
            let nOn = c.name.startsWith('save之') || c.name.startsWith('del之') ? 2 : 1 //逐筆發送者各兩次
            c.got.forEach((g, i) => {
                assert.equal(g.length, c.kinds[i][0] === 'once' ? 1 : nOn, `${c.name}, 第${i + 1}個`)
                assert.deepEqual(g, c.got[0].slice(0, g.length), c.name)
            })
        }
    })

    it('每次出錯各輸出一次診斷, 標籤與摘要固定, 細節為所拋之錯誤', function() {
        //R41-2
        for (let c of res.cases) {
            let nBad = c.kinds.reduce((n, [, k], i) => n + (k === 'bad' ? c.got[i].length : 0), 0)
            let own = c.logs.filter((v) => v[1].mode === c.mode)
            assert.equal(own.length, nBad, `${c.name}: ${JSON.stringify(c.logs)}`)
            for (let [lb, safe, msg] of own) {
                assert.equal(lb, `${c.ev} handler threw`)
                assert.deepEqual(safe, { mode: c.mode, errType: 'Error' })
                assert.ok(['sync boom', 'async boom'].includes(msg), msg)
            }
        }
    })

    it('預設輸出至console之去向與文字: 同步拋錯與拒絕者相同', function() {
        //R41-2
        assert.deepEqual(res.outs, [
            ['log', 'change handler threw', { mode: 'insert', errType: 'Error' }],
            ['log', 'change handler threw', { mode: 'insert', errType: 'Error' }],
            ['log', 'error handler threw', { mode: 'select', errType: 'Error' }],
            ['log', 'error handler threw', { mode: 'select', errType: 'Error' }],
        ])
    })

    for (let useStable of [true, false]) {
        it(`change之監聽函數內呼叫select而不等待(useStable為${useStable}): 操作與該查詢皆正常完成`, async function() {
            //R41-4
            let dir = path.join(fd, `sel-${useStable}`)
            fs.mkdirSync(dir, { recursive: true })
            fs.writeFileSync(path.join(dir, 'evsel.js'), 'module.exports = (sq, DT) => sq.define(\'evsel\', { id: { type: DT.STRING, primaryKey: true } }, { tableName: \'evsel\' })\n', 'utf8')
            let w = wo({ url: 'sqlite://:', db: 'worm', cl: 'evsel', fdModels: dir, storage: path.join(dir, 'w.sqlite'), useStable })
            w.on('error', () => {})
            await w.createStorage()
            let pms = []
            w.on('change', () => {
                pms.push(w.select())
            })
            assert.deepEqual(await w.insert([{ id: 'a' }, { id: 'b' }]), { n: 2, nInserted: 2, ok: 1 })
            assert.equal(pms.length, 1)
            assert.deepEqual((await pms[0]).map((v) => v.id).sort(), ['a', 'b'])
        })
    }

})
