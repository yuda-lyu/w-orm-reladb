import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import Sequelize from 'sequelize'
import wo from '../src/WOrmReladb.mjs'


//rulebook R50: sqlite之生成欄由資料庫計算, 寫入之數據帶有該欄者略去, 不報錯; 欄位不是由數據所給者仍為資料庫之錯誤; 沒有生成欄者不多送任何語句
//模型檔由genModelsByDB產生(w-auto-sequelize 1.0.133起列出生成欄), 所存者一律以另一條連線之原始SQL核對


let FD = path.resolve('./test/_tmp/api-gencols')
let ST = path.join(FD, 'g.sqlite')
let base = { url: 'sqlite://', storage: ST, fdModels: FD }

//gen, 產生操作物件; logs為所送出之各語句, evs為事件
let gen = (cl, ex = {}) => {
    let logs = []
    let evs = []
    let w = wo({ ...base, cl, logging: true, funLog: (label, safe, detail) => label === 'sql' && logs.push(detail), ...ex })
    w.on('change', (mode, data) => evs.push([mode, data]))
    w.on('error', (mode, data, err) => evs.push([mode, data, err]))
    return { w, logs, evs }
}


describe('R50 sqlite之生成欄', function() {

    this.timeout(20000) //重做之判定有誤者會一直重做, 以此判出

    let sq = null
    let sis = []
    let open = async (w) => {
        let si = await w.init()
        sis.push(si)
        return si
    }
    let rows = async (sql) => (await sq.query(sql))[0]

    before(async function() {
        fs.rmSync(FD, { recursive: true, force: true })
        fs.mkdirSync(FD, { recursive: true })
        sq = new Sequelize({ dialect: 'sqlite', storage: ST, logging: false })
        for (let s of [
            'CREATE TABLE tgen (id TEXT NOT NULL PRIMARY KEY, a INTEGER, v2 INTEGER GENERATED ALWAYS AS (a * 2) VIRTUAL, s3 INTEGER GENERATED ALWAYS AS (a * 3) STORED, "q 4" INTEGER AS (a * 4), b TEXT)',
            //ttrg之v2為一般欄位, 而新增時之觸發器寫入tgen之生成欄v2, 故其新增恆以同一文字被拒
            'CREATE TABLE ttrg (id TEXT NOT NULL PRIMARY KEY, a INTEGER, v2 INTEGER)',
            `INSERT INTO ttrg (id, a, v2) VALUES ('x', 1, 1)`,
            'CREATE TRIGGER gg AFTER INSERT ON ttrg BEGIN INSERT INTO tgen (id, v2) VALUES (new.id, 1); END',
        ]) {
            await sq.query(s)
        }
        await wo({ ...base, funLog: () => {} }).genModelsByDB({ dialect: 'sqlite', storage: ST, fdModels: FD })
        //自寫之模型: 屬性名與欄名不同, hook可自行設入生成欄
        fs.writeFileSync(path.join(FD, 'tmap.js'), `module.exports = (sequelize, DataTypes) => sequelize.define('tmap', {
    id: { type: DataTypes.TEXT, primaryKey: true },
    a: DataTypes.INTEGER,
    twice: { type: DataTypes.INTEGER, field: 'v2' },
    s3: DataTypes.INTEGER,
}, { tableName: 'tgen', hooks: { beforeCreate: (r) => {
    if (r.a === 9) { r.s3 = 1 }
    if (r.a === 8) { let p = Proxy.revocable({}, {}); p.revoke(); throw p.proxy }
} } })\n`, 'utf8')
    })

    after(async function() {
        await sq?.close()
        fs.rmSync(FD, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })

    beforeEach(async function() {
        await sq.query('DELETE FROM tgen')
        await sq.query(`INSERT INTO tgen (id, a, b) VALUES ('x', 5, 'x0')`)
    })

    afterEach(async function() {
        for (let si of sis.splice(0)) {
            await si.close()
        }
    })

    it('讀回之列帶有生成欄, 可用於條件', async function() {
        let { w } = gen('tgen')
        assert.deepEqual(await w.select({ v2: 10, s3: { $gt: 14 } }), [{ 'id': 'x', 'a': 5, 'v2': 10, 's3': 15, 'q 4': 20, 'b': 'x0' }])
    })

    it('save: 讀回後改他欄再存者照常更新, 生成欄由資料庫重算; 只有生成欄與現值不同者為沒有改動; 新列亦同', async function() {
        let { w, evs } = gen('tgen')
        let [r] = await w.select()
        assert.deepEqual(await w.save({ ...r, a: 7 }), [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }])
        assert.deepEqual(await w.save({ id: 'x', v2: 999 }), [{ n: 1, nInserted: 0, nModified: 0, ok: 1 }])
        assert.deepEqual(await w.save({ ...r, id: 'y', a: 1 }), [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }])
        assert.deepEqual(await rows('SELECT * FROM tgen ORDER BY id'), [
            { 'id': 'x', 'a': 7, 'v2': 14, 's3': 21, 'q 4': 28, 'b': 'x0' },
            { 'id': 'y', 'a': 1, 'v2': 2, 's3': 3, 'q 4': 4, 'b': 'x0' },
        ])
        assert.deepEqual(evs.map(([mode]) => mode), ['save', 'save', 'insert', 'save'])
    })

    it('insert、insertBulk: 單筆、多筆與呼叫端之交易皆略去; 不改動所給之數據, change事件之數據為所給者', async function() {
        for (let k of ['insert', 'insertBulk']) {
            for (let bTx of [false, true]) {
                await sq.query('DELETE FROM tgen')
                let { w, evs } = gen('tgen')
                let si = await open(w)
                let transaction = bTx ? await w.genTransaction() : null
                let data = [{ id: 'a', a: 1, b: 'a0' }, { 'id': 'b', 'a': 2, 'v2': 0, 'q 4': 0 }, { id: 'c', a: 3, s3: 0 }]
                let old = structuredClone(data)
                assert.deepEqual(await w[k](data, { instance: si, transaction }), { n: 3, nInserted: 3, ok: 1 })
                assert.equal((await w[k]({ id: 'd', a: 4, s3: 0 }, { instance: si, transaction })).nInserted, 1)
                await transaction?.commit()
                assert.deepEqual(data, old)
                assert.deepEqual(evs[0], [k, old])
                assert.deepEqual(await rows('SELECT id, a, v2, s3, b FROM tgen ORDER BY id'), [
                    { id: 'a', a: 1, v2: 2, s3: 3, b: 'a0' },
                    { id: 'b', a: 2, v2: 4, s3: 6, b: null },
                    { id: 'c', a: 3, v2: 6, s3: 9, b: null },
                    { id: 'd', a: 4, v2: 8, s3: 12, b: null },
                ])
            }
        }
    })

    it('重做者仍屬呼叫端所給之交易: 回復後皆不生效', async function() {
        for (let k of ['insert', 'insertBulk', 'save']) {
            let { w } = gen('tgen')
            let instance = await open(w)
            let transaction = await w.genTransaction()
            await w[k]([{ id: 'a', a: 1, v2: 0 }, { id: 'b', a: 2, v2: 0 }], { instance, transaction })
            assert.deepEqual(await w.select({ id: { $in: ['a', 'b'] } }, { instance, transaction }).then((rs) => rs.map((r) => r.v2)), [2, 4], k)
            await transaction.rollback()
            assert.deepEqual(await rows('SELECT id FROM tgen'), [{ id: 'x' }], k)
        }
    })

    it('原型鏈上之欄位仍不寫入', async function() {
        class Row {
            constructor() {
                Object.assign(this, { id: 'p', v2: 0 })
            }
        }
        Row.prototype.b = 'inherited'
        let { w } = gen('tgen')
        await w.insert(new Row())
        assert.deepEqual(await rows(`SELECT id, b FROM tgen WHERE id = 'p'`), [{ id: 'p', b: null }])
    })

    it('屬性名與欄名不同者亦略去; 由hook設入者仍為資料庫之錯誤且不寫入', async function() {
        let { w } = gen('tmap')
        assert.equal((await w.insert({ id: 'm', a: 2, twice: 0 })).nInserted, 1)
        await assert.rejects(() => w.insert({ id: 'h', a: 9, twice: 0 }), (err) => err.parent.message === 'SQLITE_ERROR: cannot INSERT into generated column "s3"')
        assert.deepEqual(await rows('SELECT id, v2 FROM tgen ORDER BY id'), [{ id: 'm', v2: 4 }, { id: 'x', v2: 10 }])
    })

    it('hook拋出之值為讀取即拋錯者: 不以讀取所拋之另一個錯誤取代(R7)', async function() {
        let { w, evs } = gen('tmap')
        assert.equal(await w.insert({ id: 'h', a: 8, twice: 0 }).then(() => 'resolve', () => 'reject'), 'reject')
        assert.deepEqual(await w.save({ id: 'h', a: 8, twice: 0 }), [{ n: 1, nInserted: 0, nModified: 0, ok: 0, err: 'unknown error' }])
        assert.deepEqual(evs.filter((v) => v.length === 3).map((v) => v[2]), ['unknown error', 'unknown error'])
    })

    it('沒有生成欄或未給該欄者, 只送出該次寫入之語句; 得知後同一實例不再重做', async function() {
        let { w, logs } = gen('tgen')
        let si = await open(w)
        let run = async (row) => {
            logs.length = 0
            await w.insert(row, { instance: si })
            return logs.filter((s) => s.includes('INSERT')).length
        }
        assert.equal(await run({ id: '1', a: 1 }), 1)
        assert.equal(await run({ id: '2', a: 1, v2: 0, s3: 0 }), 3)
        assert.equal(await run({ id: '3', a: 1, v2: 0, s3: 0 }), 1)
    })

    it('同一實例上並行之寫入: 得知前已送出者各自重做, 皆成功', async function() {
        let { w, logs } = gen('tgen', { useStable: false })
        let instance = await open(w)
        let r = await Promise.all(['1', '2', '3'].map((id) => w.insert({ id, a: 1, v2: 0 }, { instance })))
        assert.deepEqual(r.map((v) => v.nInserted), [1, 1, 1])
        assert.equal(logs.filter((s) => s.includes('INSERT')).length, 6)
    })

    it('由觸發器所寫者: 重做一次仍被拒即為失敗, 同名之一般欄位於其後之寫入不略去', async function() {
        let { w, logs, evs } = gen('ttrg')
        let instance = await open(w)
        await assert.rejects(() => w.insert({ id: '1', a: 9, v2: 9 }, { instance }), (err) => err.parent.message === 'SQLITE_ERROR: cannot INSERT into generated column "v2"')
        assert.equal(logs.filter((s) => s.includes('INSERT')).length, 2)
        assert.equal(evs.length, 1)
        assert.equal((await w.save({ id: 'x', v2: 7 }, { instance }))[0].nModified, 1)
        assert.deepEqual(await rows('SELECT * FROM ttrg'), [{ id: 'x', a: 1, v2: 7 }])
    })

})
