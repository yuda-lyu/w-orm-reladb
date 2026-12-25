import fs from 'fs'
import util from 'util'
import assert from 'assert/strict'
import wo from '../src/WOrmReladb.mjs'


//本檔為須真實伺服器之opt.url帳密測試(rulebook R36), 由api-mssql.test.mjs引入; 不連線者見unit-urlcred.test.mjs
//規格句:
//  R36 opt.url之帳號與密碼以百分比編碼書寫, 解碼後交給驅動: 含特殊字元之帳密可登入; 登入失敗者照既有通道reject, 其錯誤、error事件與診斷輸出皆不含密碼之編碼前與解碼後兩種形式
//      genModelsByDB之option.username、option.password為直接給值, 不解碼


let CHARS = '@:/?#%+ 中文'
let USER = `Zu${CHARS}r9`
let PW = `Zp${CHARS}W7`
let BAD = `Zx${CHARS}Q3`
let enc = encodeURIComponent
let settle = (pm) => pm.then((v) => ({ v })).catch((err) => ({ err, rejected: true }))

//q, SQL字串字面值
let q = (s) => `N'${s.split('\'').join('\'\'')}'`


/**
 * 定義真實伺服器之帳密測試套組
 *
 * @param {String} label 輸入後端名稱字串
 * @param {Function} getOpt 輸入取得建構設定之函數, 於hook內呼叫以取得當下有效之連線資訊
 * @param {Object} hooks 輸入後端專屬之hook: getAdmin()回傳具建立登入權限者之{ host, port, username, password }, 其帳密為未編碼之原值
 */
export function defineUrlCredRealSuites(label, getOpt, hooks) {

    let fd = `./test/_tmp/api-urlcred-${label}`

    describe(`${label} opt.url之帳密以百分比編碼書寫(R36, 真實伺服器)`, function() {

        let at = null
        let urlOf = (user, pw) => `${label}://${enc(user)}:${enc(pw)}@${at.host}:${at.port}`

        before(async function() {
            at = hooks.getAdmin()
            fs.mkdirSync(fd, { recursive: true })

            //以管理者(其密碼亦含特殊字元, 經編碼書寫)建立含特殊字元之登入
            let w = wo(getOpt({ url: urlOf(at.username, at.password) }))
            let ins = await w.init()
            try {
                let sq = ins.mds.users.sequelize
                await sq.query(`CREATE LOGIN [${USER}] WITH PASSWORD=${q(PW)}, CHECK_POLICY=OFF, CHECK_EXPIRATION=OFF, DEFAULT_DATABASE=worm`)
                await sq.query(`CREATE USER [${USER}] FOR LOGIN [${USER}]; ALTER ROLE db_owner ADD MEMBER [${USER}]`)
            }
            finally {
                await ins.close()
            }
        })

        after(function() {
            fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        })

        it('帳號與密碼含特殊字元(以百分比編碼書寫): 登入成功, 登入者即該帳號', async function() {
            let w = wo(getOpt({ url: urlOf(USER, PW) }))
            let ins = await w.init()
            try {
                let [rs] = await ins.mds.users.sequelize.query('SELECT ORIGINAL_LOGIN() AS u')
                assert.deepEqual(rs, [{ u: USER }])
            }
            finally {
                await ins.close()
            }
        })

        it('密碼錯誤: reject, 其錯誤、error事件與診斷輸出皆不含密碼之兩種形式, 診斷輸出另不含帳號之兩種形式', async function() {
            let logs = []
            let evs = []
            let w = wo(getOpt({ url: urlOf(USER, BAD), funLog: (...a) => logs.push(a) }))
            w.on('error', (mode, data, msg) => {
                evs.push(msg)
                throw new Error(`listener ${BAD} ${enc(BAD)} ${USER} ${enc(USER)}`) //令診斷輸出含兩種形式
            })
            let r = await settle(w.select({}))
            assert.equal(r.err && r.err.name, 'SequelizeAccessDeniedError', String(r.err || JSON.stringify(r.v)))
            assert.equal(evs.length, 1)
            assert.ok(logs.length >= 1, '前提: 有診斷輸出')
            let text = (v) => util.inspect(v, { depth: 8, showHidden: true })
            for (let v of [text(r.err), text(evs), text(logs)]) {
                assert.deepEqual([v.includes(BAD), v.includes(enc(BAD))], [false, false])
            }
            assert.deepEqual([text(logs).includes(USER), text(logs).includes(enc(USER))], [false, false])
        })

        it('genModelsByDB: option.username、option.password為直接給值, 不解碼; 給編碼後之值者登入失敗', async function() {
            let w = wo(getOpt({ url: urlOf(USER, PW), fdModels: fd, funLog: () => {} }))
            let call = { dialect: label, host: at.host, port: at.port }
            let r = await settle(w.genModelsByDB({ ...call, username: USER, password: PW }))
            assert.equal(r.rejected, undefined, String(r.err))
            assert.ok(Object.keys(r.v).includes('tables'))
            let bad = await settle(w.genModelsByDB({ ...call, username: USER, password: enc(PW) }))
            assert.equal(bad.err && bad.err.name, 'SequelizeAccessDeniedError', String(bad.err))
            let s = util.inspect(bad.err, { depth: 8, showHidden: true })
            assert.deepEqual([s.includes(PW), s.includes(enc(PW))], [false, false])
        })

    })

}
