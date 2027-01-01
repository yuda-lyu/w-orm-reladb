import fs from 'fs'
import path from 'path'
import util from 'util'
import { execFile } from 'child_process'
import assert from 'assert/strict'
import Sequelize from 'sequelize'
import wo from '../src/WOrmReladb.mjs'
import importModels from '../src/importModels.mjs'
import requireModel from '../src/requireModel.js'
import _genModelsByTabs from '../src/genModelsByTabs.mjs'
import { mkRevoked } from './tools/hostile.mjs'


//model檔之載入、重新載入與路徑(rulebook R45、R46; sqlite, 不需外部資料庫)
//規格句:
//  R45-1 model檔存在而載入失敗(語法錯誤、定義函數拋錯、不合法之JSON)者, 訊息為can not import model: <cl>, failed to load <cl>.<類型>: 不叫使用端去產生model, 不含路徑與原錯誤文字; 原錯誤只進診斷輸出
//  R45-2 model檔不存在者訊息不變
//  R45-4 model已載入而無法連線或資料庫拒絕建表者, createStorage之訊息為can not create table: <cl>, 原錯誤只進診斷輸出(標籤同此): 檔案已有, 不叫使用端去產生
//  R45-3 同一行程內改寫model檔者, 其後之操作用新定義; 內容不變者只執行一次; js與json行為相同
//  R45-5 importModels於檔案不存在、讀不到(兩種格式), 與json格式之檔不是JSON5、無法定義為model者, reject之訊息為固定詞彙而不含路徑與檔案內容, 以code分辨; 原錯誤只於不可列舉之cause, 並進診斷輸出之細節
//  R46-1 opt.fdModels於建構時解析為絕對路徑, 其後變更工作目錄不影響; genModelsByDB之輸出夾於呼叫當下解析
//  R46-2 genModelsByTabs之fd給了而不是有內容之字串者拒絕, 先於建立資料夾; 未給者為預設


let fd = path.resolve('./test/_tmp/api-modelload')
let settle = (pm) => pm.then((v) => ({ v })).catch((err) => ({ err: String((err && err.message) || err) }))
let jsModel = (cl, cols, head = '') => `${head}module.exports = function(sequelize, DataTypes) {\n    return sequelize.define('${cl}', {\n        id: { type: DataTypes.STRING, primaryKey: true },\n${cols.map((c) => `        ${c}: { type: DataTypes.STRING, allowNull: true },\n`).join('')}    }, { tableName: '${cl}' })\n}\n`
let jsonModel = (cl, cols) => JSON.stringify({ table: cl, fields: Object.fromEntries([['id', { type: 'DataTypes.STRING', primaryKey: true }], ...cols.map((c) => [c, { type: 'DataTypes.STRING', allowNull: true }])]), options: { tableName: cl } })


