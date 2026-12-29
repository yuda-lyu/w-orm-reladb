import fs from 'fs'
import path from 'path'
import vm from 'vm'
import assert from 'assert/strict'
import wo from '../src/WOrmReladb.mjs'


//本檔為mssql與sqlite共用之[呼叫當下之快照、逐實例之開關、檢核與寫入為同一份、批次之形狀]測試套組, 由api-callsnap-sqlite.test.mjs與api-mssql.test.mjs引入
//規格句(rulebook R42、R43、R44; 斷言註解引用):
//  R42-1 find、selectByPk之主鍵、option於呼叫當下取快照: 呼叫後改值、刪鍵、加鍵、對$in之陣列加元素、改動Date, 皆不影響本次操作, 不論佇列是否忙碌
//  R42-2 option只複製第一層: instance、transaction為原參考; 條件不合法、選項不可讀者之通道、訊息與次序不變
//  R43-1 每次init()、createStorage()、各函數自行初始化者各自持有自己之實例: 關閉其一不影響其他; close可重複呼叫
//  R43-2 [實例已關閉]逐實例判定; genTransaction取最近一次init()而仍開啟者
//  R43-3 createStorage於useStable時與其他函數同一佇列, 並行者皆正常完成, 結束後沒有開啟中之連線
//  R44-1 檢核只看自有可列舉之欄位: 原型上之存取器被呼叫0次, 檢核所見即寫入之值
//  R44-2 批次中有不是物件之元素者整批reject: invalid data[<索引>]: must be an object, error事件恰一次, 與autoGenPk無關, 未寫入; del維持逐筆ok為0
//  R44-3 是否為陣列只看Array.isArray: 自訂Symbol.toStringTag之物件為一列


let genModel = (cl, cols) => [
    'module.exports = function(sequelize, DataTypes) {',
    `    return sequelize.define('${cl}', {`,
    '        id: { type: DataTypes.STRING, allowNull: false, primaryKey: true },',
    cols.map((v) => `        ${v},`).join('\n'),
    `    }, { tableName: '${cl}' })`,
    '}',
    '',
].join('\n')

let settle = (pm) => pm.then((v) => ({ v })).catch((err) => ({ err: String((err && err.message) || err) }))


/**
 * 定義共用測試套組
 *
 * @param {String} label 輸入後端名稱字串('sqlite'或'mssql')
 * @param {Function} getOpt 輸入取得建構設定之函數
 */
