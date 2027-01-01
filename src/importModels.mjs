import path from 'path'
import JSON5 from 'json5'
import each from 'lodash-es/each.js'
import get from 'lodash-es/get.js'
import isBoolean from 'lodash-es/isBoolean.js'
import genPm from 'wsemi/src/genPm.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isobj from 'wsemi/src/isobj.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'
import fsReadText from 'wsemi/src/fsReadText.mjs'
import setOwnKey from 'wsemi/src/setOwnKey.mjs'
import requireModel from './requireModel.js'
import isModelFileName from './isModelFileName.mjs'
import { ownErr } from './ownErr.mjs'


//MSG_NAME, 資料表名稱不可作為檔名(含路徑分隔字元、為.或..、含NUL、孤立代理字元等)之固定詞彙(第1204項RD3; 不回顯名稱): 此時不解析路徑、不載入任何檔案
const MSG_NAME = 'invalid model name: not usable as a file name, no model file loaded'


//MSG_READ, 檔案不存在或讀不到之固定訊息, js與json格式相同
const MSG_READ = 'can not read model file'


//匯入資料表設定檔(models)
//
//本模組為系列內匯入model檔之單一實作: w-orm-mdb亦深層引用之(以opt.pk給其主鍵欄名), 勿改簽章或路徑
//
//model內之id欄位須為主鍵, 否則sequelize拒絕匯入(model.js: A column called 'id' was added ... but not marked with 'primaryKey: true')
//原版以modifyModel於[每一次]匯入時無條件重寫呼叫端之model原始檔(逐行trim、刪空行並改為LF)以補上主鍵設定,
//而本套件每次操作(含select、selectByPk)皆匯入一次, 故讀取函數亦改變可被觀察之狀態(規格T9),
//且多行程併發時一方正截斷檔案而另一方讀取, 即讀到空內容並寫回空檔而[永久損毀](已實機重現: 4行程併發, 4/4輪model檔被截為0位元組)
//
//本版改於記憶體內補上主鍵設定, 一律不寫model檔:
//  js格式於呼叫model之定義函數期間暫時包裝sequelize.define, 於定義前補上主鍵欄(opt.pk, 預設id)之primaryKey
//  json格式於解析後、define前補上
//
//型別(DataTypes)一律取自傳入之sequelize實例所屬之類別, 不另引入sequelize: 呼叫端與本套件各裝一份sequelize時, model之型別須與其實例同源


/**
 * 令欄位定義之主鍵欄(pk)為主鍵, 不改動傳入之物件
 * 註: 僅於model完全沒有主鍵設定而有該欄時補上(有id欄而無任何主鍵者sequelize拒絕匯入; 無id欄而無任何主鍵者sequelize自行加上名為id之自增欄, 而資料表並無該欄);
 * model已有其他主鍵時不改動, 否則成為(既有主鍵, pk)之複合主鍵而使主鍵去重失效(原版modifyModel有此缺陷)
 *
 * @ignore
 * @param {Object} attrs 輸入欄位定義物件
 * @param {String} pk 輸入主鍵欄名字串
 * @returns {Object} 回傳欄位定義物件
 */
function patchPk(attrs, pk) {

    //check
    if (!attrs || !Object.prototype.hasOwnProperty.call(attrs, pk)) {
        return attrs
    }

    //check, 已有任一主鍵設定者不改動
    let hasPk = Object.keys(attrs).some((k) => get(attrs[k], 'primaryKey') === true)
    if (hasPk) {
        return attrs
    }

    //col
    let col = attrs[pk]

    //colNew, 欄可為欄位設定物件或直接為型別
    let colNew = isobj(col) && get(col, 'type') !== undefined
        ? { ...col, primaryKey: true }
        : { type: col, primaryKey: true }

    //r, 以setOwnKey設值: 欄名為'__proto__'時直接賦值會設定原型(鍵已存在, 故欄位順序不變)
    let r = { ...attrs }
    setOwnKey(r, pk, colNew)

    return r
}


/**
 * 讀取js格式之model
 * 註: 於呼叫model之定義函數期間暫時以實例自有屬性包裝define, 結束後刪除該屬性即回復原型上之define
 *
 * @ignore
 */
function readJsModel(fn, sequelize, pk) {
    let define = sequelize.define
    sequelize.define = function(name, attrs, options) {
        return define.call(sequelize, name, patchPk(attrs, pk), options)
    }
    try {
        return requireModel(fn, sequelize, sequelize.constructor.DataTypes)
    }
    catch (err) {
        //檔案不存在或讀不到者之原訊息含完整路徑, 改拋固定訊息, 代碼同json格式; 檔案自身拋出者(含其再require之檔不存在)原樣交出
        let r = fsReadText(fn)
        if (r.error && (err?.code === 'MODULE_NOT_FOUND' || err?.code === r.error.code)) {
            throw Object.assign(new Error(MSG_READ, { cause: err }), { code: r.error.code })
        }
        throw err
    }
    finally {
        delete sequelize.define
    }
}


/**
 * 執行讀取json格式model之一步，失敗時改拋固定訊息
 * 註: 原錯誤之訊息可能含檔案內容(JSON5之無效字元、sequelize所指之表名與欄名), 故只置於cause(不可列舉), 供診斷輸出
 *
 * @ignore
 */
