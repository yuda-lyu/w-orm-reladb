/* eslint-disable no-new-wrappers */ //包裝物件(new String、new Number、new Boolean)為被測之輸入, 非筆誤
import fs from 'fs'
import assert from 'assert'
import wo from '../src/WOrmReladb.mjs'
import genModelsByTabs from '../src/genModelsByTabs.mjs'
import { chkWf } from '../src/cvFind.mjs'
import { HOSTILE, GIVEN_BAD, NOT_GIVEN, ABSENT, mkRevoked, mkTagThrow, mkKeysThrow, mkGetTrapAll, mkGetTrapStr, msgOf } from './tools/hostile.mjs'


//第557項(rulebook R22、R23)之不連線測試: 建構(opt容器與成員)、genModelsByTabs、chkWf之strictPk、站點盤點(原始碼掃描)
//規格句(共同規則一、二、四): 主鍵[給了而非字串或有限數字]一律拒絕, [未帶]只有undefined、null、空字串; 讀取即拋錯之輸入依原失敗通道(建構與genModelsByTabs為同步throw)拒絕,
//訊息固定詞彙invalid <名稱>: must be a readable value, 不含原例外文字; 判斷函數(isestr、isbol、iseobj、isearr)回false之後才以chkReadable分辨[不可讀]與[型別不符];
//可讀而型別不符者照既有處理(用預設等)、存取器拋錯維持原錯誤文字; 建構之opt與決定儲存位置之五鍵除外, 給了而無效者拒絕(R40, 逐值之全集見unit-storeopt)


let dir = './test/_tmp/readable-unit'
let gm = `${dir}/gm`

let MSG = (k) => `invalid id: not a string or finite number at [data[${k}].id]`
let FIX = (name) => `invalid ${name}: must be a readable value`

//建構之最小有效設定(不連線、不建立任何檔案)
let baseOpt = () => ({ url: 'sqlite://:', db: 'worm', cl: 'users', fdModels: './models', storage: `${dir}/x.sqlite` })

let STR_MEMBERS = ['url', 'db', 'cl', 'fdModels', 'modelType', 'pk', 'storage']
let BOL_MEMBERS = ['autoGenPk', 'useStable', 'useEncryption']
let LOC_MEMBERS = ['url', 'db', 'cl', 'fdModels', 'storage']


