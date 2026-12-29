import fs from 'fs'
import path from 'path'
import util from 'util'
import Module from 'module'
import assert from 'assert/strict'
import Sequelize from 'sequelize'
import wo from '../src/WOrmReladb.mjs'


//opt.url之帳號與密碼以百分比編碼書寫(rulebook R36), 不連伺服器; 登入真實伺服器者見api-urlcred-real.mjs(由api-mssql.test.mjs引入), 不合格者之訊息見unit-urlerr.test.mjs
//規格句:
//  S1 用到帳密者(sqlite僅加密時)各以decodeURIComponent解碼後交給sequelize: 每種特殊字元各驗帳號與密碼; 主機與埠不解碼; 解碼恰一次
//  S2 未編碼而可直接書寫之字元(非ASCII、引號、+等, 不含@ : %)之值不變
//  S3 sqlite加密: PRAGMA key之值為解碼後之帳號:密碼, 建表、寫入與讀回照常
//  S4 密碼之編碼前與解碼後兩種形式皆不得出現於reject之值、error事件、逐筆err與診斷輸出; 帳號之兩種形式不得出現於診斷輸出; 兩種形式依索引成對而帳號:密碼與其base64亦遮; genModelsByDB承接建構時之帳密者亦同
//  S5 genModelsByDB之option.username、option.password為直接給值, 不解碼
//  S6 未加密之sqlite不使用帳密, 其值不解碼(含無法解碼者照常建構)
//  S7 加密之sqlite於設定密鑰失敗: 訊息不變, 該次所建之連線已關閉(檔案刪得掉); 關閉失敗只輸出一則診斷而不取代原錯誤; 只關閉該次所建之實例, 故不論由哪個函數引起,
//     先前以init()取得之實例與其進行中之交易仍可使用與關閉, 同時進行之其他呼叫亦不受影響; 其後整理model時拋錯者, 連線亦已關閉
//  S8 加密之sqlite於設定密鑰以外之初始化失敗: 資料庫檔開不了者以驅動之錯誤reject而不停住(R19); model檔不存在者以本套件之固定訊息reject, 自行開啟之連線已關閉(檔案刪得掉)
//本機未安裝@journeyapps/sqlcipher(加密用)與pg: 前者以sqlite3代替(不認得PRAGMA key而略過, 檔案不加密), 後者以空殼模組代替(Module._resolveFilename)


let FD = './test/_tmp/unit-urlcred'
let PG = path.resolve(FD, 'pgStub.cjs')
let CHARS = ['@', ':', '/', '?', '#', '%', '+', ' ', '中文', '\'', '%40', '://']
let enc = encodeURIComponent
let settle = (pm) => pm.then((v) => ({ v })).catch((err) => ({ err, rejected: true }))
let text = (v) => util.inspect(v, { depth: 8, showHidden: true })


//withDrivers, 以替身提供未安裝之驅動; 每次查詢先以(sql, sequelize實例)呼叫onSql(可回傳Promise, 待其完成), 回傳錯誤者以之reject, 回傳'skip'者不送出而視為成功(不開啟連線); 結束後還原
let withDrivers = async (fn, onSql = () => null) => {
    let oldRes = Module._resolveFilename
    let oldQuery = Sequelize.prototype.query
    let sqlite3Path = Module.createRequire(path.resolve('package.json')).resolve('sqlite3')
    Module._resolveFilename = function(request, ...rest) {
        if (request === 'pg') {
            return PG
        }
        return request === '@journeyapps/sqlcipher' ? sqlite3Path : oldRes.call(this, request, ...rest)
    }
    Sequelize.prototype.query = async function(sql, ...rest) {
        let r = await onSql(typeof sql === 'string' ? sql : sql.query, this)
        if (r === 'skip') {
            return [[], 0]
        }
        if (r) {
            throw r
        }
        return oldQuery.call(this, sql, ...rest)
    }
    try {
        return await fn()
    }
    finally {
        Module._resolveFilename = oldRes
        Sequelize.prototype.query = oldQuery
    }
}