describe('model檔之載入與路徑(R45、R46)', function() {

    before(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(fd, { recursive: true })
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })

    let mk = (cl, ex = {}) => {
        let logs = []
        let w = wo({ url: 'sqlite://:', db: 'worm', cl, fdModels: fd, storage: path.join(fd, `${cl}.sqlite`), funLog: (...a) => logs.push(a), ...ex })
        let evs = []
        w.on('error', (mode, data, err) => evs.push([mode, err]))
        return { w, logs, evs }
    }


    describe('檔案存在而載入失敗(R45-1)', function() {

        let BADS = [
            ['語法錯誤', 'js', 'module.exports = function( {\n'],
            ['檔案本身拋錯', 'js', 'throw new Error(\'SECRET-LOAD\')\n'],
            ['定義函數拋錯', 'js', 'module.exports = function() {\n    throw new Error(\'SECRET-LOAD\')\n}\n'],
            ['定義函數拋字串', 'js', 'module.exports = function() {\n    throw \'SECRET-LOAD\'\n}\n'],
            ['沒有匯出函數', 'js', 'module.exports = { a: 1 }\n'],
            ['引用不存在之模組', 'js', 'require(\'./SECRET-LOAD\')\n'],
            ['不合法之JSON', 'json', '{ table: \'SECRET-LOAD\', '],
            ['空檔', 'json', ''],
        ]
        for (let [k, [t, type, code]] of BADS.entries()) {
            it(`${type}, ${t}: 訊息指明載入失敗, 不含路徑與原錯誤文字; 原錯誤只進診斷輸出`, async function() {
                let cl = `bad${k}`
                fs.writeFileSync(path.join(fd, `${cl}.${type}`), code, 'utf8')
                let msg = `can not import model: ${cl}, failed to load ${cl}.${type}`
                for (let fn of ['select', 'createStorage']) {
                    let { w, logs, evs } = mk(cl, { modelType: type })
                    assert.deepEqual(await settle(w[fn]()), { err: msg })
                    assert.deepEqual(evs, fn === 'select' ? [['select', msg]] : [])
                    let ds = logs.filter((v) => v[0] === 'can not import model')
                    assert.equal(ds.length, 1)
                    assert.equal(ds[0][1].cl, cl)
                    assert.ok(ds[0].length === 3 && ds[0][2] !== undefined, '原錯誤於細節')
                }
                let { w } = mk(cl, { modelType: type })
                let ins = await w.init()
                assert.equal(ins.err, msg)
                await ins.close()
            })
        }

        it('檔案不存在、為資料夾、表名不可作為檔名者: 訊息不變', async function() {
            //R45-2: 對照案
            let old = (cl, type = 'js') => ({ err: `can not import model: ${cl}, need to use genModelsByDB, genModelsByTabs or create ${cl}.${type}` })
            assert.deepEqual(await settle(mk('absent').w.select()), old('absent'))
            assert.deepEqual(await settle(mk('absent', { modelType: 'json' }).w.select()), old('absent', 'json'))
            fs.mkdirSync(path.join(fd, 'isdir.js'))
            assert.deepEqual(await settle(mk('isdir').w.select()), old('isdir'))
            assert.deepEqual(await settle(mk('../x').w.select()), old('../x'))
        })

    })


    describe('importModels讀取檔案失敗(R45-5)', function() {

        let MSG_READ = 'can not read model file'
        let MSG_PARSE = 'invalid model file: must be a valid JSON5 text'
        let MSG_DEFINE = 'invalid model file: can not define a model from its content'
        let load = async (cl, type = 'json') => {
            let sq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
            let n = 0
            try {
                return { ms: await importModels(fd, sq, cl, { type, onLoadErr: () => n++ }), n }
            }
            catch (err) {
                return { err, n }
            }
            finally {
                await sq.close()
            }
        }
        //chk, 訊息、代碼、可列舉之鍵逐一核對; 可見之文字(訊息、堆疊)不含路徑與檔案內容; 原錯誤於不可列舉之cause
        let chk = ({ err, n }, msg, code, nLoadErr, reCause) => {
            assert.ok(err instanceof Error)
            assert.deepEqual([err.message, err.code, Object.keys(err), n], [msg, code, ['code'], nLoadErr])
            let s = `${err.message} ${err.stack.split('\n')[0]} ${JSON.stringify(err)}`
            assert.ok(!s.includes(path.basename(fd)) && !/SECRET|§/.test(s), s)
            assert.match(String(err.cause), reCause)
        }

        it('檔案不存在、為資料夾: 代碼為系統錯誤碼', async function() {
            fs.mkdirSync(path.join(fd, 'jdir.json'))
            chk(await load('jabsent'), MSG_READ, 'ENOENT', 0, /ENOENT/)
            chk(await load('jdir'), MSG_READ, 'EISDIR', 0, /EISDIR/)
        })

        it('js格式之檔案不存在、為資料夾、讀取被拒: 訊息與代碼同json格式', async function() {
            fs.mkdirSync(path.join(fd, 'sdir.js'))
            chk(await load('sabsent', 'js'), MSG_READ, 'ENOENT', 0, /Cannot find module/)
            chk(await load('sdir', 'js'), MSG_READ, 'EISDIR', 0, /Cannot find module/)
            fs.writeFileSync(path.join(fd, 'sdeny.js'), jsModel('sdeny', []), 'utf8')
            let ori = fs.readFileSync
            fs.readFileSync = (fp, ...a) => {
                if (String(fp).endsWith('sdeny.js')) {
                    throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${fp}'`), { code: 'EBUSY' })
                }
                return ori(fp, ...a)
            }
            try {
                chk(await load('sdeny', 'js'), MSG_READ, 'EBUSY', 1, /EBUSY/)
            }
            finally {
                fs.readFileSync = ori
            }
        })

        it('js格式之檔案自身拋出之錯誤原樣交出, 含其再載入之檔不存在、載入後被刪除而定義時拋錯', async function() {
            fs.writeFileSync(path.join(fd, 'sreq.js'), 'require(\'./none\')\n', 'utf8')
            let r = await load('sreq', 'js')
            assert.deepEqual([r.err.code, r.n, /Cannot find module '\.\/none'/.test(r.err.message)], ['MODULE_NOT_FOUND', 1, true])
            let k = 0
            globalThis.__sgone = () => {
                k++
                if (k > 1) {
                    throw new Error('mine')
                }
            }
            try {
                fs.writeFileSync(path.join(fd, 'sgone.js'), `${jsModel('sgone', []).replace('return', 'globalThis.__sgone()\n    return')}`, 'utf8')
                assert.deepEqual(Object.keys((await load('sgone', 'js')).ms), ['sgone'])
                fs.unlinkSync(path.join(fd, 'sgone.js'))
                let { err, n } = await load('sgone', 'js')
                assert.deepEqual([err.message, err.code, n], ['mine', undefined, 0])
            }
            finally {
                delete globalThis.__sgone
            }
        })

        it('檔案存在而讀取被拒: 代碼為系統錯誤碼', async function() {
            fs.writeFileSync(path.join(fd, 'jdeny.json'), jsonModel('jdeny', []), 'utf8')
            let ori = fs.readFileSync
            fs.readFileSync = (fp, ...a) => {
                if (String(fp).endsWith('jdeny.json')) {
                    throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${fp}'`), { code: 'EBUSY' })
                }
                return ori(fp, ...a)
            }
            try {
                chk(await load('jdeny'), MSG_READ, 'EBUSY', 1, /EBUSY/)
            }
            finally {
                fs.readFileSync = ori
            }
        })

        for (let [k, [t, content, msg, code, reCause]] of [
            ['無效字元', '{ table: \'SECRET\', §SECRET: 1 }', MSG_PARSE, 'E_MODEL_PARSE', /invalid character '§' at 1:20/],
            ['內容不完整', '{ table: \'SECRET\', ', MSG_PARSE, 'E_MODEL_PARSE', /invalid end of input/],
            ['空檔', '', MSG_PARSE, 'E_MODEL_PARSE', /invalid end of input/],
            ['內容為null', 'null', MSG_DEFINE, 'E_MODEL_DEFINE', /TypeError/],
            ['欄位為null', '{ table: \'SECRET\', fields: { SECRET: null } }', MSG_DEFINE, 'E_MODEL_DEFINE', /TypeError/],
            ['型別不存在', '{ table: \'SECRET\', fields: { SECRET: { type: \'DataTypes.SECRET\' } } }', MSG_DEFINE, 'E_MODEL_DEFINE', /TypeError/],
            ['sequelize拒絕定義', '{ table: \'SECRET\', fields: { id: { type: \'DataTypes.STRING\', primaryKey: true }, SECRET: { type: \'DataTypes.INTEGER\', autoIncrement: true }, SECRET2: { type: \'DataTypes.INTEGER\', autoIncrement: true } } }', MSG_DEFINE, 'E_MODEL_DEFINE', /Error/],
        ].entries()) {
            it(`${t}: 代碼為${code}`, async function() {
                let cl = `jbad${k}`
                fs.writeFileSync(path.join(fd, `${cl}.json`), content, 'utf8')
                chk(await load(cl), msg, code, 1, reCause)

                //原錯誤進診斷輸出之細節
                let { w, logs } = mk(cl, { modelType: 'json' })
                assert.deepEqual(await settle(w.select()), { err: `can not import model: ${cl}, failed to load ${cl}.json` })
                assert.match(util.inspect(logs.find((v) => v[0] === 'can not import model')[2]), reCause)
            })
        }

        it('有效之檔照常匯入, 檔首有BOM者亦然; js格式之定義函數拋出者原樣交出', async function() {
            fs.writeFileSync(path.join(fd, 'jok.json'), jsonModel('jok', ['a']), 'utf8')
            fs.writeFileSync(path.join(fd, 'jbom.json'), `\uFEFF${jsonModel('jbom', ['a'])}`, 'utf8')
            for (let cl of ['jok', 'jbom']) {
                let { ms, n } = await load(cl)
                assert.deepEqual([Object.keys(ms), Object.keys(ms[cl].rawAttributes).slice(0, 2), ms[cl].primaryKeyAttributes, n], [[cl], ['id', 'a'], ['id'], 0])
            }
            fs.writeFileSync(path.join(fd, 'jthrow.js'), 'module.exports = function() {\n    throw new Error(\'mine\')\n}\n', 'utf8')
            let { err, n } = await load('jthrow', 'js')
            assert.deepEqual([err.message, err.code, n], ['mine', undefined, 1])
        })

    })


    describe('檔案載入成功而建表失敗(R45-4)', function() {

        let badType = (cl) => jsModel(cl, ['a']).replace('a: { type:', 'a: { defaultValue: sequelize.literal(\'(SECRET-SYNC\'), type:')
        let CASES = [
            ['無法開啟資料庫', 'syncconn', (cl) => jsModel(cl, []), 'syncdir'],
            ['資料庫拒絕建表之語句', 'syncddl', badType, 'syncddl.sqlite'],
        ]
        for (let [t, cl, code, storage] of CASES) {
            it(`${t}: createStorage之訊息為固定詞彙, 不含原錯誤文字; 原錯誤只進診斷輸出一次`, async function() {
                fs.writeFileSync(path.join(fd, `${cl}.js`), code(cl), 'utf8')
                fs.mkdirSync(path.join(fd, 'syncdir'), { recursive: true })
                let { w, logs, evs } = mk(cl, { storage: path.join(fd, storage) })
                assert.deepEqual(await settle(w.createStorage()), { err: `can not create table: ${cl}` })
                assert.deepEqual(evs, [])
                assert.deepEqual(logs.map((v) => v[0]), ['can not create table'])
                assert.equal(logs[0][1].cl, cl)
                assert.ok(logs[0].length === 3 && /SQLITE_(CANTOPEN|ERROR)/.test(String(logs[0][2].msg)), String(logs[0][2].msg))
            })
        }

    })


    describe('同一行程內改寫model檔(R45-3)', function() {

        for (let type of ['js', 'json']) {
            it(`${type}: 其後之操作用新定義, 新欄位照常寫入`, async function() {
                let cl = `re${type}`
                let fn = path.join(fd, `${cl}.${type}`)
                let put = (cols) => fs.writeFileSync(fn, type === 'js' ? jsModel(cl, cols) : jsonModel(cl, cols), 'utf8')
                put(['a', 'b'])
                let { w } = mk(cl, { modelType: type })
                await w.createStorage()
                put(['a'])
                assert.deepEqual(await w.insert({ id: '1', a: 'x', b: 'y' }), { n: 1, nInserted: 1, ok: 1 })
                assert.deepEqual(await w.select(), [{ id: '1', a: 'x' }])
                put(['a', 'b'])
                assert.deepEqual(await w.insert({ id: '2', a: 'x', b: 'y' }), { n: 1, nInserted: 1, ok: 1 })
                assert.deepEqual(await w.selectByPk('2'), { id: '2', a: 'x', b: 'y' })
            })
        }

        it('js之內容不變者, 檔案只執行一次, 定義函數每次操作各呼叫一次; 改寫後再執行一次', async function() {
            globalThis.__modelload = { nRun: 0, nDef: 0 }
            let cl = 'once'
            let put = (tail) => fs.writeFileSync(path.join(fd, `${cl}.js`), `${jsModel(cl, ['a'], 'globalThis.__modelload.nRun++\n').replace('return sequelize', 'globalThis.__modelload.nDef++\n    return sequelize')}${tail}`, 'utf8')
            try {
                put('')
                let { w } = mk(cl)
                await w.createStorage()
                await w.insert({ id: '1' })
                await w.select()
                assert.deepEqual(globalThis.__modelload, { nRun: 1, nDef: 3 })
                put('') //時間不同而內容相同
                await w.select()
                assert.deepEqual(globalThis.__modelload, { nRun: 1, nDef: 4 })
                put('//x\n')
                await w.select()
                assert.deepEqual(globalThis.__modelload, { nRun: 2, nDef: 5 })
            }
            finally {
                delete globalThis.__modelload
            }
        })

        it('改寫為無法載入者失敗, 改回後恢復', async function() {
            let cl = 'broken'
            let fn = path.join(fd, `${cl}.js`)
            fs.writeFileSync(fn, jsModel(cl, ['a']), 'utf8')
            let { w } = mk(cl)
            await w.createStorage()
            fs.writeFileSync(fn, 'module.exports = function( {\n', 'utf8')
            assert.deepEqual(await settle(w.select()), { err: `can not import model: ${cl}, failed to load ${cl}.js` })
            fs.writeFileSync(fn, jsModel(cl, ['a']), 'utf8')
            assert.deepEqual(await settle(w.select()), { v: [] })
        })

        it('requireModel之簽章不變: 以絕對路徑、實例與型別呼叫, 回傳定義函數之回傳值', function() {
            let fn = path.join(fd, 'sig.js')
            fs.writeFileSync(fn, 'module.exports = (a, b) => [a, b]\n', 'utf8')
            assert.equal(requireModel.length, 3)
            assert.deepEqual(requireModel(fn, 1, 2), [1, 2])
        })

        it('requireModel: 載入後檔案被刪除者沿用已載入之定義, 同require; 從未載入者拋錯', function() {
            let fn = path.join(fd, 'gone.js')
            fs.writeFileSync(fn, 'module.exports = (a, b) => [a, b]\n', 'utf8')
            requireModel(fn, 1, 2)
            fs.unlinkSync(fn)
            assert.deepEqual(requireModel(fn, 3, 4), [3, 4])
            assert.throws(() => requireModel(path.join(fd, 'never.js'), 1, 2), { code: 'MODULE_NOT_FOUND' })
        })

    })


    describe('models資料夾之路徑(R46-1)', function() {

        it('相對路徑於建構時解析: 其後變更工作目錄者仍載入原資料夾之model; genModelsByDB寫於呼叫當下之資料夾', async function() {
            let code = `
                import fs from 'fs'
                import path from 'path'
                import { pathToFileURL } from 'url'
                let [root, fd] = process.argv.slice(1)
                let { default: wo } = await import(pathToFileURL(path.join(root, 'src/WOrmReladb.mjs')).href)
                for (let k of ['one', 'two']) {
                    fs.mkdirSync(path.join(fd, k, 'ms'), { recursive: true })
                    fs.writeFileSync(path.join(fd, k, 'ms', 'cw.js'), "module.exports = (sq, DT) => sq.define('cw', { id: { type: DT.STRING, primaryKey: true }, " + k + ": { type: DT.STRING } }, { tableName: 'cw' })")
                }
                process.chdir(path.join(fd, 'one'))
                let w = wo({ url: 'sqlite://:', cl: 'cw', fdModels: './ms', storage: './cw.sqlite' })
                await w.createStorage()
                process.chdir(path.join(fd, 'two'))
                await w.insert({ id: 'a', one: 'x' })
                let rows = await w.select()
                let pm = w.genModelsByDB({ dialect: 'sqlite', storage: path.join(fd, 'one', 'cw.sqlite'), fdModels: './gen' })
                process.chdir(fd)
                await pm
                let def = path.join(fd, 'one', 'ms', 'cw.js')
                fs.writeFileSync(def, 'stale')
                await w.genModelsByDB({ dialect: 'sqlite', storage: path.join(fd, 'one', 'cw.sqlite') })
                console.log('RESULT ' + JSON.stringify({ rows, two: fs.existsSync(path.join(fd, 'two', 'gen', 'cw.js')), root: fs.existsSync(path.join(fd, 'gen')), def: /"one"|'one'|one:/.test(fs.readFileSync(def, 'utf8')), cwd: fs.existsSync(path.join(fd, 'ms')) }))
            `
            let dir = path.join(fd, 'cwd')
            fs.mkdirSync(dir, { recursive: true })
            let out = await new Promise((resolve, reject) => {
                execFile(process.execPath, ['--input-type=module', '-e', code, path.resolve('.'), dir], { windowsHide: true, timeout: 60000 }, (err, stdout, stderr) => (err ? reject(new Error(stderr)) : resolve(stdout)))
            })
            let r = JSON.parse(out.split('\n').find((v) => v.startsWith('RESULT ')).slice(7))
            //def: 省略fdModels之genModelsByDB覆寫建構時所解析之資料夾內之檔; cwd: 未寫至呼叫當下之工作目錄內之同名資料夾
            assert.deepEqual(r, { rows: [{ id: 'a', one: 'x' }], two: true, root: false, def: true, cwd: false })
        })

    })


    describe('genModelsByTabs之fd(R46-2)', function() {

        let tabs = { zztab: { f1: 'STRING' } }
        let FDS = [
            ['數字', () => 5, 'must be a non-empty string'],
            ['空字串', () => '', 'must be a non-empty string'],
            ['布林', () => false, 'must be a non-empty string'],
            ['陣列', () => ['./x'], 'must be a non-empty string'],
            ['物件', () => ({}), 'must be a non-empty string'],
            ['已撤銷之Proxy', () => mkRevoked(), 'must be a readable value'],
            ['含孤立代理字元', () => `${fd}/a\ud800`, 'string contains lone surrogate'],
            ['以點結尾', () => `${fd}/tail./b`, 'must not end with a dot'],
        ]
        let { w } = mk('any')
        afterEach(function() {
            fs.rmSync('./models/zztab.js', { force: true }) //判定失效時會誤寫於預設資料夾
        })
        for (let [t, mkFd, why] of FDS) {
            it(`${t}: 同步拋錯而不建立資料夾, 亦不寫入預設資料夾`, function() {
                let before = fs.readdirSync(fd)
                for (let f of [(...a) => w.genModelsByTabs(...a), _genModelsByTabs]) {
                    assert.throws(() => f(mkFd(), tabs), (err) => err instanceof Error && err.message === `invalid fd: ${why}`)
                }
                assert.deepEqual(fs.readdirSync(fd), before)
                assert.equal(fs.existsSync('./models/zztab.js'), false)
            })
        }

        it('未給者(undefined、null)為預設資料夾; 有內容之字串照常寫出', function() {
            //對照案: 以空tabs驗證預設, 不寫檔
            for (let v of [undefined, null]) {
                assert.doesNotThrow(() => w.genModelsByTabs(v, {}))
            }
            w.genModelsByTabs(path.join(fd, 'out'), tabs)
            assert.equal(fs.existsSync(path.join(fd, 'out', 'zztab.js')), true)
        })

    })

})
