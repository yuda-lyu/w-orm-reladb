import fs from 'fs'
import path from 'path'
import wo from '../../src/WOrmReladb.mjs'


//evtScenario, 監聽函數出錯之情境(於子行程執行, 供計數未處理之拒絕; 不帶.test.中綴)
//用法: node evtScenario.mjs <暫存夾>; 最後一行為RESULT加JSON: { cases: [{ name, r, base, got, logs }], nUnhandled }
//cases之各項: r為該操作之結果, base為沒有監聽函數時之結果, got為各監聽函數所得之次數與引數, logs為診斷輸出(funLog)


let fd = path.resolve(process.argv[2])
let nUnhandled = 0
process.on('unhandledRejection', () => {
    nUnhandled++
})

fs.mkdirSync(fd, { recursive: true })
fs.writeFileSync(path.join(fd, 'evrow.js'), [
    'module.exports = function(sequelize, DataTypes) {',
    '    return sequelize.define(\'evrow\', {',
    '        id: { type: DataTypes.STRING, allowNull: false, primaryKey: true },',
    '        name: { type: DataTypes.STRING, allowNull: true },',
    '    }, { tableName: \'evrow\' })',
    '}',
    '',
].join('\n'), 'utf8')

let logs = []
let mk = (ex) => wo({ url: 'sqlite://:', db: 'worm', cl: 'evrow', fdModels: fd, storage: path.join(fd, 'ev.sqlite'), funLog: (lb, safe, detail) => logs.push([lb, safe, detail && detail.message]), ...ex })
let settle = (pm) => pm.then((v) => ({ v })).catch((err) => ({ err: String((err && err.message) || err) }))
let turn = () => new Promise((resolve) => setImmediate(resolve))
let adm = mk({})
adm.on('error', () => {})
await adm.createStorage()

//OPS, [名稱, 事件, 事件之操作別, 執行]; 各次以相同之資料庫內容開始
let OPS = [
    ['insert', 'change', 'insert', (w, o) => w.insert([{ id: 'n1' }, { id: 'n2' }], o)],
    ['insertBulk', 'change', 'insertBulk', (w, o) => w.insertBulk([{ id: 'n1' }], o)],
    ['save', 'change', 'save', (w, o) => w.save([{ id: 'a', name: 'y' }], o)],
    ['save之新增', 'change', 'insert', (w, o) => w.save([{ id: 'n1' }, { id: 'n2' }], o)],
    ['del', 'change', 'del', (w, o) => w.del([{ id: 'a' }], o)],
    ['delAll', 'change', 'delAll', (w, o) => w.delAll({ id: 'a' }, o)],
    ['select之整批錯誤', 'error', 'select', (w, o) => w.select({ $where: 1 }, o)],
    ['selectByPk之整批錯誤', 'error', 'selectByPk', (w, o) => w.selectByPk('a', {
        ...o,
        get instance() {
            throw new Error('x')
        }
    })],
    ['insertBulk之整批錯誤', 'error', 'insertBulk', (w, o) => w.insertBulk([{ id: 'a' }], o)],
    ['save之逐筆錯誤', 'error', 'save', (w, o) => w.save([{ id: {} }, { id: 'n1' }, { id: [] }], o)],
    ['del之逐筆錯誤', 'error', 'del', (w, o) => w.del([{}, { id: 'a' }, { id: null }], o)],
]

//KINDS, 監聽函數之種類: 依序登記之各函數
let sync = () => {
    throw new Error('sync boom')
}
let rej = async () => {
    throw new Error('async boom')
}
let ok = () => 'fine'
let KINDS = {
    '一個, 同步拋錯': [['on', sync]],
    '一個, async拒絕': [['on', rej]],
    '第一個同步拋錯, 第二個照收': [['on', sync], ['on', ok]],
    '第一個async拒絕, 第二個同步拋錯, 第三個照收': [['on', rej], ['on', sync], ['on', ok]],
    'once同步拋錯, once async拒絕, once照收': [['once', sync], ['once', rej], ['once', ok]],
}

let reset = async () => {
    await adm.delAll()
    await adm.insert([{ id: 'a', name: 'x' }, { id: 'b', name: 'x' }])
}

let cases = []
for (let [op, ev, mode, fn] of OPS) {
    for (let isTx of [false, true]) {
        if (isTx && op === 'insertBulk之整批錯誤') {
            continue //交易內撞主鍵者, 結果相同而多一次SAVEPOINT, 由另案涵蓋
        }

        //run, 於(或不於)交易內執行一次, 交易提交後才取資料庫內容
        let run = async (listeners) => {
            await reset()
            let w = mk({})
            let got = listeners.map(() => [])
            listeners.forEach(([how, f], i) => {
                w[how](ev, (...a) => {
                    if (a[0] === mode) {
                        got[i].push(JSON.parse(JSON.stringify(a)))
                    }
                    return f(...a)
                })
            })
            logs = []
            let r
            if (isTx) {
                let instance = await w.init()
                let transaction = await w.genTransaction()
                r = await settle(fn(w, { instance, transaction }))
                await transaction.commit()
                await instance.close()
            }
            else {
                r = await settle(fn(w, {}))
            }
            await turn()
            await turn()
            let rows = (await adm.select()).map((v) => `${v.id}:${v.name}`).sort()
            return { r, rows, got, logs: logs.filter((v) => /handler threw/.test(v[0])) }
        }

        let base = await run([])
        for (let [kind, listeners] of Object.entries(KINDS)) {
            let o = await run(listeners)
            cases.push({ name: `${op}${isTx ? '(交易內)' : ''}, ${kind}`, ev, mode, kinds: listeners.map(([how, f]) => [how, f === ok ? 'ok' : 'bad']), base: { r: base.r, rows: base.rows }, r: { r: o.r, rows: o.rows }, got: o.got, logs: o.logs, baseLogs: base.logs })
        }
    }
}

//console之去向與文字: 不給funLog時之預設輸出
let old = { log: console.log, error: console.error, warn: console.warn }
let outs = []
for (let k of Object.keys(old)) {
    console[k] = (...a) => outs.push([k, ...a])
}
await reset()
for (let [ev, fn] of [['change', (w) => w.insert({ id: 'z' })], ['error', (w) => w.select({ $where: 1 })]]) {
    for (let f of [sync, rej]) {
        let w = mk({ funLog: undefined })
        w.on(ev, f)
        await settle(fn(w))
        await turn()
        await adm.del({ id: 'z' })
    }
}
Object.assign(console, old)

await turn()
console.log(`RESULT ${JSON.stringify({ cases, nUnhandled, outs })}`)
