import fs from 'fs'
import path from 'path'
import Module from 'module'
import { EventEmitter } from 'events'
import assert from 'assert/strict'
import Sequelize from 'sequelize'
import wo from '../src/WOrmReladb.mjs'
import { mkRevoked } from './tools/hostile.mjs'


//不連資料庫之單元測試(rulebook R33、R30、R7):
//  R33 insert多筆包交易之例外: postgres與加密之sqlite維持逐筆自動提交(呼叫端給交易者用該交易); insertBulk於加密之sqlite不包交易, 於postgres仍包; 死結重做只限mssql
//      sqlite自開之交易不論成敗, 皆關閉其連線並等其完成才返回, 且自連線表移除該交易之鍵; 關閉失敗者仍返回原結果並輸出一則診斷, 接收函數於提交、回復之前掛上而用畢移除; 死結之判定於讀取即拋錯之值為否, 不取代原錯誤
//      所給之交易其任一層(所給者本身、中間層、最外層)已結束: 五個寫入函數皆整批reject; 傳給sequelize者一律為所給交易(或所開SAVEPOINT)之替身, 呼叫端之交易樹不變; 連線之uuid於落定前還原
//      最外層於呼叫進行中結束而連線表仍以其id存著同一條連線者: uuid仍有值(提交或回復尚在進行)則還原為最外層之id; uuid為undefined則等該連線關閉並移除該鍵, 關閉失敗而仍開啟者放回連線表; 最外層不是交易物件者, 不讀取亦不改動其connection
//      等待關閉期間: 關閉之回呼停住者推動其佇列而返回; 其間關閉實例者看得到該連線, 並等其結果(已關閉者成功而不重複關閉, 仍開啟者再關一次而得其錯誤)
//      insert多筆與insertBulk開SAVEPOINT所改之連線之uuid於結束後還原, 所給者不是交易物件者亦同; 其間已釋放或已為他人所用者不動
//  R30 opt.url之埠號須為1至65535之整數, 不合者建構時拋錯; 合者以整數交sequelize; opt.modelType非js、json者用預設js
//  R7  error事件之文字與逐筆err同一出處: 外來值之文字(含toJSON所給者、資料庫所給之原因)皆遮憑證; 固定詞彙不遮
//mssql之驅動(tedious)已安裝, init不連線; postgres之驅動(pg)與@journeyapps/sqlcipher皆未安裝: 前者以空殼模組、後者以sqlite3代替(Module._resolveFilename), 且Sequelize.prototype.query換成替身, 不連線、不開檔


let FD = './test/_tmp/unit-insert-tx'
let PG = path.resolve(FD, 'pgStub.cjs')
let settle = (pm) => pm.then((v) => ({ v })).catch((err) => ({ err, rejected: true }))


//withDrivers, 以替身提供未安裝之驅動, 並令全部查詢直接成功; 結束後還原
let withDrivers = async (fn) => {
    let oldRes = Module._resolveFilename
    let oldQuery = Sequelize.prototype.query
    let sqlite3Path = Module.createRequire(path.resolve('package.json')).resolve('sqlite3')
    Module._resolveFilename = function(request, ...rest) {
        if (request === 'pg') {
            return PG
        }
        return request === '@journeyapps/sqlcipher' ? sqlite3Path : oldRes.call(this, request, ...rest)
    }
    Sequelize.prototype.query = async () => [[], 0]
    try {
        return await fn()
    }
    finally {
        Module._resolveFilename = oldRes
        Sequelize.prototype.query = oldQuery
    }
}


//SQ, 交易物件所屬sequelize之替身: 只供產生替身之id(每次不同, 首碼v)
let nId = 0
let SQ = { getQueryInterface: () => ({ queryGenerator: { generateTransactionId: () => `v${++nId}` } }) }


