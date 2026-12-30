import assert from 'assert/strict'
import vm from 'vm'
import hideAccessors, { findData } from '../src/hideAccessors.mjs'


//src/hideAccessors.mjs之行為(統一規格T15.4). 本檔於w-orm系列各套件逐位元組相同, 改其一須各套件同步
//  T15.4-1 各層物件之繼承存取器, 可列舉者與opt.keys所列者以自有不可列舉之資料屬性遮蔽, 其值為略過存取器後原型鏈上之第一個資料屬性; 自有欄位與原型不變
//  T15.4-2 opt.keysRow所列者只於列遮蔽
//  T15.4-3 原型鏈上有Proxy者, 原型改為本領域同類之原型(陣列、Map、Set、Date、位元組值), 其餘為Object.prototype, 其後之讀取不執行其陷阱
//  T15.4-4 他領域之內建值(陣列與一般物件除外)改為本領域同類之原型, 是否改換可由opt.isForeign決定
//  T15.4-5 opt.origins內者不改動亦不走訪; 原型恰為Date.prototype者不增加屬性


let boom = () => {
    throw new Error('不得執行')
}

//traps, 任一陷阱被執行即拋錯
let traps = new Proxy({}, { get: () => boom })

let KEYS = ['toJSON', 'constructor', Symbol.toStringTag]

let own = (v) => Reflect.ownKeys(v)