describe('建構: opt容器與成員之可讀性(R23)', function() {

    before(function() {
        fs.mkdirSync(dir, { recursive: true })
    })

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        fs.rmSync('./models/zz557.js', { force: true }) //修前版本對不可讀之fd會寫入預設資料夾, 此處保險清除
    })

    for (let m of [...STR_MEMBERS, ...BOL_MEMBERS]) {
        for (let [vn, f] of [['revoked', mkRevoked], ['tagThrow', mkTagThrow]]) {
            it(`opt.${m}為${vn}: 同步throw固定詞彙(不被當成未給而用預設), 不含原例外文字`, function() {
                //R23.1/R23.2: isestr、isbol判為無效後以chkReadable分辨, 不可讀者拒絕
                let o = { ...baseOpt(), [m]: f() }
                assert.throws(() => wo(o), (err) => {
                    assert.strictEqual(msgOf(err), FIX(`opt.${m}`))
                    assert.ok(msgOf(err).indexOf('SECRET') < 0)
                    return true
                })
            })
        }

        it(`opt.${m}為可讀而型別不符之值(ownKeys拋錯、5、new String、null、空字串、${BOL_MEMBERS.includes(m) ? '字串x、new Boolean' : 'true'}): ${LOC_MEMBERS.includes(m) ? '非不可讀, 以給了而無效拒絕; null為未給而用預設' : '照既有行為用預設, 不拒絕'}`, function() {
            //R23.2: 可讀而型別不符者行為不變; 決定儲存位置之鍵依R40拒絕, 其訊息與不可讀者不同
            let vs = [mkKeysThrow(), 5, new String('a'), null, '']
            vs.push(...(BOL_MEMBERS.includes(m) ? ['x', new Boolean(true)] : [true]))
            for (let v of vs) {
                let o = { ...baseOpt(), [m]: v }
                if (LOC_MEMBERS.includes(m) && v !== null) {
                    assert.throws(() => wo(o), (err) => msgOf(err) === `invalid opt.${m}: must be a non-empty string`)
                    continue
                }
                let w = wo(o)
                assert.strictEqual(typeof w.select, 'function')
            }
        })

        it(`opt.${m}為存取器且拋錯: 於讀取處捕捉並轉固定詞彙(不含原例外文字)`, function() {
            //R23.3(共同規則四.2, 主控05:5x更正): 存取器拋出之文字由呼叫端之物件決定(V20), 轉固定詞彙, 照原通道(同步throw)拒絕
            let o = baseOpt()
            Object.defineProperty(o, m, {
                get() {
                    throw new Error('GETTER-SECRET-557-' + m)
                },
                enumerable: true,
            })
            assert.throws(() => wo(o), (err) => msgOf(err) === FIX(`opt.${m}`) && msgOf(err).indexOf('SECRET') < 0)
        })
    }

    it('opt.logging為存取器且拋錯: 同樣轉固定詞彙invalid opt.logging', function() {
        //R23.3: 非判斷函數站點之讀取(=== true), 存取器拋錯亦於讀取處轉固定詞彙
        let o = Object.defineProperty(baseOpt(), 'logging', {
            get() {
                throw new Error('GETTER-SECRET-557')
            },
            enumerable: true,
        })
        assert.throws(() => wo(o), (err) => msgOf(err) === FIX('opt.logging'))
    })

    it('opt本身為已撤銷之Proxy或get陷阱全拋錯者: 同步throw invalid opt固定詞彙', function() {
        //R23.2(共同規則四.1): 容器不可讀, 名稱用容器名opt
        for (let f of [mkRevoked, mkGetTrapAll]) {
            assert.throws(() => wo(f()), (err) => msgOf(err) === FIX('opt') && msgOf(err).indexOf('SECRET') < 0)
        }
    })

    it('opt容器可讀而成員存取拋錯(get陷阱只對字串鍵拋錯, 同存取器拋錯)轉固定詞彙invalid opt.<成員>, 不含原例外文字', function() {
        //R23.3(共同規則四.2)
        assert.throws(() => wo(mkGetTrapStr()), (err) => msgOf(err) === FIX('opt.url') && msgOf(err).indexOf('SECRET') < 0)
    })

    it('opt為可讀之值(標籤拋錯、ownKeys拋錯物件)行為不變(成員讀取不受影響, 建構成功); null為未給, 5以固定詞彙拒絕而不是不可讀', function() {
        //R23.2: 可讀而不合格者照既有處理; opt給了而不是物件者依R40
        assert.strictEqual(typeof wo(Object.assign(mkTagThrow(), baseOpt())).select, 'function')
        assert.strictEqual(typeof wo(null).select, 'function')
        assert.throws(() => wo(5), (err) => err.constructor === Error && msgOf(err) === 'invalid opt: must be an object')
    })

    it('有效輸入不多讀: 建構各成員之讀取次數不超過修前(url 4、db 2、cl 2、fdModels 1、modelType 1、pk 1、storage 5、autoGenPk 1、useStable 2、useEncryption 2)', function() {
        //R23.1: 探針只置於判斷函數回false之後; 修前之次數以HEAD實測(各成員以計數存取器建構, tmp/oro557g/reads.mjs)
        let max = { url: 4, db: 2, cl: 2, fdModels: 1, modelType: 1, pk: 1, storage: 5, autoGenPk: 1, useStable: 2, useEncryption: 2 }
        let vals = { url: 'sqlite://:', db: 'worm', cl: 'users', fdModels: './models', modelType: 'js', pk: 'id', storage: `${dir}/x.sqlite`, autoGenPk: true, useStable: true, useEncryption: false }
        for (let [m, lim] of Object.entries(max)) {
            let n = 0
            let v = vals[m]
            let o = baseOpt()
            Object.defineProperty(o, m, {
                get() {
                    n++
                    return v
                },
                set(x) {
                    v = x
                },
                enumerable: true,
                configurable: true,
            })
            wo(o)
            assert.ok(n >= 1 && n <= lim, `opt.${m}讀取${n}次(上限${lim})`)
        }
    })

    it('不可讀之建構失敗不留任何副作用(不建立storage之檔案與資料夾)', function() {
        //R23.2: 建構同步拋錯、先於任何開檔
        let o = { ...baseOpt(), storage: `${dir}/never/x.sqlite`, cl: mkRevoked() }
        assert.throws(() => wo(o))
        assert.strictEqual(fs.existsSync(`${dir}/never`), false)
    })

})


