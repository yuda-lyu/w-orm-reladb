import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import Sequelize from 'sequelize'
import wo from '../src/WOrmReladb.mjs'
import { startFakeTds, ENC, TDS } from './tools/fakeTds.mjs'


//spec: sgud/rule/rulebook_errmsg.md 之 R47(連線或認證失敗者不留開啟之連線)
//  mssql: 伺服器回錯誤而不斷線(假TDS伺服器)時, 不論失敗於交握或登入, 失敗回報後該連線即由驅動關閉, 不待sequelize關閉
//  sqlite: 檔案不是資料庫者, 各函數回報失敗後該檔即可刪除(Windows上開啟中之資料庫檔無法刪除)
//本檔不需docker; 其餘方言之驅動不在本套件之開發相依內, 不於此驗


let root = path.resolve('./test/_tmp/api-connfail')

//waitClosed, 等候開啟中之連線數為0, 逾時回傳其數
let waitClosed = async (s) => {
    for (let i = 0; i < 100 && s.nOpen() > 0; i++) {
        await new Promise((resolve) => setTimeout(resolve, 20))
    }
    return s.nOpen()
}

let OPS = [
    ['select', (w) => w.select({})],
    ['selectByPk', (w) => w.selectByPk('a')],
    ['insert', (w) => w.insert({ id: 'a', name: 'x' })],
    ['insertBulk', (w) => w.insertBulk([{ id: 'a', name: 'x' }])],
    ['save', (w) => w.save([{ id: 'a', name: 'x' }])],
    ['del', (w) => w.del([{ id: 'a' }])],
    ['delAll', (w) => w.delAll({})],
    ['createStorage', (w) => w.createStorage()],
]


describe('R47 連線或認證失敗者不留開啟之連線', function() {

    let withServer = async (o, fn) => {
        let s = await startFakeTds(o)
        try {
            return await fn(s)
        }
        finally {
            await s.close()
        }
    }

    it('mssql, 伺服器回登入失敗而不斷線: 驅動於回報後自行關閉, 不待sequelize關閉', async function() {
        await withServer({ enc: ENC.NOT_SUP, keepOnLogin: true }, async (s) => {
            //R21-8 encrypt:false: 假伺服器不實作加密, 須不加密才走得到登入; 本套件之連線選項不外露此設定
            let sq = new Sequelize('worm', 'u', 'p', { dialect: 'mssql', host: '127.0.0.1', port: s.port, logging: false, dialectOptions: { options: { encrypt: false } } })
            let err = await sq.authenticate().then(() => null, (e) => e)
            assert.equal(err.name, 'SequelizeAccessDeniedError')
            assert.deepEqual(s.seen.types, [TDS.PRELOGIN, TDS.LOGIN7], '前提: 失敗於登入')
            assert.equal(await waitClosed(s), 0)
            await sq.close()
        })
    })

    for (let [op, fn] of OPS) {
        it(`mssql ${op}, 失敗於交握而伺服器不斷線: 回報後開啟中之連線為0`, async function() {
            await withServer({ enc: ENC.NOT_SUP }, async (s) => {
                let w = wo({ url: `mssql://u:p@127.0.0.1:${s.port}`, db: 'worm', cl: 'users', fdModels: './models' })
                w.on('error', () => {})
                await assert.rejects(fn(w))
                assert.ok(s.seen.conns > 0, '前提: 有連線')
                assert.equal(await waitClosed(s), 0)
            })
        })
    }

    describe('sqlite', function() {

        before(function() {
            fs.mkdirSync(root, { recursive: true })
        })

        after(function() {
            fs.rmSync(root, { recursive: true, force: true })
        })

        for (let [op, fn] of OPS) {
            it(`sqlite ${op}, 檔案不是資料庫: 回報後即可刪除該檔`, async function() {
                let fp = path.join(root, `${op}.sqlite`)
                fs.writeFileSync(fp, Buffer.alloc(8192, 'not a database '))
                let w = wo({ url: 'sqlite://', storage: fp, cl: 'users', fdModels: './models' })
                w.on('error', () => {})
                let r = await fn(w).then((v) => ({ v }), (err) => ({ err }))
                assert.ok(r.err !== undefined || (r.v.length > 0 && r.v.every((v) => v.ok === 0)), JSON.stringify(r)) //回空陣列者不算回報失敗
                fs.unlinkSync(fp)
                assert.equal(fs.existsSync(fp), false)
            })
        }

    })

})
