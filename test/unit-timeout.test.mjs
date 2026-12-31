import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { mock } from 'node:test'
import Sequelize from 'sequelize'
import wo from '../src/WOrmReladb.mjs'
import { withStubs, genPg, genTedious } from './tools/stubDrivers.mjs'


//spec: sgud/rule/rulebook_conn.md 之 R49(各等待之上限)
//本檔以驅動之替身與假時鐘驗到期之時刻、結果與連線之處置; 真tedious對不回應之伺服器見api-timeout, 真SQL Server見api-timeout-real


let FD = path.resolve('./test/_tmp/unit-timeout/models')
let C = 700 //connectTimeoutMs
let Q = 3000 //queryTimeoutMs
let GAP = 5000 //兩層之差, 亦為關閉之上限
let MAX = 2147483647

let setImmediateReal = setImmediate

//flush, 令已就緒之非同步工作全部執行; setImmediate不在假時鐘內
let flush = async () => {
    for (let i = 0; i < 30; i++) {
        await new Promise((resolve) => setImmediateReal(resolve))
    }
}

//tick, 推進假時鐘
let tick = async (ms) => {
    mock.timers.tick(ms)
    await flush()
}

//watch, 觀察是否已落定與其結果
let watch = (pm) => {
    let r = { done: false }
    pm.then((v) => Object.assign(r, { done: true, v }), (err) => Object.assign(r, { done: true, err }))
    return r
}

//until, 推進至落定, 回傳所經之毫秒數; 逐步推進, 因回呼內新建之計時器不在同一次推進觸發
let until = async (r, step = 100, max = 40000) => {
    await flush()
    let ms = 0
    while (!r.done) {
        if (ms >= max) {
            throw new Error(`not settled in ${max}ms`)
        }
        await tick(step)
        ms += step
    }
    return ms
}

let isOwn = (err, Cls, msg) => {
    assert.ok(err instanceof Cls, `${err}`)
    assert.equal(err.message, msg)
    assert.equal(err.code, 'TIMEOUT')
}

let getOpt = (dialect, ex) => ({
    url: `${dialect}://u:timeout@127.0.0.1:1`, //密碼刻意取為訊息所含之字: 本套件之錯誤不經遮罩
    db: 'worm',
    cl: 'users',
    fdModels: FD,
    useStable: false, //佇列自有計時器
    connectTimeoutMs: C,
    queryTimeoutMs: Q,
    ...ex,
})

//run, 以替身執行fn, 其引數為{ w, si, lib, log, evs, diags, details, kills }; act見stubDrivers
let run = (dialect, act, fn, ex = {}) => {
    let { lib, log } = dialect === 'mssql' ? genTedious((o) => (o.sql?.includes('ProductVersion') && act(o) === undefined ? { rows: [{ version: '16.0.4000' }] } : act(o))) : genPg(act)
    return withStubs({ tedious: lib, pg: lib }, async () => {
        let evs = []
        let diags = []
        let details = []
        let bads = []
        let onBad = (err) => bads.push(err)
        process.on('unhandledRejection', onBad)
        mock.timers.enable({ apis: ['setTimeout'] })
        try {
            let w = wo(getOpt(dialect, { funLog: (label, safe, detail) => [diags.push([label, safe]), details.push(detail)], ...ex }))
            w.on('error', (mode, data, err) => evs.push([mode, err?.message ?? err]))
            let si = await w.init()
            await fn({ w, si, lib, log, evs, diags, details, kills: () => log.filter(([k]) => k === 'kill').map(([, n]) => n) })
            await flush()
        }
        finally {
            mock.timers.reset()
            process.off('unhandledRejection', onBad)
        }
        assert.equal(bads.length, 0, `unhandled: ${bads.map(String)}`)
    })
}

//isSame, 是否為所給之驅動錯誤; 不比對物件身分: 本檔之路徑含所用之密碼, 其呼叫堆疊經遮罩而為複本
let isSame = (err, cause) => {
    assert.equal(err.parent.message, cause.message)
    assert.equal(err.parent.code, cause.code)
    assert.equal(err.code, undefined)
}

