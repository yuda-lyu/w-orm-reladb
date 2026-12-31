import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { spawn } from 'child_process'
import { fileURLToPath } from 'url'
import wo from '../src/WOrmReladb.mjs'


//rulebook R49(各等待之上限)之真驅動部分: 以真tedious對不回應之假TDS伺服器, 十個公開函數於期限內落定, 行程自行結束(離開碼0: 沒有未處理之拒絕), 連線皆已關閉
//到期之時刻以錯誤之種類判定(先到者為本套件或驅動), 時間只驗下界與寬鬆之上界; 恰於何時到期見unit-timeout


let FD = path.resolve('./test/_tmp/api-timeout')
let C = 3000 //連線之上限, 須足以於整機忙碌時完成假伺服器之登入
let Q = 500
let GAP = 5000 //兩層之差
let SLACK = 30000 //時間上界之餘裕

let FILE = fileURLToPath(new URL('./tools/timeoutScenario.mjs', import.meta.url))

//run, 以子行程執行一種情境
let run = (at, ex) => new Promise((resolve) => {
    let fdOut = path.join(FD, at)
    fs.mkdirSync(fdOut, { recursive: true })
    let spec = { at, fdModels: path.join(FD, 'models'), fdOut, connectTimeoutMs: C, queryTimeoutMs: Q, ...ex }
    let c = spawn(process.execPath, [FILE, JSON.stringify(spec)], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let so = ''
    let se = ''
    c.stdout.on('data', (d) => {
        so += d
    })
    c.stderr.on('data', (d) => {
        se += d
    })
    let t = setTimeout(() => c.kill(), 120000)
    c.on('close', (code) => {
        clearTimeout(t)
        resolve({ code, se, ...JSON.parse(/^RESULT:(.*)$/m.exec(so)?.[1] ?? '{}') })
    })
})

let CONN = { name: 'SequelizeConnectionError', message: 'connection timeout', code: 'TIMEOUT' }
let QUERY = { name: 'SequelizeDatabaseError', message: 'query timeout', code: 'TIMEOUT' }
let COMMIT = { ...QUERY, message: 'commit timeout' }
let CANCELED = { name: 'SequelizeDatabaseError', message: `Timeout: Request failed to complete in ${Q}ms`, parentCode: 'ETIMEOUT' }

let FUNS = ['select', 'selectByPk', 'insert', 'insertBulk', 'save', 'del', 'delAll', 'createStorage', 'genTransaction']


describe('R49 不回應之伺服器(真驅動)', function() {

    this.timeout(180000)

    let res = {}

    before(async function() {
        fs.mkdirSync(path.join(FD, 'models'), { recursive: true })
        wo({ url: 'sqlite://', funLog: () => {} }).genModelsByTabs(path.join(FD, 'models'), { users: { id: { type: 'STRING', pk: true }, name: 'STRING' } })
        let rs = await Promise.all([
            run('connect'),
            run('login'),
            run('query'),
            run('cancel'),
            run('cancel', { muteText: 'COMMIT', only: ['insertBulk'] }),
        ])
        for (let [i, k] of ['connect', 'login', 'query', 'cancel', 'commit'].entries()) {
            res[k] = rs[i]
        }
    })

    after(function() {
        fs.rmSync(FD, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })

    //chk, 行程層級之結果與經過時間
    let chk = (r, ms, keys) => {
        assert.equal(r.code, 0, r.se.slice(0, 1000))
        assert.equal(r.nOpen, 0)
        for (let k of keys) {
            assert.ok(r.rs[k].ms >= ms - 50 && r.rs[k].ms < ms + SLACK, `${k}: ${r.rs[k].ms}ms`)
        }
    }

    for (let at of ['connect', 'login']) {
        it(`${at === 'connect' ? '連線' : '登入'}不回應: 九個函數皆以connection timeout整批reject`, function() {
            chk(res[at], C, FUNS)
            for (let k of FUNS) {
                assert.deepEqual(res[at].rs[k].err, CONN, k)
            }
        })
    }

    it('語句不回應而回應取消: 讀取與開啟交易為驅動之錯誤, 寫入為query timeout; save與del為該筆ok為0', function() {
        let { rs } = res.query
        chk(res.query, Q, FUNS)
        for (let k of ['select', 'selectByPk', 'insert', 'insertBulk', 'createStorage', 'genTransaction']) {
            assert.deepEqual(rs[k].err, CANCELED, k)
        }
        assert.deepEqual(rs.delAll.err, QUERY)
        assert.deepEqual(rs.save.v, [{ n: 1, nInserted: 0, nModified: 0, ok: 0, err: CANCELED.message }]) //第一句為查詢
        assert.deepEqual(rs.del.v, [{ n: 1, nDeleted: 0, ok: 0, err: 'query timeout' }])
    })

    it('取消亦不回應: 九個函數皆為query timeout', function() {
        let { rs } = res.cancel
        chk(res.cancel, Q + GAP, FUNS)
        for (let k of FUNS) {
            if (k !== 'save' && k !== 'del') {
                assert.deepEqual(rs[k].err, QUERY, k)
            }
        }
        assert.deepEqual(rs.save.v, [{ n: 1, nInserted: 0, nModified: 0, ok: 0, err: 'query timeout' }])
        assert.deepEqual(rs.del.v, [{ n: 1, nDeleted: 0, ok: 0, err: 'query timeout' }])
    })

    it('提交不回應: commit timeout', function() {
        chk(res.commit, Q + GAP, ['insertBulk'])
        assert.deepEqual(res.commit.rs.insertBulk.err, COMMIT)
    })

    it('genModelsByDB: 兩選項不適用, 以驅動之預設(連線與每句皆15秒, 取消5秒)落定', function() {
        for (let [k, ms] of [['connect', 15000], ['login', 15000], ['query', 15000], ['cancel', 20000]]) {
            chk(res[k], ms, ['genModelsByDB'])
            assert.equal(res[k].rs.genModelsByDB.err.parentCode, 'ETIMEOUT', k)
        }
    })

})