export function defineCallSnapSuites(label, getOpt) {

    let isSqlite = label === 'sqlite'
    let fd = path.resolve(`./test/_tmp/api-callsnap-${label}`)

    describe(`${label} 呼叫當下之快照、逐實例之開關、批次之形狀(R42–R44)`, function() {

        let nId = 0
        let newId = () => `cs-${++nId}`
        let mk = (ex = {}) => {
            let w = wo(getOpt({ cl: 'csrow', fdModels: fd, ...ex }))
            w.evs = []
            w.on('error', (mode, data, err) => w.evs.push(['error', mode, err]))
            w.on('change', (mode, data, res) => w.evs.push(['change', mode, res]))
            return w
        }
        let adm = null //供播種與讀回
        let cs = null

        //use, 取得設定相同而可重複使用之物件, 其cs為自己開啟並持有之實例; 事件紀錄清空
        let used = new Map()
        let use = async (ex = {}) => {
            let k = JSON.stringify(ex)
            if (!used.has(k)) {
                let w = mk(ex)
                w.cs = { instance: await w.init() }
                used.set(k, w)
            }
            let w = used.get(k)
            w.evs.length = 0
            return w
        }

        let seed = async (rows) => {
            await adm.delAll({}, cs)
            await adm.insert(rows, cs)
        }
        let ids = async () => (await adm.select({}, cs)).map((v) => v.id).sort()

        before(async function() {
            fs.mkdirSync(fd, { recursive: true })
            fs.writeFileSync(path.join(fd, 'csrow.js'), genModel('csrow', [
                'name: { type: DataTypes.STRING, allowNull: true }',
                'n: { type: DataTypes.INTEGER, allowNull: true }',
                'd: { type: DataTypes.DATE, allowNull: true }',
                'o: { type: DataTypes.DATEONLY, allowNull: true }',
                'b: { type: DataTypes.BLOB, allowNull: true }',
                ...(isSqlite ? ['j: { type: DataTypes.JSON, allowNull: true }'] : []),
            ]), 'utf8')
            adm = mk()
            await adm.createStorage()
            let instance = await adm.init()
            cs = { instance }
        })

        after(async function() {
            for (let v of [cs, ...[...used.values()].map((w) => w.cs)]) {
                await (v && v.instance.close())
            }
            fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        })


        describe('條件、主鍵與選項於呼叫當下取快照(R42)', function() {

            let D1 = Date.UTC(2024, 0, 1)
            let ROWS = [
                { id: 'a', name: 'x', n: 1, d: new Date(D1) },
                { id: 'b', name: 'y', n: 2, d: new Date(D1 + 864e5) },
                { id: 'c', name: 'z', n: 3, d: new Date(D1 + 2 * 864e5) },
            ]

            //FINDS, [說明, 產生條件, 呼叫後之改動, 命中之主鍵]
            let FINDS = [
                ['改值', () => ({ id: 'a' }), (f) => {
                    f.id = 'b'
                }, ['a']],
                ['刪鍵', () => ({ id: 'a' }), (f) => {
                    delete f.id
                }, ['a']],
                ['加鍵', () => ({}), (f) => {
                    f.id = 'a'
                }, ['a', 'b', 'c']],
                ['加為不合法之鍵', () => ({ name: 'x' }), (f) => {
                    f.$regex = 'x'
                }, ['a']],
                ['$in之陣列加元素', () => ({ id: { $in: ['a'] } }), (f) => {
                    f.id.$in.push('b')
                }, ['a']],
                ['巢狀$or改值', () => ({ $or: [{ id: 'a' }, { n: { $gte: 3 } }] }), (f) => {
                    f.$or[1].n.$gte = 0
                    f.$or.push({ id: 'b' })
                }, ['a', 'c']],
                ['Date改時間', () => ({ d: { $lte: new Date(D1) } }), (f) => {
                    f.d.$lte.setTime(D1 + 9 * 864e5)
                }, ['a']],
            ]

            for (let useStable of [true, false]) {
                for (let isBusy of [false, true]) {
                    let what = `useStable為${useStable}, 佇列${isBusy ? '忙碌' : '空'}`

                    //call, 忙碌者先排入一個操作而不等待
                    let call = async (fn) => {
                        let w = await use({ useStable })
                        let pre = isBusy ? w.selectByPk('c', w.cs) : null
                        let r = await fn(w)
                        await pre
                        return { r, w }
                    }

                    for (let [t, mkFind, change, hits] of FINDS) {
                        it(`${what}: select、delAll之條件於呼叫後${t}, 命中之列依呼叫當下`, async function() {
                            //R42-1
                            await seed(ROWS)
                            let { r } = await call((w) => {
                                let f = mkFind()
                                let pm = w.select(f, w.cs)
                                change(f)
                                return settle(pm)
                            })
                            assert.deepEqual(r.v && r.v.map((v) => v.id).sort(), hits, r.err)
                            r = (await call((w) => {
                                let f = mkFind()
                                let pm = w.delAll(f, w.cs)
                                change(f)
                                return settle(pm)
                            })).r
                            assert.deepEqual(r, { v: { n: hits.length, nDeleted: hits.length, ok: 1 } })
                            assert.deepEqual(await ids(), ['a', 'b', 'c'].filter((v) => !hits.includes(v)))
                        })
                    }

                    it(`${what}: 選項於呼叫後改動, 各函數仍依呼叫當下之值`, async function() {
                        //R42-1、R42-2: instance換為已關閉者、transaction換為已結束者、returnList與autoInsert反轉
                        await seed(ROWS)
                        let wt = mk()
                        let closed = await wt.init()
                        await closed.close()
                        let bad = (o) => Object.assign(o, { instance: closed, transaction: { finished: 'commit', id: 'x' }, returnList: !o.returnList, autoInsert: true, extra: 1 })
                        let run = async (fn, args, option = {}) => (await call((w) => {
                            let o = { ...w.cs, ...option }
                            let pm = w[fn](...args, o)
                            bad(o)
                            return settle(pm)
                        })).r
                        assert.deepEqual((await run('select', [{ id: 'a' }])).v?.length, 1)
                        assert.deepEqual((await run('selectByPk', ['a'])).v?.name, 'x')
                        assert.deepEqual(await run('insert', [{ id: 'e1' }], { returnList: true }), { v: [{ n: 1, nInserted: 1, ok: 1 }] })
                        assert.deepEqual(await run('insertBulk', [{ id: 'e2' }]), { v: { n: 1, nInserted: 1, ok: 1 } })
                        assert.deepEqual(await run('save', [{ id: 'e3' }], { autoInsert: false }), { v: [{ n: 0, nInserted: 0, nModified: 0, ok: 1 }] })
                        assert.deepEqual(await run('del', [{ id: 'e1' }]), { v: [{ n: 1, nDeleted: 1, ok: 1 }] })
                        assert.deepEqual(await run('delAll', [{ id: 'e2' }]), { v: { n: 1, nDeleted: 1, ok: 1 } })
                        assert.deepEqual(await ids(), ['a', 'b', 'c'])
                    })

                    it(`${what}: 選項於呼叫後刪除交易, 仍於該交易內執行`, async function() {
                        //R42-1: transaction為原參考
                        await seed(ROWS)
                        let w = mk({ useStable })
                        let instance = await w.init()
                        try {
                            let transaction = await w.genTransaction()
                            let pre = isBusy ? w.selectByPk('c', { instance, transaction }) : null
                            let o = { instance, transaction }
                            let pm = settle(w.delAll({}, o))
                            delete o.transaction
                            let r = await pm
                            await pre
                            await transaction.rollback()
                            assert.deepEqual(r, { v: { n: 3, nDeleted: 3, ok: 1 } })
                        }
                        finally {
                            await instance.close()
                        }
                        assert.deepEqual(await ids(), ['a', 'b', 'c'])
                    })
                }
            }

            it('selectByPk之主鍵為物件者, 其可讀與否依呼叫當下: 其後才撤銷者回null', async function() {
                //R42-1
                let { proxy, revoke } = Proxy.revocable({}, {})
                let w = await use()
                let pm = settle(w.selectByPk(proxy, w.cs))
                revoke()
                assert.deepEqual(await pm, { v: null })
                assert.deepEqual(w.evs, [])
            })

            it('條件不合法者: 訊息與次序不變, 已關閉之實例先於條件, error事件恰一次', async function() {
                //R42-2: 對照案
                await seed(ROWS)
                let w = await use()
                let hidden = Object.defineProperty({ id: 'a' }, 'name', { value: 'x', enumerable: false })
                let FBADS = {
                    '不可列舉之鍵': hidden,
                    '存取器': {
                        get id() {
                            return 'a'
                        }
                    },
                    '陣列之洞': { id: { $in: Array(1) } },
                    'Symbol鍵': { id: 'a', [Symbol('s')]: 1 },
                    '運算子': { $where: 1 },
                }
                for (let fn of ['select', 'delAll']) {
                    for (let [t, f] of Object.entries(FBADS)) {
                        w.evs.length = 0
                        let r = await settle(w[fn](f, w.cs))
                        assert.ok(/^invalid find: /.test(r.err), `${fn} ${t}: ${JSON.stringify(r)}`)
                        assert.deepEqual(w.evs, [['error', fn, r.err]], t)
                    }
                    let w2 = mk()
                    let ins = await w2.init()
                    await ins.close()
                    let r = await settle(w2[fn]({ $where: 1 }, { instance: ins }))
                    assert.ok(/instance is closed/.test(r.err), r.err)
                }
                assert.deepEqual(await ids(), ['a', 'b', 'c'])
            })

        })


        describe('逐實例之開關(R43)', function() {

            it('連續init兩次: 關閉前一個之後, 後一個仍可查詢與寫入, 前一個為已關閉', async function() {
                //R43-1、R43-2
                await seed([{ id: 'a', name: 'x' }])
                let w = mk()
                let i1 = await w.init()
                let i2 = await w.init()
                try {
                    await i1.close()
                    assert.deepEqual((await settle(w.select({}, { instance: i2 }))).v?.map((v) => v.id), ['a'])
                    assert.deepEqual(await settle(w.insert({ id: 'b' }, { instance: i2 })), { v: { n: 1, nInserted: 1, ok: 1 } })
                    for (let fn of ['select', 'delAll']) {
                        assert.ok(/instance is closed/.test((await settle(w[fn]({}, { instance: i1 }))).err), fn)
                    }
                    for (let fn of ['insert', 'insertBulk', 'save', 'del']) {
                        assert.ok(/instance is closed/.test((await settle(w[fn]({ id: 'q' }, { instance: i1 }))).err), fn)
                    }
                    assert.ok(/instance is closed/.test((await settle(w.selectByPk('a', { instance: i1 }))).err))
                    assert.ok(/instance is closed/.test((await settle(w.selectByPk('a', { instance: { ...i1 } }))).err), '淺複本亦依其close辨認')
                }
                finally {
                    await i2.close()
                }
                assert.deepEqual(await ids(), ['a', 'b'])
            })

            it('關閉後一個之後, 前一個仍可用; close可重複呼叫, 並行呼叫者共用同一次關閉', async function() {
                //R43-1
                let w = mk()
                let i1 = await w.init()
                let i2 = await w.init()
                let sq = i2.mds.csrow.sequelize
                let nClose = 0
                sq.close = (...a) => {
                    nClose++
                    return Object.getPrototypeOf(sq).close.apply(sq, a)
                }
                assert.deepEqual(await Promise.all([settle(i2.close()), settle(i2.close())]), [{ v: undefined }, { v: undefined }])
                assert.deepEqual(await settle(i2.close()), { v: undefined })
                assert.equal(nClose, 1)
                assert.ok(Array.isArray((await settle(w.select({}, { instance: i1 }))).v))
                await i1.close()
                assert.ok(/instance is closed/.test((await settle(w.select({}, { instance: i1 }))).err))
            })

            it('持有實例時, 未給實例之呼叫自行開關而不影響所持有者', async function() {
                //R43-1: useStable兩種皆然
                for (let useStable of [true, false]) {
                    let w = mk({ useStable })
                    let instance = await w.init()
                    try {
                        await w.select()
                        await w.save({ id: 'k', name: 'v' })
                        await w.createStorage()
                        assert.deepEqual((await settle(w.selectByPk('k', { instance }))).v?.name, 'v', `useStable為${useStable}`)
                        let t = await w.genTransaction()
                        await t.rollback()
                    }
                    finally {
                        await instance.close()
                    }
                }
            })

            it('genTransaction取最近一次init而仍開啟者; 全部關閉後為invalid sequelize', async function() {
                //R43-2
                let w = mk()
                assert.deepEqual(await settle(w.genTransaction()), { err: 'invalid sequelize' })
                let i1 = await w.init()
                let i2 = await w.init()
                let of = async () => {
                    let t = await w.genTransaction()
                    let r = [i1, i2].findIndex((v) => v.mds.csrow.sequelize === t.sequelize)
                    await t.rollback()
                    return r
                }
                assert.equal(await of(), 1)
                await i2.close()
                assert.equal(await of(), 0)
                await i1.close()
                assert.deepEqual(await settle(w.genTransaction()), { err: 'invalid sequelize' })
            })

            it('同一資料庫另一物件所取得之實例: 已關閉者為已關閉, 仍開啟者可用', async function() {
                //R43-2: 依實例判定, 不看由哪一個物件取得
                let w = mk()
                let other = await mk().init()
                assert.ok(Array.isArray((await settle(w.select({}, { instance: other }))).v))
                await other.close()
                assert.ok(/instance is closed/.test((await settle(w.select({}, { instance: other }))).err))
            })

            it('createStorage於useStable為true時與其他函數同一佇列: 前一個函數未完成時不開始', async function() {
                //R43-3; 對照: useStable為false者不等候
                let w = mk({ useStable: true })
                let instance = await w.init()
                let open = null
                let gate = new Promise((resolve) => {
                    open = resolve
                })
                let isDone = false
                let ps = []
                try {
                    instance.mds.csrow.addHook('beforeFind', () => gate)
                    ps.push(settle(w.select({}, { instance })))
                    ps.push(settle(w.createStorage()).then((r) => {
                        isDone = true
                        return r
                    }))
                    for (let i = 0; i < 3; i++) {
                        assert.deepEqual(await settle(mk({ useStable: false }).createStorage()), { v: 'created' }, '前提: 其間不進佇列者可完成')
                    }
                    assert.equal(isDone, false)
                }
                finally {
                    open()
                    await Promise.all(ps)
                    await instance.close()
                }
                assert.deepEqual((await ps[1]), { v: 'created' })
            })

            it('認不出之實例(只有mds而沒有init所給之close): 以所用之物件有無尚未關閉之實例判定', async function() {
                //R43-2
                let w = mk()
                let i1 = await w.init()
                let instance = { mds: i1.mds }
                assert.ok(Array.isArray((await settle(w.select({}, { instance }))).v))
                await i1.close()
                for (let fn of ['select', 'delAll']) {
                    assert.ok(/instance is closed/.test((await settle(w[fn]({}, { instance }))).err), fn)
                }
            })

            for (let useStable of [true, false]) {
                it(`並行createStorage三次與select、insert交錯(useStable為${useStable}): 全部正常完成, 結束後沒有開啟中之連線`, async function() {
                    //R43-3
                    let w = mk({ useStable })
                    let Sq = Object.getPrototypeOf(cs.instance.mds.csrow.sequelize)
                    let nClose = 0
                    let opened = new Set()
                    let old = { close: Sq.close, define: Sq.define }
                    Sq.define = function(...a) {
                        opened.add(this)
                        return old.define.apply(this, a)
                    }
                    Sq.close = async function(...a) {
                        let r = await old.close.apply(this, a)
                        nClose++
                        opened.delete(this)
                        return r
                    }
                    let rs = []
                    let idx = [newId(), newId()]
                    try {
                        //sqlite未用佇列者同時寫入會互等對方之鎖, 該設定只並行讀取類
                        rs = await Promise.all([
                            settle(w.createStorage()),
                            settle(w.select()),
                            settle(w.createStorage()),
                            ...(useStable ? [settle(w.insert({ id: idx[0] })), settle(w.insert({ id: idx[1] }))] : [settle(w.selectByPk('a'))]),
                            settle(w.createStorage()),
                            settle(w.select()),
                        ])
                    }
                    finally {
                        Object.assign(Sq, old)
                    }
                    assert.deepEqual(rs.filter((v) => v.err), [])
                    assert.deepEqual(rs.filter((v) => v.v === 'created').length, 3)
                    assert.equal(opened.size, 0, `仍開啟${opened.size}`)
                    assert.equal(nClose, rs.length)
                    if (useStable) {
                        assert.deepEqual((await ids()).filter((v) => idx.includes(v)), [...idx].sort())
                    }
                })
            }

            if (isSqlite) {
                it('兩個實例皆關閉後, 資料庫檔可刪除', async function() {
                    //R43-1
                    let storage = path.join(fd, 'two.sqlite')
                    let w = mk({ storage })
                    await w.createStorage()
                    let i1 = await w.init()
                    let i2 = await w.init()
                    await w.insert({ id: 'a' }, { instance: i1 })
                    await w.insert({ id: 'b' }, { instance: i2 })
                    await i1.close()
                    await i2.close()
                    fs.unlinkSync(storage)
                    assert.equal(fs.existsSync(storage), false)
                })
            }

        })


        describe('檢核與寫入為同一份資料(R44-1)', function() {

            //mkRow, 原型上之可列舉存取器於被讀取時改寫自有欄位; hit記錄被呼叫之次數
            let mkRow = (own, to) => {
                let hit = { n: 0 }
                let proto = {}
                for (let k of ['aaa', 'zzz', 'name', 'd', 'id']) {
                    if (!(k in own)) {
                        Object.defineProperty(proto, k, {
                            enumerable: true,
                            configurable: true,
                            get() {
                                hit.n++
                                Object.assign(this, to)
                                return undefined
                            },
                        })
                    }
                }
                return { hit, row: Object.assign(Object.create(proto), own) }
            }

            let CASES = [
                ['日期', () => ({ id: newId(), d: new Date(0) }), { d: new Date(8.64e15) }, (v) => new Date(v.d).getTime() === 0],
                ['主鍵', () => ({ id: newId(), name: 'ok' }), { id: 'evil\u0000' }, (v) => v.name === 'ok'],
                ['文字', () => ({ id: newId(), name: 'ok' }), { name: 'bad\ud800' }, (v) => v.name === 'ok'],
                ['日期為字串', () => ({ id: newId(), o: '2024-02-29' }), { o: '2024-02-30' }, (v) => String(v.o).startsWith('2024-02-29')],
                ['文字, 另有須換為Buffer之欄', () => ({ id: newId(), b: new Uint8Array([1, 2]) }), { name: 'evil' }, (v) => v.name === null && [...v.b].join() === '1,2'],
            ]
            for (let fn of ['insert', 'insertBulk', 'save']) {
                for (let [t, mkOwn, to, isOk] of CASES) {
                    it(`${fn}, 原型之存取器於被讀取時改寫${t}: 被呼叫0次, 寫入所給之值`, async function() {
                        let own = mkOwn()
                        let { hit, row } = mkRow(own, to)
                        let w = await use()
                        let r = await settle(w[fn]([row], w.cs))
                        assert.equal(r.err, undefined)
                        assert.equal(hit.n, 0)
                        let v = await adm.selectByPk(own.id, cs)
                        assert.ok(v !== null && isOk(v), JSON.stringify(v))
                    })
                }

                it(`${fn}, 未帶主鍵而原型之存取器回傳主鍵: 視為未帶, 存取器被呼叫0次`, async function() {
                    let hit = 0
                    let row = Object.assign(Object.create({
                        get id() {
                            hit++
                            return 'inherited'
                        },
                    }), { name: 'ok' })
                    let w = await use()
                    let r = await settle(w[fn](row, w.cs))
                    assert.equal(r.err, undefined)
                    assert.equal(hit, 0)
                    assert.equal(await adm.selectByPk('inherited', cs), null)
                })
            }

            it('del: 原型之主鍵存取器被呼叫0次, 該筆ok為0', async function() {
                let hit = 0
                let row = Object.assign(Object.create({
                    get id() {
                        hit++
                        return 'a'
                    },
                }), { name: 'ok' })
                let w = await use()
                assert.deepEqual(await w.del(row, w.cs), [{ n: 0, nDeleted: 0, ok: 0, err: 'invalid data[0].id' }])
                assert.equal(hit, 0)
            })

            if (isSqlite) {
                it('巢狀之類別實例: 其原型之可列舉存取器被呼叫0次, 寫入其自有欄位', async function() {
                    let hit = 0
                    let j = {
                        a: [Object.assign(Object.create({
                            get zz() {
                                hit++
                                this.v = 'bad\ud800'
                                return 1
                            },
                        }), { v: 'ok' })]
                    }
                    let id = newId()
                    let w = await use()
                    let r = await settle(w.insert({ id, j }, w.cs))
                    assert.equal(r.err, undefined)
                    assert.equal(hit, 0)
                    let v = await adm.selectByPk(id, cs)
                    assert.deepEqual(typeof v.j === 'string' ? JSON.parse(v.j) : v.j, { a: [{ v: 'ok' }] })
                })
            }

            it('自有欄位之孤立代理字元照拒(含巢狀類別實例), 事件之數據保留原型', async function() {
                //對照案: 只縮小至自有欄位
                class U {
                    constructor(v) {
                        Object.assign(this, v)
                    }

                    hi() {
                        return this.name
                    }
                }
                let w = await use()
                let r = await settle(w.insert(new U({ id: newId(), name: 'x', n: new U({ v: ['a\ud800'] }) }), w.cs))
                assert.equal(r.err, 'invalid data: string contains lone surrogate at [data[0].n.v[0]]')
                let got = null
                w.once('change', (mode, data) => {
                    got = data[0].hi()
                })
                await w.insert(new U({ id: newId(), name: 'x' }), w.cs)
                assert.equal(got, 'x')
            })

        })


        describe('批次之形狀(R44-2、R44-3)', function() {

            let BADS = { 'null': null, undefined, '數字': 5, '字串': 'abc', '布林': true, '陣列': [1], '空陣列': [], '函數': () => {} }
            for (let fn of ['insert', 'insertBulk', 'save']) {
                for (let autoGenPk of [true, false]) {
                    for (let [t, v] of Object.entries(BADS)) {
                        it(`${fn}(autoGenPk為${autoGenPk}), 其中一個元素為${t}: 整批reject, error事件恰一次, 未寫入`, async function() {
                            let id = newId()
                            let w = await use({ autoGenPk })
                            let r = await settle(w[fn]([{ id, name: 'x' }, v], w.cs))
                            assert.deepEqual(r, { err: 'invalid data[1]: must be an object' })
                            assert.deepEqual(w.evs, [['error', fn, r.err]])
                            assert.equal(await adm.selectByPk(id, cs), null)
                        })
                    }
                }

                it(`${fn}: 唯一元素為有內容而不是物件者整批reject, 不連線亦不載入model`, async function() {
                    for (let v of [5, 'abc', [1], true]) {
                        let w = mk({ cl: 'none' })
                        assert.deepEqual(await settle(w[fn]([v])), { err: 'invalid data[0]: must be an object' })
                        assert.equal(w.evs.length, 1)
                    }
                })

                it(`${fn}: 沒有數據者之處置不變`, async function() {
                    //對照案
                    let w = mk({ cl: 'none' })
                    let exp = fn === 'save' ? [] : { n: 0, nInserted: 0, ok: 1 }
                    for (let v of [[], [null], [undefined], [''], [NaN], [[]], null, undefined, 5, 'abc', {}]) {
                        assert.deepEqual(await settle(w[fn](v)), { v: exp }, JSON.stringify(v))
                    }
                    assert.deepEqual(w.evs, [])
                })

                for (let [t, tag] of [['Array', 'Array'], ['其他文字', 'Row']]) {
                    it(`${fn}: 自訂標籤為${t}之單一物件為一列`, async function() {
                        //R44-3
                        for (let isIn of [false, true]) {
                            let id = newId()
                            let row = { id, name: 'x', [Symbol.toStringTag]: tag }
                            let w = await use()
                            let r = await settle(w[fn](isIn ? [row] : row, w.cs))
                            assert.equal(r.err, undefined)
                            assert.equal(fn === 'save' ? r.v[0]?.nInserted : r.v.nInserted, 1)
                            assert.equal((await adm.selectByPk(id, cs))?.name, 'x')
                        }
                    })
                }
            }

            it('del: 不是物件之元素為該筆ok為0, 同批其他筆照常; 帶有主鍵名屬性之函數亦不採用', async function() {
                await seed([{ id: 'a' }, { id: 'b' }])
                let w = await use()
                let f = Object.assign(() => {}, { id: 'b' })
                let g = Object.assign(() => {}, { id: 'b\ud800' }) //良構檢核亦不採用
                let r = await w.del([{ id: 'a' }, null, 5, 'b', [1], f, g], w.cs)
                assert.deepEqual(r.map((v) => [v.nDeleted, v.ok, v.err]), [
                    [1, 1, undefined],
                    ...[1, 2, 3, 4, 5, 6].map((k) => [0, 0, `invalid data[${k}].id`]),
                ])
                assert.deepEqual(await ids(), ['b'])
            })

            it('del: 自訂標籤為Array之單一物件為一列', async function() {
                await seed([{ id: 'a' }, { id: 'b' }])
                let w = await use()
                assert.deepEqual(await settle(w.del({ id: 'a', [Symbol.toStringTag]: 'Array' }, w.cs)), { v: [{ n: 1, nDeleted: 1, ok: 1 }] })
                assert.deepEqual(await ids(), ['b'])
            })

        })


        describe('數據之複製(R39、R44)', function() {

            it('緩衝區已分離者整批reject而不寫入, error事件恰一次且data為null; 於佇列中才分離者存入呼叫當下之內容', async function() {
                for (let fn of ['insert', 'insertBulk', 'save']) {
                    for (let mkV of [(ab) => ab, (ab) => new Uint8Array(ab), (ab) => new DataView(ab), (ab) => Buffer.from(ab)]) {
                        let id = newId()
                        let ab = new ArrayBuffer(4)
                        let b = mkV(ab)
                        structuredClone(ab, { transfer: [ab] })
                        let w = await use()
                        assert.deepEqual(await settle(w[fn]({ id, b }, w.cs)), { err: 'invalid data: must be a readable value' })
                        assert.deepEqual(w.evs, [['error', fn, 'invalid data: must be a readable value']])
                        assert.equal(await adm.selectByPk(id, cs), null)
                    }
                    let id = newId()
                    let ab = new Uint8Array([1, 2, 3]).buffer
                    let w = await use()
                    let pm = w[fn]({ id, b: ab }, w.cs)
                    structuredClone(ab, { transfer: [ab] })
                    await pm
                    assert.deepEqual([...(await adm.selectByPk(id, cs)).b], [1, 2, 3])
                }
            })

            it('來自他領域之位元組值與Date: 存入之內容同本領域者', async function() {
                let F = {
                    'ArrayBuffer': 'new Uint8Array([1, 2, 3]).buffer',
                    'SharedArrayBuffer': '(() => { let s = new SharedArrayBuffer(3); new Uint8Array(s).set([1, 2, 3]); return s })()',
                    'Uint8Array': 'new Uint8Array([1, 2, 3])',
                    'DataView': 'new DataView(new Uint8Array([1, 2, 3]).buffer)',
                }
                for (let fn of ['insert', 'insertBulk', 'save']) {
                    for (let [t, code] of Object.entries(F)) {
                        let id = newId()
                        let w = await use()
                        let r = await settle(w[fn]({ id, b: vm.runInNewContext(code) }, w.cs))
                        assert.equal(r.err, undefined, t)
                        assert.deepEqual([...(await adm.selectByPk(id, cs)).b], [1, 2, 3], t)
                    }
                    let id = newId()
                    let w = await use()
                    let r = await settle(w[fn]({ id, d: vm.runInNewContext('new Date(86400000)'), o: vm.runInNewContext('new Date(2024, 1, 29)') }, w.cs))
                    assert.equal(r.err, undefined)
                    let v = await adm.selectByPk(id, cs)
                    assert.equal(new Date(v.d).getTime(), 86400000)
                    assert.ok(String(v.o).startsWith('2024-02-29'), String(v.o))
                }
            })

            it('來自他領域之Date、Map、Set、緩衝區: 事件所帶之數據可以instanceof辨認, 不論所在之層', async function() {
                let F = {
                    dt: [Date, 'new Date(5)'],
                    mp: [Map, 'new Map([[1, 2]])'],
                    st: [Set, 'new Set([1])'],
                    ab: [ArrayBuffer, 'new ArrayBuffer(2)'],
                    sb: [SharedArrayBuffer, 'new SharedArrayBuffer(2)'],
                }
                let mkX = () => Object.fromEntries(Object.entries(F).map(([k, [, code]]) => [k, vm.runInNewContext(code)]))
                let w = await use()
                let got = null
                w.once('change', (mode, data) => {
                    got = data[0]
                })
                let r = await settle(w.insert({ id: newId(), ...mkX(), x: [mkX(), new Map([['m', mkX()]]), new Set([mkX()])] }, w.cs))
                assert.equal(r.err, undefined)
                let [x, m, s] = got.x
                for (let o of [got, x, m.get('m'), [...s][0]]) {
                    for (let [k, [C]] of Object.entries(F)) {
                        assert.ok(o[k] instanceof C, k)
                    }
                }
            })

        })

    })

}