//atCtor, 執行fn期間, 於sequelize建構之初以(config, options)呼叫onInit, 其拋錯即為建構失敗(早於載入驅動, 故不需任何驅動); 結束後還原
//不以Sequelize.addHook('beforeInit', …)為之: 其runHooks為async, 所拋者成為未處理之拒絕而建構照常進行
let atCtor = async (onInit, fn) => {
    let oldRun = Sequelize.runHooks
    Sequelize.runHooks = (type, ...args) => (type === 'beforeInit' ? onInit(...args) : undefined)
    try {
        return await fn()
    }
    finally {
        Sequelize.runHooks = oldRun
    }
}


let mk = (ex) => wo({ db: 'worm', cl: 'tcred', fdModels: FD, storage: `${FD}/w.sqlite`, ...ex })

let BACKSTOP_MS = 20000 //防懸置上限(真實計時器; 只防懸置, 不表達規格)

//settleIn, 等pm落定, 逾防懸置上限者回傳{ pending: true }
let settleIn = (pm) => {
    let timer = null
    let late = new Promise((resolve) => {
        timer = setTimeout(() => resolve({ pending: true }), BACKSTOP_MS)
    })
    return Promise.race([settle(pm), late]).finally(() => clearTimeout(timer))
}

//credOf, 交給sequelize之帳密與主機、埠
let credOf = (ex) => withDrivers(async () => {
    let ins = await mk(ex).init()
    let c = ins.mds.tcred.sequelize.config
    await ins.close()
    return [c.username, c.password, c.host, c.port]
})


