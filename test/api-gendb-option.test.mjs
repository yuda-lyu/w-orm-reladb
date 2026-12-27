import fs from 'fs'
import path from 'path'
import assert from 'assert'
import Sequelize from 'sequelize'
import wo from '../src/WOrmReladb.mjs'


//第1204項(rd1204)RD5: genModelsByDB之option優先序與失敗通道(僅以sqlite驗證, 不動docker容器)
//規格句(README、JSDoc: option.db為資料庫名稱、option.fdModels為models儲存資料夾; w-auto-sequelize 1.0.118之失敗一律reject):
//  S1 option.db(非空字串)優先於建構時opt.db; 未給(undefined、null)者沿用建構時opt.db; 給了而無效者同步拋錯(R40規則9, 各種無效值見unit-gendb-loc)
//  S2 option.fdModels(非空字串)優先於建構時opt.fdModels, models檔寫在option指向之資料夾; 未給者沿用建構時opt.fdModels; 給了而無效者同步拋錯, 兩處皆不寫
//  S3 未文件化之option.database、option.directory不生效(由db、fdModels決定; 與舊版同)
//  S4 option凍結(Object.freeze)仍可使用(不改動呼叫端之option)
//  S5 失敗一律reject(不同步拋出; 非法參數、不可作為檔名之表名整批拒收且不寫任何models檔、不回顯表名), 與R17-7f之更正一致
//  S6 option不可讀者仍同步throw固定詞彙(R23; 容器之展開)


let dir = './test/_tmp/api-gendb-option'
let storage = `${dir}/gen.sqlite`
let storageBad = `${dir}/bad-table.sqlite`
let CTOR_DB = 'ctorDb'
let CALL_DB = 'callDb'
let fdCtor = `${dir}/out-ctor`
let fdCall = `${dir}/out-call`


let getOpt = (ex = {}) => {
    return {
        url: 'sqlite://tuser:S3cretPw@:',
        db: CTOR_DB,
        cl: 'users',
        fdModels: fdCtor,
        storage,
        ...ex,
    }
}


let getCall = (ex = {}) => {
    return {
        dialect: 'sqlite',
        storage,
        username: 'calluser',
        password: 'CallPw9',
        ...ex,
    }
}


//spyDb, 記錄genModelsByDB期間所有sequelize實例連線之資料庫名稱(config.database)
async function spyDb(fn) {
    let old = Sequelize.prototype.query
    let seen = new Set()
    Sequelize.prototype.query = function(sql, ...rest) {
        seen.add(this.config.database)
        return old.call(this, sql, ...rest)
    }
    try {
        let res = await fn()
        return { res, dbs: [...seen] }
    }
    finally {
        Sequelize.prototype.query = old
    }
}


let hasUsers = (fd) => fs.existsSync(`${fd}/users.js`)


let rmFd = (fd) => {
    fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
}


