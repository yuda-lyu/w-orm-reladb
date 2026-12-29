import assert from 'assert/strict'
import vm from 'vm'
import { spawnSync } from 'child_process'
import Sequelize from 'sequelize'
import cvBytes, { isBytes, isBinCol, isNoBytesCol, toBuffer } from '../src/cvBytes.mjs'
import fixWriteSql, { WRITE, BytesErr } from '../src/fixWriteSql.mjs'
import copyRows, { cloneRow, chkRows } from '../src/copyRows.mjs'


//R39(sgud/rule/rulebook_write.md): 欄位型別之分類, 與產生寫入語句時之處置; 皆不連線. 實際存入之內容見api-rowinput.mjs
//  R39之9. 不可存入位元組值之型別全集: sequelize之文字、數值、日期、布林各型別, 與model內以字串所寫而屬該四類者; 二進位欄(含STRING、CHAR之binary)、JSON、VIRTUAL、只有特定資料庫具備之專用型別不在其內
//  R39之8. mssql之二進位欄: 單列新增與更新之null以字面值NULL送出, 多列新增之值, 凡單列新增以位元組送出者亦以相同之位元組送出; 其他值、其他欄、其他資料庫與未帶標記者, 語句與未處置時逐字相同
//  R39之10. 產生語句時, 不可存入之欄有位元組值者拋BytesErr而不產生語句, 記其屬性名、值、該列與位置; 不改寫傳入之列. 寫入前只判所給之值即可確定者, 不為判定而建立實例
//  R39之11. 只及於選項之標記所指之model
//  R39之12. 複製數據時, 位元組值之內容亦為獨立之複本
//  R39之13. toBuffer所回傳之Buffer為所給之值所指之範圍, 與其共用記憶體; 數字陣列者為新配置, 每個數字一個位元組


let { DataTypes } = Sequelize
let mkSq = (dialect) => new Sequelize('worm', 'u', 'p', { dialect, logging: false, ...(dialect === 'sqlite' ? { storage: ':memory:' } : {}) })
let u8 = (...bs) => new Uint8Array(bs)


