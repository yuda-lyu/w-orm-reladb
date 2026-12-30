import assert from 'assert'
import fs from 'fs'
import path from 'path'
import vm from 'vm'
import { execFileSync } from 'child_process'
import { createRequire } from 'module'
import Sequelize from 'sequelize'
import cvFind, { toFloating, genDateChecker } from '../src/cvFind.mjs'


//日期之曆法判定改用wsemi之isday、istimems(第846項); 帶時區字串之時分秒範圍與無時區路徑一致(同項, R27); 規則見sgud/rule/之rulebook_date.md(R14、R26、R27)、rulebook_find_value.md(R4)、rulebook_write.md(R12)
//  曆法邊界(閏年、跨月、跨年、年界)以本檔自寫之曆法預言機(格里曆閏年與days-from-civil)比對, 不經Date之建構
//  依主機時區之行為以node子行程(env.TZ)驗, 子行程回報getTimezoneOffset以證時區確已生效(test/tools/dateTzRunner.mjs)


let DT = Sequelize.DataTypes
let sq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
let md = sq.define('tdc', {
    id: { type: DT.STRING, primaryKey: true },
    d: DT.DATE,
    o: DT.DATEONLY,
}, { tableName: 'tdc', timestamps: false })
let qg = sq.getQueryInterface().queryGenerator


//where, 送出之WHERE文字; cvFind拒收(invalid find)者回傳'ERR'
let where = (find, ex = {}) => {
    let w = null
    try {
        w = cvFind(find, { attrs: md.rawAttributes, pk: 'id', ...ex })
    }
    catch (err) {
        assert.ok(String(err.message).indexOf('invalid find:') === 0, `非find拒收之錯誤: ${err.message}`)
        return 'ERR'
    }
    let s = qg.selectQuery('tdc', { where: w }, md)
    return s.slice(s.indexOf(' WHERE ') + 7).replace(/;$/, '')
}


let pad = (n, w = 2) => String(n).padStart(w, '0')
let isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
let dim = (y, m) => [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
//daysFromCivil, 1970-01-01起之日序(Hinnant之整數演算法, 不經Date)
let daysFromCivil = (y, m, d) => {
    let yy = m <= 2 ? y - 1 : y
    let era = Math.floor(yy / 400)
    let yoe = yy - era * 400
    let doy = Math.floor((153 * ((m + 9) % 12) + 2) / 5) + d - 1
    let doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
    return era * 146097 + doe - 719468
}


//CAL, 曆法邊界之年(含年0、1、99、100、世紀、閏年、平年、9999) x 月0–13 x 日(1、27–32與0)
let YEARS = [0, 1, 4, 99, 100, 1900, 2000, 2023, 2024, 2100, 9999]
let DAYS = [0, 1, 27, 28, 29, 30, 31, 32]
let CAL = []
for (let y of YEARS) {
    for (let m = 0; m <= 13; m++) {
        for (let d of DAYS) {
            let valid = y >= 1 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= dim(y, m)
            CAL.push({ y, m, d, s: `${pad(y, 4)}-${pad(m)}-${pad(d)}`, valid })
        }
    }
}


describe('日期曆法判定: 單一出處為wsemi', function() {

    //src, 讀原始碼並去除註解(行首起算之區塊註解與行尾註解), 同unit-wellformed.test.mjs
    let src = (fn) => fs.readFileSync(`./src/${fn}`, 'utf8').replace(/\r\n/g, '\n').replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '').replace(/\/\/.*$/gm, '')
    let count = (s, re) => (s.match(re) || []).length

    it('cvFind.mjs匯入wsemi之isday、istimems; src內不自寫曆法回驗(setUTCFullYear、setUTCHours); getUTCMonth、getUTCDate僅限ymOfDay取轉換器解析結果(曆法判定仍由isday)', function() {
        let c = src('cvFind.mjs')
        assert.ok(c.indexOf('function inDateRange(ms)') >= 0, '掃描失明: 去註解後缺已知程式碼')
        assert.strictEqual(count(c, /import isday from 'wsemi\/src\/isday\.mjs'/g), 1)
        assert.strictEqual(count(c, /import istimems from 'wsemi\/src\/istimems\.mjs'/g), 1)
        let files = fs.readdirSync('./src').filter((v) => /\.(mjs|js)$/.test(v))
        assert.ok(files.length >= 8, `掃描檔數: ${files.length}`)
        for (let fn of files) {
            let s = src(fn)
            for (let name of ['setUTCFullYear', 'setUTCHours', 'isCalendarDate']) {
                assert.strictEqual(count(s, new RegExp(`\\b${name}\\b`, 'g')), 0, `${fn}: ${name}`)
            }
            //允許站點以次數釘住: 只cvFind.mjs之ymOfDay(R27)
            for (let name of ['getUTCMonth', 'getUTCDate']) {
                assert.strictEqual(count(s, new RegExp(`\\b${name}\\b`, 'g')), fn === 'cvFind.mjs' ? 1 : 0, `${fn}: ${name}`)
            }
        }
        let ymAt = c.slice(c.indexOf('function ymOfDay('), c.indexOf('function isWrittenDayExisting('))
        assert.ok(ymAt.indexOf('getUTCMonth') >= 0 && ymAt.indexOf('getUTCDate') >= 0, 'getUTCMonth、getUTCDate須在ymOfDay內')
    })

    it('\'local\'之主機時區換算由wsemi之time2msTZ(第866項, R4): src內不以本地分量建構Date逐欄回驗; 主機時區名只在hostTimeZone取得', function() {
        //舊寫法(new Date(y, mo - 1, d, h, mi, sec, ms)後以getHours等本地getter逐欄回驗)之識別字: 允許站點只cvFind.mjs之floatOf所用之內建getter取得處(Date.prototype.getHours等各1)
        let c = src('cvFind.mjs')
        assert.ok(c.indexOf('function inDateRange(ms)') >= 0, '掃描失明: 去註解後缺已知程式碼')
        assert.strictEqual(count(c, /import time2msTZ from 'wsemi\/src\/time2msTZ\.mjs'/g), 1)
        let fn = c.slice(c.indexOf('function parseNoTzLocal('), c.indexOf('function utcOfParts('))
        assert.ok(fn.length > 0 && fn.indexOf('time2msTZ(') >= 0, 'parseNoTzLocal須經time2msTZ換算')
        let host = c.slice(c.indexOf('function hostTimeZone('), c.indexOf('function parseNoTzLocal('))
        assert.ok(host.indexOf('resolvedOptions') >= 0, 'hostTimeZone須取resolvedOptions().timeZone')
        let files = fs.readdirSync('./src').filter((v) => /\.(mjs|js)$/.test(v))
        assert.ok(files.length >= 8, `掃描檔數: ${files.length}`)
        for (let f of files) {
            let s = src(f)
            for (let name of ['getHours', 'getMinutes', 'getSeconds', 'getMilliseconds']) {
                assert.strictEqual(count(s, new RegExp(`\\b${name}\\b`, 'g')), f === 'cvFind.mjs' ? 1 : 0, `${f}: ${name}`)
            }
            assert.strictEqual(count(s, /\bgetTimezoneOffset\b/g), 0, `${f}: getTimezoneOffset`)
            assert.strictEqual(count(s, /\bresolvedOptions\b/g), f === 'cvFind.mjs' ? 1 : 0, `${f}: resolvedOptions`)
        }
        assert.ok(c.indexOf('Date.prototype.getHours') >= 0, 'getHours之允許站點須為floatOf之內建getter取得處')
    })

})


