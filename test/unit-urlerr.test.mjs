import assert from 'assert'
import { execFile } from 'child_process'
import wo from '../src/WOrmReladb.mjs'


//rulebook R17-6(依dspec〈診斷輸出與遮罩〉Q2, wsemi之maskDiagUrl): 建構函式對不合格opt.url之例外訊息(throwUrlErr, 7種前綴)不得回顯帳號、密碼與主機
//  訊息前綴(如invalid host in opt.url)與Error型態不變; 回顯之url只含scheme:
//    scheme(不分大小寫)為mssql、sqlite、mysql、mariadb、postgres之一者回 <宣告之scheme>://***; 其餘(scheme不在清單、看似scheme之秘密、無://、://開頭)整段為***
//R36(帳密以百分比編碼書寫): 用到帳密者(sqlite僅加密時), 無法解碼、解碼後含NUL、@之個數不合(非sqlite恰一個, 加密之sqlite不得有)、或方言之後另有://者, 皆為S3; 解碼後之值交給驅動者見unit-urlcred
//不連線(只建構), 不需外部服務


let USER = 'Zuser9'
let PW = 'Zpw7'
let TOKENS = [USER, PW, 'Zp@ss7', 'ss7', 'Zq1', 'Zhost9', 'Za', 'Zb', 'Zc', 'Zuserpw7', 'Zonly7', 'ZpwXYZ7', 'db.local', 'db local', '::1', 'oracle', 'bad scheme']


let build = (url, ex = {}) => {
    try {
        wo({ url, ...ex })
        return null
    }
    catch (err) {
        return err
    }
}


