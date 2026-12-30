import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import cloneDeep from 'lodash-es/cloneDeep.js'
import wo from '../src/WOrmReladb.mjs'
import captureConsole from './tools/captureConsole.mjs'
import { mkRevoked } from './tools/hostile.mjs'


//本檔為mssql與sqlite共用之[一批之列、沒有資料、undefined欄、內容相同、位元組值與Blob]測試套組, 由api-sqlite.test.mjs與api-mssql.test.mjs引入
//規格句(rulebook R37、R38、R39; 斷言註解引用):
//  R37-1 陣列每一元素為一列: 同一物件出現多次且未帶主鍵者各自補值, 呼叫端之物件不變
//  R37-2 [{}](含只有繼承欄之元素)為一列沒有主鍵之資料, 與較長陣列內之同一元素同處置: insert、insertBulk、save由autoGenPk決定補值或整批reject, del該筆ok為0
//  R37-3 沒有資料({}、[]等)者仍檢核選項: instance、transaction及全部選項之讀取、實例已關閉、交易已結束, 判定與有資料時相同; 皆合格者回空結果且不連線
//  R37-4 同批同主鍵依序套用: insert以首筆寫入, insertBulk整批reject, save以最後一筆為準, del首筆刪除
//  R38-1 值為undefined之欄視為未給: 新增時由資料庫決定(資料表端預設值或NULL), 更新時保留現值且不算改動; JSON欄內層之undefined依JSON序列化(物件之鍵不存, 陣列之元素存null)
//  R38-2 save之內容相同以存入後之內容判定: 同值再存nModified為0且不執行更新; 讀回已失真而無從判定者照常寫入
//  R38-3 save給定之欄整個取代現值, 不合併內層
//  R38-4 autoInsert僅嚴格false不新增
//  R39-1 BLOB欄(含model內以字串寫為BLOB、VARBINARY等者)收到型別陣列、DataView、ArrayBuffer、SharedArrayBuffer者存入其所指之位元組(含byteOffset不為0與長度0), 同值再存為內容相同; JSON欄內層依JSON序列化
//  R39-2 Blob(含File)不可寫入資料庫之欄: insert與insertBulk整批reject, save該筆ok為0; 經setter轉為他值、VIRTUAL欄與非model之鍵不在此限
//  R39-3 BLOB欄給null者存為NULL(含由setter、hook所設者); insertBulk所給之字串、陣列與insert存入相同之位元組; setter收到所給之值而不收到套件所轉換者, STRING.BINARY、CHAR.BINARY欄者除外
//  R39-4 文字、數值、日期、布林欄(含model內以字串寫為NCHAR、MONEY等者)實際存入之值為位元組值者: insert與insertBulk整批reject而不寫入任何一筆, save該筆ok為0; 經setter、hook轉為他值、VIRTUAL欄與非model之鍵不在此限
//  R39-5 判定不改變有效輸入之處置: setter與hook之執行次數與不判定時相同; 未給之欄之預設值只於新增時判定; 由hook轉交選項而寫入他model者不判定, 寫入同一model者判定
//  R39-6 insertBulk之訊息所指為輸入之索引與欄名: 由hook開啟驗證者、同批主鍵重複者、hook改變列之次序或主鍵者皆然
//  R39-7 呼叫後改動所給之位元組值, 或訂閱函數改動寫入途中之事件(save、del之逐筆事件)之數據, 皆不影響存入之內容、其後之事件與呼叫端之物件
//各案以不重複之主鍵寫入, 不清表


let genModel = (cl, cols, more = '') => {
    return [
        'module.exports = function(sequelize, DataTypes) {',
        `    return sequelize.define('${cl}', {`,
        '        id: { type: DataTypes.STRING, allowNull: false, primaryKey: true },',
        cols.map((v) => `        ${v},`).join('\n'),
        `    }, { tableName: '${cl}'${more} })`,
        '}',
        '',
    ].join('\n')
}

let NAME = 'name: { type: DataTypes.STRING, allowNull: true }'
let NUM = 'n: { type: DataTypes.INTEGER, allowNull: true }'

//getModels, 各測試用model; sqlite另有JSON欄(mssql之sequelize不支援該型別)
let getModels = (isSqlite) => ({
    rirow: genModel('rirow', [NAME, NUM]),
    //dv之預設值只存在於資料表(以SQL建表), model不知情
    ridef: genModel('ridef', [NAME, 'dv: { type: DataTypes.STRING, allowNull: true }']),
    //setter: 記錄各次呼叫之值; cents存為百倍, up存為大寫, body以JSON文字存取, pair另設他欄
    riset: genModel('riset', [
        'cents: { type: DataTypes.INTEGER, allowNull: true, set(v) { globalThis.__rowinputSets.push([\'cents\', v]); this.setDataValue(\'cents\', v === undefined ? -1 : v * 100) } }',
        'up: { type: DataTypes.STRING, allowNull: true, set(v) { globalThis.__rowinputSets.push([\'up\', v]); this.setDataValue(\'up\', String(v).toUpperCase()) } }',
        'body: { type: DataTypes.TEXT, allowNull: true, get() { let v = this.getDataValue(\'body\'); return v ? JSON.parse(v) : v }, set(v) { globalThis.__rowinputSets.push([\'body\', v]); this.setDataValue(\'body\', JSON.stringify(v)) } }',
        'pair: { type: DataTypes.VIRTUAL, set(v) { globalThis.__rowinputSets.push([\'pair\', v]); this.setDataValue(\'cents\', v) } }',
    ]),
    //setterMethods: full不是欄位而設name, n存為百倍; note為不寫入資料庫之欄
    rism: genModel('rism', [NAME, NUM, 'note: { type: DataTypes.VIRTUAL }'], ', setterMethods: { full(v) { this.setDataValue(\'name\', String(v)) }, n(v) { this.setDataValue(\'n\', v * 100) } }'),
    rits: genModel('rits', [NAME], ', timestamps: true'),
    //risbi: STRING.BINARY、CHAR.BINARY欄之setter, 記錄各次呼叫之值而原樣設入
    risbi: genModel('risbi', ['sbi', 'cbi'].map((k, i) => `${k}: { type: DataTypes.${['STRING', 'CHAR'][i]}(4, true), allowNull: true, set(v) { globalThis.__rowinputSets.push(['${k}', v]); this.setDataValue('${k}', v) } }`)),
    //riblb: mk之setter將所給之Blob設入所指之欄; 各欄自身沒有setter
    riblb: genModel('riblb', [
        'str: { type: DataTypes.STRING, allowNull: true }',
        'txt: { type: DataTypes.TEXT, allowNull: true }',
        'num: { type: DataTypes.INTEGER, allowNull: true }',
        'dec: { type: DataTypes.DECIMAL(10, 2), allowNull: true }',
        'dat: { type: DataTypes.DATE, allowNull: true }',
        'dao: { type: DataTypes.DATEONLY, allowNull: true }',
        'boo: { type: DataTypes.BOOLEAN, allowNull: true }',
        'blo: { type: DataTypes.BLOB, allowNull: true, field: \'c_blo\', defaultValue: () => globalThis.__rowinputNote }',
        'sbi: { type: DataTypes.STRING(50, true), allowNull: true }',
        'mk: { type: DataTypes.VIRTUAL, set([k, v]) { this.setDataValue(k, v) } }',
        ...(isSqlite ? ['jso: { type: DataTypes.JSON, allowNull: true, defaultValue: () => globalThis.__rowinputJson }'] : []),
    ]),
    //位元組與Blob: sbl之setter只轉Float32Array, 其餘原樣設入; fnm存檔名; vfi、vby設他欄; setterMethods之raw不是欄位而設blo, siz存檔案大小
    ribin: genModel('ribin', [
        'str: { type: DataTypes.STRING, allowNull: true }',
        'num: { type: DataTypes.INTEGER, allowNull: true }',
        'dat: { type: DataTypes.DATE, allowNull: true }',
        'dao: { type: DataTypes.DATEONLY, allowNull: true }',
        'blo: { type: DataTypes.BLOB, allowNull: true, field: \'c_blo\' }',
        'sbl: { type: DataTypes.BLOB, allowNull: true, set(v) { this.setDataValue(\'sbl\', v instanceof Float32Array ? Buffer.from([...v].join(\'|\')) : v) } }',
        'fnm: { type: DataTypes.STRING, allowNull: true, set(v) { this.setDataValue(\'fnm\', v instanceof File ? v.name : v) } }',
        'vir: { type: DataTypes.VIRTUAL }',
        'siz: { type: DataTypes.INTEGER, allowNull: true }',
        'vfi: { type: DataTypes.VIRTUAL, set(v) { this.setDataValue(\'str\', v.name) } }',
        'vby: { type: DataTypes.VIRTUAL, set(v) { this.setDataValue(\'blo\', v) } }',
        ...(isSqlite ? ['jso: { type: DataTypes.JSON, allowNull: true }'] : []),
    ], ', setterMethods: { raw(v) { this.setDataValue(\'blo\', v) }, siz(v) { this.setDataValue(\'siz\', v instanceof File ? v.size : v) } }'),
    rityp: genModel('rityp', [
        'str: { type: DataTypes.STRING, allowNull: true }',
        'chr: { type: DataTypes.CHAR(10), allowNull: true }',
        'txt: { type: DataTypes.TEXT, allowNull: true }',
        'int: { type: DataTypes.INTEGER, allowNull: true }',
        'big: { type: DataTypes.BIGINT, allowNull: true }',
        'flo: { type: DataTypes.FLOAT, allowNull: true }',
        'rea: { type: DataTypes.REAL, allowNull: true }',
        'dec: { type: DataTypes.DECIMAL(10, 2), allowNull: true }',
        'dlo: { type: DataTypes.DECIMAL(30, 10), allowNull: true }',
        'boo: { type: DataTypes.BOOLEAN, allowNull: true, field: \'c_boo\' }',
        'dat: { type: DataTypes.DATE, allowNull: true, field: \'c_dat\' }',
        'dao: { type: DataTypes.DATEONLY, allowNull: true }',
        'tim: { type: DataTypes.TIME, allowNull: true }',
        'blo: { type: DataTypes.BLOB, allowNull: true }',
        'uui: { type: DataTypes.UUID, allowNull: true }',
        ...(isSqlite ? ['jso: { type: DataTypes.JSON, allowNull: true, field: \'c_jso\' }'] : []),
    ]),
    //rityp未含之型別; rvb起之型別以字串所寫, 由資料表產生之model對sequelize無對應之型別即為此
    riadd: genModel('riadd', [
        'enu: { type: DataTypes.ENUM(\'a\', \'b\'), allowNull: true }',
        'uv4: { type: DataTypes.UUIDV4, allowNull: true }',
        'sma: { type: DataTypes.SMALLINT, allowNull: true }',
        'dou: { type: DataTypes.DOUBLE, allowNull: true }',
        'sbi: { type: DataTypes.STRING(50, true), allowNull: true }',
        'rvb: { type: \'VARBINARY(50)\', allowNull: true }',
        `rbl: { type: '${isSqlite ? 'BLOB' : 'VARBINARY(MAX)'}', allowNull: true }`,
        'nch: { type: \'NCHAR(10)\', allowNull: true }',
        'mny: { type: \'MONEY\', allowNull: true }',
        'sdt: { type: \'SMALLDATETIME\', allowNull: true }',
        ...(isSqlite ? ['cit: { type: DataTypes.CITEXT, allowNull: true }'] : []),
    ]),
    //rinot: str將Buffer轉為文字, blo原樣設入, 皆記錄所收之值; note之預設值由測試指定
    rinot: genModel('rinot', [
        'str: { type: DataTypes.STRING, allowNull: true, set(v) { globalThis.__rowinputSets.push([\'str\', v]); this.setDataValue(\'str\', Buffer.isBuffer(v) ? v.toString() : v) } }',
        'blo: { type: DataTypes.BLOB, allowNull: true, set(v) { globalThis.__rowinputSets.push([\'blo\', v]); this.setDataValue(\'blo\', v) } }',
        'num: { type: DataTypes.INTEGER, allowNull: true }',
        'boo: { type: DataTypes.BOOLEAN, allowNull: true }',
        'pbl: { type: DataTypes.BLOB, allowNull: true }',
        'note: { type: DataTypes.STRING, allowNull: true, defaultValue: () => globalThis.__rowinputNote }',
    ]),
    riint: genModel('riint', [NAME]).replace('id: { type: DataTypes.STRING', 'id: { type: DataTypes.INTEGER'),
    rierr: 'module.exports = function() {\n    throw new Error(\'model rierr threw\')\n}\n',
})

let settle = (pm) => pm.then((v) => ({ v })).catch((err) => ({ err: String((err && err.message) || err) }))
let D = (s) => new Date(s)
//BYTES, 位元組值: [說明, 值, 應存入之位元組]; 底層為32位元組0..31, 各型別陣列取自byteOffset為8者
let BYTES = (() => {
    let all = Array.from({ length: 32 }, (v, i) => i)
    let ab = () => new Uint8Array(all).buffer
    let sab = () => {
        let r = new SharedArrayBuffer(4)
        new Uint8Array(r).set([9, 8, 7, 0])
        return r
    }
    return [
        ...[Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, globalThis.Float16Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array].filter((C) => C).map((C) => {
            return [`${C.name}(byteOffset為8, 2個元素)`, () => new C(ab(), 8, 2), all.slice(8, 8 + 2 * C.BYTES_PER_ELEMENT)]
        }),
        ['DataView(byteOffset為3)', () => new DataView(ab(), 3, 5), all.slice(3, 8)],
        ['ArrayBuffer', () => ab(), all],
        ['SharedArrayBuffer', sab, [9, 8, 7, 0]],
        ['SharedArrayBuffer之Uint8Array', () => new Uint8Array(sab(), 1, 2), [8, 7]],
        ['Buffer', () => Buffer.from(ab(), 5, 3), [5, 6, 7]],
        ['Uint8Array(長度0, byteOffset為4)', () => new Uint8Array(ab(), 4, 0), []],
        ['Float64Array(長度0)', () => new Float64Array(0), []],
        ['DataView(長度0)', () => new DataView(ab(), 4, 0), []],
        ['ArrayBuffer(長度0)', () => new ArrayBuffer(0), []],
        ['SharedArrayBuffer(長度0)', () => new SharedArrayBuffer(0), []],
        ['Buffer(長度0)', () => Buffer.alloc(0), []],
    ]
})()
let UUID = '0b9f1c2e-1111-4222-8333-abcdefabcdef'