describe('日期曆法判定: 閏年、跨月、跨年與年界(年1–9999, 規則R4、R14)', function() {

    it('預言機自證: 已知日序與各年天數', function() {
        assert.strictEqual(daysFromCivil(1970, 1, 1), 0)
        assert.strictEqual(daysFromCivil(2000, 3, 1), 11017)
        assert.strictEqual(daysFromCivil(2025, 1, 1) - daysFromCivil(2024, 1, 1), 366)
        assert.strictEqual(daysFromCivil(2101, 1, 1) - daysFromCivil(2100, 1, 1), 365)
        assert.ok(CAL.some((c) => c.valid && c.m === 2 && c.d === 29) && CAL.some((c) => !c.valid && c.y === 1900 && c.m === 2 && c.d === 29))
    })

    it('DATEONLY欄: 曆法上存在且年1–9999者收(原文字送出), 其餘拒收', function() {
        for (let c of CAL) {
            assert.strictEqual(where({ o: c.s }), c.valid ? `(\`tdc\`.\`o\` = '${c.s}')` : 'ERR', c.s)
        }
    })

    it('DATE欄帶時區字串: 日期部分之曆法與年同上, 送出之UTC時間 = 預言機', function() {
        for (let c of CAL) {
            let want = 'ERR'
            if (c.valid) {
                let t = new Date(daysFromCivil(c.y, c.m, c.d) * 86400000 + 43200000) //當日UTC正午
                want = `(\`tdc\`.\`d\` = '${t.toISOString().slice(0, 10)} 12:00:00.000 +00:00')`
                assert.strictEqual(t.toISOString().slice(0, 10), c.s)
            }
            assert.strictEqual(where({ d: `${c.s}T12:00:00Z` }), want, c.s)
        }
    })

    it('toFloating無時區字串: 同上, 瞬間 = 預言機(牆上分量即UTC分量)', function() {
        for (let c of CAL) {
            let got = toFloating(`${c.s}T12:34:56.789`)
            if (!c.valid) {
                assert.strictEqual(got, null, c.s)
                continue
            }
            assert.ok(got instanceof Date, c.s)
            assert.strictEqual(got.getTime(), daysFromCivil(c.y, c.m, c.d) * 86400000 + 45296789, c.s)
        }
    })

    it('時、分、秒越界拒收; 小數秒取前三位(截斷)並補零', function() {
        for (let s of ['2024-02-29T24:00:00', '2024-02-29T25:00:00', '2024-02-29T23:60:00', '2024-02-29T23:59:60', '2024-02-29T99:99']) {
            assert.strictEqual(toFloating(s), null, s)
        }
        assert.strictEqual(toFloating('2024-02-29T23:59:59.999').toISOString(), '2024-02-29T23:59:59.999Z')
        assert.strictEqual(toFloating('2024-02-29T00:00:00.1').toISOString(), '2024-02-29T00:00:00.100Z')
        assert.strictEqual(toFloating('2024-02-29T00:00:00.05').toISOString(), '2024-02-29T00:00:00.050Z')
        assert.strictEqual(toFloating('2024-02-29T00:00:00.9999999').toISOString(), '2024-02-29T00:00:00.999Z')
        assert.strictEqual(toFloating('2024-02-29 00:00').toISOString(), '2024-02-29T00:00:00.000Z')
    })

})


describe('日期區間之查詢條件(起訖相同、跨月、跨年、年界): SQL文字', function() {

    let F = { dateNoTz: 'floating' }
    let and = (col, a, b) => `((\`tdc\`.\`${col}\` ${a[0]} '${a[1]}' AND \`tdc\`.\`${col}\` ${b[0]} '${b[1]}'))`
    let z = (s) => `${s} +00:00`

    let rows = [
        ['DATE起訖相同(閏日)', { d: { $gte: '2024-02-29T00:00:00Z', $lte: '2024-02-29T00:00:00Z' } }, {}, and('d', ['>=', z('2024-02-29 00:00:00.000')], ['<=', z('2024-02-29 00:00:00.000')])],
        ['DATEONLY起訖相同(世紀閏日)', { o: { $gte: '2000-02-29', $lte: '2000-02-29' } }, {}, and('o', ['>=', '2000-02-29'], ['<=', '2000-02-29'])],
        ['DATEONLY跨月(閏年2月底至3月初)', { o: { $gte: '2024-02-29', $lte: '2024-03-01' } }, {}, and('o', ['>=', '2024-02-29'], ['<=', '2024-03-01'])],
        ['DATE帶偏移跨年', { d: { $gt: '2023-12-31T23:59:59.999+08:00', $lt: '2024-01-01T00:00:00+08:00' } }, {}, and('d', ['>', z('2023-12-31 15:59:59.999')], ['<', z('2023-12-31 16:00:00.000')])],
        ['DATE帶偏移跨月(偏移使UTC日期往後)', { d: { $gte: '2024-04-30T23:00:00-05:00', $lte: '2024-04-30T23:30:00-05:00' } }, {}, and('d', ['>=', z('2024-05-01 04:00:00.000')], ['<=', z('2024-05-01 04:30:00.000')])],
        ['floating跨年', { d: { $gte: '2023-12-31T23:59:59.999', $lte: '2024-01-01 00:00' } }, F, and('d', ['>=', z('2023-12-31 23:59:59.999')], ['<=', z('2024-01-01 00:00:00.000')])],
        ['floating年界', { d: { $gte: '0001-01-01T00:00:00', $lte: '9999-12-31T23:59:59.999' } }, F, and('d', ['>=', z('0001-01-01 00:00:00.000')], ['<=', z('9999-12-31 23:59:59.999')])],
        ['DATE年界', { d: { $gte: '0001-01-01T00:00:00Z', $lte: '9999-12-31T23:59:59.999Z' } }, {}, and('d', ['>=', z('0001-01-01 00:00:00.000')], ['<=', z('9999-12-31 23:59:59.999')])],
    ]

    for (let [name, find, ex, want] of rows) {
        it(name, function() {
            assert.strictEqual(where(find, ex), want)
        })
    }

    it('區間任一端不合法(不存在之日期、年0)則整體拒收', function() {
        assert.strictEqual(where({ o: { $gte: '2023-02-29', $lte: '2023-03-01' } }), 'ERR')
        assert.strictEqual(where({ o: { $gte: '0000-12-31', $lte: '0001-01-01' } }), 'ERR')
        assert.strictEqual(where({ d: { $gte: '2024-01-01T00:00:00Z', $lte: '2024-04-31T00:00:00Z' } }), 'ERR')
        assert.strictEqual(where({ d: { $in: ['2024-01-01T00:00:00', '2024-13-01T00:00:00'] } }, F), 'ERR')
    })

})


