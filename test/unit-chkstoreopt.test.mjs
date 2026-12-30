import assert from 'assert/strict'
import vm from 'vm'
import * as ns from '../src/chkStoreOpt.mjs'


//src/chkStoreOpt.mjs之chkOpt之行為(統一規格T15.5、T14〈物件之判定〉); 各鍵之檢核由unit-storeopt經建構驗之. 本檔於w-orm系列各套件逐位元組相同, 改其一須各套件同步
//  T15.5-1 一般物件、類別實例、無原型物件、模組命名空間與自訂標籤之物件照收; undefined不在此限(由預設參數處理), null為未給
//  T15.5-2 陣列與內建型別之物件一律拒絕, 偽造或遮蔽標籤者亦同; 判定與isRow同源
//  T15.5-3 不可讀者: 拒絕者之訊息為must be a readable value, 已撤銷之Proxy由其後各鍵之讀取決定


let { chkOpt } = ns
let boom = () => {
    throw new Error('不得執行')
}
let withTag = (o, d) => Object.defineProperty(o, Symbol.toStringTag, { configurable: true, ...d })

//BUILTINS, 內建型別之物件
let BUILTINS = {
    'Array': () => [],
    'Date': () => new Date(0),
    'Map': () => new Map([['url', './a']]),
    'Set': () => new Set(),
    'WeakMap': () => new WeakMap(),
    'RegExp': () => /a/,
    'Error': () => new Error('a'),
    'Promise': () => Promise.resolve(),
    'String包裝物件': () => Object('a'),
    'Buffer': () => Buffer.from('a'),
    'ArrayBuffer': () => new ArrayBuffer(1),
    'Blob': () => new Blob(['a']),
    'File': () => new File(['a'], 'b'),
    'DOMException': () => new DOMException('a'),
    'URL': () => new URL('file:///a'),
    'Headers': () => new Headers(),
    'AbortSignal': () => new AbortController().signal,
    'Map之子類別': () => new (class extends Map {})(),
    '他領域之陣列': () => vm.runInNewContext('[]'),
    '他領域之Map': () => vm.runInNewContext('new Map()'),
}


describe('unit-chkstoreopt', function() {

    for (let [name, mk] of Object.entries(BUILTINS)) {
        it(`${name}: 拒絕, 另掛欄位、偽造標籤者亦同; 標籤讀取即拋錯者為不可讀`, function() {
            for (let v of [mk(), Object.assign(mk(), { url: './a', db: 'd', cl: 'c' }), withTag(mk(), { value: 'Object' }), withTag(mk(), { value: 'Cfg' })]) {
                assert.throws(() => chkOpt(v), { message: 'invalid opt: must be an object' })
            }
            assert.throws(() => chkOpt(withTag(mk(), { get: boom })), { message: 'invalid opt: must be a readable value' })
        })
    }

    it('內建型別之Proxy: 拒絕', function() {
        for (let v of [new Proxy([], {}), new Proxy(new Map(), {}), new Proxy(new Blob([]), {})]) {
            assert.throws(() => chkOpt(v), { message: 'invalid opt: must be an object' })
        }
    })

    it('原型已改換之陣列與內建型別: 拒絕', function() {
        for (let v of [[], new Map(), new Uint8Array(1)]) {
            for (let proto of [null, {}, Object.prototype]) {
                assert.throws(() => chkOpt(Object.setPrototypeOf(v, proto)), { message: 'invalid opt: must be an object' })
            }
        }
    })

    it('不是物件者: 拒絕', function() {
        for (let v of [undefined, 5, '', './a', true, 1n, Symbol('a'), () => 1, class {}]) {
            assert.throws(() => chkOpt(v), { message: 'invalid opt: must be an object' })
        }
    })

    it('null為未給, 照收', function() {
        chkOpt(null)
    })

    it('一般物件、類別實例、無原型物件、模組命名空間、自訂標籤之物件與Proxy: 照收', function() {
        class Cfg {}
        for (let v of [{}, new Cfg(), Object.create(null), Object.create({ url: './a' }), ns, vm.runInNewContext('({})'), new Proxy({}, {}), new Proxy({}, { getPrototypeOf: boom }), Object.create(new Proxy({}, { getPrototypeOf: boom }))]) {
            chkOpt(v)
        }
        for (let tag of ['Cfg', 'Array', 'Map', 'Date', 'Blob']) {
            chkOpt(withTag({}, { value: tag }))
        }
        chkOpt(withTag({}, { get: boom }))
    })

    it('已撤銷之Proxy: 物件者由其後各鍵之讀取決定, 函數者為不可讀', function() {
        let revoked = (t) => {
            let r = Proxy.revocable(t, {})
            r.revoke()
            return r.proxy
        }
        chkOpt(revoked({}))
        assert.throws(() => chkOpt(revoked(() => 1)), { message: 'invalid opt: must be a readable value' })
    })

})
