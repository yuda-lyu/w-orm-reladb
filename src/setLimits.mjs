import Sequelize from 'sequelize'
import pmTimeout from 'wsemi/src/pmTimeout.mjs'
import pm2resolve from 'wsemi/src/pm2resolve.mjs'
import getSqlStmt from './getSqlStmt.mjs'
import { markOwnErr } from './ownErr.mjs'


//各等待之上限(R49): 能由伺服器或驅動取消者先到, 取消之回覆到不了者由本套件於GAP毫秒後放棄並中斷連線;
//皆施於所給之sequelize實例(連線管理與Query類別), 不改動sequelize與驅動本身, 故上限屬該實例, 與其後由誰使用無關


//GAP, 兩層之差, 亦為關閉連線之上限; 不可為0, 否則兩層同時到期而把確定未生效者變成不明
const GAP = 5000


//DRIVERS, 由本套件中斷連線之資料庫: cls為驅動之連線類別名, kill為立即銷毀socket(正常之關閉會等對方回應), isCancel為驅動所給之錯誤是否為每句上限之取消
const DRIVERS = {
    mssql: {
        cls: 'Connection',
        kill: (conn) => conn.close(),
        isCancel: (err, lib) => err instanceof lib.RequestError && err.code === 'ETIMEOUT',
    },
    postgres: {
        cls: 'Client',
        kill: (conn) => conn.connection.stream.destroy(),
        isCancel: (err) => err?.code === '57014',
    },
}


//以物件身分登記, 不比對err.code: 驅動或使用端拋出之值也可能帶同樣代碼
let timeouts = new WeakSet() //本套件之逾時錯誤
let cuts = new WeakSet() //其中連線已中斷者
let cancels = new WeakSet() //伺服器或驅動已取消該句, 原樣轉出者
let raws = new WeakMap() //連線未中斷而結果不明者 -> 驅動所給之錯誤


//first, 先到之一層之毫秒數; 留出GAP, 令加上GAP者仍在計時器上限(2147483647)之內
let first = (ms) => Math.min(ms, 2147483647 - GAP)


//genErr, 產生本套件之逾時錯誤: 沿用sequelize之錯誤類別, 訊息為固定詞彙
let genErr = (Cls, what) => {
    let err = new Cls(new Error(`${what} timeout`))
    err.code = 'TIMEOUT'
    timeouts.add(err)
    return markOwnErr(err)
}


//wait, 等待pm至多ms毫秒, 逾時者拋出onLate()之值; 是否為本層之逾時以pmTimeout之觀察事件判定
let wait = async (pm, ms, onLate) => {
    let late = false
    try {
        return await pmTimeout(pm, ms, {
            onTrace: (ev) => {
                late = late || ev.type === 'timeout'
            },
        })
    }
    catch (err) {
        throw late ? onLate() : err
    }
}


/**
 * 取建立sequelize實例所需之上限設定
 *
 * 註: mssql之每句上限由驅動執行(到時送出取消)，postgres由伺服器執行(statement_timeout)；mysql與mariadb只有連線之上限，由驅動執行
 * 註: mssql驅動自己之連線上限與取消上限皆設為晚於本套件者，恆由本套件先到
 * 註: 連線池之等待含建立連線之時間，故須長於連線之上限；未逾sequelize之預設60秒者維持60秒
 *
 * @ignore
 * @param {String} dialect 輸入資料庫種類字串
 * @param {Integer} connectMs 輸入連線之上限毫秒數
 * @param {Integer} queryMs 輸入每一句語句之上限毫秒數
 * @returns {Object} 回傳{dialectOptions,pool}，sqlite者為空物件
 */
function getLimitOpts(dialect, connectMs, queryMs) {
    if (dialect === 'sqlite') {
        return {}
    }
    let dialectOptions = { connectTimeout: connectMs }
    if (dialect === 'mssql') {
        dialectOptions = {
            options: {
                connectTimeout: first(connectMs) + GAP,
                requestTimeout: first(queryMs),
                cancelTimeout: GAP * 2,
            },
        }
    }
    else if (dialect === 'postgres') {
        dialectOptions = { statement_timeout: first(queryMs) }
    }
    return {
        dialectOptions,
        pool: { acquire: Math.max(60000, first(connectMs) + GAP) },
    }
}


