import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import Sequelize from 'sequelize'
import wo from '../src/WOrmReladb.mjs'


//rulebook R49(各等待之上限)之真SQL Server部分, 由api-mssql.test.mjs引入: 語句確為伺服器所取消、多筆寫入之交易確已回滾、逾時後同一連線與交易可繼續使用
//以另一條連線之未提交交易握鎖, 令語句等候而逾時; 不回應之伺服器見api-timeout


let Q = 900 //短上限, 其餘語句須能於此時間內完成


/**
 * 定義每句上限之測試套組
 *
 * @param {String} label 輸入後端名稱字串, 供describe標題使用
 * @param {Function} getOpt 輸入取得建構設定之函數
 */
export function defineTimeoutRealSuites(label, getOpt) {

    describe(`${label} 每句之上限(R49)`, function() {

        this.timeout(120000)

        let FD = path.resolve('./test/_tmp/api-timeout-real')
        let w = null //預設上限, 供準備與查核
        let si = null
        let ws = null //短上限
        let ss = null
        let sq = null

        before(async function() {
            fs.mkdirSync(FD, { recursive: true })
            wo({ url: 'sqlite://', funLog: () => {} }).genModelsByTabs(FD, { ttmo: { id: { type: 'STRING', pk: true }, name: 'STRING' } })
            let o = getOpt({ cl: 'ttmo', fdModels: FD, useStable: false })
            w = wo(o)
            await w.createStorage()
            si = await w.init()
            ws = wo({ ...o, queryTimeoutMs: Q })
            ws.on('error', () => {})
            ss = await ws.init()
            sq = si.mds.ttmo.sequelize
            await ws.select({}, { instance: ss })
        })

        after(async function() {
            await ss?.close()
            await sq?.query('DROP TABLE ttmo')
            await si?.close()
            fs.rmSync(FD, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        })

        beforeEach(async function() {
            await w.delAll({}, { instance: si })
            await w.insert([{ id: 'x', name: 'x0' }, { id: 'y', name: 'y0' }], { instance: si })
        })

        //t, 呼叫端之交易; 斷言失敗時亦須結束, 否則關閉實例時一直等它歸還連線
        let t = null
        afterEach(async function() {
            if (t && !t.finished) {
                await t.rollback()
            }
        })

        //rows, 資料庫之現況
        let rows = async () => (await w.select({}, { instance: si })).map((v) => `${v.id}:${v.name}`).sort()

        //withLock, 於另一條連線執行sql並握鎖期間執行fn, 其後回滾
        let withLock = async (sql, fn) => {
            let t = await sq.transaction()
            try {
                await sq.query(sql, { transaction: t })
                return await fn()
            }
            finally {
                await t.rollback()
            }
        }
        let LOCK_ALL = 'SELECT COUNT(*) AS n FROM ttmo WITH (TABLOCKX, HOLDLOCK)'

        //late, 執行fn並驗其不早於上限落定, 回傳拒絕之錯誤
        let late = async (fn) => {
            let t = Date.now()
            let err = await fn().then(() => null, (e) => e)
            assert.ok(Date.now() - t >= Q - 50)
            assert.ok(err instanceof Sequelize.DatabaseError, String(err))
            return err
        }
        let isCanceled = (err) => {
            assert.equal(err.parent.code, 'ETIMEOUT')
            assert.equal(err.code, undefined)
        }
        let isUnknown = (err) => {
            assert.equal(err.message, 'query timeout')
            assert.equal(err.code, 'TIMEOUT')
        }

        it('查詢等候鎖定而逾時: 驅動之錯誤原樣轉出, 同一實例照常使用', async function() {
            await withLock(LOCK_ALL, async () => {
                isCanceled(await late(() => ws.select({}, { instance: ss })))
                isCanceled(await late(() => ws.selectByPk('x', { instance: ss })))
            })
            assert.equal((await ws.select({}, { instance: ss })).length, 2)
        })

        it('執行過久之語句(WAITFOR DELAY)逾時, 上限取自建立該實例時之設定', async function() {
            isUnknown(await late(() => ss.mds.ttmo.sequelize.query(`WAITFOR DELAY '00:00:20'`)))
            await withLock(LOCK_ALL, async () => {
                isCanceled(await late(() => w.select({}, { instance: ss }))) //w之上限為預設之5分鐘
            })
        })

        it('多筆insert、insertBulk於中途逾時: 一筆不留, 為驅動之錯誤', async function() {
            for (let k of ['insert', 'insertBulk']) {
                await withLock(`INSERT INTO ttmo (id, name) VALUES ('b', 'lock')`, async () => {
                    isCanceled(await late(() => ws[k]([{ id: 'a', name: 'a1' }, { id: 'b', name: 'b1' }, { id: 'c', name: 'c1' }], { instance: ss })))
                })
                assert.deepEqual(await rows(), ['x:x0', 'y:y0'], k)
                assert.equal((await ws.insert({ id: 'a', name: 'a2' }, { instance: ss })).nInserted, 1)
                await w.del({ id: 'a' }, { instance: si })
            }
        })

        it('單筆insert、delAll逾時: 為query timeout, 同一實例照常使用', async function() {
            await withLock(LOCK_ALL, async () => {
                isUnknown(await late(() => ws.insert({ id: 'a', name: 'a1' }, { instance: ss })))
                isUnknown(await late(() => ws.delAll({}, { instance: ss })))
            })
            assert.deepEqual(await rows(), ['x:x0', 'y:y0'])
            assert.equal((await ws.delAll({ id: 'x' }, { instance: ss })).nDeleted, 1)
        })

        it('save、del: 只有被鎖住之該筆ok為0, 其餘各筆照常寫入', async function() {
            //共享鎖: 可讀而不可改
            await withLock(`SELECT * FROM ttmo WITH (HOLDLOCK, ROWLOCK) WHERE id = 'x'`, async () => {
                let r = await ws.save([{ id: 'x', name: 'x1' }, { id: 'y', name: 'y1' }], { instance: ss })
                assert.deepEqual(r.map((v) => [v.ok, v.err]), [[0, 'query timeout'], [1, undefined]])
                r = await ws.del([{ id: 'x' }, { id: 'y' }], { instance: ss })
                assert.deepEqual(r.map((v) => [v.ok, v.err]), [[0, 'query timeout'], [1, undefined]])
            })
            assert.deepEqual(await rows(), ['x:x0'])
        })

        it('呼叫端之交易內逾時: 連線與交易仍可用, 提交後逾時以外之寫入皆在', async function() {
            t = await ws.genTransaction()
            let o = { instance: ss, transaction: t }
            await withLock(`SELECT * FROM ttmo WITH (HOLDLOCK, ROWLOCK) WHERE id = 'x'`, async () => {
                assert.equal((await ws.insert({ id: 'a', name: 'a1' }, o)).nInserted, 1)
                let r = await ws.save({ id: 'x', name: 'x1' }, o)
                assert.deepEqual([r[0].ok, r[0].err], [0, 'query timeout'])
                assert.equal((await ws.insert({ id: 'b', name: 'b1' }, o)).nInserted, 1)
            })
            await t.commit()
            assert.deepEqual(await rows(), ['a:a1', 'b:b1', 'x:x0', 'y:y0'])
        })

    })

}