describe('日期無效輸入', function() {

    it('DATEONLY欄: 非標準寫法一律拒收', function() {
        for (let s of ['', 'garbage', '2024-2-29', '24-02-29', ' 2024-02-29', '2024-02-29 ', '2024-02-29\n', '+002024-02-29', '-002024-02-29', '2024/02/29', '20240229', '２０２４-02-29', '2024-02-29T00:00:00']) {
            assert.strictEqual(where({ o: s }), 'ERR', JSON.stringify(s))
        }
    })

    it('DATE欄(未給dateNoTz): 非帶時區之標準寫法、不存在之日期與年0一律拒收', function() {
        for (let s of ['', '2024-02-29', '2024-02-29T00:00', '2024-02-29T00:00:00', ' 2024-02-29T00:00:00Z', '2023-02-29T00:00:00Z', '2024-04-31T00:00:00+08:00', '0000-12-31T23:00:00-05:00', '10000-01-01T00:00:00Z']) {
            assert.strictEqual(where({ d: s }), 'ERR', JSON.stringify(s))
        }
    })

    it('toFloating: 非無時區標準寫法之字串與非日期值回null', function() {
        for (let s of ['', 'garbage', '2024-02-29', '10000-01-01T00:00:00', '-001-01-01T00:00:00', '2024-02-29T00:00:00\n', ' 2024-02-29T00:00:00', '2023-02-29T00:00:00Z', '2024-04-31T12:00:00+08:00', '0000-12-31T23:00:00-05:00', null, undefined, true, {}, [], NaN, Infinity, new Date(NaN)]) {
            assert.strictEqual(toFloating(s), null, String(s))
        }
    })

})