describe('unit-urlcred', function() {

    before(function() {
        fs.rmSync(FD, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) //前次異常終止所留之資料庫檔會使筆數不符
        fs.mkdirSync(FD, { recursive: true })
        fs.writeFileSync(PG, 'module.exports = { types: { getTypeParser: function() {}, setTypeParser: function() {} } }\n', 'utf8')
        fs.writeFileSync(`${FD}/tcred.js`, 'module.exports = function(sequelize, DataTypes) {\n    return sequelize.define(\'tcred\', { id: { type: DataTypes.STRING, primaryKey: true }, name: DataTypes.STRING }, { tableName: \'tcred\' })\n}\n', 'utf8')
        fs.writeFileSync(`${FD}/tcflag.js`, 'module.exports = function(sequelize, DataTypes) {\n    if (globalThis.__credBadModel) {\n        return { name: \'tcflag\', sync: function() {} } //不是model\n    }\n    return sequelize.define(\'tcflag\', { id: { type: DataTypes.STRING, primaryKey: true } }, { tableName: \'tcflag\' })\n}\n', 'utf8')
    })

    after(function() {
        fs.rmSync(FD, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })


    describe('S1 解碼後交給sequelize', function() {

        for (let c of CHARS) {
            it(`帳號與密碼含[${c}]: mssql、postgres與加密之sqlite皆得原值`, async function() {
                let [u, p] = [`Zu${c}r9`, `Zp${c}W7${c}`]
                let exp = [u, p, 'db.local', 1433]
                assert.deepEqual(await credOf({ url: `mssql://${enc(u)}:${enc(p)}@db.local:1433` }), exp)
                assert.deepEqual(await credOf({ url: `postgres://${enc(u)}:${enc(p)}@db.local:1433` }), exp)
                assert.deepEqual((await credOf({ url: `sqlite://${enc(u)}:${enc(p)}`, useEncryption: true })).slice(0, 2), [u, p])
            })
        }

        for (let [dialect, ex] of [['mssql', {}], ['mysql', {}], ['mariadb', {}], ['postgres', {}], ['sqlite', { useEncryption: true }]]) {
            it(`${dialect}: 帳號與密碼各解碼一次後交給sequelize, 主機與埠原樣`, async function() {
                let stop = new Error('stop')
                for (let c of CHARS) {
                    let [u, p] = [`Zu${c}r9`, `Zp${c}W7${c}`]
                    let got = []
                    let net = dialect === 'sqlite' ? '' : '@db%2Elocal:1433'
                    let r = await atCtor((config, options) => {
                        got.push([options.dialect, config.username, config.password, ...(net ? [options.host, options.port] : [])])
                        throw stop
                    }, () => settle(mk({ url: `${dialect}://${enc(u)}:${enc(p)}${net}`, ...ex }).init()))
                    assert.equal(r.err && r.err.message, 'stop')
                    assert.deepEqual(got, [[dialect, u, p, ...(net ? ['db%2Elocal', 1433] : [])]])
                }
            })
        }

        it('編碼之十六進位大小寫皆可, 非保留字元亦可編碼', async function() {
            assert.deepEqual((await credOf({ url: 'mssql://%5A%75r9:%5ap%3a%3AW7@db.local:1433' })).slice(0, 2), ['Zur9', 'Zp::W7'])
        })

        it('主機不解碼', async function() {
            assert.deepEqual(await credOf({ url: 'mssql://Zur9:ZpW7@db%2Elocal:1433' }), ['Zur9', 'ZpW7', 'db%2Elocal', 1433])
        })

    })


    it('S2 未編碼而可直接書寫之字元: 值不變', async function() {
        for (let p of ['ZpW7', 'Zp中文W7', 'Zp+W7', 'Zp W7', 'Zp\'W7', 'Zp/W?7#', 'Zp!$&()*,;=~[]W7']) {
            assert.deepEqual((await credOf({ url: `mssql://${p}:${p}@db.local:1433` })).slice(0, 2), [p, p])
            assert.deepEqual((await credOf({ url: `sqlite://${p}:${p}`, useEncryption: true })).slice(0, 2), [p, p])
        }
    })


    it('S3 加密之sqlite: PRAGMA key之值為解碼後之帳號:密碼; 建表、寫入與讀回照常', async function() {
        for (let c of CHARS) {
            let [u, p] = [`Zu${c}r9`, `Zp${c}W7`]
            let keys = []
            let r = await withDrivers(async () => {
                let w = mk({ url: `sqlite://${enc(u)}:${enc(p)}`, useEncryption: true, storage: `${FD}/enc.sqlite` })
                await w.createStorage()
                await w.save({ id: 'a', name: c })
                return w.select({ id: 'a' })
            }, (sql) => {
                if (/^PRAGMA key/.test(sql)) {
                    keys.push(sql)
                }
            })
            assert.deepEqual(r, [{ id: 'a', name: c }])
            assert.deepEqual([...new Set(keys)], [`PRAGMA key = '${`${u}:${p}`.split('\'').join('\'\'')}'`])
        }
    })


    describe('S4 兩種形式皆不外帶', function() {

        //forms, 各秘密之編碼前與解碼後兩種形式
        let [U, PW] = ['Zu@:/ 中%r9', 'Zp@:/?#%+ 中文W7']
        let pwForms = [PW, enc(PW)]
        let userForms = [U, enc(U)]
        let noneIn = (v, forms, what) => {
            for (let s of forms) {
                assert.equal(text(v).includes(s), false, `${what}含[${s}]: ${text(v).slice(0, 300)}`)
            }
        }
        //mkErr, 後端之錯誤, 文字與sql皆含各形式
        let mkErr = (sql = '') => Object.assign(new Sequelize.DatabaseError(new Error(`boom ${pwForms.join(' | ')} | ${userForms.join(' | ')}`)), { sql: `${sql} ${pwForms.join(' ')}` })

        it('前提: 錯誤原文含各形式', function() {
            for (let s of [...pwForms, ...userForms]) {
                assert.ok(text(mkErr()).includes(s), s)
            }
        })

        for (let [name, ex] of [
            ['mssql', { url: `mssql://${enc(U)}:${enc(PW)}@db.local:1433` }],
            ['加密之sqlite', { url: `sqlite://${enc(U)}:${enc(PW)}`, useEncryption: true }],
        ]) {

            it(`${name}: 後端錯誤之reject、error事件、逐筆err與診斷輸出`, async function() {
                let logs = []
                let evs = []
                let rs = []
                await withDrivers(async () => {
                    let w = mk({ ...ex, logging: true, funLog: (...a) => logs.push(a) })
                    w.on('error', (mode, data, msg) => {
                        evs.push(msg)
                        throw mkErr() //訂閱函數拋錯者進診斷輸出
                    })
                    rs = [await settle(w.select({})), await settle(w.insert({ id: 'a' })), await settle(w.del({ id: 'a' }))]
                }, (sql) => (/^PRAGMA/.test(sql) ? null : mkErr(sql)))
                assert.deepEqual(rs.map((r) => !!(r.rejected || r.v[0].err)), [true, true, true], text(rs))
                assert.equal(evs.length, 3)
                assert.ok(logs.length >= 3)
                noneIn(rs.map((r) => (r.rejected ? r.err : r.v)), pwForms, 'reject')
                noneIn(evs, pwForms, 'error事件')
                noneIn(logs, [...pwForms, ...userForms], '診斷輸出')
            })

        }

        it('加密之sqlite: 設定密鑰失敗之錯誤含PRAGMA key敘述: init之reject為遮罩後者; 設定成功者, opt.logging之敘述全文亦遮罩', async function() {
            let logs = []
            let ex = { url: `sqlite://${enc(U)}:${enc(PW)}`, useEncryption: true, logging: true, funLog: (...a) => logs.push(a) }
            await withDrivers(async () => {
                let ins = await mk(ex).init()
                await ins.close()
            })
            let r = await withDrivers(() => settle(mk(ex).init()), (sql) => (/^PRAGMA key/.test(sql) ? mkErr(sql) : 'skip'))
            assert.equal(r.rejected, true)
            assert.ok(r.err instanceof Sequelize.DatabaseError && r.err.message.startsWith('boom ***'), String(r.err))
            noneIn(r.err, pwForms, 'reject')
            assert.ok(logs.some((v) => /PRAGMA key/i.test(text(v))), `前提: 敘述有進診斷輸出: ${text(logs)}`)
            noneIn(logs, [...pwForms, ...userForms], '診斷輸出')
        })

        //只列其一者漏: 只列網址所寫者漏帳號:密碼解碼後之base64, 只列解碼後者漏與encodeURIComponent結果不同之書寫
        it('加密之sqlite: 英數字元亦以編碼書寫者, 兩種形式之密碼、帳號:密碼與其base64皆遮罩', async function() {
            let [ru, rp] = ['Z%75r9', 'Zp%41b%2Fw7']
            let [u, p] = ['Zur9', 'ZpAb/w7']
            let b64 = (s) => Buffer.from(s).toString('base64')
            for (let s of [rp, p, `${ru}:${rp}`, `${u}:${p}`, b64(`${ru}:${rp}`), b64(`${u}:${p}`)]) {
                let r = await withDrivers(() => settle(mk({ url: `sqlite://${ru}:${rp}`, useEncryption: true }).select({})), (sql) => (/^PRAGMA/.test(sql) ? null : new Sequelize.DatabaseError(new Error(`boom ${s} end`))))
                assert.equal(r.rejected && r.err.message, 'boom *** end', s)
            }
        })

        it('genModelsByDB: 承接建構時之帳密, 診斷輸出與reject皆不含兩種形式; 單次呼叫之帳密亦同', async function() {
            let logs = []
            let [cu, cp] = ['Zc@:u%r8', 'Zq@:/%W6']
            let r = await withDrivers(async () => {
                let w = mk({ url: `mssql://${enc(U)}:${enc(PW)}@db.local:1433`, funLog: (...a) => logs.push(a) })
                return settle(w.genModelsByDB({ dialect: 'sqlite', storage: `${FD}/gen.sqlite`, username: cu, password: cp }))
            }, () => new Error(`boom ${cp} | ${enc(cp)}`))
            assert.equal(r.rejected, true)
            noneIn(r.err, [cp, enc(cp)], 'reject')
            assert.ok(logs.length >= 1, '前提: 有診斷輸出')
            noneIn(logs, [cp, enc(cp)], '診斷輸出')
            logs = []
            await withDrivers(() => {
                let w = mk({ url: `mssql://${enc(U)}:${enc(PW)}@db.local:1433`, funLog: (...a) => logs.push(a) })
                return settle(w.genModelsByDB({ dialect: 'sqlite', storage: `${FD}/gen.sqlite`, username: cu, password: cp }))
            }, () => mkErr())
            assert.ok(logs.length >= 1, '前提: 有診斷輸出')
            noneIn(logs, [...pwForms, ...userForms], '診斷輸出')
        })

    })


    it('S5 genModelsByDB之option.username、option.password為直接給值: 含百分比編碼之文字原樣交給sequelize', async function() {
        for (let [u, p] of [['Zu%40r9', 'Zp%40W7'], ['Zu@r9', 'Zp@:/%W7']]) {
            let got = new Set()
            await withDrivers(() => mk({ url: 'mssql://Zur9:ZpW7@db.local:1433' }).genModelsByDB({ dialect: 'sqlite', storage: `${FD}/gen.sqlite`, username: u, password: p, fdModels: `${FD}/gen` }), (sql, sq) => {
                got.add(`${sq.config.username}|${sq.config.password}`)
            })
            assert.deepEqual([...got], [`${u}|${p}`])
        }
    })


    it('S6 未加密之sqlite: 不解析帳密段, 沒有、只有分隔號、段數不合或含未編碼之保留字元者皆可讀寫; 加密者照舊須恰有帳號與密碼', async function() {
        for (let [i, url] of ['sqlite://', 'sqlite://:', 'sqlite://a:b', 'sqlite://a', 'sqlite://a:b:c', 'sqlite://a@b@c', 'sqlite://a:b@c:d'].entries()) {
            let w = mk({ url, storage: `${FD}/noparse${i}.sqlite` })
            await w.createStorage()
            assert.equal((await w.insert({ id: 'k1' })).n, 1, url)
            assert.deepEqual((await w.select()).map((v) => v.id), ['k1'], url)
        }
        for (let url of ['sqlite://', 'sqlite://a', 'sqlite://a:b:c', 'sqlite://a@b@c']) {
            assert.throws(() => mk({ url, useEncryption: true }), /^Error: invalid username or password in opt\.url/, url)
        }
        for (let useEncryption of [false, true]) { //只有方言名而沒有://者, 不論是否加密皆拒絕
            assert.throws(() => mk({ url: 'sqlite', useEncryption }), /^Error: invalid username or password in opt\.url/)
        }
    })


    it('S6 未加密之sqlite: 值不解碼, 無法解碼者照常建構與讀寫', async function() {
        for (let [url, u, p] of [['sqlite://:', '', ''], ['sqlite://Zu%40r9:Zp%40W7', 'Zu%40r9', 'Zp%40W7'], ['sqlite://Zur9:Zp%', 'Zur9', 'Zp%'], ['sqlite://Zur9:Zp%00@:', 'Zur9', 'Zp%00']]) {
            assert.deepEqual((await credOf({ url })).slice(0, 2).map((v) => v || ''), [u, p])
        }
    })


    describe('S7、S8 加密之sqlite於初始化失敗', function() {

        let [U, PW] = ['Zu@r9', 'Zp@:/W7']
        let nFile = 0

        //run, 首次敘述照常執行(連線於此開啟而建立檔案), 自第nFail次起之PRAGMA key以含憑證之錯誤失敗; fun({ w, storage, sqs, logs })之sqs為所用過之sequelize實例(依先後, 不重複);
        //nFail亦可為函數(sql, sq, bad), 由其自行決定: 回傳bad()者以該錯誤失敗, 回傳null者照常執行
        let run = (nFail, fun, ex = {}) => {
            let storage = path.resolve(FD, `key-${nFile++}.sqlite`)
            let sqs = []
            let logs = []
            let nKey = 0
            return withDrivers(() => {
                let w = mk({ url: `sqlite://${enc(U)}:${enc(PW)}`, useEncryption: true, storage, funLog: (...a) => logs.push(a), ...ex })
                return fun({ w, storage, sqs, logs })
            }, (sql, sq) => {
                if (!sqs.includes(sq)) {
                    sqs.push(sq)
                }
                let bad = () => Object.assign(new Sequelize.DatabaseError(new Error(`boom ${PW}`)), { sql })
                if (typeof nFail === 'function') {
                    return nFail(sql, sq, bad)
                }
                if (/^PRAGMA key/.test(sql) && ++nKey >= nFail) {
                    return bad()
                }
                return null
            })
        }
        let chkErr = (r) => {
            assert.ok(r.err instanceof Sequelize.DatabaseError, text(r))
            assert.equal(r.err.message, 'boom ***')
            for (let s of [PW, enc(PW), `${U}:${PW}`]) {
                assert.equal(text(r.err).includes(s), false, s)
            }
        }
        let connOf = (sq) => sq.connectionManager.connections.default

        //calls, 會自行初始化之全部函數
        let calls = {
            init: (w) => w.init(),
            createStorage: (w) => w.createStorage(),
            select: (w) => w.select({}),
            selectByPk: (w) => w.selectByPk('a'),
            insert: (w) => w.insert({ id: 'a' }),
            insertBulk: (w) => w.insertBulk([{ id: 'a' }]),
            save: (w) => w.save([{ id: 'a' }]),
            del: (w) => w.del([{ id: 'a' }]),
            delAll: (w) => w.delAll({ id: 'a' }),
        }

        for (let [name, call] of Object.entries(calls)) {
            it(`${name}: 以遮罩後之原錯誤reject, 該連線已關閉, 檔案刪得掉`, async function() {
                await run(1, async ({ w, storage, sqs, logs }) => {
                    let r = await settle(call(w))
                    chkErr(r)
                    assert.equal(sqs.length, 1)
                    assert.equal(fs.existsSync(storage), true, '前提: 連線曾開啟')
                    assert.equal(connOf(sqs[0]).open, false)
                    assert.deepEqual(logs, [])
                    fs.unlinkSync(storage)
                })
            })
        }

        it('genTransaction於開啟交易失敗: 以遮罩後之原錯誤reject, 實例仍可關閉', async function() {
            await run(Infinity, async ({ w, storage }) => {
                let instance = await w.init()
                instance.mds.tcred.sequelize.transaction = async () => {
                    throw new Sequelize.DatabaseError(new Error(`boom ${PW}`))
                }
                chkErr(await settle(w.genTransaction()))
                await instance.close()
                fs.rmSync(storage, { force: true })
            })
        })

        it('關閉失敗: 仍以原錯誤reject, 診斷輸出恰一則且不含憑證', async function() {
            let oldClose = Sequelize.prototype.close
            await run(1, async ({ w, storage, sqs, logs }) => {
                Sequelize.prototype.close = async () => {
                    throw Object.assign(new Error(`close ${PW}`), { code: 'SQLITE_BUSY' })
                }
                let r = null
                try {
                    r = await settle(w.init())
                }
                finally {
                    Sequelize.prototype.close = oldClose
                }
                await sqs[0].close()
                chkErr(r)
                assert.deepEqual(logs.map((v) => v.slice(0, 2)), [['sequelize close failed', { mode: 'init', errType: 'Error', errCode: 'SQLITE_BUSY' }]])
                assert.equal(text(logs).includes(PW), false)
                fs.unlinkSync(storage)
            })
        })

        for (let useStable of [true, false]) {
            for (let [name, call] of Object.entries(calls)) {
                it(`先前已初始化之實例(useStable為${useStable}): 不給instance之${name}於設定密鑰失敗後, 該實例進行中之交易可提交, 實例仍可使用, 關閉後檔案刪得掉`, async function() {
                    await run(2, async ({ w, storage, sqs, logs }) => {
                        let instance = await w.init()
                        let md = instance.mds.tcred
                        await md.sync()
                        let t = await w.genTransaction()
                        await md.create({ id: 't0' }, { transaction: t })
                        chkErr(await settle(call(w)))
                        assert.deepEqual([sqs.map((sq) => connOf(sq).open), t.connection.open, logs], [[true, false], true, []])
                        await t.commit()
                        assert.deepEqual(await w.insert({ id: 'a' }, { instance }), { n: 1, nInserted: 1, ok: 1 })
                        assert.deepEqual((await w.select({}, { instance })).map((v) => v.id).sort(), ['a', 't0'])
                        await instance.close()
                        assert.equal(connOf(sqs[0]).open, false)
                        fs.unlinkSync(storage)
                    }, { useStable })
                })
            }
        }

        for (let useStable of [true, false]) {
            for (let name of ['select', 'insert']) {
                for (let isInitFirst of [true, false]) {
                    it(`init於設定密鑰失敗而${name}同時進行(${isInitFirst ? 'init' : name}先呼叫, useStable為${useStable}): ${name}之結果不受影響, 兩者之連線皆已關閉, 檔案刪得掉`, async function() {

                        //sqBad, init所建之實例: 其設定密鑰待另一呼叫開始讀寫(已匯入model)後才失敗; 該讀寫則待init落定後才送出
                        let sqBad = null
                        let onRw = null
                        let pmRw = new Promise((resolve) => {
                            onRw = resolve
                        })
                        let pmInit = null
                        let pmCall = null
                        await run((sql, sq, bad) => {
                            if (pmInit === null && pmCall === null) {
                                return null //建表
                            }
                            if (sq === sqBad) {
                                return /^PRAGMA key/.test(sql) ? Promise.race([pmRw, pmCall]).then(bad) : null
                            }
                            if (/^PRAGMA/.test(sql) || pmInit === null) {
                                return null
                            }
                            onRw()
                            return pmInit.then(() => null)
                        }, async ({ w, storage, sqs, logs }) => {
                            await w.createStorage()
                            sqs.splice(0)
                            let doInit = () => {
                                let old = Sequelize.prototype.query
                                Sequelize.prototype.query = async function(...a) {
                                    sqBad = sqBad || this //init()於返回前即送出第一道敘述
                                    return old.apply(this, a)
                                }
                                pmInit = settle(w.init())
                                Sequelize.prototype.query = old
                            }
                            let doCall = () => {
                                pmCall = settle(calls[name](w))
                            }
                            for (let f of isInitFirst ? [doInit, doCall] : [doCall, doInit]) {
                                f()
                            }
                            let r = await pmCall
                            chkErr(await pmInit)
                            assert.equal(r.rejected, undefined, String(r.err))
                            assert.deepEqual(r.v, { select: [], insert: { n: 1, nInserted: 1, ok: 1 } }[name])
                            assert.deepEqual([sqs.length, sqs.includes(sqBad), sqs.map((sq) => connOf(sq).open), logs], [2, true, [false, false], []])
                            fs.unlinkSync(storage)
                        }, { useStable })
                    })
                }
            }
        }

        for (let [n1, n2] of [['init', 'init'], ['init', 'select'], ['insert', 'init']]) {
            it(`同時進行之${n1}與${n2}皆於設定密鑰失敗: 兩者之連線皆已關閉, 檔案刪得掉; 先前已初始化之實例仍可使用與關閉, 沒有者genTransaction為未初始化`, async function() {
                for (let isHeld of [false, true]) {
                    await run(isHeld ? 2 : 1, async ({ w, storage, sqs, logs }) => {
                        let instance = null
                        if (isHeld) {
                            instance = await w.init()
                            await instance.mds.tcred.sync()
                        }
                        let rs = await Promise.all([settle(calls[n1](w)), settle(calls[n2](w))])
                        rs.forEach(chkErr)
                        assert.deepEqual([sqs.map((sq) => connOf(sq).open), logs], [[...(isHeld ? [true] : []), false, false], []])
                        if (isHeld) {
                            assert.deepEqual(await w.insert({ id: 'a' }, { instance }), { n: 1, nInserted: 1, ok: 1 })
                            await instance.close()
                            assert.equal(connOf(sqs[0]).open, false)
                        }
                        let r = await settle(w.genTransaction())
                        assert.equal(r.err && r.err.message, 'invalid sequelize')
                        fs.unlinkSync(storage)
                    }, { useStable: false })
                }
            })
        }

        it('設定密鑰成功而其後整理model時拋錯(model檔所回傳者不是model): 以該錯誤reject, 連線已關閉, 檔案刪得掉; 先前已初始化之實例不受影響', async function() {
            for (let name of Object.keys(calls)) {
                await run(Infinity, async ({ w, storage, sqs, logs }) => {
                    let instance = await w.init()
                    await instance.mds.tcflag.sync()
                    let r = null
                    globalThis.__credBadModel = true
                    try {
                        r = await settle(calls[name](w))
                    }
                    finally {
                        delete globalThis.__credBadModel
                    }
                    assert.ok(r.err instanceof TypeError, `${name}: ${text(r)}`)
                    assert.deepEqual([sqs.map((sq) => connOf(sq).open), logs], [[true, false], []], name)
                    assert.deepEqual(await w.insert({ id: 'a' }, { instance }), { n: 1, nInserted: 1, ok: 1 })
                    await instance.close()
                    fs.unlinkSync(storage)
                }, { cl: 'tcflag' })
            }
        })

        it('先前已初始化之實例: 再次初始化於建構sequelize時即失敗者, 不關閉該實例', async function() {
            await run(Infinity, async ({ w, storage, sqs, logs }) => {
                let instance = await w.init()
                await instance.mds.tcred.sync()
                let r = await atCtor(() => {
                    throw new Error('stop')
                }, () => settle(w.init()))
                assert.equal(r.err && r.err.message, 'stop')
                assert.deepEqual([sqs.length, connOf(sqs[0]).open, logs], [1, true, []])
                assert.deepEqual(await w.insert({ id: 'a' }, { instance }), { n: 1, nInserted: 1, ok: 1 })
                await instance.close()
                assert.equal(connOf(sqs[0]).open, false)
                fs.unlinkSync(storage)
            })
        })

        for (let [name, call] of Object.entries(calls)) {

            it(`S8 storage為資料夾而開不了: ${name}以SQLITE_CANTOPEN之錯誤reject而不停住, 不輸出診斷`, async function() {
                let storage = path.resolve(FD, 'adir')
                fs.mkdirSync(storage, { recursive: true })
                await run(Infinity, async ({ w, sqs, logs }) => {
                    let r = await settleIn(call(w))
                    assert.equal(r.pending, undefined, '停住而未落定')
                    assert.ok(r.err instanceof Sequelize.ConnectionError && r.err.message.startsWith('SQLITE_CANTOPEN'), text(r))
                    assert.deepEqual([sqs.length, logs], [1, []])
                }, { storage, useStable: false }) //停住者不令其後各案亦停住(useStable為true者, 同行程之各物件共用同一佇列)
            })

            //init不關閉: 其以回傳物件之err交出, 由呼叫端關閉
            if (name !== 'init') {
                it(`S8 model檔不存在: ${name}以固定訊息reject, 自行開啟之連線已關閉, 檔案刪得掉`, async function() {
                    await run(Infinity, async ({ w, storage, sqs, logs }) => {
                        let r = await settleIn(call(w))
                        assert.ok(String(r.err).startsWith('can not import model: tcnone,'), text(r))
                        assert.equal(sqs.length, 1)
                        assert.equal(fs.existsSync(storage), true, '前提: 連線曾開啟')
                        assert.equal(connOf(sqs[0]).open, false)
                        assert.deepEqual(logs.map((v) => v[0]), ['can not import model'])
                        fs.unlinkSync(storage)
                    }, { cl: 'tcnone' })
                })
            }

        }

    })

})