describe('R39 位元組值與欄位型別', function() {

    describe('isNoBytesCol、isBinCol(R39之9.)', function() {

        let YES = {
            'STRING': DataTypes.STRING,
            'STRING(20)': DataTypes.STRING(20),
            'CHAR': DataTypes.CHAR(10),
            'TEXT': DataTypes.TEXT,
            'TEXT(tiny)': DataTypes.TEXT('tiny'),
            'CITEXT': DataTypes.CITEXT,
            'UUID': DataTypes.UUID,
            'UUIDV1': DataTypes.UUIDV1,
            'UUIDV4': DataTypes.UUIDV4,
            'ENUM': DataTypes.ENUM('a', 'b'),
            'TINYINT': DataTypes.TINYINT,
            'SMALLINT': DataTypes.SMALLINT,
            'MEDIUMINT': DataTypes.MEDIUMINT,
            'INTEGER': DataTypes.INTEGER,
            'INTEGER.UNSIGNED': DataTypes.INTEGER.UNSIGNED,
            'BIGINT': DataTypes.BIGINT,
            'FLOAT': DataTypes.FLOAT,
            'REAL': DataTypes.REAL,
            'DOUBLE': DataTypes.DOUBLE,
            'DECIMAL': DataTypes.DECIMAL(10, 2),
            'DATE': DataTypes.DATE,
            'DATE(3)': DataTypes.DATE(3),
            'DATEONLY': DataTypes.DATEONLY,
            'TIME': DataTypes.TIME,
            'BOOLEAN': DataTypes.BOOLEAN,
        }
        let BIN = {
            'BLOB': DataTypes.BLOB,
            'BLOB(tiny)': DataTypes.BLOB('tiny'),
            'STRING.BINARY': DataTypes.STRING.BINARY,
            'STRING(8, true)': DataTypes.STRING(8, true),
            'CHAR(8, true)': DataTypes.CHAR(8, true),
            'CHAR.BINARY': DataTypes.CHAR.BINARY,
        }
        let OTHER = {
            'JSON': DataTypes.JSON,
            'VIRTUAL': DataTypes.VIRTUAL,
        }

        //model內以字串所寫之型別: 由資料表產生之model對sequelize無對應之型別即為此
        let YES_STR = [
            'NCHAR(10)', 'NVARCHAR(50)', 'nvarchar(max)', 'CHAR(5)', 'VARCHAR(50)', 'CHARACTER VARYING(20)', 'TEXT', 'NTEXT', 'LONGTEXT', 'CLOB', 'SYSNAME', 'UNIQUEIDENTIFIER',
            'INT', 'TINYINT', 'BIGINT', 'INTEGER', 'REAL', 'FLOAT(53)', 'DOUBLE', 'DOUBLE PRECISION', 'DECIMAL(10,2)', 'NUMERIC(10,2)', 'MONEY', 'SMALLMONEY', 'BOOLEAN',
            'DATE', 'DATETIME', 'DATETIME2(7)', 'SMALLDATETIME', 'DATETIMEOFFSET', 'TIME', 'TIMESTAMP',
            //以下為SQLite官方文件(Datatypes In SQLite, 3.1.1.)所列之型別名全數, BLOB除外
            'INT', 'INTEGER', 'TINYINT', 'SMALLINT', 'MEDIUMINT', 'BIGINT', 'UNSIGNED BIG INT', 'INT2', 'INT8',
            'CHARACTER(20)', 'VARCHAR(255)', 'VARYING CHARACTER(255)', 'NCHAR(55)', 'NATIVE CHARACTER(70)', 'NVARCHAR(100)', 'TEXT', 'CLOB',
            'REAL', 'DOUBLE', 'DOUBLE PRECISION', 'FLOAT', 'NUMERIC', 'DECIMAL(10,5)', 'BOOLEAN', 'DATE', 'DATETIME',
            //以下為sequelize有對應型別者以字串所寫, 與列舉型別; 列舉值內之文字不是型別名
            'CITEXT', 'TEXT COLLATE NOCASE', 'ENUM', 'ENUM(\'a\',\'b\')', 'enum(\'image\',\'blob\')', 'SET(\'a\',\'b\')', 'set(\'binary\')', 'TINYTEXT', 'MEDIUMTEXT', 'INT UNSIGNED', 'NATIONAL CHARACTER VARYING(20)', 'YEAR', ' int',
        ]
        let BIN_STR = ['BLOB', 'TINYBLOB', 'MEDIUMBLOB', 'LONGBLOB', 'BINARY(8)', 'BINARY VARYING(8)', 'VARBINARY(50)', 'varbinary(max)', 'IMAGE', 'VARCHAR BINARY(255)', 'CHAR(8) BINARY']
        let OTHER_STR = ['BIT', 'BIT(8)', 'XML', 'JSON', 'JSONB', 'GEOMETRY', 'GEOGRAPHY', 'POINT', 'POLYGON', 'HIERARCHYID', 'SQL_VARIANT', 'ROWVERSION', '']

        for (let dialect of ['sqlite', 'mssql']) {

            it(`${dialect}: 經model定義後之型別, 文字、數值、日期、布林者不可存入位元組值, BLOB與binary者為二進位欄, 其餘皆否`, function() {
                let types = { ...YES, ...BIN, ...OTHER }
                let ks = Object.keys(types)
                let md = mkSq(dialect).define('t', Object.fromEntries(ks.map((k, i) => [`c${i}`, { type: types[k] }])))
                let r = Object.fromEntries(ks.map((k, i) => [k, [isNoBytesCol, isBinCol].map((f) => f(md.rawAttributes[`c${i}`].type))]))
                assert.deepEqual(r, Object.fromEntries(ks.map((k) => [k, [k in YES, k in BIN]])))
            })

        }

        it('sequelize所列之型別皆已分類: 新增型別時須決定其歸屬', function() {
            //只有特定資料庫具備者(sqlite、mssql無此型別)與不是欄位型別者, 不檢核
            let others = ['ABSTRACT', 'NUMBER', 'NOW', 'BLOB', 'JSON', 'JSONB', 'VIRTUAL', 'HSTORE', 'RANGE', 'ARRAY', 'GEOMETRY', 'GEOGRAPHY', 'CIDR', 'INET', 'MACADDR', 'TSVECTOR']
            let keys = [...new Set(Object.values(DataTypes).map((t) => t?.key).filter(Boolean))]
            let yes = Object.values(YES).map((t) => t.key)
            assert.deepEqual(keys.filter((k) => !others.includes(k)).sort(), [...new Set(yes)].sort())
        })

        it('以字串所寫之型別依型別名分類; 認不出者皆否', function() {
            let all = [...YES_STR, ...BIN_STR, ...OTHER_STR]
            let r = Object.fromEntries(all.map((k) => [k, [isNoBytesCol(k), isBinCol(k)]]))
            assert.deepEqual(r, Object.fromEntries(all.map((k) => [k, [YES_STR.includes(k), BIN_STR.includes(k)]])))
        })

        for (let dialect of ['sqlite', 'mssql']) {

            it(`${dialect}: 以DataTypes所寫者, 與以其建表時之型別名(toSql)字串所寫者, 判定相同; mssql之BOOLEAN建為BIT除外`, function() {
                let types = { ...YES, ...BIN }
                let ks = Object.keys(types).filter((k) => !(dialect === 'mssql' && k === 'BOOLEAN') && !(k === 'CITEXT' && dialect === 'mssql'))
                let sq = mkSq(dialect)
                let md = sq.define('t', Object.fromEntries(ks.map((k, i) => [`c${i}`, { type: types[k] }])))
                let toStr = (i) => {
                    let { type } = md.rawAttributes[`c${i}`]
                    return type.toSql()
                }
                let r = Object.fromEntries(ks.map((k, i) => [`${k} ${toStr(i)}`, [isNoBytesCol(toStr(i)), isBinCol(toStr(i))]]))
                assert.deepEqual(r, Object.fromEntries(ks.map((k, i) => [`${k} ${toStr(i)}`, [k in YES, k in BIN]])))
            })

        }

        it('沒有型別者皆否', function() {
            assert.deepEqual([undefined, null].map((k) => [isNoBytesCol(k), isBinCol(k)]), [[false, false], [false, false]])
        })

    })


    it('isBytes: Buffer、型別陣列、DataView、ArrayBuffer、SharedArrayBuffer為true; 其他值為false', function() {
        for (let v of [Buffer.from('a'), Buffer.alloc(0), u8(1), new Float64Array(1), new BigInt64Array(1), new DataView(new ArrayBuffer(1)), new ArrayBuffer(1), new SharedArrayBuffer(1)]) {
            assert.equal(isBytes(v), true, Object.prototype.toString.call(v))
        }
        for (let t of ['ArrayBuffer', 'SharedArrayBuffer', 'Uint8Array']) { //來自他領域者亦同
            assert.equal(isBytes(vm.runInNewContext(`new ${t}(1)`)), true, t)
        }
        for (let v of [undefined, null, 'a', 1, 1n, true, [1, 2], { length: 1, byteLength: 1 }, new Date(), new Blob(['a'])]) {
            assert.equal(isBytes(v), false, String(v))
        }
    })


    describe('cvBytes(R39之2.、9.、10.)', function() {

        let mkMd = (ex = {}, opt = {}) => mkSq('sqlite').define('t', { id: { type: DataTypes.STRING, primaryKey: true }, str: DataTypes.STRING, num: DataTypes.INTEGER, dat: DataTypes.DATE, dao: DataTypes.DATEONLY, blo: DataTypes.BLOB, ...ex }, opt)

        it('不可存入之欄以what分辨Blob與位元組值; 可存入者col為null', function() {
            let md = mkMd()
            assert.deepEqual(['str', 'num', 'dat', 'dao'].map((k) => {
                let r = cvBytes(md, { id: 'a', [k]: Buffer.from('1') })
                return [r.col, r.what]
            }), [['str', 'bytes'], ['num', 'bytes'], ['dat', 'bytes'], ['dao', 'bytes']])
            let r = cvBytes(md, { id: 'a', blo: new Blob(['a']) })
            assert.deepEqual([r.col, r.what], ['blo', 'a Blob'])
            for (let v of [{ id: 'a', blo: Buffer.from('1') }, { id: 'a', str: 'x', num: 1, dat: new Date(), blo: null }, { id: 'a', zz: Buffer.from('1') }]) {
                assert.deepEqual(cvBytes(md, v), { v, col: null })
                assert.ok(cvBytes(md, v).v === v, '沒有異動者原樣交回')
            }
        })

        it('不可存入者、setter拋錯者與有setter而不於此判定者, 所交回之列即為所給者', function() {
            let md = mkMd({
                raw: {
                    type: DataTypes.VIRTUAL,
                    set(v) {
                        this.setDataValue('str', v)
                    }
                },
                bad: {
                    type: DataTypes.STRING,
                    set() {
                        throw new Error('bad')
                    }
                },
            })
            for (let [ex, col] of [[{ str: new Blob(['a']) }, 'str'], [{ raw: new Blob(['a']) }, 'str'], [{ dat: u8(1) }, 'dat'], [{ str: u8(1) }, null], [{ bad: u8(1) }, null]]) {
                let v = { id: 'a', ...ex }
                let r = cvBytes(md, v)
                assert.equal(r.col, col)
                assert.ok(r.v === v, `${Object.keys(ex)[0]} ${col}`)
            }
        })

        it('沒有須轉換之值之列不建立實例, 故不多執行一次setter: 位元組值全為Buffer者亦同, 不論欄有無setter、欄型別可否存入', function() {
            let n = 0
            let md = mkMd({
                up: {
                    type: DataTypes.STRING,
                    set(v) {
                        n++
                        this.setDataValue('up', v)
                    }
                },
            })
            for (let ex of [{ str: 'x', num: 1 }, { blo: Buffer.from('1') }, { blo: null, zz: Buffer.from('1') }, { up: Buffer.from('1') }, { str: Buffer.from('1') }, { dat: u8(1) }]) {
                let v = { id: 'a', up: 'x', ...ex }
                assert.ok(cvBytes(md, v).v === v)
            }
            assert.equal(n, 0)
            cvBytes(md, { id: 'a', up: 'x', blo: u8(1) })
            assert.equal(n, 1, '對照: 有須處置之值者以實例取得存入之值')
        })

        it('二進位欄之位元組值換為同內容之Buffer而不改寫傳入之列; 其他欄之值原樣交回', function() {
            let md = mkMd({ sbi: DataTypes.STRING(8, true), vbi: 'VARBINARY(50)', xml: 'XML' })
            for (let k of ['blo', 'sbi', 'vbi']) {
                let v = Object.freeze({ id: 'a', [k]: u8(1, 2, 3), str: 'x' })
                assert.deepEqual(cvBytes(md, v), { v: { id: 'a', [k]: Buffer.from([1, 2, 3]), str: 'x' }, col: null }, k)
                assert.ok(v[k] instanceof Uint8Array && !Buffer.isBuffer(v[k]), k)
            }
            let v = { id: 'a', xml: u8(1) }
            assert.ok(cvBytes(md, v).v === v)
        })

        it('換為Buffer而另建之列: 原型與不可列舉之自有屬性(遮蔽繼承之存取器者, R44)皆保留, 其他欄仍可改寫', function() {
            let proto = {
                get str() {
                    throw new Error('不得執行')
                },
            }
            let v = Object.defineProperty(Object.assign(Object.create(proto), { id: 'a', blo: u8(1) }), 'str', { value: undefined, writable: true, configurable: true })
            let r = cvBytes(mkMd(), v).v
            assert.ok(r !== v && Buffer.isBuffer(r.blo))
            assert.equal(Object.getPrototypeOf(r), proto)
            assert.deepEqual(Object.getOwnPropertyDescriptor(r, 'str'), { value: undefined, writable: true, enumerable: false, configurable: true })
            r.id = 'b'
            assert.deepEqual([r.id, v.id, Object.keys(r)], ['b', 'a', ['id', 'blo']])
        })

        it('有可改寫存入值之hook者不於此處判定(由產生語句時判定), DATE、DATEONLY欄除外; 其他hook不影響', function() {
            for (let hook of ['beforeValidate', 'afterValidate', 'beforeCreate', 'beforeSave', 'beforeBulkCreate', 'beforeBulkUpdate']) {
                let md = mkMd()
                md.addHook(hook, () => {})
                for (let v of [u8(1, 2, 3), Buffer.from([1, 2, 3])]) {
                    assert.deepEqual(['str', 'num', 'dat', 'dao'].map((k) => cvBytes(md, { id: 'a', [k]: v }).col), [null, null, 'dat', 'dao'], hook)
                }
                let md2 = mkMd()
                md2.sequelize.addHook(hook, () => {})
                assert.equal(cvBytes(md2, { id: 'a', str: u8(1) }).col, null, `sequelize ${hook}`)
            }
            let md = mkMd()
            md.addHook('afterCreate', () => {})
            assert.equal(cvBytes(md, { id: 'a', str: u8(1) }).col, 'str')
        })

        it('BOOLEAN欄: 只有單一位元組0、1之Buffer可存入; 其餘於建立實例前判定, 不論model有無setter與hook; 該欄自身有setter者不於此判定', function() {
            let VALUES = [[Buffer.from([0]), null], [Buffer.from([1]), null], [Buffer.from([2]), 'boo'], [Buffer.from([255]), 'boo'], [Buffer.from([0, 1]), 'boo'], [Buffer.alloc(0), 'boo'],
                [u8(1), 'boo'], [u8(2), 'boo'], [u8(1).buffer, 'boo'], [new DataView(u8(1).buffer), 'boo']]
            let set = function(v) {
                this.setDataValue('up', v)
            }
            let hooked = mkMd({ boo: DataTypes.BOOLEAN })
            hooked.addHook('beforeCreate', () => {})
            for (let md of [mkMd({ boo: DataTypes.BOOLEAN }), mkMd({ boo: DataTypes.BOOLEAN, up: { type: DataTypes.STRING, set } }), hooked]) {
                assert.deepEqual(VALUES.map(([v]) => cvBytes(md, { id: 'a', boo: v }).col), VALUES.map(([, col]) => col))
            }
            let own = mkMd({
                boo: {
                    type: DataTypes.BOOLEAN,
                    set(v) {
                        this.setDataValue('boo', v[0] > 1)
                    }
                },
            })
            assert.deepEqual(VALUES.map(([v]) => cvBytes(own, { id: 'a', boo: v }).col), VALUES.map(() => null))
        })

        it('只看所給之欄: 未給而有預設值之欄不判定, 其值為不可存入者亦同(save更新時不寫入該欄)', function() {
            let md = mkMd({
                note: { type: DataTypes.STRING, defaultValue: Buffer.from('ab') },
                blb: { type: DataTypes.BLOB, defaultValue: () => new Blob(['a']) },
            })
            assert.deepEqual(cvBytes(md, { id: 'a', blo: u8(1) }), { v: { id: 'a', blo: Buffer.from([1]) }, col: null })
            assert.equal(cvBytes(md, { id: 'a', note: Buffer.from('ab') }).col, 'note', '對照')
        })

        it('STRING.BINARY欄之數字陣列換為Buffer, 不改寫傳入之列; BLOB、CHAR.BINARY與以字串所寫之二進位欄、其他欄之陣列原樣', function() {
            let md = mkMd({ sbi: DataTypes.STRING(8, true), cbi: DataTypes.CHAR(8, true), vbi: 'VARBINARY(50)', jso: DataTypes.JSON })
            let v = Object.freeze({ id: 'a', sbi: Object.freeze([1, 255]), str: 'x' })
            assert.deepEqual(cvBytes(md, v), { v: { id: 'a', sbi: Buffer.from([1, 255]), str: 'x' }, col: null })
            assert.deepEqual(cvBytes(md, { id: 'a', sbi: [] }).v, { id: 'a', sbi: Buffer.alloc(0) })
            for (let k of ['blo', 'cbi', 'vbi', 'jso', 'str', 'zz']) {
                let v = { id: 'a', [k]: [1, 255] }
                assert.ok(cvBytes(md, v).v === v, k)
            }
        })

        it('model之setterMethods亦為setter: 有之者各欄皆不於此處判定; 其將所給之值設入非二進位欄者, 所給之值不換為Buffer; 設入JSON欄而自帶toJSON之Blob不視為Blob', function() {
            let md = mkMd({ jso: DataTypes.JSON }, {
                setterMethods: {
                    raw(v) {
                        this.setDataValue('jso', v)
                    }
                }
            })
            let blob = Object.assign(new Blob(['a']), { toJSON: () => 'a' })
            for (let ex of [{ str: Buffer.from('a') }, { raw: u8(1) }, { raw: blob }]) {
                let v = { id: 'a', ...ex }
                let r = cvBytes(md, v)
                assert.equal(r.col, null)
                assert.ok(r.v === v, Object.keys(ex)[0])
            }
            assert.deepEqual([cvBytes(md, { id: 'a', raw: new Blob(['a']) }).col, cvBytes(mkMd(), { id: 'a', str: Buffer.from('a') }).col], ['jso', 'str'], '對照')
        })

        it('有setter之model由產生語句時判定: 轉為文字者、原樣設入者、設入他欄者、拋錯者皆不於此處判定', function() {
            let md = mkMd({
                up: {
                    type: DataTypes.STRING,
                    set(v) {
                        this.setDataValue('up', v.toString())
                    }
                },
                raw: {
                    type: DataTypes.VIRTUAL,
                    set(v) {
                        this.setDataValue('str', v)
                    }
                },
                bad: {
                    type: DataTypes.STRING,
                    set() {
                        throw new Error('bad')
                    }
                },
            })
            assert.deepEqual([{ up: Buffer.from('a') }, { raw: Buffer.from('a') }, { raw: 'a' }, { bad: Buffer.from('a') }].map((v) => cvBytes(md, { id: 'a', ...v }).col), [null, null, null, null])
        })

    })


    describe('toBuffer(R39之13.)', function() {

        //各案回傳[所給之值, 其緩衝區, 所指範圍之起點, 長度]
        let mk = (Cls, AB = ArrayBuffer) => {
            let ab = new AB(16)
            new Uint8Array(ab).set(Array.from({ length: 16 }, (_, k) => k + 1))
            return Cls === null ? [ab, ab, 0, 16] : [new Cls(ab, 8, 1), ab, 8, Cls.BYTES_PER_ELEMENT ?? 1]
        }
        for (let [nm, f] of [
            ['Buffer', () => {
                let ab = mk(null)[0]
                return [Buffer.from(ab, 8, 3), ab, 8, 3]
            }],
            ['Uint8Array', () => mk(Uint8Array)],
            ['Float64Array', () => mk(Float64Array)],
            ['DataView', () => mk(DataView)],
            ['ArrayBuffer', () => mk(null)],
            ['SharedArrayBuffer', () => mk(null, SharedArrayBuffer)],
            ['Uint8Array of a SharedArrayBuffer', () => mk(Uint8Array, SharedArrayBuffer)],
        ]) {
            it(`${nm}: the result covers the range of the value and shares its memory`, function() {
                let [v, ab, at, n] = f()
                let r = toBuffer(v)
                assert.equal(Buffer.isBuffer(r), true)
                assert.deepEqual([...r], Array.from({ length: n }, (_, k) => at + k + 1))
                new Uint8Array(ab)[at] = 200
                assert.equal(r[0], 200)
                r[0] = 100
                assert.equal(new Uint8Array(ab)[at], 100)
            })
        }

        it('array of numbers: a new Buffer with one byte per number', function() {
            let v = [1, 256, -1]
            let r = toBuffer(v)
            assert.equal(Buffer.isBuffer(r), true)
            assert.deepEqual([...r], [1, 0, 255])
            r[0] = 9
            assert.deepEqual(v, [1, 256, -1])
        })

    })

    describe('fixWriteSql(R39之8.、10.)', function() {

        //MD, attr名與資料庫欄名不同者: str -> s_tr, blo -> b_lo
        let define = (sq) => sq.define('t', {
            id: { type: DataTypes.STRING, primaryKey: true },
            str: { type: DataTypes.STRING, field: 's_tr' },
            num: DataTypes.INTEGER,
            blo: { type: DataTypes.BLOB, field: 'b_lo' },
            sbi: DataTypes.STRING(8, true),
            cbi: DataTypes.CHAR(8, true),
            vbi: 'VARBINARY(50)',
            img: 'IMAGE',
            nvc: 'NVARCHAR(50)',
            xml: 'XML',
        }, { timestamps: false })
        let DBS = Object.fromEntries(['mssql', 'sqlite'].map((dialect) => {
            let [sq0, sq1] = [mkSq(dialect), mkSq(dialect)]
            fixWriteSql(sq1, dialect)
            return [dialect, [sq0, sq1].map((sq) => ({ md: define(sq), qg: sq.getQueryInterface().queryGenerator }))]
        }))
        let FIELD = { str: 's_tr', blo: 'b_lo' }
        let toRow = (v) => Object.fromEntries(Object.entries(v).map(([k, x]) => [FIELD[k] ?? k, x]))

        //gen, 依sequelize各寫入路徑之引數產生語句
        let GENS = {
            insert: ({ md, qg }, row, opt) => qg.insertQuery('t', toRow(row), md.rawAttributes, opt),
            update: ({ md, qg }, row, opt) => qg.updateQuery('t', toRow(row), { id: 'a' }, opt, md.tableAttributes),
            bulk: ({ md, qg }, row, opt) => qg.bulkInsertQuery('t', [{ id: 'z' }, toRow(row)], opt, md.fieldRawAttributesMap),
        }
        let BINS = ['blo', 'sbi', 'vbi', 'img']

        //mk, 帶標記之選項; 標記之值為所寫入之model
        let mk = ({ md }, opt = {}) => ({ ...opt, [WRITE]: md })

        for (let dialect of ['mssql', 'sqlite']) {
            let [plain, fixed] = DBS[dialect]

            it(`${dialect}: 未帶標記者, 與不須處置之值, 語句與綁定值逐字相同`, function() {
                let ROWS = [
                    { id: 'a', str: 'x', num: 5, blo: Buffer.from([1, 2]), nvc: 'n' },
                    { id: 'a', str: null, num: null, nvc: null },
                    { id: 'a', num: 1.5, str: '', blo: Buffer.alloc(0), vbi: 5, img: true, cbi: 'abc' },
                    { id: 'a', cbi: 5 },
                    { id: 'a', xml: Buffer.from('n') }, //認不出之型別不檢核
                ]
                for (let [name, gen] of Object.entries(GENS)) {
                    for (let row of ROWS) {
                        assert.deepEqual(gen(fixed, row, mk(fixed)), gen(plain, row, {}), `${name} ${JSON.stringify(row)}`)
                    }
                    for (let row of [{ id: 'a', blo: null, vbi: null }, { id: 'a', str: Buffer.from('a') }, { id: 'a', blo: 'abc' }]) {
                        for (let opt of [{}, ...(name === 'update' ? [] : [undefined])]) { //sequelize於mssql之updateQuery須有選項
                            assert.deepEqual(gen(fixed, row, opt), gen(plain, row, opt), `${name} 未帶標記`)
                        }
                    }
                }
            })

            it(`${dialect}: 選項與其後之引數照交`, function() {
                let row = { id: 'a', num: 5 }
                let opt = { limit: 1, bindParam: false }
                assert.deepEqual(GENS.update(fixed, row, mk(fixed, opt)), GENS.update(plain, row, opt))
                assert.deepEqual(GENS.insert(fixed, row, mk(fixed, opt)), GENS.insert(plain, row, opt))
                assert.notDeepEqual(GENS.insert(plain, row, opt), GENS.insert(plain, row, {}), '選項確有作用')
                assert.deepEqual(GENS.bulk(fixed, row, mk(fixed, { ignoreDuplicates: true })), GENS.bulk(plain, row, { ignoreDuplicates: true }))
            })

            it(`${dialect}: 不可存入之欄有位元組值者拋BytesErr, 記屬性名、值、該列, 多列新增者另記位置`, function() {
                for (let [name, gen] of Object.entries(GENS)) {
                    for (let col of ['str', 'num', 'nvc']) {
                        for (let v of [Buffer.from('a'), u8(1), new ArrayBuffer(1)]) {
                            assert.throws(() => gen(fixed, { id: 'a', [col]: v }, mk(fixed)), (err) => {
                                assert.ok(err instanceof BytesErr && err instanceof Error)
                                assert.deepEqual([err.message, err.col, err.row.id, err.ind], ['bytes can not be stored', col, 'a', name === 'bulk' ? 1 : undefined], name)
                                assert.ok(err.value === v, name)
                                return true
                            })
                        }
                    }
                }
            })
        }

        it('mssql: 單列新增與更新之二進位欄, null以字面值NULL送出而不成為綁定值; 其他欄之null不變', function() {
            let [plain, fixed] = DBS.mssql
            for (let col of BINS) {
                for (let name of ['insert', 'update']) {
                    let r = GENS[name](fixed, { id: 'a', str: null, [col]: null }, mk(fixed))
                    let r0 = GENS[name](plain, { id: 'a', str: null, [col]: null }, {})
                    let f = FIELD[col] ?? col
                    assert.match(r.query, name === 'insert' ? /VALUES \(\$1,\$2,NULL\)/ : new RegExp(`\\[${f}\\]=NULL`), col)
                    assert.equal(Object.values(r.bind).filter((v) => v === null).length, 1, `${name} ${col}: 只有str之null為綁定值`)
                    assert.equal(Object.values(r0.bind).filter((v) => v === null).length, 2, '未處置者兩個皆為綁定值')
                }
            }
        })

        it('mssql: 多列新增之值, 於單列新增以位元組送出者(BLOB欄, STRING.BINARY欄)為相同位元組之字面值; 不以位元組送出者(CHAR.BINARY與以字串所寫者)同sequelize原行為', function() {
            let [plain, fixed] = DBS.mssql
            let sql = fixed.qg.bulkInsertQuery('t', [{ id: 'a', b_lo: 'ab' }, { id: 'b', b_lo: [1, 255] }, { id: 'c', b_lo: null }, { id: 'd', b_lo: Buffer.from([7]) }, { id: 'e', b_lo: '' }], mk(fixed), fixed.md.fieldRawAttributesMap)
            assert.match(sql, /\(N'a',0x6162\),\(N'b',0x01ff\),\(N'c',NULL\),\(N'd',0x07\),\(N'e',0x\)/)

            //[欄, 值, 應送出之位元組; undefined為不以位元組送出]
            for (let [col, v, exp] of [
                ...['blo', 'sbi'].flatMap((col) => [[col, 'ab', '6162'], [col, '中', 'e4b8ad'], [col, '', ''], [col, [65, 66], '4142'], [col, [7], '07'], [col, [], '']]),
                ['blo', 5, '35'], ['blo', true, '74727565'],
                ['sbi', new Date(0)], //單列新增之驗證即拒絕者
                ...['cbi', 'vbi', 'img'].flatMap((col) => [[col, 'ab'], [col, [65, 66]], [col, [7]], [col, 5]]),
            ]) {
                let what = `${col} ${JSON.stringify(v)}`
                let r = GENS.bulk(fixed, { id: 'a', [col]: v }, mk(fixed))
                let single = GENS.insert(fixed, { id: 'a', [col]: v }, mk(fixed)).bind[1]
                assert.equal(Buffer.isBuffer(single) && !(v instanceof Date) ? single.toString('hex') : undefined, exp, `單列 ${what}`)
                assert.equal(r, exp === undefined ? GENS.bulk(plain, { id: 'a', [col]: v }, {}) : r.replace(/\(N'a',.*\)/, `(N'a',0x${exp})`), what)
            }
            assert.throws(() => GENS.insert(fixed, { id: 'a', sbi: 5 }, mk(fixed)), TypeError)
            assert.throws(() => GENS.bulk(fixed, { id: 'a', sbi: 5 }, mk(fixed)), TypeError, '單列拋錯者多列亦拋錯')
            assert.throws(() => GENS.bulk(fixed, { id: 'a', sbi: { a: 1 } }, mk(fixed)), { message: 'Invalid value { a: 1 }' })
        })

        it('mssql: literal等由sequelize直接寫入語句者不轉換', function() {
            let [plain, fixed] = DBS.mssql
            for (let gen of Object.values(GENS)) {
                assert.deepEqual(gen(fixed, { id: 'a', blo: Sequelize.literal('0x0A'), sbi: Sequelize.fn('NEWID') }, mk(fixed)), gen(plain, { id: 'a', blo: Sequelize.literal('0x0A'), sbi: Sequelize.fn('NEWID') }, {}))
            }
        })

        it('sqlite: 二進位欄之null、字串、陣列照sequelize原行為', function() {
            let [plain, fixed] = DBS.sqlite
            for (let v of [null, 'ab', [1, 2]]) {
                for (let gen of [GENS.insert, GENS.update]) {
                    assert.deepEqual(gen(fixed, { id: 'a', blo: v }, mk(fixed)), gen(plain, { id: 'a', blo: v }, {}))
                }
            }
            for (let v of [null, 'ab']) {
                assert.deepEqual(GENS.bulk(fixed, { id: 'a', blo: v }, mk(fixed)), GENS.bulk(plain, { id: 'a', blo: v }, {}))
            }
        })

        it('不改寫傳入之列', function() {
            let { md, qg } = DBS.mssql[1]
            let opt = mk(DBS.mssql[1])
            let row = Object.freeze({ id: 'a', b_lo: null, vbi: 'ab', sbi: 'ab' })
            qg.insertQuery('t', row, md.rawAttributes, opt)
            qg.updateQuery('t', row, { id: 'a' }, opt, md.tableAttributes)
            qg.bulkInsertQuery('t', [row], opt, md.fieldRawAttributesMap)
            assert.deepEqual(row, { id: 'a', b_lo: null, vbi: 'ab', sbi: 'ab' })
        })

        it('只及於標記所指之model與其各scope: 同一實例之他model帶同一選項者, 語句同sequelize原行為(R39之11.)', function() {
            for (let dialect of ['mssql', 'sqlite']) {
                let [plain, fixed] = DBS[dialect]
                let mkOther = ({ md, qg }) => ({ md: md.sequelize.define('o', { id: { type: DataTypes.STRING, primaryKey: true }, str: { type: DataTypes.STRING, field: 's_tr' }, blo: { type: DataTypes.BLOB, field: 'b_lo' } }, { timestamps: false }), qg })
                let [o0, o1] = [mkOther(plain), mkOther(fixed)]
                for (let gen of Object.values(GENS)) {
                    let row = { id: 'a', str: Buffer.from('a'), blo: null }
                    assert.deepEqual(gen(o1, row, mk(fixed)), gen(o0, row, {}))
                    assert.throws(() => gen(fixed, row, mk(fixed)), BytesErr, '對照')
                    assert.throws(() => gen({ md: fixed.md.unscoped(), qg: fixed.qg }, row, mk(fixed)), BytesErr, 'unscoped')
                }
                let row = { id: 'a', s_tr: Buffer.from('a') }
                assert.deepEqual(fixed.qg.bulkInsertQuery('x', [row], mk(fixed)), plain.qg.bulkInsertQuery('x', [row], {}), '不經model而沒有欄位定義者')
            }
        })

        it('只有一欄之model亦認得', function() {
            let one = (sq) => {
                let md = sq.define('one', { str: { type: DataTypes.STRING, primaryKey: true } }, { timestamps: false })
                return { md, qg: sq.getQueryInterface().queryGenerator }
            }
            let sq = mkSq('sqlite')
            fixWriteSql(sq, 'sqlite')
            let db = one(sq)
            assert.throws(() => db.qg.insertQuery('one', { str: Buffer.from('a') }, db.md.rawAttributes, mk(db)), BytesErr)
        })

        it('只及於所給之實例', function() {
            let row = { id: 'a', blo: null }
            let sq = mkSq('mssql')
            let other = { md: define(sq), qg: sq.getQueryInterface().queryGenerator }
            assert.deepEqual(GENS.insert(other, row, mk(other)), GENS.insert(DBS.mssql[0], row, {}))
        })

    })


    describe('copyRows、cloneRow(R39之12.)', function() {

        //VALUES, 各種位元組值; 所指範圍皆不自緩衝區之起點始
        let ab = () => new Uint8Array([9, 9, 9, 9, 9, 9, 9, 9, 1, 2, 3, 4, 5, 6, 7, 8]).buffer
        let VALUES = {
            'Buffer': () => Buffer.from(ab(), 8, 3),
            'Buffer(長度0)': () => Buffer.alloc(0),
            'Uint8Array': () => new Uint8Array(ab(), 8, 3),
            'Uint8ClampedArray': () => new Uint8ClampedArray(ab(), 8, 3),
            'Float64Array': () => new Float64Array(ab(), 8, 1),
            'BigInt64Array': () => new BigInt64Array(ab(), 8, 1),
            'BigUint64Array': () => new BigUint64Array(ab(), 8, 1),
            ...(globalThis.Float16Array ? { Float16Array: () => new globalThis.Float16Array(ab(), 8, 2) } : {}),
            'DataView': () => new DataView(ab(), 8, 3),
            'ArrayBuffer': () => ab(),
            'ArrayBuffer(長度0)': () => new ArrayBuffer(0),
            'SharedArrayBuffer(長度0)': () => new SharedArrayBuffer(0),
            'SharedArrayBuffer之Uint8Array': () => {
                let v = new Uint8Array(new SharedArrayBuffer(8), 2, 3)
                v.set([1, 2, 3])
                return v
            },
            'SharedArrayBuffer之Uint8Array(長度0)': () => new Uint8Array(new SharedArrayBuffer(0)),
            'SharedArrayBuffer': () => {
                let v = new SharedArrayBuffer(3)
                new Uint8Array(v).set([1, 2, 3])
                return v
            },
        }
        let bytesOf = (v) => (ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : new Uint8Array(v))

        it('位元組值: 種類、長度與所指之內容相同, 改動原值之內容不影響複本, 反之亦然; 於列、巢狀物件與陣列內皆然', function() {
            for (let [what, mkValue] of Object.entries(VALUES)) {
                let v = mkValue()
                let exp = Buffer.from(bytesOf(v)).toString('hex')
                let r = copyRows([{ id: 'a', v, o: { a: [v] } }], 'id')
                for (let c of [r[0].v, r[0].o.a[0], cloneRow({ v }).v]) {
                    assert.equal(Object.getPrototypeOf(c), Object.getPrototypeOf(v), what)
                    assert.equal(c.length, v.length, what)
                    assert.equal(Object.getPrototypeOf(c.buffer ?? c), Object.getPrototypeOf(v.buffer ?? v), what)
                    assert.equal(Buffer.from(bytesOf(c)).toString('hex'), exp, what)
                    bytesOf(v).fill(0xee)
                    assert.equal(Buffer.from(bytesOf(c)).toString('hex'), exp, `${what}: 改動原值`)
                    bytesOf(c).fill(0)
                    assert.equal(Buffer.from(bytesOf(v)).toString('hex'), 'ee'.repeat(v.byteLength), `${what}: 改動複本`)
                    bytesOf(v).set(Buffer.from(exp, 'hex'))
                }
            }
        })

        it('同一位元組值出現於數列者各為獨立之複本', function() {
            let v = Buffer.from('ab')
            let r = copyRows([{ v }, { v }], 'id')
            r[0].v.fill(0)
            assert.equal(r[1].v.toString(), 'ab')
        })

        it('copyRows: 於打包後之dist之條件下亦複製Buffer(該條件下lodash之cloneDeep與原值共用記憶體)', function() {
            //打包後之lodash得見exports與module, 其cloneDeep即改以buffer.slice()複製Buffer; 於子行程造出相同條件, 並以cloneDeep之結果證明條件成立
            let code = `
                globalThis.exports = {}
                globalThis.module = { exports: globalThis.exports }
                let { default: cloneDeep } = await import('lodash-es/cloneDeep.js')
                let { default: copyRows } = await import(process.argv[1])
                let b = Buffer.from('ab')
                let [x, y] = [cloneDeep({ b }).b, copyRows({ b }, 'id').b]
                b.fill(0)
                console.log(JSON.stringify([x.toString('hex'), y.toString('hex')]))`
            let r = spawnSync(process.execPath, ['--input-type=module', '-e', code, new URL('../src/copyRows.mjs', import.meta.url).href], { encoding: 'utf8', timeout: 30000, windowsHide: true })
            assert.deepEqual([r.stdout.trim(), r.stderr], ['["0000","6162"]', ''])
        })

        it('cloneRow: 恆得新物件, 帶自訂標籤者以其自有欄位另建一列而原型不變; 非物件者原樣', function() {
            class Tag {

                constructor() {
                    this.v = Buffer.from('ab')
                }

                get [Symbol.toStringTag]() {
                    return 'Tag'
                }

            }
            let v = new Tag()
            let r = cloneRow(v)
            v.v.fill(0)
            assert.deepEqual({ ...r }, { v: Buffer.from('ab') })
            assert.notEqual(r, v)
            assert.equal(Object.getPrototypeOf(r), Tag.prototype)
            assert.deepEqual([1, 'ab', null, undefined].map((x) => cloneRow(x)), [1, 'ab', null, undefined])
        })

        it('copyRows: 列內指向該列自己之參照, 於複本內指向該列之複本; 不同列各自獨立', function() {
            let v = { id: 'a', o: { k: 1 } }
            v.self = v
            v.o.up = v
            v.list = [v]
            for (let r of [copyRows(v, 'id'), copyRows([v, v], 'id')[1], cloneRow(v)]) {
                assert.notEqual(r, v)
                assert.equal(r.self, r)
                assert.equal(r.o.up, r)
                assert.equal(r.list[0], r)
                assert.notEqual(r.o, v.o)
            }
            let rs = copyRows([v, v], 'id')
            assert.notEqual(rs[0], rs[1])
        })

        it('copyRows: 有欄位之列不讀其型別標籤, 原型上之標籤存取器不執行(R44); 沒有欄位者讀之以分辨是否為內建物件', function() {
            let n = 0
            let proto = {
                get [Symbol.toStringTag]() {
                    n++
                    return 'X'
                },
            }
            let r = copyRows([Object.assign(Object.create(proto), { id: 'a', v: 1 })], 'id')
            assert.deepEqual([n, { ...r[0] }, Object.getPrototypeOf(r[0]) === proto], [0, { id: 'a', v: 1 }, true])
            assert.equal(chkRows([Object.create(proto)]), 'invalid data[0]: must be an object')
            assert.ok(n > 0)
        })

        it('cloneRow: 原型上有同名setter之欄(由套件補入之主鍵即以defineProperty設為自有), 複本仍有該欄而不呼叫setter, 原型與Symbol鍵不變; 內建種類之列種類不變', function() {
            let n = 0
            class Acc {

                get id() {
                    return 'inherited'
                }

                set id(x) {
                    n++
                }

            }
            let sym = Symbol('s')
            let v = Object.defineProperty(new Acc(), 'id', { value: 'own', enumerable: true, writable: true, configurable: true })
            Object.assign(v, { o: { b: Buffer.from('ab') }, [sym]: 1 })
            v.self = v.o
            let r = cloneRow(v)
            v.o.b.fill(0)
            assert.equal(n, 0)
            assert.deepEqual({ ...r }, { id: 'own', o: { b: Buffer.from('ab') }, self: { b: Buffer.from('ab') }, [sym]: 1 })
            assert.equal(r.self, r.o, '列內之共用參照不變')
            assert.equal(Object.getPrototypeOf(r), Acc.prototype)
            let d = Object.assign(new Date(5), { id: 'a' })
            assert.deepEqual([cloneRow(d).getTime(), cloneRow(d).id, cloneRow(d) === d], [5, 'a', false])
            assert.deepEqual([...cloneRow(new Map([[1, 2]]))], [[1, 2]])
        })

    })

})