describe('genModelsByTabs: fd、tabs、opt與欄位型別之可讀性(R23)', function() {

    let name = 'zz557'

    before(function() {
        fs.mkdirSync(dir, { recursive: true })
    })

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        fs.rmSync(`./models/${name}.js`, { force: true }) //修前版本對不可讀之fd會寫入預設資料夾./models, 此處保險清除
    })

    it('有效輸入不變: 產生models檔', function() {
        genModelsByTabs(gm, { [name]: { f1: 'STRING', f2: { type: 'INTEGER', pk: true } } })
        let c = fs.readFileSync(`${gm}/${name}.js`, 'utf8')
        assert.ok(c.indexOf('DataTypes.STRING') >= 0 && c.indexOf('DataTypes.INTEGER') >= 0)
    })

    for (let [vn, f] of [['revoked', mkRevoked], ['tagThrow', mkTagThrow]]) {
        it(`fd為${vn}: 同步throw invalid fd, 不寫入預設資料夾./models`, function() {
            //R23.1: isestr判為無效後分辨不可讀, 不被當成未給而寫入預設./models
            assert.throws(() => genModelsByTabs(f(), { [name]: { f1: 'STRING' } }), (err) => msgOf(err) === FIX('fd'))
            assert.strictEqual(fs.existsSync(`./models/${name}.js`), false, '不得寫入預設資料夾')
        })
    }

    it('fd未給(null、undefined)者用預設資料夾(以空tabs驗證, 不寫檔); 給了而不是有內容之字串者拒絕(R46)', function() {
        for (let v of [null, undefined]) {
            assert.doesNotThrow(() => genModelsByTabs(v, {}))
        }
        for (let v of [5, '', mkKeysThrow()]) {
            assert.throws(() => genModelsByTabs(v, {}), (err) => msgOf(err) === 'invalid fd: must be a non-empty string')
        }
    })

    for (let [vn, f] of Object.entries(HOSTILE)) {
        it(`tabs為${vn}: 同步throw invalid tabs, 不產生任何檔案`, function() {
            //R23.1: iseobj判為無效(含空物件)後分辨不可讀(for...in讀取拋錯者iseobj回false)
            assert.throws(() => genModelsByTabs(`${dir}/gm-tabs-${vn}`, f()), (err) => msgOf(err) === FIX('tabs'))
        })

        it(`tabs之欄位型別為${vn}: 同步throw invalid tabs, 不把不可讀之值當型別字串寫入models檔`, function() {
            //R23.1: getFields之iseobj(t)判為無效後分辨不可讀
            assert.throws(() => genModelsByTabs(`${dir}/gm-field-${vn}`, { [name]: { f1: f() } }), (err) => msgOf(err) === FIX('tabs'))
            assert.strictEqual(fs.existsSync(`${dir}/gm-field-${vn}/${name}.js`), false, '失敗不產生該表之檔案')
        })

        it(`tabs之欄位型別描述物件之type為${vn}: 同樣throw invalid tabs(不報為型別名無效), 不產生任何檔案`, function() {
            //R23.1, 第1204項外審: 描述物件({ type, pk })內之型別值亦須可讀, 與型別值直接給於欄位者一致(前版此路徑之模板內插會拋出原生TypeError)
            assert.throws(() => genModelsByTabs(`${dir}/gm-desc-${vn}`, { [name]: { f1: { type: f(), pk: true } } }), (err) => msgOf(err) === FIX('tabs'))
            assert.strictEqual(fs.existsSync(`${dir}/gm-desc-${vn}/${name}.js`), false, '失敗不產生該表之檔案')
            assert.strictEqual(fs.existsSync(`${dir}/gm-desc-${vn}`), false, '失敗不建立資料夾')
        })
    }

    it('tabs為可讀而型別不符之值(5、null、undefined、空物件、空陣列): 照既有行為不throw、不產生檔案', function() {
        for (let v of [5, null, undefined, {}, []]) {
            assert.doesNotThrow(() => genModelsByTabs(`${dir}/gm-empty`, v))
        }
        assert.deepStrictEqual(fs.readdirSync(`${dir}/gm-empty`), [])
    })

    it('opt為已撤銷之Proxy: 同步throw invalid opt; 為可讀之值(標籤拋錯、ownKeys拋錯、null、5)照既有行為用預設型別', function() {
        //R23.2(共同規則四.1)
        assert.throws(() => genModelsByTabs(`${dir}/gm-opt`, {}, mkRevoked()), (err) => msgOf(err) === FIX('opt'))
        for (let v of [mkTagThrow(), mkKeysThrow(), null, 5]) {
            assert.doesNotThrow(() => genModelsByTabs(`${dir}/gm-opt`, {}, v))
        }
    })

    it('opt.type為存取器且拋錯: 轉固定詞彙invalid opt.type(不含原例外文字)', function() {
        //R23.3(共同規則四.2)
        let o = Object.defineProperty({}, 'type', {
            get() {
                throw new Error('GETTER-SECRET-557-type')
            },
        })
        assert.throws(() => genModelsByTabs(`${dir}/gm-opt`, {}, o), (err) => msgOf(err) === FIX('opt.type'))
    })

    it('tabs之成員為存取器且拋錯、欄位型別描述物件之成員為存取器且拋錯: 轉固定詞彙invalid tabs, 不產生任何檔案', function() {
        //R23.3(共同規則四.2)
        let t1 = Object.defineProperty({}, name, {
            get() {
                throw new Error('GETTER-SECRET-557-tab')
            },
            enumerable: true,
        })
        assert.throws(() => genModelsByTabs(`${dir}/gm-acc1`, t1), (err) => msgOf(err) === FIX('tabs'))
        let t2 = {
            [name]: {
                f1: Object.defineProperty({}, 'type', {
                    get() {
                        throw new Error('GETTER-SECRET-557-type')
                    },
                    enumerable: true,
                })
            }
        }
        assert.throws(() => genModelsByTabs(`${dir}/gm-acc2`, t2), (err) => msgOf(err) === FIX('tabs'))
        let t3 = {
            [name]: Object.defineProperty({}, 'f1', {
                get() {
                    throw new Error('GETTER-SECRET-557-field')
                },
                enumerable: true,
            })
        }
        assert.throws(() => genModelsByTabs(`${dir}/gm-acc3`, t3), (err) => msgOf(err) === FIX('tabs'))
        for (let d of ['gm-acc1', 'gm-acc2', 'gm-acc3']) {
            assert.strictEqual(fs.existsSync(`${dir}/${d}`), false, `${d}: 失敗不建立資料夾`)
        }
    })

    it('多表: 後一表之欄位型別不可讀時整體失敗, 前一表亦不寫出(不留下部分產出), 不建立資料夾', function() {
        //R23(無殘留): 全部資料表先讀取與正規化, 才建立資料夾與寫檔
        let d = `${dir}/gm-multi`
        assert.throws(() => genModelsByTabs(d, { good557: { a: 'STRING' }, [name]: { f: mkRevoked() } }), (err) => msgOf(err) === FIX('tabs'))
        assert.strictEqual(fs.existsSync(d), false)
        genModelsByTabs(d, { good557: { a: 'STRING' }, [name]: { f: 'INTEGER' } })
        assert.deepStrictEqual(fs.readdirSync(d).sort(), [`${name}.js`, 'good557.js'].sort())
    })

})


