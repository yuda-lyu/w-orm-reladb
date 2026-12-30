import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import { fileURLToPath } from 'url'


//決定儲存位置之設定(統一規格T14)之無效值, 供unit-storeopt使用; w-orm系列各套件同一份


//badVals, 給了而不是有內容之字串之值
export let badVals = [
    ['empty string', () => ''],
    ['number', () => 777],
    ['NaN', () => NaN],
    ['zero', () => 0],
    ['true', () => true],
    ['false', () => false],
    ['empty object', () => ({})],
    ['empty array', () => []],
    ['array', () => ['a']],
    ['function', () => () => 'a'],
    ['symbol', () => Symbol('a')],
    ['bigint', () => 777n],
    ['String wrapper', () => new String('a')], // eslint-disable-line no-new-wrappers
    ['Buffer', () => Buffer.from('a')],
    ['Date', () => new Date(777)],
]


//badOpts, 給了而不是物件之opt
export let badOpts = [
    ...badVals.filter(([nm]) => nm !== 'empty object'),
    ['string', () => './a'],
    ['blank string', () => '  '],
    ['Number wrapper', () => new Number(1)], // eslint-disable-line no-new-wrappers
    ['Boolean wrapper', () => new Boolean(false)], // eslint-disable-line no-new-wrappers
    ['symbol wrapper', () => Object(Symbol('a'))],
    ['bigint wrapper', () => Object(1n)],
    ['Map', () => new Map([['url', './a']])],
    ['Set', () => new Set(['./a'])],
    ['WeakMap', () => new WeakMap()],
    ['WeakSet', () => new WeakSet()],
    ['RegExp', () => /a/],
    ['Error', () => new Error('a')],
    ['Promise', () => Promise.resolve({ url: './a' })],
    ['ArrayBuffer', () => new ArrayBuffer(8)],
    ['SharedArrayBuffer', () => new SharedArrayBuffer(8)],
    ['DataView', () => new DataView(new ArrayBuffer(8))],
    ['arguments', () => (function() {
        return arguments
    })('./a')],
    ['URL', () => new URL('file:///a')],
    ['URLSearchParams', () => new URLSearchParams('url=a')],
    ['Blob', () => new Blob(['a'])],
    ['Blob with a url', () => Object.assign(new Blob(['a']), { url: './a' })],
    ['File', () => new File(['a'], 'a')],
    ['DOMException', () => new DOMException('a')],
    ['class', () => class A {}],
    ['Proxy of an array', () => new Proxy([], {})],
    ['array with the tag of an object', () => Object.defineProperty([], Symbol.toStringTag, { value: 'Object' })],
    ['Map with the tag of an object', () => Object.defineProperty(new Map(), Symbol.toStringTag, { value: 'Object' })],
    ['Date with the tag of an object', () => Object.defineProperty(new Date(0), Symbol.toStringTag, { value: 'Object' })],
]


//locNames, 組成路徑之名稱與其是否拒絕: 任一段以點結尾者(.與..除外)於Windows與去除該點之名稱落到同一處; 結尾為空白者各為不同之位置
export let locNames = [
    ['k.', true],
    ['k..', true],
    ['...', true],
    ['k .', true],
    ['./k.', true],
    ['a./b', true],
    ['a.\\b', true],
    ['a/b.', true],
    ['a/b./', true],
    ['a/.../b', true],
    ['.', false],
    ['..', false],
    ['./_db', false],
    ['../x', false],
    ['_db/', false],
    ['a/./b', false],
    ['a/../b', false],
    ['.hidden', false],
    ['a.b', false],
    ['a..b', false],
    ['.a/b', false],
    ['k ', false],
    ['a /b', false],
    [' ', false],
]


//tryCases, 逐值建構並回傳{ 案名: [結果, 建出之項目] }, 結果為所拋Error之訊息, 未拋錯者為'constructed'
//各值先切換至dir下之空夾(其上層亦為自建之空夾, 名稱含..者建出之項目落於該處), 令預設位置(相對路徑)落於其內; 會改變工作目錄, 故只於子行程執行(見runCases)
//keys為組成路徑之鍵, 逐一以locNames建構
export let tryCases = async(WOrm, dir, loc, keys) => {
    let rs = {}
    let run = async(name, opt) => {
        let top = path.join(dir, String(Object.keys(rs).length))
        let d = path.join(top, 'in')
        fs.mkdirSync(d, { recursive: true })
        process.chdir(d)
        let r = 'constructed'
        try {
            await WOrm(opt).close?.()
        }
        catch (err) {
            r = err.constructor === Error ? err.message : `not an Error: ${String(err)}`
        }
        rs[name] = [r, fs.readdirSync(top, { recursive: true }).filter((v) => v !== 'in')]
    }
    for (let key of keys) {
        for (let [v] of locNames) {
            await run(`opt.${key} is ${JSON.stringify(v)}`, { ...loc, [key]: v })
        }
    }
    for (let key of ['url', 'db', 'cl']) {
        for (let [nm, mk] of badVals) {
            await run(`opt.${key} is ${nm}`, { ...loc, [key]: mk() })
        }
        await run(`opt.${key} has a lone surrogate`, { ...loc, [key]: `${loc[key]}\uD800` })
    }
    for (let [nm, mk] of badOpts) {
        await run(`opt is ${nm}`, mk())
    }
    process.chdir(dir)
    return rs
}


//runCode, 於子行程執行code, 其工作目錄為cwd; code內可用WOrm(預設匯出)與tryCases, 指定給r之值以JSON回傳
export let runCode = (src, cwd, code) => {
    let s = `
        let [{ default: WOrm }, { tryCases }] = await Promise.all([import(process.argv[1]), import(process.argv[2])])
        let r = null
        ${code}
        console.log(JSON.stringify(r))`
    let q = spawnSync(process.execPath, ['--input-type=module', '-e', s, src, import.meta.url], { cwd, encoding: 'utf8', timeout: 60000, windowsHide: true })
    if (q.status !== 0 || q.stderr !== '') {
        throw new Error(`child exits with ${q.status} ${q.signal}: ${q.stderr}`)
    }
    return JSON.parse(q.stdout)
}


//rootOf, 測試檔專用之暫存夾
export let rootOf = (name) => fileURLToPath(new URL(`../_tmp/${name}`, import.meta.url))