//SAMES, [欄, 首次之值, 再存之值, 不同之值, 限定方言]; 再存之值與首次之值存入後之內容相同, 不同之值則否
let SAMES = [
    ['str', 'a', 'a', 'A'],
    ['str', 5, '5', '05'],
    ['str', '5', 5, 6],
    ['str', '', '', null],
    ['str', null, null, ''],
    ['chr', 'a', 'a', 'b'],
    ['txt', '{"a":1}', '{"a":1}', '{"a": 1}'],
    ['int', 5, '5', '6'],
    ['int', 1, true, false],
    ['int', 7, 7n, 8n],
    ['big', 5, 5n, '6'],
    ['big', '9007199254740991', '9007199254740991', '9007199254740990'],
    ['flo', 1.1, '1.10', '1.2'],
    ['flo', 1 / 3, 1 / 3, 0.3333],
    ['rea', 1.5, '1.5', 1.25],
    ['rea', 1.1, 1.1, 1.2],
    ['dec', '1.50', 1.5, '1.51'],
    ['dec', 1.555, 1.555, 1.545],
    ['boo', true, true, false],
    ['boo', false, 0, 1],
    ['dat', D('2024-01-02T03:04:05.678Z'), '2024-01-02T11:04:05.678+08:00', D('2024-01-02T03:04:05.679Z')],
    ['dat', D('2024-01-02T03:04:05.678Z'), 1704164645678, '2024-01-02T03:04:05.677Z'],
    ['dao', '2024-01-02', '2024-01-02', '2024-01-03'],
    ['tim', '10:20:30', '10:20:30', '10:20:31'],
    ['blo', Buffer.from([1, 2, 3]), Buffer.from([1, 2, 3]), Buffer.from([1, 2, 4])],
    ['blo', 'abc', Buffer.from('abc'), Buffer.from('abd')],
    ['uui', UUID, UUID, UUID.replace('0b', '0c')],
    ['jso', { a: 1, b: [1, 2] }, { a: 1, b: [1, 2] }, { a: 1, b: [2, 1] }, 'sqlite'],
    ['jso', { d: D('2024-01-02T03:04:05.678Z'), n: NaN }, { d: '2024-01-02T03:04:05.678Z', n: null }, { d: '2024-01-02T03:04:05.678Z', n: 0 }, 'sqlite'],
    ['jso', { a: 1, b: undefined }, { a: 1 }, { a: 1, b: null }, 'sqlite'],
    ['jso', [1, undefined], [1, null], [1], 'sqlite'],
    ['jso', 'x', 'x', 'y', 'sqlite'],
]


/**
 * 定義共用測試套組
 *
 * @param {String} label 輸入後端名稱字串('sqlite'或'mssql')
 * @param {Function} getOpt 輸入取得建構設定之函數, 於hook內呼叫以取得當下有效之連線資訊
 */
