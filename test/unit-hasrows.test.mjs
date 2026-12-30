import assert from 'assert/strict'
import vm from 'vm'
import { EventEmitter } from 'events'
import { spawnSync } from 'child_process'
import hasRows, { isBuiltin, isRow } from '../src/hasRows.mjs'


//src/hasRows.mjs之行為(統一規格T15.2). 本檔於w-orm系列各套件逐位元組相同, 改其一須各套件同步
//  T15.2-1 一列為一般物件、類別實例與無原型物件; 陣列只看Array.isArray; 帶自訂標籤者須有自有可列舉字串鍵; 有此種鍵者不讀其標籤
//  T15.2-2 內建型別之物件與其子類別之實例, 不論有無自有欄位、標籤是否偽造或讀取即拋錯, 皆不是一列; 判定不執行呼叫端之存取器與原型鏈上之Proxy
//  T15.2-3 唯一元素為undefined、null、空字串、NaN或空陣列者為無數據, 不看標籤; 不可讀者hasRows回false而不拋錯


let boom = () => {
    throw new Error('不得執行')
}
let revoked = () => {
    let r = Proxy.revocable({}, {})
    r.revoke()
    return r.proxy
}
let withTag = (o, d) => Object.defineProperty(o, Symbol.toStringTag, { configurable: true, ...d })
let other = (code) => vm.runInNewContext(code)
let args = () => (function() {
    return arguments
})(1)


//SLOTS, 有內部槽判定函數之內建型別, 本領域與他領域各一
let SLOTS = {
    'Date': 'new Date(0)',
    'Map': 'new Map([["id", 1]])',
    'Set': 'new Set([1])',
    'RegExp': '/a/',
    'Error': 'new Error("a")',
    'TypeError': 'new TypeError("a")',
    'String包裝物件': 'Object("a")',
    'Number包裝物件': 'Object(1)',
    'BigInt包裝物件': 'Object(1n)',
    'Symbol包裝物件': 'Object(Symbol("a"))',
    'Uint8Array': 'new Uint8Array(2)',
    'DataView': 'new DataView(new ArrayBuffer(1))',
    'ArrayBuffer': 'new ArrayBuffer(1)',
    'SharedArrayBuffer': 'new SharedArrayBuffer(1)',
    'Promise': 'Promise.resolve()',
    'WeakMap': 'new WeakMap()',
    'WeakSet': 'new WeakSet()',
    'arguments': '(function() { return arguments })(1)',
}


//CLASSES, 沒有內部槽判定函數之內建類別: 引擎提供者, 與執行環境以JS實作而置於全域者
let CLASSES = {
    'WeakRef': () => new WeakRef({}),
    'Intl.Collator': () => new Intl.Collator(),
    'Blob': () => new Blob(['x']),
    'File': () => new File(['x'], 'f'),
    'URL': () => new URL('file:///a'),
    'URLSearchParams': () => new URLSearchParams('a=1'),
    'DOMException': () => new DOMException('x'),
    'Headers': () => new Headers(),
    'Request': () => new Request('http://127.0.0.1/'),
    'Response': () => new Response('x'),
    'FormData': () => new FormData(),
    'AbortController': () => new AbortController(),
    'AbortSignal': () => new AbortController().signal,
    'Event': () => new Event('a'),
    'TextEncoder': () => new TextEncoder(),
    'ReadableStream': () => new ReadableStream(),
    'Blob之子類別': () => new (class extends Blob {})(['x']),
    'URL之子類別': () => new (class A extends (class B extends URL {}) {})('file:///a'),
}