//run, 於替身實例上執行寫入函數, createErr為函數時以該批第幾次新增(由1起)與至此傳給sequelize之各交易物件(同回傳之txs)為引數取得要拋之錯誤, 回傳null者不拋;
//closeHow為關閉連線之結果: ok為成功; misuse為已關閉(回呼SQLITE_MISUSE); cberr為回呼SQLITE_BUSY; event為不回呼而以error事件送出; early為提交或回復期間即送出error事件(同sequelize於其內呼叫之close失敗), 其後之關閉成功;
//回傳{ log, r, evs, conns, nListen, diags, txs }: log依序記開啟交易(tx, 附外層)、create、bulkCreate(附所用之交易)、commit、rollback、關閉交易所用之連線(close);
//evs為error事件之文字, conns為結束後連線表所餘之鍵, nListen為結束後自開交易之連線上所餘之error接收函數個數, diags為診斷輸出, txs為傳給sequelize之各交易物件(開啟者之外層與各次新增所用者)
//rollback與close皆晚一輪才完成: 未等待其完成者, log之次序或內容即不同
let run = (ex, fn, data, { transaction = null, createErr = null, commitErr = null, closeHow = 'ok' } = {}) => withDrivers(async () => {
    let diags = []
    let txs = []
    let funLog = (lb, safe, detail) => {
        diags.push([lb, safe, detail && detail.message])
    }
    let w = wo({ db: 'worm', cl: 'tins', fdModels: FD, storage: `${FD}/w.sqlite`, funLog, ...ex })
    let evs = []
    w.on('error', (mode, dt, msg) => {
        evs.push(msg)
    })
    let ins = await w.init()
    let log = []
    let nCall = 0
    let throwErr = () => {
        nCall++
        let e = typeof createErr === 'function' ? createErr(nCall, txs) : createErr
        if (e) {
            throw e
        }
    }
    let nameOf = (t) => (t ? t.name : null)
    let later = () => new Promise((resolve) => setImmediate(resolve))
    let mkConnErr = (code) => Object.assign(new Error(`${code}: unable to close`), { code })
    let conn = (name) => Object.assign(new EventEmitter(), {
        open: true,
        close(cb) {
            later().then(() => {
                log.push(`close ${name}`)
                this.open = ['event', 'cberr'].includes(closeHow) //關閉失敗者仍開啟
                if (closeHow === 'event') {
                    this.emit('error', mkConnErr('SQLITE_BUSY'))
                    return
                }
                cb({ misuse: mkConnErr('SQLITE_MISUSE'), cberr: mkConnErr('SQLITE_BUSY') }[closeHow] || null)
            })
        },
    })
    let early = () => {
        if (closeHow === 'early') {
            connTx.emit('error', mkConnErr('SQLITE_BUSY')) //無人接收者由此拋出
        }
    }
    let connections = { own: conn('own'), user: conn('user') }
    let connTx = conn('own')
    let md = {
        rawAttributes: ins.mds.tins.rawAttributes,
        sequelize: {
            connectionManager: { connections },
            transaction: async (o) => {
                let t = { name: 'own', id: 'own', finished: undefined, connection: connTx, sequelize: SQ }
                t.commit = async () => {
                    log.push('commit')
                    early()
                    t.finished = 'commit' //同sequelize: 不論成敗皆視為已結束
                    if (commitErr) {
                        throw commitErr
                    }
                }
                t.rollback = async () => {
                    await later()
                    log.push('rollback')
                    early()
                }
                log.push(['tx', nameOf(o.transaction)])
                txs.push(o.transaction)
                return t
            },
        },
        create: async (v, setting) => {
            log.push(['create', v.id, nameOf(setting.transaction)])
            txs.push(setting.transaction)
            throwErr()
        },
        bulkCreate: async (vs, setting) => {
            log.push(['bulkCreate', vs.length, nameOf(setting.transaction)])
            txs.push(setting.transaction)
            throwErr()
        },
    }
    let r = await settle(w[fn](data, { instance: { mds: { tins: md }, err: null }, ...(transaction ? { transaction } : {}) }))
    await ins.close()
    return { log, r, evs, conns: Object.keys(connections), nListen: connTx.listenerCount('error'), diags, txs }
})


let ENC = { url: 'sqlite://user1:pass1', useEncryption: true }
let PGU = { url: 'postgres://user1:pass1@localhost:5432' }
let LITE = { url: 'sqlite://:' }
let MS = { url: 'mssql://user1:pass1@localhost:1433' }
let TWO = [{ id: 'a' }, { id: 'b' }]
let USER_TX = { name: 'user', id: 'x', savepoints: [], sequelize: SQ }