describe('unit-hideaccessors', function() {

    describe('遮蔽', function() {

        //PLACES, 該物件於rows內之位置
        let PLACES = {
            '列': (v) => [v],
            '巢狀物件': (v) => [{ o: { p: v } }],
            '陣列之元素': (v) => [{ l: [0, [v]] }],
            'Map之值': (v) => [{ m: new Map([['k', v]]) }],
            'Set之元素': (v) => [{ s: new Set([v]) }],
        }
        for (let [name, put] of Object.entries(PLACES)) {
            it(`${name}: 可列舉者與keys所列者遮蔽為不可列舉之資料屬性, 自有欄位與原型不變`, function() {
                let proto = Object.create(Object.prototype, {
                    flip: { get: boom, enumerable: true },
                    toJSON: { get: boom },
                    [Symbol.toStringTag]: { get: boom },
                    hidden: { get: () => 5 },
                    data: { value: 6, enumerable: true },
                })
                let v = Object.assign(Object.create(proto), { a: 1 })
                let rows = put(v)
                assert.ok(hideAccessors(rows, { keys: KEYS }) === rows)
                assert.deepEqual([Object.keys(v), Object.getPrototypeOf(v) === proto], [['a'], true])
                assert.deepEqual(own(v), ['a', 'flip', 'toJSON', Symbol.toStringTag])
                assert.deepEqual([v.flip, v.toJSON, v.hidden, v.data, Object.prototype.toString.call(v)], [undefined, undefined, 5, 6, '[object Object]'])
                assert.deepEqual(Object.getOwnPropertyDescriptor(v, 'flip'), { value: undefined, writable: true, enumerable: false, configurable: true })
            })
        }

        it('沒有存取器者不增加任何屬性; 未給選項者只遮蔽可列舉之存取器', function() {
            let v = { a: { b: 1 }, l: [1], d: new Date(0), m: new Map([[1, 2]]), s: new Set([1]), b: new Uint8Array(1) }
            let vs = [v, v.a, v.l, v.d, v.m, v.s, v.b]
            let ks = vs.map(own)
            hideAccessors([v], { keys: KEYS })
            assert.deepEqual(vs.map(own), ks)

            let u = Object.create(Object.create({}, { x: { get: boom, enumerable: true }, toJSON: { get: () => 5 } }))
            hideAccessors([u])
            assert.deepEqual([own(u), u.toJSON], [['x'], 5])
        })

        it('值為存取器之上層之第一個資料屬性; 近處之資料屬性已遮住遠處之存取器者、自有同名者, 不增加屬性', function() {
            let d = Object.setPrototypeOf(new Date(0), Object.create(Object.create(Date.prototype, { toJSON: { get: boom } }), { toJSON: { get: boom } }))
            assert.equal(JSON.stringify(hideAccessors([d], { keys: KEYS })), '["1970-01-01T00:00:00.000Z"]')

            let near = Object.create(Object.create(Object.create({}, { k: { get: boom, enumerable: true } }), { k: { value: 1 } }))
            let mine = Object.defineProperty(Object.create(Object.create({}, { k: { get: boom, enumerable: true } })), 'k', { value: 2 })
            hideAccessors([near, mine])
            assert.deepEqual([near.k, own(near), mine.k], [1, [], 2])
        })

        it('keysRow: 不可列舉者只於列遮蔽, 可列舉者各層皆遮蔽', function() {
            for (let enumerable of [false, true]) {
                let mk = () => Object.create(Object.create({}, { id: { get: () => 5, enumerable } }))
                let v = Object.assign(mk(), { sub: mk() })
                hideAccessors([v], { keysRow: ['id'] })
                assert.deepEqual([v.id, v.sub.id], [undefined, enumerable ? undefined : 5])
            }
        })

        it('rows可為單一物件; 循環與共用參照各只走訪一次', function() {
            let n = 0
            let ownKeys = (t) => {
                n++
                return own(t)
            }
            let v = new Proxy({ a: 1 }, { ownKeys })
            hideAccessors([v, { v }, v])
            assert.equal(n, 1)

            let c = Object.assign(Object.create(Object.create({}, { x: { get: boom, enumerable: true } })), { a: 1 })
            c.self = c
            hideAccessors(c)
            assert.deepEqual([c.self.x, own(c)], [undefined, ['a', 'self', 'x']])
        })

        it('null、原始值與函數不處理: 函數為呼叫端之物件, 不改動', function() {
            let F = class extends Object.defineProperty(class {}, 'x', { get: () => 5, enumerable: true }) {}
            let row = { n: null, u: undefined, s: 'ab', i: 1n, F, l: [null, 'c', F] }
            for (let rows of [[row], [null, undefined, 'ab', F, row], row]) {
                assert.ok(hideAccessors(rows, { keys: KEYS }) === rows)
            }
            assert.deepEqual([own(F).includes('x'), F.x], [false, 5])
        })

        it('origins內者不改動亦不走訪其成員', function() {
            let sub = Object.create(Object.create({}, { x: { get: () => 5, enumerable: true } }))
            let v = Object.assign(Object.create(Object.create({}, { x: { get: () => 5, enumerable: true } })), { sub })
            let f = Object.create(new Proxy({}, traps))
            hideAccessors([{ v, f }], { origins: new WeakSet([v, f]) })
            assert.deepEqual([own(v), v.x, own(sub), sub.x], [['sub'], 5, [], 5])
            assert.throws(() => f.x)
        })

        it('Object.prototype上有get者仍可遮蔽; 原型恰為Date.prototype者不增加屬性', function() {
            let v = Object.create(Object.create({}, { x: { get: boom, enumerable: true } }))
            let d = new Date(0)
            let sub = Object.setPrototypeOf(new Date(0), Object.create(Date.prototype))
            Object.defineProperty(Object.prototype, 'get', { get: () => boom, enumerable: true, configurable: true }) // eslint-disable-line no-extend-native
            try {
                hideAccessors([v, d, sub])
            }
            finally {
                delete Object.prototype.get
            }
            assert.deepEqual([own(v), own(d), own(sub)], [['x', 'get'], [], ['get']])
        })

    })


    describe('原型鏈上有Proxy者', function() {

        //VALS, 種類 -> [值, 改換後應有之原型]
        let VALS = {
            '一般物件': [() => ({ a: 1 }), Object],
            '陣列': [() => [1], Array],
            'Map': [() => new Map([['k', 1]]), Map],
            'Set': [() => new Set([1]), Set],
            'Date': [() => new Date(0), Date],
            'ArrayBuffer': [() => new ArrayBuffer(2), ArrayBuffer],
            'SharedArrayBuffer': [() => new SharedArrayBuffer(2), SharedArrayBuffer],
            'Uint8Array': [() => new Uint8Array(2), Uint8Array],
            'BigInt64Array': [() => new BigInt64Array(1), BigInt64Array],
            'DataView': [() => new DataView(new ArrayBuffer(2)), DataView],
        }
        for (let [name, [mk, C]] of Object.entries(VALS)) {
            it(`${name}: 原型改為${C.name}.prototype, 其後之讀取不執行任何陷阱, Proxy之前之存取器亦不執行`, function() {
                for (let depth of [0, 1, 2]) {
                    for (let wrap of [(v) => [v], (v) => [{ o: [v] }], (v) => [new Map([['k', v]])]]) {
                        let v = mk()
                        let p = new Proxy(C.prototype, traps)
                        for (let i = 0; i < depth; i++) {
                            p = Object.create(p, { flip: { get: boom, enumerable: true }, toJSON: { get: boom } })
                        }
                        Object.setPrototypeOf(v, p)
                        let ks = own(v)
                        hideAccessors(wrap(v), { keys: KEYS })
                        assert.ok(Object.getPrototypeOf(v) === C.prototype)
                        assert.deepEqual(own(v), ks)
                        assert.deepEqual([v.flip, v.toJSON, v instanceof C, v.constructor === C], [undefined, C.prototype.toJSON, true, true])
                        let ins = []
                        for (let k in v) {
                            ins.push(k)
                        }
                        assert.deepEqual(ins, Object.keys(v))
                        assert.equal(typeof (JSON.stringify(v, (k, e) => (typeof e === 'bigint' ? 0 : e))), 'string')
                    }
                }
            })
        }

        it('其成員照常走訪與遮蔽', function() {
            let mkSub = () => Object.create(Object.create({}, { x: { get: boom, enumerable: true } }))
            for (let mk of [(s) => [s], (s) => new Map([['k', s]]), (s) => new Set([s]), (s) => ({ s })]) {
                let s = mkSub()
                hideAccessors([Object.setPrototypeOf(mk(s), new Proxy({}, traps))])
                assert.deepEqual(own(s), ['x'])
            }
        })

        it('他領域之內建值亦同', function() {
            for (let [code, C] of [['new Map()', Map], ['new Date(0)', Date], ['new Uint8Array(1)', Uint8Array], ['[]', Array], ['({})', Object]]) {
                let v = Object.setPrototypeOf(vm.runInNewContext(code), new Proxy({}, traps))
                hideAccessors([v])
                assert.ok(Object.getPrototypeOf(v) === C.prototype, code)
            }
        })

    })


    describe('他領域之內建值', function() {

        let CODES = {
            'Date': 'new Date(0)',
            'Map': 'new Map()',
            'Set': 'new Set()',
            'ArrayBuffer': 'new ArrayBuffer(1)',
            'SharedArrayBuffer': 'new SharedArrayBuffer(1)',
            'Uint8Array': 'new Uint8Array(1)',
            'Float64Array': 'new Float64Array(1)',
            'DataView': 'new DataView(new ArrayBuffer(1))',
        }

        it('原型改為本領域同類之原型; 陣列、一般物件與RegExp不改; 本領域之子類別不改', function() {
            for (let [name, code] of Object.entries(CODES)) {
                let v = vm.runInNewContext(code)
                assert.ok(!(v instanceof globalThis[name]))
                hideAccessors([v])
                assert.ok(Object.getPrototypeOf(v) === globalThis[name].prototype, name)

                class Sub extends globalThis[name] {}
                let s = Object.setPrototypeOf(vm.runInThisContext(code), Sub.prototype)
                hideAccessors([s])
                assert.ok(Object.getPrototypeOf(s) === Sub.prototype, name)
            }
            for (let code of ['[]', '({})', '/a/']) {
                let v = vm.runInNewContext(code)
                let p = Object.getPrototypeOf(v)
                hideAccessors([v])
                assert.ok(Object.getPrototypeOf(v) === p, code)
            }
        })

        it('Buffer不改: 其類別不屬任一領域之型別陣列時亦同', function() {
            let b = Object.setPrototypeOf(new Uint8Array(1), Object.create(Buffer.prototype))
            let p = Object.getPrototypeOf(b)
            hideAccessors([b])
            assert.ok(Object.getPrototypeOf(b) === p)

            //令Buffer不為本領域Uint8Array之子類別, 同Jest之執行環境
            let up = Object.getPrototypeOf(Buffer.prototype)
            let c = Buffer.from('a')
            Object.setPrototypeOf(Buffer.prototype, Object.getPrototypeOf(up))
            try {
                hideAccessors([c])
            }
            finally {
                Object.setPrototypeOf(Buffer.prototype, up)
            }
            assert.ok(Buffer.isBuffer(c))
        })

        it('opt.isForeign: 由其決定是否改換, 引數為該值與本領域之同類; 不影響原型鏈上有Proxy者', function() {
            let got = []
            let vs = [vm.runInNewContext('new Date(0)'), vm.runInNewContext('new Map()'), Object.setPrototypeOf(new Set(), new Proxy({}, traps)), {}, []]
            let ps = vs.map((v) => Object.getPrototypeOf(v))
            let isForeign = (v, C) => {
                got.push([vs.indexOf(v), C.name])
                return C === Map
            }
            hideAccessors(vs, { isForeign })
            assert.deepEqual(got, [[1, 'Map'], [0, 'Date']])
            assert.deepEqual(vs.map((v, i) => Object.getPrototypeOf(v) === ps[i]), [true, false, false, true, true])
            assert.ok(vs[1] instanceof Map && vs[2] instanceof Set)
        })

    })


    it('findData: 取原型鏈上第一個資料屬性之值, 不執行存取器, 遇Proxy即停', function() {
        let up = Object.create({ k: 1, z: 0 }, { k: { get: boom } })
        assert.equal(findData(up, 'k'), 1)
        assert.equal(findData(Object.create(up, { k: { value: 2 } }), 'k'), 2)
        assert.equal(findData(up, 'z'), 0)
        assert.equal(findData(up, 'none'), undefined)
        assert.equal(findData(null, 'k'), undefined)
        assert.equal(findData(Object.create(new Proxy({ k: 5 }, traps), { k: { get: boom } }), 'k'), undefined)
    })

})
