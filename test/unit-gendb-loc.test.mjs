import assert from 'assert/strict'
import fs from 'fs'
import path from 'path'
import { badVals, locNames, runCode, rootOf } from './tools/storeOptCases.mjs'


//genModelsByDB之儲存位置與連線目標(帳本R40規則9):
//  9a option.db、option.fdModels、option.storage: undefined、null為未給, 依序取建構之opt.db、opt.fdModels與'./worm.db'
//  9b 給了而不是有內容之字串者拒絕: invalid option.<鍵>: must be a non-empty string; 不可讀者為must be a readable value, 含孤立代理字元者為string contains lone surrogate
//  9c fdModels之任一段以點結尾者拒絕: must not end with a dot; storage比照建構(以點結尾、最末段以空白結尾, file:開頭者不套; sqlite另拒絕含NUL者與':memory:')
//  9d 拒絕一律為同步拋出, 先於任何連線與建立資料夾; 訊息為固定詞彙(逐案比對全文); 多個不合格者依db、fdModels、storage之次序回報
//全部案於子行程內執行, 其工作目錄為自建之空夾; 除最後一案外Sequelize為替身(見storeOptWatch), 只記錄而不連線、不開檔
describe('gendb-loc', function() {
    let root = rootOf('gendb-loc')
    let src = new URL('../src/WOrmReladb.mjs', import.meta.url).href
    let tool = (f) => JSON.stringify(new URL(`./tools/${f}`, import.meta.url).href)
    let keys = ['db', 'fdModels', 'storage']
    let R = null

    //names, 組成路徑之名稱與應有之原因(null為照收)
    let dot = 'must not end with a dot'
    let space = 'must not end with a space'
    let names = {
        fdModels: [...locNames.map(([v, isBad]) => [v, isBad ? dot : null]), ['a/k ', null]],
        storage: [
            ...locNames.map(([v, isBad]) => [v, isBad ? dot : (v.endsWith(' ') ? space : null)]),
            ['a/k ', space],
            ['a\\k ', space],
            ['k /', space],
            ['file:k ', null],
            ['file:k.', null],
        ],
    }

    before(function() {
        fs.rmSync(root, { recursive: true, force: true })
        fs.mkdirSync(root, { recursive: true })
        R = runCode(src, root, `
            let fs = await import('fs')
            let { badVals } = await import(${tool('storeOptCases.mjs')})
            let { watch } = await import(${tool('storeOptWatch.mjs')})
            let { conns } = watch(WOrm)
            let revoked = () => {
                let { proxy, revoke } = Proxy.revocable({}, {})
                revoke()
                return proxy
            }
            let n = 0
            r = {}
            let run = async (name, option, dialect = 'sqlite') => {
                let d = ${JSON.stringify(root)} + '/c' + n++
                fs.mkdirSync(d)
                process.chdir(d)
                let w = WOrm({ url: 'sqlite://:', db: 'd0', cl: 'c', storage: './s0.db', fdModels: './fd0' })
                conns.push([])
                let res = null
                try {
                    let pm = w.genModelsByDB({ dialect, host: '127.0.0.2', port: 1, ...option })
                    res = 'promise'
                    await pm.catch(() => {})
                }
                catch (err) {
                    res = [err.constructor === Error, err.message]
                }
                r[name] = [res, conns.at(-1), fs.readdirSync(d), d]
            }
            for (let key of ${JSON.stringify(keys)}) {
                for (let [nm, mk] of badVals) {
                    await run(key + ' ' + nm, { [key]: mk() })
                    await run('mssql ' + key + ' ' + nm, { [key]: mk() }, 'mssql')
                }
                await run(key + ' unreadable', { [key]: revoked() })
                await run(key + ' lone', { [key]: 'a\\uD800' })
                await run(key + ' undefined', { [key]: undefined })
                await run(key + ' null', { [key]: null })
            }
            for (let [key, vs] of Object.entries(${JSON.stringify(names)})) {
                for (let [v] of vs) {
                    await run(key + ' is ' + v, { [key]: v })
                    await run('mssql ' + key + ' is ' + v, { [key]: v }, 'mssql')
                }
            }
            await run('not given', {})
            await run('given', { db: 'd1', fdModels: './fd1', storage: './s1.db' })
            await run('db k.', { db: 'k.' })
            for (let dialect of ['sqlite', 'mssql']) {
                await run(dialect + ' NUL', { storage: 'a\\u0000b' }, dialect)
                await run(dialect + ' memory', { storage: ':memory:' }, dialect)
            }
            await run('all', { db: 5, fdModels: 5, storage: 5 })
            await run('fdModels and storage', { fdModels: 'k.', storage: 'k ' })
            process.chdir(${JSON.stringify(root)})`)
    })

    after(function() {
        fs.rmSync(root, { recursive: true, force: true })
    })

    //isRefused, 同步拋出固定訊息, 沒有連線也沒有建出項目
    let isRefused = (name, msg) => {
        assert.deepEqual(R[name].slice(0, 3), [[true, msg], [], []])
    }

    //isUsed, 回傳Promise, 且所用之資料庫名稱與sqlite檔為db與storage
    let isUsed = (name, db, storage) => {
        let [res, conn, , d] = R[name]
        assert.equal(res, 'promise')
        assert.equal(conn[0].split(' ').at(-1), db)
        assert.equal(conn[1], path.resolve(d, storage))
    }

    it('9a not given: opt.db of the constructor and "./worm.db" are used; given values win (the stand-in sees connections)', function() {
        isUsed('not given', 'd0', './worm.db')
        isUsed('given', 'd1', './s1.db')
        isUsed('db k.', 'k.', './worm.db')
        for (let key of keys) {
            for (let v of ['undefined', 'null']) {
                isUsed(`${key} ${v}`, 'd0', './worm.db')
            }
        }
    })

    for (let key of keys) {
        for (let [nm] of badVals) {
            it(`9b option.${key} is ${nm}: throws, no connection and nothing created`, function() {
                isRefused(`${key} ${nm}`, `invalid option.${key}: must be a non-empty string`)
                isRefused(`mssql ${key} ${nm}`, `invalid option.${key}: must be a non-empty string`)
            })
        }

        it(`9b option.${key} can not be read or has a lone surrogate: throws, no connection and nothing created`, function() {
            isRefused(`${key} unreadable`, `invalid option.${key}: must be a readable value`)
            isRefused(`${key} lone`, `invalid option.${key}: string contains lone surrogate`)
        })
    }

    for (let [key, vs] of Object.entries(names)) {
        for (let [v, why] of vs) {
            it(`9c option.${key} is ${JSON.stringify(v)}: ${why === null ? 'accepted' : 'throws, no connection and nothing created'}`, function() {
                for (let name of [`${key} is ${v}`, `mssql ${key} is ${v}`]) {
                    if (why === null) {
                        isUsed(name, 'd0', key === 'storage' ? v : './worm.db')
                    }
                    else {
                        isRefused(name, `invalid option.${key}: ${why}`)
                    }
                }
            })
        }
    }

    it('9c option.storage has a NUL or is ":memory:": refused for sqlite as in the constructor, accepted for others', function() {
        isRefused('sqlite NUL', 'invalid option.storage: string contains NUL')
        isRefused('sqlite memory', 'invalid option.storage: must be a file path, an in-memory database is not supported')
        assert.deepEqual(R['mssql NUL'].slice(0, 3), ['promise', [], []]) //由產生器自己拒絕(reject)
        isUsed('mssql memory', 'd0', ':memory:')
    })

    it('9d several invalid keys: db, then fdModels, then storage', function() {
        isRefused('all', 'invalid option.db: must be a non-empty string')
        isRefused('fdModels and storage', 'invalid option.fdModels: must not end with a dot')
    })

    it('9a option.storage and option.fdModels are undefined or null: the tables of "./worm.db" are written to opt.fdModels of the constructor (real sqlite)', function() {
        let d = path.join(root, 'real')
        fs.mkdirSync(path.join(d, 'models'), { recursive: true })
        fs.writeFileSync(path.join(d, 'models/users.js'), 'module.exports = (sequelize, DataTypes) => sequelize.define(\'users\', { id: { type: DataTypes.STRING, primaryKey: true } }, { tableName: \'users\' })', 'utf8')
        let r = runCode(src, d, `
            let fs = await import('fs')
            await WOrm({ url: 'sqlite://:', cl: 'users' }).createStorage()
            r = []
            for (let v of [undefined, null]) {
                let fd = './out' + r.length
                let { tables } = await WOrm({ url: 'sqlite://:', cl: 'users', fdModels: fd }).genModelsByDB({ dialect: 'sqlite', storage: v, fdModels: v, db: v })
                r.push([Object.keys(tables), fs.existsSync(fd + '/users.js')])
            }`)
        assert.deepEqual(r, [[['users'], true], [['users'], true]])
    })

})
