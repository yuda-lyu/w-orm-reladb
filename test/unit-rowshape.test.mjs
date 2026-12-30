import assert from 'assert/strict'
import hasRows, { isRow } from '../src/hasRows.mjs'
import copyRows, { chkRows } from '../src/copyRows.mjs'


//一列與無數據之判定, 複本對繼承之存取器之遮蔽(sgud/rule/rulebook_evt.md之R44; 不連線)
//規格句:
//  R44-2 一列為一般物件、類別實例與無原型物件; 內建型別之物件(縱使帶自有欄位)、陣列與非物件者不是一列, 以索引最小者拒絕
//  R44-3 無數據者照既有之空結果; 不可讀者回false而不拋錯, 由呼叫端另以可讀性檢核區分
//  R44-1 繼承之存取器不執行: 複本各層以不可列舉之自有屬性遮蔽, 其值為略過存取器後原型鏈上之第一個資料屬性; 其餘繼承之成員不變, 不改動原物件


let boom = () => {
    throw new Error('不得執行')
}
let revoked = () => {
    let p = Proxy.revocable({}, {})
    p.revoke()
    return p.proxy
}
let withTag = (o, get) => Object.defineProperty(o, Symbol.toStringTag, { get })


describe('一列與無數據之判定(R44)', function() {

    let BUILTINS = {
        'Date': () => new Date(0),
        'Map': () => new Map(),
        'Set': () => new Set(),
        'RegExp': () => /a/,
        'Error': () => new Error('x'),
        'Number之包裝物件': () => Object(1),
        'Uint8Array': () => new Uint8Array(2),
        'DataView': () => new DataView(new ArrayBuffer(1)),
        'ArrayBuffer': () => new ArrayBuffer(1),
        'SharedArrayBuffer': () => new SharedArrayBuffer(1),
        'Promise': () => Promise.resolve(),
        'WeakMap': () => new WeakMap(),
        'WeakSet': () => new WeakSet(),
        'arguments': () => (function() {
            return arguments
        })(1),
    }
    for (let [t, mk] of Object.entries(BUILTINS)) {
        it(`${t}: 不論有無自有欄位皆不是一列`, function() {
            for (let v of [mk(), Object.assign(mk(), { id: 'a' })]) {
                assert.equal(isRow(v), false)
                assert.equal(hasRows(v), false)
                assert.equal(chkRows([{ id: 'a' }, v]), 'invalid data[1]: must be an object')
            }
        })
    }

    it('沒有內部槽判定函數之內建物件, 不論有無自有欄位皆不是一列; 帶自有欄位之其他物件不看標籤', function() {
        for (let mk of [() => new URL('http://a'), () => new Blob(['a']), () => new File(['a'], 'f'), () => new AbortController()]) {
            for (let v of [mk(), Object.assign(mk(), { id: 'a' })]) {
                assert.equal(isRow(v), false)
                assert.equal(chkRows([{ id: 'a' }, v]), 'invalid data[1]: must be an object')
            }
        }
        assert.equal(isRow({ id: 'a', [Symbol.toStringTag]: 'Map' }), true)
        assert.equal(isRow(Object.assign(withTag({}, boom), { id: 'a' })), true)
    })

    it('一般物件、類別實例、無原型物件為一列, 沒有欄位者亦同; 陣列、函數與原始值不是', function() {
        class U {}
        for (let v of [{}, { id: 1 }, new U(), Object.assign(new U(), { id: 1 }), Object.create(null)]) {
            assert.equal(isRow(v), true)
        }
        for (let v of [[], [1], () => {}, null, undefined, 5, 'abc', true, 1n, Symbol('s')]) {
            assert.equal(isRow(v), false)
        }
    })

    it('hasRows: 至少一個欄位之單一列或有內容之陣列', function() {
        for (let v of [{ id: 'a' }, [{}], [{ id: 'a' }], [5], ['abc'], [[1]], [true], [null, null], [undefined, { id: 'a' }]]) {
            assert.equal(hasRows(v), true, JSON.stringify(v))
        }
        for (let v of [{}, Object.create({ id: 'a' }), [], [null], [undefined], [''], [NaN], [[]], null, undefined, 5, 'abc', () => {}]) {
            assert.equal(hasRows(v), false, JSON.stringify(v))
        }
    })

    it('hasRows: 不可讀者回false而不拋錯', function() {
        for (let v of [revoked(), withTag({}, boom), withTag([{ id: 'a' }], boom), [revoked()], [withTag({}, boom)]]) {
            assert.equal(hasRows(v), false)
        }
    })

    it('chkRows: 不是陣列者不檢; 皆為列者為null; 不合者報索引最小者', function() {
        assert.equal(chkRows(5), null)
        assert.equal(chkRows([]), null)
        assert.equal(chkRows([{ id: 'a' }, {}]), null)
        assert.equal(chkRows([null, 5]), 'invalid data[0]: must be an object')
    })

})


