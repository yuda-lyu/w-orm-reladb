import assert from 'assert'
import wo from '../src/WOrmReladb.mjs'


//第1204項(rd1204): 建構子不改寫呼叫端之opt(V9, dspec〈輸入參數之檢測機制〉)、各鍵只讀一次且診斷選項(logDetail、funLog)排在業務鍵之後(V11)
//規格句:
//  V9  建構後呼叫端之opt逐鍵(含描述子)與建構前相同: 不新增鍵、不改值、不改存取器; 凍結、封存、禁止擴充之opt、陷阱會拋錯之Proxy亦可建構(結果寫入本套件自有之物件)
//  V11 opt之每一鍵於建構期間只讀取一次(含存取器之getter), 業務鍵(url、db、cl、fdModels、modelType、logging、pk、autoGenPk、useStable、storage、useEncryption、connectTimeoutMs、queryTimeoutMs)先讀, logDetail與funLog最後讀
//  建構後之行為與修前相同(預設值之補齊、型別錯誤用預設、不可讀者同步throw固定詞彙)由既有之unit-readable等測試與各api測試維持

let URL_ = 'sqlite://u:p@:'
let BUSINESS = ['url', 'db', 'cl', 'fdModels', 'modelType', 'logging', 'pk', 'autoGenPk', 'useStable', 'storage', 'useEncryption', 'connectTimeoutMs', 'queryTimeoutMs']
let DIAG = ['logDetail', 'funLog']

//各鍵之合法值(逐筆相異, 看值即知其鍵)
let GOOD = {
    url: URL_,
    db: 'db_v',
    cl: 'cl_v',
    fdModels: './fd_v',
    modelType: 'json',
    logging: true,
    pk: 'pk_v',
    autoGenPk: false,
    useStable: false,
    storage: './st_v.sqlite',
    useEncryption: false,
    connectTimeoutMs: 1001,
    queryTimeoutMs: '1002',
    logDetail: true,
    funLog: () => {},
}

//WRONG, 各鍵皆補預設而建構成功者: 決定儲存位置之鍵只有undefined、null為未給(給了而無效者拒絕, R40), 其餘鍵型別錯誤者用預設
let WRONG = { url: URL_, db: null, cl: undefined, fdModels: null, modelType: {}, logging: 'yes', pk: 0, autoGenPk: 'x', useStable: 1, storage: null, useEncryption: 'y', connectTimeoutMs: 0, queryTimeoutMs: {}, logDetail: 'z', funLog: 5 }

//快照: 全部自有鍵(含不可列舉與Symbol)與其描述子
let snap = (o) => {
    let ks = [...Object.getOwnPropertyNames(o), ...Object.getOwnPropertySymbols(o)]
    return ks.map((k) => [k, Object.getOwnPropertyDescriptor(o, k)])
}

let cases = [
    ['空物件', () => ({})],
    ['只給url', () => ({ url: URL_ })],
    ['url與storage', () => ({ url: URL_, storage: './x.sqlite' })],
    ['全部合法值', () => ({ ...GOOD })],
    ['各鍵皆補預設(儲存位置之鍵為null或undefined, 其餘型別錯誤)', () => ({ ...WRONG })],
    ['useEncryption為真', () => ({ url: 'sqlite://u:p', useEncryption: true })],
    ['附加之無關鍵', () => ({ url: URL_, extra1: 1, [Symbol('s')]: 2 })],
]