describe('帶時區字串之時分秒範圍: 00:00:00–23:59:59以外者拒收, 與無時區路徑一致(R27)', function() {

    //BAD_TIMES, 超出範圍之時分秒; 其中24:00一族為JavaScript讀作次日00:00而原受理者, 其餘原即解析失敗(回歸守則)
    let BAD_TIMES = ['24:00:00', '24:00', '24:00:00.000', '24:00:00.001', '24:30:00', '23:60:00', '23:59:60', '25:00:00']
    let ZONES = ['Z', '+08:00', '+0800', '-05:00']
    let SEPS = ['T', ' ']
    let BADS = BAD_TIMES.flatMap((t) => SEPS.flatMap((sep) => ZONES.map((z) => `2024-02-29${sep}${t}${z}`)))

    it('前提: JavaScript把2024-02-29T24:00:00Z讀作2024-03-01T00:00:00Z(修前受理之來源)', function() {
        assert.strictEqual(new Date('2024-02-29T24:00:00Z').toISOString(), '2024-03-01T00:00:00.000Z')
        assert.strictEqual(Date.parse('2024-02-29 24:00+0800'), Date.parse('2024-02-29T16:00:00Z'))
    })

    it('DATE欄條件(未給dateNoTz、floating、local): 一律拒收', function() {
        for (let s of BADS) {
            for (let ex of [{}, { dateNoTz: 'floating' }, { dateNoTz: 'local' }]) {
                assert.strictEqual(where({ d: s }, ex), 'ERR', `${JSON.stringify(s)} ${JSON.stringify(ex)}`)
            }
        }
    })

    it('DATE欄條件之各運算子與區間端點: 任一端超出即整體拒收', function() {
        let bad = '2024-02-29T24:00:00Z'
        let ok = '2024-02-29T12:00:00Z'
        for (let find of [{ d: { $eq: bad } }, { d: { $ne: bad } }, { d: { $lt: bad } }, { d: { $lte: bad } }, { d: { $gt: bad } }, { d: { $gte: bad } },
            { d: { $in: [ok, bad] } }, { d: { $nin: [ok, bad] } }, { d: { $gte: ok, $lte: bad } }, { $or: [{ s: 'a' }, { d: bad }] }]) {
            assert.strictEqual(where(find), 'ERR', JSON.stringify(find))
        }
    })

    it('toFloating: 回null', function() {
        for (let s of BADS) {
            assert.strictEqual(toFloating(s), null, JSON.stringify(s))
        }
    })

    it('合法之帶時區字串: 受理, 送出之UTC時間不變', function() {
        let rows = [
            ['2024-02-29T00:00:00Z', '2024-02-29 00:00:00.000'],
            ['2024-02-29T23:59:59Z', '2024-02-29 23:59:59.000'],
            ['2024-02-29T23:59:59.999999Z', '2024-02-29 23:59:59.999'],
            ['2024-02-29T23:59+08:00', '2024-02-29 15:59:00.000'],
            ['2024-02-29 00:00:00+0800', '2024-02-28 16:00:00.000'],
            ['2024-02-29T20:00:00-05:00', '2024-03-01 01:00:00.000'],
            ['2024-02-29T12:00:00+23:59', '2024-02-28 12:01:00.000'],
        ]
        for (let [s, t] of rows) {
            assert.strictEqual(where({ d: s }), `(\`tdc\`.\`d\` = '${t} +00:00')`, s)
            assert.ok(toFloating(s) instanceof Date, s)
        }
    })

    //寫入側: genDateChecker回傳第一個無效欄名(與寫入入口之拒收同一判定, 見api-date-write)
    let chk = genDateChecker(md.rawAttributes)

    //W_BAD, 寫入側帶時區指示之超出範圍字串(sequelize經new Date或moment受理之寫法, 含小寫t與z、GMT、擴充年、RFC式)
    let W_BAD = [
        '2024-02-29T24:00:00Z', '2024-02-29 24:00:00Z', '2024-02-29T24:00+08:00', '2024-02-29T24:00:00.000+0800', '2024-02-29t24:00:00z',
        '2024-02-29T24:00:00 +08:00', '2024/02/29 24:00:00 +0800', '+002024-02-29T24:00:00Z', '2024-02-29T24:00:00GMT', 'Thu, 29 Feb 2024 24:00:00 GMT',
        'Thu, 29 Feb 2024 23:59:60 GMT', '2024-02-29T23:60:00Z', '2024-02-29T23:59:60+08:00', '2024-02-29T25:00:00Z',
        //以下僅moment(DATEONLY欄)受理而讀作次日: ±hh偏移、只寫時、無冒號之基本格式、逗號小數
        '2024-02-29T24:00:00+08', '2024-02-29T24Z', '2024-02-29T24+08:00', '20240229T240000Z', '20240229 240000+0800', '2024-02-29T24:00:00,000Z',
    ]

    it('寫入側DATE欄與DATEONLY欄: 字串與String包裝物件一律拒收', function() {
        for (let s of W_BAD) {
            for (let v of [s, Object(s)]) {
                assert.strictEqual(chk({ id: 'a', d: v }), 'd', `d ${JSON.stringify(s)}`)
                assert.strictEqual(chk({ id: 'a', o: v }), 'o', `o ${JSON.stringify(s)}`)
            }
        }
    })

    it('寫入側DATE欄: 經new Date之原始值為超出範圍之帶時區字串者(陣列、自訂toString、自訂Symbol.toPrimitive、跨realm之陣列)拒收', function() {
        let s = '2024-02-29T24:00:00Z'
        for (let v of [[s], { toString: () => s }, { [Symbol.toPrimitive]: () => s }, vm.runInNewContext(`['${s}']`)]) {
            assert.strictEqual(chk({ id: 'a', d: v }), 'd')
        }
    })

    it('寫入側: 檢核之值即使用之值(具狀態之toString只求值一次, 記錄換成已檢核之Date)', function() {
        let n = 0
        let v = { toString: () => (n++ === 0 ? '2024-02-29T12:00:00Z' : '2024-02-29T24:00:00Z') }
        let rec = { id: 'a', d: v }
        assert.strictEqual(chk(rec), null)
        assert.strictEqual(n, 1)
        assert.ok(rec.d instanceof Date)
        assert.strictEqual(rec.d.toISOString(), '2024-02-29T12:00:00.000Z')
    })

    it('寫入側: 跨realm之Date取其時間值(不經toString而遺失毫秒)', function() {
        let rec = { id: 'a', d: vm.runInNewContext('new Date(1709251199123)') }
        assert.strictEqual(chk(rec), null)
        assert.strictEqual(rec.d.getTime(), 1709251199123)
    })

    it('寫入側: 合法帶時區字串與非字串之時間值照常受理', function() {
        let moment = createRequire(import.meta.url)('moment')
        let oks = [
            '2024-02-29T00:00:00Z', '2024-02-29T23:59:59.999Z', '2024-02-29T23:59:59+0800', '2024-02-29 12:30-05:00', 'Thu, 29 Feb 2024 23:59:59 GMT',
            Object('2024-02-29T23:59:59Z'), ['2024-02-29T23:59:59Z'], { toString: () => '2024-02-29T23:59:59Z' }, new Date('2024-02-29T23:59:59Z'),
            { [Symbol.toPrimitive]: () => '2024-02-29T23:59:59Z' }, //new Date以Symbol.toPrimitive取值, 檢核須取同一值
            Date.parse('2024-02-29T23:59:59Z'), moment('2024-02-29T23:59:59Z'), vm.runInNewContext('new Date(1709251199000)'),
        ]
        for (let v of oks) {
            assert.strictEqual(chk({ id: 'a', d: v }), null, String(v))
        }
        //含非時間字樣之對照(不得誤判為時分秒越界): 年月'2599-02'、年份在尾端之'Jan 1 2599 GMT'
        for (let v of ['2024-02-29T23:59:59Z', '2024-02-29T12:00:00+08:00', Object('2024-02-29T00:00:00Z'), new Date('2024-02-29T12:00:00Z'), '2024-02-29',
            '2024-02-29T23Z', '2024-02-29T23:59:59+08', '20240229T235959Z', '2599-02']) {
            assert.strictEqual(chk({ id: 'a', o: v }), null, String(v))
        }
        for (let v of ['Jan 1 2599 GMT', 'Jan 1 2599 Z']) {
            assert.strictEqual(chk({ id: 'a', d: v }), null, v)
        }
    })

})


