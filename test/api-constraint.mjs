import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import Sequelize from 'sequelize'
import wo from '../src/WOrmReladb.mjs'
import captureConsole from './tools/captureConsole.mjs'
import { mkRevoked } from './tools/hostile.mjs'
import mkForeign from './tools/foreignSequelize.mjs'


//本檔為mssql與sqlite共用之約束衝突、整批寫入與關閉失敗測試套組, 由api-sqlite.test.mjs與api-mssql.test.mjs引入
//規格句(rulebook R32~R35、R7、R25; 斷言註解引用):
//  R32 insert只略過主鍵已存在者: 是否已存在以主鍵查詢為準(含defaultScope外與已軟刪除之列); 其他約束之衝突(唯一欄位; sqlite另含CHECK、NOT NULL、觸發器)為整批reject且一筆不寫;
//      撞主鍵後該列已被他方刪除者, 重試新增而寫入; 該查詢不執行model之查詢類hook
//  R33 insert多筆於單一交易內寫入, 失敗時一筆不留; 呼叫端給交易時以SAVEPOINT包覆, 只回復本次呼叫; mssql之死結於自開之交易整批重做, 至多3次;
//      傳給sequelize者為所給交易之替身, 故SAVEPOINT之名稱不與呼叫端任一層同名, 呼叫端回復所給之巢狀交易時本套件之寫入亦全部回復;
//      model之hook以options.transaction自開巢狀交易者(不論層數), 失敗之呼叫仍一筆不留, 呼叫端之交易樹(id、name、savepoints)與連線之uuid不變; options.transaction之其餘用法照常;
//      所給之交易其任一層已結束者, 五個寫入函數(insert不分筆數)一律於寫入前整批reject, error事件恰一次, 所給者不是交易物件(空值以外)者亦同; select、selectByPk不查, 由sequelize自行拒絕(只及於所給者本身已結束者);
//      select、selectByPk亦傳替身, 讀取類hook(beforeFind等)以options.transaction自開巢狀交易者同上; 最外層於呼叫進行中被結束者(hook或呼叫端所為), 連線表不留其鍵, 其後關閉實例成功;
//      所給之交易提交失敗而連線仍開啟並握鎖者, 其後不論是否再呼叫本套件, 關閉實例後該連線必已關閉(他連線寫得進、檔案刪得掉); 該連線上留有未finalize之陳述式而關閉失敗者, 只輸出診斷一則而操作別為該函數,
//      並放回連線表, 故陳述式finalize後關閉實例即關閉之; 等待該連線關閉期間關閉實例者, 該次呼叫仍返回, 關閉實例之結果同未呼叫時(留有陳述式者reject, 否則成功); 所給者不是交易物件(空值以外)者, 不改動其connection;
//      帶sequelize而不是交易物件者(交易之淺複本等)可照常寫入, insert多筆與insertBulk開SAVEPOINT所改之連線之uuid於結束後還原(成敗皆然), 故呼叫端其後可結束該交易並關閉實例; 另一份sequelize所建之交易與一般交易同等處置
//      sqlite自開之交易不論成敗, 皆於其連線真正關閉後才返回(提交失敗者不留鎖, 其後同一實例與他連線可照常寫入), 關閉失敗者仍返回原結果而診斷輸出一則, 不成為未捕捉例外, 使用端自掛於該連線之error接收函數保留; 記憶體資料庫之共用連線不關
//  R34 寫入函數與createStorage於資料庫操作完成後之關閉連線失敗, 不改寫結果, 只進診斷輸出一則; 操作本身失敗者以原錯誤reject
//  R35 change事件之結果為複本, 訂閱函數改寫時不影響呼叫端所得之回傳值
//  R7  逐筆err帶資料庫所給之原因; 拋出之值取不到訊息者為unknown error
//  R25 save之更新只寫自有可列舉之欄位
//每列測試資料皆給email(mssql之UNIQUE約束只容許一列為NULL)


let defCols = (cols) => cols.map((v) => `        ${v},`).join('\n')

//genModel, model檔之內容; cols為各欄之原始碼, more為define之其他設定原始碼
let genModel = (cl, cols, more = '') => {
    return [
        'module.exports = function(sequelize, DataTypes) {',
        `    return sequelize.define('${cl}', {`,
        '        id: { type: DataTypes.STRING, allowNull: false, primaryKey: true },',
        defCols(cols),
        `    }, { tableName: '${cl}'${more} })`,
        '}',
        '',
    ].join('\n')
}

let EMAIL = 'email: { type: DataTypes.STRING, allowNull: true, unique: true }'
let NAME = 'name: { type: DataTypes.STRING, allowNull: true }'
let NAME_REQ = 'name: { type: DataTypes.STRING, allowNull: false }'

let MODELS = {
    tcuq: genModel('tcuq', [EMAIL, NAME_REQ]),
    tcsc: genModel('tcsc', [EMAIL, NAME, 'g: { type: DataTypes.STRING, allowNull: true }'], ', defaultScope: { where: { g: \'a\' } }'),
    tcpar: genModel('tcpar', [EMAIL, NAME], ', timestamps: true, paranoid: true'),
    //查詢類hook: tcbf於beforeFind加上條件, tcaf於afterFind讀取主鍵以外之欄
    tcbf: genModel('tcbf', [EMAIL, NAME, 'g: { type: DataTypes.STRING, allowNull: true }'], ', hooks: { beforeFind: (o) => { o.where = { ...o.where, g: \'a\' } } }'),
    tcaf: genModel('tcaf', [EMAIL, NAME], ', hooks: { afterFind: (r) => { for (let v of [].concat(r || [])) { v.name = v.name.toUpperCase() } } }'),
    tcmsg: genModel('tcmsg', ['email: { type: DataTypes.STRING, allowNull: true, unique: { msg: \'email taken\' } }', NAME]),
    //資料庫端之約束(CHECK、NOT NULL、觸發器)以SQL建表, model不知情
    tcck: genModel('tcck', [EMAIL, NAME, 'req: { type: DataTypes.STRING, allowNull: true }']),
    //hook拋出任意值: 取自globalThis.__constraintThrow(僅測試用); __constraintThrowNull為true時於寫入之後拋出null(逐筆者只對主鍵2)
    tchk: genModel('tchk', [EMAIL, NAME], `, hooks: {
        beforeCreate: () => { if (globalThis.__constraintThrow) { throw globalThis.__constraintThrow() } },
        beforeBulkDestroy: () => { if (globalThis.__constraintThrow) { throw globalThis.__constraintThrow() } },
        afterCreate: (r) => { if (globalThis.__constraintThrowNull && r.id === '2') { throw null } },
        afterBulkCreate: () => { if (globalThis.__constraintThrowNull) { throw null } },
    }`),
}

let settle = (pm) => pm.then((v) => ({ v })).catch((err) => ({ err, rejected: true }))

//withStub, 以替身取代obj之方法, 結束後一律還原(原為自有者寫回, 原為繼承者刪除)
let withStub = async (obj, key, mk, fn) => {
    let own = Object.prototype.hasOwnProperty.call(obj, key)
    let old = obj[key]
    obj[key] = mk(old)
    try {
        return await fn()
    }
    finally {
        if (own) {
            obj[key] = old
        }
        else {
            delete obj[key]
        }
    }
}

let row = (id, email = `${id}@x`, name = `n${id}`) => ({ id, email, name })

//mkDeadlock, 形同sequelize包裝後之mssql死結錯誤(parent.number為1205)
let mkDeadlock = () => new Sequelize.DatabaseError(Object.assign(new Error('chosen as the deadlock victim'), { number: 1205, sql: '' }))


/**
 * 定義共用測試套組
 *
 * @param {String} label 輸入後端名稱字串('sqlite'或'mssql')
 * @param {Function} getOpt 輸入取得建構設定之函數, 於hook內呼叫以取得當下有效之連線資訊
 * @param {Object} [hooks={}] 輸入後端專屬之輔助函數物件
 * @param {Function} [hooks.waitBlocked] 輸入等到有語句因鎖而等候之函數(mssql之死結案)
 */