function runStep(fun, msg, code) {
    try {
        return fun()
    }
    catch (err) {
        throw Object.assign(new Error(msg, { cause: err }), { code })
    }
}


/**
 * 讀取json格式之model
 * 註: 失敗者一律拋固定訊息, 不含路徑與檔案內容, 以code分辨: 檔案不存在或讀不到為系統錯誤碼(如ENOENT、EISDIR、EACCES), 不是JSON5為E_MODEL_PARSE, 無法定義為model為E_MODEL_DEFINE
 *
 * @ignore
 */
function readJsonModel(fn, sequelize, pk) {

    //j
    let r = fsReadText(fn)
    if (r.error) {
        throw Object.assign(new Error(MSG_READ, { cause: r.cause }), { code: r.error.code })
    }
    let j = r.success

    //s
    let s = runStep(() => JSON5.parse(j), 'invalid model file: must be a valid JSON5 text', 'E_MODEL_PARSE')

    return runStep(() => {

        //抽換DataTypes, 例如將'DataTypes.TEXT'改為DataTypes.TEXT
        each(s.fields, (v) => {
            v.type = get(sequelize.constructor, v.type, null)
        })

        //model, 使用define產生model, 定義前於記憶體內補上主鍵欄之主鍵設定
        return sequelize.define(s.table, patchPk(s.fields, pk), s.options)

    }, 'invalid model file: can not define a model from its content', 'E_MODEL_DEFINE')
}


/**
 * 匯入資料表設定檔
 *
 * 註: 不寫入model檔, 主鍵欄(opt.pk)之主鍵設定於記憶體內補上
 *
 * @param {String} fdModels 輸入models所在資料夾字串
 * @param {Object} sequelize 輸入sequelize實例
 * @param {String} name 輸入資料表名稱字串
 * @param {Object} [opt={}] 輸入設定物件
 * @param {String} [opt.type='js'] 輸入資料表設定檔類型字串，可有'js'、'json'
 * @param {Boolean} [opt.sync=false] 輸入是否將models資料同步至資料庫
 * @param {String} [opt.pk='id'] 輸入主鍵欄名字串，僅於model完全沒有主鍵設定而有該欄時補為主鍵
 * @param {Function} [opt.onLoadErr] 輸入model檔存在而載入失敗(語法錯誤、定義函數拋錯、不合法之JSON等)時所呼叫之函數，於reject之前呼叫，供呼叫端與檔案不存在、同步失敗者區別
 * @param {Function} [opt.onSyncErr] 輸入model已載入而同步至資料庫失敗(無法連線、資料庫拒絕建表等)時所呼叫之函數，於reject之前呼叫
 * @returns {Promise} 回傳Promise，resolve回傳models物件，reject回傳錯誤物件，檔案不存在或讀不到者，與opt.type為'json'而不是JSON5或無法定義為model者，其訊息為不含路徑與檔案內容之固定詞彙，以code分辨(依序為系統錯誤碼、'E_MODEL_PARSE'、'E_MODEL_DEFINE')，原錯誤於不可列舉之cause；opt.type為'js'而檔案自身拋錯者為該錯誤
 */
async function importModels(fdModels, sequelize, name, opt = {}) {

    //type
    let type = get(opt, 'type')
    if (type !== 'js' && type !== 'json') {
        type = 'js'
    }

    //sync
    let sync = get(opt, 'sync')
    if (!isBoolean(sync)) {
        sync = false
    }

    //pk
    let pk = get(opt, 'pk')
    if (!isestr(pk)) {
        pk = 'id'
    }

    //pm
    let pm = genPm()

    //name, 資料表名稱須為可作為檔名之字串(同genModelsByTabs寫出models檔之判定), 否則不組路徑、不載入任何檔案(名稱為../x等者會載入models資料夾外之檔案並執行其內容)
    if (!isModelFileName(name)) {
        pm.reject(ownErr(MSG_NAME))
        return pm
    }

    //file
    let file = `${name}.${type}`

    //fparent
    let fparent = path.resolve(fdModels) + path.sep

    //fn
    let fn = fparent + file

    //import
    let model
    try {
        if (type === 'js') {
            model = readJsModel(fn, sequelize, pk)
        }
        else if (type === 'json') {
            model = readJsonModel(fn, sequelize, pk)
        }
    }
    catch (err) {
        let onLoadErr = get(opt, 'onLoadErr')
        if (isfun(onLoadErr) && fsIsFile(fn, { followLink: true })) {
            onLoadErr()
        }
        pm.reject(err)
        return pm
    }

    //sync
    try {
        if (sync) {
            await model.sync() //{ force: true }
        }
    }
    catch (err) {
        let onSyncErr = get(opt, 'onSyncErr')
        if (isfun(onSyncErr)) {
            onSyncErr()
        }
        pm.reject(err)
        return pm
    }

    //models
    let models = {}
    try {
        //以setOwnKey設值: 名稱為'__proto__'時直接賦值會設定原型而非自有屬性, 該model即不在回傳物件之鍵與值中(第1204項外審)
        setOwnKey(models, model.name, model)
    }
    catch (err) {
        pm.reject(err)
        return pm
    }

    //resolve
    pm.resolve(models)

    return pm
}


export default importModels
