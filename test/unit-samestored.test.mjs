import assert from 'assert/strict'
import Sequelize from 'sequelize'
import isSameStored from '../src/isSameStored.mjs'


//save之[內容相同]以存入後之內容比對(rulebook R38)之純函數判定表, 不連資料庫; 對真資料庫之逐欄型別驗證見test/api-rowinput.mjs
//判為相同者不寫入, 故誤判為相同即漏寫: 每一可判為相同之寫法, 皆附值相近而存入後不同者, 後者須為false


let DT = Sequelize.DataTypes
let D = (s) => new Date(s)

//bindOf, 仿sequelize對該型別所綁定之值(數字、日期、JSON、二進位), 其餘原樣
let bindOf = (v, type) => {
    if (type.key === 'JSON') {
        return JSON.stringify(v)
    }
    if (type.key === 'DATE') {
        return D(v).toISOString().replace('T', ' ').replace('Z', ' +00:00')
    }
    if (type.key === 'BLOB') {
        return Buffer.isBuffer(v) ? v : Buffer.from(String(v))
    }
    return v
}

//same, 以指定方言判定
let same = (dialect, type, v, cur) => isSameStored(v, cur, type, dialect, (u) => bindOf(u, type))

let T = {
    str: DT.STRING(50),
    chr: new DT.CHAR(4),
    txt: new DT.TEXT(),
    int: new DT.INTEGER(),
    big: new DT.BIGINT(),
    flo: new DT.FLOAT(),
    rea: new DT.REAL(),
    dec: new DT.DECIMAL(10, 2),
    decInt: new DT.DECIMAL(),
    decLong: new DT.DECIMAL(30, 10),
    boo: new DT.BOOLEAN(),
    dat: new DT.DATE(),
    tim: new DT.TIME(),
    blo: new DT.BLOB(),
    jso: new DT.JSON(),
    uui: new DT.UUID(),
}

