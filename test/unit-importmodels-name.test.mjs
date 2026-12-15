import fs from 'fs'
import assert from 'assert'
import Sequelize from 'sequelize'
import importModels from '../src/importModels.mjs'
import wo from '../src/WOrmReladb.mjs'


//第1204項(rd1204)RD3: importModels之資料表名稱(opt.cl)須為有效檔名(wsemi之isFileName, 另含孤立代理字元), 否則reject固定詞彙, 不解析、不載入資料夾外或他處之檔
//規格句(任務書裁示2):
//  S1 名稱含路徑分隔字元、為.或..、為空、含NUL或孤立代理字元者reject固定詞彙(不回顯名稱), 夾外之js檔不被載入執行(全域旗標不被設定)、夾外之json檔不被解析(sequelize未定義任何model)
//  S2 有效檔名(英數、空白、中文、含點)照常匯入
//  S3 經WOrmReladb(opt.cl)走同一檢核: cl為無效檔名時createStorage reject, 夾外之檔不被執行

let BASE = 'test/_tmp/unit-importmodels-name'
let FD = `${BASE}/models`
let MSG = 'invalid model name: not usable as a file name, no model file loaded'

let modelJs = (name, flag) => `module.exports = function(sequelize, DataTypes) {
    ${flag ? `globalThis.${flag} = 1` : ''}
    return sequelize.define('${name}', { id: { type: DataTypes.STRING, primaryKey: true } }, { tableName: '${name}' })
}
`
let modelJson = (name) => `{ table: '${name}', fields: { id: { type: 'DataTypes.STRING', primaryKey: true } }, options: { tableName: '${name}' } }`

let mkSq = () => new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false, define: { timestamps: false } })

let bad = [
    ['上層穿越(/)', '../evil_rd3'],
    ['上層穿越(反斜線)', '..\\evil_rd3'],
    ['含/', 'a/b'],
    ['含反斜線', 'a\\b'],
    ['空字串', ''],
    ['單點', '.'],
    ['雙點', '..'],
    ['含NUL', 'a\0b'],
    ['孤立高代理', 'a\ud800b'],
    ['孤立低代理', 'a\udc00b'],
    ['絕對路徑', '/abs'],
]