describe('寫入側日期字串: 日期須存在、時分秒須在00:00:00–23:59:59(R27, 與條件側一致)', function() {

    let chk = genDateChecker(md.rawAttributes)
    let MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    let FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

    //FORMS, new Date(DATE欄)或moment(DATEONLY欄, 含退回Date)受理之寫法, 皆不含時分秒; 其不存在之日期原多被進位至次月
    let FORMS = {
        iso: (y, m, d) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`,
        isoT: (y, m, d) => `${pad(y, 4)}-${pad(m)}-${pad(d)}T10:20:30`,
        isoSpace: (y, m, d) => `${pad(y, 4)}-${pad(m)}-${pad(d)} 10:20`,
        isoZ: (y, m, d) => `${pad(y, 4)}-${pad(m)}-${pad(d)}T00:00:00Z`,
        isoOffset: (y, m, d) => `${pad(y, 4)}-${pad(m)}-${pad(d)}T23:00:00-05:00`,
        isoDateZ: (y, m, d) => `${pad(y, 4)}-${pad(m)}-${pad(d)}Z`,
        isoExt: (y, m, d) => `+00${pad(y, 4)}-${pad(m)}-${pad(d)}T00:00:00Z`,
        slash: (y, m, d) => `${y}/${pad(m)}/${pad(d)}`,
        dot: (y, m, d) => `${y}.${pad(m)}.${pad(d)}`,
        blank: (y, m, d) => `${y} ${pad(m)} ${pad(d)}`,
        loose: (y, m, d) => `${y}-${m}-0${d}`,
        mdy: (y, m, d) => `${pad(m)}/${pad(d)}/${y}`,
        mdyDash: (y, m, d) => `${m}-${d}-${y}`,
        monDY: (y, m, d) => `${MON[m - 1]} ${d} ${y}`,
        dMonY: (y, m, d) => `${d} ${MON[m - 1]} ${y}`,
        fullDY: (y, m, d) => `${FULL[m - 1]} ${d}, ${y}`,
        dashMon: (y, m, d) => `${d}-${MON[m - 1]}-${y}`,
        yMonD: (y, m, d) => `${y}-${MON[m - 1]}-${d}`,
        glued: (y, m, d) => `${d}${MON[m - 1]}${y}`,
        timeFirst: (y, m, d) => `10:00 ${MON[m - 1]} ${d} ${y}`,
        rfcLike: (y, m, d) => `${d} ${MON[m - 1]} ${y} 10:00:00 GMT`,
        ampm: (y, m, d) => `${MON[m - 1]} ${d} ${y} 10:00 PM`,
        zoneName: (y, m, d) => `${y}/${pad(m)}/${pad(d)} EST`,
        gmtDate: (y, m, d) => `${d} ${MON[m - 1]} ${y} GMT+0800`,
        comment: (y, m, d) => `${d} ${MON[m - 1]} ${y} (31)`,
    }
    let ACCEPTED_BASE = [[2024, 2, 29], [2024, 4, 30]] //各寫法之存在日期(證該寫法確為轉換器所受理)
    let NONEXIST = [[2023, 2, 29], [2024, 2, 30], [2024, 4, 31], [2100, 2, 29], [1900, 2, 29], [2024, 11, 31]]

    it('不存在之日期: 各寫法之DATE與DATEONLY欄皆拒收; 同寫法之存在日期受理(前提)', function() {
        let nBase = { d: 0, o: 0 }
        for (let [name, f] of Object.entries(FORMS)) {
            for (let [y, m, d] of ACCEPTED_BASE) {
                let s = f(y, m, d)
                for (let col of ['d', 'o']) {
                    let r = chk({ id: 'a', [col]: s })
                    if (r === null) {
                        nBase[col]++
                    }
                    assert.ok(r === null || (col === 'o' && Number.isNaN(new Date(s).getTime())), `存在日期誤拒: ${col} ${name} ${s}`)
                }
            }
            for (let [y, m, d] of NONEXIST) {
                let s = f(y, m, d)
                assert.strictEqual(chk({ id: 'a', d: s }), 'd', `d ${name} ${s}`)
                assert.strictEqual(chk({ id: 'a', o: s }), 'o', `o ${name} ${s}`)
            }
        }
        assert.ok(nBase.d >= 45 && nBase.o >= 30, `前提不足: ${JSON.stringify(nBase)}`)
    })

    it('兩位數年與僅moment受理之寫法: 不存在之日期拒收', function() {
        for (let s of ['Feb 29, 23', '2/30/24', '4/31/24', '31 Apr 24', '2/29/99']) {
            assert.strictEqual(chk({ id: 'a', d: s }), 'd', `d ${s}`)
            assert.strictEqual(chk({ id: 'a', o: s }), 'o', `o ${s}`)
        }
        for (let s of ['20240230', '2023-366', '2024-02-30T24Z']) {
            assert.strictEqual(chk({ id: 'a', o: s }), 'o', `o ${s}`)
        }
    })

    it('無時區之超出範圍時分秒(24:00一族; JavaScript與moment讀作次日)拒收', function() {
        for (let s of ['2024-02-29T24:00:00', '2024-02-29 24:00', '2024-02-29t24:00:00', '2024-02-29T24:00:00.000000', '2024/02/29 24:00', '2024/02/29 24:0', '2024/02/29 24:0:0',
            'Feb 29 2024 24:00', '29 Feb 2024 24:00:00', 'Mon Feb 29 24:00:00 2024', '2/29/2024 24:00']) {
            assert.strictEqual(chk({ id: 'a', d: s }), 'd', `d ${s}`)
            assert.strictEqual(chk({ id: 'a', o: s }), 'o', `o ${s}`)
        }
        for (let s of ['2024-02-29T24', '20240229T2400', '20240229 2400', '2024-060T24']) {
            assert.strictEqual(chk({ id: 'a', o: s }), 'o', `o ${s}`)
        }
    })

    it('String包裝與經new Date取得字串之物件(DATE欄): 不存在日期與24:00同拒', function() {
        for (let s of ['2024-02-30T10:00:00', '2024-02-29T24:00:00']) {
            for (let v of [Object(s), [s], { toString: () => s }]) {
                assert.strictEqual(chk({ id: 'a', d: v }), 'd', `${s} ${Object.prototype.toString.call(v)}`)
            }
            assert.strictEqual(chk({ id: 'a', o: Object(s) }), 'o', s)
        }
    })

    it('括號註解(含巢狀、未閉合)與解析器同樣忽略: 註解內之24:00與數字不影響, 註解外之不存在日期照拒', function() {
        for (let v of ['29 Feb 2024 (31 (24:00) 31)', '29 Feb 2024 (24:00', '(30) 29 Feb 2024', '2024-02-29 (a (b) 25:00 c)']) {
            assert.strictEqual(chk({ id: 'a', d: v }), null, `d ${v}`)
        }
        for (let v of ['30 Feb 2024 (29 (28) 27)', '30 Feb (2024) 2024', '(1) 29 Feb 2023']) {
            assert.strictEqual(chk({ id: 'a', d: v }), 'd', `d ${v}`)
        }
    })

    it('存在日期且時分秒在範圍內者照常受理(含兩位數年之日欄為28而年為31、註解內數字、區段寫法)', function() {
        for (let v of ['2024-02-29', '2024-02-29T23:59:59', '2024/02/29 23:59:59', '2/28/31', '1/31/30', '3/29/31', '12/31/2024', 'Jan 31 31', '31 Jan 2024 10:00 PM', '2024/01/31 EST',
            '2024-02-29 (31)', '2024-02-29 (24:00)', '0099-12-31', '2011/12/30', 'Feb 29 2024 12:00 AM']) {
            assert.strictEqual(chk({ id: 'a', d: v }), null, `d ${v}`)
        }
        for (let v of ['2024-02-29', '2024-02-29T23:59:59', '2/29/2024', '12/31/2024', '2024-060', '20240229', '20240229 235959', '/Date(1709164800000)/']) {
            assert.strictEqual(chk({ id: 'a', o: v }), null, `o ${v}`)
        }
    })

})


describe('日期之主機時區行為(node子行程env.TZ)', function() {

    this.timeout(180000)

    let RUNNER = path.resolve('./test/tools/dateTzRunner.mjs')

    let run = (tz, cases, probes) => {
        let out = execFileSync(process.execPath, [RUNNER], {
            env: { ...process.env, TZ: tz },
            input: JSON.stringify({ cases, probes }),
            encoding: 'utf8',
            windowsHide: true,
            timeout: 120000,
            maxBuffer: 64 * 1024 * 1024,
        })
        return JSON.parse(out)
    }

    //PROBES, 2026-01-15、2026-07-15與2011-12-15之UTC午夜
    let PROBES = [Date.UTC(2026, 0, 15), Date.UTC(2026, 6, 15), Date.UTC(2011, 11, 15)]

    //ZONES, 各時區於PROBES之getTimezoneOffset(分鐘, UTC減本地)
    let ZONES = {
        'UTC': [0, 0, 0],
        'Asia/Taipei': [-480, -480, -480],
        'America/New_York': [300, 240, 300],
        'America/Sao_Paulo': [180, 180, 120],
        'Australia/Lord_Howe': [-660, -630, -660],
        'Pacific/Apia': [-780, -780, 600],
        'Pacific/Kiritimati': [-840, -840, -840],
    }
    let NAMES = Object.keys(ZONES)

    let u = (s) => (s.length === 16 ? `${s}:00.000 +00:00` : `${s}.000 +00:00`) //'YYYY-MM-DD HH:mm'或'YYYY-MM-DD HH:mm:ss'
    let f = (s) => `${s}.000Z`

    //LOCAL, 'local'(依主機時區解析)之期望, 依NAMES順序; 'ERR'為該時區下不存在(夏令跳過、整日跳過)或曆法不存在
    let LOCAL = {
        '2026-03-08T02:30:00': [u('2026-03-08 02:30'), u('2026-03-07 18:30'), 'ERR', u('2026-03-08 05:30'), u('2026-03-07 15:30'), u('2026-03-07 13:30'), u('2026-03-07 12:30')],
        '2026-10-04T02:15:00': [u('2026-10-04 02:15'), u('2026-10-03 18:15'), u('2026-10-04 06:15'), u('2026-10-04 05:15'), 'ERR', u('2026-10-03 13:15'), u('2026-10-03 12:15')],
        '2011-12-30T12:00:00': [u('2011-12-30 12:00'), u('2011-12-30 04:00'), u('2011-12-30 17:00'), u('2011-12-30 14:00'), u('2011-12-30 01:00'), 'ERR', u('2011-12-29 22:00')],
        '2024-02-29T00:00:00': [u('2024-02-29 00:00'), u('2024-02-28 16:00'), u('2024-02-29 05:00'), u('2024-02-29 03:00'), u('2024-02-28 13:00'), u('2024-02-28 11:00'), u('2024-02-28 10:00')],
        '2023-02-29T00:00:00': Array(7).fill('ERR'),
        '0001-06-01T12:00:00': Array(7).fill('ERR'), //R4④: 'local'不收年0001–0099
        '0050-06-01T12:00:00': Array(7).fill('ERR'),
        '0099-12-31T12:00:00': Array(7).fill('ERR'),
    }

    //SAME, 與主機時區無關之期望[kind, v, want]
    let SAME = [
        ['floating', '2026-03-08T02:30:00', f('2026-03-08T02:30:00')], //夏令跳過之時刻於浮動空間合法
        ['floating', '2026-10-04T02:15:00', f('2026-10-04T02:15:00')],
        ['floating', '2011-12-30T12:00:00', f('2011-12-30T12:00:00')], //整日跳過之日
        ['floating', '0001-01-01T00:00:00', f('0001-01-01T00:00:00')],
        ['floating', '0050-06-01 12:34:56.789', '0050-06-01T12:34:56.789Z'],
        ['floating', '0000-12-31T12:00:00', null],
        ['floating', '2023-02-29T00:00:00', null],
        ['floatingWall', [1, 6, 1, 12, 0, 0, 0], f('0001-06-01T12:00:00')],
        ['floatingWall', [50, 6, 1, 12, 34, 56, 789], '0050-06-01T12:34:56.789Z'],
        ['floatingWall', [99, 12, 31, 12, 0, 0, 0], f('0099-12-31T12:00:00')],
        ['floatingWall', [100, 1, 1, 12, 0, 0, 0], f('0100-01-01T12:00:00')],
        ['floatingWall', [999, 2, 28, 12, 0, 0, 0], f('0999-02-28T12:00:00')],
        ['floatingWall', [2024, 2, 29, 12, 0, 0, 5], '2024-02-29T12:00:00.005Z'],
        ['floatingWall', [9999, 12, 31, 12, 0, 0, 0], f('9999-12-31T12:00:00')],
        ['floatingWall', [10000, 1, 1, 12, 0, 0, 0], null],
        ['floatingWall', [0, 6, 1, 12, 0, 0, 0], null],
        ['floatingWall', [-1, 6, 1, 12, 0, 0, 0], null],
        ['dateonlyAccept', '2011-12-30', 'OK'], //曆法判定不經主機時區(整日跳過之日亦受理)
        ['dateonlyAccept', '2023-02-29', 'ERR'],
        ['dateonly', '2026-03-08', '2026-03-08'],
        ['date', '2011-12-30T12:00:00Z', u('2011-12-30 12:00')],
    ]

    //EPOCH, 2026-01-01T00:00:00Z之瞬間經toFloating(Date), 依NAMES順序為各時區之牆上時間
    let EPOCH = [f('2026-01-01T00:00:00'), f('2026-01-01T08:00:00'), f('2025-12-31T19:00:00'), f('2025-12-31T21:00:00'), f('2026-01-01T11:00:00'), f('2026-01-01T13:00:00'), f('2026-01-01T14:00:00')]

    let got = {}

    before(function() {
        let cases = [
            ...Object.keys(LOCAL).map((s) => ['local', s]),
            ...SAME.map(([kind, v]) => [kind, v]),
            ['floatingEpoch', Date.UTC(2026, 0, 1)],
        ]
        for (let tz of NAMES) {
            got[tz] = run(tz, cases, PROBES)
        }
    })

    NAMES.forEach((tz, i) => {

        it(`${tz}: 時區已生效; 'local'依主機時區, toFloating與無時區日期字串之判定同期望`, function() {
            let r = got[tz]
            assert.deepStrictEqual(r.offsets, ZONES[tz], '時區未生效')
            let nLocal = Object.keys(LOCAL).length
            Object.keys(LOCAL).forEach((s, k) => {
                assert.strictEqual(r.results[k], LOCAL[s][i], `local ${s}`)
            })
            SAME.forEach(([kind, v, want], k) => {
                assert.strictEqual(r.results[nLocal + k], want, `${kind} ${JSON.stringify(v)}`)
            })
            assert.strictEqual(r.results[nLocal + SAME.length], EPOCH[i], 'floatingEpoch')
        })

    })

    it('寫入側日期存在之判定與主機時區無關(含負偏移與+14, 帶時區字樣之純日期)', function() {
        let zones = { 'Etc/GMT+12': 720, 'America/New_York': 300, 'UTC': 0, 'Asia/Taipei': -480, 'Pacific/Kiritimati': -840, 'Pacific/Apia': -780 }
        let bad = ['2024/02/30 EST', '30 Feb 2024 GMT+0800', '30 Feb 2024 GMT', '2024/04/31Z', '2024-02-30', '2024-02-30T23:00:00-05:00', '2023/02/29', 'Feb 29, 23']
        let ok = ['2024/02/29 EST', '29 Feb 2024 GMT+0800', '30 Apr 2024 GMT', '2024/02/28Z', '2024-02-29', '2024-02-29T23:00:00-05:00', '2011/12/30', '2/28/31']
        let cases = [...bad.map((s) => ['writeD', s]), ...bad.map((s) => ['writeO', s]), ...ok.map((s) => ['writeD', s])]
        let want = [...bad.map(() => 'rej'), ...bad.map(() => 'rej'), ...ok.map(() => 'ok')]
        for (let [tz, off] of Object.entries(zones)) {
            let r = run(tz, cases, [Date.UTC(2026, 0, 15)])
            assert.deepStrictEqual(r.offsets, [off], `${tz} 時區未生效`)
            r.results.forEach((got, k) => {
                assert.strictEqual(got, want[k], `${tz} ${cases[k][0]} ${cases[k][1]}`)
            })
        }
    })

    it('UTC主機: toFloating之帶時區字串與數字epoch(成功與牆上年越界)', function() {
        let rows = [
            ['2024-02-29T12:00:00Z', '2024-02-29T12:00:00.000Z'],
            ['2024-02-29 12:00:00+08:00', '2024-02-29T04:00:00.000Z'],
            ['2000-02-29T00:00:00+0545', '2000-02-28T18:15:00.000Z'],
            ['2023-12-31T23:30:00-05:00', '2024-01-01T04:30:00.000Z'],
            ['0001-01-01T00:00:00+00:01', null], //瞬間在UTC年0
            ['9999-12-31T23:30:00-05:00', null], //瞬間在UTC年10000
            [1767225600000, '2026-01-01T00:00:00.000Z'],
            [0, '1970-01-01T00:00:00.000Z'],
        ]
        let r = run('UTC', rows.map(([v]) => ['floating', v]), PROBES)
        assert.deepStrictEqual(r.offsets, ZONES.UTC, '時區未生效')
        rows.forEach(([v, want], k) => {
            assert.strictEqual(r.results[k], want, `floating ${v}`)
        })
    })

    it('UTC主機: \'local\'之曆法邊界 = 預言機(年0001–0099依R4④拒收), toFloating(epoch)之年界', function() {
        let epochs = [
            [-62167219200000, null], //0000-01-01
            [-62135596800001, null], //0000-12-31T23:59:59.999
            [-62135596800000, '0001-01-01T00:00:00.000Z'],
            [253402300799999, '9999-12-31T23:59:59.999Z'],
            [253402300800000, null], //10000-01-01
            [-62198755200000, null], //-0001-01-01
        ]
        let cases = [
            ...CAL.map((c) => ['local', `${c.s}T12:00:00`]),
            ...epochs.map(([ms]) => ['floatingEpoch', ms]),
        ]
        let r = run('UTC', cases, PROBES)
        assert.deepStrictEqual(r.offsets, ZONES.UTC, '時區未生效')
        CAL.forEach((c, k) => {
            let want = c.valid && c.y >= 100 ? `${c.s} 12:00:00.000 +00:00` : 'ERR'
            assert.strictEqual(r.results[k], want, `local ${c.s}`)
        })
        epochs.forEach(([ms, want], k) => {
            assert.strictEqual(r.results[CAL.length + k], want, `floatingEpoch ${ms}`)
        })
    })

    //第866項、第1917項('local'經wsemi之time2msTZ; R4②⑥): 主機時區下之空窗(不存在)與重疊(出現兩次)皆拒收而訊息分得出何者, 兩端之邊界(空窗前1秒、空窗後首刻、重疊前1秒、重疊首刻與末秒、重疊後首刻)
    //期望為各時區之tzdata事實(偏移見註), 依時區列出[字串, 送出之UTC時間或拒收之訊息]; 無夏令之時區(Asia/Taipei)同一批字串皆唯一
    let NONE = 'invalid find: date-time does not exist in the host time zone at [find.d]'
    let TWICE = 'invalid find: date-time occurs twice in the host time zone at [find.d]'
    let GAPS = {
        //EST -05:00 / EDT -04:00; 2026-03-08 02:00→03:00, 2026-11-01 02:00→01:00
        'America/New_York': {
            probes: [300, 240],
            rows: [
                ['2026-03-08T01:59:59', u('2026-03-08 06:59:59')],
                ['2026-03-08T02:00:00', NONE],
                ['2026-03-08T02:30:00', NONE],
                ['2026-03-08T02:59:59.999', NONE],
                ['2026-03-08T03:00:00', u('2026-03-08 07:00')],
                ['2026-11-01T00:59:59', u('2026-11-01 04:59:59')],
                ['2026-11-01T01:00:00', TWICE],
                ['2026-11-01T01:30:00', TWICE],
                ['2026-11-01T01:59:59.999', TWICE],
                ['2026-11-01T02:00:00', u('2026-11-01 07:00')],
            ],
        },
        //GMT +00:00 / BST +01:00; 2026-03-29 01:00→02:00, 2026-10-25 02:00→01:00
        'Europe/London': {
            probes: [0, -60],
            rows: [
                ['2026-03-29T00:59:59', u('2026-03-29 00:59:59')],
                ['2026-03-29T01:00:00', NONE],
                ['2026-03-29 01:30', NONE],
                ['2026-03-29T02:00:00', u('2026-03-29 01:00')],
                ['2026-10-25T00:59:59', u('2026-10-24 23:59:59')],
                ['2026-10-25T01:00:00', TWICE],
                ['2026-10-25 01:30', TWICE],
                ['2026-10-25T01:59:59', TWICE],
                ['2026-10-25T02:00:00', u('2026-10-25 02:00')],
                ['2026-10-25T03:30:00.5', '2026-10-25 03:30:00.500 +00:00'],
            ],
        },
        //+10:30 / 夏令+11:00(半小時); 2026-10-04 02:00→02:30, 2026-04-05 02:00→01:30
        'Australia/Lord_Howe': {
            probes: [-660, -630],
            rows: [
                ['2026-10-04T01:59:59', u('2026-10-03 15:29:59')],
                ['2026-10-04T02:00:00', NONE],
                ['2026-10-04T02:15:00', NONE],
                ['2026-10-04T02:30:00', u('2026-10-03 15:30')],
                ['2026-04-05T01:29:59', u('2026-04-04 14:29:59')],
                ['2026-04-05T01:30:00', TWICE],
                ['2026-04-05T01:59:59', TWICE],
                ['2026-04-05T02:00:00', u('2026-04-04 15:30')],
            ],
        },
        //整日跳過: 2011-12-29 24:00(-10:00)即2011-12-31 00:00(+14:00)
        'Pacific/Apia': {
            probes: [-780, -780],
            rows: [
                ['2011-12-29T23:59:59', u('2011-12-30 09:59:59')],
                ['2011-12-30T00:00:00', NONE],
                ['2011-12-30T23:59:59', NONE],
                ['2011-12-31T00:00:00', u('2011-12-30 10:00')],
            ],
        },
        //+08:00, 無夏令: 他時區之空窗與重疊之字串於此皆唯一
        'Asia/Taipei': {
            probes: [-480, -480],
            rows: [
                ['2026-03-08T02:30:00', u('2026-03-07 18:30')],
                ['2026-11-01T01:30:00', u('2026-10-31 17:30')],
                ['2026-03-29T01:30:00', u('2026-03-28 17:30')],
                ['2026-10-25T01:30:00', u('2026-10-24 17:30')],
                ['2026-10-04T02:15:00', u('2026-10-03 18:15')],
                ['2011-12-30T12:00:00', u('2011-12-30 04:00')],
            ],
        },
    }

    Object.keys(GAPS).forEach((tz) => {

        it(`${tz}: 時區已生效; 'local'之空窗與重疊皆拒收而訊息相異、邊界; 未給dateNoTz與'floating'者不看主機時區(第866、1917項, R4②⑥)`, function() {
            let { probes, rows } = GAPS[tz]
            let kinds = ['localWhy', 'date', 'floatCond', 'floating']
            let r = run(tz, kinds.flatMap((kind) => rows.map(([s]) => [kind, s])), [Date.UTC(2026, 0, 15), Date.UTC(2026, 6, 15)])
            assert.deepStrictEqual(r.offsets, probes, '時區未生效')
            assert.strictEqual(r.zone, tz, '子行程之主機時區名')
            let [local, date, floatCond, floating] = kinds.map((_, i) => r.results.slice(i * rows.length, (i + 1) * rows.length))
            assert.deepStrictEqual(local, rows.map(([, want]) => want))
            assert.deepStrictEqual(date, rows.map(() => 'ERR'), '未給dateNoTz者一律拒收無時區之字串')
            assert.deepStrictEqual(floatCond, floating.map((s) => `${s.replace('T', ' ').replace('Z', '')} +00:00`))
            assert.deepStrictEqual(floating, rows.map(([s]) => new Date(`${s.replace(' ', 'T')}Z`).toISOString()))
        })

    })

    it('主機時區名不為Intl所收(TZ為不存在之時區名)者: \'local\'一律拒收, 其餘路徑不受影響(第866項; 修前Date退回UTC而把牆上時間當成UTC)', function() {
        let cases = [
            ['local', '2026-01-01T00:00:00'],
            ['local', '2026-07-01T12:34:56.789'],
            ['date', '2026-01-01T00:00:00Z'],
            ['floating', '2026-01-01T00:00:00'],
            ['dateonlyAccept', '2026-01-01'],
        ]
        let r = run('Foo/Bar', cases, [Date.UTC(2026, 0, 15), Date.UTC(2026, 6, 15)])
        //前提: 主機時區名之可用與否依執行環境之ICU而定(本機Windows實測為'Etc/Unknown'而Date退回UTC); 依子行程回報之名稱是否為Intl所收定期望, 兩支皆斷言
        let accepted = false
        try {
            new Intl.DateTimeFormat('en-US', { timeZone: r.zone })
            accepted = typeof r.zone === 'string' && r.zone !== ''
        }
        catch (err) {}
        if (!accepted) {
            assert.deepStrictEqual(r.results.slice(0, 2), ['ERR', 'ERR'], `主機時區名[${r.zone}]不為Intl所收, 'local'須拒收`)
        }
        else {
            //ICU退回可辨識之時區(如Linux上之/etc/localtime): 'local'依該時區換算——送出之瞬間以Intl於該時區格式化須即所給之牆上時間(獨立於被測碼之往返核對; 第866項外審neon F2: 不假設偏移為0)
            let wallIn = (sent) => {
                let ms = Date.parse(sent.replace(' ', 'T').replace(' +00:00', 'Z'))
                let p = {}
                for (let x of new Intl.DateTimeFormat('en-US', { timeZone: r.zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 }).formatToParts(ms)) {
                    p[x.type] = x.value
                }
                return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}.${p.fractionalSecond}`
            }
            assert.ok(r.results[0] !== 'ERR' && r.results[1] !== 'ERR', `主機時區名[${r.zone}]可用, 'local'不應拒收`)
            assert.strictEqual(wallIn(r.results[0]), '2026-01-01T00:00:00.000')
            assert.strictEqual(wallIn(r.results[1]), '2026-07-01T12:34:56.789')
        }
        assert.deepStrictEqual(r.results.slice(2), [u('2026-01-01 00:00'), f('2026-01-01T00:00:00'), 'OK'])
    })

})
