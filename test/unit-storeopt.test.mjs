import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import Sequelize from 'sequelize'
import wo from '../src/WOrmReladb.mjs'
import { badVals, badOpts, locNames, runCode, rootOf } from './tools/storeOptCases.mjs'


//儲存位置與連線目標之設定(統一規格T14, 帳本R40):
//  規則1 opt.url、opt.db、opt.cl、opt.storage、opt.fdModels: undefined、null為未給而取預設; 給了而不是有內容之字串者, 建構時同步拋invalid opt.<鍵>: must be a non-empty string; 不論資料庫種類是否用到該鍵
//  規則2 opt本身: undefined、null取全部預設; 給了而不是物件者拋invalid opt: must be an object; 類別實例、無原型物件等照收, 繼承之鍵照讀
//  規則3 先於建立Sequelize、任何連線與任何檔案; 訊息為固定詞彙(逐案比對全文, 故不含輸入值)
//  規則4 不可讀者與含孤立代理字元者之訊息不變, 同時多個不合格者之回報次序不變; 每鍵只讀一次
//  規則5 其餘鍵給了而型別不符者仍忽略並用預設
//  規則6 opt.storage、opt.fdModels之任一段以點結尾者拋invalid opt.<鍵>: must not end with a dot; opt.url、opt.db、opt.cl不組成路徑, 照收
//  規則8 opt.storage之最末段(檔名)以半形空白結尾者拋invalid opt.storage: must not end with a space; 資料夾之名稱照收, 以file:開頭者不套; opt.fdModels照收
//  規則7 opt.storage以file:開頭者照收(不套規則6), 仍經path.resolve; ':memory:'於sqlite仍拒絕, 於其他種類照收
//無效值與取預設之案皆於子行程內執行, 其工作目錄為自建之空夾; 不連線, 只開啟夾內之sqlite檔
describe('storeopt', function() {
    let root = rootOf('storeopt')
    let src = new URL('../src/WOrmReladb.mjs', import.meta.url).href
    let locs = {
        sqlite: { url: 'sqlite://:', db: 'd', cl: 'c', storage: './s.db', fdModels: './fd' },
        mssql: { url: 'mssql://u:p@127.0.0.2:1', db: 'd', cl: 'c', storage: './s.db', fdModels: './fd' },
    }
    let keys = ['url', 'db', 'cl', 'storage', 'fdModels']
    let uris = ['file:m.db', 'file:./m.db', 'file:../m.db', 'file:a/m.db', 'file:m.', 'file:a./m.db', 'file::memory:', 'file::memory:?cache=shared', 'file:m?mode=memory&cache=shared', 'file:///m.db']
    let spaces = ['k ', ' ', 'k  ', 'a/k ', 'a\\k ', './k ', 'a /k ', 'k. ', 'k /', 'k /.', 'k /x/..', 'c:k ']
    let noSpaces = ['a /k', ' /k', ' k', 'k .db', 'k\t', 'k\u3000', 'k /..', 'file:k ', 'file: ', 'file:a/k ']
    let dirUri = path.join(root, 'uri')
    let nDir = 0
    let bad = null

    //mkDir, 每案一個夾, 內有models資料夾與其中之model檔(名稱為相對路徑, 不含副檔名)
    let mkDir = (...models) => {
        let d = path.join(root, `c${nDir++}`)
        fs.mkdirSync(d, { recursive: true })
        for (let m of models) {
            fs.mkdirSync(path.join(d, path.dirname(m)), { recursive: true })
            fs.writeFileSync(path.join(d, `${m}.js`), `module.exports = (sequelize, DataTypes) => sequelize.define('${path.basename(m)}', { id: { type: DataTypes.STRING, primaryKey: true } }, { tableName: 't' })`, 'utf8')
        }
        return d
    }

    before(function() {
        fs.rmSync(root, { recursive: true, force: true })
        for (let k of ['sqlite', 'mssql', 'uri']) {
            fs.mkdirSync(path.join(root, k), { recursive: true })
        }
        bad = runCode(src, root, `
            let { watch, tryAll } = await import(${JSON.stringify(new URL('./tools/storeOptWatch.mjs', import.meta.url).href)})
            let locs = ${JSON.stringify(locs)}
            let ww = watch(WOrm)
            let one = async (...args) => {
                try {
                    await ww.W(...args).close()
                }
                catch (err) {
                    return err.message
                }
                return ww.conns.at(-1)
            }
            r = {}
            for (let k of ['sqlite', 'mssql']) {
                r[k] = await tryAll(ww, ${JSON.stringify(root)} + '/' + k, locs[k])
            }
            process.chdir(${JSON.stringify(dirUri)})
            let nul = { url: null, db: null, cl: null, storage: null, fdModels: null }
            r.valid = [await one(locs.sqlite), await one(locs.mssql)]
            r.def = [await one(), await one(undefined), await one(null), await one({}), await one(nul)]
            r.uri = []
            for (let storage of ${JSON.stringify(uris)}) {
                r.uri.push(await one({ ...locs.sqlite, storage }))
            }
            r.spaces = []
            for (let storage of ${JSON.stringify([...spaces, ...noSpaces])}) {
                r.spaces.push([await one({ ...locs.sqlite, storage }), await one({ ...locs.mssql, storage }), (await import('fs')).readdirSync('.')])
            }
            r.mem = [await one({ ...locs.sqlite, storage: ':memory:' }), await one({ ...locs.mssql, storage: ':memory:' })]`)
    })

    after(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })

    it('a valid opt uses the target it names (the stand-in sees connections)', function() {
        let fp = path.join(dirUri, 's.db')
        assert.deepEqual(bad.valid, [['sqlite :null d', fp], ['mssql 127.0.0.2:1 d', fp]])
    })

    for (let kind of ['sqlite', 'mssql']) {
        describe(kind, function() {

            for (let key of keys) {
                for (let [nm] of badVals) {
                    it(`opt.${key} is ${nm}: throws, no connection and nothing created`, function() {
                        assert.deepEqual(bad[kind][`opt.${key} is ${nm}`], [`invalid opt.${key}: must be a non-empty string`, [], []])
                    })
                }

                it(`opt.${key} has a lone surrogate: throws, no connection and nothing created`, function() {
                    let nm = ['url', 'db', 'cl'].includes(key) ? `opt.${key} has a lone surrogate` : `opt.${key} is a lone surrogate`
                    assert.deepEqual(bad[kind][nm], [`invalid opt.${key}: string contains lone surrogate`, [], []])
                })
            }

            for (let key of ['storage', 'fdModels']) {
                for (let [v, isBad] of locNames) {
                    let nm = `opt.${key} is ${JSON.stringify(v)}`
                    if (key === 'storage' && v.endsWith(' ')) {
                        it(`${nm}: throws, no connection and nothing created`, function() {
                            assert.deepEqual(bad[kind][nm], ['invalid opt.storage: must not end with a space', [], []])
                        })
                        continue
                    }
                    if (isBad) {
                        it(`${nm}: throws, no connection and nothing created`, function() {
                            assert.deepEqual(bad[kind][nm], [`invalid opt.${key}: must not end with a dot`, [], []])
                        })
                        continue
                    }
                    it(`${nm}: accepted`, function() {
                        let [r, , conn] = bad[kind][nm]
                        assert.equal(r, 'constructed')
                        assert.equal(conn.length, 2)
                    })
                }
            }

            for (let [nm] of badOpts) {
                it(`opt is ${nm}: throws, no connection and nothing created`, function() {
                    assert.deepEqual(bad[kind][`opt is ${nm}`], ['invalid opt: must be an object', [], []])
                })
            }

        })
    }

    for (let [nm, t] of [['object', {}], ['function', () => {}]]) {
        it(`opt is a revoked Proxy of a ${nm}: still reported as unreadable`, function() {
            let { proxy, revoke } = Proxy.revocable(t, {})
            revoke()
            assert.throws(() => wo(proxy), (err) => err.message === 'invalid opt: must be a readable value')
        })
    }

    for (let [i, nm] of ['not given', 'undefined', 'null', 'an empty object', 'an object whose keys are all null'].entries()) {
        it(`opt is ${nm}: the default url, db and storage are used`, function() {
            assert.deepEqual(bad.def[i], ['mssql localhost:1433 worm', path.join(dirUri, 'worm.db')])
        })
    }

    for (let v of ['undefined', 'null']) {
        it(`opt.cl, opt.storage and opt.fdModels are ${v}: not given, the defaults are used`, function() {
            let d = mkDir('models/test')
            let r = runCode(src, d, `
                let w = WOrm({ url: 'sqlite://:', cl: ${v}, storage: ${v}, fdModels: ${v} })
                await w.createStorage()
                await w.insert({ id: 'a' })
                r = await w.select()`)
            assert.deepEqual(r, [{ id: 'a' }])
            assert.deepEqual(fs.readdirSync(d).sort(), ['models', 'worm.db'])
        })
    }

    for (let [i, v] of uris.entries()) {
        it(`opt.storage is ${JSON.stringify(v)}: accepted, resolved as a path as before`, function() {
            assert.deepEqual(bad.uri[i], ['sqlite :null d', path.resolve(dirUri, v)])
        })
    }

    for (let [i, v] of [...spaces, ...noSpaces].entries()) {
        let isBad = i < spaces.length
        it(`opt.storage is ${JSON.stringify(v)}: ${isBad ? 'the file name ends with a space, throws for every dialect' : 'accepted'}, nothing created`, function() {
            let [a, b, files] = bad.spaces[i]
            let msg = 'invalid opt.storage: must not end with a space'
            let fp = path.resolve(dirUri, v)
            assert.deepEqual([a, b], isBad ? [msg, msg] : [['sqlite :null d', fp], ['mssql 127.0.0.2:1 d', fp]])
            assert.deepEqual(files, [])
        })
    }

    it('opt.storage starts with "file:" and has a lone surrogate: refused with the same message as before', function() {
        for (let kind of ['sqlite', 'mssql']) {
            assert.throws(() => wo({ ...locs[kind], storage: 'file:a\uD800' }), (err) => err.message === 'invalid opt.storage: string contains lone surrogate')
        }
    })

    it('opt.storage is "file:m.db": data is kept across calls', function() {
        let r = runCode(src, mkDir('fd/c'), `
            let w = WOrm({ url: 'sqlite://:', cl: 'c', storage: 'file:m.db', fdModels: './fd' })
            await w.createStorage()
            await w.insert({ id: 'a' })
            r = await w.select()`)
        assert.deepEqual(r, [{ id: 'a' }])
    })

    it('opt.storage is ":memory:": refused for sqlite with the same message as before, accepted for others', function() {
        assert.equal(bad.mem[0], 'invalid opt.storage: must be a file path, an in-memory database is not supported')
        assert.deepEqual(bad.mem[1], ['mssql 127.0.0.2:1 d', path.join(dirUri, ':memory:')])
    })

    it('opt.url, opt.db and opt.cl are not paths: names ending with a dot are not refused by this rule', function() {
        for (let v of ['k.', 'a./b', '...']) {
            assert.throws(() => wo({ ...locs.mssql, url: v }), (err) => err.message === 'invalid dialect in opt.url, opt.url[***]')
            assert.equal(typeof wo({ ...locs.mssql, db: v, cl: v }).select, 'function')
        }
    })

    it('several invalid keys: unreadable values first, then db, cl, url, storage, fdModels', function() {
        let revoked = () => {
            let { proxy, revoke } = Proxy.revocable({}, {})
            revoke()
            return proxy
        }
        let first = (o) => {
            try {
                wo({ ...locs.sqlite, ...o })
            }
            catch (err) {
                return err.message
            }
        }
        let order = ['db', 'cl', 'url', 'storage', 'fdModels']
        for (let i = 0; i < order.length - 1; i++) {
            let o = Object.fromEntries(order.slice(i).map((k) => [k, 'a\uD800']))
            assert.equal(first(o), `invalid opt.${order[i]}: string contains lone surrogate`)
        }
        assert.equal(first({ db: 'a\uD800', storage: revoked() }), 'invalid opt.storage: must be a readable value')
        assert.equal(first({ db: 5, pk: revoked() }), 'invalid opt.pk: must be a readable value')
        assert.equal(first({ url: 'x://a', fdModels: 5 }), 'invalid opt.fdModels: must be a non-empty string')
    })

    //used, 建構後建表並寫入一列, 回傳所採用之[種類 資料庫, 夾內之項目]; 讀不到指定之model檔者createStorage即reject
    let used = async(d, opt) => {
        let seen = []
        Sequelize.addHook('beforeInit', 'storeopt', (cfg, o) => {
            seen.push(`${o.dialect} ${cfg.database}`)
        })
        try {
            let w = wo(opt)
            await w.createStorage()
            assert.deepEqual(await w.insert({ id: 'a' }), { n: 1, nInserted: 1, ok: 1 })
        }
        finally {
            Sequelize.removeHook('beforeInit', 'storeopt')
        }
        return [...new Set(seen), ...fs.readdirSync(d).sort()]
    }

    //照收之物件, 其各鍵皆須採用
    class Cfg {
        constructor(o) {
            this.o = o
        }
    }
    for (let k of keys) {
        Object.defineProperty(Cfg.prototype, k, {
            get() {
                return this.o[k]
            }
        })
    }
    class Tagged extends Cfg {
        get [Symbol.toStringTag]() {
            return 'Tagged'
        }
    }
    for (let [nm, mk] of [
        ['plain object', (o) => o],
        ['object without prototype', (o) => Object.assign(Object.create(null), o)],
        ['object inheriting the keys', (o) => Object.create(o)],
        ['class instance with getters', (o) => new Cfg(o)],
        ['class instance with its own tag', (o) => new Tagged(o)],
        ['Proxy of a plain object', (o) => new Proxy(o, {})],
        ['module namespace', (o) => import(`data:text/javascript,${encodeURIComponent(keys.map((k) => `export let ${k} = ${JSON.stringify(o[k])}`).join('\n'))}`)],
        ['object whose tag cannot be read', (o) => Object.defineProperty(o, Symbol.toStringTag, {
            get() {
                throw new Error('a')
            }
        })],
    ]) {
        it(`opt is a ${nm}: its url, db, cl, storage and fdModels are used`, async function() {
            let d = mkDir('fd/c')
            let opt = await mk({ ...locs.sqlite, storage: path.join(d, 's.db'), fdModels: path.join(d, 'fd') })
            assert.deepEqual(await used(d, opt), ['sqlite d', 'fd', 's.db'])
        })
    }

    it('each key is read once', function() {
        let log = []
        let o = {}
        for (let k of keys) {
            Object.defineProperty(o, k, {
                get: () => {
                    log.push(k)
                    return locs.mssql[k]
                }
            })
        }
        wo(o)
        assert.deepEqual(log.sort(), [...keys].sort())
    })

    it('other options of a wrong type are still ignored', async function() {
        let d = mkDir('fd/c')
        let opt = { ...locs.sqlite, storage: path.join(d, 's.db'), fdModels: path.join(d, 'fd'), modelType: 5, logging: 'yes', pk: 0, autoGenPk: 'x', useStable: 1, useEncryption: 'y', logDetail: 1, funLog: 'f' }
        assert.deepEqual(await used(d, opt), ['sqlite d', 'fd', 's.db'])
    })

})