describe('unit-importmodels-name', function() {

    before(function() {
        fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        fs.mkdirSync(FD, { recursive: true })
        //夾外之檔(位於models之上一層): 被載入即現形
        fs.writeFileSync(`${BASE}/evil_rd3.js`, modelJs('evil_rd3', '__RD3'), 'utf8')
        fs.writeFileSync(`${BASE}/evil_rd3.json`, modelJson('evil_rd3'), 'utf8')
        //夾內有效之檔
        for (let n of ['ok x', '使用者', 'a.b', 'plain_1']) {
            fs.writeFileSync(`${FD}/${n}.js`, modelJs(n, ''), 'utf8')
            fs.writeFileSync(`${FD}/${n}.json`, modelJson(n), 'utf8')
        }
    })

    afterEach(function() {
        delete globalThis.__RD3
    })

    after(function() {
        fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })


    describe('S1 無效檔名: reject固定詞彙, 不載入他處之檔', function() {
        for (let type of ['js', 'json']) {
            for (let [label, nm] of bad) {
                it(`${type} ${label}`, async function() {
                    let sq = mkSq()
                    try {
                        let e = null
                        try {
                            await importModels(FD, sq, nm, { type })
                        }
                        catch (err) {
                            e = err
                        }
                        assert.ok(e !== null, '應reject')
                        assert.strictEqual(e.message, MSG, `訊息應為固定詞彙, 實得: ${e && e.message}`)
                        assert.strictEqual(typeof globalThis.__RD3, 'undefined', '夾外之js檔被載入執行')
                        assert.deepStrictEqual(Object.keys(sq.models), [], '夾外之json檔被解析並定義model')
                        if (nm.length > 2) {
                            assert.ok(e.message.indexOf(nm) < 0, '訊息不得回顯名稱')
                        }
                    }
                    finally {
                        await sq.close()
                    }
                })
            }
        }
    })


    describe('S2 有效檔名照常匯入', function() {
        for (let type of ['js', 'json']) {
            for (let nm of ['ok x', '使用者', 'a.b', 'plain_1']) {
                it(`${type} ${nm}`, async function() {
                    let sq = mkSq()
                    try {
                        let ms = await importModels(FD, sq, nm, { type })
                        assert.deepStrictEqual(Object.keys(ms), [nm])
                        assert.strictEqual(ms[nm].tableName, nm)
                    }
                    finally {
                        await sq.close()
                    }
                })
            }
        }
    })


    describe('S4 名稱為__proto__(有效檔名): 回傳物件以自有鍵存放, 不改寫原型(第1204項外審)', function() {
        for (let type of ['js', 'json']) {
            it(`${type}`, async function() {
                fs.writeFileSync(`${FD}/__proto__.${type}`, type === 'js' ? modelJs('__proto__', '') : modelJson('__proto__'), 'utf8')
                let sq = mkSq()
                try {
                    let ms = await importModels(FD, sq, '__proto__', { type })
                    assert.strictEqual(Object.getPrototypeOf(ms), Object.prototype, '原型被改寫')
                    assert.deepStrictEqual(Object.keys(ms), ['__proto__'])
                    assert.strictEqual(Object.values(ms).length, 1)
                    assert.strictEqual(Object.getOwnPropertyDescriptor(ms, '__proto__').value.tableName, '__proto__')
                }
                finally {
                    await sq.close()
                }
            })
        }
    })


    describe('S5 id欄位未設主鍵者補主鍵(patchPk; OR16 以wsemi之isobj判id是否為欄位設定物件)', function() {
        //規格: id為含type之欄位設定物件時保留其設定並補primaryKey; id直接為型別(函式或型別實例, 無type鍵)時包為{type, primaryKey: true}
        let cases = [
            ['欄位設定物件(含type與autoIncrement)', 'id: { type: DataTypes.INTEGER, autoIncrement: true }', (a) => {
                assert.strictEqual(a.autoIncrement, true, '設定物件之其他鍵須保留')
                assert.strictEqual(a.type.key, 'INTEGER')
            }],
            ['直接為型別(函式)', 'id: DataTypes.INTEGER', (a) => {
                assert.strictEqual(a.type.key, 'INTEGER')
            }],
            ['直接為型別實例(物件而無type鍵)', 'id: DataTypes.STRING(10)', (a) => {
                assert.strictEqual(a.type.key, 'STRING')
                assert.strictEqual(a.type._length, 10, '型別實例須整個作為type, 不得展開')
            }],
        ]
        for (let [i, [label, idDef, chk]] of cases.entries()) {
            it(`js: ${label}`, async function() {
                let nm = `idpk_js${i}` //js模型檔經require載入而有模組快取(同路徑只載入一次), 各案須用不同檔名
                fs.writeFileSync(`${FD}/${nm}.js`, `module.exports = function(sequelize, DataTypes) {\n    return sequelize.define('${nm}', { ${idDef}, v: { type: DataTypes.TEXT } }, { tableName: '${nm}' })\n}\n`, 'utf8')
                let sq = mkSq()
                try {
                    let ms = await importModels(FD, sq, nm, { type: 'js' })
                    assert.deepStrictEqual(ms[nm].primaryKeyAttributes, ['id'])
                    assert.strictEqual(ms[nm].rawAttributes.id.primaryKey, true)
                    chk(ms[nm].rawAttributes.id)
                }
                finally {
                    await sq.close()
                }
            })
        }

        it('json: 欄位設定物件(含type與autoIncrement)', async function() {
            let nm = 'idpk_json'
            fs.writeFileSync(`${FD}/${nm}.json`, `{ table: '${nm}', fields: { id: { type: 'DataTypes.INTEGER', autoIncrement: true }, v: { type: 'DataTypes.TEXT' } }, options: { tableName: '${nm}' } }`, 'utf8')
            let sq = mkSq()
            try {
                let ms = await importModels(FD, sq, nm, { type: 'json' })
                assert.deepStrictEqual(ms[nm].primaryKeyAttributes, ['id'])
                assert.strictEqual(ms[nm].rawAttributes.id.autoIncrement, true)
                assert.strictEqual(ms[nm].rawAttributes.id.type.key, 'INTEGER')
            }
            finally {
                await sq.close()
            }
        })

        it('已有任一主鍵設定者不改動(id不補)', async function() {
            let nm = 'idpk_has'
            fs.writeFileSync(`${FD}/${nm}.js`, `module.exports = function(sequelize, DataTypes) {\n    return sequelize.define('${nm}', { id: { type: DataTypes.INTEGER }, k: { type: DataTypes.STRING, primaryKey: true } }, { tableName: '${nm}' })\n}\n`, 'utf8')
            let sq = mkSq()
            try {
                let ms = await importModels(FD, sq, nm, { type: 'js' })
                assert.deepStrictEqual(ms[nm].primaryKeyAttributes, ['k'])
            }
            finally {
                await sq.close()
            }
        })
    })


    describe('S6 opt.pk(預設id): model完全沒有主鍵設定而有該欄者, 於記憶體內補為主鍵, 不寫檔', function() {
        //規格: 只補opt.pk所指之欄; 已有任一主鍵設定、或無該欄者不改動; model檔之內容與修改時間不變
        //      [js欄位, json欄位, pk, 預期主鍵]
        let cases = [
            ['uid未標主鍵而另有非主鍵欄id', ['id', 'uid'], [], 'uid', ['uid']],
            ['未給pk: 取id', ['id', 'uid'], [], undefined, ['id']],
            ['pk非有效字串: 取id', ['id', 'uid'], [], '', ['id']],
            ['已有主鍵id而pk為uid: 不改動', ['id', 'uid'], ['id'], 'uid', ['id']],
            ['pk欄在後而較前之欄已標主鍵: 不成為複合主鍵', ['code', 'uid'], ['code'], 'uid', ['code']],
        ]
        for (let type of ['js', 'json']) {
            for (let [i, [label, cols, pks, pk, exp]] of cases.entries()) {
                it(`${type}: ${label}`, async function() {
                    let nm = `optpk_${type}${i}`
                    let fp = `${FD}/${nm}.${type}`
                    let body = (t) => cols.map((c) => `'${c}': { type: ${t}${pks.includes(c) ? ', primaryKey: true' : ''} }`).join(', ')
                    fs.writeFileSync(fp, type === 'js'
                        ? `module.exports = function(sequelize, DataTypes) {\n    return sequelize.define('${nm}', { ${body('DataTypes.STRING')} }, { tableName: '${nm}' })\n}\n`
                        : `{ table: '${nm}', fields: { ${body('\'DataTypes.STRING\'')} }, options: { tableName: '${nm}' } }`, 'utf8')
                    let c0 = fs.readFileSync(fp, 'utf8')
                    let t0 = fs.statSync(fp).mtimeMs
                    let sq = mkSq()
                    try {
                        let ms = await importModels(FD, sq, nm, { type, pk })
                        assert.deepStrictEqual(ms[nm].primaryKeyAttributes, exp)
                        assert.deepStrictEqual(Object.keys(ms[nm].rawAttributes), cols, '欄位與其順序不變')
                        assert.strictEqual(fs.readFileSync(fp, 'utf8'), c0)
                        assert.strictEqual(fs.statSync(fp).mtimeMs, t0)
                        assert.deepStrictEqual(fs.readdirSync(FD).filter((v) => v.endsWith('.tmp')), [], '不得留下暫存檔')
                    }
                    finally {
                        await sq.close()
                    }
                })
            }
        }

        it('經WOrmReladb(opt.pk): model無id欄亦無主鍵設定, 以opt.pk為主鍵而可存取, 不自行加上資料表所無之id欄', async function() {
            let nm = 'optpk_wo'
            fs.writeFileSync(`${FD}/${nm}.js`, `module.exports = function(sequelize, DataTypes) {\n    return sequelize.define('${nm}', { uid: { type: DataTypes.STRING }, v: { type: DataTypes.TEXT } }, { tableName: '${nm}' })\n}\n`, 'utf8')
            let w = wo({ url: 'sqlite://u:p@:', db: 'worm', cl: nm, fdModels: FD, storage: `${BASE}/optpk.sqlite`, modelType: 'js', pk: 'uid' })
            await w.createStorage()
            await w.insert([{ uid: 'a', v: '1' }, { uid: 'b', v: '2' }])
            let rs = await w.select({})
            assert.deepStrictEqual(rs.sort((a, b) => a.uid < b.uid ? -1 : 1), [{ uid: 'a', v: '1' }, { uid: 'b', v: '2' }])
            assert.deepStrictEqual(await w.selectByPk('b'), { uid: 'b', v: '2' })
            let r = await w.insert([{ uid: 'a', v: '9' }])
            assert.strictEqual(r.nInserted, 0, '同主鍵不得重複寫入')
        })
    })


    describe('S3 經WOrmReladb(opt.cl)走同一檢核', function() {
        it('cl為上層穿越: createStorage reject, 夾外之js檔不被執行', async function() {
            let w = wo({ url: 'sqlite://u:p@:', db: 'worm', cl: '../evil_rd3', fdModels: FD, storage: `${BASE}/s.sqlite`, modelType: 'js' })
            let e = null
            try {
                await w.createStorage()
            }
            catch (err) {
                e = err
            }
            assert.ok(e !== null, '應reject')
            assert.strictEqual(typeof globalThis.__RD3, 'undefined', '夾外之js檔被載入執行')
            assert.ok(!fs.existsSync(`${BASE}/s.sqlite`) || fs.statSync(`${BASE}/s.sqlite`).size === 0, '不應建立資料表')
        })
    })

})