describe('chkWf之strictPk(R22)', function() {

    let one = (id, strict, withData = false) => chkWf([id === ABSENT ? { name: 'n' } : { id, name: 'n' }], 'id', withData, strict)

    for (let [vn, f] of Object.entries(GIVEN_BAD)) {
        it(`id為${vn}: strictPk為true拒絕(固定詞彙、不回顯值); 預設(false)與第557項以前相同(不拒絕)`, function() {
            assert.deepStrictEqual(one(f(), true), [MSG(0)])
            assert.deepStrictEqual(one(f(), false), [null], '預設行為不變(del使用)')
            assert.deepStrictEqual(one(f(), undefined), [null])
        })
    }

    for (let [vn, f] of Object.entries(NOT_GIVEN)) {
        it(`id為${vn}(未帶): 不論strictPk皆不拒絕(交procPk處置)`, function() {
            assert.deepStrictEqual(one(f(), true), [null])
            assert.deepStrictEqual(one(f(), false), [null])
        })
    }

    it('有效主鍵不拒絕且不被改寫: 字串、有限數字(含0、負數、小數); 包裝物件不拆包裝(見GIVEN_BAD之strObj、numObj)', function() {
        for (let v of ['a', 0, -3, 1.5]) {
            let d = [{ id: v }]
            assert.deepStrictEqual(chkWf(d, 'id', true, true), [null])
            assert.strictEqual(d[0].id, v, '原始值原樣')
        }
        for (let v of [new String('s'), new Number(7)]) {
            let d = [{ id: v }]
            assert.deepStrictEqual(chkWf(d, 'id', false, true), [MSG(0)], '包裝物件為物件, 拒絕')
            assert.strictEqual(d[0].id, v, '不拆包裝、不寫回')
        }
    })

    it('不讀取物件主鍵之任何成員: revoked、tagThrow、ownKeys拋錯者於strictPk皆拒絕(同詞彙), 非strictPk回null而不拋錯(只收原始值, 不拆包裝故不讀標籤)', function() {
        //共同規則一第6點: 物件一律為[給了而非字串或有限數字]; 不拆包裝即不讀取標籤與valueOf
        for (let f of [mkRevoked, mkTagThrow, mkKeysThrow]) {
            assert.deepStrictEqual(one(f(), true), [MSG(0)])
            assert.deepStrictEqual(one(f(), false), [null])
        }
    })

    it('包裝物件之valueOf拋錯: 不呼叫valueOf(strictPk拒絕、非strictPk回null); 主鍵經存取器取得而拋錯: strictPk轉固定詞彙(不含原例外文字); 非strictPk維持原錯誤', function() {
        //R23.3(共同規則四.2): 使用端方法/存取器拋出之文字由呼叫端決定, 不外帶
        let n = 0
        let p = Object.assign(new String('a'), {
            valueOf() {
                n++
                throw new Error('VALUEOF-SECRET-557')
            },
        })
        assert.deepStrictEqual(one(p, true), [MSG(0)])
        assert.deepStrictEqual(one(p, false), [null])
        assert.strictEqual(n, 0, '不拆包裝, 不呼叫valueOf')
        let o = Object.create({
            get id() {
                throw new Error('GETTER-SECRET-557')
            },
        })
        assert.deepStrictEqual(chkWf([o], 'id', false, true), [MSG(0)])
        assert.throws(() => chkWf([o], 'id', false), (err) => msgOf(err) === 'GETTER-SECRET-557')
    })

    it('既有檢核之優先順序不變: 孤立代理碼元與NUL之原因先於型別; 主鍵先於資料', function() {
        assert.deepStrictEqual(one('a\ud800', true), ['invalid id: string contains lone surrogate at [data[0].id]'])
        assert.deepStrictEqual(one('a\0', true), ['invalid id: string contains NUL at [data[0].id]'])
        assert.deepStrictEqual(chkWf([{ id: true, name: 'a\ud800' }], 'id', true, true), [MSG(0)], '主鍵先於資料')
        assert.deepStrictEqual(chkWf([{ id: 'ok', name: 'a\ud800' }], 'id', true, true), ['invalid data: string contains lone surrogate at [data[0].name]'])
    })

    it('逐筆索引與自訂主鍵欄名', function() {
        assert.deepStrictEqual(chkWf([{ id: 'a' }, { id: true }, { id: 'c' }, { id: {} }], 'id', false, true), [null, MSG(1), null, MSG(3)])
        assert.deepStrictEqual(chkWf([{ k: 'a' }, { k: NaN }], 'k', false, true), [null, 'invalid id: not a string or finite number at [data[1].k]'])
    })

})