describe('unit-ctor-opt', function() {

    describe('V9 不改寫呼叫端之opt', function() {
        for (let [label, mk] of cases) {
            it(`${label}: 建構後opt逐鍵相同`, function() {
                let o = mk()
                let before = snap(o)
                wo(o)
                assert.deepStrictEqual(snap(o), before)
            })
            it(`${label}: 凍結之opt可建構且不改`, function() {
                let o = Object.freeze(mk())
                let before = snap(o)
                wo(o)
                assert.deepStrictEqual(snap(o), before)
            })
        }

        it('儲存位置之鍵給了而無效(R40), 建構拋錯: opt逐鍵相同, 他鍵之預設亦未寫入', function() {
            for (let [k, v] of [['url', 5], ['db', 5], ['cl', ''], ['storage', 7], ['fdModels', '']]) {
                let o = { [k]: v }
                let before = snap(o)
                assert.throws(() => wo(o), (err) => err.message === `invalid opt.${k}: must be a non-empty string`)
                assert.deepStrictEqual(snap(o), before)
            }
        })

        it('封存(seal)與禁止擴充(preventExtensions)之opt可建構', function() {
            for (let f of [Object.seal, Object.preventExtensions]) {
                let o = f({ url: URL_ })
                let before = snap(o)
                wo(o)
                assert.deepStrictEqual(snap(o), before)
            }
        })

        it('只有getter之鍵(無setter): 可建構, 不嘗試寫回', function() {
            let o = {}
            for (let k of BUSINESS) {
                Object.defineProperty(o, k, { get: () => GOOD[k], enumerable: true, configurable: true })
            }
            let before = snap(o)
            wo(o)
            assert.deepStrictEqual(snap(o), before)
        })

        it('Proxy之set、defineProperty、deleteProperty陷阱一律不被觸發', function() {
            let hit = []
            let p = new Proxy({ url: URL_, db: null, pk: 5 }, {
                set: () => {
                    hit.push('set')
                    throw new Error('trap')
                },
                defineProperty: () => {
                    hit.push('defineProperty')
                    throw new Error('trap')
                },
                deleteProperty: () => {
                    hit.push('deleteProperty')
                    throw new Error('trap')
                },
            })
            wo(p)
            assert.deepStrictEqual(hit, [])
        })

        it('同一個opt連續建構兩次: 兩個實例互不影響(預設不經呼叫端之物件傳遞)', function() {
            let o = { url: URL_ }
            let a = wo(o)
            let b = wo(o)
            assert.notStrictEqual(a, b)
            assert.deepStrictEqual(Object.keys(o), ['url'])
        })
    })

    describe('V11 每鍵只讀一次, 診斷選項於業務鍵之後', function() {
        let mkGet = () => {
            let log = []
            let o = {}
            for (let k of [...BUSINESS, ...DIAG]) {
                Object.defineProperty(o, k, {
                    get: () => {
                        log.push(k)
                        return GOOD[k]
                    },
                    enumerable: true,
                    configurable: true,
                })
            }
            return { o, log }
        }

        it('各鍵之getter各恰一次', function() {
            let { o, log } = mkGet()
            wo(o)
            let cnt = {}
            for (let k of log) {
                cnt[k] = (cnt[k] || 0) + 1
            }
            for (let k of [...BUSINESS, ...DIAG]) {
                assert.strictEqual(cnt[k], 1, `${k}被讀取${cnt[k] || 0}次: ${log.join(',')}`)
            }
            assert.strictEqual(log.length, BUSINESS.length + DIAG.length, `多讀了其他鍵: ${log.join(',')}`)
        })

        it('logDetail與funLog於全部業務鍵之後讀取', function() {
            let { o, log } = mkGet()
            wo(o)
            let lastBiz = Math.max(...BUSINESS.map((k) => log.lastIndexOf(k)))
            for (let k of DIAG) {
                assert.ok(log.indexOf(k) > lastBiz, `${k}應排在業務鍵之後: ${log.join(',')}`)
            }
        })

        it('未給或型別錯誤之值(各鍵補預設)亦各只讀一次', function() {
            let log = []
            let o = {}
            let bad = WRONG
            for (let k of Object.keys(bad)) {
                Object.defineProperty(o, k, {
                    get: () => {
                        log.push(k)
                        return bad[k]
                    },
                    enumerable: true,
                    configurable: true,
                })
            }
            wo(o)
            for (let k of Object.keys(bad)) {
                assert.strictEqual(log.filter((x) => x === k).length, 1, `${k}: ${log.join(',')}`)
            }
        })

        it('logDetail之getter拋錯: 沿用預設(不放寬輸出), 不使建構失敗, 且仍只讀一次', function() {
            let log = []
            let o = { url: URL_ }
            Object.defineProperty(o, 'logDetail', {
                get: () => {
                    log.push('logDetail')
                    throw new Error('boom')
                },
                enumerable: true,
                configurable: true,
            })
            wo(o)
            assert.strictEqual(log.length, 1)
        })

        it('建構之後各函數不再讀取呼叫端之opt(快照)', function() {
            let { o, log } = mkGet()
            let w = wo(o)
            let n = log.length
            //genModelsByTabs走本實例之診斷出口, 空tabs不寫檔(fd建立於_tmp)
            w.genModelsByTabs('test/_tmp/unit-ctor-opt/models', {}, {})
            assert.strictEqual(log.length, n, `建構後又讀了opt: ${log.slice(n).join(',')}`)
        })
    })

    describe('V12 預設值: 未給之fdModels採預設./models(給了而無效者拒絕, 見unit-storeopt)', function() {
        //版控內之models/users.js(cl為users)須由預設之./models載入; 預設若失效(如成為undefined), init之importModels即以固定訊息失敗(err非null)
        let opts = [
            ['未給fdModels', () => ({ url: URL_, cl: 'users', storage: './test/_tmp/unit-ctor-opt/def.sqlite' })],
            ['fdModels為null', () => ({ url: URL_, cl: 'users', fdModels: null, storage: './test/_tmp/unit-ctor-opt/def.sqlite' })],
            ['fdModels為undefined', () => ({ url: URL_, cl: 'users', fdModels: undefined, storage: './test/_tmp/unit-ctor-opt/def.sqlite' })],
        ]
        for (let [label, mk] of opts) {
            it(label, async function() {
                let w = wo(mk())
                let si = await w.init()
                try {
                    assert.strictEqual(si.err, null)
                    assert.ok(si.mds && si.mds.users, 'models/users.js未被載入')
                }
                finally {
                    await si.close()
                }
            })
        }
    })

    after(async function() {
        let fs = await import('fs')
        fs.rmSync('test/_tmp/unit-ctor-opt', { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })

})
