import fs from 'fs'
import assert from 'assert'
import { listIdioms } from './tools/typeIdioms.mjs'


//第1204項(rd1204): OR4、OR11~OR16、OR18 手寫之型別判斷改用wsemi之判斷函數(isarr0、isbol、isfun、isestr、isstr、isobj)
//  各站點對一般之值判斷結果與修前相同(wsemi之isbol、isfun、isstr、isestr即typeof比較; isobj與isarr0於不可讀之值回傳false而不拋錯, 本套件各站點之值皆來自本套件自身或已複製之數據);
//  差異限於偽造Symbol.toStringTag之值(isarr0與isobj依內部標籤判型, 修前OR4為Array.isArray、OR18明排除陣列; 見rulebook R31)
//規格句: 下列各檔之手寫型別判斷站點數須等於釘住之數(新增或消失皆使測試失敗, 須回頭逐站判定是否改用wsemi之判斷函數)
//  未列入OR清單之其餘站點(如cvFind之字串判斷、WOrmReladb之typeof object判斷)維持現狀, 列為範圍外, 以各檔站點數釘住

let read = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')
let sites = (f) => listIdioms(read(f)).map((v) => `${v.kind}@${v.line}`)

//各檔釘住之站點數(修後)
let PIN = {
    'WOrmReladb.mjs': 12, //OR4(delAll之scope檢核)已改isarr0, opt本身之判斷已改由chkOpt(R40); 其餘為typeof function 2處、toString.call、typeof label, 與四個寫入函數之Array.isArray各2處(R44: 數據是否為陣列只看Array.isArray, 不用依標籤判型之isarr)
    'cvFind.mjs': 19, //OR13、OR14、OR15、OR18與RD6之訊息(toString.call)已移除; 其餘未列入OR清單(197、393、496、619、625、630、727、747、758、764、795、852、874、1032x2、1050、1063、1125、1161)
    'importModels.mjs': 0, //OR16
    'mergeOptLog.mjs': 0, //OR11
    'genModelsByTabs.mjs': 0, //OR12
    'json5Text.mjs': 0, //前名jsStr.mjs(第1238項改名, 跳脫規則改由wsemi之cvJsStr擁有)
    'getPragmaKeySql.mjs': 0,
    'isModelFileName.mjs': 0,
}


describe('unit-typeidioms', function() {

    describe('掃描器自測(盲點寫法之正例須抓得到, 含CRLF夾具)', function() {
        let cases = [
            ['typeof === string', 'let a = typeof x === \'string\'', 1],
            ['typeof !== function', 'if (typeof f !== \'function\') {}', 1],
            ['字串在左', 'let a = \'boolean\' === typeof x', 1],
            ['雙等號', 'let a = typeof x == \'string\'', 1],
            ['Array.isArray', 'let a = Array.isArray(x)', 1],
            ['Array[\'isArray\']', 'let a = Array[\'isArray\'](x)', 1],
            ['toString.call', 'let a = Object.prototype.toString.call(x) === \'[object Object]\'', 1],
            ['toString.call含空白換行', 'let a = Object.prototype\n    .toString\n    .call(x)', 1],
            ['同行兩個', 'let a = typeof x === \'string\' && typeof y !== \'boolean\'', 2],
            ['CRLF夾具', 'let a = 1\r\nlet b = typeof x === \'function\'\r\nlet c = Array.isArray(y)\r\n', 2],
        ]
        for (let [label, code, n] of cases) {
            it(`抓得到: ${label}`, function() {
                assert.strictEqual(listIdioms(code).length, n)
            })
        }
        it('不誤報: typeof object、undefined、number、instanceof、isarr0等', function() {
            let code = 'let a = typeof x === \'object\' && typeof y === \'undefined\' && typeof z === \'number\' && w instanceof Date\nlet b = isarr0(v) && isfun(f) && isstr(s)\n'
            assert.deepStrictEqual(listIdioms(code), [])
        })
    })

    describe('各檔站點數(釘住)', function() {
        for (let [f, n] of Object.entries(PIN)) {
            it(`${f}: ${n}`, function() {
                assert.ok(fs.existsSync(new URL(`../src/${f}`, import.meta.url)), `${f}不存在(掃描範圍壞掉)`)
                assert.strictEqual(sites(f).length, n, `${f}之手寫型別判斷站點: ${sites(f).join(', ')}`)
            })
        }
    })

})