//CASES, [型別, 待寫入之值, 現值(讀回者), sqlite之應然, mssql之應然]; null者表示該方言不會讀回此形態而不驗
let CASES = [

    //相同之值
    ['str', 'a', 'a', true, true],
    ['str', null, null, true, true],
    ['blo', Buffer.from([1, 2]), Buffer.from([1, 2]), true, true],
    ['blo', Buffer.from([1, 2]), Buffer.from([1, 3]), false, false],
    ['blo', 'ab', Buffer.from('ab'), true, true],

    //null與查無該欄
    ['str', null, '', false, false],
    ['str', '', null, false, false],
    ['int', 0, null, false, false],
    ['str', 'a', undefined, false, false],

    //整數欄
    ['int', '5', 5, true, true],
    ['int', '05', 5, true, true],
    ['int', '-5', -5, true, true],
    ['int', '5.0', 5, false, false], //mssql拒收帶小數點之文字, 須照常送出而由資料庫回報
    ['int', ' 5', 5, false, false],
    ['int', '', 0, false, false],
    ['int', 'abc', 5, false, false],
    ['int', '6', 5, false, false],
    ['int', true, 1, true, true],
    ['int', true, 0, false, false],
    ['int', 10n, 10, true, true],
    ['big', '5', '5', true, true],
    ['big', 5, '5', null, true],
    ['big', 5n, '5', null, true],
    ['big', 5, '6', null, false],
    ['big', 9007199254740993n, '9007199254740993', null, true],
    ['big', '9007199254740991', 9007199254740991, true, null],
    ['big', '-9007199254740991', -9007199254740991, true, null],
    ['big', '9007199254740992', 9007199254740992, false, null], //逾安全整數者讀回已失真
    ['big', '9007199254740993', 9007199254740992, false, null],

    //小數欄
    ['flo', '1.1', 1.1, true, true],
    ['flo', '1.10', 1.1, true, true],
    ['flo', '1.2', 1.1, false, false],
    ['flo', '1e2', 100, false, false],
    ['flo', '1.234567890123456', 1.234567890123456, false, false], //16位, 文字與double非一一對應
    ['flo', '1.23456789012345', 1.23456789012345, true, true],
    ['rea', 1.1, Math.fround(1.1), false, true],
    ['rea', '1.1', Math.fround(1.1), false, true],
    ['rea', 1.2, Math.fround(1.1), false, false],
    ['dec', '1.50', 1.5, true, true],
    ['dec', 1.555, 1.56, false, true],
    ['dec', '1.555', 1.56, false, true],
    ['dec', 1.554, 1.55, false, true],
    ['dec', 1.555, 1.55, false, false],
    ['dec', -1.555, -1.56, false, true],
    ['dec', -1.555, -1.55, false, false],
    ['dec', 0.005, 0.01, false, true],
    ['dec', -0.001, 0, false, true],
    ['decInt', 1.5, 2, false, true],
    ['decInt', 1.4, 1, false, true],
    ['decInt', '5', 5, true, true],
    ['decLong', '1.5', 1.5, true, true],
    ['decLong', '100000.5', 100000.5, true, false], //現值於小數10位下逾15位, 讀回之數字無從分辨
    ['decLong', '12345678901234567890.1234567892', 12345678901234567000, false, false],

    //字串欄收數字與布林
    ['str', 5, '5', true, true],
    ['str', 1.5, '1.5', true, true],
    ['str', -1.5, '-1.5', true, true],
    ['str', 5, '5.0', false, false],
    ['str', 5, '6', false, false],
    ['str', -0, '0', false, false],
    ['str', 3000000000, '3000000000', false, false], //sqlite存成3000000000.0
    ['str', 1e21, '1e+21', false, false],
    ['str', 0.1234567, '0.1234567', false, false],
    ['str', 0, '0', true, true],
    ['str', 0.0001, '0.0001', true, true],
    ['str', -0.0001, '-0.0001', true, true],
    ['str', 0.00012, '0.00012', true, true],
    ['str', 0.00009, '0.00009', false, false], //sqlite存成9.0e-05
    ['str', 0.00001, '0.00001', false, false],
    ['str', -0.00005, '-0.00005', false, false],
    ['str', 0.00002, '0.00002', false, false],
    ['str', 12345678.12345, '12345678.12345', true, true], //合計13位
    ['str', 123456789.1234, '123456789.1234', true, true],
    ['str', -123456789.1234, '-123456789.1234', true, true],
    ['str', 123456789.12345, '123456789.12345', false, false], //合計14位, sqlite之尾段不一定相同
    ['str', 999999999, '999999999', true, true],
    ['str', 1000000000, '1000000000', false, false],
    ['txt', 0.00001, '0.00001', false, false],
    ['chr', 0.00001, '0.00001', false, false],
    ['str', true, '1', true, true],
    ['str', true, 'true', false, false],
    ['txt', 5, '5', true, true],
    ['uui', 5, '5', false, false], //非字串欄
    ['str', '5', '05', false, false],

    //大小寫與空白: 字串之比對分大小寫亦不去空白; mssql之CHAR欄以空白補足長度
    ['str', 'a', 'A', false, false],
    ['str', 'a', 'a ', false, false],
    ['uui', 'AB', 'ab', false, false],
    ['chr', 'a', 'a   ', false, true],
    ['chr', 'a ', 'a   ', false, true],
    ['chr', 'b', 'a   ', false, false],
    ['chr', 'a', 'a  ', false, false],
    ['str', 'a', 'a'.padEnd(50), false, false],

    //布林欄: sqlite讀回為1、0
    ['boo', true, 1, true, true],
    ['boo', false, 0, true, true],
    ['boo', true, true, true, true],
    ['boo', false, 1, false, false],
    ['boo', false, true, false, false],

    //日期: sqlite讀回為文字
    ['dat', D('2024-01-02T03:04:05.678Z'), D('2024-01-02T03:04:05.678Z'), true, true],
    ['dat', D('2024-01-02T03:04:05.678Z'), '2024-01-02 03:04:05.678 +00:00', true, null],
    ['dat', D('2024-01-02T03:04:05.679Z'), '2024-01-02 03:04:05.678 +00:00', false, null],
    ['dat', D('2024-01-02T03:04:05.679Z'), D('2024-01-02T03:04:05.678Z'), false, false],

    //時刻: mssql讀回為1970-01-01該時刻之Date
    ['tim', '10:20:30', '10:20:30', true, null],
    ['tim', '10:20:30', D('1970-01-01T10:20:30.000Z'), false, true],
    ['tim', '10:20:30.12', D('1970-01-01T10:20:30.120Z'), false, true],
    ['tim', '10:20:31', D('1970-01-01T10:20:30.000Z'), false, false],
    ['tim', '10:20', D('1970-01-01T10:20:00.000Z'), false, false],
    ['tim', '10:20:30', Object.assign(D('1970-01-01T10:20:30.000Z'), { nanosecondsDelta: 0.0001 }), false, false],
    ['dat', '10:20:30', D('1970-01-01T10:20:30.000Z'), false, false, (v) => v],

    //JSON: sqlite讀回為文字
    ['jso', { a: 1 }, '{"a":1}', true, null],
    ['jso', { a: 1, b: undefined }, '{"a":1}', true, null],
    ['jso', { d: D('2024-01-02T03:04:05.678Z'), n: NaN }, '{"d":"2024-01-02T03:04:05.678Z","n":null}', true, null],
    ['jso', { a: 2 }, '{"a":1}', false, null],
    ['jso', [1], '[1,2]', false, null],
    ['jso', { a: 1 }, '{"a":1,"b":2}', false, null],
    ['jso', 5, 5, true, null],
    ['jso', '5', 5, false, null],
    ['jso', 'x', 'x', true, null],
]


describe('unit-samestored: 待寫入之值存入後是否與現值相同(R38)', function() {

    for (let [tk, v, cur, eqSqlite, eqMssql, bind] of CASES) {
        for (let [dialect, exp] of [['sqlite', eqSqlite], ['mssql', eqMssql]]) {
            if (exp === null) {
                continue
            }
            let show = (x) => (typeof x === 'bigint' ? `${x}n` : Object.is(x, -0) ? '-0' : x instanceof Date ? `Date ${x.toISOString()}` : Buffer.isBuffer(x) ? `Buffer ${x.toString('hex')}` : JSON.stringify(x))
            it(`${dialect} ${T[tk].key}: 存入${show(v)}, 現值${show(cur)}: ${exp}`, function() {
                let r = bind ? isSameStored(v, cur, T[tk], dialect, bind) : same(dialect, T[tk], v, cur)
                assert.equal(r, exp)
            })
        }
    }

    it('其他方言只比對值與送出之值本身, 不套用未實測之對應', function() {
        for (let dialect of ['postgres', 'mysql', 'mariadb']) {
            assert.equal(same(dialect, T.dec, '1.50', 1.5), false, dialect)
            assert.equal(same(dialect, T.str, 5, '5'), false, dialect)
            assert.equal(same(dialect, T.chr, 'a', 'a   '), false, dialect)
            assert.equal(same(dialect, T.int, '5', 5), false, dialect)
            assert.equal(same(dialect, T.boo, true, 1), true, dialect)
            assert.equal(same(dialect, T.jso, { a: 1 }, '{"a":1}'), true, dialect)
        }
    })

    it('值已相同者不取送出之值', function() {
        assert.equal(isSameStored('a', 'a', T.str, 'sqlite', () => {
            throw new Error('should not be called')
        }), true)
    })

})