describe('複本對繼承之存取器之遮蔽(R44-1)', function() {

    //mk, 自最上層原型起逐層給予描述子, 最後以own為自有欄位
    let mk = (protos, own) => {
        let p = Object.prototype
        for (let ds of protos) {
            p = Object.create(p, Object.fromEntries(Object.entries(ds).map(([k, d]) => [k, { configurable: true, ...d }])))
        }
        return Object.assign(Object.create(p), own)
    }
    let PLACES = {
        '該列': (v) => [v, (r) => r],
        '巢狀物件': (v) => [{ id: 'a', o: { p: v } }, (r) => r.o.p],
        '陣列之元素': (v) => [{ id: 'a', o: [0, [v]] }, (r) => r.o[1][0]],
        'Map之值': (v) => [{ id: 'a', o: new Map([['k', v]]) }, (r) => r.o.get('k')],
        'Set之元素': (v) => [{ id: 'a', o: new Set([v]) }, (r) => [...r.o][0]],
    }

    for (let [t, put] of Object.entries(PLACES)) {
        it(`${t}: 可列舉之存取器、主鍵欄與轉文字所用鍵之存取器皆被遮蔽而不可列舉, 原型不變`, function() {
            let ks = ['name', 'id', 'toJSON', 'valueOf']
            let v = mk([Object.fromEntries(ks.map((k) => [k, { get: boom, enumerable: k === 'name' }]))], { v: 1 })
            let [data, take] = put(v)
            for (let r of [take(copyRows(data, 'id')), take(copyRows([data], 'id')[0])]) {
                assert.notEqual(r, v)
                assert.equal(Object.getPrototypeOf(r), Object.getPrototypeOf(v))
                assert.deepEqual(Object.keys(r), ['v'])
                assert.deepEqual(ks.map((k) => Object.getOwnPropertyDescriptor(r, k)?.enumerable), [false, false, false, false])
                assert.deepEqual([r.name, r.id, r.toJSON, r.valueOf], [undefined, undefined, undefined, Object.prototype.valueOf])
            }
            assert.deepEqual(Object.getOwnPropertyNames(v), ['v'], '不改動原物件')
        })
    }

    it('原型鏈上資料屬性在前者不遮蔽, 在存取器之後者為遮蔽之值; 自有欄位照舊', function() {
        let [f, g] = [() => 'f', () => 'g']
        let r = copyRows(mk([{ toJSON: { get: boom } }, { toJSON: { value: f } }], { v: 1 }), 'id')
        assert.deepEqual([Object.hasOwn(r, 'toJSON'), r.toJSON], [false, f])
        r = copyRows(mk([{ toJSON: { value: f } }, { toJSON: { get: boom } }], { v: 1 }), 'id')
        assert.deepEqual([Object.hasOwn(r, 'toJSON'), r.toJSON], [true, f])
        r = copyRows(mk([{ toJSON: { value: f } }, { toJSON: { get: boom } }, { toJSON: { get: boom } }], { v: 1 }), 'id')
        assert.equal(r.toJSON, f)
        let v = mk([{ name: { get: boom, set: boom, enumerable: true } }], { v: 1 })
        Object.defineProperty(v, 'name', { value: g, enumerable: true })
        assert.deepEqual({ ...copyRows(v, 'id') }, { v: 1, name: g })
    })

    it('其他鍵之不可列舉存取器與方法不受影響: 事件之訂閱函數仍可使用類別之成員', function() {
        class U {

            get full() {
                return `${this.id}!`
            }

            hi() {
                return this.full
            }

        }
        let r = copyRows([Object.assign(new U(), { id: 'a' })], 'id')[0]
        assert.deepEqual([r.hi(), r.constructor, r instanceof U, Object.getOwnPropertyNames(r)], ['a!', U, true, ['id']])
    })

    it('原型鏈上有Proxy者: 一般物件之原型改為Object.prototype, 陣列、Map、Set、Date維持其種類而為該種類之實例; 不執行Proxy之ownKeys、getPrototypeOf、getOwnPropertyDescriptor', function() {
        let r = copyRows({ id: 'a', o: Object.assign(Object.create(new Proxy({}, { ownKeys: boom })), { v: 1 }) }, 'id')
        assert.equal(Object.getPrototypeOf(r.o), Object.prototype)
        assert.deepEqual(r.o, { v: 1 })
        for (let C of [Array, Map, Set, Date]) {
            class X extends C {}
            let v = new X()
            Object.setPrototypeOf(X.prototype, new Proxy(Object.create(C.prototype), { ownKeys: boom, getPrototypeOf: boom, getOwnPropertyDescriptor: boom }))
            let c = copyRows({ id: 'a', o: v }, 'id').o
            assert.ok(c !== v && Object.prototype.toString.call(c) === `[object ${C.name}]`, C.name)
            assert.ok(c instanceof C, C.name)
        }
    })

    it('自有之型別標籤不帶入該列之複本, 其他Symbol鍵與欄位照帶, 原物件不變', function() {
        let k = Symbol('k')
        let v = { id: 'a', [Symbol.toStringTag]: 'X', [k]: 1 }
        assert.deepEqual(Reflect.ownKeys(copyRows(v, 'id')).filter((x) => Object.prototype.propertyIsEnumerable.call(copyRows(v, 'id'), x)), ['id', k])
        assert.equal(Object.prototype.toString.call(copyRows(v, 'id')), '[object Object]')
        assert.equal(v[Symbol.toStringTag], 'X')
        //訂閱函數可改寫、刪除所收到之列之欄位, 與一般物件相同
        assert.deepEqual(Object.getOwnPropertyDescriptor(copyRows(v, 'id'), 'id'), { value: 'a', writable: true, enumerable: true, configurable: true })
    })

    it('不複製而仍為原物件者不被改動', function() {
        for (let mkV of [() => new Error('x'), () => withTag({ v: 1 }, () => 'X')]) {
            let v = Object.setPrototypeOf(mkV(), mk([{ name: { get: boom, enumerable: true } }], {}))
            let ks = Reflect.ownKeys(v)
            let r = copyRows({ id: 'a', o: [v] }, 'id')
            assert.equal(r.o[0], v, '前提: 該值不被複製')
            assert.deepEqual(Reflect.ownKeys(v), ks)
        }
    })

    it('互相參照之物件: 走訪會結束, 複本內之參照關係不變', function() {
        let a = { id: 'a' }
        let b = { a, l: [] }
        a.b = b
        b.l.push(b)
        let r = copyRows([a], 'id')[0]
        assert.deepEqual([r.b.a === r, r.b.l[0] === r.b, r.b === b], [true, true, false])
    })

})