describe('api-gendb-option', function() {

    before(async function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        fs.mkdirSync(dir, { recursive: true })
        //建立含users表之sqlite(models取專案之./models/users.js)
        await wo({ ...getOpt(), fdModels: './models' }).createStorage()

        //含不可作為檔名之表名(a/b)之sqlite
        let sq = new Sequelize({ dialect: 'sqlite', storage: path.resolve(storageBad), logging: false })
        await sq.query('CREATE TABLE "ok_t" (id INTEGER PRIMARY KEY)')
        await sq.query('CREATE TABLE "a/b" (id INTEGER PRIMARY KEY)')
        await sq.close()
    })

    beforeEach(function() {
        rmFd(fdCtor)
        rmFd(fdCall)
    })

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        try {
            fs.rmdirSync('./test/_tmp') //僅在空資料夾時移除
        }
        catch (err) {}
    })


    describe('S1 資料庫名稱 option.db 優先於建構時 opt.db', function() {

        it('只給建構時opt.db: 連線用建構時之名稱(基準, 與舊版同)', async function() {
            let { dbs } = await spyDb(() => wo(getOpt()).genModelsByDB(getCall()))
            assert.deepStrictEqual(dbs, [CTOR_DB])
        })

        it('option.db給字串: 連線用option.db, 不是建構時之名稱', async function() {
            let { dbs } = await spyDb(() => wo(getOpt()).genModelsByDB(getCall({ db: CALL_DB })))
            assert.deepStrictEqual(dbs, [CALL_DB])
        })

        it('option.db為undefined或null: 沿用建構時opt.db; 給了而無效: 同步拋錯, 不連線', async function() {
            for (let v of [undefined, null]) {
                let { dbs } = await spyDb(() => wo(getOpt()).genModelsByDB(getCall({ db: v })))
                assert.deepStrictEqual(dbs, [CTOR_DB], String(v))
            }
            for (let bad of ['', 0, 123, true, false, {}, [], () => 'x']) {
                let { dbs } = await spyDb(() => {
                    assert.throws(() => wo(getOpt()).genModelsByDB(getCall({ db: bad })), /^Error: invalid option\.db: must be a non-empty string$/)
                })
                assert.deepStrictEqual(dbs, [], `option.db=${typeof bad}`)
            }
        })

    })


    describe('S2 儲存資料夾 option.fdModels 優先於建構時 opt.fdModels', function() {

        it('只給建構時opt.fdModels: models檔寫在建構時之資料夾(基準, 與舊版同)', async function() {
            await wo(getOpt()).genModelsByDB(getCall())
            assert.ok(hasUsers(fdCtor), '應寫在建構時之資料夾')
            assert.ok(!hasUsers(fdCall))
        })

        it('option.fdModels給字串: 寫在option指向之資料夾, 建構時之資料夾不寫', async function() {
            await wo(getOpt()).genModelsByDB(getCall({ fdModels: fdCall }))
            assert.ok(hasUsers(fdCall), '應寫在option指向之資料夾')
            assert.ok(!hasUsers(fdCtor), '建構時之資料夾不應被寫入')
        })

        it('option.fdModels為undefined或null: 沿用建構時opt.fdModels; 給了而無效: 同步拋錯, 不建立建構時之資料夾', async function() {
            for (let v of [undefined, null]) {
                rmFd(fdCtor)
                await wo(getOpt()).genModelsByDB(getCall({ fdModels: v }))
                assert.ok(hasUsers(fdCtor), `option.fdModels=${v}: 應寫在建構時之資料夾`)
            }
            rmFd(fdCtor)
            for (let bad of ['', 0, 123, true, false, {}, [], () => 'x']) {
                assert.throws(() => wo(getOpt()).genModelsByDB(getCall({ fdModels: bad })), /^Error: invalid option\.fdModels: must be a non-empty string$/)
                assert.ok(!fs.existsSync(fdCtor), `option.fdModels=${typeof bad}`)
            }
        })

        it('option.db與option.fdModels同時給: 兩者皆以option為準', async function() {
            let { dbs } = await spyDb(() => wo(getOpt()).genModelsByDB(getCall({ db: CALL_DB, fdModels: fdCall })))
            assert.deepStrictEqual(dbs, [CALL_DB])
            assert.ok(hasUsers(fdCall))
            assert.ok(!hasUsers(fdCtor))
        })

    })


    describe('S3 未文件化之 option.database、option.directory 不生效', function() {

        it('option.database、option.directory被db與fdModels決定之值覆蓋(與舊版同)', async function() {
            let { dbs } = await spyDb(() => wo(getOpt()).genModelsByDB(getCall({ database: 'ignoredDb', directory: fdCall })))
            assert.deepStrictEqual(dbs, [CTOR_DB])
            assert.ok(hasUsers(fdCtor))
            assert.ok(!hasUsers(fdCall))
        })

    })


    describe('S4 option凍結仍可使用且不被改動', function() {

        it('Object.freeze(option)後呼叫成功, option之鍵值不變', async function() {
            let o = Object.freeze(getCall({ db: CALL_DB, fdModels: fdCall }))
            let before = JSON.stringify(o)
            let { dbs } = await spyDb(() => wo(getOpt()).genModelsByDB(o))
            assert.deepStrictEqual(dbs, [CALL_DB])
            assert.ok(hasUsers(fdCall))
            assert.strictEqual(JSON.stringify(o), before)
            assert.deepStrictEqual(Object.keys(o), Object.keys(JSON.parse(before)))
        })

    })


    describe('S5 失敗一律reject(與R17-7f更正一致)', function() {

        it('非法參數(port不是整數、dialect不在清單)reject固定詞彙, 不同步拋出', async function() {
            let w = wo(getOpt())
            //決定儲存位置之db、fdModels、storage無效者為同步拋出(R40規則9), 故不含該案
            for (let ex of [{ port: 'abc' }, { dialect: 'nosuch' }]) {
                let pm = null
                assert.doesNotThrow(() => {
                    pm = w.genModelsByDB(getCall(ex))
                }, `${JSON.stringify(Object.keys(ex))}不應同步拋出`)
                let got = null
                try {
                    await pm
                }
                catch (err) {
                    got = err
                }
                assert.ok(got !== null, `${JSON.stringify(Object.keys(ex))}應reject`)
            }
        })

        it('表名不可作為檔名(a/b): 整批reject固定詞彙(以筆數與序號定位, 不回顯表名), 不寫任何models檔', async function() {
            let got = null
            try {
                await wo(getOpt()).genModelsByDB(getCall({ storage: storageBad }))
            }
            catch (err) {
                got = err
            }
            assert.ok(got !== null, '應reject')
            let msg = typeof got === 'string' ? got : String(got && got.message)
            assert.ok(/^invalid table name: not usable as a file name \(1 of 2 tables, first at index [01]\), no model file written$/.test(msg), msg)
            assert.ok(msg.indexOf('a/b') < 0 && msg.indexOf('ok_t') < 0, '不得回顯表名')
            assert.ok(!fs.existsSync(`${fdCtor}/ok_t.js`) && !fs.existsSync(`${fdCtor}/a`), '不應寫任何models檔')
            assert.ok(!fs.existsSync(fdCtor) || fs.readdirSync(fdCtor).length === 0, '不應建立非空之輸出資料夾')
        })

    })


    describe('S6 option不可讀者同步throw固定詞彙(R23)', function() {

        it('已撤銷之Proxy: 同步throw invalid option: must be a readable value, 不連線', function() {
            let { proxy, revoke } = Proxy.revocable({}, {})
            revoke()
            let w = wo(getOpt())
            let msg = ''
            try {
                w.genModelsByDB(proxy)
            }
            catch (err) {
                msg = String(err && err.message)
            }
            assert.strictEqual(msg, 'invalid option: must be a readable value')
        })

    })

})