describe('unit-insert-tx', function() {

    before(function() {
        fs.mkdirSync(FD, { recursive: true })
        fs.writeFileSync(PG, 'module.exports = { Client: class {}, types: { getTypeParser: function() {}, setTypeParser: function() {} } }\n', 'utf8')
        fs.writeFileSync(`${FD}/tins.js`, 'module.exports = function(sequelize, DataTypes) {\n    return sequelize.define(\'tins\', { id: { type: DataTypes.STRING, primaryKey: true } }, { tableName: \'tins\' })\n}\n', 'utf8')
    })

    after(function() {
        fs.rmSync(FD, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })


    describe('insert、insertBulk包交易之條件(R33)', function() {

        for (let [name, ex] of [['postgres', PGU], ['加密之sqlite', ENC]]) {

            it(`insert多筆於${name}: 不開交易, 逐筆自動提交`, async function() {
                let { log, r } = await run(ex, 'insert', TWO)
                assert.deepEqual(r.v, { n: 2, nInserted: 2, ok: 1 }, String(r.err))
                assert.deepEqual(log, [['create', 'a', null], ['create', 'b', null]])
            })

            it(`insert多筆於${name}而呼叫端給交易: 各筆皆用該交易`, async function() {
                let { log } = await run(ex, 'insert', TWO, { transaction: USER_TX })
                assert.deepEqual(log, [['create', 'a', 'user'], ['create', 'b', 'user']])
            })

        }

        it('insert多筆於一般sqlite: 開交易並提交, 等其連線關閉才返回; 單筆不開交易, 呼叫端給交易者用該交易且不關閉', async function() {
            assert.deepEqual((await run(LITE, 'insert', TWO)).log, [['tx', null], ['create', 'a', 'own'], ['create', 'b', 'own'], 'commit', 'close own'])
            assert.deepEqual((await run(LITE, 'insert', TWO, { transaction: USER_TX })).log, [['tx', 'user'], ['create', 'a', 'own'], ['create', 'b', 'own'], 'commit'])
            assert.deepEqual((await run(LITE, 'insert', [{ id: 'a' }])).log, [['create', 'a', null]])
            assert.deepEqual((await run(LITE, 'insert', { id: 'a' }, { transaction: USER_TX })).log, [['create', 'a', 'user']])
        })

        it('insertBulk: 加密之sqlite不開交易(呼叫端給交易者用該交易); postgres仍開交易', async function() {
            assert.deepEqual((await run(ENC, 'insertBulk', TWO)).log, [['bulkCreate', 2, null]])
            assert.deepEqual((await run(ENC, 'insertBulk', TWO, { transaction: USER_TX })).log, [['bulkCreate', 2, 'user']])
            assert.deepEqual((await run(PGU, 'insertBulk', TWO)).log, [['tx', null], ['bulkCreate', 2, 'own'], 'commit'])
        })

        it('提交失敗: 交易已結束故不再回復, 關閉該交易之連線並自連線表移除後以原錯誤reject', async function() {
            let commitErr = new Error('commit failed')
            let { log, r, conns } = await run(LITE, 'insert', TWO, { commitErr })
            assert.equal(r.err, commitErr)
            assert.deepEqual(log, [['tx', null], ['create', 'a', 'own'], ['create', 'b', 'own'], 'commit', 'close own'])
            assert.deepEqual(conns, ['user'])
        })

        for (let fn of ['insert', 'insertBulk']) {

            let busy = [['sequelize close failed', { mode: fn, errType: 'Error', errCode: 'SQLITE_BUSY' }, 'SQLITE_BUSY: unable to close']]
            for (let [closeHow, what, exp] of [
                ['event', '關閉連線失敗(只送出error事件而不回呼)', busy],
                ['cberr', '關閉連線失敗(經回呼)', busy],
                ['early', '提交或回復期間即送出關閉失敗之error事件, 其後關閉成功', []],
                ['misuse', '連線先前已關閉(SQLITE_MISUSE)', []],
                ['ok', '關閉連線成功', []],
            ]) {
                it(`${fn}: ${what}: 仍返回原結果或原錯誤, 診斷輸出${exp.length}則, 接收函數用畢移除而不留於該連線, 連線不留於連線表`, async function() {
                    let ok = await run(LITE, fn, TWO, { closeHow })
                    assert.deepEqual(ok.r.v, { n: 2, nInserted: 2, ok: 1 }, String(ok.r.err))
                    assert.deepEqual([ok.log.at(-1), ok.nListen, ok.evs, ok.diags, ok.conns], ['close own', 0, [], exp, ['user']])
                    let createErr = new Error('create failed')
                    let ng = await run(LITE, fn, TWO, { closeHow, createErr })
                    assert.equal(ng.r.err, createErr)
                    assert.deepEqual([ng.log.at(-1), ng.nListen, ng.evs, ng.diags, ng.conns], ['close own', 0, ['create failed'], exp, ['user']])
                })
            }

        }

        it('失敗時關閉連線只限sqlite之自開交易: 呼叫端給交易者不關閉', async function() {
            let createErr = new Error('create failed')
            let { log, r, conns } = await run(LITE, 'insert', TWO, { createErr, transaction: USER_TX })
            assert.equal(r.err, createErr)
            assert.deepEqual(log, [['tx', 'user'], ['create', 'a', 'own'], 'rollback'])
            assert.deepEqual(conns, ['own', 'user'])
        })

        //chain, 由外而內depth層之交易鏈, 回傳各層(首個為最外層); isTx為false者各層皆不是交易物件(不是Sequelize.Transaction之實例)
        let chain = (depth, isTx = true) => {
            let mkOne = (o) => Object.assign(Object.create(isTx ? Sequelize.Transaction.prototype : Object.prototype), USER_TX, { savepoints: [] }, o)
            let ts = [mkOne({})]
            for (let k = 1; k < depth; k++) {
                ts.push(mkOne({ name: `n${k}`, parent: ts[k - 1] }))
            }
            return ts
        }

        it('呼叫端給交易(最外層或巢狀深度1至3): SAVEPOINT開在所給者之替身上, 寫入用該SAVEPOINT之替身; 替身另有自己之id、name、savepoints, 其餘沿用, finished之讀寫皆及於本體; 呼叫端之各層不變', async function() {
            for (let depth of [1, 2, 3, 4]) {
                for (let fn of ['insert', 'insertBulk']) {
                    let ts = chain(depth)
                    let given = ts.at(-1)
                    let snap = () => ts.map((t) => [t.id, t.name, [...t.savepoints], t.finished])
                    let s0 = snap()
                    let { log, txs } = await run(LITE, fn, TWO, { transaction: given })
                    assert.deepEqual(log[0], ['tx', given.name])
                    assert.deepEqual(snap(), s0)
                    for (let [v, raw] of [[txs[0], given], [txs[1], null]]) {
                        assert.ok(Object.hasOwn(v, 'id') && /^v\d+$/.test(v.id), v.id)
                        assert.ok(Object.hasOwn(v, 'name') && Object.hasOwn(v, 'savepoints'))
                        assert.deepEqual(v.savepoints, [])
                        if (raw !== null) {
                            assert.ok(v !== raw && Object.getPrototypeOf(v) === raw && v.parent === raw.parent)
                        }
                        let body = Object.getPrototypeOf(v)
                        body.finished = 'a'
                        assert.equal(v.finished, 'a')
                        v.finished = 'b'
                        assert.equal(body.finished, 'b')
                    }
                    assert.notEqual(txs[0].id, txs[1].id)
                }
            }
        })

        it('呼叫端未給交易: 以所開之交易本身寫入', async function() {
            for (let fn of ['insert', 'insertBulk']) {
                let { txs } = await run(LITE, fn, TWO)
                assert.deepEqual([txs[0], txs[1].id, Object.hasOwn(txs[1], 'commit')], [undefined, 'own', true])
            }
        })

        it('以替身再呼叫本套件(hook內傳入options.transaction): 所給之替身與其上所開之SAVEPOINT皆以本體判定是否已結束, 訊息之id為本體者', async function() {
            let { txs } = await run(LITE, 'insert', TWO, { transaction: chain(2)[1] })
            let r1 = await run(LITE, 'insert', TWO, { transaction: txs[0] })
            assert.deepEqual(r1.r.v, { n: 2, nInserted: 2, ok: 1 }, String(r1.r.err))
            let r2 = await run(LITE, 'insert', TWO, { transaction: txs[1] })
            assert.deepEqual(r2.evs, ['commit has been called on this transaction(own), you can no longer use it'], '前次呼叫所開之SAVEPOINT已結束')
            txs[0].parent.finished = 'rollback'
            let r3 = await run(LITE, 'insert', TWO, { transaction: txs[0] })
            assert.deepEqual(r3.evs, ['rollback has been called on this transaction(x), you can no longer use it'])
        })

        it('連線之uuid: 五個寫入函數於落定前還原為最外層交易之id; 最外層已結束而不在連線表者、沒有連線者、不是交易物件者皆不動', async function() {
            for (let [fn, data] of [['insert', { id: 'a' }], ['insert', TWO], ['insertBulk', TWO], ['save', TWO], ['del', TWO], ['delAll', {}]]) {
                for (let ex of [LITE, PGU, ENC]) {
                    let ts = chain(3)
                    ts[0].id = 'root'
                    ts[0].connection = { uuid: 'changed' }
                    await run(ex, fn, data, { transaction: ts[2] })
                    assert.equal(ts[0].connection.uuid, 'root', fn)
                    let nRead = 0
                    let ps = chain(3, false)
                    let connection = { uuid: 'changed' }
                    Object.defineProperty(ps[0], 'connection', {
                        get: () => {
                            nRead++
                            return connection
                        },
                    })
                    await run(ex, fn, data, { transaction: ps[2] })
                    assert.deepEqual([nRead, connection], [0, { uuid: 'changed' }], fn)
                }
            }
            let ts = chain(1)
            ts[0].connection = { uuid: undefined }
            let createErr = () => {
                ts[0].finished = 'rollback' //同驅動層於死結時所為: 交易已結束而連線已釋放
                return new Error('x')
            }
            await run(PGU, 'insert', TWO, { transaction: ts[0], createErr })
            assert.equal(ts[0].connection.uuid, undefined)
        })

        it('insert多筆與insertBulk之SAVEPOINT所改之連線之uuid: 所給者不是交易物件者亦於結束後還原為原值, 成敗皆然; 已釋放(undefined)或已為他人所用者不動', async function() {
            for (let fn of ['insert', 'insertBulk']) {
                for (let [what, setUuid, exp] of [
                    ['所給者之替身', (txs) => txs[0].id, 'u0'],
                    ['SAVEPOINT之替身', (txs) => txs[1].id, 'u0'],
                    ['已釋放', () => undefined, undefined],
                    ['已為他人所用', () => 'other', 'other'],
                ]) {
                    for (let err of [null, new Error('boom')]) {
                        let given = chain(1, false)[0]
                        given.connection = { uuid: 'u0' }
                        let createErr = (n, txs) => {
                            given.connection.uuid = setUuid(txs)
                            return err
                        }
                        let { r } = await run(LITE, fn, TWO, { transaction: given, createErr })
                        assert.equal(r.err, err || undefined)
                        assert.deepEqual(given.connection, { uuid: exp }, `${fn} ${what}`)
                    }
                }
            }
        })

        //[情形, 連線表之該鍵是否為同一條連線, 結束後連線之uuid, 該鍵是否移除, 是否關閉, 函數返回時之uuid]
        for (let [name, isSame, uuid, isDel, isClosed, uuidAfter] of [
            ['連線表之該鍵為同一條連線而uuid為undefined(提交失敗而仍開啟, 或已以他鍵釋放): 等該連線關閉並移除該鍵, 關閉失敗而仍開啟者放回', true, undefined, true, true, undefined],
            ['連線表之該鍵為同一條連線而uuid仍有值(提交尚在進行): 還原為最外層之id, 不關閉亦不移除', true, 'nested', false, false, 'x'],
            ['連線表之該鍵為另一條連線: uuid為undefined者不動', false, undefined, false, false, undefined],
            ['連線表之該鍵為另一條連線: uuid仍有值者不動', false, 'other', false, false, 'other'],
        ]) {
            it(`最外層於呼叫進行中結束, ${name}; 他鍵皆不動`, async function() {
                for (let fn of ['insert', 'insertBulk']) {
                    for (let code of [null, 'SQLITE_BUSY', 'SQLITE_MISUSE']) { //SQLITE_MISUSE為先前已關閉者
                        let closeErr = code ? Object.assign(new Error(`${code}: unable to close`), { code }) : null
                        let isStay = code === 'SQLITE_BUSY' //關閉失敗而仍開啟
                        let ts = chain(2)
                        let nClosed = 0
                        let c = Object.assign(new EventEmitter(), {
                            uuid: 'x',
                            open: true,
                            close(cb) {
                                setTimeout(() => {
                                    nClosed++
                                    this.open = isStay
                                    cb(closeErr)
                                }, 20) //未等待其完成者, 函數返回時nClosed仍為0
                            },
                        })
                        let other = {}
                        let connections = { default: other, x: isSame ? c : other, y: c } //x為最外層之id
                        ts[0].sequelize = { ...SQ, connectionManager: { connections } }
                        ts[0].connection = c
                        let boom = new Error('boom')
                        let createErr = () => {
                            ts[0].finished = 'commit'
                            c.uuid = uuid
                            return boom
                        }
                        let { r, evs, diags } = await run(LITE, fn, TWO, { transaction: ts[1], createErr })
                        assert.deepEqual([r.err, evs], [boom, ['boom']], '原錯誤不被取代')
                        assert.deepEqual([Object.keys(connections).sort(), nClosed, c.uuid, c.listenerCount('error')], [isDel && !isStay ? ['default', 'y'] : ['default', 'x', 'y'], isClosed ? 1 : 0, uuidAfter, 0])
                        assert.equal(connections.x, isDel && !isStay ? undefined : isSame ? c : other)
                        assert.deepEqual(diags, isClosed && isStay ? [['sequelize close failed', { mode: fn, errType: 'Error', errCode: 'SQLITE_BUSY' }, closeErr.message]] : [])
                    }
                }
            })
        }

        //withClosing, 最外層於呼叫進行中結束而須關閉其連線c, c之行為由mk(connections)所給之成員決定; 回傳{ r, connections, c, diags }
        let withClosing = async (fn, mk) => {
            let ts = chain(2)
            let connections = {}
            let c = Object.assign(new EventEmitter(), { uuid: 'x', open: true }, mk(connections))
            connections.x = c //x為最外層之id
            ts[0].sequelize = { ...SQ, connectionManager: { connections } }
            ts[0].connection = c
            let createErr = () => {
                ts[0].finished = 'commit'
                c.uuid = undefined
                return new Error('boom')
            }
            let { r, diags } = await run({ ...LITE, useStable: false }, fn, TWO, { transaction: ts[1], createErr }) //停住者不令其後各案亦停住(useStable為true者, 同行程之各物件共用同一佇列)
            assert.equal(r.err && r.err.message, 'boom', '原錯誤不被取代')
            return { connections, c, diags }
        }
        let busyErr = () => Object.assign(new Error('SQLITE_BUSY: unable to close'), { code: 'SQLITE_BUSY' })

        it('等待最外層之連線關閉時, 其回呼停住(排在他方失敗之關閉之後, 直到對該連線有下一次操作): 仍返回原錯誤, 診斷輸出一則, 仍開啟者放回連線表; 返回後不再推動', async function() {
            for (let fn of ['insert', 'insertBulk']) {
                let cbs = []
                let nWait = 0
                let timer = null
                let late = new Promise((resolve) => {
                    timer = setTimeout(() => resolve({ pending: true }), 20000) //防懸置上限
                })
                let { connections, c, diags, pending } = await Promise.race([late, withClosing(fn, () => ({
                    close: (cb) => {
                        cbs.push(cb)
                    },
                    wait: () => {
                        nWait++
                        cbs.splice(0).forEach((cb) => cb(busyErr()))
                    },
                }))])
                clearTimeout(timer)
                assert.equal(pending, undefined, '停住而未返回')
                assert.deepEqual([connections.x === c, diags.length, c.listenerCount('error')], [true, 1, 0])
                let n = nWait
                await new Promise((resolve) => setTimeout(resolve, 350)) //推動之間隔為100毫秒
                assert.equal(nWait, n)
            }
        })

        //[情形, 本次關閉之錯誤, 關閉後是否仍開啟, 該連線被關閉之次數, 關閉實例者所得之錯誤碼]
        for (let [name, code, isOpen, nClose, exp] of [
            ['成功', null, false, 1, undefined],
            ['失敗而仍開啟', 'SQLITE_BUSY', true, 2, 'SQLITE_BUSY'],
            ['先前已關閉', 'SQLITE_MISUSE', false, 1, undefined],
        ]) {
            it(`等待最外層之連線關閉期間關閉實例, 該次關閉${name}: 連線表仍有該鍵, 關閉實例者等其結果, ${isOpen ? '再關一次而得其錯誤' : '不重複關閉即成功'}`, async function() {
                for (let fn of ['insert', 'insertBulk']) {
                    let n = 0
                    let log = []
                    let pmIns = null
                    let mkErr = () => (code ? Object.assign(new Error(code), { code }) : null)
                    let { connections, c } = await withClosing(fn, (conns) => ({
                        close(cb) {
                            n++
                            if (n === 1) {
                                setImmediate(() => {
                                    pmIns = new Promise((resolve) => {
                                        assert.notEqual(conns.x, undefined, '關閉實例者看得到該連線')
                                        conns.x.close((err) => { //同sequelize關閉實例時所為
                                            log.push('實例')
                                            resolve(err)
                                        })
                                    })
                                    setTimeout(() => {
                                        log.push('本次')
                                        this.open = isOpen
                                        cb(mkErr())
                                    }, 20)
                                })
                                return
                            }
                            setImmediate(() => cb(mkErr()))
                        },
                    }))
                    let err = await pmIns
                    assert.deepEqual([log, n, err ? err.code : undefined], [['本次', '實例'], nClose, exp])
                    assert.equal(connections.x, isOpen ? c : undefined)
                }
            })
        }

        it('所給者之parent循環(不是交易物件): 照常返回, 不陷入無窮迴圈', async function() {
            let ts = chain(2, false)
            ts[0].parent = ts[1]
            let { r } = await run(LITE, 'insert', { id: 'a' }, { transaction: ts[1] })
            assert.deepEqual(r.v, { n: 1, nInserted: 1, ok: 1 }, String(r.err))
        })

        for (let [name, fn, data] of [['insert單筆', 'insert', { id: 'a' }], ['insert多筆', 'insert', TWO], ['insertBulk', 'insertBulk', TWO], ['save', 'save', TWO], ['del', 'del', TWO], ['delAll', 'delAll', {}]]) {
            it(`${name}: 四層交易而任一層已結束: 不開交易亦不寫入即整批reject, error事件恰一次且文字同reject(含不經runInTx之加密sqlite與postgres)`, async function() {
                for (let [db, ex] of [['sqlite', LITE], ['加密之sqlite', ENC], ['postgres', PGU]]) {
                    for (let k of [0, 1, 2, 3]) {
                        let ts = chain(4)
                        ts[k].finished = 'commit'
                        let { log, r, evs } = await run(ex, fn, data, { transaction: ts[3] })
                        let msg = 'commit has been called on this transaction(x), you can no longer use it'
                        assert.equal(r.err && r.err.message, msg, `${db}第${k}層: ${JSON.stringify(r.v)}`)
                        assert.deepEqual([log, evs], [[], [msg]])
                    }
                }
            })
        }

        for (let dialect of ['sqlite', 'mssql']) {
            it(`viewTx之前提(sequelize安裝版, ${dialect}): 巢狀交易之名稱為<上一層之id>-sp-<上一層之savepoints個數>, 開啟與回復時改名落在上一層物件本身而不及於其原型(升版後轉紅者, 須重新核對viewTx)`, async function() {
                let sq = new Sequelize({ dialect, storage: ':memory:', logging: false })
                sq.query = async (sql) => {
                    sqls.push(sql)
                }
                let sqls = []
                let qi = sq.getQueryInterface()
                let root = new Sequelize.Transaction(sq, {})
                let view = Object.assign(Object.create(root), { id: qi.queryGenerator.generateTransactionId(), name: 'v0', savepoints: [] })
                assert.notEqual(view.id, root.id)
                let ts = [1, 2].map(() => new Sequelize.Transaction(sq, { transaction: view }))
                assert.deepEqual(ts.map((t) => [t.id, t.name]), [[view.id, `${view.id}-sp-1`], [view.id, `${view.id}-sp-2`]])
                assert.deepEqual([view.savepoints, root.savepoints], [ts, []])
                assert.ok(ts[0].parent === view && view instanceof Sequelize.Transaction)
                await qi.startTransaction(ts[0], ts[0].options)
                assert.deepEqual([view.name, root.name], [ts[0].name, root.id])
                await qi.rollbackTransaction(ts[1], ts[1].options)
                assert.deepEqual([view.name, root.name], [ts[1].name, root.id])
                assert.ok(sqls[0].includes(ts[0].name) && sqls[1].includes(ts[1].name), sqls.join())
                assert.ok(ts[1].name.length <= (dialect === 'mssql' ? 32 : 63), '資料庫之名稱長度上限')
                await sq.close()
            })
        }

        it('insertBulk於加密之sqlite失敗: 以原錯誤reject', async function() {
            let createErr = new Error('bulk failed')
            let { log, r } = await run(ENC, 'insertBulk', TWO, { createErr })
            assert.equal(r.err, createErr)
            assert.deepEqual(log, [['bulkCreate', 2, null]])
        })

        let mkErr = (number) => Object.assign(new Error('x'), { parent: { number } })
        let BATCH = [['tx', null], ['bulkCreate', 2, 'own'], 'rollback']

        it('mssql遇死結(1205): 回復後整批重做, 第3次成功即resolve', async function() {
            let { log, r } = await run(MS, 'insertBulk', TWO, { createErr: (n) => (n < 3 ? mkErr(1205) : null) })
            assert.deepEqual(r.v, { n: 2, nInserted: 2, ok: 1 }, String(r.err))
            assert.deepEqual(log, [...BATCH, ...BATCH, ['tx', null], ['bulkCreate', 2, 'own'], 'commit'])
        })

        it('mssql遇死結: insert整批由首筆重做, 不只重做失敗之該筆', async function() {
            let { log, r } = await run(MS, 'insert', TWO, { createErr: (n) => (n === 2 ? mkErr(1205) : null) })
            assert.deepEqual(r.v, { n: 2, nInserted: 2, ok: 1 }, String(r.err))
            assert.deepEqual(log, [['tx', null], ['create', 'a', 'own'], ['create', 'b', 'own'], 'rollback', ['tx', null], ['create', 'a', 'own'], ['create', 'b', 'own'], 'commit'])
        })

        it('mssql每次皆死結: 共3次後以最後一次之原錯誤reject', async function() {
            let errs = [mkErr(1205), mkErr(1205), mkErr(1205), mkErr(1205)]
            let { log, r } = await run(MS, 'insertBulk', TWO, { createErr: (n) => errs[n - 1] })
            assert.equal(r.err, errs[2])
            assert.deepEqual(log, [...BATCH, ...BATCH, ...BATCH])
        })

        it('mssql之其他錯誤、以及呼叫端給交易時之死結: 不重做', async function() {
            for (let createErr of [mkErr(1222), new Error('no parent')]) {
                let { log, r } = await run(MS, 'insertBulk', TWO, { createErr })
                assert.equal(r.err, createErr)
                assert.deepEqual(log, BATCH)
            }
            let createErr = mkErr(1205)
            let { log, r } = await run(MS, 'insertBulk', TWO, { createErr, transaction: USER_TX })
            assert.equal(r.err, createErr)
            assert.deepEqual(log, [['tx', 'user'], ['bulkCreate', 2, 'own'], 'rollback'])
        })

        it('mssql之拋出值為讀取即拋錯者(已撤銷之Proxy): 不重做, 不以讀取所拋之另一個錯誤取代', async function() {
            for (let fn of ['insert', 'insertBulk']) {
                let { log, r, evs } = await run(MS, fn, TWO, { createErr: mkRevoked })
                assert.equal(r.rejected, true)
                assert.deepEqual(evs, ['unknown error'], '原值取不到文字者為固定詞彙, 同逐筆err(R7)')
                assert.deepEqual(log.filter((v) => v === 'rollback'), ['rollback'])
            }
        })

        it('死結(1205)整批重做只限mssql: 其他方言回復後即以原錯誤reject', async function() {
            let createErr = mkErr(1205)
            for (let [ex, exp] of [[LITE, [...BATCH, 'close own']], [PGU, BATCH]]) { //關閉須於回復之後
                let { log, r } = await run(ex, 'insertBulk', TWO, { createErr })
                assert.equal(r.err, createErr)
                assert.deepEqual(log, exp)
            }
        })

    })


    describe('opt.url之埠號(R30)', function() {

        let mk = (port, scheme = 'mssql') => wo({ url: `${scheme}://user1:pass1@localhost:${port}`, cl: 'tins', fdModels: FD })

        for (let port of ['', '14x33', '0', '65536', '70000', '1433.5', '1433/x', '-1', 'abc', '0x10']) {
            it(`[${port}]: 建構時拋錯, 只回顯scheme`, function() {
                assert.throws(() => mk(port), { message: 'invalid port in opt.url, opt.url[mssql://***]' })
            })
        }

        for (let [port, exp] of [['1', 1], ['1433', 1433], ['65535', 65535], ['1e3', 1000]]) {
            it(`[${port}]: 通過, 交給sequelize者為整數${exp}`, async function() {
                let w = mk(port)
                let ins = await w.init()
                assert.equal(ins.mds.tins.sequelize.config.port, exp)
                await ins.close()
            })
        }

        it('sqlite不檢埠號', function() {
            wo({ url: 'sqlite://user1:pass1@localhost:abc', cl: 'tins', fdModels: FD, storage: `${FD}/p.sqlite` })
        })

    })


    describe('opt.modelType(R30)', function() {

        for (let [modelType, ext] of [['jsonn', 'js'], ['JSON', 'js'], ['JS', 'js'], ['js', 'js'], ['json', 'json']]) {
            it(`[${modelType}]而表檔不存在: 訊息指向實際要找之檔名${ext}`, async function() {
                let w = wo({ url: 'sqlite://:', cl: 'tnofile', fdModels: FD, storage: `${FD}/m.sqlite`, modelType, funLog: () => {} })
                let r = await settle(w.createStorage())
                assert.equal(r.err, `can not import model: tnofile, need to use genModelsByDB, genModelsByTabs or create tnofile.${ext}`)
            })
        }

    })


    describe('逐筆err之遮罩與連線層錯誤(R7)', function() {

        //both, save與del各一筆, 新增與刪除皆拋err; 回傳兩者settle後之結果
        let both = (password, err) => {
            let w = wo({ url: `sqlite://user1:${password}@:`, cl: 'tins', fdModels: FD, storage: `${FD}/k.sqlite`, funLog: () => {} })
            return w.init().then(async (ins) => {
                let md = {
                    rawAttributes: ins.mds.tins.rawAttributes,
                    findOne: async () => null,
                    unscoped: () => md,
                    create: async () => {
                        throw err
                    },
                    destroy: async () => {
                        throw err
                    },
                }
                let instance = { mds: { tins: md }, err: null }
                let rs = await settle(w.save([{ id: 'a' }], { instance }))
                let rd = await settle(w.del([{ id: 'a' }], { instance }))
                await ins.close()
                return [rs, rd]
            })
        }
        let one = async (password, err) => (await both(password, err)).map((r) => r.v[0].err)

        it('sequelize之連線層錯誤: 影響其後全部筆數, save與del皆整批reject原錯誤而不降為該筆失敗', async function() {
            let err = new Sequelize.ConnectionError(new Error('gone'))
            assert.deepEqual((await both('S3cretPw', err)).map((r) => [r.rejected, r.err === err]), [[true, true], [true, true]])
        })

        it('資料庫所給之原因(UniqueConstraintError之parent)含憑證: 遮為***', async function() {
            let err = new Sequelize.UniqueConstraintError({ message: 'Validation error', parent: new Error('dup key value (S3cretPw)') })
            assert.deepEqual(await one('S3cretPw', err), ['dup key value (***)', 'dup key value (***)'])
        })

        //batch, insert與insertBulk之整批error事件文字
        let batch = async (password, createErr) => {
            let ex = { url: `sqlite://user1:${password}@:` }
            return [...(await run(ex, 'insert', TWO, { createErr })).evs, ...(await run(ex, 'insertBulk', TWO, { createErr })).evs]
        }

        //reject之值依wsemi而不同(至1.9.127為原物件, 1.9.128起為不含該兩函數之複本), 文字則一律取自原值再遮罩
        it('取文字時才產生憑證之外來值(toJSON、toString、message之toJSON)與訊息含憑證之Error: 逐筆err與整批之error事件皆為原值之文字而遮為***', async function() {
            let toJSON = () => ({ p: 'S3cretPw' })
            for (let [err, exp] of [
                [{ toJSON }, '{"p":"***"}'],
                [{ toString: () => 'at S3cretPw' }, 'at ***'],
                [Object.assign(new Error('x'), { message: { toJSON } }), '{"p":"***"}'],
                [{ toString: () => 'plain' }, 'plain'],
                [new Error('bad S3cretPw'), 'bad ***'],
            ]) {
                assert.deepEqual(await one('S3cretPw', err), [exp, exp])
                assert.deepEqual(await batch('S3cretPw', () => err), [exp, exp])
            }
        })

        it('整批之error事件: 固定詞彙不遮(密碼恰為其子字串), 含unknown error、本套件之檢核訊息、model載入失敗之訊息', async function() {
            assert.deepEqual(await batch('unknown', () => new Error('')), ['unknown error', 'unknown error'])
            assert.deepEqual((await run({ url: 'sqlite://user1:finite@:' }, 'insert', { id: true })).evs, ['invalid id: not a string or finite number at [data[0].id]'])
            let evs = []
            let w = wo({ url: 'sqlite://user1:import@:', cl: 'tnofile', fdModels: FD, storage: `${FD}/n.sqlite`, funLog: () => {} })
            w.on('error', (mode, dt, msg) => {
                evs.push(msg)
            })
            await settle(w.insert({ id: 'a' }))
            assert.deepEqual(evs, ['can not import model: tnofile, need to use genModelsByDB, genModelsByTabs or create tnofile.js'])
        })

        it('連線管理器已關閉之判定不受遮罩影響(密碼恰為其訊息之一部分): save、del仍為整批reject', async function() {
            for (let msg of ['ConnectionManager.getConnection was called after the connection manager was closed!', 'SQLITE_MISUSE: Database is closed']) {
                let err = new Error(msg)
                assert.deepEqual((await both(msg.indexOf('MISUSE') >= 0 ? 'MISUSE' : 'closed', err)).map((r) => r.rejected), [true, true])
            }
        })

        it('一般外來值含憑證: 遮為***; 固定詞彙unknown error不遮(密碼恰為其子字串)', async function() {
            assert.deepEqual(await one('S3cretPw', new Error('bad S3cretPw')), ['bad ***', 'bad ***'])
            assert.deepEqual(await one('unknown', new Error('')), ['unknown error', 'unknown error'])
        })

    })

})
