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
//  R39-1 BLOB欄收到型別陣列、DataView、ArrayBuffer、SharedArrayBuffer者存入其所指之位元組(含byteOffset不為0與長度0), 同值再存為內容相同; 非BLOB欄照原行為, JSON欄內層依JSON序列化
//  R39-2 Blob(含File)不可寫入資料庫之欄: insert與insertBulk整批reject, save該筆ok為0; 經setter轉為他值、VIRTUAL欄與非model之鍵不在此限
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

        before(async function() {
            globalThis.__rowinputSets = []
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
        })

        after(async function() {
            for (let { cs } of Object.values(ws)) {
                await cs.instance.close()
            }
            delete globalThis.__rowinputSets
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

            //mssql之BLOB欄以insert、save給null者由伺服器拒絕(參數型別不符), 不在本規則範圍
            it('字串與數字陣列之處置不變; 其長度0者存為空內容', async function() {
                let { w, cs } = ws.ribin
                for (let [v, exp] of [['abc', '616263'], [[1, 2, 255], '0102ff'], ['', ''], [[], ''], ...(isSqlite ? [[null, null]] : [])]) {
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

            it('非BLOB欄照原行為: 字串欄之新增由sequelize拒絕, 未寫入', async function() {
                let { w, cs } = ws.ribin
                let id = newId()
                assert.deepEqual(await settle(w.insert({ id, str: new Uint8Array([1]) }, cs)), { err: 'string violation: str cannot be an array or an object' })
                assert.equal(await rowOf('ribin', id), null)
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
