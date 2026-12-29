import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import wo from '../src/WOrmReladb.mjs'


//未給精度之DECIMAL欄(rulebook R4、R8; sqlite, 不需外部資料庫): sqlite照存小數而不四捨五入
//規格句: sqlite之裸DECIMAL不限制小數位, 以小數為條件者與以小數為主鍵者皆可用; 給了精度者照其小數位


let fd = path.resolve('./test/_tmp/api-decimal')
let mkModel = (cl, tpPk, tpPrice) => `module.exports = function(sequelize, DataTypes) {\n    return sequelize.define('${cl}', {\n        id: { type: ${tpPk}, primaryKey: true },\n        price: { type: ${tpPrice}, allowNull: true },\n    }, { tableName: '${cl}' })\n}\n`


describe('sqlite 未給精度之DECIMAL欄(R4、R8)', function() {

    before(function() {
        fs.rmSync(fd, { recursive: true, force: true })
        fs.mkdirSync(fd, { recursive: true })
    })

    after(function() {
        fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    })

    let use = async (cl, tpPk, tpPrice) => {
        fs.writeFileSync(path.join(fd, `${cl}.js`), mkModel(cl, tpPk, tpPrice))
        let w = wo({ url: 'sqlite://:', db: 'worm', cl, fdModels: fd, storage: path.join(fd, `${cl}.sqlite`), autoGenPk: false })
        await w.createStorage()
        return w
    }

    it('一般欄: 以小數為條件之select、delAll命中, 數字與字串皆然', async function() {
        let w = await use('decplain', 'DataTypes.STRING', 'DataTypes.DECIMAL')
        await w.insert([{ id: 'a', price: 12.34 }, { id: 'b', price: 12 }])
        for (let price of ['12.34', 12.34, { $gt: 12.3 }]) {
            assert.deepEqual((await w.select({ price })).map((v) => v.id), ['a'], JSON.stringify(price))
        }
        assert.equal((await w.delAll({ price: '12.34' })).nDeleted, 1)
        assert.deepEqual((await w.select()).map((v) => v.id), ['b'])
    })

    it('主鍵欄: 以小數為主鍵者可寫入、查詢與刪除', async function() {
        let w = await use('decpk', 'DataTypes.DECIMAL', 'DataTypes.STRING')
        assert.deepEqual(await w.insert([{ id: 1.5, price: 'x' }, { id: 2, price: 'y' }]), { n: 2, nInserted: 2, ok: 1 })
        assert.equal((await w.selectByPk(1.5)).price, 'x')
        assert.equal((await w.selectByPk('1.5')).price, 'x')
        assert.deepEqual(await w.del([{ id: 1.5 }]), [{ n: 1, nDeleted: 1, ok: 1 }])
        assert.equal(await w.selectByPk(1.5), null)
    })

    it('對照: 給了精度者, 數值字串之小數位超出者拒絕', async function() {
        let w = await use('decprec', 'DataTypes.STRING', 'DataTypes.DECIMAL(10, 1)')
        await w.insert({ id: 'a', price: 12.3 })
        assert.deepEqual((await w.select({ price: 12.3 })).map((v) => v.id), ['a'])
        await assert.rejects(w.select({ price: '12.34' }), /invalid find/)
    })

})
