import Sequelize from 'sequelize'
import isObject from 'lodash-es/isObject.js'
import { isBytes, isBinCol, isNoBytesCol } from './cvBytes.mjs'


//產生寫入語句時對各欄實際存入值之處置(R39): 此時model之setter、驗證與全部hook皆已執行, 所得即存入者, 且只含本次寫出之欄.
//以取代sequelize實例所屬queryGenerator之三個函數為之(該物件為各實例專有), 只及於選項帶WRITE而寫入其所指之model者, 使用端或hook自行以其他model寫入者不變


//WRITE, 本套件寫入時於sequelize選項所帶之標記, 值為所寫入之model; sequelize複製選項時保留Symbol鍵, 故hook將所得之選項轉交其他寫入者亦會帶入, 須以model分辨
const WRITE = Symbol('worm write')


//BytesErr, 位元組值不可存入之錯誤, 僅供內部傳遞: 產生語句時不知該列於輸入陣列之索引, 由呼叫處換為固定詞彙之訊息
class BytesErr extends Error {
    constructor(col, value, row, ind) {
        super('bytes can not be stored')
        this.col = col //欄名(model之屬性名)
        this.value = value //該欄之值
        this.row = row //該列待寫入之值, 鍵為資料庫欄名
        this.ind = ind //該列於語句內之位置
    }
}


//isOf, 所寫入者是否為選項之標記所指之model(含其各scope); 以欄位定義分辨: attrs之容器於單列新增、更新、多列新增各為不同之物件(多列新增者為每次另建), 其內之各欄位定義則為同一物件
let isOf = (options, attrs) => {
    let md = options?.[WRITE]
    let attr = Object.values(attrs ?? {})[0]
    return md !== undefined && attr !== undefined && md.rawAttributes[attr.fieldName] === attr
}


/**
 * 令sequelize實例產生寫入語句時, 依欄位型別處置實際存入之值
 *
 * 1. 文字、數值、日期、布林欄之位元組值拋出BytesErr，不送出語句
 * 2. mssql之二進位欄，單列新增與更新之null以字面值NULL送出：驅動將null宣告為nvarchar，而伺服器不隱含轉為varbinary
 * 3. mssql之二進位欄，多列新增之值換為單列新增時sequelize所送出之位元組：sequelize於該語句不套用欄位型別；單列新增時不換為位元組者(CHAR.BINARY與以字串所寫之型別)不換
 *
 * 註: 有異動者另建新物件，不改寫傳入之列(即model實例之值，寫入後之hook仍讀得原值)
 *
 * @ignore
 * @param {Object} sq 輸入sequelize實例
 * @param {String} dialect 輸入資料庫種類字串
 * @returns {undefined} 無回傳值
 */
function fixWriteSql(sq, dialect) {
    let qg = sq.getQueryInterface().queryGenerator
    let { insertQuery, updateQuery, bulkInsertQuery } = qg

    //toSingle, 取單列新增時所送出之值, 不為位元組者(不換)與SequelizeMethod(literal等)原樣; 由sequelize之型別自行轉換, 令兩者恆同
    //STRING.BINARY欄之物件(日期等, 陣列除外)於單列新增之驗證即被拒絕, 故亦原樣, 由伺服器拒絕
    let toSingle = (v, attr) => {
        if (v instanceof Sequelize.Utils.SequelizeMethod || (attr.type.key === 'STRING' && isObject(v) && !Array.isArray(v))) {
            return v
        }
        let r = qg.format(v, attr, { context: 'INSERT' }, (x) => x)
        return Buffer.isBuffer(r) ? r : v
    }

    //cvRow, 處置一列; 列之鍵為資料庫欄名, attrs之鍵可為屬性名; ind為多列新增之列之位置, 單列者不給
    let cvRow = (row, attrs, ind) => {
        let r = { ...row }
        for (let [k, attr] of Object.entries(attrs)) {
            let f = attr.field || k
            let v = row[f]
            if (isBytes(v)) {
                if (isNoBytesCol(attr.type)) {
                    throw new BytesErr(attr.fieldName, v, row, ind)
                }
                continue
            }
            if (dialect !== 'mssql' || v === undefined || !isBinCol(attr.type)) {
                continue
            }
            if (ind !== undefined) {
                r[f] = toSingle(v, attr)
            }
            else if (v === null) {
                r[f] = Sequelize.literal('NULL')
            }
        }
        return r
    }

    qg.insertQuery = function(table, row, attrs, options, ...rest) {
        return insertQuery.call(this, table, isOf(options, attrs) ? cvRow(row, attrs) : row, attrs, options, ...rest)
    }

    qg.updateQuery = function(table, row, where, options, attrs, ...rest) {
        return updateQuery.call(this, table, isOf(options, attrs) ? cvRow(row, attrs) : row, where, options, attrs, ...rest)
    }

    qg.bulkInsertQuery = function(table, rows, options, attrs, ...rest) {
        return bulkInsertQuery.call(this, table, isOf(options, attrs) ? rows.map((row, i) => cvRow(row, attrs, i)) : rows, options, attrs, ...rest)
    }
}


export default fixWriteSql
export { WRITE, BytesErr }
