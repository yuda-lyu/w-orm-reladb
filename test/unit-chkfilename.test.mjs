import fs from 'fs'
import assert from 'assert/strict'
import chkFileName from '../src/chkFileName.mjs'


//檔名之檢核(rulebook R40; 不連線, 不寫檔)
//規格句: 路徑之最末段以半形空白結尾者為must not end with a space, 其餘為null; 資料夾之名稱不檢; 最末段依Windows之規則取得, 不隨平台改變
//規格句: 供w-orm-mdb匯入, 本套件只有一份


describe('chkFileName(R40)', function() {

    let BAD = 'must not end with a space'
    let CASES = [
        ['a', null],
        ['a ', BAD],
        ['a  ', BAD],
        [' ', BAD],
        [' a', null],
        ['a b', null],
        ['./x/a.sqlite', null],
        ['./x/a.sqlite ', BAD],
        ['x /a', null],
        ['x \\a', null],
        ['x/a ', BAD],
        ['x\\a ', BAD],
        ['x /', BAD],
        ['x \\', BAD],
        ['x /.', BAD],
        ['c:\\x\\a ', BAD],
        ['c:\\x \\a', null],
        ['\\\\srv\\share\\a ', BAD],
        ['a\u3000', null],
        ['a\u00a0', null],
        ['a\t', null],
        ['a .', null],
        [':memory:', null],
        [':memory: ', BAD],
        ['', null],
    ]

    for (let [v, want] of CASES) {
        it(`${JSON.stringify(v)}: ${want}`, function() {
            assert.equal(chkFileName(v), want)
        })
    }

    it('只有一份: 其他檔不自備同名函數, 亦不另寫該訊息', function() {
        for (let f of fs.readdirSync('./src').filter((v) => /\.mjs$/.test(v) && v !== 'chkFileName.mjs')) {
            let t = fs.readFileSync(`./src/${f}`, 'utf8')
            assert.ok(!/(let|const|function)\s+chkFileName\b/.test(t), f)
            assert.ok(!t.includes(`'${BAD}'`), f)
        }
    })

})
