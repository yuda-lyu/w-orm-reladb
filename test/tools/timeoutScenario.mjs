//子行程情境(供api-timeout): 以真tedious(經sequelize)對不回應之假伺服器同時呼叫各公開函數, 回報各自所得與經過時間(rulebook R49)
//須獨立行程: 未處理之拒絕、未關閉之連線與計時器只在行程層級看得出(離開碼非0、行程不結束)
//用法: node timeoutScenario.mjs <JSON規格>; 規格 { at, fdModels, fdOut, connectTimeoutMs, queryTimeoutMs, only, muteText }
//  at        不回應之階段, 見fakeTds之startMuteTds
//  only      只跑所列之函數, 未給者為全部
//  muteText  只有語句文字等於此者不回應, 未給者為全部
//輸出: 一行'RESULT:<JSON>', 為{ rs, nOpen }: rs之各鍵為函數名, 值為{ ms, v }或{ ms, err: { name, message, code, parentCode } }; nOpen為全部落定後假伺服器端仍開啟之連線數
import wo from '../../src/WOrmReladb.mjs'
import { startMuteTds } from './fakeTds.mjs'


let { at, fdModels, fdOut, connectTimeoutMs, queryTimeoutMs, only = null, muteText = null } = JSON.parse(process.argv[2])

let srv = await startMuteTds({ at, isMute: (text) => muteText === null || text === muteText })

let two = () => [{ id: 'a' }, { id: 'b' }]
let funs = {
    select: (w) => w.select(),
    selectByPk: (w) => w.selectByPk('a'),
    insert: (w) => w.insert(two()),
    insertBulk: (w) => w.insertBulk(two()),
    save: (w) => w.save({ id: 'a' }),
    del: (w) => w.del({ id: 'a' }),
    delAll: (w) => w.delAll(),
    createStorage: (w) => w.createStorage(),
    genTransaction: async (w) => {
        let si = await w.init() //開於init()之實例, 不連線
        try {
            return await w.genTransaction()
        }
        finally {
            await si.close()
        }
    },
    genModelsByDB: (w) => w.genModelsByDB({ username: 'u', password: 'pw12', dialect: 'mssql', host: '127.0.0.1', port: srv.port, db: 'worm', fdModels: fdOut }),
}

let rs = {}
await Promise.all((only ?? Object.keys(funs)).map(async (k) => {
    //useStable, 佇列為行程內共用而使各函數依序執行, 故不用
    let w = wo({ url: `mssql://u:pw12@127.0.0.1:${srv.port}`, db: 'worm', cl: 'users', fdModels, useStable: false, connectTimeoutMs, queryTimeoutMs, funLog: () => {} })
    w.on('error', () => {})
    let t = Date.now()
    let r = await funs[k](w).then((v) => ({ v }), (err) => ({ err: { name: err?.name, message: err?.message ?? String(err), code: err?.code, parentCode: err?.parent?.code } }))
    rs[k] = { ms: Date.now() - t, ...r }
}))

//等連線於伺服器端關閉, 至多5秒
for (let i = 0; i < 100 && srv.nOpen() > 0; i++) {
    await new Promise((resolve) => setTimeout(resolve, 50))
}
let nOpen = srv.nOpen()
console.log(`RESULT:${JSON.stringify({ rs, nOpen })}`)
await srv.close()