export function defineRowInputSuites(label, getOpt) {

    let isSqlite = label === 'sqlite'
    let fd = `./test/_tmp/api-rowinput-${label}`

    describe(`${label} 一批之列、沒有資料、undefined欄、內容相同、位元組值與Blob(R37–R39)`, function() {

        let evs = []
        let nId = 0
        let newId = () => `r${++nId}`

        //mk, 建立物件並記錄事件; ws, 各model長駐之物件、實例與model(實例只能用於建立它之物件, 且該物件其後不得另行自開連線)
        let mk = (cl, ex = {}) => {
            let w = wo(getOpt({ cl, fdModels: fd, ...ex }))
            w.on('error', (mode, data, err) => evs.push({ ev: 'error', mode, err }))
            w.on('change', (mode, data, res) => evs.push({ ev: 'change', mode, res }))
            return w
        }
        let ws = {}
        let open = async (cl, crt) => {
            let w = mk(cl)
            if (crt === undefined) {
                await w.createStorage()
            }
            let instance = await w.init()
            let md = instance.mds[cl]
            if (crt !== undefined) {
                await md.sequelize.query(crt)
            }
            ws[cl] = { w, md, cs: { instance } }
        }

        //withW, 以另給設定之物件與其實例執行fn, 結束後關閉
        let withW = async (cl, ex, fn) => {
            let w = mk(cl, ex)
            let instance = await w.init()
            try {
                return await fn(w, { instance }, instance)
            }
            finally {
                if (instance.mds[cl]) {
                    await instance.close()
                }
            }
        }

        let count = (cl) => ws[cl].md.count()
        let rowOf = (cl, id) => ws[cl].md.findOne({ where: { id }, raw: true })
        let errs = () => evs.filter((v) => v.ev === 'error').map((v) => v.err)

        //withHook, 於model或sequelize實例登記hook後執行fn, 結束後移除
        let withHook = async (target, name, hook, fn) => {
            target.addHook(name, 'rowinput', hook)
            try {
                return await fn()
            }
            finally {
                target.removeHook(name, 'rowinput')
            }
        }

        before(async function() {
            globalThis.__rowinputSets = []
            globalThis.__rowinputNote = null
            globalThis.__rowinputJson = null
            fs.mkdirSync(fd, { recursive: true })
            let models = getModels(isSqlite)
            for (let cl of Object.keys(models)) {
                fs.writeFileSync(path.join(fd, `${cl}.js`), models[cl], 'utf8')
            }
            let tp = isSqlite ? 'VARCHAR(255)' : 'NVARCHAR(255)'
            await open('rirow')
            await open('ridef', `CREATE TABLE ridef (id ${tp} NOT NULL PRIMARY KEY, name ${tp}, dv ${tp} DEFAULT 'db')`)
            await open('riset')
            await open('rism')
            await open('rits')
            await open('rityp')
            await open('ribin')
            await open('rinot')
            await open('riint')
            //risbi, sequelize於mssql為CHAR.BINARY欄產生CHAR(4) BINARY, 伺服器不收, 故自行建表
            await open('risbi', isSqlite ? undefined : 'CREATE TABLE risbi (id NVARCHAR(255) NOT NULL PRIMARY KEY, sbi BINARY(4), cbi BINARY(4))')
            await open('riblb')
            await open('riadd', isSqlite
                ? 'CREATE TABLE riadd (id TEXT NOT NULL PRIMARY KEY, enu TEXT, uv4 TEXT, sma SMALLINT, dou DOUBLE, sbi VARBINARY(50), rvb VARBINARY(50), rbl BLOB, nch NCHAR(10), mny MONEY, sdt SMALLDATETIME, cit TEXT)'
                : 'CREATE TABLE riadd (id NVARCHAR(255) NOT NULL PRIMARY KEY, enu VARCHAR(255), uv4 UNIQUEIDENTIFIER, sma SMALLINT, dou FLOAT, sbi VARBINARY(50), rvb VARBINARY(50), rbl VARBINARY(MAX), nch NCHAR(10), mny MONEY, sdt SMALLDATETIME)')
        })

        after(async function() {
            for (let { cs } of Object.values(ws)) {
                await cs.instance.close()
            }
            delete globalThis.__rowinputSets
            delete globalThis.__rowinputNote
            delete globalThis.__rowinputJson
            fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        })

        beforeEach(function() {
            evs = []
        })


        describe('同一物件出現多次而未帶主鍵(R37-1)', function() {

            for (let name of ['insert', 'insertBulk', 'save']) {
                for (let useStable of [true, false]) {
                    it(`${name}, useStable為${useStable}: 每次出現各為一列而各自補值, 呼叫端之物件不變`, async function() {
                        let r = { name: `same-${name}-${useStable}`, n: 1 }
                        let o = { name: `same-${name}-${useStable}`, n: 2 }
                        let data = [r, o, r, r]
                        let res = await withW('rirow', { useStable }, (w, cs) => w[name](data, cs))
                        assert.deepEqual(res, name === 'save'
                            ? Array(4).fill({ n: 1, nInserted: 1, nModified: 0, ok: 1 })
                            : { n: 4, nInserted: 4, ok: 1 })
                        let rs = await ws.rirow.w.select({ name: r.name }, ws.rirow.cs)
                        assert.deepEqual(rs.map((v) => v.n).sort(), [1, 1, 1, 2])
                        assert.equal(new Set(rs.map((v) => v.id)).size, 4)
                        assert.deepEqual([r, o], [{ name: r.name, n: 1 }, { name: r.name, n: 2 }])
                        assert.ok(data.length === 4 && data[0] === r && data[2] === r)
                        assert.deepEqual(errs(), [])
                    })
                }
            }

            it('insert之returnList: 逐筆皆為新增', async function() {
                let { w, cs } = ws.rirow
                let r = { name: 'same-list' }
                assert.deepEqual(await w.insert([r, r], { ...cs, returnList: true }), Array(2).fill({ n: 1, nInserted: 1, ok: 1 }))
            })

            it('類別以原型之Symbol.toStringTag自訂標籤之物件(cloneDeep不複製而原樣交回)出現多次: 仍各自補值', async function() {
                let { w, cs } = ws.rirow
                class Row {
                    constructor(name) {
                        this.name = name
                    }

                    get [Symbol.toStringTag]() {
                        return 'Row'
                    }
                }
                for (let [name, exp] of [
                    ['insert', { n: 2, nInserted: 2, ok: 1 }],
                    ['insertBulk', { n: 2, nInserted: 2, ok: 1 }],
                    ['save', Array(2).fill({ n: 1, nInserted: 1, nModified: 0, ok: 1 })],
                ]) {
                    let r = new Row(`same-tag-${name}`)
                    assert.deepEqual(await w[name]([r, r], cs), exp, name)
                    assert.equal((await w.select({ name: `same-tag-${name}` }, cs)).length, 2, name)
                }
            })

            it('autoGenPk為false: 整批reject, 未寫入', async function() {
                let n0 = await count('rirow')
                let r = { name: 'x' }
                await withW('rirow', { autoGenPk: false }, async (w, cs) => {
                    for (let name of ['insert', 'insertBulk', 'save']) {
                        assert.ok(/invalid data\[0\]/.test((await settle(w[name]([r, r], cs))).err), name)
                    }
                })
                assert.equal(errs().length, 3)
                assert.equal(await count('rirow'), n0)
            })

        })


        describe('[{}]為一列沒有主鍵之資料(R37-2)', function() {

            //只有繼承欄之元素同{}: 繼承值不作用於任何列
            let ROWS = { '[{}]': () => [{}], '[只有繼承欄之物件]': () => [Object.create({ id: 'inh', name: 'inh' })] }

            for (let [what, mkData] of Object.entries(ROWS)) {

                it(`${what}: autoGenPk為true者補值而新增一列, 其餘欄位為NULL`, async function() {
                    let { w, cs } = ws.rirow
                    for (let [name, option, exp] of [
                        ['insert', {}, { n: 1, nInserted: 1, ok: 1 }],
                        ['insert', { returnList: true }, [{ n: 1, nInserted: 1, ok: 1 }]],
                        ['insertBulk', {}, { n: 1, nInserted: 1, ok: 1 }],
                        ['save', {}, [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }]],
                    ]) {
                        let old = new Set((await w.select({}, cs)).map((v) => v.id))
                        assert.deepEqual(await w[name](mkData(), { ...cs, ...option }), exp, name)
                        let adds = (await w.select({}, cs)).filter((v) => !old.has(v.id))
                        assert.deepEqual(adds.map((v) => [typeof v.id, v.id.length > 5, v.name, v.n]), [['string', true, null, null]], name)
                    }
                    assert.equal((await rowOf('rirow', 'inh')) === null, true)
                })

                it(`${what}: autoGenPk為false者整批reject, 訊息與較長陣列內之同一元素相同, error事件恰一次, 未寫入`, async function() {
                    let n0 = await count('rirow')
                    await withW('rirow', { autoGenPk: false }, async (w, cs) => {
                        for (let name of ['insert', 'insertBulk', 'save']) {
                            evs = []
                            let one = await settle(w[name](mkData(), cs))
                            let two = await settle(w[name]([...mkData(), { id: 'other' }], cs))
                            assert.ok(one.err, `${name}: ${JSON.stringify(one.v)}`)
                            assert.equal(one.err, two.err, name)
                            assert.deepEqual(errs(), [one.err, two.err], name)
                        }
                    })
                    assert.equal(await count('rirow'), n0)
                })

                it(`${what}: del該筆ok為0而附err, 不reject, 未刪除`, async function() {
                    let { w, cs } = ws.rirow
                    await w.insert({ id: 'inh0' }, cs)
                    let n0 = await count('rirow')
                    evs = []
                    let r = await w.del(mkData(), cs)
                    assert.deepEqual(r, [{ n: 0, nDeleted: 0, ok: 0, err: 'invalid data[0].id' }])
                    assert.deepEqual(errs(), ['invalid data[0].id'])
                    assert.equal(await count('rirow'), n0)
                })

            }

        })


        describe('沒有資料者仍檢核選項(R37-3)', function() {

            let WRITES = ['insert', 'insertBulk', 'save', 'del']
            let EMPTYS = { '{}': () => ({}), '[]': () => [], 'null': () => null, 'undefined': () => undefined, '[null]': () => [null], '\'\'': () => '', '5': () => 5 }
            let emptyOf = (name) => (name === 'insert' || name === 'insertBulk' ? { n: 0, nInserted: 0, ok: 1 } : [])
            let thrower = (k) => () => ({
                option: Object.defineProperty({ ...ws.rirow.cs }, k, {
                    enumerable: true,
                    get() {
                        throw new Error(`option ${k} threw`)
                    },
                }),
            })
            let given = (more) => () => ({ option: { ...ws.rirow.cs, ...more } })

            //finished, 已結束之交易; mid為true者所給為內層而外層已結束
            let finished = (how, mid) => async () => {
                let { w, cs, md } = ws.rirow
                let t = await w.genTransaction()
                if (!mid) {
                    await t[how]()
                    return { option: { ...cs, transaction: t } }
                }
                let t2 = await md.sequelize.transaction({ transaction: t })
                await t[how]()
                return { option: { ...cs, transaction: t2 } }
            }

            //BADS, 各選項之不合格者; 回傳所給之option, 須另用他物件者附w
            let BADS = {
                'option為已撤銷之Proxy': () => ({ option: mkRevoked() }),
                'option.instance讀取拋錯': thrower('instance'),
                'option.transaction讀取拋錯': thrower('transaction'),
                'option.instance不是實例({})': given({ instance: {} }),
                'option.instance為字串': given({ instance: 'abc' }),
                'option.instance為載入model失敗者': async () => {
                    let w = mk('rierr')
                    let { res: instance } = await captureConsole(() => w.init())
                    return { w, option: { instance } }
                },
                'option.instance已關閉': async () => {
                    let w = mk('rirow')
                    let instance = await w.init()
                    await instance.close()
                    return { w, option: { instance } }
                },
                'option.transaction不是交易物件({})': given({ transaction: {} }),
                'option.transaction為字串': given({ transaction: 'abc' }),
                'option.transaction為true': given({ transaction: true }),
                'option.transaction已commit': finished('commit', false),
                'option.transaction已rollback': finished('rollback', false),
                'option.transaction之外層已commit': finished('commit', true),
                'option.transaction之外層已rollback': finished('rollback', true),
            }

            for (let name of WRITES) {
                let bads = { ...BADS }
                if (name === 'insert') {
                    bads['option.returnList讀取拋錯'] = thrower('returnList')
                }
                if (name === 'save') {
                    bads['option.autoInsert讀取拋錯'] = thrower('autoInsert')
                }
                for (let [what, mkOption] of Object.entries(bads)) {
                    it(`${name}, ${what}: 沒有資料與有資料時之結果相同`, async function() {
                        let id = newId()

                        //full, 有資料時之結果; 各次所給之選項為同一份, 令訊息(含交易之id)可直接比對
                        let { option, w = ws.rirow.w } = await mkOption()
                        evs = []
                        let full = await settle(w[name]([{ id }], option))
                        let evsFull = evs
                        for (let [t, mkData] of Object.entries(EMPTYS)) {
                            evs = []
                            let r = await settle(w[name](mkData(), option))
                            assert.deepEqual(r, full, t)
                            assert.deepEqual(evs.map((v) => [v.ev, v.mode, v.err]), evsFull.map((v) => [v.ev, v.mode, v.err]), t)
                        }

                        assert.ok(full.err, JSON.stringify(full.v))
                        assert.deepEqual(evsFull.map((v) => [v.ev, v.mode, v.err]), [['error', name, full.err]])
                        assert.equal(await rowOf('rirow', id), null)
                    })
                }

                it(`${name}: 選項皆合格者回空結果, 不發事件, 交易仍可用`, async function() {
                    let { w, cs } = ws.rirow
                    let transaction = await w.genTransaction()
                    try {
                        for (let option of [undefined, {}, cs, { ...cs, transaction }, { ...cs, transaction: null }, { instance: null }]) {
                            for (let [t, mkData] of Object.entries(EMPTYS)) {
                                assert.deepEqual(await w[name](mkData(), option), emptyOf(name), t)
                                if (name === 'insert') {
                                    assert.deepEqual(await w.insert(mkData(), { ...option, returnList: true }), [], t)
                                }
                            }
                        }
                        assert.deepEqual(evs, [])
                        let id = newId()
                        assert.deepEqual(await w.insert({ id }, { ...cs, transaction }), { n: 1, nInserted: 1, ok: 1 })
                        await transaction.commit()
                        assert.equal((await rowOf('rirow', id)).id, id)
                    }
                    catch (err) {
                        await transaction.rollback().catch(() => {})
                        throw err
                    }
                })

                it(`${name}: 未給實例者不連線亦不載入model`, async function() {
                    //連線網址指向無人接聽之埠, model資料夾不存在: 若有連線或載入即reject
                    let w = wo({ url: 'mssql://u:p@127.0.0.1:1', db: 'worm', cl: 'rirow', fdModels: `${fd}/none` })
                    let nErr = 0
                    w.on('error', () => nErr++)
                    for (let [t, mkData] of Object.entries(EMPTYS)) {
                        assert.deepEqual(await w[name](mkData()), emptyOf(name), t)
                    }
                    assert.equal(nErr, 0)
                })

            }

        })


        describe('同批同主鍵依序套用(R37-4)', function() {

            it('insert以首筆寫入, 其後略過', async function() {
                let { w, cs } = ws.rirow
                let id = newId()
                let r = await w.insert([{ id, name: 'a' }, { id, name: 'b' }, { id, n: 3 }], { ...cs, returnList: true })
                assert.deepEqual(r.map((v) => v.nInserted), [1, 0, 0])
                assert.deepEqual(await rowOf('rirow', id), { id, name: 'a', n: null })
            })

            it('insertBulk整批reject, 未寫入', async function() {
                let { w, cs } = ws.rirow
                let id = newId()
                let id2 = newId()
                assert.ok((await settle(w.insertBulk([{ id: id2 }, { id, name: 'a' }, { id, name: 'b' }], cs))).err)
                assert.deepEqual([await rowOf('rirow', id), await rowOf('rirow', id2)], [null, null])
            })

            for (let useStable of [true, false]) {
                it(`save以最後一筆為準, 未給之欄保留前筆所存者(useStable為${useStable})`, async function() {
                    let id = newId()
                    let r = await withW('rirow', { useStable }, (w, cs) => w.save([{ id, name: 'a', n: 1 }, { id, name: 'b' }, { id, n: 3 }, { id, name: 'b', n: 3 }], cs))
                    assert.deepEqual(r.map((v) => [v.nInserted, v.nModified, v.ok]), [[1, 0, 1], [0, 1, 1], [0, 1, 1], [0, 0, 1]])
                    assert.deepEqual(await rowOf('rirow', id), { id, name: 'b', n: 3 })
                })
            }

            it('save之同一物件出現多次而帶主鍵: 首筆新增, 其後內容相同', async function() {
                let { w, cs } = ws.rirow
                let r = { id: newId(), name: 'a' }
                assert.deepEqual((await w.save([r, r], cs)).map((v) => [v.nInserted, v.nModified, v.ok]), [[1, 0, 1], [0, 0, 1]])
            })

            it('del首筆刪除, 其後為未命中', async function() {
                let { w, cs } = ws.rirow
                let id = newId()
                await w.insert({ id }, cs)
                assert.deepEqual((await w.del([{ id }, { id }], cs)).map((v) => [v.nDeleted, v.ok]), [[1, 1], [0, 1]])
            })

        })


        describe('值為undefined之欄視為未給(R38-1)', function() {

            for (let name of ['insert', 'insertBulk', 'save']) {

                it(`${name}之新增: undefined與未給之欄由資料表之預設值決定, null存為NULL`, async function() {
                    let { w, cs } = ws.ridef
                    let [a, b, c] = [newId(), newId(), newId()]
                    await w[name]({ id: a, name: undefined, dv: undefined }, cs)
                    await w[name]({ id: b }, cs)
                    await w[name]({ id: c, name: null, dv: null }, cs)
                    assert.deepEqual(await rowOf('ridef', a), { id: a, name: null, dv: 'db' })
                    assert.deepEqual(await rowOf('ridef', b), { id: b, name: null, dv: 'db' })
                    assert.deepEqual(await rowOf('ridef', c), { id: c, name: null, dv: null })
                })

                it(`${name}之新增: 不以undefined呼叫setter`, async function() {
                    let { w, cs } = ws.riset
                    let id = newId()
                    globalThis.__rowinputSets = []
                    let row = { id, cents: undefined, up: 'a', body: undefined, pair: undefined }
                    await w[name]([row], cs)
                    assert.deepEqual(globalThis.__rowinputSets.filter((v) => v[1] === undefined), [])
                    assert.deepEqual(await rowOf('riset', id), { id, cents: null, up: 'A', body: null })
                    assert.deepEqual(Object.keys(row), ['id', 'cents', 'up', 'body', 'pair'], '呼叫端之物件不變')
                })

                it(`${name}之新增: 只有一個值為undefined之欄, 且該欄有自訂setter者亦同`, async function() {
                    let { w, cs } = ws.riset
                    let id = newId()
                    globalThis.__rowinputSets = []
                    let row = { id, cents: undefined, up: 'a' }
                    await w[name]([row], cs)
                    assert.deepEqual(globalThis.__rowinputSets.filter((v) => v[1] === undefined), [])
                    assert.deepEqual(await rowOf('riset', id), { id, cents: null, up: 'A', body: null }) //cents之setter收到undefined者會存-1
                    assert.deepEqual(Object.keys(row), ['id', 'cents', 'up'], '呼叫端之物件不變')
                })

                it(`${name}: 主鍵為undefined者視為未帶主鍵`, async function() {
                    let { w, cs } = ws.rirow
                    let nm = `undef-pk-${name}`
                    await w[name]({ id: undefined, name: nm }, cs)
                    let rs = await w.select({ name: nm }, cs)
                    assert.deepEqual(rs.map((v) => typeof v.id), ['string'])
                    let n0 = await count('rirow')
                    let r = await withW('rirow', { autoGenPk: false }, (w2, cs2) => settle(w2[name]({ id: undefined, name: nm }, cs2)))
                    assert.ok(/invalid data\[0\]/.test(r.err), JSON.stringify(r))
                    assert.equal(await count('rirow'), n0)
                })

            }

            for (let autoInsert of [true, false]) {
                it(`save之更新(autoInsert為${autoInsert}): undefined之欄保留現值且不算改動, 不以undefined呼叫setter`, async function() {
                    let { w, cs } = ws.rirow
                    let id = newId()
                    await w.insert({ id, name: 'a', n: 1 }, cs)
                    let opt = { ...cs, autoInsert }
                    assert.deepEqual(await w.save({ id, name: undefined }, opt), [{ n: 1, nInserted: 0, nModified: 0, ok: 1 }])
                    assert.deepEqual(await w.save({ id, name: undefined, n: undefined, zz: undefined }, opt), [{ n: 1, nInserted: 0, nModified: 0, ok: 1 }])
                    assert.deepEqual(await w.save({ id, name: undefined, n: 2 }, opt), [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }])
                    assert.deepEqual(await rowOf('rirow', id), { id, name: 'a', n: 2 })
                    assert.deepEqual(errs(), [])

                    let s = ws.riset
                    let ids = newId()
                    await s.w.insert({ id: ids, cents: 1, up: 'a' }, s.cs)
                    globalThis.__rowinputSets = []
                    assert.equal((await s.w.save({ id: ids, cents: undefined, up: 'b', pair: undefined }, { ...s.cs, autoInsert }))[0].nModified, 1)
                    assert.deepEqual(globalThis.__rowinputSets.filter((v) => v[1] === undefined), [])
                    assert.deepEqual(await rowOf('riset', ids), { id: ids, cents: 100, up: 'B', body: null })
                })
            }

            if (isSqlite) {
                it('JSON欄內層之undefined依JSON序列化: 物件之鍵不存, 陣列之元素存null, 再存同值為內容相同', async function() {
                    let { w, cs, md } = ws.rityp
                    let id = newId()
                    let mkRow = () => ({ id, jso: { a: 1, b: undefined, c: [1, undefined], d: { e: undefined } } })
                    assert.equal((await w.save(mkRow(), cs))[0].nInserted, 1)
                    let [[r]] = await md.sequelize.query(`SELECT c_jso FROM rityp WHERE id = '${id}'`)
                    assert.equal(r.c_jso, '{"a":1,"c":[1,null],"d":{}}')
                    assert.equal((await w.save(mkRow(), cs))[0].nModified, 0)
                })
            }

        })


        describe('save之內容相同以存入後之內容判定(R38-2)', function() {

            let show = (x) => (typeof x === 'bigint' ? `${x}n` : JSON.stringify(x))
            for (let [k, first, again, diff, only] of SAMES) {
                if (only && only !== label) {
                    continue
                }
                it(`${k}欄: 存${show(first)}後再存${show(again)}為相同, 改存${show(diff)}為修改`, async function() {
                    let { w, cs, md } = ws.rityp
                    let id = newId()
                    let nUpdate = 0
                    let old = md.update
                    md.update = function(...a) {
                        nUpdate++
                        return old.apply(this, a)
                    }
                    try {
                        assert.deepEqual(await w.save({ id, [k]: first }, cs), [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }])
                        let r0 = await rowOf('rityp', id)

                        //同值與相同內容之另一寫法: 不執行更新, 內容不變
                        for (let v of [first, again]) {
                            for (let autoInsert of [true, false]) {
                                assert.deepEqual(await w.save({ id, [k]: v }, { ...cs, autoInsert }), [{ n: 1, nInserted: 0, nModified: 0, ok: 1 }], show(v))
                            }
                        }
                        assert.equal(nUpdate, 0)
                        assert.deepEqual(await rowOf('rityp', id), r0)

                        //內容不同者照常寫入: 與另一列直接新增該值所得者相同
                        assert.deepEqual(await w.save({ id, [k]: diff }, cs), [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }])
                        assert.equal(nUpdate, 1)
                        let id2 = newId()
                        await w.insert({ id: id2, [k]: diff }, cs)
                        assert.deepEqual({ ...await rowOf('rityp', id), id: '' }, { ...await rowOf('rityp', id2), id: '' })
                    }
                    finally {
                        delete md.update
                    }
                })
            }

            it('讀回已失真之值(DECIMAL逾15位)無從判定: 照常寫入, 內容不變', async function() {
                let { w, cs } = ws.rityp
                let id = newId()
                await w.save({ id, dlo: '1234567890123456.1234567891' }, cs)
                let r0 = await rowOf('rityp', id)
                assert.equal((await w.save({ id, dlo: '1234567890123456.1234567891' }, cs))[0].nModified, 1)
                assert.deepEqual(await rowOf('rityp', id), r0)
            })

            it('一欄相同而另一欄不同: 為修改', async function() {
                let { w, cs } = ws.rityp
                let id = newId()
                await w.save({ id, dat: D('2024-01-02T03:04:05.678Z'), str: 'a' }, cs)
                assert.equal((await w.save({ id, dat: '2024-01-02T03:04:05.678Z', str: 'b' }, cs))[0].nModified, 1)
                assert.equal((await rowOf('rityp', id)).str, 'b')
            })

            it('不在model內之鍵不算改動', async function() {
                let { w, cs } = ws.rirow
                let id = newId()
                await w.insert({ id, name: 'a' }, cs)
                assert.equal((await w.save({ id, name: 'a', zz: 1 }, cs))[0].nModified, 0)
            })

            if (isSqlite) {
                it('只給[JSON欄名.鍵名]者: 不是欄位, 不寫入', async function() {
                    let { w, cs } = ws.rityp
                    let id = newId()
                    await w.insert({ id, jso: { a: 1, b: 2 } }, cs)
                    assert.equal((await w.save({ id, 'jso.a': 5 }, cs))[0].nModified, 0)
                    assert.deepEqual(JSON.parse((await rowOf('rityp', id)).jso), { a: 1, b: 2 })
                })
            }

            it('model有setter者以setter所存之值判定: 存入後相同者為0; 所給之值恰等於現值而存入後不同者仍寫入', async function() {
                let { w, cs } = ws.riset
                let id = newId()
                await w.save({ id, cents: 1, up: 'abc', body: { a: 1 } }, cs)
                assert.equal((await w.save({ id, cents: 1, up: 'abc', body: { a: 1 } }, cs))[0].nModified, 0)
                assert.equal((await w.save({ id, up: 'ABC' }, cs))[0].nModified, 0)
                assert.equal((await w.save({ id, cents: 100 }, cs))[0].nModified, 1)
                assert.deepEqual(await rowOf('riset', id), { id, cents: 10000, up: 'ABC', body: '{"a":1}' })
            })

            it('setter另設他欄者, 以該欄之值判定', async function() {
                let { w, cs } = ws.riset
                let id = newId()
                await w.save({ id, up: 'a', pair: 5 }, cs)
                assert.equal((await rowOf('riset', id)).cents, 5)
                assert.equal((await w.save({ id, pair: 5 }, cs))[0].nModified, 0)
                assert.equal((await w.save({ id, pair: 6 }, cs))[0].nModified, 1)
                assert.equal((await rowOf('riset', id)).cents, 6)
            })

            it('setterMethods所定之鍵(含不是欄位者), 以其所設之欄判定', async function() {
                let { w, cs } = ws.rism
                let id = newId()
                await w.insert({ id, full: 'a b', n: 1 }, cs)
                assert.deepEqual(await rowOf('rism', id), { id, name: 'a b', n: 100 })
                assert.equal((await w.save({ id, full: 'a b' }, cs))[0].nModified, 0)
                assert.equal((await w.save({ id, full: 'c d' }, cs))[0].nModified, 1)
                assert.equal((await rowOf('rism', id)).name, 'c d')
                assert.equal((await w.save({ id, n: 1 }, cs))[0].nModified, 0)
                assert.equal((await w.save({ id, n: 100 }, cs))[0].nModified, 1)
                assert.equal((await rowOf('rism', id)).n, 10000)
            })

            it('不寫入資料庫之欄(VIRTUAL)不算改動', async function() {
                let { w, cs } = ws.rism
                let id = newId()
                await w.insert({ id, name: 'a' }, cs)
                assert.equal((await w.save({ id, name: 'a', note: 'x' }, cs))[0].nModified, 0)
                assert.equal((await w.save({ id, name: 'b', note: 'x' }, cs))[0].nModified, 1)
                assert.equal((await rowOf('rism', id)).name, 'b')
            })

            it('model帶timestamps者: 內容相同時updatedAt不變, 修改時更新', async function() {
                let { w, cs, md } = ws.rits
                let id = newId()
                await w.save({ id, name: 'a' }, cs)

                //以遠早於現在之時刻為基準, 不倚賴兩次呼叫之間隔
                await md.sequelize.query(`UPDATE rits SET "updatedAt" = '2001-01-01 00:00:00.000 +00:00' WHERE id = '${id}'`)
                let at = async () => D((await rowOf('rits', id)).updatedAt).toISOString()
                assert.equal(await at(), '2001-01-01T00:00:00.000Z')
                assert.equal((await w.save({ id, name: 'a' }, cs))[0].nModified, 0)
                assert.equal(await at(), '2001-01-01T00:00:00.000Z')
                assert.equal((await w.save({ id, name: 'b' }, cs))[0].nModified, 1)
                assert.ok(await at() > '2020')
            })

        })


        describe('save給定之欄整個取代現值(R38-3)', function() {

            for (let [what, first, next] of [
                ['較短之陣列', [1, 2, 3], [9]],
                ['較少鍵之物件', { a: 1, b: { c: 2, d: 3 } }, { b: { c: 2 } }],
                ['空物件', { a: 1 }, {}],
                ['空陣列', [1], []],
            ]) {
                it(`${what}: 存為所給之值, 不保留現值之元素或鍵`, async function() {
                    for (let [cl, k] of [['riset', 'body'], ...(isSqlite ? [['rityp', 'jso']] : [])]) {
                        let { w, cs } = ws[cl]
                        let id = newId()
                        await w.save({ id, [k]: cloneDeep(first) }, cs)
                        assert.equal((await w.save({ id, [k]: cloneDeep(next) }, cs))[0].nModified, 1, cl)
                        assert.deepEqual(JSON.parse((await rowOf(cl, id))[k]), next, cl)
                    }
                })
            }

        })


        describe('autoInsert僅嚴格false不新增(R38-4)', function() {

            it('false: 查無該列者不新增, 該筆為正常結果', async function() {
                let { w, cs } = ws.rirow
                let id = newId()
                let r = await w.save({ id, name: 'a' }, { ...cs, autoInsert: false })
                assert.deepEqual(r, [{ n: 0, nInserted: 0, nModified: 0, ok: 1 }])
                assert.equal(await rowOf('rirow', id), null)
            })

            it('其餘假值與未給: 皆新增', async function() {
                let { w, cs } = ws.rirow
                for (let autoInsert of [undefined, null, 0, '', NaN, 'false', 'no', true]) {
                    let id = newId()
                    let r = await w.save({ id, name: 'a' }, { ...cs, autoInsert })
                    assert.deepEqual(r, [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }], String(autoInsert))
                }
            })

        })


        describe('BLOB欄之位元組值(R39-1)', function() {

            let hex = (v) => (v === null ? null : v.toString('hex'))

            for (let [what, mkValue, bytes] of BYTES) {
                it(`${what}: 存入所指之位元組, 同值再存為內容相同, 呼叫端之值不變`, async function() {
                    let { w, cs, md } = ws.ribin
                    let exp = Buffer.from(bytes).toString('hex')
                    let ids = []
                    for (let run of [
                        (row) => w.insert(row, cs),
                        (row) => w.insertBulk([row], cs),
                        (row) => w.save(row, cs),
                        async (row) => {
                            await w.insert({ id: row.id, str: 'a' }, cs)
                            return w.save(row, { ...cs, autoInsert: false })
                        },
                    ]) {
                        let blo = mkValue()
                        let row = { id: newId(), blo }
                        ids.push(row.id)
                        let r = await run(row)
                        assert.equal(r.ok ?? r[0].ok, 1, JSON.stringify(r))
                        assert.equal(hex((await rowOf('ribin', row.id)).blo), exp)
                        assert.ok(row.blo === blo)
                        assert.deepEqual(blo, mkValue())
                    }

                    //同值再存: 不執行更新
                    let old = md.update
                    md.update = () => {
                        throw new Error('update called')
                    }
                    try {
                        for (let autoInsert of [true, false]) {
                            assert.deepEqual(await w.save(ids.map((id) => ({ id, blo: mkValue() })), { ...cs, autoInsert }), ids.map(() => ({ n: 1, nInserted: 0, nModified: 0, ok: 1 })))
                        }
                    }
                    finally {
                        md.update = old
                        delete md.update
                    }

                    //不同之位元組照常寫入
                    assert.equal((await w.save({ id: ids[0], blo: Buffer.from([...bytes, 1]) }, cs))[0].nModified, 1)
                    assert.equal(hex((await rowOf('ribin', ids[0])).blo), `${exp}01`)
                    assert.deepEqual(errs(), [])
                })
            }

            for (let col of ['sbi', 'rvb', 'rbl']) {
                it(`riadd.${col}, 二進位欄(STRING.BINARY, 或型別於model內以字串所寫): 各種位元組值皆存入所指之位元組, 同值再存為內容相同`, async function() {
                    let { w, cs } = ws.riadd
                    for (let [what, mkValue, bytes] of BYTES) {
                        for (let name of ['insert', 'insertBulk', 'save']) {
                            let id = newId()
                            await w[name]([{ id, [col]: mkValue() }], cs)
                            assert.equal(hex((await rowOf('riadd', id))[col]), Buffer.from(bytes).toString('hex'), `${name} ${what}`)
                            assert.equal((await w.save({ id, [col]: mkValue() }, cs))[0].nModified, 0, `${name} ${what}`)
                        }
                    }
                    assert.deepEqual(errs(), [])
                })
            }

            it('字串、數字陣列、null之處置不變; 其長度0者存為空內容', async function() {
                let { w, cs } = ws.ribin
                for (let [v, exp] of [['abc', '616263'], [[1, 2, 255], '0102ff'], ['', ''], [[], ''], [null, null]]) {
                    for (let name of ['insert', 'save']) {
                        let id = newId()
                        await w[name]({ id, blo: v }, cs)
                        assert.equal(hex((await rowOf('ribin', id)).blo), exp, `${name} ${JSON.stringify(v)}`)
                        assert.equal((await w.save({ id, blo: v }, cs))[0].nModified, 0, `${name} ${JSON.stringify(v)}`)
                    }
                }
            })

            it('欄有setter者: setter收到所給之值, 其原樣設入者存入所指之位元組; 由setterMethods、VIRTUAL欄之setter設入BLOB欄者亦同', async function() {
                let { w, cs } = ws.ribin
                let f = new Float32Array([1.5, 2])
                let u = new Uint8Array([1, 2, 3])
                for (let name of ['insert', 'insertBulk', 'save']) {
                    for (let [cols, exp] of [
                        [{ sbl: f }, { sbl: Buffer.from('1.5|2').toString('hex'), blo: null }],
                        [{ sbl: u }, { sbl: '010203', blo: null }],
                        [{ raw: u }, { sbl: null, blo: '010203' }],
                        [{ vby: u }, { sbl: null, blo: '010203' }],
                        [{ blo: u, vfi: undefined }, { sbl: null, blo: '010203' }], //值為undefined之欄視為未給, 其setter(讀v.name)不執行
                    ]) {
                        let id = newId()
                        await w[name]({ id, ...cols }, cs)
                        let r = await rowOf('ribin', id)
                        assert.deepEqual({ sbl: hex(r.sbl), blo: hex(r.blo) }, exp, name)
                        assert.equal((await w.save({ id, ...cols }, cs))[0].nModified, 0, name)
                    }
                }
            })

            if (isSqlite) {
                it('JSON欄內層與JSON欄本身之位元組值依JSON序列化, 與BLOB欄同時給同一值者亦然', async function() {
                    let { w, cs, md } = ws.ribin
                    let textOf = async (id) => (await md.sequelize.query(`SELECT jso FROM ribin WHERE id = '${id}'`))[0][0].jso
                    let u = new Uint8Array([1, 2])
                    for (let name of ['insert', 'insertBulk', 'save']) {
                        let id = newId()
                        await w[name]({ id, jso: { u, b: Buffer.from([1]), a: new ArrayBuffer(2) } }, cs)
                        assert.equal(await textOf(id), '{"u":{"0":1,"1":2},"b":{"type":"Buffer","data":[1]},"a":{}}', name)
                        let id2 = newId()
                        await w[name]({ id: id2, jso: u, blo: u }, cs)
                        assert.equal(await textOf(id2), '{"0":1,"1":2}', name)
                        assert.equal(hex((await rowOf('ribin', id2)).blo), '0102', name)
                    }
                })
            }

            it('cloneDeep不複製而原樣交回之列: 不改寫呼叫端之列, 其餘欄位照存', async function() {
                let { w, cs } = ws.ribin
                class Row {
                    constructor(id) {
                        this.id = id
                        this.str = 'a'
                        this.blo = new Uint8Array([1, 2]).buffer
                    }

                    get [Symbol.toStringTag]() {
                        return 'Row'
                    }
                }
                for (let name of ['insert', 'insertBulk', 'save']) {
                    let row = new Row(newId())
                    let { blo } = row
                    await w[name]([row], cs)
                    assert.ok(row.blo === blo, name)
                    let r = await rowOf('ribin', row.id)
                    assert.deepEqual([r.str, hex(r.blo)], ['a', '0102'], name)
                }
            })

        })


        describe('BLOB欄之null, 與insertBulk所給之字串、陣列(R39-3)', function() {

            let hexOf = async (cl, id, col) => {
                let v = (await rowOf(cl, id))[col]
                return v === null ? null : v.toString('hex')
            }

            //[model, 欄]: blo之資料庫欄名與屬性名不同; sbl有setter而原樣設入; sbi為STRING.BINARY; rvb、rbl之型別為model內之字串
            for (let [cl, col] of [['ribin', 'blo'], ['ribin', 'sbl'], ['riadd', 'sbi'], ['riadd', 'rvb'], ['riadd', 'rbl']]) {

                it(`${cl}.${col}給null: 四種寫入皆存為NULL, 由有值改為null者nModified為1, 現值已是NULL者為0`, async function() {
                    let { w, cs } = ws[cl]
                    for (let name of ['insert', 'insertBulk', 'save']) {
                        let id = newId()
                        let r = await w[name]([{ id, [col]: null }, { id: `${id}b`, [col]: Buffer.from([1, 2]) }], cs)
                        assert.deepEqual(name === 'save' ? r.map((v) => [v.ok, v.nInserted]) : [r.ok, r.nInserted], name === 'save' ? [[1, 1], [1, 1]] : [1, 2], name)
                        assert.deepEqual([await hexOf(cl, id, col), await hexOf(cl, `${id}b`, col)], [null, '0102'], name)
                    }
                    let id = newId()
                    await w.insert({ id, [col]: Buffer.from([1, 2]) }, cs)
                    for (let nModified of [1, 0]) {
                        assert.deepEqual(await w.save({ id, [col]: null }, cs), [{ n: 1, nInserted: 0, nModified, ok: 1 }])
                        assert.equal(await hexOf(cl, id, col), null)
                    }
                    assert.deepEqual(errs(), [])
                })

            }

            it('給null: 用option.transaction者, 與未給option.instance而自行連線者, 亦同', async function() {
                let { w, cs } = ws.ribin
                let ids = [newId(), newId(), newId()]
                let t = await w.genTransaction()
                try {
                    await w.insert([{ id: ids[0], blo: null }, { id: `${ids[0]}b`, blo: Buffer.from([1]) }], { ...cs, transaction: t })
                    await w.insertBulk([{ id: ids[1], blo: null }], { ...cs, transaction: t })
                    await w.save([{ id: ids[2], blo: null }, { id: `${ids[0]}b`, blo: null }], { ...cs, transaction: t })
                }
                finally {
                    await t.commit() //寫入失敗時亦結束交易, 否則該連線不歸還而使關閉時一直等待
                }
                let w2 = mk('ribin')
                let id = newId()
                await w2.insert({ id, blo: null })
                await w2.save({ id: `${id}b`, blo: null })
                await w2.insertBulk({ id: `${id}c`, blo: 'abc' })
                for (let x of [...ids, `${ids[0]}b`, id, `${id}b`]) {
                    assert.equal(await hexOf('ribin', x, 'blo'), null, x)
                }
                assert.equal(await hexOf('ribin', `${id}c`, 'blo'), '616263')
                assert.deepEqual(errs(), [])
            })

            it('由hook設為null者亦存為NULL, 寫入後之hook讀得null; 由hook設為字串者於insertBulk存為其UTF-8位元組', async function() {
                let { w, cs, md } = ws.ribin
                let seen = []
                let id = newId()
                await w.insert({ id: `${id}u`, blo: Buffer.from([1]) }, cs)
                await withHook(md, 'afterSave', (ins) => seen.push(ins.blo), () => withHook(md, 'beforeSave', (ins) => ins.set('blo', null), async () => {
                    await w.insert({ id, blo: Buffer.from([1]) }, cs)
                    await w.save({ id: `${id}s`, blo: Buffer.from([1]) }, cs)
                }))
                await withHook(md, 'beforeBulkUpdate', (options) => {
                    options.attributes.blo = null
                }, () => w.save({ id: `${id}u`, blo: Buffer.from([2]) }, cs))
                await withHook(md, 'beforeBulkCreate', (rows) => rows.forEach((v) => v.set('blo', 'abc')), () => w.insertBulk({ id: `${id}k` }, cs))
                assert.deepEqual(seen, [null, null])
                for (let [k, exp] of [['', null], ['s', null], ['u', null], ['k', '616263']]) {
                    assert.equal(await hexOf('ribin', `${id}${k}`, 'blo'), exp, k)
                }
            })

            it('insertBulk之字串與陣列: 存入與insert相同之位元組, 呼叫端之列不變, 同批可有未給該欄與給null之列', async function() {
                let { w, cs } = ws.ribin
                let VALUES = [['abc', '616263'], ['中文', 'e4b8ade69687'], ['', ''], [[1, 2, 255], '0102ff'], [[], ''], [[300, -1, 1.5], '2cff01'], [['1', 'x'], '0100']]
                for (let col of ['blo', 'sbl']) {
                    let id = newId()
                    let rows = VALUES.map(([v], i) => ({ id: `${id}-${i}`, [col]: v }))
                    let old = cloneDeep(rows)
                    await w.insertBulk([...rows, { id: `${id}-n`, [col]: null }, { id: `${id}-u` }], cs)
                    assert.deepEqual(rows, old)
                    for (let [i, [v, exp]] of VALUES.entries()) {
                        await w.insert({ id: `${id}-${i}i`, [col]: v }, cs)
                        assert.deepEqual([await hexOf('ribin', `${id}-${i}`, col), await hexOf('ribin', `${id}-${i}i`, col)], [exp, exp], `${col} ${JSON.stringify(v)}`)
                    }
                    assert.deepEqual([await hexOf('ribin', `${id}-n`, col), await hexOf('ribin', `${id}-u`, col)], [null, null])
                }
            })

            it('STRING.BINARY欄之數字陣列: 四種寫入皆存入每個數字一個位元組, 同值再存為內容相同, 呼叫端之陣列不變', async function() {
                let { w, cs } = ws.riadd
                for (let [v, exp] of [[[1, 2, 255], '0102ff'], [[7], '07'], [[], ''], [[300, -1], '2cff']]) {
                    let old = cloneDeep(v)
                    for (let name of ['insert', 'insertBulk', 'save']) {
                        let id = newId()
                        await w[name]([{ id, sbi: v }], cs)
                        assert.equal(await hexOf('riadd', id, 'sbi'), exp, `${name} ${JSON.stringify(v)}`)
                        assert.equal((await w.save({ id, sbi: v }, cs))[0].nModified, 0, name)
                        assert.equal((await w.save({ id, sbi: [9, 9] }, cs))[0].nModified, 1, name)
                        assert.equal(await hexOf('riadd', id, 'sbi'), '0909', name)
                    }
                    assert.deepEqual(v, old)
                }
                assert.deepEqual(errs(), [])
            })

            if (!isSqlite) {
                it('BLOB以外之二進位欄之字串與陣列: insertBulk與insert之結果相同, 存入相同之位元組或皆整批reject而不寫入', async function() {
                    let { w, cs } = ws.riadd
                    for (let [col, v, exp] of [
                        ['sbi', 'abc', '616263'], ['sbi', '中文', 'e4b8ade69687'], ['sbi', '', ''], ['sbi', [1, 2, 255], '0102ff'], ['sbi', [], ''], ['sbi', 5, undefined], ['sbi', new Date(0), undefined], ['sbi', { a: 1 }, undefined],
                        ...['rvb', 'rbl'].flatMap((k) => [[k, 'abc', undefined], [k, '', undefined], [k, [1, 2, 255], undefined], [k, [], undefined]]),
                    ]) {
                        for (let name of ['insert', 'insertBulk']) {
                            let id = newId()
                            let r = await settle(w[name]([{ id, [col]: v }], cs))
                            assert.equal(r.err === undefined, exp !== undefined, `${name} ${col} ${JSON.stringify(v)}: ${r.err}`)
                            assert.equal((await rowOf('riadd', id))?.[col]?.toString('hex'), exp, `${name} ${col} ${JSON.stringify(v)}`)
                        }
                    }
                })
            }

        })


        describe('文字、數值、日期、布林欄不可存入位元組值(R39-4)', function() {

            let msgOf = (k, col) => `invalid data: bytes can not be stored at [data[${k}].${col}]`
            let u8 = (s) => new Uint8Array(Buffer.from(s))

            //VALUES, 各種位元組值; 內容取自可解讀為日期或數字之文字, 令其不因內容不合而被他處拒絕
            let VALUES = {
                'Buffer(日期文字)': () => Buffer.from('2024-01-02'),
                'Buffer(數字文字)': () => Buffer.from('12'),
                'Buffer(長度0)': () => Buffer.alloc(0),
                'Buffer(單一位元組2)': () => Buffer.from([2]), //sequelize於布林欄將單一位元組換為數字
                'Uint8Array [1,2,3]': () => new Uint8Array([1, 2, 3]),
                'Float64Array': () => new Float64Array([1.5]),
                'DataView': () => new DataView(u8('2024').buffer),
                'ArrayBuffer': () => u8('2024').buffer,
                'SharedArrayBuffer': () => new SharedArrayBuffer(2),
            }

            //COLS, [model, 欄]
            let COLS = [
                ...['str', 'chr', 'txt', 'int', 'big', 'flo', 'rea', 'dec', 'boo', 'dat', 'dao', 'tim', 'uui'].map((col) => ['rityp', col]),
                ...['enu', 'uv4', 'sma', 'dou', 'nch', 'mny', 'sdt', ...(isSqlite ? ['cit'] : [])].map((col) => ['riadd', col]),
            ]

            for (let [cl, col] of COLS) {

                it(`${cl}.${col}: insert、insertBulk整批reject而未寫入任何一筆, error事件恰一次; save該筆ok為0, 該列不變, 同批其他筆照常; 不回顯值, 呼叫端之值不變`, async function() {
                    let { w, cs } = ws[cl]
                    let b = newId()
                    await w.insert({ id: b }, cs)
                    let r0 = await rowOf(cl, b)
                    for (let [what, mkValue] of Object.entries(VALUES)) {
                        let v = mkValue()
                        let n0 = await count(cl)
                        for (let name of ['insert', 'insertBulk']) {
                            evs = []
                            assert.deepEqual(await settle(w[name]([{ id: newId() }, { id: newId(), [col]: v }], cs)), { err: msgOf(1, col) }, `${name} ${what}`)
                            assert.deepEqual(evs, [{ ev: 'error', mode: name, err: msgOf(1, col) }], `${name} ${what}`)
                        }
                        assert.equal(await count(cl), n0, what)
                        evs = []
                        let rs = await w.save([{ id: newId() }, { id: b, [col]: v }, { id: newId(), [col]: v }, { id: newId() }], cs)
                        let bad = (k) => ({ n: 1, nInserted: 0, nModified: 0, ok: 0, err: msgOf(k, col) })
                        let good = { n: 1, nInserted: 1, nModified: 0, ok: 1 }
                        assert.deepEqual(rs, [good, bad(1), bad(2), good], what)
                        assert.deepEqual(errs(), [msgOf(1, col), msgOf(2, col)], what)
                        assert.equal(await count(cl), n0 + 2, what)
                        assert.deepEqual(v, mkValue(), what)
                    }
                    assert.deepEqual(await rowOf(cl, b), r0)
                })

            }

            it('布林欄收到長度1而內容為0或1之Buffer: sequelize先換為布林(mysql之BIT(1)讀回即為此), 照常存入', async function() {
                let { w, cs } = ws.rityp
                for (let name of ['insert', 'insertBulk', 'save']) {
                    let id = newId()
                    await w[name]([{ id, boo: Buffer.from([1]) }, { id: `${id}b`, boo: Buffer.from([0]) }], cs)
                    assert.deepEqual([Boolean((await rowOf('rityp', id)).boo), Boolean((await rowOf('rityp', `${id}b`)).boo)], [true, false], name)
                }
                assert.deepEqual(errs(), [])
            })

            it('不存入位元組值者不拒絕: setter轉為字串者、VIRTUAL欄、非model之鍵', async function() {
                for (let name of ['insert', 'insertBulk', 'save']) {
                    let id = newId()
                    await ws.riset.w[name]([{ id, up: Buffer.from('ab') }], ws.riset.cs)
                    assert.equal((await rowOf('riset', id)).up, 'AB', name)
                    await ws.ribin.w[name]([{ id, vir: Buffer.from('ab'), zz: Buffer.from('ab'), str: 'a' }], ws.ribin.cs)
                    assert.equal((await rowOf('ribin', id)).str, 'a', name)
                }
                let id = newId()
                await ws.riset.w.insert({ id, up: 'x' }, ws.riset.cs)
                assert.equal((await ws.riset.w.save({ id, up: Buffer.from('ab') }, ws.riset.cs))[0].nModified, 1)
                assert.equal((await rowOf('riset', id)).up, 'AB')
                assert.deepEqual(errs(), [])
            })

            it('setter設入位元組值者以實際存入之欄拒絕: 原樣設入者、setterMethods、由非位元組值取出而設他欄者', async function() {
                let { w, cs } = ws.ribin
                let b = newId()
                await w.insert({ id: b, str: 'old' }, cs)
                let r0 = await rowOf('ribin', b)
                for (let [cols, col] of [
                    [{ fnm: Buffer.from('ab') }, 'fnm'],
                    [{ fnm: new Uint8Array([1]) }, 'fnm'],
                    [{ siz: Buffer.from('ab') }, 'siz'],
                    [{ vfi: { name: Buffer.from('ab') } }, 'str'],
                    [{ vfi: { name: new Uint8Array([1]) } }, 'str'],
                ]) {
                    let n0 = await count('ribin')
                    for (let name of ['insert', 'insertBulk']) {
                        assert.deepEqual(await settle(w[name]([{ id: newId() }, { id: newId(), ...cols }], cs)), { err: msgOf(1, col) }, name)
                    }
                    let rs = await w.save([{ id: b, ...cols }, { id: newId(), ...cols }, { id: newId() }], cs)
                    assert.deepEqual(rs.map((v) => [v.ok, v.err]), [[0, msgOf(0, col)], [0, msgOf(1, col)], [1, undefined]])
                    assert.equal(await count('ribin'), n0 + 1)
                }
                assert.deepEqual(await rowOf('ribin', b), r0)
            })

            //HOOKS, 可改寫存入值之hook: [hook, 改寫一欄之作法, 執行該hook之寫入]
            let setIns = (col, fn) => (ins) => ins.set(col, fn(ins.getDataValue(col)))
            let HOOKS = [
                ['beforeValidate', setIns, ['insert', 'save新增', 'save更新']],
                ['afterValidate', setIns, ['insert', 'save新增', 'save更新']],
                ['beforeCreate', setIns, ['insert', 'save新增']],
                ['beforeSave', setIns, ['insert', 'save新增']],
                ['beforeBulkCreate', (col, fn) => (rows) => rows.forEach(setIns(col, fn)), ['insertBulk']],
                ['beforeBulkUpdate', (col, fn) => (options) => {
                    options.attributes[col] = fn(options.attributes[col])
                }, ['save更新']],
            ]
            let runWay = async (way, id, cols, cs) => {
                let { w } = ws.ribin
                if (way === 'save更新') {
                    await w.insert({ id, num: 1 }, cs)
                }
                return settle(w[way.replace(/[^a-zA-Z]/g, '')]([{ id: `${id}x` }, { id, ...cols }], cs))
            }

            for (let [hook, mkHook, ways] of HOOKS) {

                it(`${hook}將Buffer轉為字串者照常存入, 將字串改為位元組值或Blob者拒絕; ${ways.join('、')}`, async function() {
                    let { cs, md } = ws.ribin
                    for (let way of ways) {
                        let id = newId()
                        let r = await withHook(md, hook, mkHook('str', (v) => (v ? v.toString() : v)), () => runWay(way, id, { str: Buffer.from('ab') }, cs))
                        assert.equal(r.err, undefined, way)
                        assert.equal((await rowOf('ribin', id)).str, 'ab', way)
                        for (let [mkValue, msg] of [[() => Buffer.from('ab'), msgOf(1, 'str')], [() => new Uint8Array([1, 2]), msgOf(1, 'str')], [() => new Blob(['ab']), 'invalid data: a Blob can not be stored at [data[1].str]']]) {
                            let id2 = newId()
                            let r2 = await withHook(md, hook, mkHook('str', (v) => (v ? mkValue() : v)), () => runWay(way, id2, { str: 'a' }, cs))
                            assert.equal(way.startsWith('save') ? r2.v[1].err : r2.err, msg, way)
                            assert.equal((await rowOf('ribin', id2))?.str, way === 'save更新' ? null : undefined, way) //更新者該列原有而該欄仍為NULL, 新增者沒有該列
                            assert.equal(await rowOf('ribin', `${id2}x`) === null, !way.startsWith('save'), way)
                        }
                    }
                })

            }

            it('hook登記於sequelize實例者亦同; 有hook之model收到Buffer以外之位元組值者訊息相同; 日期欄不因有hook而放行', async function() {
                let { cs, md } = ws.ribin
                await withHook(md.sequelize, 'beforeCreate', setIns('str', (v) => (v ? v.toString() : v)), async () => {
                    let id = newId()
                    assert.equal((await runWay('insert', id, { str: Buffer.from('ab') }, cs)).err, undefined)
                    assert.equal((await rowOf('ribin', id)).str, 'ab')
                    for (let way of ['insert', 'save新增', 'save更新', 'insertBulk']) {
                        for (let [col, v] of [['str', new Uint8Array([1, 2])], ['num', new Uint8Array([1, 2])], ['dat', new Uint8Array([1, 2, 3])], ['dao', new Uint8Array([1, 2, 3])]]) {
                            let r = await runWay(way, newId(), { [col]: v }, cs)
                            assert.equal(way.startsWith('save') ? r.v[1].err : r.err, msgOf(1, col), `${way} ${col}`)
                        }
                    }
                })
            })

            it('hook改變insertBulk各列之次序者, 訊息所指仍為輸入之索引', async function() {
                let { w, cs, md } = ws.ribin
                let r = await withHook(md, 'beforeBulkCreate', (rows) => rows.reverse(), () => settle(w.insertBulk([{ id: newId(), num: Buffer.from('1') }, { id: newId() }, { id: newId() }], cs)))
                assert.deepEqual(r, { err: msgOf(0, 'num') })
            })

            it('使用端之驗證規則不合格者以其自身之訊息交出', async function() {
                let { cs, md } = ws.ribin
                let bad = () => {
                    throw new Error('name is bad')
                }
                await withHook(md, 'beforeValidate', bad, async () => {
                    assert.deepEqual(await runWay('insert', newId(), { str: 'a' }, cs), { err: 'name is bad' })
                })
                assert.deepEqual(await runWay('insert', newId(), { str: { a: 1 } }, cs), { err: 'string violation: str cannot be an array or an object' })
            })

            it('用option.transaction者: 本次呼叫未寫入任何一筆, 交易仍可用', async function() {
                let { w, cs } = ws.ribin
                let [a, b, c] = [newId(), newId(), newId()]
                let t = await w.genTransaction()
                let rs = []
                try {
                    await w.insert({ id: a }, { ...cs, transaction: t })
                    for (let name of ['insert', 'insertBulk']) {
                        for (let cols of [{ str: Buffer.from('ab') }, { vfi: { name: Buffer.from('ab') } }]) {
                            rs.push(await settle(w[name]([{ id: b }, { id: c, ...cols }], { ...cs, transaction: t })))
                        }
                    }
                }
                finally {
                    await t.commit() //先結束交易再斷言, 令本案失敗時不鎖住其後各案
                }
                assert.deepEqual(rs, Array(4).fill({ err: msgOf(1, 'str') }))
                assert.deepEqual([(await rowOf('ribin', a)) !== null, await rowOf('ribin', b), await rowOf('ribin', c)], [true, null, null])
            })

            it('布林欄之其他單一位元組: 於有setter、有hook之model亦拒絕而不存成數字', async function() {
                let { w, cs, md } = ws.rinot
                for (let hooks of [false, true]) {
                    for (let name of ['insert', 'insertBulk', 'save']) {
                        let run = () => settle(w[name]([{ id: newId(), boo: Buffer.from([2]) }], cs))
                        let r = hooks ? await withHook(md, 'beforeCreate', () => {}, run) : await run()
                        assert.equal(name === 'save' ? r.v[0].err : r.err, msgOf(0, 'boo'), name)
                    }
                }
            })

            it('使用端自行以model寫入者不受本規則限制', async function() {
                let { md } = ws.ribin
                let id = newId()
                await md.create({ id, str: Buffer.from('ab') })
                await md.bulkCreate([{ id: `${id}b`, str: Buffer.from('ab') }])
                await md.update({ str: Buffer.from('cd') }, { where: { id } })
                assert.ok((await rowOf('ribin', id)).str !== null && (await rowOf('ribin', `${id}b`)).str !== null)
            })

        })


        describe('判定不改變有效輸入之處置(R39-5)', function() {

            let msgOf = (k, col) => `invalid data: bytes can not be stored at [data[${k}].${col}]`

            //RUNS, 各寫入方式: [函數, 是否先有該列, 是否先存同值, 比對內容與更新各建立一次實例之次數, 應執行之hook]
            let RUNS = {
                'insert': ['insert', null, 1, ['beforeCreate', 'beforeValidate']],
                'insertBulk': ['insertBulk', null, 1, ['beforeBulkCreate']],
                'save新增': ['save', null, 1, ['beforeCreate', 'beforeValidate']],
                'save更新': ['save', { num: 9 }, 2, ['beforeBulkUpdate', 'beforeValidate']],
                'save同值': ['save', 'same', 1, []],
            }

            //[說明, 各欄之值, 應存之內容]
            for (let [what, mkCols, exp] of [
                ['有setter之文字欄給Buffer', () => ({ str: Buffer.from('ab') }), { str: 'ab' }],
                ['有setter之BLOB欄給Buffer', () => ({ blo: Buffer.from([1, 2]) }), { blo: '0102' }],
                ['他欄給Buffer', () => ({ str: 'x', pbl: Buffer.from([1, 2]) }), { str: 'x', pbl: '0102' }],
                ['布林欄給單一位元組1之Buffer', () => ({ str: 'x', boo: Buffer.from([1]) }), { str: 'x', boo: true }],
                ['沒有位元組值', () => ({ str: 'x' }), { str: 'x' }],
                ['有setter之BLOB欄給Uint8Array', () => ({ blo: new Uint8Array([1, 2]) }), { blo: '0102' }],
                ['有setter之BLOB欄給ArrayBuffer', () => ({ blo: new Uint8Array([1, 2]).buffer }), { blo: '0102' }],
                ['有setter之BLOB欄給DataView, 他欄給Uint8Array', () => ({ blo: new DataView(new Uint8Array([1, 2]).buffer), pbl: new Uint8Array([3]) }), { blo: '0102', pbl: '03' }],
            ]) {

                it(`${what}: setter與hook之執行次數同1.1.105, setter各次所收皆為所給之種類`, async function() {
                    let { w, cs, md } = ws.rinot
                    for (let [way, [name, first, nSet, hooks]] of Object.entries(RUNS)) {
                        let id = newId()
                        if (first !== null) {
                            await w.insert({ id, ...(first === 'same' ? mkCols() : first) }, cs)
                        }
                        let runs = []
                        let ALL = ['beforeValidate', 'beforeCreate', 'beforeBulkCreate', 'beforeBulkUpdate']
                        for (let withHooks of [false, true]) {
                            let id2 = withHooks && first === null ? newId() : id
                            if (withHooks) {
                                ALL.forEach((h) => md.addHook(h, 'rowinputCount', () => {
                                    runs.push(h)
                                }))
                                if (first !== null && first !== 'same') {
                                    await md.sequelize.query(`UPDATE rinot SET str = NULL, blo = NULL, pbl = NULL, boo = NULL WHERE id = '${id}'`)
                                }
                            }
                            globalThis.__rowinputSets = []
                            try {
                                await w[name]([{ id: id2, ...mkCols() }], cs)
                            }
                            finally {
                                ALL.forEach((h) => md.removeHook(h, 'rowinputCount'))
                            }
                            let key = 'str' in mkCols() ? 'str' : 'blo'
                            let kindOf = (v) => v.constructor.name
                            assert.deepEqual(globalThis.__rowinputSets.map(([k, v]) => [k, kindOf(v)]), Array(nSet).fill([key, kindOf(mkCols()[key])]), `${way} ${withHooks}`)
                            let r = await rowOf('rinot', id2)
                            assert.deepEqual({
                                ...(r.str === null ? {} : { str: r.str }),
                                ...(r.blo === null ? {} : { blo: r.blo.toString('hex') }),
                                ...(r.pbl === null ? {} : { pbl: r.pbl.toString('hex') }),
                                ...(r.boo === null ? {} : { boo: Boolean(r.boo) }),
                            }, exp, way)
                        }
                        assert.deepEqual(runs.sort(), hooks, way)
                    }
                    assert.deepEqual(errs(), [])
                })

            }

            it('STRING.BINARY、CHAR.BINARY欄有setter者: 給Buffer以外之位元組值者先以所給之值、再以Buffer執行, 存入所指之位元組; 給Buffer者不多執行', async function() {
                let { w, cs } = ws.risbi
                for (let [way, [name, first, nSet]] of Object.entries(RUNS)) {
                    for (let col of ['sbi', 'cbi']) {
                        for (let mkValue of [() => new Uint8Array([1, 2, 3, 4]), () => new Uint8Array([1, 2, 3, 4]).buffer, () => Buffer.from([1, 2, 3, 4])]) {
                            let id = newId()
                            if (first !== null) {
                                await w.insert({ id, ...(first === 'same' ? { [col]: mkValue() } : {}) }, cs)
                            }
                            globalThis.__rowinputSets = []
                            let r = await w[name]([{ id, [col]: mkValue() }], cs)
                            if (way === 'save同值') {
                                assert.equal(r[0].nModified, 0)
                            }
                            let kind = mkValue().constructor.name
                            assert.deepEqual(globalThis.__rowinputSets.map(([k, v]) => [k, v.constructor.name]), [...(kind === 'Buffer' ? [] : [[col, kind]]), ...Array(nSet).fill([col, 'Buffer'])], `${way} ${col} ${kind}`)
                            assert.equal((await rowOf('risbi', id))[col].toString('hex'), '01020304', `${way} ${col} ${kind}`)
                        }
                    }
                }
            })

            it('未給之欄, 其預設值為位元組值者: save更新他欄照常寫入, 該欄保留現值; 新增時會存入該欄故拒絕', async function() {
                let { w, cs } = ws.rinot
                let id = newId()
                await w.insert({ id, num: 1, note: 'keep' }, cs)
                globalThis.__rowinputNote = Buffer.from('ab')
                try {
                    for (let [cols, exp] of [[{ num: 2 }, [2, null]], [{ pbl: new Uint8Array([1]) }, [2, '01']], [{ pbl: Buffer.from([2]) }, [2, '02']]]) {
                        for (let nModified of [1, 0]) {
                            assert.deepEqual(await w.save({ id, ...cols }, cs), [{ n: 1, nInserted: 0, nModified, ok: 1 }])
                        }
                        let r = await rowOf('rinot', id)
                        assert.deepEqual([r.num, r.pbl === null ? null : r.pbl.toString('hex'), r.note], [...exp, 'keep'])
                    }
                    for (let name of ['insert', 'insertBulk', 'save']) {
                        let id2 = newId()
                        let r = await settle(w[name]([{ id: id2, num: 1 }], cs))
                        assert.equal(name === 'save' ? r.v[0].err : r.err, msgOf(0, 'note'), name)
                        assert.equal(await rowOf('rinot', id2), null)
                    }
                }
                finally {
                    globalThis.__rowinputNote = null
                }
            })

            it('現值已為位元組值之文字欄(以前之版本所存), save給相同之位元組值者仍為該筆失敗', async function() {
                let { w, cs, md } = ws.rirow
                let id = newId()
                await w.insert({ id, name: 'a', n: 12 }, cs)
                if (isSqlite) {
                    await md.sequelize.query(`UPDATE rirow SET name = X'6162' WHERE id = '${id}'`)
                }
                await withHook(md, 'beforeBulkUpdate', () => {}, async () => {
                    for (let cols of [{ name: Buffer.from('ab') }, { n: Buffer.from('12') }]) {
                        let col = Object.keys(cols)[0]
                        assert.deepEqual(await w.save({ id, ...cols }, cs), [{ n: 1, nInserted: 0, nModified: 0, ok: 0, err: msgOf(0, col) }])
                    }
                })
            })

            it('hook將所得之選項轉交而寫入他model: 該寫入照sequelize原行為; 本次呼叫之資料仍判定', async function() {
                let { w, cs, md } = ws.ribin
                let other = md.sequelize.define('riother', { id: { type: md.rawAttributes.id.type, primaryKey: true }, name: md.rawAttributes.str.type }, { tableName: 'rirow', timestamps: false })
                let ids = []
                let row = () => {
                    let id = newId()
                    ids.push(id)
                    return { id, name: Buffer.from('ab') }
                }
                let opt = (options) => ({ ...options, fields: undefined })
                await withHook(md, 'beforeCreate', (ins, options) => other.create(row(), opt(options)), async () => {
                    await w.insert({ id: newId(), str: 'a' }, cs)
                    await w.save({ id: newId(), str: 'a' }, cs)
                    assert.deepEqual(await settle(w.insert({ id: newId(), str: Buffer.from('a') }, cs)), { err: msgOf(0, 'str') }, '對照')
                })
                await withHook(md, 'beforeBulkCreate', (rows, options) => other.bulkCreate([row()], opt(options)), () => w.insertBulk([{ id: newId(), str: 'a' }], cs))
                let id = newId()
                await w.insert({ id, str: 'a' }, cs)
                await other.create({ id })
                await withHook(md, 'beforeBulkUpdate', (options) => other.update({ name: Buffer.from('ab') }, { ...opt(options), where: { id } }), () => w.save({ id, str: 'b' }, cs))
                assert.equal((await rowOf('ribin', id)).str, 'b')
                for (let x of [ids[0], ids[1], ids[3], id]) {
                    assert.notEqual((await other.findOne({ where: { id: x }, raw: true }))?.name ?? null, null, x)
                }
                assert.deepEqual(errs(), [msgOf(0, 'str')])
            })

            it('hook寫入他model而該model之驗證以位元組值拒絕者, 照其原錯誤交出; 寫入同一model者依本規則判定', async function() {
                let { w, cs, md } = ws.ribin
                let other = md.sequelize.define('riother2', { id: { type: md.rawAttributes.id.type, primaryKey: true }, str: md.rawAttributes.str.type }, { tableName: 'rirow', timestamps: false })
                await withHook(md, 'beforeCreate', (ins, options) => other.create({ id: newId(), str: new Uint8Array([1]) }, { ...options, fields: undefined }), async () => {
                    assert.deepEqual(await settle(w.insert({ id: newId(), str: 'a' }, cs)), { err: 'string violation: str cannot be an array or an object' })
                })
                for (let v of [Buffer.from('ab'), new Uint8Array([1])]) {
                    await withHook(md, 'beforeCreate', (ins, options) => md.create({ id: newId(), str: v }, { ...options, fields: undefined, hooks: false }), async () => {
                        assert.deepEqual(await settle(w.insert([{ id: newId() }], cs)), { err: msgOf(0, 'str') })
                    })
                }
            })

        })


        describe('insertBulk之訊息所指之列與欄(R39-6)', function() {

            let msgOf = (k, col) => `invalid data: bytes can not be stored at [data[${k}].${col}]`
            let bulk = (hook, rows) => {
                let { w, cs, md } = ws.ribin
                return withHook(md, 'beforeBulkCreate', hook, async () => {
                    let n0 = await count('ribin')
                    let r = await settle(w.insertBulk(rows, cs))
                    assert.equal(await count('ribin'), n0)
                    return r.err
                })
            }
            let toValidate = (rows, options) => {
                options.validate = true
            }

            //setId, 改變實例之主鍵; sequelize之set對已有值之主鍵不作用而無訊息, 須用setDataValue
            let setId = (row, id) => {
                row.setDataValue('id', id)
                assert.equal(row.get('id'), id)
            }

            it('由beforeBulkCreate開啟驗證: 各列之驗證錯誤併為一個聚合錯誤者, 取索引最小之列', async function() {
                let u = () => new Uint8Array([1])
                assert.equal(await bulk(toValidate, [{ id: newId() }, { id: newId(), str: u() }]), msgOf(1, 'str'))
                assert.equal(await bulk(toValidate, [{ id: newId(), str: { a: 1 } }, { id: newId(), str: 'a', fnm: u() }, { id: newId(), str: u() }]), msgOf(1, 'fnm'))
                assert.equal(await bulk((rows, options) => {
                    toValidate(rows, options)
                    rows.reverse()
                }, [{ id: newId() }, { id: newId(), str: u() }, { id: newId(), fnm: u() }]), msgOf(1, 'str'))
                let id = newId()
                assert.equal(await bulk(toValidate, [{ id }, { id, str: u() }]), msgOf(1, 'str'), '同批主鍵重複')
                assert.equal(await bulk((rows, options) => {
                    toValidate(rows, options)
                    rows[1].set('str', u())
                }, [{ id: newId() }, { id: newId() }]), msgOf(1, 'str'), 'hook所設之值')
                assert.equal(await bulk((rows, options) => {
                    toValidate(rows, options)
                    setId(rows[1], newId())
                    rows[1].set('str', u())
                }, [{ id: newId() }, { id: newId() }]), msgOf(0, 'str'), 'hook所設之值且另改主鍵: 聚合錯誤不帶位置, 無從得知該列者以0表示')
                assert.equal(await bulk((rows, options) => {
                    options.individualHooks = true
                }, [{ id: newId() }, { id: newId(), str: u() }]), msgOf(1, 'str'), '逐列寫入者')
                assert.equal(await bulk((rows, options) => {
                    options.individualHooks = true
                }, [{ id: newId() }, { id: newId(), num: Buffer.from('1') }]), msgOf(1, 'num'), '逐列寫入者')
            })

            it('由beforeBulkCreate開啟驗證而沒有位元組值者: 錯誤與修前相同, 不換為本規則之訊息', async function() {
                assert.ok(!(await bulk(toValidate, [{ id: newId(), str: { a: 1 } }])).includes('bytes can not be stored'))
            })

            it('同批主鍵重複者', async function() {
                let id = newId()
                assert.equal(await bulk(() => {}, [{ id, num: 1 }, { id, num: Buffer.from('1') }]), msgOf(1, 'num'))
                assert.equal(await bulk((rows) => rows[2].set('num', Buffer.from('1')), [{ id }, { id: newId() }, { id }]), msgOf(2, 'num'), 'hook所設之值')
                assert.equal(await bulk((rows) => rows.reverse(), [{ id, num: 1 }, { id, num: Buffer.from('1') }]), msgOf(1, 'num'), '另改變次序')
            })

            it('hook改變主鍵或次序者: 為所給之值者指該列; 為hook所設之值者先看同一位置, 主鍵不符才以主鍵查找, 查無者用該位置', async function() {
                let ids = [newId(), newId(), newId()]
                let rows = () => ids.map((id) => ({ id }))
                let bad = () => Buffer.from('1')
                let rowsWith = (k) => rows().map((v, i) => (i === k ? { ...v, num: bad() } : v))
                assert.equal(await bulk((rs) => rs.forEach((r) => setId(r, `${r.id}x`)), rowsWith(1)), msgOf(1, 'num'), '全部改為新主鍵')
                assert.equal(await bulk((rs) => setId(rs[1], ids[2]), rowsWith(1)), msgOf(1, 'num'), '改為他列之主鍵')
                assert.equal(await bulk((rs) => {
                    rs.reverse()
                    rs[2].set('num', bad())
                }, rows()), msgOf(0, 'num'), 'hook所設之值, 次序改變')
                assert.equal(await bulk((rs) => {
                    setId(rs[1], `${ids[1]}x`)
                    rs[1].set('num', bad())
                }, rows()), msgOf(1, 'num'), 'hook所設之值, 主鍵改為輸入所無者')
            })

        })


        describe('呼叫後與事件途中之改動不影響存入之內容(R39-7)', function() {

            let HEX = '01020304'
            let mkBuf = () => Buffer.from(HEX, 'hex')
            let hexOf = async (cl, id, col) => (await rowOf(cl, id))[col].toString('hex')

            //withListener, 令listener為該事件唯一之訂閱函數(不給則無訂閱函數)後執行fn, 結束後復原
            let withListener = async (w, ev, listener, fn) => {
                let olds = w.listeners(ev)
                w.removeAllListeners(ev)
                if (listener) {
                    w.on(ev, listener)
                }
                try {
                    return await fn()
                }
                finally {
                    w.removeAllListeners(ev)
                    olds.forEach((f) => w.on(ev, f))
                }
            }

            it('呼叫後立即將所給之Buffer、型別陣列、SharedArrayBuffer清零: 存入呼叫當下之內容', async function() {
                let { w, cs } = ws.ribin
                let sab = new SharedArrayBuffer(4)
                for (let mkValue of [mkBuf, () => new Uint8Array(mkBuf()), () => new BigInt64Array(new Uint8Array([1, 2, 3, 4, 0, 0, 0, 0]).buffer), () => {
                    new Uint8Array(sab).set(mkBuf())
                    return sab
                }]) {
                    for (let name of ['insert', 'insertBulk', 'save']) {
                        let [id, v] = [newId(), mkValue()]
                        let pm = w[name]([{ id, blo: v }], cs)
                        new Uint8Array(v.buffer ?? v, v.byteOffset ?? 0, v.byteLength).fill(0)
                        await pm
                        assert.equal((await hexOf('ribin', id, 'blo')).slice(0, 8), HEX, `${name} ${Object.prototype.toString.call(v)}`)
                    }
                }
            })

            //Tag, cloneDeep不複製而原樣交回之列: 函數內所用者即呼叫端之物件
            class Tag {

                constructor(cols) {
                    Object.assign(this, cols)
                }

                get [Symbol.toStringTag]() {
                    return 'Tag'
                }

            }

            for (let [what, mkRow] of [['一般物件', (cols) => cols], ['cloneDeep不複製之列', (cols) => new Tag(cols)]]) {

                it(`${what}: save之逐筆error事件、insert事件之訂閱函數改動所得之數據, 不影響同批其後各筆、最後之change事件與呼叫端之物件`, async function() {
                    let { w, cs } = ws.ribin
                    for (let bad of [{ str: Buffer.from('a') }, { dat: Buffer.from('a') }]) { //前者於寫入時判定, 後者於寫入前判定
                        let b = mkBuf()
                        let ids = [newId(), newId(), newId()]
                        let rows = [mkRow({ id: ids[0], blo: b, ...bad }), mkRow({ id: ids[1], blo: b }), mkRow({ id: ids[2], blo: b })]
                        let got = []
                        let last = null
                        let spoil = (mode, data, x) => {
                            got.push([mode, data.map((v) => [v.id, v.blo.toString('hex')]), ...(data.length === 1 ? [x] : [])])
                            if (data.length === 1) {
                                data[0].blo.fill(0)
                                data[0].num = 7
                                data[0].id = 'x'
                            }
                            else {
                                last = data
                            }
                        }
                        let r = await withListener(w, 'error', spoil, () => withListener(w, 'change', spoil, () => w.save(rows, cs)))
                        assert.deepEqual(r.map((v) => [v.ok, v.nInserted]), [[0, 0], [1, 1], [1, 1]])
                        let msg = `invalid data: bytes can not be stored at [data[0].${Object.keys(bad)[0]}]`
                        let ins = { n: 1, nInserted: 1, nModified: 0, ok: 1 }
                        assert.equal(r[0].err, msg)
                        assert.deepEqual(got, [['save', [[ids[0], HEX]], msg], ['insert', [[ids[1], HEX]], ins], ['insert', [[ids[2], HEX]], ins], ['save', ids.map((id) => [id, HEX])]])
                        assert.deepEqual(last.map((v) => v.num), [undefined, undefined, undefined])
                        assert.deepEqual([await hexOf('ribin', ids[1], 'blo'), await hexOf('ribin', ids[2], 'blo')], [HEX, HEX])
                        assert.deepEqual([b.toString('hex'), rows.map((v) => v.id)], [HEX, ids])
                    }
                })

            }

            it('訂閱函數所得之數據為複本而內容相同: 含巢狀值; 列之自有存取器於呼叫當下讀取一次而成為資料, 其後拋錯不影響事件與結果', async function() {
                let { w, cs } = ws.ribin
                let isBad = false
                let row = new Tag({ id: newId(), dat: Buffer.from('a') })
                let id = row.id
                Object.defineProperty(row, 'zz', {
                    get() {
                        if (isBad) {
                            throw new Error('zz threw')
                        }
                        return 1
                    },
                    enumerable: true,
                })
                let got = []
                let r = await withListener(w, 'error', (mode, data) => {
                    got.push(data)
                    isBad = true
                }, () => w.save([{ id: 'a', dat: Buffer.from('a'), zz: { a: [1, { b: 2 }] } }, row], cs))
                assert.deepEqual(r.map((v) => v.ok), [0, 0])
                assert.deepEqual(got.map(([v]) => ({ ...v })), [{ id: 'a', dat: Buffer.from('a'), zz: { a: [1, { b: 2 }] } }, { id, dat: Buffer.from('a'), zz: 1 }])
            })

            it('列之自有存取器恰讀取一次, 不論有無訂閱函數(R44)', async function() {
                let { w, cs } = ws.ribin
                let ns = []
                for (let listener of [() => {}, null]) {
                    let n = 0
                    let row = new Tag({ id: newId(), num: 1 })
                    Object.defineProperty(row, 'zz', {
                        get() {
                            return ++n
                        },
                        enumerable: true,
                    })
                    let r = await withListener(w, 'change', listener, () => w.save([row], cs))
                    assert.deepEqual(r.map((v) => v.nInserted), [1])
                    ns.push(n)
                }
                assert.deepEqual(ns, [1, 1])
            })

            it('del之逐筆error事件之訂閱函數改動所得之數據, 不影響最後之change事件', async function() {
                let { w, cs, md } = ws.riint
                let id = ++nId
                let mkRows = () => [{ id: 'a\ud800', o: { b: mkBuf() } }, { id: '', o: { b: mkBuf() } }, { id: '012', o: { b: mkBuf() } }, { id, o: { b: mkBuf() } }]
                let got = []
                let last = null
                let r = await withListener(w, 'error', (mode, data, err) => {
                    got.push([mode, data.map((v) => [v.id, v.o.b.toString('hex')]), err])
                    data[0].o.b.fill(0)
                    data[0].id = id
                    data[0].x = 1
                }, () => withListener(w, 'change', (mode, data) => {
                    last = data
                }, () => withHook(md, 'beforeBulkDestroy', () => {
                    throw new Error('destroy threw')
                }, () => w.del(mkRows(), cs))))
                assert.deepEqual(r.map((v) => v.ok), [0, 0, 0, 0])
                assert.equal(r[3].err, 'destroy threw')
                assert.deepEqual(got, mkRows().map((v, i) => ['del', [[v.id, HEX]], r[i].err]))
                assert.equal(new Set(r.map((v) => v.err)).size, 4, '各筆原因相異')
                assert.deepEqual(last, mkRows())
            })

        })


        describe('Blob不可寫入(R39-2)', function() {

            let VALUES = { Blob: () => new Blob(['secret']), File: () => new File(['secret'], 'secret.txt') }
            let msgOf = (k, col) => `invalid data: a Blob can not be stored at [data[${k}].${col}]`

            for (let [what, mkValue] of Object.entries(VALUES)) {

                //[所給之鍵, 訊息所指之欄]; raw為setterMethods所定而設blo者
                for (let [key, col] of [['blo', 'blo'], ['sbl', 'sbl'], ['raw', 'blo'], ['str', 'str'], ['num', 'num'], ['dat', 'dat'], ['dao', 'dao'], ...(isSqlite ? [['jso', 'jso']] : [])]) {

                    it(`${what}於${key}: insert、insertBulk整批reject, 未寫入, error事件恰一次`, async function() {
                        let { w, cs } = ws.ribin
                        let n0 = await count('ribin')
                        for (let name of ['insert', 'insertBulk']) {
                            evs = []
                            assert.deepEqual(await settle(w[name]([{ id: newId() }, { id: newId(), [key]: mkValue() }], cs)), { err: msgOf(1, col) }, name)
                            assert.deepEqual(evs, [{ ev: 'error', mode: name, err: msgOf(1, col) }], name)
                        }
                        assert.equal(await count('ribin'), n0)
                    })

                    it(`${what}於${key}: save該筆ok為0而附err, 該列不變, 同批其他筆照常`, async function() {
                        let { w, cs } = ws.ribin
                        let [a, b, c] = [newId(), newId(), newId()]
                        await w.insert({ id: b, str: 'old', num: 1 }, cs)
                        let r0 = await rowOf('ribin', b)
                        for (let autoInsert of [true, false]) {
                            evs = []
                            let r = await w.save([{ id: a, str: 'x' }, { id: b, str: 'new', num: 2, [key]: mkValue() }, { id: c, str: 'y' }], { ...cs, autoInsert })
                            assert.deepEqual(r[1], { n: 1, nInserted: 0, nModified: 0, ok: 0, err: msgOf(1, col) })
                            assert.deepEqual([r[0].ok, r[2].ok], [1, 1])
                            assert.deepEqual(errs(), [msgOf(1, col)])
                            assert.deepEqual(await rowOf('ribin', b), r0)
                        }
                        assert.deepEqual([(await rowOf('ribin', a)).str, (await rowOf('ribin', c)).str], ['x', 'y'])
                    })

                }

            }

            it('不存入Blob者不拒絕: VIRTUAL欄、非model之鍵、由setter轉為他值者', async function() {
                let { w, cs } = ws.ribin
                let f = new File(['a'], 'n1.txt')
                for (let name of ['insert', 'insertBulk', 'save']) {
                    let id = newId()
                    let r = await w[name]([{ id, vir: f, vfi: f, zz: f, fnm: f, siz: f }], cs)
                    assert.equal(r.ok ?? r[0].ok, 1, name)
                    let row = await rowOf('ribin', id)
                    assert.deepEqual([row.str, row.fnm, row.siz], ['n1.txt', 'n1.txt', 1], name)
                }
            })

            if (isSqlite) {
                it('JSON欄之Blob自帶toJSON者存其內容', async function() {
                    let { w, cs } = ws.ribin
                    for (let name of ['insert', 'insertBulk', 'save']) {
                        let id = newId()
                        await w[name]([{ id, jso: Object.assign(new Blob(['a']), { toJSON: () => ({ n: 1 }) }) }], cs)
                        assert.deepEqual(JSON.parse((await rowOf('ribin', id)).jso), { n: 1 }, name)
                    }
                })

                it('JSON欄之Blob自帶toJSON而不合該欄之驗證者, 以該驗證之錯誤交出', async function() {
                    //此種Blob可存入, 故其驗證錯誤不得換成「不可存入」
                    let { w, cs, md } = ws.ribin
                    let v = () => Object.assign(new Blob(['a']), { toJSON: () => ({ n: 1 }) })
                    md.prototype.validators.jso = {
                        isFit: () => {
                            throw new Error('not fit')
                        },
                    }
                    try {
                        assert.deepEqual(await settle(w.insert({ id: newId(), jso: v() }, cs)), { err: 'Validation error: not fit' })
                        assert.equal((await w.save({ id: newId(), jso: v() }, cs))[0].err, 'Validation error: not fit')
                    }
                    finally {
                        delete md.prototype.validators.jso
                    }
                })
            }

            for (let col of ['str', 'txt', 'num', 'dec', 'dat', 'dao', 'boo', 'blo', 'sbi', ...(isSqlite ? ['jso'] : [])]) {

                it(`由非Blob之輸入經setter設入${col}之Blob: insert、insertBulk整批reject而未寫入; save之新增與更新該筆ok為0, 該列不變, 同批其他筆照常`, async function() {
                    let { w, cs } = ws.riblb
                    let mk = () => [col, Object.assign(new Blob(['a']), col === 'jso' ? {} : { toJSON: () => 'a' })]
                    let n0 = await count('riblb')
                    for (let name of ['insert', 'insertBulk']) {
                        for (let useNull of [false, true]) { //同批他列之該欄有值與否
                            evs = []
                            assert.deepEqual(await settle(w[name]([{ id: newId(), ...(useNull ? { [col]: null } : {}) }, { id: newId(), mk: mk() }], cs)), { err: msgOf(1, col) }, name)
                            assert.deepEqual(evs, [{ ev: 'error', mode: name, err: msgOf(1, col) }], name)
                        }
                    }
                    assert.equal(await count('riblb'), n0)
                    let [a, b] = [newId(), newId()]
                    await w.insert({ id: b, [col === 'num' ? 'str' : 'num']: 1 }, cs)
                    let r0 = await rowOf('riblb', b)
                    evs = []
                    let rs = await w.save([{ id: a }, { id: b, mk: mk() }, { id: newId(), mk: mk() }], cs)
                    assert.deepEqual(rs.map((v) => [v.ok, v.err]), [[1, undefined], [0, msgOf(1, col)], [0, msgOf(2, col)]])
                    assert.deepEqual(errs(), [msgOf(1, col), msgOf(2, col)])
                    assert.deepEqual(await rowOf('riblb', b), r0)
                    assert.equal(await count('riblb'), n0 + 2)
                })

            }

            it('預設值為Blob者: 新增時拒絕; save更新他欄照常寫入而該欄保留現值', async function() {
                let { w, cs } = ws.riblb
                let id = newId()
                await w.insert({ id, num: 1, blo: Buffer.from([7]) }, cs)
                globalThis.__rowinputNote = new Blob(['a'])
                try {
                    let n0 = await count('riblb')
                    for (let name of ['insert', 'insertBulk', 'save']) {
                        let r = await settle(w[name]([{ id: newId(), num: 1 }], cs))
                        assert.equal(name === 'save' ? r.v[0].err : r.err, msgOf(0, 'blo'), name)
                    }
                    assert.equal(await count('riblb'), n0)
                    assert.deepEqual(await w.save({ id, num: 2 }, cs), [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }])
                }
                finally {
                    globalThis.__rowinputNote = null
                }
                let r = await rowOf('riblb', id)
                assert.deepEqual([r.num, r.blo.toString('hex')], [2, '07'])
            })

            if (isSqlite) {
                it('JSON欄之預設值為Blob者拒絕, 自帶toJSON者存其內容', async function() {
                    let { w, cs } = ws.riblb
                    try {
                        for (let name of ['insert', 'insertBulk', 'save']) {
                            globalThis.__rowinputJson = new Blob(['a'])
                            let r = await settle(w[name]([{ id: newId(), num: 1 }], cs))
                            assert.equal(name === 'save' ? r.v[0].err : r.err, msgOf(0, 'jso'), name)
                            globalThis.__rowinputJson = Object.assign(new Blob(['a']), { toJSON: () => ({ n: 1 }) })
                            let id = newId()
                            await w[name]([{ id, num: 1 }], cs)
                            assert.deepEqual(JSON.parse((await rowOf('riblb', id)).jso), { n: 1 }, name)
                        }
                    }
                    finally {
                        globalThis.__rowinputJson = null
                    }
                })

                it('由setter、hook設入JSON欄之Blob自帶toJSON者存其內容', async function() {
                    let { w, cs, md } = ws.riblb
                    let mkV = () => Object.assign(new Blob(['a']), { toJSON: () => ({ n: 1 }) })
                    for (let [name, hook] of [['insert', 'beforeCreate'], ['insertBulk', 'beforeBulkCreate'], ['save', 'beforeCreate']]) {
                        let [a, b] = [newId(), newId()]
                        await w[name]([{ id: a, mk: ['jso', mkV()] }], cs)
                        await withHook(md, hook, (x) => [].concat(x).forEach((ins) => ins.set('jso', mkV())), () => w[name]([{ id: b }], cs))
                        for (let id of [a, b]) {
                            assert.deepEqual(JSON.parse((await rowOf('riblb', id)).jso), { n: 1 }, name)
                        }
                    }
                    assert.deepEqual(errs(), [])
                })
            }

            it('非JSON欄之Blob自帶toJSON者仍拒絕', async function() {
                let { w, cs } = ws.ribin
                let v = Object.assign(new Blob(['a']), { toJSON: () => 'a' })
                for (let key of ['str', 'blo']) {
                    assert.deepEqual(await settle(w.insertBulk([{ id: newId(), [key]: v }], cs)), { err: msgOf(0, key) })
                }
            })

            it('setter對Blob拋錯者以其錯誤交出', async function() {
                let { w, cs } = ws.riset
                let id = newId()
                let cents = Object.assign(new Blob(['a']), {
                    valueOf: () => {
                        throw new Error('setter threw')
                    },
                })
                let v = { id, body: 'a', cents }
                assert.deepEqual(await settle(w.insert(v, cs)), { err: 'setter threw' })
                assert.equal((await w.save(v, cs))[0].err, 'setter threw')
                assert.equal(await rowOf('riset', id), null)
            })

        })

    })

}
