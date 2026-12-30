//dateTzRunner, unit-datecal.test.mjs之子行程: 主機時區由父行程以env.TZ指定, 自stdin讀入{ probes, cases }, 於stdout回傳{ offsets, zone, results }
//  probes: 瞬間(毫秒)陣列, 回傳各瞬間之getTimezoneOffset(), 供父行程斷言時區確已生效
//  zone: 子行程之Intl.DateTimeFormat().resolvedOptions().timeZone(cvFind之'local'所用之主機時區名, 第866項), 取得拋錯者為'THROW'
//  cases: [kind, v]陣列; kind為
//    'floating'       toFloating(v)(v為字串或毫秒), 回傳ISO字串或null
//    'floatingEpoch'  toFloating(new Date(v))(v為毫秒), 回傳ISO字串或null
//    'floatingWall'   以本地分量[y,mo,d,h,mi,s,ms]建構Date(setFullYear, 年0-99不對映)後toFloating, 回傳ISO字串或null
//    'local'          cvFind之DATE欄條件, ctx.dateNoTz為'local'; 回傳送出之UTC時間文字或'ERR'
//    'localWhy'       同'local', 惟拒收者回傳其錯誤訊息
//    'floatCond'      cvFind之DATE欄條件, ctx.dateNoTz為'floating'; 回傳同'local'
//    'date'           cvFind之DATE欄條件(未給dateNoTz); 回傳同'local'
//    'dateonly'       cvFind之DATEONLY欄條件; 回傳送出之日期文字或'ERR'
//    'dateonlyAccept' cvFind之DATEONLY欄條件是否受理, 回傳'OK'或'ERR'(不經sequelize之SQL產生; 其DATEONLY以主機本地時間格式化, 整日跳過之日會位移)
//    'writeD'、'writeO' 寫入側genDateChecker對DATE、DATEONLY欄之值, 回傳'ok'或'rej'
import fs from 'fs'
import Sequelize from 'sequelize'
import cvFind, { toFloating, genDateChecker } from '../../src/cvFind.mjs'


let DT = Sequelize.DataTypes
let sq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
let md = sq.define('tdc', {
    id: { type: DT.STRING, primaryKey: true },
    d: DT.DATE,
    o: DT.DATEONLY,
}, { tableName: 'tdc', timestamps: false })
let qg = sq.getQueryInterface().queryGenerator


//sentValue, 取cvFind轉譯後送出SQL內之值文字; cvFind拒收者回傳'ERR', isWhy為true者回傳其訊息(僅限find拒收訊息, 其他錯誤原樣拋出)
function sentValue(find, ex = {}, isWhy = false) {
    let where = null
    try {
        where = cvFind(find, { attrs: md.rawAttributes, pk: 'id', ...ex })
    }
    catch (err) {
        if (String(err.message).indexOf('invalid find:') === 0) {
            return isWhy ? err.message : 'ERR'
        }
        throw err
    }
    let sql = qg.selectQuery('tdc', { where }, md)
    let m = sql.match(/ = '([^']*)'/)
    return m === null ? `UNEXPECTED ${sql}` : m[1]
}


let iso = (t) => (t === null ? null : t.toISOString())


let chk = genDateChecker(md.rawAttributes)


let run = ([kind, v]) => {
    if (kind === 'writeD' || kind === 'writeO') {
        return chk({ id: 'a', [kind === 'writeD' ? 'd' : 'o']: v }) === null ? 'ok' : 'rej'
    }
    if (kind === 'floating') {
        return iso(toFloating(v))
    }
    if (kind === 'floatingEpoch') {
        return iso(toFloating(new Date(v)))
    }
    if (kind === 'floatingWall') {
        let t = new Date(2000, 0, 1, 0, 0, 0, 0)
        t.setFullYear(v[0], v[1] - 1, v[2])
        t.setHours(v[3], v[4], v[5], v[6])
        return iso(toFloating(t))
    }
    if (kind === 'local') {
        return sentValue({ d: v }, { dateNoTz: 'local' })
    }
    if (kind === 'localWhy') {
        return sentValue({ d: v }, { dateNoTz: 'local' }, true)
    }
    if (kind === 'floatCond') {
        return sentValue({ d: v }, { dateNoTz: 'floating' })
    }
    if (kind === 'date') {
        return sentValue({ d: v })
    }
    if (kind === 'dateonly') {
        return sentValue({ o: v })
    }
    if (kind === 'dateonlyAccept') {
        try {
            cvFind({ o: v }, { attrs: md.rawAttributes, pk: 'id' })
        }
        catch (err) {
            if (String(err.message).indexOf('invalid find:') === 0) {
                return 'ERR'
            }
            throw err
        }
        return 'OK'
    }
    throw new Error(`unknown kind: ${kind}`)
}


let hostZone = () => {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone
    }
    catch (err) {
        return 'THROW'
    }
}


let input = JSON.parse(fs.readFileSync(0, 'utf8'))
let out = {
    offsets: input.probes.map((ms) => new Date(ms).getTimezoneOffset()),
    zone: hostZone(),
    results: input.cases.map(run),
}
process.stdout.write(JSON.stringify(out))