/**
 * 令sequelize實例之各等待皆於上限內落定；sqlite不適用，不得呼叫
 *
 * 1. 取連線池逾時者，錯誤改為本套件之逾時錯誤(pool timeout)
 * 2. 連線(含登入與連線後之版本查詢)逾connectMs者中斷該連線(connection timeout)；以其他原因失敗者亦中斷，錯誤不變：驅動與sequelize於此階段失敗時不一定關閉連線
 * 3. 每一句逾queryMs而伺服器或驅動已取消者，原樣轉出；逾queryMs加GAP而仍無回應者中斷連線(query timeout，COMMIT為commit timeout)
 * 4. 連線中斷後，同一連線之其後語句立即拋同一錯誤，池內於其前建立之閒置連線亦不再使用(伺服器停擺時各條皆須再等一次)
 * 5. postgres之關閉逾GAP者銷毀連線，視為已關閉
 *
 * 註: mssql驅動所稱之已取消，不能證明該句未生效：語句於取消送達前完成者，所得之錯誤相同。故只有未寫入資料者(SELECT、BEGIN)原樣轉出，其餘為結果不明，改為本套件之逾時錯誤；已自行回滾者見toCanceled
 * 註: 同一連線上之語句依序執行(驅動本即如此)，前一句落定才開始計時，不把排隊之時間算入
 * 註: mysql與mariadb只有第1項
 *
 * @ignore
 * @param {Object} sq 輸入sequelize實例
 * @param {String} dialect 輸入資料庫種類字串
 * @param {Integer} connectMs 輸入連線之上限毫秒數
 * @param {Integer} queryMs 輸入每一句語句之上限毫秒數
 * @param {Function} onCloseLate 輸入關閉連線逾時之回報函數，引數為錯誤物件
 * @returns {undefined} 無回傳值
 */