describe('unit-hasrows', function() {

    describe('isRow', function() {

        for (let [name, code] of Object.entries(SLOTS)) {
            it(`${name}: 本領域與他領域者, 不論有無自有欄位與標籤, 皆不是一列`, function() {
                for (let mk of [() => (name === 'arguments' ? args() : vm.runInThisContext(code)), () => other(code)]) {
                    for (let v of [mk(), Object.assign(mk(), { id: 'a' }), withTag(Object.assign(mk(), { id: 'a' }), { value: 'Object' }), withTag(mk(), { value: 'Object' }), withTag(Object.assign(mk(), { id: 'a' }), { get: boom })]) {
                        assert.equal(isBuiltin(v), true)
                        assert.equal(isRow(v), false)
                    }
                }
            })
        }

        for (let [name, mk] of Object.entries(CLASSES)) {
            it(`${name}: 不論有無自有欄位與標籤, 皆不是一列`, function() {
                for (let v of [mk(), Object.assign(mk(), { id: 'a' }), withTag(Object.assign(mk(), { id: 'a' }), { value: 'Object' }), withTag(mk(), { value: 'Object' }), withTag(Object.assign(mk(), { id: 'a' }), { get: boom })]) {
                    assert.equal(isBuiltin(v), true)
                    assert.equal(isRow(v), false)
                }
            })
        }

        it('以內建類別為上層之物件(Object.create、舊式繼承)亦不是一列', function() {
            function MyError() {}
            MyError.prototype = Object.create(Error.prototype, { constructor: { value: MyError } })
            for (let v of [Object.create(Map.prototype), Object.create(Error.prototype), new MyError(), Object.create(Array.prototype), Object.create(Blob.prototype)]) {
                assert.equal(isRow(Object.assign(v, { id: 'a' })), false)
            }
        })

        it('陣列與陣列之子類別不是一列, 不看標籤', function() {
            class Rows extends Array {}
            for (let v of [[], [1], Object.assign([], { id: 'a' }), new Rows(), withTag([{ id: 'a' }], { value: 'Object' }), other('[1]'), new Proxy([], {})]) {
                assert.equal(isRow(v), false)
            }
        })

        it('不是物件者不是一列', function() {
            for (let v of [undefined, null, 5, NaN, '', 'x', true, 1n, Symbol('s'), () => 1, class {}]) {
                assert.equal(isRow(v), false)
            }
        })

        it('一般物件、類別實例、無原型物件為一列, 沒有欄位者亦同', function() {
            class U {}
            class V extends U {}
            function Old() {}
            class Em extends EventEmitter {}
            for (let v of [{}, { id: 1 }, new U(), new V(), new Old(), Object.create(null), Object.create({ id: 'a' }), new Proxy({}, {}), new Em(), other('({})'), other('({ id: 1 })'), other('new (class {})()'), other('Object.create(null)')]) {
                assert.equal(isRow(v), true)
            }
        })

        it('EventTarget為供繼承之基底類別: 以其為上層而有欄位之類別實例為一列', function() {
            class Model extends EventTarget {

                constructor() {
                    super()
                    this.id = 'a'
                }

            }
            assert.equal(isRow(new Model()), true)
        })

        it('自訂標籤之物件: 有自有可列舉字串鍵者為一列, 沒有者不是', function() {
            for (let tag of ['X', 'Array', 'Map', 'Date', 'Blob', 'Object']) {
                let isObj = tag === 'Object'
                let got = [{ id: 'a' }, {}, { [Symbol('s')]: 1 }].map((o) => isRow(withTag(o, { value: tag })))
                assert.deepEqual(got, [true, isObj, isObj], tag)
                assert.equal(isRow(Object.assign(Object.create({}, { [Symbol.toStringTag]: { value: tag } }), { id: 'a' })), true)
            }
        })

        it('有自有可列舉字串鍵者不執行其標籤之存取器, 自有與繼承者亦同', function() {
            assert.equal(isRow(withTag({ id: 'a' }, { get: boom })), true)
            assert.equal(isRow(Object.assign(Object.create(withTag({}, { get: boom })), { id: 'a' })), true)
        })

        it('不執行原型上之constructor存取器、類別之name存取器', function() {
            assert.equal(isRow(Object.assign(Object.create({}, { constructor: { get: boom } }), { id: 'a' })), true)
            class U {

                static get name() {
                    return boom()
                }

            }
            assert.equal(isRow(Object.assign(new U(), { id: 'a' })), true)
        })

        it('與內建類別同名而不是該類別者, 與其建構函數為Proxy者, 仍為一列', function() {
            let mine = { Blob: class Blob {}, Map: class Map {}, URL: class URL {} }
            for (let C of Object.values(mine)) {
                assert.equal(isRow(new C()), true)
            }

            //以Proxy包裝之函數, 其原始碼之文字與引擎提供者相同
            class U {}
            U.prototype.constructor = new Proxy(U, { getOwnPropertyDescriptor: boom })
            assert.equal(isRow(new U()), true)
        })

        it('constructor被改寫或沿用自上層者, 依原型本身判定', function() {
            let p = { constructor: Map }
            assert.equal(isRow(Object.assign(Object.create(p), { id: 'a' })), true)
        })

        it('使用端自行加於globalThis之類別(可列舉), 其實例仍為一列', function() {
            globalThis.WormTestRow = class WormTestRow {}
            try {
                assert.equal(isRow(new globalThis.WormTestRow()), true)
            }
            finally {
                delete globalThis.WormTestRow
            }
        })

        it('Proxy: 依其原型判定; 取得原型之陷阱拋錯者不以原型判定; 原型鏈上之Proxy不執行其陷阱', function() {
            assert.equal(isRow(new Proxy({ id: 'a' }, { getPrototypeOf: boom })), true)
            assert.equal(isRow(new Proxy(Object.assign(new Map(), { id: 'a' }), {})), false)
            let traps = new Proxy({}, { get: () => boom })
            assert.equal(isRow(Object.setPrototypeOf({ id: 'a' }, new Proxy({}, traps))), true)
        })

        it('不可讀者拋錯: 已撤銷之Proxy, 沒有欄位而標籤讀取即拋錯者', function() {
            assert.throws(() => isRow(revoked()), TypeError)
            assert.throws(() => isRow(withTag({}, { get: boom })), /不得執行/)
        })

    })


    describe('hasRows', function() {

        it('有列: 至少一個欄位之單一列, 有內容之陣列', function() {
            for (let v of [{ id: 'a' }, { a: undefined }, withTag({ id: 'a' }, { value: 'X' }), withTag({ id: 'a' }, { get: boom }), [{}], [{ id: 'a' }], [Object.create(null)], [5], [0], [false], ['x'], [[1]], [new Date(0)], [() => 1], [null, null], [undefined, { id: 'a' }], withTag([{ id: 'a' }], { value: 'Object' })]) {
                assert.equal(hasRows(v), true)
            }
        })

        it('無數據: 沒有欄位之單一物件、空陣列、唯一元素為空值者、不是物件者、內建型別之物件', function() {
            for (let v of [{}, Object.create({ id: 'a' }), [], [null], [undefined], new Array(1), [''], [NaN], [[]], [other('[]')], null, undefined, 5, 'x', () => 1, new Map([[1, 1]]), Object.assign(new Date(0), { id: 'a' }), Object.assign(new Blob(['x']), { id: 'a' })]) {
                assert.equal(hasRows(v), false)
            }
        })

        it('唯一元素是否為空值不看標籤: 標籤為Object之Map有內容而待拒絕, 自訂標籤之空陣列為無數據', function() {
            for (let v of [new Map(), new Set(), new Date(0), new Blob([])]) {
                assert.equal(hasRows([withTag(v, { value: 'Object' })]), true)
            }
            for (let tag of ['X', 'Object', 'Map']) {
                assert.equal(hasRows([withTag([], { value: tag })]), false)
                assert.equal(hasRows([withTag([1], { value: tag })]), true)
            }
        })

        it('不可讀者回false而不拋錯', function() {
            let trap = Object.defineProperty([], 0, { get: boom, enumerable: true })
            for (let v of [revoked(), withTag({}, { get: boom }), withTag([{ id: 'a' }], { get: boom }), [revoked()], [withTag({}, { get: boom })], trap]) {
                assert.equal(hasRows(v), false)
            }
        })

        it('唯一元素只讀取一次', function() {
            let n = 0
            let get = () => {
                n++
                return {}
            }
            assert.equal(hasRows(Object.defineProperty([], 0, { get, enumerable: true })), true)
            assert.equal(n, 1)
        })

    })


    it('載入與判定不讀取全域之其他成員: 沒有警告輸出, 延遲取得之全域成員仍未取得', function() {
        let src = new URL('../src/hasRows.mjs', import.meta.url).href
        let code = `
            let got = []
            for (let k of ['localStorage', 'sessionStorage', 'crypto', 'navigator', 'performance']) {
                let d = Object.getOwnPropertyDescriptor(globalThis, k)
                if (d?.get !== undefined) {
                    Object.defineProperty(globalThis, k, { ...d, get() { got.push(k); return d.get.call(this) } })
                }
            }
            let { default: hasRows, isRow } = await import(process.argv[1])
            class A {}
            class B extends Blob {}
            let rs = [{ id: 1 }, new A(), new B(['x']), new URL('file:///a'), new Map()].map((v) => isRow(v))
            console.log(JSON.stringify([rs, hasRows([{}]), got]))`
        let q = spawnSync(process.execPath, ['--input-type=module', '-e', code, src], { encoding: 'utf8', timeout: 60000, windowsHide: true })
        assert.deepEqual([q.status, q.stderr, JSON.parse(q.stdout)], [0, '', [[true, true, false, false, false], true, []]])
    })

})