export function defineConstraintSuites(label, getOpt, hooks = {}) {

    let fd = `./test/_tmp/api-constraint-${label}`
    let isSqlite = label === 'sqlite'

    describe(`${label} 約束衝突、整批寫入與關閉失敗(R32~R35)`, function() {

        let evs = []

        //mk, 建立物件並記錄事件
        let mk = (cl, ex = {}) => {
            let w = wo(getOpt({ cl, fdModels: fd, ...ex }))
            w.on('error', (mode, data, err) => {
                evs.push({ ev: 'error', mode, err })
            })
            w.on('change', (mode, data, res) => {
                evs.push({ ev: 'change', mode, res })
            })
            return w
        }
        let nErr = () => evs.filter((v) => v.ev === 'error').length
        let nChange = () => evs.filter((v) => v.ev === 'change').length

        //wU, 主要之表tcuq, 用於不帶instance之呼叫(每次自行開關連線, 會使同一物件先前init之實例作廢)
        //wI、insU, 另一物件與其長駐實例, 用於帶instance與transaction之呼叫, 以及讀回與清表(mdU)
        let wU = null
        let wI = null
        let insU = null
        let mdU = null
        let ids = async (md = mdU) => (await md.unscoped().findAll({ raw: true, paranoid: false })).map((v) => v.id).sort()
        let rowOf = async (id, md = mdU) => (await md.unscoped().findAll({ where: { id }, raw: true }))[0]
        let clear = async (md = mdU) => {
            await md.unscoped().destroy({ where: {}, force: true })
        }

        before(async function() {
            fs.mkdirSync(fd, { recursive: true })
            for (let cl of Object.keys(MODELS)) {
                fs.writeFileSync(path.join(fd, `${cl}.js`), MODELS[cl], 'utf8')
            }
            wU = mk('tcuq')
            await wU.createStorage()
            wI = mk('tcuq')
            insU = await wI.init()
            mdU = insU.mds.tcuq
        })

        after(async function() {
            await insU.close()
            fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        })

        beforeEach(async function() {
            await clear()
            evs = []
        })


        describe('insert只略過主鍵已存在者(R32)', function() {

            beforeEach(async function() {
                await wU.insert([row('1', 'a'), row('2', 'b')])
                evs = []
            })

            for (let returnList of [false, true]) {
                it(`新主鍵而email與他列重複(returnList ${returnList}): reject為sequelize之UniqueConstraintError, error事件恰一次且文字同reject, 原因在err.parent.message, 該列未寫`, async function() {
                    let r = await settle(wU.insert(row('3', 'a'), { returnList }))
                    assert.equal(r.rejected, true, JSON.stringify(r.v))
                    assert.ok(r.err instanceof Sequelize.UniqueConstraintError, String(r.err))
                    assert.ok(/unique/i.test(r.err.parent.message), r.err.parent.message)
                    assert.deepEqual(evs, [{ ev: 'error', mode: 'insert', err: r.err.message }])
                    assert.deepEqual(await ids(), ['1', '2'])
                })
            }

            it('完全相同之列(主鍵與email同時重複)再insert: 略過, 不reject、不發error事件(守[看fields判定]之誤改)', async function() {
                assert.deepEqual(await wU.insert(row('1', 'a')), { n: 1, nInserted: 0, ok: 1 })
                assert.equal(nErr(), 0)
            })

            it('主鍵已存在而email撞另一列: 略過, 原列不變', async function() {
                assert.deepEqual(await wU.insert(row('1', 'b', 'zz')), { n: 1, nInserted: 0, ok: 1 })
                assert.deepEqual(await rowOf('1'), row('1', 'a'))
                assert.equal(nErr(), 0)
            })

            it('defaultScope外之既有主鍵: 仍屬已存在而略過(守漏掉unscoped)', async function() {
                let w = mk('tcsc')
                await w.createStorage()
                let ins = await w.init()
                try {
                    await clear(ins.mds.tcsc)
                    await w.insert({ ...row('1'), g: 'b' }, { instance: ins })
                    evs = []
                    assert.deepEqual(await w.select({}, { instance: ins }), [], '前提: 該列在scope外')
                    assert.deepEqual(await w.insert({ ...row('1'), g: 'a' }, { instance: ins }), { n: 1, nInserted: 0, ok: 1 })
                    assert.equal(nErr(), 0)
                }
                finally {
                    await ins.close()
                }
            })

            it('已軟刪除(paranoid)之主鍵: 仍在資料表內, 屬已存在而略過; 與新列混合時只計新列(守漏掉paranoid:false)', async function() {
                let w = mk('tcpar')
                await w.createStorage()
                let ins = await w.init()
                try {
                    await clear(ins.mds.tcpar)
                    await w.insert(row('1'), { instance: ins })
                    await w.del({ id: '1' }, { instance: ins })
                    evs = []
                    assert.deepEqual(await w.select({}, { instance: ins }), [], '前提: 已軟刪除')
                    assert.deepEqual(await w.insert(row('1', 'other'), { instance: ins }), { n: 1, nInserted: 0, ok: 1 })
                    assert.deepEqual(await w.insert([row('1', 'other'), row('2')], { instance: ins }), { n: 2, nInserted: 1, ok: 1 })
                    assert.equal(nErr(), 0)
                    assert.deepEqual(await ids(ins.mds.tcpar), ['1', '2'])
                }
                finally {
                    await ins.close()
                }
            })

            for (let [cl, what, ex] of [
                ['tcbf', 'beforeFind加上條件而查不到該列', { g: 'b' }],
                ['tcaf', 'afterFind讀取未查之欄', {}],
            ]) {
                describe(`model帶查詢類hook: ${what}`, function() {

                    let w = null
                    let ins = null
                    let md = null
                    let cs = null
                    before(async function() {
                        w = mk(cl)
                        await w.createStorage()
                        ins = await w.init()
                        md = ins.mds[cl]
                        cs = { instance: ins }
                    })
                    after(async function() {
                        await ins.close()
                    })
                    beforeEach(async function() {
                        await clear(md)
                        await w.insert({ ...row('1'), ...ex }, cs)
                        evs = []
                    })
                    let idsH = async () => (await md.findAll({ raw: true, hooks: false })).map((v) => v.id).sort()

                    it('insert撞既有主鍵: 單筆略過; 多筆只計新列', async function() {
                        assert.deepEqual(await w.insert({ ...row('1', 'other'), ...ex }, cs), { n: 1, nInserted: 0, ok: 1 })
                        assert.deepEqual(await w.insert([{ ...row('2'), ...ex }, { ...row('1'), ...ex }, { ...row('3'), ...ex }], cs), { n: 3, nInserted: 2, ok: 1 })
                        assert.equal(nErr(), 0)
                        assert.deepEqual(await idsH(), ['1', '2', '3'])
                    })

                    it('insert撞其他唯一欄位: 仍為整批reject且一筆不寫', async function() {
                        for (let data of [row('4', '1@x'), [row('5'), row('4', '1@x')]]) {
                            let r = await settle(w.insert(data, cs))
                            assert.ok(r.err instanceof Sequelize.UniqueConstraintError, String(r.err))
                        }
                        assert.deepEqual(await idsH(), ['1'])
                    })

                    it('save之新增撞既有主鍵(預讀時尚查無該列): 視為主鍵已存在而重試, 不以約束衝突之錯誤回報', async function() {
                        //預讀經model之hook: beforeFind者恆查無該列, 故3次皆未命中; afterFind者只於首次預讀時尚無該列(他方於其後新增), 重試即改走更新
                        let n = 0
                        let r = await withStub(md, 'findOne', (old) => async function(...a) {
                            n++
                            return n === 1 ? null : old.apply(this, a)
                        }, () => w.save({ ...row('1', '1@x', 'zz'), ...ex }, cs))
                        assert.deepEqual(r, cl === 'tcbf'
                            ? [{ n: 1, nInserted: 0, nModified: 0, ok: 0, err: 'can not save data[0].id in 3 tries' }]
                            : [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }])
                        assert.deepEqual(await idsH(), ['1'])
                    })

                    it('save之新增撞其他唯一欄位: 該筆ok為0, err為資料庫之訊息', async function() {
                        let [r] = await w.save(row('4', '1@x'), cs)
                        assert.deepEqual([r.ok, r.nInserted, /unique/i.test(r.err)], [0, 0, true], r.err)
                        assert.deepEqual(await idsH(), ['1'])
                    })

                })
            }

            //資料庫端約束: sqlite由sequelize一律轉為UniqueConstraintError, mssql為其他錯誤類別; 兩者皆須reject
            let ckCases = [
                ['CHECK', { ...row('9'), name: 'too-long-name', req: 'r' }],
                ['NOT NULL', { ...row('9'), name: 'ok', req: null }],
            ]
            if (isSqlite) {
                ckCases.push(['觸發器', { ...row('9'), name: 'trg', req: 'r' }])
            }
            describe('資料庫端之約束', function() {
                let w = null
                let ins = null
                before(async function() {
                    w = mk('tcck')
                    ins = await w.init()
                    let sq = ins.mds.tcck.sequelize
                    if (isSqlite) {
                        await sq.query('DROP TABLE IF EXISTS tcck')
                        await sq.query('CREATE TABLE tcck (id VARCHAR(255) NOT NULL PRIMARY KEY, email VARCHAR(255) UNIQUE, name VARCHAR(255) CHECK (length(name) < 5), req VARCHAR(255) NOT NULL)')
                        await sq.query('CREATE TRIGGER tcck_trg BEFORE INSERT ON tcck WHEN NEW.name = \'trg\' BEGIN SELECT RAISE(ABORT, \'refused by trigger\'); END')
                    }
                    else {
                        await sq.query('CREATE TABLE tcck (id NVARCHAR(255) NOT NULL PRIMARY KEY, email NVARCHAR(255) UNIQUE, name NVARCHAR(255) CHECK (LEN(name) < 5), req NVARCHAR(255) NOT NULL)')
                    }
                })
                after(async function() {
                    await ins.mds.tcck.sequelize.query('DROP TABLE tcck')
                    await ins.close()
                })
                for (let [what, v] of ckCases) {
                    it(`${what}拒絕之新列: 整批reject, 該列與同批其他列皆未寫`, async function() {
                        let r1 = await settle(w.insert(v, { instance: ins }))
                        assert.equal(r1.rejected, true, JSON.stringify(r1.v))
                        let r2 = await settle(w.insert([{ ...row('8'), name: 'ok', req: 'r' }, v], { instance: ins }))
                        assert.equal(r2.rejected, true, JSON.stringify(r2.v))
                        assert.equal(nErr(), 2)
                        assert.deepEqual(await ids(ins.mds.tcck), [])
                    })
                }
            })

            it('撞主鍵之後、查詢之前該列被他方刪除: 重試新增而寫入', async function() {
                let n = 0
                let r = await withStub(mdU, 'findOne', (old) => async function(...a) {
                    n++
                    if (n === 1) {
                        await mdU.destroy({ where: { id: '1' } }) //他方於此時刪除該列
                    }
                    return old.apply(this, a)
                }, () => wI.insert(row('1', 'new'), { instance: insU }))
                assert.deepEqual(r, { n: 1, nInserted: 1, ok: 1 })
                assert.equal(n, 1)
                assert.deepEqual(await rowOf('1'), row('1', 'new'))
            })

            it('其他約束之衝突: 新增共嘗試3次即停止, 每次皆以主鍵查詢, 拋最後一次之原錯誤', async function() {
                let nCreate = 0
                let finds = []
                let last = null
                let r = await withStub(mdU, 'create', (old) => async function(...a) {
                    nCreate++
                    try {
                        return await old.apply(this, a)
                    }
                    catch (err) {
                        last = err
                        throw err
                    }
                }, () => withStub(mdU, 'findOne', (old) => function(...a) {
                    finds.push({ ...a[0] })
                    return old.apply(this, a)
                }, () => settle(wI.insert(row('3', 'a'), { instance: insU }))))
                assert.equal(r.rejected, true)
                assert.equal(r.err, last)
                assert.equal(nCreate, 3)
                assert.deepEqual(finds, Array(3).fill({ where: { id: '3' }, attributes: ['id'], raw: true, paranoid: false, hooks: false }), '只取主鍵欄, 含已軟刪除者, 不執行查詢類hook')
            })

            it('查詢主鍵時失敗: 以該錯誤reject; 多筆時同批新列皆未寫', async function() {
                let boom = new Error('find failed')
                for (let data of [row('1'), [row('3'), row('1'), row('4')]]) {
                    let r = await withStub(mdU, 'findOne', () => async function() {
                        throw boom
                    }, () => settle(wI.insert(data, { instance: insU })))
                    assert.equal(r.err, boom)
                    assert.deepEqual(await ids(), ['1', '2'])
                }
            })

        })


        describe('insert多筆全有全無(R33)', function() {

            it('中間一筆不合model驗證(name為null): reject, 前後各筆皆未寫, error事件恰一次', async function() {
                let r = await settle(wU.insert([row('1'), row('2', '2@x', null), row('3')]))
                assert.equal(r.rejected, true)
                assert.ok(r.err instanceof Sequelize.ValidationError, String(r.err))
                assert.equal(nErr(), 1)
                assert.equal(nChange(), 0)
                assert.deepEqual(await ids(), [])
            })

            it('末筆email與同批首筆相同: reject, 一筆不寫', async function() {
                let r = await settle(wU.insert([row('1', 'a'), row('2', 'b'), row('3', 'a')]))
                assert.ok(r.err instanceof Sequelize.UniqueConstraintError, String(r.err))
                assert.deepEqual(await ids(), [])
            })

            it('新列、已存在、新列混合: 只略過已存在者; returnList依輸入順序', async function() {
                await wU.insert(row('2', 'old'))
                assert.deepEqual(await wU.insert([row('1'), row('2'), row('3')]), { n: 3, nInserted: 2, ok: 1 })
                assert.deepEqual(await rowOf('2'), row('2', 'old'))
                await clear()
                await wU.insert(row('2', 'old'))
                let r = await wU.insert([row('1'), row('2'), row('3')], { returnList: true })
                assert.deepEqual(r.map((v) => v.nInserted), [1, 0, 1])
            })

            it('呼叫端給交易而失敗: 只回復本次呼叫, 交易內先前之寫入保留並可提交', async function() {
                let t = await wI.genTransaction()
                let cs = { instance: insU, transaction: t }
                try {
                    await wI.insert(row('t1', 'a'), cs)
                    let r = await settle(wI.insert([row('t2', 'b'), row('t1', 'a'), row('t3', 'a')], cs))
                    assert.ok(r.err instanceof Sequelize.UniqueConstraintError, String(r.err))
                    assert.deepEqual((await wI.select({}, cs)).map((v) => v.id), ['t1'])
                    await t.commit()
                }
                finally {
                    if (!t.finished) {
                        await t.rollback()
                    }
                }
                assert.deepEqual(await ids(), ['t1'])
            })

            it('呼叫端給交易而成功: 同交易內先前寫入而尚未提交之主鍵亦屬已存在; 不由本套件提交, 呼叫端回復後無任何列', async function() {
                let t = await wI.genTransaction()
                let cs = { instance: insU, transaction: t }
                let r0 = await settle(wI.insert(row('t0'), cs))
                let r = await settle(wI.insert([row('t0'), row('t1'), row('t2')], cs))
                await t.rollback()
                assert.deepEqual(r0.v, { n: 1, nInserted: 1, ok: 1 }, String(r0.err))
                assert.deepEqual(r.v, { n: 3, nInserted: 2, ok: 1 }, String(r.err))
                assert.deepEqual(await ids(), [])
            })

            it('呼叫端交易內以save新增兩筆(其一為交易內已新增者)後回復: 逐筆結果正確, 回復後無任何列', async function() {
                let t = await wI.genTransaction()
                let cs = { instance: insU, transaction: t }
                let r0 = await settle(wI.save(row('t1'), cs))
                let r = await settle(wI.save([{ id: 't1', name: 'z' }, row('t2')], cs))
                let inTx = await settle(wI.select({}, cs))
                await t.rollback()
                assert.deepEqual(r0.v, [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }], String(r0.err))
                assert.deepEqual(r.v, [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }, { n: 1, nInserted: 1, nModified: 0, ok: 1 }], String(r.err))
                assert.deepEqual(inTx.v.map((v) => [v.id, v.name]).sort(), [['t1', 'z'], ['t2', 'nt2']])
                assert.deepEqual(await ids(), [])
            })

            describe('呼叫端給巢狀交易', function() {

                //mkNested, 於最外層交易t1(先寫o1)內開depth層巢狀交易, 回傳各層(ts[0]為最外層)
                let mkNested = async (depth) => {
                    let ts = [await wI.genTransaction()]
                    await wI.insert(row('o1'), { instance: insU, transaction: ts[0] })
                    for (let k = 0; k < depth; k++) {
                        ts.push(await mdU.sequelize.transaction({ transaction: ts[k] }))
                    }
                    return ts
                }
                //finish, 案例中途失敗時亦須結束最外層, 否則鎖會影響其後各案
                let finish = async (ts) => {
                    if (!ts[0].finished) {
                        await settle(ts[0].rollback())
                    }
                }

                for (let fn of ['insert', 'insertBulk']) {

                    for (let depth of [1, 2, 3]) {
                        it(`${fn}: 給第${depth}層巢狀交易, 連續三次呼叫(含一次失敗)後呼叫端回復第1層: 表內回到該層開始前, 最外層提交後其先前之寫入仍在`, async function() {
                            let ts = await mkNested(depth)
                            try {
                                let cs = { instance: insU, transaction: ts[depth] }
                                let r1 = await settle(wI[fn]([row('a'), row('b')], cs))
                                let r2 = await settle(wI[fn]([row('c'), row('d', 'a@x')], cs))
                                let r3 = await settle(wI[fn]([row('e'), row('f')], cs))
                                assert.deepEqual([r1.v, r3.v], Array(2).fill({ n: 2, nInserted: 2, ok: 1 }), `${r1.err} ${r3.err}`)
                                assert.ok(r2.err instanceof Sequelize.UniqueConstraintError, String(r2.err))
                                assert.deepEqual((await wI.select({}, cs)).map((v) => v.id).sort(), ['a', 'b', 'e', 'f', 'o1'], '前提: 失敗者只回復該次呼叫')
                                await ts[1].rollback()
                                assert.deepEqual((await wI.select({}, { instance: insU, transaction: ts[0] })).map((v) => v.id), ['o1'])
                                await ts[0].commit()
                            }
                            finally {
                                await finish(ts)
                            }
                            assert.deepEqual(await ids(), ['o1'])
                        })
                    }

                    for (let how of ['commit', 'rollback']) {
                        it(`${fn}: 所給之巢狀交易已${how}: reject, 不寫進外層, 亦不影響外層已有之寫入`, async function() {
                            let ts = await mkNested(1)
                            try {
                                await wI.insert(row('n1'), { instance: insU, transaction: ts[1] })
                                await ts[1][how]()
                                let r = await settle(wI[fn]([row('a'), row('b')], { instance: insU, transaction: ts[1] }))
                                assert.equal(r.err && r.err.message, `${how} has been called on this transaction(${ts[0].id}), you can no longer use it`)
                                await ts[0].commit()
                            }
                            finally {
                                await finish(ts)
                            }
                            assert.deepEqual(await ids(), how === 'commit' ? ['n1', 'o1'] : ['o1'])
                        })
                    }

                    //第1層曾有兩個以上之子交易時, 子交易之名稱編號大於最外層之巢狀交易數; 批次寫入所開之SAVEPOINT不得與其同名, 否則其後之回復只回到該處
                    for (let [what, atChild] of [['於第1層之第二個子交易內寫入, 其後回復該子交易', true], ['第1層之兩個子交易皆結束後於第1層寫入, 其後回復第1層', false]]) {
                        it(`${fn}: ${what}(單筆與批次交錯各兩次): 該處之寫入全部回復, 最外層先前之寫入仍在`, async function() {
                            let ts = await mkNested(1)
                            try {
                                let child = () => mdU.sequelize.transaction({ transaction: ts[1] })
                                await (await child()).commit()
                                let t = await child()
                                if (!atChild) {
                                    await t.commit()
                                    t = ts[1]
                                }
                                let cs = { instance: insU, transaction: t }
                                let ns = []
                                for (let data of [row('a'), [row('b'), row('c')], row('d'), [row('e'), row('f')]]) {
                                    ns.push((await (Array.isArray(data) ? wI[fn](data, cs) : wI.insert(data, cs))).nInserted)
                                }
                                assert.deepEqual(ns, [1, 2, 1, 2])
                                await t.rollback()
                                await ts[0].commit()
                            }
                            finally {
                                await finish(ts)
                            }
                            assert.deepEqual(await ids(), ['o1'])
                        })
                    }

                }

                //writesOf, 各寫入函數; getW於呼叫時才取得物件(wI於before內才建立)
                let writesOf = (getW) => ({
                    insert單筆: (cs) => getW().insert(row('a'), cs),
                    insert多筆: (cs) => getW().insert([row('a'), row('b')], cs),
                    insertBulk: (cs) => getW().insertBulk([row('a'), row('b')], cs),
                    save: (cs) => getW().save([{ id: 'b0', name: 'z' }, row('a')], cs),
                    del: (cs) => getW().del([{ id: 'b0' }], cs),
                    delAll: (cs) => getW().delAll({ id: 'b0' }, cs),
                })
                let writes = writesOf(() => wI)
                let readsOf = (getW) => ({
                    select: (cs) => getW().select({}, cs),
                    selectByPk: (cs) => getW().selectByPk('o1', cs),
                })
                let reads = readsOf(() => wI)
                for (let [name, fn] of Object.entries(writes)) {
                    for (let how of ['commit', 'rollback']) {
                        it(`${name}: 所給者為單層交易而已${how}: 整批reject, error事件恰一次, 不改動任何列`, async function() {
                            await wI.insert([row('b0'), row('b1')], { instance: insU })
                            let t = await wI.genTransaction()
                            await t[how]()
                            evs = []
                            let r = await settle(fn({ instance: insU, transaction: t }))
                            let msg = `${how} has been called on this transaction(${t.id}), you can no longer use it`
                            assert.equal(r.err && r.err.message, msg, JSON.stringify(r.v))
                            assert.deepEqual(evs.map((v) => [v.ev, v.err]), [['error', msg]])
                            assert.deepEqual(await ids(), ['b0', 'b1'])
                            assert.deepEqual([await rowOf('b0'), await rowOf('b1')], [row('b0'), row('b1')])
                        })
                    }
                    it(`${name}: 所給者不是交易物件且不帶sequelize: 整批reject, error事件恰一次且文字同reject而不含所給之值, 不改動任何列`, async function() {
                        await wI.insert([row('b0'), row('b1')], { instance: insU })
                        let nRead = 0
                        let conn = { uuid: 'u0' }
                        let getter = {
                            get connection() {
                                nRead++
                                throw new Error('connection threw')
                            },
                        }
                        for (let t of [{}, 'abc', 1, true, { connection: conn }, { connection: Object.freeze({}) }, getter]) {
                            evs = []
                            let r = await settle(fn({ instance: insU, transaction: t }))
                            assert.ok(r.err instanceof TypeError, `${String(t)}: ${JSON.stringify(r.v)}`)
                            assert.equal(r.err.message.includes('abc'), false, r.err.message)
                            assert.deepEqual(evs.map((v) => [v.ev, v.err]), [['error', r.err.message]])
                            assert.deepEqual([await rowOf('b0'), await rowOf('b1')], [row('b0'), row('b1')])
                            assert.deepEqual(await ids(), ['b0', 'b1'])
                        }
                        assert.deepEqual([nRead, conn], [0, { uuid: 'u0' }], '不讀取亦不改動其connection')
                    })
                    for (let [k, what] of [[2, '所給者本身'], [1, '中間層'], [0, '最外層']]) {
                        for (let how of ['commit', 'rollback']) {
                            it(`${name}: 三層交易而${what}已${how}: 整批reject, error事件恰一次, 不改動任何列`, async function() {
                                await wI.insert(row('b0'), { instance: insU })
                                let ts = await mkNested(2)
                                try {
                                    await ts[k][how]()
                                    evs = []
                                    let r = await settle(fn({ instance: insU, transaction: ts[2] }))
                                    let msg = `${how} has been called on this transaction(${ts[0].id}), you can no longer use it`
                                    assert.equal(r.err && r.err.message, msg, JSON.stringify(r.v))
                                    assert.deepEqual(evs.map((v) => [v.ev, v.err]), [['error', msg]])
                                    if (k > 0) {
                                        await ts[0].commit()
                                    }
                                }
                                finally {
                                    await finish(ts)
                                }
                                assert.deepEqual(await ids(), k === 0 && how === 'rollback' ? ['b0'] : ['b0', 'o1'])
                                assert.deepEqual(await rowOf('b0'), row('b0'))
                            })
                        }
                    }
                }

                it('select、selectByPk不查外層是否已結束: 中間層已結束而所給者未結束時照常回傳', async function() {
                    let ts = await mkNested(2)
                    try {
                        await ts[1].commit()
                        let cs = { instance: insU, transaction: ts[2] }
                        assert.deepEqual(await wI.select({}, cs), [row('o1')])
                        assert.deepEqual(await wI.selectByPk('o1', cs), row('o1'))
                    }
                    finally {
                        await finish(ts)
                    }
                })

                for (let [name, fn] of Object.entries(reads)) {
                    it(`${name}給交易: 結果與次序同直接以model查詢; 所給者本身已結束者之錯誤為sequelize所給者, 訊息之id為所給交易之id`, async function() {
                        let ts = await mkNested(1)
                        let errs = []
                        try {
                            for (let id of ['z', 'c', 'y']) {
                                await wI.insert(row(id), { instance: insU, transaction: ts[1] })
                            }
                            let cs = { instance: insU, transaction: ts[1] }
                            let direct = () => mdU.findAll({ raw: true, transaction: ts[1], ...(name === 'select' ? {} : { where: { id: 'o1' } }) })
                            let rows = await direct()
                            assert.equal(rows.length, name === 'select' ? 4 : 1, '前提: 讀得到交易內之列')
                            assert.deepEqual([].concat(await fn(cs)), rows)
                            await ts[1].commit()
                            evs = []
                            errs = [await settle(fn(cs)), await settle(direct())]
                        }
                        finally {
                            await finish(ts)
                        }
                        assert.equal(errs[0].err && errs[0].err.message, errs[1].err.message)
                        assert.ok(errs[0].err.message.startsWith(`commit has been called on this transaction(${ts[1].id}), you can no longer use it`), errs[0].err.message)
                        assert.equal(nErr(), 1)
                    })

                    it(`${name}: 所給者不是交易物件者, 錯誤為sequelize所給者`, async function() {
                        for (let v of [{}, 'Zq1', true]) {
                            let cs = { instance: insU, transaction: v }
                            evs = []
                            let r = await settle(fn(cs))
                            let d = await settle(mdU.findAll({ raw: true, transaction: v }))
                            assert.ok(d.err, '前提: 直接查詢為reject')
                            assert.equal(r.err && r.err.message, d.err.message)
                            assert.equal(nErr(), 1)
                        }
                    })
                }

                for (let [name, fn, direct] of [
                    ['select', reads.select, (transaction) => mdU.findAll({ raw: true, transaction })],
                    ['selectByPk', reads.selectByPk, (transaction) => mdU.findOne({ raw: true, where: { id: 'o1' }, transaction })],
                    ['insert單筆', writes.insert單筆, (transaction) => mdU.create(row('a'), { transaction })],
                ]) {
                    it(`${name}: 所給者不是交易物件而帶connection: 結果或訊息同直接以model操作, 不改動該connection, 呼叫端之交易仍可照常回復`, async function() {
                        let ts = await mkNested(0)
                        try {
                            let sequelize = mdU.sequelize //寫入函數由所給者之sequelize產生替身之id
                            let conn = { uuid: 'u0' }
                            let getter = {
                                sequelize,
                                get connection() {
                                    throw new Error('connection threw')
                                },
                            }
                            let trap = new Proxy({ sequelize }, {
                                getPrototypeOf() {
                                    throw new Error('getPrototypeOf threw') //判定是否為交易物件時即拋錯者
                                },
                            })
                            for (let v of [{ sequelize, connection: conn }, { sequelize, connection: Object.freeze({}) }, getter, ...(reads[name] ? [trap] : [])]) { //寫入函數所傳者為trap之替身, sequelize所拋不同
                                evs = []
                                let r = await settle(fn({ instance: insU, transaction: v }))
                                let d = await settle(direct(v))
                                assert.ok(d.err, '前提: 直接操作為reject')
                                assert.equal(r.err && r.err.message, d.err.message)
                                assert.deepEqual(evs.map((e) => [e.ev, e.err]), [['error', d.err.message]])
                            }
                            assert.deepEqual(conn, { uuid: 'u0' })

                            //以呼叫端之交易之連線組成者: 照常執行於該連線
                            evs = []
                            let r = await settle(fn({ instance: insU, transaction: { sequelize, connection: ts[0].connection } }))
                            assert.equal(r.rejected, undefined, String(r.err))
                            assert.deepEqual(r.v, { select: [row('o1')], selectByPk: row('o1'), insert單筆: { n: 1, nInserted: 1, ok: 1 } }[name])
                            assert.deepEqual([nErr(), ts[0].connection.uuid], [0, ts[0].id])
                            await ts[0].rollback()
                        }
                        finally {
                            await finish(ts)
                        }
                        if (isSqlite) {
                            assert.deepEqual(Object.keys(mdU.sequelize.connectionManager.connections), ['default'])
                        }
                        assert.deepEqual(await ids(), [])
                    })
                }

                describe('model之hook使用options.transaction', function() {

                    //cat, hook所寫之另一表; nCat, 令各次寫入之主鍵不同
                    let defCat = (sq) => sq.define('tccat', { id: { type: Sequelize.STRING, primaryKey: true }, n: Sequelize.INTEGER }, { tableName: 'tccat', timestamps: false })
                    let cat = null
                    let nCat = 0
                    before(async function() {
                        cat = defCat(mdU.sequelize)
                        await cat.sync()
                    })
                    after(async function() {
                        await cat.drop()
                    })
                    beforeEach(async function() {
                        await cat.destroy({ where: {} })
                    })
                    let cats = async (o = {}) => (await cat.findAll({ raw: true, ...o })).map((v) => v.id).sort()
                    let idsIn = async (transaction) => (await wI.select({}, { instance: insU, transaction })).map((v) => v.id).sort()

                    //withHook, 於md之hook(預設為寫入類)執行fun(options.transaction), 結束後一律移除
                    let HOOKS = ['beforeCreate', 'beforeBulkCreate', 'beforeBulkUpdate', 'beforeBulkDestroy']
                    let withHook = async (fun, fn, { keys = HOOKS, md = mdU } = {}) => {
                        keys.forEach((key) => md.addHook(key, 'useTx', async (...a) => {
                            await fun(a.at(-1).transaction)
                        }))
                        try {
                            return await fn()
                        }
                        finally {
                            keys.forEach((key) => md.removeHook(key, 'useTx'))
                        }
                    }
                    let READ_HOOKS = { keys: ['beforeFind'] }

                    //withOwn, 於另建之實例(表內先寫b0)執行fun({ w, md, cs, T, catO })而其間結束最外層交易T, 其後驗: T之連線已釋放而不留於連線表(mssql為歸還連線池且仍可用), 同一實例可照常寫入與開交易, 關閉實例成功
                    let withOwn = async (how, fun) => {
                        let w = mk('tcuq', { useStable: false }) //useStable為true者, hook內再呼叫本套件會等候外層所占之佇列
                        let ins = await w.init()
                        let r = null
                        let c = null
                        try {
                            let md = ins.mds.tcuq
                            let mgr = md.sequelize.connectionManager
                            await w.insert(row('b0'), { instance: ins })
                            let T = await w.genTransaction()
                            let conn = T.connection
                            let nPool = isSqlite ? null : mgr.pool.size
                            r = await fun({ w, md, T, cs: { instance: ins, transaction: T }, catO: defCat(md.sequelize) })
                            assert.deepEqual([T.finished, conn.uuid], [how, undefined])
                            if (isSqlite) {
                                assert.deepEqual(Object.keys(mgr.connections), ['default'])
                            }
                            else {
                                assert.deepEqual([mgr.pool.size, mgr.pool.using, mgr.validate(conn)], [nPool, 0, true])
                            }
                            assert.equal((await w.insert(row('q1'), { instance: ins })).nInserted, 1)
                            let t = await w.genTransaction()
                            assert.equal((await w.insert([row('q2'), row('q3')], { instance: ins, transaction: t })).nInserted, 2)
                            await t.commit()
                        }
                        finally {
                            c = await settle(ins.close())
                        }
                        assert.equal(c.rejected, undefined, String(c.err))
                        assert.deepEqual((await ids()).filter((v) => v.startsWith('q')), ['q1', 'q2', 'q3'])
                        return r
                    }

                    //open, 由tx起逐層開depth層巢狀交易且每層寫入一列, 再由內而外結束, 最內層以last結束
                    let open = async (tx, depth, last) => {
                        let ts = []
                        for (let k = 0; k < depth; k++) {
                            ts.push(await mdU.sequelize.transaction({ transaction: ts.at(-1) || tx }))
                            await cat.create({ id: `c${nCat++}` }, { transaction: ts.at(-1) })
                        }
                        await ts.pop()[last]()
                        while (ts.length > 0) {
                            await ts.pop().commit()
                        }
                    }

                    //snap, 呼叫端各層之id、name、狀態與其下所開之各層; uuid為連線所記之交易id
                    let snap = (ts) => ts.map((t) => ({ id: t.id, name: t.name, finished: t.finished, subs: t.savepoints.map((v) => v.name) }))
                    //noLeft, 最外層結束後sqlite之連線表只餘共用之連線
                    let noLeft = () => {
                        if (isSqlite) {
                            assert.deepEqual(Object.keys(mdU.sequelize.connectionManager.connections), ['default'])
                        }
                    }

                    let nests = {
                        'findOrCreate(sequelize自行開一層)': (tx) => cat.findOrCreate({ where: { id: `c${nCat++}` }, transaction: tx }),
                        '自開兩層皆提交, 其後另開一層': async (tx) => {
                            await open(tx, 2, 'commit')
                            await open(tx, 1, 'commit')
                        },
                        '自開三層而最內層回復': (tx) => open(tx, 3, 'rollback'),
                    }
                    for (let fn of ['insert', 'insertBulk']) {
                        for (let [what, nest] of Object.entries(nests)) {
                            for (let depth of [0, 1, 2]) {
                                it(`${fn}多筆而末筆撞約束, hook以${what}, 呼叫端給${depth === 0 ? '最外層' : `第${depth}層巢狀`}交易: 該次呼叫(含hook所寫)一筆不留, 呼叫端先前之寫入保留, 其交易樹不變`, async function() {
                                    let ts = await mkNested(depth)
                                    try {
                                        let cs = { instance: insU, transaction: ts[depth] }
                                        await wI.insert(row('p1'), cs)
                                        let s0 = snap(ts)
                                        let nHook = 0
                                        let r = await withHook((tx) => {
                                            nHook++
                                            return nest(tx)
                                        }, () => settle(wI[fn]([row('a'), row('b'), row('c', 'o1@x')], cs)))
                                        assert.ok(r.err instanceof Sequelize.UniqueConstraintError, String(r.err))
                                        assert.ok(nHook > 0, '前提: hook有執行')
                                        assert.deepEqual(snap(ts), s0)
                                        assert.equal(ts[0].connection.uuid, ts[0].id)
                                        assert.deepEqual(await idsIn(ts[0]), ['o1', 'p1'])
                                        await ts[0].commit()
                                    }
                                    finally {
                                        await finish(ts)
                                    }
                                    noLeft()
                                    assert.deepEqual(await ids(), ['o1', 'p1'])
                                    assert.deepEqual(await cats(), [])
                                })
                            }
                        }
                    }

                    for (let [name, fn] of Object.entries(writes)) {
                        it(`${name}而hook自開兩層巢狀交易: 呼叫端之交易樹不變, 連線之uuid為最外層之id; 其後呼叫端回復所給之層即全部回復, 仍可照常開子交易並提交`, async function() {
                            await wI.insert(row('b0'), { instance: insU })
                            let ts = await mkNested(1)
                            try {
                                await wI.insert(row('p1'), { instance: insU, transaction: ts[1] })
                                let s0 = snap(ts)
                                let nHook = 0
                                let r = await withHook((tx) => {
                                    nHook++
                                    return open(tx, 2, 'commit')
                                }, () => settle(fn({ instance: insU, transaction: ts[1] })))
                                assert.equal(r.rejected, undefined, String(r.err))
                                assert.ok(nHook > 0, '前提: hook有執行')
                                assert.deepEqual(snap(ts), s0)
                                assert.equal(ts[0].connection.uuid, ts[0].id)
                                assert.equal((await cats({ transaction: ts[0] })).length, 2 * nHook, '前提: hook所寫者在同一交易內')
                                await ts[1].rollback()
                                assert.deepEqual(await idsIn(ts[0]), ['b0', 'o1'])
                                let t = await mdU.sequelize.transaction({ transaction: ts[0] })
                                await wI.insert(row('q1'), { instance: insU, transaction: t })
                                await t.commit()
                                await ts[0].commit()
                            }
                            finally {
                                await finish(ts)
                            }
                            noLeft()
                            assert.deepEqual(await ids(), ['b0', 'o1', 'q1'])
                            assert.deepEqual(await rowOf('b0'), row('b0'))
                            assert.deepEqual(await cats(), [])
                        })
                    }

                    for (let fn of ['insert', 'insertBulk']) {
                        it(`${fn}多筆而SAVEPOINT開不成: 以該錯誤reject, 呼叫端之交易樹不變而仍可寫入與提交, 連線之uuid已還原`, async function() {
                            let ts = await mkNested(1)
                            try {
                                let cs = { instance: insU, transaction: ts[1] }
                                let s0 = snap(ts)
                                let boom = new Error('no savepoint')
                                let r = null
                                await captureConsole(() => withStub(Sequelize.prototype, 'query', (old) => async function(sql, ...a) {
                                    if (/^(SAVEPOINT|SAVE TRANSACTION|ROLLBACK)/.test(sql)) {
                                        throw boom
                                    }
                                    return old.call(this, sql, ...a)
                                }, async () => {
                                    r = await settle(wI[fn]([row('a'), row('b')], cs))
                                }))
                                assert.equal(r.err, boom)
                                assert.deepEqual(snap(ts), s0)
                                assert.equal(ts[0].connection.uuid, ts[0].id)
                                assert.deepEqual((await wI[fn]([row('d'), row('e')], cs)).nInserted, 2)
                                await ts[0].commit()
                            }
                            finally {
                                await finish(ts)
                            }
                            noLeft()
                            assert.deepEqual(await ids(), ['d', 'e', 'o1'])
                        })
                    }

                    for (let [name, fn, data, isOwnLayer] of [['insert單筆', 'insert', () => row('a'), false], ['insert多筆', 'insert', () => [row('a'), row('b')], true], ['insertBulk', 'insertBulk', () => [row('a'), row('b')], true]]) {

                        it(`${name}: hook內之options.transaction可照常使用(connection、finished、LOCK、instanceof、query、findOrCreate、increment); 以afterCommit登記者於${isOwnLayer ? '本次呼叫提交時' : '呼叫端提交時'}執行`, async function() {
                            let ts = await mkNested(0)
                            let conn = ts[0].connection
                            let got = []
                            let log = []
                            try {
                                let r = await withHook(async (tx) => {
                                    got.push([tx.connection === conn, tx.finished, tx.LOCK, tx instanceof Sequelize.Transaction])
                                    tx.afterCommit(() => {
                                        log.push('afterCommit')
                                    })
                                    await cat.findOrCreate({ where: { id: 'k' }, defaults: { n: 0 }, transaction: tx })
                                    await cat.increment('n', { where: { id: 'k' }, transaction: tx })
                                    await mdU.sequelize.query('UPDATE tccat SET n = n + 10', { transaction: tx })
                                }, () => settle(wI[fn](data(), { instance: insU, transaction: ts[0] })))
                                assert.equal(r.rejected, undefined, String(r.err))
                                log.push('返回')
                                await ts[0].commit()
                                log.push('已提交')
                            }
                            finally {
                                await finish(ts)
                            }
                            let nHook = got.length
                            assert.ok(nHook > 0, '前提: hook有執行')
                            assert.deepEqual(got, Array(nHook).fill([true, undefined, Sequelize.Transaction.LOCK, true]))
                            let acs = Array(nHook).fill('afterCommit')
                            assert.deepEqual(log, isOwnLayer ? [...acs, '返回', '已提交'] : ['返回', ...acs, '已提交'])
                            assert.deepEqual(await cat.findAll({ raw: true }), [{ id: 'k', n: 11 * nHook }])
                        })

                    }

                    it('hook自行回復所給之交易: 該次呼叫reject, 呼叫端之交易亦為已回復而不可再提交; 該連線已釋放, 不改動其uuid', async function() {
                        let ts = await mkNested(0)
                        let r = await withHook((tx) => tx.rollback(), () => settle(wI.insert(row('a'), { instance: insU, transaction: ts[0] })))
                        assert.equal(r.rejected, true, JSON.stringify(r.v))
                        assert.equal(ts[0].finished, 'rollback')
                        assert.equal(ts[0].connection.uuid, undefined)
                        assert.ok(/finished with state: rollback/.test((await settle(ts[0].commit())).err))
                        noLeft()
                        assert.deepEqual(await ids(), [])
                    })

                    for (let name of ['insert單筆', 'save', 'del', 'delAll']) {
                        for (let how of ['commit', 'rollback']) {
                            it(`${name}而hook先以findOrCreate自開一層, 再對options.transaction呼叫${how}: 最外層之連線已釋放, 同一實例可照常寫入, 關閉實例成功`, async function() {
                                let nHook = 0
                                await withOwn(how, ({ w, md, cs, catO }) => withHook(async (tx) => {
                                    if (nHook++ > 0) { //只於首次執行, 其後之交易已結束
                                        return
                                    }
                                    await catO.findOrCreate({ where: { id: `c${nCat++}` }, transaction: tx })
                                    await tx[how]()
                                }, () => settle(writesOf(() => w)[name](cs)), { md }))
                                assert.ok(nHook > 0, '前提: hook有執行')
                                assert.equal((await cats()).length, how === 'commit' ? 1 : 0, '前提: hook所結束者即最外層')
                            })
                        }
                    }

                    it('呼叫端於insert進行中提交最外層(hook已自開一層): 該次呼叫reject, 最外層之連線已釋放, 同一實例可照常寫入, 關閉實例成功', async function() {
                        let r = await withOwn('commit', async ({ w, md, cs, T, catO }) => {
                            let inHook = null
                            let pmIn = new Promise((resolve) => {
                                inHook = resolve
                            })
                            let done = null
                            let pmDone = new Promise((resolve) => {
                                done = resolve
                            })
                            let isIn = false
                            return withHook(async (tx) => {
                                if (isIn) {
                                    return
                                }
                                isIn = true
                                await catO.findOrCreate({ where: { id: 'k' }, transaction: tx })
                                inHook()
                                await pmDone
                            }, async () => {
                                let pm = settle(w.insert(row('a'), cs))
                                await pmIn
                                await T.commit()
                                done()
                                return pm
                            }, { md })
                        })
                        assert.equal(r.rejected, true, JSON.stringify(r.v))
                        assert.deepEqual([await cats(), (await ids()).includes('a')], [['k'], false])
                    })

                    it('hook內結束最外層後再以options.transaction呼叫本套件(六種寫入): 皆整批reject, 訊息之id為呼叫端之交易之id', async function() {
                        let msgs = []
                        let id = null
                        await withOwn('rollback', ({ w, md, cs, T }) => {
                            let isIn = false
                            id = T.id
                            return withHook(async (tx) => {
                                if (isIn) {
                                    return
                                }
                                isIn = true
                                assert.notEqual(tx.id, T.id, '前提: hook所得者為替身')
                                await T.rollback()
                                for (let fn of Object.values(writesOf(() => w))) {
                                    let r = await settle(fn({ ...cs, transaction: tx }))
                                    msgs.push(r.err && r.err.message)
                                }
                            }, () => settle(w.insert(row('a'), cs)), { md })
                        })
                        assert.deepEqual(msgs, Array(6).fill(`rollback has been called on this transaction(${id}), you can no longer use it`))
                        assert.deepEqual((await ids()).filter((v) => !v.startsWith('q')), ['b0'])
                    })

                    it('save而hook自開一層後拋出連線層錯誤: 整批reject該錯誤, 呼叫端之交易樹不變, 連線之uuid已還原; 其後呼叫端回復所給之層並提交最外層, 連線表無殘鍵', async function() {
                        await wI.insert(row('b0'), { instance: insU })
                        let ts = await mkNested(1)
                        try {
                            let s0 = snap(ts)
                            let boom = new Sequelize.ConnectionError(new Error('gone'))
                            let r = await withHook(async (tx) => {
                                await cat.findOrCreate({ where: { id: `c${nCat++}` }, transaction: tx })
                                throw boom
                            }, () => settle(writes.save({ instance: insU, transaction: ts[1] })))
                            assert.equal(r.err, boom, JSON.stringify(r.v))
                            assert.deepEqual(snap(ts), s0)
                            assert.equal(ts[0].connection.uuid, ts[0].id)
                            await ts[1].rollback()
                            await ts[0].commit()
                        }
                        finally {
                            await finish(ts)
                        }
                        noLeft()
                        assert.deepEqual([await ids(), await cats()], [['b0', 'o1'], []])
                        assert.deepEqual(await rowOf('b0'), row('b0'))
                    })

                    for (let [name, fn] of [['save之預讀', writes.save], ...Object.entries(reads)]) {
                        it(`${name}而beforeFind之hook自開巢狀交易(findOrCreate一層、自開兩層): 呼叫端之交易樹不變, 連線之uuid為最外層之id; 其後呼叫端回復所給之層即全部回復, 最外層先前之寫入仍在`, async function() {
                            for (let nest of [nests['findOrCreate(sequelize自行開一層)'], (tx) => open(tx, 2, 'commit')]) {
                                await clear()
                                await wI.insert(row('b0'), { instance: insU })
                                let ts = await mkNested(1)
                                try {
                                    let cs = { instance: insU, transaction: ts[1] }
                                    await wI.insert(row('p1'), cs)
                                    let s0 = snap(ts)
                                    let nHook = 0
                                    let r = await withHook((tx) => {
                                        nHook++
                                        return nest(tx)
                                    }, () => settle(fn(cs)), READ_HOOKS)
                                    assert.equal(r.rejected, undefined, String(r.err))
                                    assert.ok(nHook > 0, '前提: hook有執行')
                                    assert.deepEqual(snap(ts), s0)
                                    assert.equal(ts[0].connection.uuid, ts[0].id)
                                    assert.ok((await cats({ transaction: ts[0] })).length >= nHook, '前提: hook所寫者在同一交易內')
                                    await ts[1].rollback()
                                    await ts[0].commit()
                                }
                                finally {
                                    await finish(ts)
                                }
                                noLeft()
                                assert.deepEqual([await ids(), await cats()], [['b0', 'o1'], []])
                                assert.deepEqual(await rowOf('b0'), row('b0'))
                            }
                        })
                    }

                    for (let name of Object.keys(reads)) {

                        it(`${name}而beforeFind之hook自開一層後拋錯: reject該錯誤, 連線之uuid已還原; 其後提交最外層, 同一實例可照常寫入, 關閉實例成功`, async function() {
                            let boom = new Error('hook threw')
                            let got = await withOwn('commit', async ({ w, md, cs, T, catO }) => {
                                let r = await withHook(async (tx) => {
                                    await catO.findOrCreate({ where: { id: `c${nCat++}` }, transaction: tx })
                                    throw boom
                                }, () => settle(readsOf(() => w)[name](cs)), { ...READ_HOOKS, md })
                                let uuid = T.connection.uuid
                                await T.commit()
                                return [r.err, uuid === T.id]
                            })
                            assert.deepEqual(got, [boom, true])
                            assert.equal((await cats()).length, 1, '前提: hook有自開一層')
                        })

                        it(`${name}給巢狀層而beforeFind之hook自開一層後提交最外層: 最外層之連線已釋放而不再改動, 同一實例可照常寫入, 關閉實例成功`, async function() {
                            await withOwn('commit', async ({ w, md, cs, T, catO }) => {
                                let t = await md.sequelize.transaction({ transaction: T })
                                return withHook(async (tx) => {
                                    await catO.findOrCreate({ where: { id: `c${nCat++}` }, transaction: tx })
                                    await T.commit()
                                }, () => settle(readsOf(() => w)[name]({ ...cs, transaction: t })), { ...READ_HOOKS, md })
                            })
                            assert.equal((await cats()).length, 1, '前提: hook有自開一層且最外層已提交')
                        })

                        it(`${name}給最外層而beforeFind之hook以findOrCreate自開一層: 呼叫端之交易之name、savepoints不變, 連線之uuid為其id`, async function() {
                            let ts = await mkNested(0)
                            try {
                                let s0 = snap(ts)
                                let r = await withHook((tx) => cat.findOrCreate({ where: { id: `c${nCat++}` }, transaction: tx }), () => settle(reads[name]({ instance: insU, transaction: ts[0] })), READ_HOOKS)
                                assert.equal(r.rejected, undefined, String(r.err))
                                assert.deepEqual(snap(ts), s0)
                                assert.equal(ts[0].connection.uuid, ts[0].id)
                                await ts[0].commit()
                            }
                            finally {
                                await finish(ts)
                            }
                            noLeft()
                            assert.deepEqual([await ids(), (await cats()).length], [['o1'], 1])
                        })

                    }

                    if (isSqlite) {
                        describe('所給之交易於提交時得SQLITE_BUSY而失敗', function() {

                            //withBusy, 於另建之資料庫檔(表內先寫b0、o1)以物件w開交易T(isForeign為true者由另一份sequelize開)並寫入t0, 再由他連線持有讀取鎖, 執行fun({ w, md, sq, cs, T, catO, commit, release, logs }), sq為T所屬之sequelize實例;
                            //commit為提交T而得其結果(不等待鎖), release為放開讀取鎖, logs為w之診斷輸出; 其後關閉實例並驗: 關閉成功, T之連線已關閉, 他連線寫得進, 檔案刪得掉, 沒有診斷輸出
                            let nBusy = 0
                            let withBusy = async (fun, isForeign = false) => {
                                let storage = path.join(fd, `busy-${nBusy++}.sqlite`)
                                let logs = []
                                let funLog = (lb, safe) => {
                                    logs.push([lb, safe])
                                }
                                let rd = mk('tcuq', { storage, useStable: false })
                                await rd.createStorage()
                                await rd.insert([row('b0'), row('o1')])
                                let insR = await rd.init()
                                let w = mk('tcuq', { storage, useStable: false, funLog })
                                let ins = await w.init()
                                let md = ins.mds.tcuq
                                let catO = defCat(md.sequelize)
                                await catO.sync()
                                let sq = isForeign ? mkForeign({ dialect: 'sqlite', storage, logging: false }) : md.sequelize
                                let T = isForeign ? await sq.transaction() : await w.genTransaction()
                                let conn = T.connection
                                let tR = null
                                let release = async () => {
                                    if (tR !== null && !tR.finished) {
                                        await tR.commit()
                                    }
                                }
                                let commit = () => {
                                    conn.configure('busyTimeout', 1)
                                    sq.options.retry = { max: 1 }
                                    return settle(T.commit())
                                }
                                let c = null
                                try {
                                    await md.create(row('t0'), { transaction: T })
                                    tR = await rd.genTransaction()
                                    await rd.select({}, { instance: insR, transaction: tR }) //交易內讀取後, 讀取鎖持續至交易結束
                                    evs = []
                                    await captureConsole(() => fun({ w, md, sq, cs: { instance: ins, transaction: T }, T, catO, commit, release, logs })) //sequelize於提交失敗時以console.warn輸出
                                }
                                finally {
                                    await release()
                                    await insR.close()
                                    c = await settle(ins.close())
                                    if (isForeign) {
                                        await sq.close()
                                    }
                                }
                                let open = conn.open
                                if (open) {
                                    await new Promise((resolve) => conn.close(resolve)) //斷言失敗時不影響其後各案
                                }
                                assert.deepEqual([c.rejected, open, logs], [undefined, false, []], String(c.err))
                                assert.deepEqual(await rd.insert(row('x9')), { n: 1, nInserted: 1, ok: 1 })
                                fs.unlinkSync(storage)
                            }
                            let isBusy = (r) => /SQLITE_BUSY/.test(r && r.err && r.err.message)
                            let all = (w) => ({ ...writesOf(() => w), ...readsOf(() => w) })
                            let names = Object.keys({ ...writes, ...reads })
                            let rowErr = (r) => (r.rejected ? r.err.message : [].concat(r.v)[0].err)
                            let prepare = (conn) => new Promise((resolve) => {
                                let s = conn.prepare('SELECT 1', () => resolve(s))
                            })
                            let finalize = (stm) => new Promise((resolve) => stm.finalize(resolve))

                            for (let name of names) {

                                for (let lv of ['最外層', '巢狀層']) {
                                    it(`提交失敗後以${lv}呼叫${name}: ${reads[name] ? '結果或訊息同直接以model查詢' : '整批reject'}; 其後關閉實例即關閉該連線, 他連線寫得進, 檔案刪得掉`, async function() {
                                        await withBusy(async ({ w, md, cs, T, commit, release }) => {
                                            let t = lv === '巢狀層' ? await md.sequelize.transaction({ transaction: T }) : T
                                            assert.ok(isBusy(await commit()), '前提: 提交失敗')
                                            assert.equal(T.connection.open, true, '前提: 連線仍開啟')
                                            await release()
                                            let d = await settle(md.findAll({ raw: true, transaction: t, ...(name === 'selectByPk' ? { where: { id: 'o1' } } : {}) }))
                                            assert.equal(d.rejected, lv === '最外層' ? true : undefined, '前提: sequelize只查所給者本身是否已結束')
                                            let r = await settle(all(w)[name]({ ...cs, transaction: t }))
                                            if (reads[name]) {
                                                assert.equal(String(r.err && r.err.message), String(d.err && d.err.message))
                                                assert.deepEqual([].concat(r.v || []), d.v || [])
                                            }
                                            else {
                                                assert.equal(r.err && r.err.message, `commit has been called on this transaction(${T.id}), you can no longer use it`)
                                            }
                                            assert.equal(nErr(), r.rejected ? 1 : 0)
                                            assert.equal(T.connection.open, !reads[name], '讀取函數於落定前即關閉之; 寫入函數於入口拒絕而不處置, 由關閉實例時關閉')
                                        })
                                    })
                                }

                                //多筆者之options.transaction為SAVEPOINT, 故提交之對象一律為T; 其自身未結束, sequelize不拒絕其後之語句, 結果不定(誤用), 只驗連線
                                for (let isNest of name === 'insert單筆' ? [true, false] : [true]) {
                                    it(`${name}而hook${isNest ? '先以findOrCreate自開一層, 再' : ''}提交最外層失敗: 返回時該連線已關閉且不留於連線表; 其後關閉實例成功, 他連線寫得進, 檔案刪得掉`, async function() {
                                        let ce = null
                                        await withBusy(async ({ w, md, cs, T, catO, commit }) => {
                                            let r = await withHook(async (tx) => {
                                                if (ce !== null) {
                                                    return //只於首次執行
                                                }
                                                if (isNest) {
                                                    await catO.findOrCreate({ where: { id: 'k' }, transaction: tx })
                                                }
                                                ce = await commit()
                                            }, () => settle(all(w)[name](cs)), { keys: [...HOOKS, ...READ_HOOKS.keys], md })
                                            assert.deepEqual([T.connection.open, Object.keys(md.sequelize.connectionManager.connections)], [false, ['default']])
                                            if (!['insert多筆', 'insertBulk'].includes(name)) {
                                                assert.ok(rowErr(r).startsWith('commit has been called on this transaction('), rowErr(r))
                                            }
                                        })
                                        assert.ok(isBusy(ce), '前提: 提交失敗')
                                    })
                                }

                                it(`${name}而hook提交最外層失敗並於該連線留有未finalize之陳述式: 關閉失敗不取代原結果, 診斷輸出恰一則且操作別為該函數; 陳述式finalize後關閉實例即關閉該連線, 他連線寫得進, 檔案刪得掉`, async function() {
                                    await withBusy(async ({ w, md, cs, T, commit, logs }) => {
                                        let stm = null
                                        let r = await withHook(async () => {
                                            if (stm !== null) {
                                                return
                                            }
                                            stm = await prepare(T.connection)
                                            await commit()
                                        }, () => settle(all(w)[name](cs)), { keys: [...HOOKS, ...READ_HOOKS.keys], md })
                                        let got = [T.connection.open, logs.splice(0), r.rejected && isBusy(r), Object.keys(md.sequelize.connectionManager.connections)]
                                        await finalize(stm)
                                        let mode = name.replace(/單筆|多筆/, '')
                                        assert.deepEqual(got[0], true, '前提: 該連線關閉失敗')
                                        assert.deepEqual(got[1], [['sequelize close failed', { mode, errType: 'Error', errCode: 'SQLITE_BUSY' }]])
                                        assert.ok(!got[2], String(r.err))
                                        assert.deepEqual(got[3], ['default', T.id], '該連線仍於連線表')
                                    })
                                })

                                it(`所給者為另一份sequelize所建之交易, ${name}而hook先以findOrCreate自開一層, 再提交最外層失敗: 返回時該連線已關閉且不留於連線表`, async function() {
                                    let ce = null
                                    await withBusy(async ({ w, md, sq, cs, T, catO, commit }) => {
                                        assert.equal(T instanceof Sequelize.Transaction, false, '前提: 不是同一個類別')
                                        await withHook(async (tx) => {
                                            if (ce !== null) {
                                                return
                                            }
                                            await catO.findOrCreate({ where: { id: 'k' }, transaction: tx })
                                            ce = await commit()
                                        }, () => settle(all(w)[name](cs)), { keys: [...HOOKS, ...READ_HOOKS.keys], md })
                                        assert.deepEqual([T.connection.open, Object.keys(sq.connectionManager.connections)], [false, []])
                                    }, true)
                                    assert.ok(isBusy(ce), '前提: 提交失敗')
                                })

                            }

                            for (let name of Object.keys(reads)) {
                                it(`提交失敗而該連線留有未finalize之陳述式, 其後以最外層呼叫${name}: 診斷輸出恰一則且操作別為該函數; 陳述式未finalize前關閉實例為reject而其餘連線照常關閉, finalize後再關閉即關閉該連線, 他連線寫得進, 檔案刪得掉`, async function() {
                                    await withBusy(async ({ w, md, cs, T, commit, release, logs }) => {
                                        let stm = await prepare(T.connection)
                                        assert.ok(isBusy(await commit()), '前提: 提交失敗')
                                        let r = await settle(all(w)[name](cs))
                                        let got = [T.connection.open, logs.splice(0)]
                                        await release()
                                        let pmClosed = new Promise((resolve) => md.sequelize.connectionManager.connections.default.once('close', resolve))
                                        let c = await settle(cs.instance.close())
                                        await pmClosed //該次關閉因T之連線而先行reject, 共用之連線可能尚在關閉中, 其時再關閉者得SQLITE_MISUSE
                                        await finalize(stm)
                                        assert.ok(rowErr(r).startsWith('commit has been called on this transaction('), rowErr(r))
                                        assert.deepEqual(got, [true, [['sequelize close failed', { mode: name, errType: 'Error', errCode: 'SQLITE_BUSY' }]]])
                                        assert.ok(isBusy(c), String(c.err))
                                    })
                                })
                            }

                            for (let name of Object.keys(reads)) {
                                for (let isStm of [true, false]) {
                                    for (let isInsFirst of [true, false]) {
                                        it(`提交失敗${isStm ? '而該連線留有未finalize之陳述式' : ''}, 其後以最外層呼叫${name}, 於其關閉該連線之際關閉實例(關閉實例之關閉${isInsFirst ? '先' : '後'}送出): 該次呼叫仍返回; 關閉實例${isStm ? '為reject, 陳述式finalize後再關閉' : ''}即關閉該連線, 他連線寫得進, 檔案刪得掉`, async function() {
                                            await withBusy(async ({ w, md, cs, T, commit, release, logs }) => {
                                                let conn = T.connection
                                                let stm = isStm ? await prepare(conn) : null
                                                assert.ok(isBusy(await commit()), '前提: 提交失敗')
                                                await release()
                                                let pmClosed = new Promise((resolve) => md.sequelize.connectionManager.connections.default.once('close', resolve))

                                                //onClosing, 該次呼叫對該連線送出關閉之當下關閉實例
                                                let pmIns = null
                                                conn.close = function(...a) {
                                                    delete conn.close
                                                    if (isInsFirst) {
                                                        pmIns = settle(cs.instance.close())
                                                    }
                                                    conn.close(...a)
                                                    if (!isInsFirst) {
                                                        pmIns = Promise.resolve().then(() => settle(cs.instance.close()))
                                                    }
                                                }
                                                let timer = null
                                                let r = await Promise.race([settle(all(w)[name](cs)), new Promise((resolve) => {
                                                    timer = setTimeout(() => resolve({ v: null, pending: true }), 20000) //防懸置上限
                                                })])
                                                clearTimeout(timer)
                                                let c = await pmIns
                                                await pmClosed
                                                if (isStm) {
                                                    await finalize(stm)
                                                }
                                                let nLog = logs.splice(0).length
                                                assert.equal(r.pending, undefined, '停住而未返回')
                                                assert.ok(rowErr(r).startsWith('commit has been called on this transaction('), rowErr(r))
                                                assert.equal(nLog, isStm ? 1 : 0)
                                                if (isStm) {
                                                    assert.ok(isBusy(c), String(c.err))
                                                }
                                                else {
                                                    assert.equal(c.rejected, undefined, String(c.err))
                                                }
                                            })
                                        })
                                    }
                                }
                            }

                            //withMid, hook自開一層後等待, 呼叫端於其間開始提交T(等候讀取鎖), 於提交尚在進行時令insert落定, 再執行fun(pc)取得提交之結果
                            let withMid = (msBusy, fun) => withBusy(async ({ w, md, cs, T, catO, release }) => {
                                let inHook = null
                                let pmIn = new Promise((resolve) => {
                                    inHook = resolve
                                })
                                let done = null
                                let pmDone = new Promise((resolve) => {
                                    done = resolve
                                })
                                let r = await withHook(async (tx) => {
                                    await catO.findOrCreate({ where: { id: 'k' }, transaction: tx })
                                    inHook()
                                    await pmDone
                                }, async () => {
                                    let pm = settle(w.insert(row('a'), cs))
                                    await pmIn
                                    T.connection.configure('busyTimeout', msBusy)
                                    md.sequelize.options.retry = { max: 1 }
                                    let pc = settle(T.commit())
                                    done()
                                    return { r: await pm, pc }
                                }, { md })
                                assert.ok(r.r.err.message.startsWith('commit has been called on this transaction('), r.r.err.message)
                                await fun({ T, pc: r.pc, release, keysOf: () => Object.keys(md.sequelize.connectionManager.connections) })
                            })

                            it('呼叫端於insert進行中提交最外層, insert落定時提交尚在進行: 連線之uuid還原而不關閉; 提交成功後由sequelize釋放, 連線表無殘鍵, 關閉實例成功', async function() {
                                await withMid(20000, async ({ T, pc, release, keysOf }) => {
                                    assert.deepEqual([T.connection.uuid, T.connection.open, keysOf()], [T.id, true, ['default', T.id]])
                                    let pmClosed = new Promise((resolve) => T.connection.once('close', resolve))
                                    await release()
                                    let c = await pc
                                    assert.equal(c.rejected, undefined, String(c.err))
                                    assert.deepEqual([T.connection.uuid, keysOf()], [undefined, ['default']])
                                    await pmClosed //sequelize釋放時呼叫close而不等待其完成
                                })
                            })

                            it('呼叫端於insert進行中提交最外層, insert落定後提交失敗: 其後不再呼叫任何函數, 關閉實例即關閉該連線, 他連線寫得進, 檔案刪得掉', async function() {
                                await withMid(500, async ({ T, pc }) => {
                                    assert.ok(isBusy(await pc), '前提: 提交失敗')
                                    assert.equal(T.connection.open, true, '前提: 連線仍開啟')
                                })
                            })

                        })
                    }

                    if (isSqlite) {
                        describe('所給者帶sequelize而不是本套件所引用之Transaction之實例', function() {

                            //kinds, 由呼叫端之交易T得所給者; 前二者不是交易物件, 另一份sequelize所建者為交易物件
                            let kinds = {
                                '交易之淺複本': (T) => ({ ...T }),
                                '取原型即拋錯之Proxy所包之交易': (T) => new Proxy(T, {
                                    getPrototypeOf() {
                                        throw new Error('getPrototypeOf threw')
                                    },
                                }),
                                '另一份sequelize所建之交易': (T) => T,
                            }

                            //withGiven, 於另建之資料庫檔(表內先寫b0、o1)開交易T, 執行fun({ w, md, T, cs, catO }), 其後驗: 連線之uuid未變, 呼叫端可以how結束T, T之連線已關閉, 關閉實例成功, 檔案刪得掉; 回傳{ r, ids }, r為fun之結果, ids為結束後表內之主鍵
                            let nGiven = 0
                            let withGiven = async (kind, how, fun) => {
                                let storage = path.join(fd, `given-${nGiven++}.sqlite`)
                                let w0 = mk('tcuq', { storage })
                                await w0.createStorage()
                                await w0.insert([row('b0'), row('o1')])
                                let w = mk('tcuq', { storage, useStable: false })
                                let ins = await w.init()
                                let md = ins.mds.tcuq
                                let catO = defCat(md.sequelize)
                                await catO.sync()
                                let sq = kind.startsWith('另一份') ? mkForeign({ dialect: 'sqlite', storage, logging: false }) : md.sequelize
                                let T = await sq.transaction()
                                let conn = T.connection
                                let c = null
                                let r = null
                                try {
                                    let transaction = kinds[kind](T)
                                    assert.equal(transaction !== T || !(T instanceof Sequelize.Transaction), true, '前提: 不是本套件所引用之類別之實例')
                                    r = await fun({ w, md, T, cs: { instance: ins, transaction }, catO })
                                    assert.equal(conn.uuid, T.id)
                                    let pmClosed = new Promise((resolve) => conn.once('close', resolve))
                                    await T[how]()
                                    assert.deepEqual(Object.keys(sq.connectionManager.connections).filter((v) => v !== 'default'), [])
                                    await pmClosed
                                }
                                finally {
                                    await settle(T.rollback()) //斷言失敗時亦須結束, 否則鎖會影響其後各案
                                    c = await settle(ins.close())
                                    if (sq !== md.sequelize) {
                                        await sq.close()
                                    }
                                }
                                assert.equal(c.rejected, undefined, String(c.err))
                                let ids = (await w0.select({})).map((v) => v.id).sort()
                                fs.unlinkSync(storage)
                                return { r, ids }
                            }

                            let oks = {
                                insert多筆: { n: 2, nInserted: 2, ok: 1 },
                                insertBulk: { n: 2, nInserted: 2, ok: 1 },
                                save: [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }, { n: 1, nInserted: 1, nModified: 0, ok: 1 }],
                                del: [{ n: 1, nDeleted: 1, ok: 1 }],
                            }
                            let idsOk = { insert多筆: ['a', 'b', 'b0', 'o1'], insertBulk: ['a', 'b', 'b0', 'o1'], save: ['a', 'b0', 'o1'], del: ['o1'] }
                            let boom = new Error('hook threw')

                            for (let kind of Object.keys(kinds)) {

                                for (let name of Object.keys(oks)) {
                                    for (let how of ['commit', 'rollback']) {
                                        it(`${kind}: ${name}成功或失敗後, 連線之uuid不變, 呼叫端可對其交易呼叫${how}, 關閉實例成功`, async function() {
                                            let ok = await withGiven(kind, how, ({ w, cs }) => settle(writesOf(() => w)[name](cs)))
                                            assert.deepEqual(ok.r.v, oks[name], String(ok.r.err))
                                            assert.deepEqual(ok.ids, how === 'commit' ? idsOk[name] : ['b0', 'o1'])
                                            let ng = await withGiven(kind, how, ({ w, md, cs }) => withHook(() => {
                                                throw boom
                                            }, () => settle(writesOf(() => w)[name](cs)), { md }))
                                            if (name.startsWith('insert')) {
                                                assert.equal(ng.r.err, boom)
                                            }
                                            else {
                                                assert.deepEqual(ng.r.v.map((v) => [v.ok, v.err]), oks[name].map(() => [0, 'hook threw']), String(ng.r.err))
                                            }
                                            assert.deepEqual(ng.ids, ['b0', 'o1'])
                                        })
                                    }
                                }

                                for (let name of ['insert多筆', 'insertBulk']) {

                                    it(`${kind}: ${name}而hook以findOrCreate自開一層: 連線之uuid不變, 呼叫端可提交, 關閉實例成功`, async function() {
                                        let { r, ids } = await withGiven(kind, 'commit', ({ w, md, cs, catO }) => withHook((tx) => catO.findOrCreate({ where: { id: `c${nCat++}` }, transaction: tx }), () => settle(writesOf(() => w)[name](cs)), { md }))
                                        assert.deepEqual([r.v, ids], [oks[name], idsOk[name]], String(r.err))
                                    })

                                    it(`${kind}: ${name}而SAVEPOINT開不成: 以該錯誤reject, 連線之uuid不變, 呼叫端可提交, 關閉實例成功`, async function() {
                                        let r = null
                                        let { ids } = await withGiven(kind, 'commit', ({ w, cs }) => captureConsole(() => withStub(Sequelize.prototype, 'query', (old) => async function(sql, ...a) {
                                            if (/^(SAVEPOINT|ROLLBACK)/.test(sql)) {
                                                throw boom
                                            }
                                            return old.call(this, sql, ...a)
                                        }, async () => {
                                            r = await settle(writesOf(() => w)[name](cs))
                                        })))
                                        assert.equal(r.err, boom)
                                        assert.deepEqual(ids, ['b0', 'o1'])
                                    })

                                }

                            }

                            let given = '另一份sequelize所建之交易'
                            for (let name of Object.keys({ ...writes, ...reads })) {
                                let call = (w, cs) => settle({ ...writesOf(() => w), ...readsOf(() => w) }[name](cs))

                                it(`${given}: ${name}而hook自開兩層(給最外層或巢狀層): 呼叫端之交易樹與連線之uuid不變, 可提交, 關閉實例成功`, async function() {
                                    for (let isNest of [false, true]) {
                                        let nHook = 0
                                        let { r } = await withGiven(given, 'commit', async ({ w, md, T, cs }) => {
                                            let ts = [T, ...(isNest ? [await T.sequelize.transaction({ transaction: T })] : [])]
                                            let s0 = snap(ts)
                                            let r = await withHook(async (tx) => {
                                                nHook++
                                                await open(tx, 2, 'commit')
                                            }, () => call(w, { ...cs, transaction: ts.at(-1) }), { keys: [...HOOKS, ...READ_HOOKS.keys], md })
                                            assert.deepEqual(snap(ts), s0)
                                            return r
                                        })
                                        assert.equal(r.rejected, undefined, String(r.err))
                                        assert.ok(nHook > 0, '前提: hook有執行')
                                    }
                                })

                                it(`${given}: 已結束者給${name}: reject而訊息之id為該交易者, error事件恰一次`, async function() {
                                    let id = null
                                    let { ids } = await withGiven(given, 'commit', async ({ w, T, cs }) => {
                                        let t = await T.sequelize.transaction({ transaction: T })
                                        await t.commit()
                                        id = t.id
                                        evs = []
                                        let r = await call(w, { ...cs, transaction: t })
                                        assert.ok(r.err.message.startsWith(`commit has been called on this transaction(${id}), you can no longer use it`), String(r.err))
                                        assert.equal(nErr(), 1)
                                    })
                                    assert.deepEqual(ids, ['b0', 'o1'])
                                })

                            }

                        })
                    }

                    it('hook以options.transaction再呼叫本套件(多筆insert, 其中一次失敗): 內層失敗者一筆不留, 內外層皆屬同一交易; 外層失敗時連同內層一併回復', async function() {
                        let w = mk('tcuq', { useStable: false }) //useStable為true者內層會等候外層所占之佇列
                        let ins = await w.init()
                        try {
                            for (let ok of [true, false]) {
                                let ts = await mkNested(1)
                                let rs = []
                                try {
                                    let isIn = false
                                    let r = await withHook(async (tx) => {
                                        if (isIn) {
                                            return
                                        }
                                        isIn = true //只於首次執行
                                        rs.push(await settle(w.insert([row('i1'), row('i2')], { instance: ins, transaction: tx })))
                                        rs.push(await settle(w.insert([row('i3'), row('i4', 'i1@x')], { instance: ins, transaction: tx })))
                                    }, () => settle(wI.insert([row('a'), row('b', ok ? 'b@x' : 'o1@x')], { instance: insU, transaction: ts[1] })))
                                    assert.deepEqual(rs.map((v) => [v.v, v.err instanceof Sequelize.UniqueConstraintError]), [[{ n: 2, nInserted: 2, ok: 1 }, false], [undefined, true]], rs.map((v) => String(v.err)).join('|'))
                                    assert.equal(r.rejected, ok ? undefined : true, String(r.err))
                                    assert.equal(ts[0].connection.uuid, ts[0].id)
                                    assert.deepEqual(await idsIn(ts[0]), ok ? ['a', 'b', 'i1', 'i2', 'o1'] : ['o1'])
                                    await ts[1].rollback()
                                    await ts[0].commit()
                                }
                                finally {
                                    await finish(ts)
                                }
                                noLeft()
                                assert.deepEqual(await ids(), ['o1'])
                                await clear()
                            }
                        }
                        finally {
                            await ins.close()
                        }
                    })

                })

            })

            if (isSqlite) {

                for (let fn of ['insert', 'insertBulk']) {
                    for (let ok of [true, false]) {
                        it(`${fn}多筆${ok ? '成功' : '失敗'}後立即刪除資料庫檔: 連續50次皆成功(返回時連線已真正關閉)`, async function() {
                            this.timeout(180000)
                            let tpl = path.join(fd, 'tpl.sqlite')
                            await mk('tcuq', { storage: tpl }).createStorage()
                            let codes = []
                            let logs = []
                            let funLog = (lb) => {
                                logs.push(lb)
                            }
                            for (let k = 0; k < 50; k++) {
                                let f = path.join(fd, `del-${fn}-${ok}-${k}.sqlite`)
                                fs.copyFileSync(tpl, f)
                                let r = await settle(mk('tcuq', { storage: f, funLog })[fn]([row('1'), row('2', ok ? '2@x' : '1@x')]))
                                assert.equal(r.rejected, ok ? undefined : true, String(r.err))
                                try {
                                    fs.unlinkSync(f)
                                }
                                catch (err) {
                                    codes.push(err.code)
                                }
                            }
                            assert.deepEqual(codes, [])
                            assert.deepEqual(logs, [], '正常關閉者不輸出診斷')
                        })
                    }
                }

                let sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
                let BACKSTOP_MS = 20000 //防懸置上限(真實計時器; 只防懸置, 不表達規格): 正常者一秒內即返回, 整機滿載時可達數秒
                for (let fn of ['insert', 'insertBulk']) {
                    for (let ok of [true, false]) {
                        for (let [what, setup, nKeep] of [
                            ['', () => {}, 0],
                            ['且以afterCommit登記費時之函數', (tx) => tx.afterCommit(() => sleep(300)), 0],
                            ['且使用端於該連線自掛error接收函數', (tx) => tx.connection.on('error', () => {}), 1],
                        ]) {
                            it(`${fn}多筆${ok ? '成功' : '失敗'}而關閉連線失敗(hook於該連線留有未finalize之陳述式${what}): 照常返回原結果而不停住, 診斷輸出恰一則, 沒有未捕捉例外, 只留使用端自掛之接收函數`, async function() {
                                let logs = []
                                let funLog = (lb, safe, detail) => {
                                    logs.push([lb, safe, String(detail && detail.message).split(':')[0]])
                                }
                                let w = mk('tcuq', { funLog })
                                let ins = await w.init()
                                let conn = null
                                let stm = null
                                let pm = null
                                let timer = null
                                let late = new Promise((resolve) => {
                                    for (let key of ['beforeCreate', 'beforeBulkCreate']) {
                                        ins.mds.tcuq.addHook(key, (v, o) => new Promise((_resolve) => {
                                            if (conn !== null) {
                                                return _resolve() //逐筆者只於首筆留下
                                            }
                                            conn = o.transaction.connection
                                            setup(o.transaction)
                                            stm = conn.prepare('SELECT 1', () => {
                                                timer = setTimeout(() => resolve({ err: 'timeout' }), BACKSTOP_MS)
                                                _resolve()
                                            })
                                        }))
                                    }
                                })
                                //未捕捉例外由mocha判為失敗, 此處另行收集以列出其文字
                                let uns = []
                                let onUn = (err) => {
                                    uns.push(err.message)
                                }
                                let olds = process.listeners('uncaughtException')
                                process.removeAllListeners('uncaughtException')
                                process.on('uncaughtException', onUn)
                                try {
                                    pm = settle(w[fn]([row('1'), row('2', ok ? '2@x' : '1@x')], { instance: ins }))
                                    let r = await Promise.race([late, pm])
                                    assert.deepEqual(uns, [])
                                    if (ok) {
                                        assert.deepEqual(r.v, { n: 2, nInserted: 2, ok: 1 }, String(r.err))
                                    }
                                    else {
                                        assert.ok(r.err instanceof Sequelize.UniqueConstraintError, String(r.err))
                                    }
                                    assert.deepEqual(logs, [['sequelize close failed', { mode: fn, errType: 'Error', errCode: 'SQLITE_BUSY' }, 'SQLITE_BUSY']])
                                    assert.deepEqual([nErr(), nChange()], ok ? [0, 1] : [1, 0])
                                    assert.equal(conn.listenerCount('error'), nKeep)
                                    assert.deepEqual(await ids(), ok ? ['1', '2'] : [])
                                }
                                finally {
                                    clearTimeout(timer)
                                    process.removeListener('uncaughtException', onUn)
                                    olds.forEach((v) => process.on('uncaughtException', v))
                                    await Promise.race([pm, new Promise((resolve) => {
                                        timer = setTimeout(resolve, BACKSTOP_MS)
                                    })]) //該次呼叫落定後才關閉連線: 其間即關閉者, 兩次關閉之先後不定而可能停住, 蓋掉原斷言之錯誤
                                    clearTimeout(timer)
                                    await new Promise((resolve) => stm.finalize(resolve))
                                    await new Promise((resolve) => conn.close(resolve)) //陳述式已finalize, 此次方真正關閉
                                    await ins.close()
                                }
                            })
                        }
                    }
                }

                it('記憶體資料庫之連線為整個實例所共用: insert、insertBulk不論成敗皆不關閉, 資料仍在', async function() {
                    let sq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
                    try {
                        let md = sq.define('tcuq', { id: { type: Sequelize.STRING, primaryKey: true }, email: { type: Sequelize.STRING, unique: true }, name: Sequelize.STRING }, { tableName: 'tcuq', timestamps: false })
                        await md.sync()
                        let cs = { instance: { mds: { tcuq: md }, err: null } }
                        assert.deepEqual(await wI.insert([row('1'), row('2')], cs), { n: 2, nInserted: 2, ok: 1 })
                        assert.deepEqual(await wI.insertBulk([row('3'), row('4')], cs), { n: 2, nInserted: 2, ok: 1 })
                        assert.equal((await settle(wI.insert([row('5'), row('6', '1@x')], cs))).rejected, true)
                        assert.equal((await settle(wI.insertBulk([row('5'), row('1')], cs))).rejected, true)
                        assert.deepEqual(await ids(md), ['1', '2', '3', '4'])
                    }
                    finally {
                        await sq.close()
                    }
                })

            }

            if (isSqlite) {
                it('送出之敘述: 單筆不包交易; 多筆為單一交易, 只有撞約束者才查主鍵', async function() {
                    let stmts = []
                    let funLog = (lb, safe) => {
                        if (lb === 'sql') {
                            stmts.push(safe.stmt)
                        }
                    }
                    let w = mk('tcuq', { logging: true, funLog })
                    await w.insert(row('2'))
                    assert.deepEqual(stmts, ['INSERT'])
                    stmts.length = 0
                    await w.insert([row('1'), row('2'), row('3')])
                    assert.deepEqual(stmts, ['BEGIN', 'INSERT', 'INSERT', 'SELECT', 'INSERT', 'COMMIT'])
                })
            }

            it('兩個獨立物件以相反順序同時insert同一批主鍵: 皆resolve, nInserted合計為主鍵數, 各主鍵恰一列', async function() {
                //useStable為true時同行程之各物件共用同一佇列而不會交錯, 故以false使兩者真正並行(各物件只有一個進行中之呼叫)
                let a = mk('tcuq', { useStable: false })
                let b = mk('tcuq', { useStable: false })
                for (let k = 0; k < 3; k++) {
                    let ks = Array.from({ length: 20 }, (_, i) => `r${k}-${String(i).padStart(2, '0')}`)
                    let rs = await Promise.all([settle(a.insert(ks.map((v) => row(v)))), settle(b.insert([...ks].reverse().map((v) => row(v))))])
                    assert.ok(rs.every((r) => !r.rejected), rs.map((r) => String(r.err)).join('|'))
                    assert.equal(rs[0].v.nInserted + rs[1].v.nInserted, 20)
                    assert.equal((await ids()).filter((v) => v.startsWith(`r${k}-`)).length, 20)
                }
            })

            for (let fn of ['insert', 'insertBulk']) {
                it(`${fn}: 提交已生效而回覆遺失: reject而各列已寫(已知限制); 以相同主鍵重試不會重複`, async function() {
                    let r = await withStub(Sequelize.Transaction.prototype, 'commit', (old) => async function() {
                        await old.call(this)
                        throw new Error('reply lost')
                    }, () => settle(wU[fn]([row('1'), row('2')])))
                    assert.equal(r.err && r.err.message, 'reply lost')
                    assert.deepEqual(await ids(), ['1', '2'])
                    assert.deepEqual(await wU.insert([row('1'), row('2')]), { n: 2, nInserted: 0, ok: 1 })
                })
            }

            it('回復失敗: 仍以原錯誤reject', async function() {
                let boom = new Error('create failed')
                let r = null
                await captureConsole(() => withStub(mdU, 'create', () => async function() {
                    throw boom
                }, () => withStub(Sequelize.Transaction.prototype, 'rollback', (old) => async function() {
                    await old.call(this)
                    throw new Error('rollback failed')
                }, async () => {
                    r = await settle(wI.insert([row('1'), row('2')], { instance: insU }))
                })))
                assert.equal(r.err, boom)
                assert.deepEqual(await ids(), [])
            })

            if (isSqlite) {
                for (let fn of ['insert', 'insertBulk']) {
                    it(`${fn}: 他連線持有讀取鎖使提交失敗: reject且一筆不寫; 鎖放開後同一實例與他連線皆可寫入(連線已關閉)`, async function() {
                        this.timeout(120000)
                        let rd = mk('tcuq', { useStable: false })
                        let insR = await rd.init()
                        let tR = await rd.genTransaction()
                        try {
                            await rd.select({}, { instance: insR, transaction: tR }) //交易內讀取後, 讀取鎖持續至交易結束
                            let r = null
                            await captureConsole(async () => {
                                r = await settle(wI[fn]([row('1'), row('2')], { instance: insU }))
                            })
                            assert.ok(r.err && r.err.message.indexOf('SQLITE_BUSY') >= 0, String(r.err))
                            assert.deepEqual(Object.keys(mdU.sequelize.connectionManager.connections), ['default'], '該交易之連線須自連線表移除, 只留實例之共用連線')
                            await tR.commit()
                            assert.deepEqual(await ids(), [])
                            assert.deepEqual(await wI.insert(row('3'), { instance: insU }), { n: 1, nInserted: 1, ok: 1 })
                            assert.deepEqual(await rd.insert(row('4'), { instance: insR }), { n: 1, nInserted: 1, ok: 1 })
                        }
                        finally {
                            if (!tR.finished) {
                                await tR.rollback()
                            }
                            await insR.close()
                        }
                    })
                }
            }

            if (!isSqlite) {

                for (let [fn, key] of [['insert', 'create'], ['insertBulk', 'bulkCreate']]) {

                    it(`${fn}: 首次遇死結(1205): 整批重做後成功, 無重複列`, async function() {
                        let n = 0
                        let r = await withStub(mdU, key, (old) => async function(...a) {
                            n++
                            if (n === 1) {
                                throw mkDeadlock()
                            }
                            return old.apply(this, a)
                        }, () => wI[fn]([row('1'), row('2')], { instance: insU }))
                        assert.deepEqual(r, { n: 2, nInserted: 2, ok: 1 })
                        assert.deepEqual(await ids(), ['1', '2'])
                    })

                    it(`${fn}: 每次皆死結: 共3次後reject而無新列; 呼叫端給交易者只1次; 其他錯誤只1次`, async function() {
                        let n = 0
                        let run = (mkErr, cs) => withStub(mdU, key, () => async function() {
                            n++
                            throw mkErr()
                        }, () => settle(wI[fn]([row('1'), row('2')], { instance: insU, ...cs })))
                        let r = await run(mkDeadlock, {})
                        assert.equal(r.err && r.err.parent.number, 1205)
                        assert.equal(n, 3)
                        n = 0
                        let t = await wI.genTransaction()
                        r = await run(mkDeadlock, { transaction: t })
                        await t.rollback()
                        assert.equal(r.err && r.err.parent.number, 1205)
                        assert.equal(n, 1)
                        n = 0
                        r = await run(() => new Error('other'), {})
                        assert.equal(r.err && r.err.message, 'other')
                        assert.equal(n, 1)
                        assert.deepEqual(await ids(), [])
                    })

                }

                it('真死結: 他連線之交易先寫k2, insert([k1, k2])等候中他連線再寫k1並提交: insert被選為犧牲者後重做, 兩者皆已存在而略過', async function() {
                    let w = mk('tcuq', { useStable: false })
                    let t = await wI.genTransaction()
                    let sq = mdU.sequelize
                    let pm = null
                    //SET與造成死結之語句同一批次: sequelize之語句經sp_executesql, SET之值於該批次返回時即還原
                    let k1 = row('k1', 'k1-other')
                    let sql = `SET DEADLOCK_PRIORITY HIGH; INSERT INTO [tcuq] ([id], [email], [name]) VALUES (N'${k1.id}', N'${k1.email}', N'${k1.name}')`
                    try {
                        await mdU.create(row('k2'), { transaction: t })
                        await captureConsole(async () => {
                            pm = settle(w.insert([row('k1'), row('k2')]))
                            //insert先結束者(如語句到期)即以其結果失敗, 不等到案之時限
                            await Promise.race([hooks.waitBlocked(), pm.then((r) => {
                                throw new Error(`insert settled before it was blocked: ${r.err || JSON.stringify(r.v)}`)
                            })])
                            await sq.query(sql, { transaction: t })
                            await t.commit()
                            await pm
                        })
                    }
                    finally {
                        if (!t.finished) {
                            await settle(t.rollback()) //回復失敗不得取代原錯誤
                        }
                    }
                    let r = await pm
                    assert.deepEqual(r.v, { n: 2, nInserted: 0, ok: 1 }, String(r.err))
                    assert.deepEqual(await ids(), ['k1', 'k2'])
                    assert.equal((await rowOf('k1')).email, 'k1-other')
                })

            }

        })


        describe('逐筆err帶資料庫所給之原因(R7)', function() {

            it('save之新增與更新撞email: 該筆ok為0且err為資料庫之訊息; 同批其他筆照常寫入; error事件之文字相同', async function() {
                await wU.insert([row('1', 'a'), row('2', 'b')])
                evs = []
                let rs = await wU.save([row('3', 'a'), row('4', 'd'), { id: '2', email: 'a' }])
                assert.deepEqual(rs.map((v) => [v.n, v.nInserted, v.nModified, v.ok]), [[1, 0, 0, 0], [1, 1, 0, 1], [1, 0, 0, 0]])
                for (let k of [0, 2]) {
                    if (isSqlite) {
                        assert.equal(rs[k].err, 'SQLITE_CONSTRAINT: UNIQUE constraint failed: tcuq.email')
                    }
                    else {
                        assert.ok(/UQ__tcuq/.test(rs[k].err), rs[k].err)
                        assert.ok(!/in 3 tries|Validation error/.test(rs[k].err), rs[k].err)
                    }
                }
                assert.deepEqual(evs.filter((v) => v.ev === 'error').map((v) => v.err), [rs[0].err, rs[2].err])
                assert.deepEqual(await ids(), ['1', '2', '4'])
                assert.equal((await rowOf('2')).email, 'b')
            })

            if (isSqlite) {
                it('model自訂unique.msg: 新增與更新之err皆為該文字', async function() {
                    let w = mk('tcmsg')
                    await w.createStorage()
                    await w.delAll()
                    await w.insert([row('1', 'a'), row('2', 'b')])
                    let rs = await w.save([row('3', 'a'), { id: '2', email: 'a' }])
                    assert.deepEqual(rs.map((v) => [v.ok, v.err]), [[0, 'email taken'], [0, 'email taken']])
                })
            }

            describe('hook拋出任意值', function() {

                let w = null
                let ins = null
                before(async function() {
                    w = mk('tchk')
                    await w.createStorage()
                    ins = await w.init()
                })
                after(async function() {
                    await ins.close()
                })
                afterEach(function() {
                    delete globalThis.__constraintThrow
                    delete globalThis.__constraintThrowNull
                })

                for (let fn of ['insert', 'insertBulk']) {
                    it(`${fn}多筆而hook於寫入之後拋出null: 仍為整批reject(不得以錯誤值是否為null判定成敗), 一筆不寫, error事件恰一次`, async function() {
                        await clear(ins.mds.tchk)
                        globalThis.__constraintThrowNull = true
                        let r = await settle(w[fn]([row('1'), row('2')], { instance: ins }))
                        assert.equal(r.rejected, true, JSON.stringify(r.v))
                        assert.equal(r.err, null)
                        assert.deepEqual(evs, [{ ev: 'error', mode: fn, err: 'unknown error' }])
                        assert.deepEqual(await ids(ins.mds.tchk), [])
                    })
                }

                let uq = (parent) => () => new Sequelize.UniqueConstraintError({ message: 'Validation error', parent })
                //[名稱, 產生拋出值之函數, 逐筆之err, 整批之error事件文字(未列者同逐筆之err)]
                //整批者: UniqueConstraintError為其message; 已撤銷之Proxy讀不到內容, 遮罩出口交出Error('***')(R17)
                let cases = [
                    ['new Error(\'x\')', () => new Error('x'), 'x'],
                    ['字串', () => 'x', 'x'],
                    ['new Error(\'\')', () => new Error(''), 'unknown error'],
                    ['null', () => null, 'unknown error'],
                    ['undefined', () => undefined, 'unknown error'],
                    ['{ message: 1 }', () => ({ message: 1 }), '1'],
                    ['Object.create(null)', () => Object.create(null), '{}'],
                    ['已撤銷之Proxy', mkRevoked, 'unknown error', '***'],
                    ['UniqueConstraintError而無parent', uq(undefined), 'Validation error'],
                    ['UniqueConstraintError之parent無訊息', uq(new Error('')), 'Validation error'],
                    ['UniqueConstraintError之parent有訊息', uq(new Error('cause')), 'cause', 'Validation error'],
                ]
                for (let [name, mkErr, msg, msgBatch = msg] of cases) {
                    it(`${name}: save、del該筆ok為0而err為[${msg}]; insert整批reject且error事件恰一次, 文字為[${msgBatch}]`, async function() {
                        globalThis.__constraintThrow = mkErr
                        let rs = await settle(w.save([row('1')], { instance: ins }))
                        assert.deepEqual(rs.v, [{ n: 1, nInserted: 0, nModified: 0, ok: 0, err: msg }], '不得成為整批reject')
                        let rd = await settle(w.del([row('1')], { instance: ins }))
                        assert.deepEqual(rd.v, [{ n: 1, nDeleted: 0, ok: 0, err: msg }])
                        assert.deepEqual(evs.filter((v) => v.ev === 'error'), [{ ev: 'error', mode: 'save', err: msg }, { ev: 'error', mode: 'del', err: msg }])
                        evs = []
                        let ri = await settle(w.insert(row('1'), { instance: ins }))
                        assert.equal(ri.rejected, true)
                        assert.deepEqual(evs, [{ ev: 'error', mode: 'insert', err: msgBatch }])
                    })
                }

            })

        })


        describe('change事件之結果為複本(R35)', function() {

            it('訂閱函數改寫結果: 五個寫入函數與save逐筆插入所發者, 呼叫端所得之回傳值不變', async function() {
                let w = mk('tcuq')
                let hits = []
                w.on('change', (mode, data, res) => {
                    hits.push([mode, data === null ? null : [].concat(data).map((v) => v.id)])
                    for (let r of Array.isArray(res) ? res : [res]) {
                        r.n = 99
                    }
                })
                assert.deepEqual(await w.insert(row('1')), { n: 1, nInserted: 1, ok: 1 })
                assert.deepEqual(await w.insertBulk(row('2')), { n: 1, nInserted: 1, ok: 1 })
                assert.deepEqual(await w.save([row('3'), { id: '1', name: 'z' }]), [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }, { n: 1, nInserted: 0, nModified: 1, ok: 1 }])
                assert.deepEqual(await w.del({ id: '1' }), [{ n: 1, nDeleted: 1, ok: 1 }])
                assert.deepEqual(await w.delAll(), { n: 2, nDeleted: 2, ok: 1 })
                assert.deepEqual(hits, [['insert', ['1']], ['insertBulk', ['2']], ['insert', ['3']], ['save', ['3', '1']], ['del', ['1']], ['delAll', null]])
            })

            it('無訂閱函數: 不發出(亦不複製)', async function() {
                let w = wo(getOpt({ cl: 'tcuq', fdModels: fd }))
                let emits = []
                await withStub(w, 'emit', (old) => function(...a) {
                    emits.push(a[0])
                    return old.apply(this, a)
                }, () => w.insert(row('1')))
                assert.deepEqual(emits, [])
            })

        })


        describe('關閉連線失敗不改寫結果(R34)', function() {

            //withCloseFail, 關閉實際完成後拋錯
            let withCloseFail = (fn) => withStub(Sequelize.prototype, 'close', (old) => async function(...a) {
                await old.apply(this, a)
                throw Object.assign(new Error('close failed'), { code: 'ECONNRESET' })
            }, fn)

            let mkLog = () => {
                let logs = []
                let funLog = (lb, safe, detail) => {
                    logs.push([lb, safe, detail && detail.message])
                }
                let w = mk('tcuq', { funLog })
                return { w, logs }
            }
            let closeLog = (mode) => ['sequelize close failed', { mode, errType: 'Error', errCode: 'ECONNRESET' }, 'close failed']

            let ops = {
                insert: [(w) => w.insert(row('5')), { n: 1, nInserted: 1, ok: 1 }],
                insertBulk: [(w) => w.insertBulk([row('5'), row('6')]), { n: 2, nInserted: 2, ok: 1 }],
                save: [(w) => w.save({ id: '1', name: 'z' }), [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }]],
                del: [(w) => w.del({ id: '1' }), [{ n: 1, nDeleted: 1, ok: 1 }]],
                delAll: [(w) => w.delAll({ id: '1' }), { n: 1, nDeleted: 1, ok: 1 }],
            }
            for (let mode of Object.keys(ops)) {

                it(`${mode}: 操作成功者照常resolve並發change; 診斷輸出恰一則; 不發error事件; 其後之呼叫照常`, async function() {
                    await wU.insert(row('1'))
                    evs = []
                    let { w, logs } = mkLog()
                    let [fn, exp] = ops[mode]
                    let r = await withCloseFail(() => settle(fn(w)))
                    assert.deepEqual(r.v, exp, String(r.err))
                    assert.deepEqual(logs, [closeLog(mode)])
                    assert.deepEqual([nErr(), nChange()], [0, 1])
                    let g = await settle(w.genTransaction())
                    assert.equal(g.err && g.err.message, 'invalid sequelize', '已視為無實例')
                    assert.equal((await w.select()).length, (await ids()).length)
                })

                it(`${mode}: 操作本身失敗者以原錯誤reject, error事件恰一次`, async function() {
                    let { w, logs } = mkLog()
                    let boom = new Error('op failed')
                    let r = await withStub(Sequelize.prototype, 'query', () => async function() {
                        throw boom
                    }, () => withStub(Sequelize.prototype, 'transaction', () => async function() {
                        throw boom
                    }, () => withCloseFail(() => settle(ops[mode][0](w)))))
                    if (mode === 'save' || mode === 'del') {
                        assert.deepEqual(r.v.map((v) => [v.ok, v.err]), [[0, 'op failed']]) //逐筆函數: 該筆失敗
                    }
                    else {
                        assert.equal(r.err, boom)
                    }
                    assert.deepEqual(logs, [closeLog(mode)])
                    assert.deepEqual(evs.filter((v) => v.ev === 'error'), [{ ev: 'error', mode, err: 'op failed' }])
                })

            }

            it('createStorage: 建表成功者resolve; model載入失敗者仍為其原訊息', async function() {
                let { w, logs } = mkLog()
                assert.equal(await withCloseFail(() => w.createStorage()), 'created')
                assert.deepEqual(logs, [closeLog('createStorage')])
                let r = await withCloseFail(() => settle(mk('tcnone', { funLog: () => {} }).createStorage()))
                assert.ok(String(r.err).indexOf('can not import model: tcnone') === 0, String(r.err))
            })

            it('select、selectByPk與呼叫端自行關閉實例: 關閉失敗仍為reject', async function() {
                let { w } = mkLog()
                for (let fn of [() => w.select(), () => w.selectByPk('1')]) {
                    let r = await withCloseFail(() => settle(fn()))
                    assert.equal(r.err && r.err.message, 'close failed')
                }
                let ins = await w.init()
                let r = await withCloseFail(() => settle(ins.close()))
                assert.equal(r.err && r.err.message, 'close failed')
            })

        })


        describe('save之更新只寫自有欄位(R25)', function() {

            class Rec {
                constructor(o) {
                    Object.assign(this, o)
                }
            }
            Object.assign(Rec.prototype, { name: 'inherited' })

            it('類別實例更新既有列: 原型上之name不比對亦不寫入; 自有欄位有變時只寫自有欄位', async function() {
                await wU.insert(row('1', 'a', 'keep'))
                assert.deepEqual(await wU.save(new Rec({ id: '1', email: 'a' })), [{ n: 1, nInserted: 0, nModified: 0, ok: 1 }])
                assert.deepEqual(await rowOf('1'), row('1', 'a', 'keep'))
                assert.deepEqual(await wU.save(new Rec({ id: '1', email: 'b' })), [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }])
                assert.deepEqual(await rowOf('1'), row('1', 'b', 'keep'))
            })

        })


        describe('option.autoInsert(非布林值視為未給)', function() {

            let mkRow = () => row('1')
            let ins1 = [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }]
            let ins0 = [{ n: 0, nInserted: 0, nModified: 0, ok: 1 }]
            for (let [name, option, exp] of [
                ['未給', {}, ins1],
                ['undefined', { autoInsert: undefined }, ins1],
                ['true', { autoInsert: true }, ins1],
                ['false', { autoInsert: false }, ins0],
                ['null', { autoInsert: null }, ins1],
                ['0', { autoInsert: 0 }, ins1],
                ['空字串', { autoInsert: '' }, ins1],
                ['字串false', { autoInsert: 'false' }, ins1],
                ['1', { autoInsert: 1 }, ins1],
                ['{}', { autoInsert: {} }, ins1],
            ]) {
                it(`${name}: ${exp === ins1 ? '新增' : '不新增'}`, async function() {
                    assert.deepEqual(await wU.save(mkRow(), option), exp)
                    assert.equal((await ids()).length, exp[0].nInserted)
                })
            }

        })

    })

}