function setLimits(sq, dialect, connectMs, queryMs, onCloseLate) {
    let cm = sq.connectionManager
    let { getConnection, connect, disconnect, validate } = cm

    //getConnection, 關閉實例後由sequelize換為拋錯之函數
    cm.getConnection = async (...args) => {
        try {
            return await getConnection.apply(cm, args)
        }
        catch (err) {
            throw err instanceof Sequelize.ConnectionAcquireTimeoutError ? genErr(Sequelize.ConnectionAcquireTimeoutError, 'pool') : err
        }
    }

    //drv, 驅動未隨本套件安裝而無從實測者, 不由本套件中斷
    let drv = DRIVERS[dialect]
    if (drv === undefined) {
        return
    }
    let lib = cm.lib

    //made, 驅動之連線物件: sequelize只於連線成功時交出, 逾時者須由此取得才能中斷
    let made = null
    cm.lib = Object.create(lib, {
        [drv.cls]: {
            value: class extends lib[drv.cls] {
                constructor(...args) {
                    super(...args)
                    made = this
                }
            },
        },
    })

    //nCut, 因逾時而中斷連線之次數; gens, 各連線開始建立時之nCut
    let nCut = 0
    let gens = new WeakMap()

    //kill, 銷毀連線並自連線池移除: 未移除者, 關閉實例時會一直等它歸還
    let kill = (conn) => {
        pm2resolve(async () => {
            drv.kill(conn)
            await cm.pool.destroy(conn)
        })()
    }

    //deads, 逾時而已中斷之連線 -> 使其中斷之錯誤
    let deads = new WeakMap()
    let cut = (conn, err) => {
        nCut++
        cuts.add(err)
        deads.set(conn, err)
        kill(conn)
        return err
    }

    //waitOpen, 連線階段之等待, 以任何原因失敗者皆中斷該連線; 版本查詢為每句上限所取消者亦為連線逾時, 此時尚未送出使用端之語句
    let waitOpen = async (pm, conn) => {
        let onLate = () => cut(conn, genErr(Sequelize.ConnectionError, 'connection'))
        try {
            return await wait(pm, first(connectMs), onLate)
        }
        catch (err) {
            if (isTimeout(err) && !(err instanceof Sequelize.ConnectionError)) {
                throw onLate()
            }
            kill(conn)
            throw err
        }
    }

    cm.connect = async (...args) => {
        let gen = nCut
        made = null //建構即拋錯者沒有連線
        let pm = connect.apply(cm, args) //驅動之連線物件於此同步建立
        let conn = await waitOpen(pm, made)
        gens.set(conn, gen)
        return conn
    }

    cm.validate = (conn) => gens.get(conn) === nCut && validate.call(cm, conn)

    //databaseVersion, sequelize於實例之首次連線以尚未入池之連線查詢版本, 其所給之transaction只有connection
    let { databaseVersion } = sq
    sq.databaseVersion = (options) => {
        let pm = databaseVersion.call(sq, options)
        let t = options?.transaction
        return !t || t instanceof Sequelize.Transaction ? pm : waitOpen(pm, t.connection)
    }

    //runOne, 執行一句
    let runOne = async (conn, sql, fun) => {
        if (deads.has(conn)) {
            throw deads.get(conn)
        }
        let genLate = () => genErr(Sequelize.DatabaseError, sql.startsWith('COMMIT') ? 'commit' : 'query')
        try {
            return await wait(fun(), first(queryMs) + GAP, () => cut(conn, genLate()))
        }
        catch (err) {
            if (!drv.isCancel(err?.parent, lib)) {
                throw err
            }
            if (dialect === 'mssql' && !['SELECT', 'BEGIN'].includes(getSqlStmt(sql))) {
                let e = genLate()
                raws.set(e, err)
                throw e
            }
            cancels.add(err)
            throw err
        }
    }

    //tails, 各連線最後一句之落定; 沒有進行中者直接執行, 令錯誤之呼叫堆疊同改前
    let tails = new WeakMap()
    sq.dialect.Query = class extends sq.dialect.Query {
        run(sql, ...args) {
            let conn = this.connection
            let go = () => runOne(conn, sql, () => super.run(sql, ...args))
            let pm = tails.has(conn) ? tails.get(conn).then(go) : go()
            let tail = pm2resolve(() => pm)().then(() => {
                if (tails.get(conn) === tail) {
                    tails.delete(conn)
                }
            })
            tails.set(conn, tail)
            return pm
        }
    }

    //disconnect, mssql之關閉為直接銷毀, 不須等待
    if (dialect === 'postgres') {
        cm.disconnect = async (conn) => {
            let late = null
            try {
                await wait(disconnect.call(cm, conn), GAP, () => {
                    late = genErr(Sequelize.ConnectionError, 'close')
                    return late
                })
            }
            catch (err) {
                if (late === null) {
                    throw err
                }
                drv.kill(conn)
                onCloseLate(late)
            }
        }
    }

}


/**
 * 是否為逾時之錯誤：本套件之逾時錯誤，或伺服器、驅動已取消而原樣轉出者
 *
 * @ignore
 * @param {*} err 輸入錯誤值
 * @returns {Boolean} 回傳是否為逾時布林值
 */
function isTimeout(err) {
    return timeouts.has(err) || cancels.has(err)
}


/**
 * 是否為連線已由本套件中斷之逾時錯誤；於交易內者，該交易隨之作廢
 *
 * @ignore
 * @param {*} err 輸入錯誤值
 * @returns {Boolean} 回傳是否已中斷連線布林值
 */
function isConnCut(err) {
    return cuts.has(err)
}


/**
 * 已自行回滾者，把結果不明之逾時錯誤換回驅動所給之錯誤，此時確定未生效；其他錯誤原樣回傳
 *
 * @ignore
 * @param {*} err 輸入錯誤值
 * @returns {*} 回傳錯誤值
 */
function toCanceled(err) {
    return raws.get(err) ?? err
}


export default setLimits
export { getLimitOpts, isTimeout, isConnCut, toCanceled }