describe('站點盤點(原始碼掃描, R22、R23)', function() {

    let read = (fp) => fs.readFileSync(fp, 'utf8').replace(/\r\n/g, '\n')
    let src = read('./src/WOrmReladb.mjs')
    let cv = read('./src/cvFind.mjs')
    let gmt = read('./src/genModelsByTabs.mjs')
    let count = (s, re) => (s.match(re) || []).length

    it('建構: 5個決定儲存位置之鍵經pickLoc取原值(由getLoc判定, R40), 其餘5個以判斷函數判定呼叫端值之站點(2個isestr、3個isbol)經pickOpt(單一出口: readOpt讀取該鍵恰一次, 判為無效後才以chkReadable探針; 第1204項V9/V11)', function() {
        let re = /opt\.(\w+) = pickOpt\(optIn, '(\w+)', (isestr|isbol), /g
        let hits = [...src.matchAll(re)].map((m) => [m[3], m[1], m[2]])
        assert.deepStrictEqual(hits.map((v) => v[1]), hits.map((v) => v[2]), '賦值之成員名須與讀取之成員名一致')
        assert.deepStrictEqual(hits.map((v) => v[1]).sort(), [...STR_MEMBERS.filter((k) => !LOC_MEMBERS.includes(k)), ...BOL_MEMBERS].sort())
        assert.strictEqual(hits.filter((v) => v[0] === 'isestr').length, 2)
        assert.strictEqual(hits.filter((v) => v[0] === 'isbol').length, 3)
        let locs = [...src.matchAll(/opt\.(\w+) = pickLoc\(optIn, '(\w+)'\)/g)].map((m) => [m[1], m[2]])
        assert.deepStrictEqual(locs.map((v) => v[0]), locs.map((v) => v[1]), '賦值之成員名須與讀取之成員名一致')
        assert.deepStrictEqual(locs.map((v) => v[0]).sort(), [...LOC_MEMBERS].sort())
        assert.deepStrictEqual([...src.matchAll(/opt\.(\w+) = (?:path\.resolve\()?getLoc\('(\w+)', opt\.(\w+), /g)].map((m) => m.slice(1, 4)).sort(), LOC_MEMBERS.filter((k) => k !== 'storage').sort().map((k) => [k, k, k]))
        assert.strictEqual(count(src, / opt\.storage = getStorage\(opt\.storage\)/g), 1, 'storage另有最末段之檢核, 由getStorage判定')
        assert.strictEqual(count(src, /\bis(?:estr|bol)\(opt\./g), 0, '建構段不得再以opt.<成員>直接餵判斷函數(須經pickOpt)')
        assert.strictEqual(count(src, /\bis(?:estr|bol)\(readOpt\(/g), 0, '建構段不得再於判斷處與探針處各讀取一次(讀兩次: 存取器之副作用與前後不一致)')
        assert.strictEqual(count(src, /readOpt\(optIn, 'logging'\)/g), 1, 'opt.logging之讀取亦經readOpt(讀optIn, 不讀快照)')
        //pickOpt之本體: 單一出口, readOpt讀取一次, 有效即回, 無效才探針(探針讀已取得之值v, 不再讀optIn)
        assert.ok(/let pickOpt = \(optIn, k, isOk, def\) => \{\n\s+let v = readOpt\(optIn, k\)\n\s+if \(isOk\(v\)\) \{\n\s+return v\n\s+\}\n\s+if \(chkReadable\(v\) !== ''\) \{\n\s+throw new Error\(getUnreadableMsg\(`opt\.\$\{k\}`\)\)\n\s+\}\n\s+return def\n\}/.test(src), 'pickOpt之本體')
    })

    it('寫入入口: 4個hasRows判為沒有資料之後先探針(isUnreadableData), 空結果之回傳在選項檢核之後(R37)', function() {
        assert.strictEqual(count(src, /let bRows = hasRows\(data\)\n\s+if \(!bRows && isUnreadableData\(data\)\) \{\n\s+return procUnreadableData\('(insert|insertBulk|save|del)'\)/g), 4)
        assert.strictEqual(count(src, /transaction = viewTx\(transaction\)\n\n\s+\/\/check[^\n]*\n\s+if \(!bRows\) \{\n\s+if \(si !== null\) \{\n\s+getMd\(si\)\n\s+\}\n\s+return /g), 4)
        assert.strictEqual(count(src, /!bRows/g), 8, '除上列兩處外不得另有依有無資料而提前返回者')
        assert.strictEqual(count(src, /!iseobj\(data\) && !isearr\(data\)/g), 0, '不得以iseobj、isearr自行判定有無資料([{}]會被當成沒有資料)')
        for (let mode of ['insert', 'insertBulk', 'save', 'del']) {
            assert.ok(src.indexOf(`return procUnreadableData('${mode}')`) >= 0, mode)
            assert.ok(src.indexOf(`snap('${mode}'`) >= 0, `snap須帶${mode}`)
        }
        assert.strictEqual(count(src, /snap\('(insert|insertBulk|save|del)'/g), 8, 'useStable與非useStable各4處')
        assert.strictEqual(count(src, /return procUnreadableData\(mode\)/g), 1, 'snap之複製拋錯後探針')
    })

    it('option: 於呼叫當下經snapOpt讀取(單一出口, R42), 各入口皆經getOpt取快照之成員; 原寫法get(option, ...)只留於snapOpt內', function() {
        assert.strictEqual(count(src, /\bget\(option, /g), 1, 'get(option,只留snapOpt內一處')
        assert.strictEqual(count(src, /\bgetOpt\(option, '(instance|transaction|returnList|autoInsert)'/g), 16)
        for (let mode of ['select', 'selectByPk', 'insert', 'insertBulk', 'save', 'del', 'delAll']) {
            assert.ok(src.indexOf(`return rejectIn('${mode}', err)`) >= 0, `${mode}之入口階段拒絕經rejectIn`)
        }
    })

    it('chkReadable呼叫之全集(探針唯一出處為wsemi, 不自寫探針)', function() {
        assert.strictEqual(count(src, /\bchkReadable\(/g), 7, 'WOrmReladb.mjs: readOpt、pickOpt、pickLoc、snapOpt、isUnreadableData(2)、snapPk')
        assert.strictEqual(count(cv, /\bchkReadable\(/g), 0, 'cvFind.mjs: normPk不讀取物件、chkWf之strictPk於讀取處捕捉存取器拋錯, 不需探針')
        assert.strictEqual(count(gmt, /\bchkReadable\(/g), 1, 'genModelsByTabs.mjs: assertReadable')
        for (let s of [src, gmt]) {
            assert.ok(s.indexOf('import chkReadable from \'wsemi/src/chkReadable.mjs\'') >= 0)
        }
        assert.strictEqual(count(src + cv + gmt, /probeReadable/g), 0, '不自寫探針')
    })

    it('探針置於判斷函數回false之後: genModelsByTabs之2個iseobj站點; fd由getLoc判定(R46)', function() {
        assert.strictEqual(count(gmt, /fd = getLoc\('fd', fd, '\.\/models'\)/g), 1)
        assert.ok(/if \(!iseobj\(tabs\)\) \{\n\s+assertReadable\(tabs, 'tabs', \{ ownKeys: true \}\)/.test(gmt))
        assert.ok(/else \{\n\s+assertReadable\(t, 'tabs', \{ ownKeys: true \}\)/.test(gmt))
    })

    it('chkWf之strictPk: insert、insertBulk、save傳true, del不傳(第557項以前之行為不變)', function() {
        assert.strictEqual(count(src, /assertRows\(data\)[^\n]*\n\s+let \w+ = chkWf\(Array\.isArray\(data\) \? data : \[data\], opt\.pk, true, true\)/g), 3)
        assert.strictEqual(count(src, /chkWf\(Array\.isArray\(data\) \? data : \[data\], opt\.pk, false\)/g), 1)
    })

    it('selectByPk: 主鍵可讀與否於呼叫當下判定(只及於物件與函數, R42), normPk判無效之後才取用, 不可讀者轉固定詞彙並經rejectIn; genModelsByDB: 展開option拋錯轉固定詞彙', function() {
        assert.ok(/let r0 = normPk\(pk\.v, 'any'\)\n\s+if \(r0\.kind !== 'ok'\) \{\n\s+if \(!pk\.isReadable\) \{\n\s+return rejectIn\('selectByPk', ownErr\(getUnreadableMsg\('pk'\)\)\)\n\s+\}\n\s+return null/.test(src))
        assert.ok(/isObj = pk !== null && \(typeof pk === 'object' \|\| typeof pk === 'function'\)\n\s+return \{ v: pk, isReadable: !isObj \|\| chkReadable\(pk\) === '' \}/.test(src))
        assert.ok(/\.\.\.option,\n\s+\}\n\s+\}\n\s+catch \(err\) \{\n\s+throw ownErr\(getUnreadableMsg\('option'\)\)/.test(src))
    })

    it('snapOpt: 容器不可讀 → option, 存取器拋錯 → option.<成員>(皆固定詞彙之ownErr); 其錯誤由getOpt於取用時拋出', function() {
        assert.ok(/r\[k\] = \{ err: ownErr\(getUnreadableMsg\(chkReadable\(option\) !== '' \? 'option' : `option\.\$\{k\}`\)\) \}\n\s+break/.test(src))
        assert.ok(/let \{ v, err \} = option\[key\]\n\s+if \(err !== undefined\) \{\n\s+throw err/.test(src))
    })

})