let isData = (o) => o.kind === 'query' && !o.sql.includes('ProductVersion')
let sqls = (log) => log.filter(([k, s]) => k === 'query' && !s.includes('ProductVersion')).map(([, s, n]) => [/^\W*(\w+)/.exec(s)[1], n])

let BOTH = ['mssql', 'postgres']


describe('R49 各等待之上限', function() {

    before(function() {
        fs.mkdirSync(FD, { recursive: true })
        wo({ url: 'sqlite://', funLog: () => {} }).genModelsByTabs(FD, { users: { id: { type: 'STRING', pk: true }, name: 'STRING' } })
    })

    after(function() {
        fs.rmSync(path.dirname(FD), { recursive: true, force: true })
    })


    //一案未落定而逾時者, 其假時鐘不得留給其後各案
    afterEach(function() {
        mock.timers.reset()
    })


    describe('選項', function() {

        //effOf, 取實際交給sequelize之設定; init不連線
        let effOf = (dialect, ex) => withStubs({ pg: genPg().lib }, async () => {
            let si = await wo({ url: `${dialect}://u:pw12@127.0.0.1:1`, cl: 'users', fdModels: FD, ...ex }).init()
            let { dialectOptions, pool } = si.mds.users.sequelize.options
            await si.close()
            return { dialectOptions, pool }
        })
        let tds = (c, q) => ({ options: { connectTimeout: c, requestTimeout: q, cancelTimeout: 10000 } })

        it('未給者連線30秒、每句5分鐘; 本套件之連線上限早於驅動、每句之上限晚於驅動, 皆差5秒', async function() {
            assert.deepEqual(await effOf('mssql', {}), { dialectOptions: tds(35000, 300000), pool: { acquire: 60000 } })
            assert.deepEqual(await effOf('postgres', {}), { dialectOptions: { statement_timeout: 300000 }, pool: { acquire: 60000 } })
        })

        it('有效值為1至2147483647之整數或其數字字串; 上端仍留有兩層之差', async function() {
            for (let [v, c, q] of [
                [1, 5001, 1],
                ['1', 5001, 1],
                [55001, 60001, 55001],
                [MAX - GAP, MAX, MAX - GAP],
                [MAX, MAX, MAX - GAP],
                [String(MAX), MAX, MAX - GAP],
            ]) {
                let r = await effOf('mssql', { connectTimeoutMs: v, queryTimeoutMs: v })
                assert.deepEqual(r, { dialectOptions: tds(c, q), pool: { acquire: Math.max(60000, c) } }, `${v}`)
            }
        })

        it('兩選項各自獨立', async function() {
            assert.deepEqual((await effOf('mssql', { connectTimeoutMs: 11 })).dialectOptions, tds(5011, 300000))
            assert.deepEqual((await effOf('mssql', { queryTimeoutMs: 12 })).dialectOptions, tds(35000, 12))
        })

        it('無效值一律用預設, 不表示無上限', async function() {
            for (let v of [undefined, null, 0, '0', -1, 1.5, '1.5', MAX + 1, String(MAX + 1), Infinity, NaN, '', 'abc', true, {}, [], [5], () => 5]) {
                assert.deepEqual((await effOf('mssql', { connectTimeoutMs: v, queryTimeoutMs: v })).dialectOptions, tds(35000, 300000), String(v))
            }
        })

        it('讀取即拋錯者建構時拒絕, 不外露原因', function() {
            let { proxy, revoke } = Proxy.revocable({}, {})
            revoke()
            for (let k of ['connectTimeoutMs', 'queryTimeoutMs']) {
                let getter = Object.defineProperty({ url: 'sqlite://' }, k, {
                    enumerable: true,
                    get() {
                        throw new Error('secret')
                    },
                })
                for (let o of [getter, { url: 'sqlite://', [k]: proxy }]) {
                    assert.throws(() => wo(o), (err) => err.message === `invalid opt.${k}: must be a readable value`)
                }
            }
        })

        it('於建構時取值, 其後改動opt無效', async function() {
            let o = { url: 'mssql://u:pw12@127.0.0.1:1', cl: 'users', fdModels: FD, connectTimeoutMs: 21, queryTimeoutMs: 22 }
            let w = wo(o)
            o.connectTimeoutMs = 31
            o.queryTimeoutMs = 32
            let si = await w.init()
            assert.deepEqual(si.mds.users.sequelize.options.dialectOptions, tds(5021, 22))
            await si.close()
        })

        it('sqlite: 兩選項沒有作用, 不給sequelize任何設定, 不更動其連線管理', async function() {
            let si = await wo({ url: 'sqlite://', storage: './test/_tmp/unit-timeout/a.sqlite', cl: 'users', fdModels: FD, connectTimeoutMs: 1, queryTimeoutMs: 1 }).init()
            let sq = si.mds.users.sequelize
            assert.ok(!('dialectOptions' in sq.options) || sq.options.dialectOptions === undefined)
            assert.equal(sq.options.pool.acquire, undefined)
            assert.ok(!Object.hasOwn(sq.connectionManager, 'getConnection'))
            assert.ok(!Object.hasOwn(sq, 'databaseVersion'))
            await si.close()
        })

        it('mysql、mariadb: 驅動所收到者為connectTimeout, 沒有每句之設定; 驅動之錯誤原樣交出', async function() {
            for (let [dialect, name] of [['mysql', 'mysql2'], ['mariadb', 'mariadb']]) {
                let cfgs = []
                let lib = {
                    createConnection: (cfg) => {
                        cfgs.push(cfg)
                        throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' })
                    },
                }
                await withStubs({ [name]: lib }, async () => {
                    let err = await wo(getOpt(dialect, { connectTimeoutMs: 1234, queryTimeoutMs: 77 })).select().then(() => null, (e) => e)
                    assert.ok(err instanceof Sequelize.ConnectionRefusedError, `${dialect}: ${err}`)
                })
                assert.equal(cfgs.length, 1)
                assert.equal(cfgs[0].connectTimeout, 1234)
                assert.deepEqual(Object.keys(cfgs[0]).filter((k) => /timeout/i.test(k)), ['connectTimeout'])
            }
        })

    })


    describe('連線', function() {

        for (let dialect of BOTH) {

            it(`${dialect}: 不回應者恰於connectTimeoutMs到期, 中斷該連線, 錯誤為connection timeout`, async function() {
                await run(dialect, (o) => (o.kind === 'connect' ? 'mute' : undefined), async ({ w, si, evs, kills }) => {
                    let r = watch(w.select({}, { instance: si }))
                    await flush()
                    await tick(C - 1)
                    assert.ok(!r.done)
                    await tick(1)
                    isOwn(r.err, Sequelize.ConnectionError, 'connection timeout')
                    assert.deepEqual(evs, [['select', 'connection timeout']])
                    assert.deepEqual(kills(), [1])
                })
            })

            it(`${dialect}: 以其他原因失敗者錯誤不變, 該連線亦中斷`, async function() {
                let cause = Object.assign(new Error('login refused'), { code: 'TIMEOUT' }) //驅動之錯誤也可能帶同樣代碼
                await run(dialect, (o) => (o.kind === 'connect' ? { err: cause } : undefined), async ({ w, si, kills }) => {
                    let r = watch(w.select({}, { instance: si }))
                    await flush()
                    assert.ok(r.err instanceof Sequelize.ConnectionError)
                    isSame(r.err, cause)
                    assert.deepEqual(kills(), [1])
                })
            })

        }

        it('postgres: 上限含連線後驅動自送之設定', async function() {
            await run('postgres', (o) => (o.kind === 'setup' ? 'mute' : undefined), async ({ w, si, kills }) => {
                let r = watch(w.select({}, { instance: si }))
                assert.equal(await until(r), C)
                isOwn(r.err, Sequelize.ConnectionError, 'connection timeout')
                assert.deepEqual(kills(), [1])
            })
        })

        it('mssql: 首次連線之版本查詢不回應者為連線逾時, 為每句上限所取消者亦同, 皆中斷該連線', async function() {
            for (let [how, ex, ms] of [['mute', {}, C], ['cancel', { queryTimeoutMs: 400 }, 400], ['mute', { connectTimeoutMs: 20000, queryTimeoutMs: 400 }, 400 + GAP]]) {
                await run('mssql', (o) => (o.sql?.includes('ProductVersion') ? how : undefined), async ({ w, si, log, kills }) => {
                    let r = watch(w.save([{ id: 'a' }, { id: 'b' }], { instance: si }))
                    assert.equal(await until(r), ms, how)
                    isOwn(r.err, Sequelize.ConnectionError, 'connection timeout') //整批reject, 不逐筆各等一次
                    assert.deepEqual(sqls(log), [])
                    assert.deepEqual(kills(), [1])
                }, ex)
            }
        })

        it('mssql: 首次連線之版本查詢以其他原因失敗者錯誤不變, 該連線亦中斷', async function() {
            let cause = Object.assign(new Error('no version'), { code: 'EREQUEST' })
            await run('mssql', (o) => (o.sql?.includes('ProductVersion') ? { err: cause } : undefined), async ({ w, si, kills }) => {
                let r = watch(w.select({}, { instance: si }))
                await flush()
                assert.ok(r.err instanceof Sequelize.DatabaseError)
                isSame(r.err, cause)
                assert.deepEqual(kills(), [1])
            })
        })

        it('mssql: 使用端自行查詢版本者為一般語句', async function() {
            let isMute = false
            await run('mssql', (o) => (isMute && o.sql?.includes('ProductVersion') ? 'mute' : undefined), async ({ w, si, kills }) => {
                let sq = si.mds.users.sequelize
                let t = await w.genTransaction()
                let nOld = kills().length //首次連線查得版本後即關閉之連線
                assert.equal(await sq.databaseVersion(), '16.0.4000')
                assert.equal(await sq.databaseVersion({ transaction: t }), '16.0.4000')
                isMute = true
                let r = watch(sq.databaseVersion({ transaction: t }))
                assert.equal(await until(r), Q + GAP)
                isOwn(r.err, Sequelize.DatabaseError, 'query timeout')
                assert.equal(kills().length, nOld + 1)
            })
        })

        it('取連線池時sequelize所給之設定照原樣傳入', async function() {
            await run('postgres', () => undefined, async ({ w, si }) => {
                let types = []
                si.mds.users.sequelize.addHook('afterPoolAcquire', (conn, options) => types.push(options.type))
                await w.select({}, { instance: si })
                assert.deepEqual(types, ['SELECT'])
            })
        })

        it('取連線池逾時者為pool timeout: 上限為60秒, 連線上限較長者為其加5秒', async function() {
            for (let [c, ms] of [[C, 60000], [90000, 95000]]) {
                await run('postgres', (o) => (isData(o) ? 'mute' : undefined), async ({ w, si }) => {
                    let rs = []
                    for (let i = 0; i < 6; i++) { //sequelize之連線池至多5條
                        rs.push(watch(w.select({}, { instance: si })))
                    }
                    await flush()
                    await tick(ms - 1)
                    assert.ok(rs.every((r) => !r.done))
                    await tick(1)
                    isOwn(rs[5].err, Sequelize.ConnectionAcquireTimeoutError, 'pool timeout')
                    assert.ok(rs.slice(0, 5).every((r) => !r.done))
                    await tick(200000)
                }, { connectTimeoutMs: c, queryTimeoutMs: 200000 })
            }
        })

    })


    describe('每一句: 伺服器或驅動已取消', function() {

        for (let [dialect, code] of [['mssql', 'ETIMEOUT'], ['postgres', '57014']]) {

            it(`${dialect}: 查詢於queryTimeoutMs被取消者原樣轉出, 連線照常使用`, async function() {
                let isSlow = true
                await run(dialect, (o) => (isSlow && isData(o) ? 'cancel' : undefined), async ({ w, si, log }) => {
                    let r = watch(w.select({}, { instance: si }))
                    await flush()
                    await tick(Q - 1)
                    assert.ok(!r.done)
                    await tick(1)
                    assert.ok(r.err instanceof Sequelize.DatabaseError)
                    assert.equal(r.err.parent.code, code)
                    assert.equal(r.err.code, undefined)
                    isSlow = false
                    assert.deepEqual(await w.select({}, { instance: si }), [])
                    let ns = sqls(log).map(([, n]) => n)
                    assert.equal(ns[0], ns[1]) //同一條連線
                })
            })

        }

        it('postgres: 寫入被取消者確定未生效, 原樣轉出', async function() {
            await run('postgres', (o) => (isData(o) ? 'cancel' : undefined), async ({ w, si }) => {
                for (let f of [() => w.insert({ id: 'a' }, { instance: si }), () => w.delAll({}, { instance: si })]) {
                    let r = watch(f())
                    assert.equal(await until(r), Q)
                    assert.equal(r.err.parent.code, '57014')
                }
            })
        })

        it('mssql: 寫入被取消者無法證明未生效, 為query timeout; 連線未中斷而照常使用', async function() {
            let isSlow = true
            await run('mssql', (o) => (isSlow && isData(o) && !/SELECT \[/.test(o.sql) ? 'cancel' : undefined), async ({ w, si, log, kills }) => {
                await w.select({}, { instance: si })
                let nOld = kills().length
                for (let f of [() => w.insert({ id: 'a' }, { instance: si }), () => w.delAll({}, { instance: si })]) {
                    let r = watch(f())
                    assert.equal(await until(r), Q)
                    isOwn(r.err, Sequelize.DatabaseError, 'query timeout')
                }
                for (let f of [() => w.save([{ id: 'a' }, { id: 'b' }], { instance: si }), () => w.del([{ id: 'a' }, { id: 'b' }], { instance: si })]) {
                    let r = watch(f())
                    assert.equal(await until(r), Q * 2) //逐筆各等一次: 連線可用, 他筆不一定同樣慢
                    assert.deepEqual(r.v.map((x) => [x.ok, x.err]), [[0, 'query timeout'], [0, 'query timeout']])
                }
                isSlow = false
                assert.equal((await w.insert({ id: 'a' }, { instance: si })).nInserted, 1)
                assert.equal(kills().length, nOld)
                assert.equal(new Set(sqls(log).map(([, n]) => n)).size, 1)
            })
        })

        it('mssql: 多筆insert與insertBulk被取消而已回復者確定未生效, 改回驅動之錯誤; 回復失敗者仍為query timeout', async function() {
            for (let isBack of [true, false]) {
                for (let k of ['insert', 'insertBulk']) {
                    let act = (o) => (!isData(o) ? undefined : /INSERT/.test(o.sql) ? 'cancel' : o.sql === 'ROLLBACK' && !isBack ? { err: new Error('x') } : undefined)
                    await run('mssql', act, async ({ w, si, log }) => {
                        let r = watch(w[k]([{ id: 'a' }, { id: 'b' }], { instance: si }))
                        assert.equal(await until(r), Q)
                        if (isBack) {
                            assert.equal(r.err.parent.code, 'ETIMEOUT')
                            assert.equal(r.err.code, undefined)
                        }
                        else {
                            isOwn(r.err, Sequelize.DatabaseError, 'query timeout')
                        }
                        assert.deepEqual(sqls(log).map(([s]) => s).filter((s) => /^[A-Z]+$/.test(s) && s !== 'INSERT' && s !== 'DECLARE'), ['BEGIN', 'ROLLBACK'])
                    })
                }
            }
        })

        it('mssql: 開啟交易被取消者尚未寫入, 原樣轉出; 提交被取消者結果不明, 為commit timeout', async function() {
            await run('mssql', (o) => (o.sql === 'BEGIN' ? 'cancel' : undefined), async ({ w, si }) => {
                let r = watch(w.insert([{ id: 'a' }, { id: 'b' }], { instance: si }))
                assert.equal(await until(r), Q)
                assert.equal(r.err.parent.code, 'ETIMEOUT')
            })
            await run('mssql', (o) => (o.sql === 'COMMIT' ? 'cancel' : undefined), async ({ w, si }) => {
                let r = watch(w.insert([{ id: 'a' }, { id: 'b' }], { instance: si }))
                assert.equal(await until(r), Q)
                isOwn(r.err, Sequelize.DatabaseError, 'commit timeout')
            })
        })

        it('同一連線之其後語句失敗者, 其呼叫堆疊仍含sequelize之呼叫處', async function() {
            for (let dialect of BOTH) {
                let isBad = false
                await run(dialect, (o) => (isBad && isData(o) ? { err: new Error('bad') } : undefined), async ({ w, si, log }) => {
                    await w.select({}, { instance: si })
                    isBad = true
                    let err = await si.mds.users.findAll().then(() => null, (e) => e)
                    assert.equal(new Set(sqls(log).map(([, n]) => n)).size, 1, '前提: 同一條連線')
                    assert.match(err.stack, /\n +at (?!async )[^\n]*sequelize[\\/]lib[\\/]sequelize\.js/)
                })
            }
        })

        it('驅動自身之其他失敗(含帶TIMEOUT、ETIMEOUT代碼者)為一般失敗: 錯誤原樣, 連線不中斷', async function() {
            for (let dialect of BOTH) {
                let cause = null
                await run(dialect, (o) => (isData(o) && !/^ROLLBACK/.test(o.sql) ? { err: cause } : undefined), async ({ w, si, lib, kills }) => {
                    let causes = ['TIMEOUT', 'ETIMEOUT'].map((code) => Object.assign(new Error('foreign'), { code }))
                    if (dialect === 'mssql') {
                        causes.push(new lib.RequestError('foreign', 'EREQUEST'))
                    }
                    for (let c of causes) {
                        cause = c
                        let r = watch(w.select({}, { instance: si }))
                        await flush()
                        isSame(r.err, cause)
                        let nOld = kills().length
                        let err = await si.mds.users.sequelize.transaction().then(() => null, (e) => e)
                        assert.equal(err?.parent, cause)
                        let rs = await w.save([{ id: 'a' }, { id: 'b' }], { instance: si })
                        assert.deepEqual(rs.map((x) => x.err), ['foreign', 'foreign'])
                        assert.equal(kills().length, nOld)
                    }
                })
            }
        })

    })


    describe('每一句: 取消亦無回應', function() {

        for (let dialect of BOTH) {

            it(`${dialect}: 恰於queryTimeoutMs加5秒到期, 中斷該連線, 錯誤為query timeout; 其後以新連線照常`, async function() {
                let isMute = true
                await run(dialect, (o) => (isMute && isData(o) ? 'mute' : undefined), async ({ w, si, log, kills }) => {
                    let r = watch(w.select({}, { instance: si }))
                    await flush()
                    await tick(Q + GAP - 1)
                    assert.ok(!r.done)
                    await tick(1)
                    isOwn(r.err, Sequelize.DatabaseError, 'query timeout')
                    let n1 = sqls(log)[0][1]
                    assert.ok(kills().includes(n1))
                    isMute = false
                    assert.deepEqual(await w.select({}, { instance: si }), [])
                    assert.ok(sqls(log)[1][1] > n1)
                    await si.close() //借出而已中斷之連線不使關閉一直等候
                })
            })

            it(`${dialect}: 同一連線上之語句依序執行, 排隊之時間不計入`, async function() {
                await run(dialect, (o) => (isData(o) && /SELECT/.test(o.sql) ? { ms: Q + GAP - 100 } : undefined), async ({ w, si, log, kills }) => {
                    let t = await w.genTransaction()
                    let nOld = kills().length
                    let rs = [1, 2, 3].map(() => watch(w.select({}, { instance: si, transaction: t })))
                    await until(rs[2])
                    assert.deepEqual(rs.map((r) => r.v), [[], [], []])
                    assert.equal(sqls(log).filter(([k]) => k === 'SELECT').length, 3)
                    assert.equal(kills().length, nOld)
                    await t.commit()
                })
            })

            it(`${dialect}: 於呼叫端之交易內中斷者, 其後之語句立即拋同一錯誤而不送出; save與del整批reject`, async function() {
                let isMute = false
                await run(dialect, (o) => (isMute && isData(o) ? 'mute' : undefined), async ({ w, si, log, evs }) => {
                    let o = { instance: si, transaction: await w.genTransaction() }
                    assert.equal((await w.save([{ id: 'a' }], o))[0].ok, 1)
                    isMute = true
                    let n = sqls(log).length
                    let rs = [watch(w.save([{ id: 'b' }, { id: 'c' }], o)), watch(w.select({}, o))]
                    assert.equal(await until(rs[1]), Q + GAP)
                    isOwn(rs[0].err, Sequelize.DatabaseError, 'query timeout')
                    assert.equal(rs[1].err, rs[0].err)
                    isMute = false
                    for (let f of [() => w.save([{ id: 'b' }], o), () => w.del([{ id: 'b' }, { id: 'c' }], o), () => w.insert([{ id: 'b' }, { id: 'c' }], o), () => o.transaction.commit()]) {
                        let r = watch(f())
                        await flush()
                        assert.equal(r.err, rs[0].err)
                    }
                    assert.equal(sqls(log).length, n + 1)
                    assert.deepEqual(evs.map(([k]) => k).sort(), ['del', 'insert', 'save', 'save', 'select'])
                    await si.close()
                })
            })

            it(`${dialect}: 交易已隨連線作廢而呼叫端未結束它者, 關閉實例不等候`, async function() {
                let isMute = false
                await run(dialect, (o) => (isMute && isData(o) ? 'mute' : undefined), async ({ w, si }) => {
                    let transaction = await w.genTransaction()
                    isMute = true
                    let r = watch(w.select({}, { instance: si, transaction }))
                    await until(r)
                    isOwn(r.err, Sequelize.DatabaseError, 'query timeout')
                    r = watch(si.close())
                    await until(r)
                    assert.equal(r.err, undefined)
                })
            })

            it(`${dialect}: 未給交易之save、del只有該筆ok為0, 其餘以新連線照常`, async function() {
                for (let k of ['save', 'del']) {
                    let isMute = true
                    let act = (o) => {
                        if (!isMute || !isData(o)) {
                            return undefined
                        }
                        isMute = false //只有第一句
                        return 'mute'
                    }
                    await run(dialect, act, async ({ w, si }) => {
                        let r = watch(w[k]([{ id: 'a' }, { id: 'b' }, { id: 'c' }], { instance: si }))
                        assert.equal(await until(r), Q + GAP)
                        assert.deepEqual(r.v.map((x) => [x.ok, x.err]), [[0, 'query timeout'], [1, undefined], [1, undefined]])
                    })
                }
            })

            it(`${dialect}: 伺服器停擺者, save、del之其餘各筆不再各等一次; 池內先前建立之閒置連線亦不再使用`, async function() {
                for (let k of ['save', 'del']) {
                    let isDown = false
                    await run(dialect, (o) => (isDown ? 'mute' : undefined), async ({ w, si, log }) => {
                        await Promise.all([1, 2, 3].map(() => w.select({}, { instance: si })))
                        assert.equal(new Set(sqls(log).map(([, n]) => n)).size, 3, '前提: 池內有三條連線')
                        isDown = true
                        let r = watch(w[k]([{ id: 'a' }, { id: 'b' }, { id: 'c' }], { instance: si }))
                        assert.equal(await until(r), Q + GAP + C)
                        isOwn(r.err, Sequelize.ConnectionError, 'connection timeout')
                        assert.equal(sqls(log).length, 4)
                    })
                }
            })

            it(`${dialect}: 提交無回應者為commit timeout`, async function() {
                await run(dialect, (o) => (/^COMMIT/.test(o.sql ?? '') ? 'mute' : undefined), async ({ w, si }) => {
                    let r = watch(w.insertBulk([{ id: 'a' }, { id: 'b' }], { instance: si }))
                    assert.equal(await until(r), Q + GAP)
                    isOwn(r.err, Sequelize.DatabaseError, 'commit timeout')
                })
            })

            it(`${dialect}: createStorage、genTransaction逾時者交出該錯誤`, async function() {
                await run(dialect, (o) => (isData(o) ? 'mute' : undefined), async ({ w, diags }) => {
                    let r = watch(w.createStorage())
                    assert.equal(await until(r), Q + GAP)
                    isOwn(r.err, Sequelize.DatabaseError, 'query timeout')
                    assert.deepEqual(diags, [['can not create table', { cl: 'users', errType: 'SequelizeDatabaseError', errCode: 'TIMEOUT' }]])
                    r = watch(w.genTransaction())
                    assert.equal(await until(r), Q + GAP)
                    isOwn(r.err, Sequelize.DatabaseError, 'query timeout')
                })
            })

        }

        it('postgres: 中斷後之關閉失敗者不影響結果, 沒有未處理之拒絕', async function() {
            let isMute = false
            let act = (o) => (!isMute ? undefined : isData(o) ? 'mute' : o.kind === 'end' ? { err: new Error('bad end') } : undefined)
            await run('postgres', act, async ({ w, si, log }) => {
                await w.select({}, { instance: si })
                isMute = true
                let r = watch(w.select({}, { instance: si }))
                await until(r)
                isOwn(r.err, Sequelize.DatabaseError, 'query timeout')
                assert.deepEqual(log.filter(([k]) => k === 'end').map(([, n]) => n), [1, 2], '前提: 中斷後確有另行關閉')
            })
        })

        it('createStorage: 伺服器已取消者原樣轉出; 其他原因之失敗仍為固定文字', async function() {
            await run('postgres', (o) => (isData(o) ? 'cancel' : undefined), async ({ w }) => {
                let r = watch(w.createStorage())
                assert.equal(await until(r), Q)
                assert.equal(r.err.parent.code, '57014')
            })
            await run('postgres', (o) => (isData(o) ? { err: new Error('x') } : undefined), async ({ w }) => {
                assert.equal(await w.createStorage().catch((err) => err), 'can not create table: users')
            })
        })

    })


    describe('關閉', function() {

        it('postgres: 不回應者5秒即視為已關閉, 銷毀連線並輸出一則診斷', async function() {
            let isMute = false
            await run('postgres', (o) => (isMute && o.kind === 'end' ? 'mute' : undefined), async ({ w, si, diags, details, kills }) => {
                await w.select({}, { instance: si })
                isMute = true
                let r = watch(si.close())
                await flush()
                await tick(GAP - 1)
                assert.ok(!r.done)
                await tick(1)
                assert.ok(r.done && !r.err)
                assert.deepEqual(kills(), [2])
                assert.deepEqual(diags, [['sequelize close failed', { mode: 'disconnect', errType: 'SequelizeConnectionError', errCode: 'TIMEOUT' }]])
                assert.equal(details[0].message, 'close timeout')
            }, { url: 'postgres://u:pw12@127.0.0.1:1' }) //細節經遮罩, 故密碼不用訊息所含之字
        })

        it('postgres: 關閉以其他原因失敗者照舊reject', async function() {
            let isBad = false
            await run('postgres', (o) => (isBad && o.kind === 'end' ? { err: new Error('bad end') } : undefined), async ({ w, si, diags }) => {
                await w.select({}, { instance: si })
                isBad = true
                let err = await si.close().then(() => null, (e) => e)
                assert.ok(String(err?.errors?.[0]?.message ?? err?.message).includes('bad end'), String(err))
                assert.deepEqual(diags, [])
            })
        })

        it('postgres: 正常者以驅動之正常關閉為之, 不銷毀', async function() {
            await run('postgres', () => undefined, async ({ w, si, log, kills }) => {
                await w.select({}, { instance: si })
                await si.close()
                assert.deepEqual(log.filter(([k]) => k === 'end').map(([, n]) => n), [1, 2])
                assert.deepEqual(kills(), [])
            })
        })

    })

})
