import fs from 'fs'
import Module from 'module'
import assert from 'assert'
import wo from '../src/WOrmReladb.mjs'


//rulebook R7: 七函數之內部初始化(initSequelize)在主try內, 其建構期例外與其他整批性錯誤同樣於reject前發一次error事件(規格T10.3)
//觸發: 本套件不相依mysql2, 以mysql://建構sequelize時即拋[Please install mysql2 package manually]; 若環境另裝mysql2則前提不成立, 斷言訊息會指出


describe('initSequelize throws', function() {

    it('七函數皆reject, 且於reject前各發一次error事件, mode為函數名、data為輸入數據或null、err與reject訊息一致', async function() {
        let w = wo({ url: 'mysql://username:password@localhost:3306', db: 'worm', cl: 'users', fdModels: './models' })
        let settled = false
        let evs = []
        w.on('error', (mode, data, err) => {
            evs.push({ mode, data, err, settled })
        })

        let cases = [
            ['select', null, () => w.select({ id: 'k1' })],
            ['selectByPk', null, () => w.selectByPk('k1')],
            ['insert', { id: 'k1', name: 'A' }, (d) => w.insert(d)],
            ['insertBulk', [{ id: 'k2', name: 'B' }], (d) => w.insertBulk(d)],
            ['save', [{ id: 'k1', name: 'Z' }], (d) => w.save(d)],
            ['del', [{ id: 'k1' }], (d) => w.del(d)],
            ['delAll', null, () => w.delAll({ id: 'k1' })],
        ]
        for (let [mode, data, fn] of cases) {
            settled = false
            evs = []
            let r = await fn(data)
                .then((v) => ({ RESOLVE: v }), (err) => ({ REJECT: String(err.message || err) }))
                .finally(() => {
                    settled = true
                })

            //整批性錯誤經Promise.reject(規格T4)
            assert.ok(r.REJECT !== undefined, `${mode} 未reject, 實得 ${JSON.stringify(r.RESOLVE)}`)
            assert.ok(r.REJECT.indexOf('Please install mysql2') >= 0, `${mode} 之reject非建構期例外(前提: 本機未裝mysql2): ${r.REJECT}`)

            //規格T10.3: 整批性錯誤於reject之前發出一次, mode取函數名, err與reject之訊息一致, data為本次輸入數據(無輸入數據者為null)
            assert.strictEqual(evs.length, 1, `${mode} 之error事件數 ${evs.length}`)
            assert.strictEqual(evs[0].mode, mode)
            assert.strictEqual(evs[0].err, r.REJECT)
            assert.deepStrictEqual(evs[0].data, data)
            assert.strictEqual(evs[0].settled, false, `${mode} 之error事件須於reject之前發出`)
        }
    })

})


//rulebook R48: sqlite3為選用依賴, 沒有裝上者安裝仍成功, 用到sqlite才失敗
describe('sqlite3沒有裝上', function() {

    //withoutSqlite3, 令sqlite3如同沒有安裝(載入時MODULE_NOT_FOUND), 結束後還原; 改_load而不改_resolveFilename: 同一行程先前載入過者, 其解析結果已有快取
    let withoutSqlite3 = async (fn) => {
        let old = Module._load
        Module._load = function(request, ...rest) {
            if (request === 'sqlite3') {
                throw Object.assign(new Error('Cannot find module \'sqlite3\''), { code: 'MODULE_NOT_FOUND' })
            }
            return old.call(this, request, ...rest)
        }
        try {
            return await fn()
        }
        finally {
            Module._load = old
        }
    }

    it('只列於optionalDependencies, 且package-lock.json與之相同', function() {
        for (let pj of [JSON.parse(fs.readFileSync('./package.json', 'utf8')), JSON.parse(fs.readFileSync('./package-lock.json', 'utf8')).packages['']]) {
            assert.strictEqual(pj.dependencies.sqlite3, undefined)
            assert.ok(/^\^\d+\.\d+\.\d+$/.test(pj.optionalDependencies.sqlite3), String(pj.optionalDependencies.sqlite3))
        }
    })

    it('各函數reject並指明缺少之套件, 七函數另發一次error事件; 建構本身與其他資料庫之建構不受影響', async function() {
        await withoutSqlite3(async () => {
            let w = wo({ url: 'sqlite://:', storage: './test/_tmp/none/no-sqlite3.sqlite', db: 'worm', cl: 'users', fdModels: './models' })
            let evs = []
            w.on('error', (mode, data, err) => evs.push([mode, err]))
            for (let [mode, isEv, fn] of [
                ['select', true, () => w.select()],
                ['insert', true, () => w.insert({ id: 'k1' })],
                ['createStorage', false, () => w.createStorage()],
                ['init', false, () => w.init()],
            ]) {
                evs = []
                let r = await fn().then(() => 'RESOLVE', (err) => String(err.message))
                assert.strictEqual(r, 'Please install sqlite3 package manually', mode)
                assert.deepStrictEqual(evs, isEv ? [[mode, r]] : [])
            }
            assert.ok(wo({ url: 'mssql://u:p@127.0.0.1:1433', db: 'worm', cl: 'users', fdModels: './models' }))
        })
        assert.strictEqual(fs.existsSync('./test/_tmp/none/no-sqlite3.sqlite'), false)
    })

})