//cases: [呼叫點, 訊息前綴, opt.url, 預期回顯, 額外選項]
//呼叫點: S1 no dialect, S2 invalid dialect, S3 invalid username or password, S4 invalid username, S5 invalid password, S6 invalid host, S7 invalid port
let P = {
    S1: 'no dialect in opt.url',
    S2: 'invalid dialect in opt.url',
    S3: 'invalid username or password in opt.url',
    S4: 'invalid username in opt.url',
    S5: 'invalid password in opt.url',
    S6: 'invalid host in opt.url',
    S7: 'invalid port in opt.url',
}
let cases = [
    //S1: 去掉scheme後以://開頭(dialect為空字串): 無scheme可回顯
    ['S1', `://${USER}:${PW}@db.local:1433`, '***'],
    ['S1', '://Zonly7', '***'],
    //S2: scheme不在清單(不回顯該scheme, 其可能即秘密); 含無://、反向、多個@、大小寫(MSSQL不被接受為dialect, 回顯宣告之小寫形式)
    ['S2', `oracle://${USER}:${PW}@db.local:1433`, '***'],
    ['S2', `${USER}:${PW}@db.local:1433`, '***'],
    ['S2', 'Zonly7', '***'],
    ['S2', 'oracle://Zuser9:Zp@ss7@db.local:1433', '***'],
    ['S2', `oracle://db.local:1433@${USER}:${PW}`, '***'],
    ['S2', `MSSQL://${USER}:${PW}@db.local:1433`, 'mssql://***'],
    ['S2', `${USER}:${PW}@db.local://x`, '***'],
    ['S2', `bad scheme://${USER}:${PW}@db.local:1433`, '***'],
    ['S2', 'ZpwXYZ7://db.local:1433', '***'], //看似scheme之秘密(語料R13型)
    //S3: 帳密段不是 帳號:密碼 兩段
    ['S3', 'mssql://Zuserpw7@db.local:1433', 'mssql://***'],
    ['S3', 'mssql://Za:Zb:Zc@db.local:1433', 'mssql://***'],
    ['S3', 'mssql://Zonly7', 'mssql://***'],
    ['S3', 'sqlite://Zonly7@', 'sqlite://***', { useEncryption: true }],
    ['S3', 'mssql://Zhost9:1433', 'mssql://***'], //無@
    ['S3', 'mssql://Zuser9:Zpw7@@db.local:1433', 'mssql://***'], //多於一個@: 密碼含未編碼之@者, 主機會取錯
    ['S3', 'mssql://Zuser9:Zp@ss7@db.local:1433', 'mssql://***'],
    ['S3', `mssql://${USER}:${PW}@db.local:1433@`, 'mssql://***'],
    ['S3', `sqlite://${USER}:Zp@ss7`, 'sqlite://***', { useEncryption: true }], //加密之sqlite: 密碼不得於@處被截短而照常建構
    ['S3', `sqlite://${USER}:${PW}@`, 'sqlite://***', { useEncryption: true }],
    ['S3', `sqlite://${USER}:${PW}@:`, 'sqlite://***', { useEncryption: true }],
    ['S3', `sqlite://${USER}@`, 'sqlite://***', { useEncryption: true }],
    ...['mssql', 'mysql', 'mariadb', 'postgres'].flatMap((d) => [
        ['S3', `${d}://${USER}:Zp@ss7@db.local:1433`, `${d}://***`],
        ['S3', `${d}://${USER}:${PW}@db.local:1433@Zq1`, `${d}://***`], //埠之後之@: 主機與埠雖取得到, 仍為個數不合
        //方言之後另有://(密碼、帳號、埠之後): 其後之內容不得默默丟棄
        ['S3', `${d}://${USER}:Zp://ss7@db.local:1433`, `${d}://***`],
        ['S3', `${d}://Zb://Zc:${PW}@db.local:1433`, `${d}://***`],
        ['S3', `${d}://${USER}:${PW}@db.local:1433://Zq1`, `${d}://***`],
        ['S3', `${d}://${USER}:${PW}@db.local:1433://`, `${d}://***`],
    ]),
    ['S3', `sqlite://${USER}:Zp://ss7`, 'sqlite://***', { useEncryption: true }], //加密之sqlite: 密碼不得於://處被截短而照常建構
    ['S3', `sqlite://${USER}:${PW}://`, 'sqlite://***', { useEncryption: true }],
    ['S3', `sqlite://Zb://Zc:${PW}`, 'sqlite://***', { useEncryption: true }],
    //S3: 帳號或密碼無法以百分比解碼(孤立之%、非十六進位、非UTF-8、編碼後之孤立代理), 或解碼後含NUL
    ...['%', 'Zp%', '%Zq1', '%4', '%zz', '%FF', '%E4%B8', '%ED%A0%80', '%00', 'Zp%00ss7'].flatMap((v) => [
        ['S3', `mssql://${USER}:${v}@db.local:1433`, 'mssql://***'],
        ['S3', `postgres://${v}:${PW}@db.local:5432`, 'postgres://***'],
        ['S3', `sqlite://${USER}:${v}`, 'sqlite://***', { useEncryption: true }],
        ['S3', `sqlite://${v}:${PW}`, 'sqlite://***', { useEncryption: true }],
    ]),
    //S4: 帳號為空(非sqlite, 或sqlite加密)
    ['S4', `mssql://:${PW}@db.local:1433`, 'mssql://***'],
    ['S4', `sqlite://:${PW}`, 'sqlite://***', { useEncryption: true }],
    //S5: 密碼為空
    ['S5', `mssql://${USER}:@db.local:1433`, 'mssql://***'],
    ['S5', `sqlite://${USER}:`, 'sqlite://***', { useEncryption: true }],
    //S6: host為空
    ['S6', `mssql://${USER}:${PW}@:1433`, 'mssql://***'],
    ['S6', `mssql://${USER}:${PW}@`, 'mssql://***'],
    //S7: port為空; 含查詢字串、空白、IPv6、反向筆誤(密碼落在主機位置, 舊版會回顯)
    ['S7', `mssql://${USER}:${PW}@db.local`, 'mssql://***'],
    ['S7', `mssql://${USER}:${PW}@db.local?pw=Zq1`, 'mssql://***'],
    ['S7', `mssql://${USER}:${PW}@db.local/db?pw=Zq1`, 'mssql://***'],
    ['S7', `mssql://${USER}:${PW}@db local`, 'mssql://***'],
    ['S7', `mssql://${USER}:${PW}@[::1]`, 'mssql://***'],
    ['S7', `mssql://${USER}:${PW}@db.local:`, 'mssql://***'],
    ['S7', 'postgres://db.local:5432@Zuser9', 'postgres://***'],
]


