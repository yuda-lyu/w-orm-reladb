import assert from 'assert/strict'
import vm from 'vm'
import copyBytes, { isUnreadable } from '../src/copyBytes.mjs'


//src/copyBytes.mjs之行為(統一規格T15.3). 本檔於w-orm系列各套件逐位元組相同, 改其一須各套件同步
//  T15.3-1 位元組值以內部槽判定, 複製為獨立之一份, 種類與內容不變; 其餘回傳undefined
//  T15.3-2 內容不能讀取者(緩衝區已分離, 或縮小至容不下該檢視)拋錯; 長度為0而可讀者照常複製
//  T15.3-3 不讀取物件自帶之同名屬性


let HEX = '0102030405060708'

//hexOf, 位元組值之內容; 期望值為十六進位文字, 不以deepEqual比較位元組值
let hexOf = (v) => {
    return Buffer.from(ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : new Uint8Array(v)).toString('hex')
}

//mkBuf, 內容為1至8之緩衝區
let mkBuf = (C = ArrayBuffer, opt) => {
    let b = new C(8, opt)
    new Uint8Array(b).set([1, 2, 3, 4, 5, 6, 7, 8])
    return b
}

//VIEWS, 於緩衝區b上自at起建立檢視, len為位元組數, 未給為隨緩衝區之長度而變
let VIEWS = {
    Uint8Array: (b, at, len) => new Uint8Array(b, at, len),
    Buffer: (b, at, len) => (len === undefined ? Object.setPrototypeOf(new Uint8Array(b, at), Buffer.prototype) : Buffer.from(b, at, len)),
    Float32Array: (b, at, len) => new Float32Array(b, at, len === undefined ? undefined : len / 4),
    BigInt64Array: (b, at, len) => new BigInt64Array(b, at === 4 ? 0 : at, len === undefined ? undefined : len / 8),
    DataView: (b, at, len) => new DataView(b, at, len),
}

let detach = (b) => structuredClone(b, { transfer: [b] })


describe('unit-copybytes', function() {

    it('不是位元組值者回傳undefined', function() {
        for (let v of [undefined, null, 5, 'x', {}, [1], new Map(), { byteLength: 3 }, { buffer: new ArrayBuffer(1), [Symbol.toStringTag]: 'Uint8Array' }, Object.create(Uint8Array.prototype), Object.create(ArrayBuffer.prototype), new Blob(['x'])]) {
            assert.equal(copyBytes(v), undefined)
        }
    })

    for (let [name, mk] of Object.entries(VIEWS)) {
        it(`${name}: 複製為獨立之一份, 種類與內容不變`, function() {
            for (let b of [mkBuf(), mkBuf(ArrayBuffer, { maxByteLength: 16 }), mkBuf(SharedArrayBuffer), mkBuf(SharedArrayBuffer, { maxByteLength: 16 })]) {
                for (let len of [8, undefined]) {
                    let v = mk(b, 0, len)
                    assert.equal(isUnreadable(v), false)
                    let r = copyBytes(v)
                    assert.ok(r !== v && r.buffer !== b)
                    assert.ok(Object.getPrototypeOf(r) === Object.getPrototypeOf(v))
                    new Uint8Array(b).fill(9)
                    assert.equal(hexOf(r), HEX)
                    new Uint8Array(b).set([1, 2, 3, 4, 5, 6, 7, 8])
                }
            }
        })

        it(`${name}: 緩衝區已分離者拋錯, 長度為0者亦同`, function() {
            for (let len of [8, 0]) {
                let b = new ArrayBuffer(len)
                let v = mk(b, 0, len)
                assert.equal(isUnreadable(v), false)
                assert.equal(copyBytes(v).byteLength, len)
                detach(b)
                assert.equal(isUnreadable(v), true)
                assert.throws(() => copyBytes(v), { message: 'unreadable bytes' })
            }
        })

        it(`${name}: 緩衝區縮小至容不下該檢視者拋錯, 復原後照常複製; 隨緩衝區長度而變者, 縮小後仍容得下起點者照常複製, 長度為0者亦同`, function() {
            let at = name === 'BigInt64Array' ? 0 : 4
            for (let len of [name === 'BigInt64Array' ? 8 : 4, undefined]) {
                let b = mkBuf(ArrayBuffer, { maxByteLength: 16 })
                let v = mk(b, at, len)
                let want = HEX.slice(at * 2)
                assert.equal(hexOf(copyBytes(v)), want)
                b.resize(at === 0 ? 0 : at - 1)

                //起點為0而隨緩衝區長度而變者, 緩衝區為0位元組時仍可讀
                let isIn = len === undefined && at === 0
                assert.equal(isUnreadable(v), !isIn)
                if (!isIn) {
                    assert.throws(() => copyBytes(v), Error)
                }
                b.resize(at)
                assert.equal(isUnreadable(v), len !== undefined)
                if (len === undefined) {
                    assert.equal(copyBytes(v).byteLength, 0)
                }
                b.resize(8)
                assert.equal(isUnreadable(v), false)
                assert.equal(copyBytes(v).byteLength, want.length / 2)
            }
        })

        it(`${name}: 自帶buffer、byteOffset、byteLength、length者, 不影響是否可讀之判定與複製之內容`, function() {
            let hide = (v, value) => {
                for (let k of ['buffer', 'byteOffset', 'byteLength', 'length', 'keys']) {
                    Object.defineProperty(v, k, { value: k === 'buffer' ? value : 0, configurable: true })
                }
                return v
            }
            let b = mkBuf()
            let r = copyBytes(hide(mk(b, 0, 8), new ArrayBuffer(0)))
            assert.equal(hexOf(r), HEX)
            let gone = hide(mk(b, 0, 8), new ArrayBuffer(8))
            detach(b)
            assert.equal(isUnreadable(gone), true)
            assert.throws(() => copyBytes(gone), Error)
        })
    }

    it('ArrayBuffer、SharedArrayBuffer: 複製為獨立之一份; 已分離者拋錯, 長度為0而可讀者照常複製', function() {
        for (let C of [ArrayBuffer, SharedArrayBuffer]) {
            for (let opt of [undefined, { maxByteLength: 16 }]) {
                let b = mkBuf(C, opt)
                let r = copyBytes(b)
                new Uint8Array(b).fill(9)
                assert.ok(r !== b && r instanceof C)
                assert.equal(hexOf(r), HEX)
                let e = copyBytes(new C(0, opt))
                assert.ok(e instanceof C && e.byteLength === 0)
            }
        }
        for (let len of [8, 0]) {
            let b = new ArrayBuffer(len)
            detach(b)
            assert.equal(isUnreadable(b), true)
            assert.throws(() => copyBytes(b), Error)
        }
    })

    it('他領域(vm)之位元組值: 判定與複製同本領域者', function() {
        let ctx = vm.createContext({})
        let at = (code) => vm.runInContext(code, ctx)
        at('globalThis.u = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])')
        for (let code of ['u', 'u.buffer', 'new DataView(u.buffer)']) {
            let r = copyBytes(at(code))
            assert.equal(hexOf(r), HEX)
        }
        at('globalThis.b = new ArrayBuffer(8, { maxByteLength: 8 }); globalThis.vs = [new Uint8Array(b, 4, 4), new DataView(b, 4, 4)]; b.resize(2)')
        for (let v of at('vs')) {
            assert.equal(isUnreadable(v), true)
            assert.throws(() => copyBytes(v), Error)
        }
    })

})