describe('throwUrlErr(R17-6): opt.url不合格之例外訊息不回顯帳密', function() {

    for (let [site, url, expectUrl, ex] of cases) {
        it(`${site} ${JSON.stringify(url)} → 訊息前綴不變、回顯為 ${expectUrl}、帳密原文不出現`, function() {
            let err = build(url, ex)
            assert.ok(err instanceof Error, `未拋出Error: ${err}`)
            assert.strictEqual(Object.getPrototypeOf(err), Error.prototype, '須為Error本身(型態不變)')
            assert.strictEqual(err.message, `${P[site]}, opt.url[${expectUrl}]`)
            let all = `${err.message}\n${err.stack}`
            for (let t of TOKENS) {
                assert.ok(all.indexOf(t) < 0, `訊息或堆疊含帳密原文[${t}]: ${err.message}`)
            }
        })
    }

    it('7種前綴各至少1案', function() {
        let sites = new Set(cases.map((v) => v[0]))
        assert.deepStrictEqual([...sites].sort(), Object.keys(P).sort())
        for (let site of sites) {
            let n = cases.filter((v) => v[0] === site).length
            assert.ok(n >= 1, site)
        }
    })

    it('合格之opt.url照常建構(不拋錯): mssql與sqlite', function() {
        assert.strictEqual(build(`mssql://${USER}:${PW}@db.local:1433`), null)
        assert.strictEqual(build('sqlite://:'), null)
        assert.strictEqual(build(`sqlite://${USER}:${PW}@:`), null)
        assert.strictEqual(build(`sqlite://${USER}:${PW}`, { useEncryption: true }), null)
    })

    it('未加密之sqlite不用帳密: @之個數、方言之後之://與百分比編碼皆不檢', function() {
        for (let v of ['Zp@ss7', 'Zp@ss7@', 'Zp%', '%00', `${PW}@:`, 'Zp://ss7', `${PW}://`, `${PW}@:://Zq1`]) {
            assert.strictEqual(build(`sqlite://${USER}:${v}`), null, v)
        }
    })

    it('://以百分比編碼書寫者照常建構', function() {
        assert.strictEqual(build(`mssql://${USER}:Zp${encodeURIComponent('://')}ss7@db.local:1433`), null)
        assert.strictEqual(build(`sqlite://${USER}:Zp${encodeURIComponent('://')}ss7`, { useEncryption: true }), null)
    })

    it('孤立代理碼元之opt.url: 前綴不變且不回顯值(R13, 先於url解析)', function() {
        let err = build(`mssql://${USER}:${PW}@db.local:1433\uD800`)
        assert.ok(err instanceof Error)
        assert.strictEqual(err.message, 'invalid opt.url: string contains lone surrogate')
    })

    it('未捕獲時Node輸出至stderr之內容亦不含帳密(實際以子行程建構且不捕獲)', async function() {
        let run = (url) => {
            return new Promise((resolve) => {
                execFile(process.execPath, ['test/tools/urlerrWorker.mjs', url], { windowsHide: true, timeout: 60000 }, (err, stdout, stderr) => {
                    resolve({ code: err ? err.code : 0, stdout: String(stdout), stderr: String(stderr) })
                })
            })
        }
        let r = await run(`mssql://${USER}:${PW}@db.local`)
        assert.notStrictEqual(r.code, 0, '未捕獲之例外應使行程非0結束')
        assert.ok(r.stderr.indexOf('invalid port in opt.url, opt.url[mssql://***]') >= 0, r.stderr.slice(0, 600))
        for (let t of TOKENS) {
            assert.ok(r.stderr.indexOf(t) < 0 && r.stdout.indexOf(t) < 0, `未捕獲之輸出含帳密原文[${t}]`)
        }
        let r2 = await run(`oracle://${USER}:${PW}@db.local:1433`)
        assert.ok(r2.stderr.indexOf('invalid dialect in opt.url, opt.url[***]') >= 0, r2.stderr.slice(0, 600))
        for (let t of TOKENS) {
            assert.ok(r2.stderr.indexOf(t) < 0, `未捕獲之輸出含帳密原文[${t}]`)
        }
    })

})
