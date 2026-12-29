import Sequelize from 'sequelize'
import each from 'lodash-es/each.js'
import get from 'lodash-es/get.js'
import strright from 'wsemi/src/strright.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isfun from 'wsemi/src/isfun.mjs'
import fsCreateFolder from 'wsemi/src/fsCreateFolder.mjs'
import fsWriteText from 'wsemi/src/fsWriteText.mjs'
import setOwnKey from 'wsemi/src/setOwnKey.mjs'
import chkReadable from 'wsemi/src/chkReadable.mjs'
import cvJsKey from 'wsemi/src/cvJsKey.mjs'
import cvJsStr from 'wsemi/src/cvJsStr.mjs'
import getDiag from 'wsemi/src/getDiag.mjs'
import json5Text from './json5Text.mjs'
import isModelFileName from './isModelFileName.mjs'
import { getLoc } from './chkStoreOpt.mjs'


//第1204項(rd1204, rulebook R29): 寫入模型檔之外來文字(表名、欄名、型別名)是資料, 不可信也不保證只含英數;
//本檔不得以字串拼接、權杖取代({name}、{fields})、JSON5文字再解析等方式組出外來文字, 一律經wsemi之cvJsStr、cvJsKey轉為字串字面值(js)或經./json5Text.mjs先建物件再序列化(json)(第1238項起, 跳脫規則之擁有者為wsemi);
//本檔無模組層可變狀態(前版之fieldsAll於呼叫間累積, 後一次呼叫之欄名恰為"DataTypes.<先前用過之型別>"字樣時會被誤取代為程式碼); 有守門測試掃描本檔(test/tools/genGuard.mjs)

//SAFE_KEYS, 本模組診斷摘要safe用到之鍵(errType與errCode由wsemi恆含): name(表名)、type(檔案類型js或json)
const SAFE_KEYS = Object.freeze(['name', 'type'])

//DT_NAMES, 型別名可用之值: sequelize之DataTypes之函數型鍵(含鍵名帶空白者如'DOUBLE PRECISION'; 不含方言命名空間物件如postgres、mssql); 寫入模型檔之型別名只取自此表之鍵(程式庫自身之字串), 不取呼叫端之字串
const DT_NAMES = Object.freeze(Object.keys(Sequelize.DataTypes).filter((k) => isfun(Sequelize.DataTypes[k])))

//MSG_*, 固定詞彙(不回顯呼叫端之值, 以筆數與序號定位)
const MSG_NAME = 'invalid table name: not usable as a file name'
const MSG_TYPE = 'invalid type: not a sequelize DataTypes name'
const MSG_FD = 'invalid fd: can not create the folder'
const MSG_WRITE = 'can not write model file'


//assertReadable, 呼叫端給的值經判斷函數(iseobj)判為無效後之可讀性探針(第557項, R23): 值不可讀(讀取即拋錯, 經wsemi之chkReadable判定)者同步throw固定詞彙invalid <名稱>: must be a readable value
//(本函數無整批reject通道, 其錯誤皆為同步拋出, 如fsCreateFolder失敗), 不被當成型別不符而改用預設或當成型別字串寫入models檔; 可讀而型別不符者回傳(照既有行為); 探針只置於判斷函數回false之後, 有效輸入不多讀
//opt.ownKeys為true者(iseobj之判定: for...in讀取自有鍵與原型鏈, 陷阱拋錯者iseobj回false)多探自有鍵
let assertReadable = (v, name, o = {}) => {
    if (chkReadable(v, o) !== '') {
        throw new Error(`invalid ${name}: must be a readable value`)
    }
}


//getField, 單一欄位之描述(Sequelize Datatypes: https://sequelize.org/v5/manual/data-types.html): type為DT_NAMES之鍵(程式庫自身之字串);
//主鍵且型別為TEXT者改為STRING(STRING => VARCHAR(255); TEXT不可作主鍵)並以notice計數, 由呼叫端於該表寫檔前發出提示(前版以'DataTypes.TEXT'比對'TEXT'而恆為假, 提示與改型別皆不生效, 第1204項RD1)
function getField(type, pk) {
    let notice = pk && type === 'TEXT'
    return {
        notice,
        field: {
            type: notice ? 'STRING' : type,
            primaryKey: !!pk,
            allowNull: !pk,
            autoIncrement: false,
            comment: null,
        },
    }
}

//getEntries, 取各鍵值對之快照(只讀取, 不處理): 讀取即拋錯者(已撤銷之Proxy、ownKeys陷阱、存取器拋錯)於此讀取處捕捉並轉固定詞彙invalid tabs(R23, 共同規則四.2: 拋出之文字由呼叫端之物件決定, 不外帶);
//其後只使用快照(檢查之值即使用之值); 鍵一律轉為字串(類陣列物件之鍵為數字)
let getEntries = (obj) => {
    let es = []
    try {
        each(obj, (v, k) => {
            es.push([String(k), v])
        })
    }
    catch (err) {
        throw new Error('invalid tabs: must be a readable value')
    }
    return es
}

//normFields, 讀取並正規化某表之各欄位型別(快照): 回傳[[欄名, 型別, 是否主鍵], ...];
//讀取即拋錯或不可讀者(欄位型別描述物件之成員為存取器而拋錯、型別值為已撤銷之Proxy等)同步throw固定詞彙invalid tabs, 不當成型別字串寫入models檔(R23);
//全部資料表於寫出任何檔案之前先正規化, 失敗時不留下部分產出
function normFields(kpType) {
    let list = []
    for (let [k, t] of getEntries(kpType)) {
        let pk = false
        if (iseobj(t)) {
            try {
                pk = get(t, 'pk', false)
                let _t = get(t, 'type', null)
                if (_t) {
                    if (!isestr(_t)) {
                        assertReadable(_t, 'tabs', { ownKeys: true }) //描述物件內之型別值亦須可讀(R23): 不可讀者(已撤銷之Proxy等)不被當成[型別名無效], 與型別值直接給於欄位者一致; 字串不多讀
                    }
                    t = _t
                }
            }
            catch (err) {
                throw new Error('invalid tabs: must be a readable value') //欄位型別描述物件之成員為存取器而拋錯(R23, 共同規則四.2)
            }
        }
        else {
            assertReadable(t, 'tabs', { ownKeys: true }) //欄位型別(tabs之成員)不可讀者不當成型別字串寫入models檔(R23)
        }
        list.push([k, t, pk])
    }
    return list
}

//getFields, 由正規化之欄位清單組出各欄位之描述物件(以欄名為自有鍵, 順序同前版: 整數樣式之鍵依JS物件之規則排在前), 並計TEXT主鍵改型別之筆數
function getFields(norm) {
    let fields = {}
    let notices = 0
    for (let [k, t, pk] of norm) {
        let r = getField(t, pk)
        if (r.notice) {
            notices++
        }
        setOwnKey(fields, k, r.field) //鍵為'__proto__'時亦為自有屬性(直接賦值會設定原型, 該欄位即從輸出消失)
    }
    return { fields, notices }
}

//getDtRef, js模型檔內型別之運算式: DataTypes之鍵為識別字者為DataTypes.<鍵>, 否則(如'DOUBLE PRECISION')為DataTypes["<鍵>"]; 鍵取自DT_NAMES(程式庫自身之字串)
let getDtRef = (dt) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(dt) ? `DataTypes.${dt}` : `DataTypes[${cvJsStr(dt, { quote: '"' })}]`

//getJsFields, js模型檔內欄位物件之原始碼(縮排與前版相同; 無欄位者為{}): 欄名一律經cvJsKey轉為字串字面值(明給雙引號), 型別為getDtRef, 其餘為本套件之布林與常數
function getJsFields(fields) {
    let ks = Object.keys(fields)
    if (ks.length === 0) {
        return '{}'
    }
    let rows = ks.map((k) => {
        let f = fields[k]
        return `    ${cvJsKey(k, { quote: '"' })}: {\n        "type": ${getDtRef(f.type)},\n        "primaryKey": ${f.primaryKey},\n        "allowNull": ${f.allowNull},\n        "autoIncrement": false,\n        "comment": null\n    }`
    })
    return `{\n${rows.join(',\n')}\n}`
}

//getJsonModel, json模型檔之內容: 先建物件再序列化(外來文字為物件之值與鍵, 不經字串拼接), 型別為'DataTypes.<鍵>'字串(importModels於讀取時以lodash之get轉為DataTypes並繫結)
function getJsonModel(name, fields) {
    let fl = {}
    for (let k of Object.keys(fields)) {
        setOwnKey(fl, k, { ...fields[k], type: `DataTypes.${fields[k].type}` })
    }
    return json5Text({
        table: name,
        fields: fl,
        options: {
            tableName: name,
        },
    })
}

//getJsModel, js模型檔之內容: 表名(define與tableName兩處)與欄名皆為字串字面值, 型別為DataTypes之運算式(皆經wsemi之cvJsStr、cvJsKey或取自DT_NAMES)
function getJsModel(name, fields) {
    let nm = cvJsStr(name)
    return `module.exports = function(sequelize, DataTypes) {\n    return sequelize.define(${nm}, ${getJsFields(fields)}, {\n        tableName: ${nm}\n    });\n};\n    `
}

/**
 * 由資料表物件生成各資料表的models檔
 *
 * 診斷輸出經第4參數diag(跨套件契約, dspec〈診斷輸出與遮罩〉設計§6.7第6條)：diag須為wsemi之getDiag所回傳之實例(函數且帶brief方法)，由呼叫端以其設定(logDetail、funLog、秘密與safeKeys)建立；
 * 本函數只以下列固定標籤呼叫diag(label, safe, getDetail)與diag.brief(err)，不以呼叫端之值組成label：
 * 'generate file:'(safe為{ name, type }，細節為檔案路徑)、'save file catch'(safe為{ name, type, errType, errCode }，細節為寫檔之錯誤)、
 * 'Can not use TEXT type for primary key. It will change type to STRING automatically.'(無safe)；safe之name為表名、type為'js'或'json'，呼叫端之safeKeys須含'name'、'type'方能保留之(白名單外之鍵由wsemi丟棄)
 * 未給或不合契約者(非函數或無brief)改用本模組之預設出口(wsemi之getDiag，console只輸出固定標籤與摘要，不輸出細節)
 *
 * 寫入模型檔之外來文字(表名、欄名)一律轉為字串字面值(js)或先建物件再序列化(json)，不以字串拼接組出程式碼，表名與欄名含引號、反斜線、換行、U+2028、U+2029等字元亦只是資料(第1204項, R29)；
 * 型別名須為sequelize之DataTypes之鍵(如STRING、INTEGER、'DOUBLE PRECISION'；不接受STRING(100)、DataTypes.STRING等帶引數或帶前綴之寫法)，表名須可作為檔名(wsemi之isFileName，且不含孤立代理碼元)；
 * 有任一不合者整批同步throw固定詞彙(invalid type: not a sequelize DataTypes name、invalid table name: not usable as a file name，不回顯名稱與型別名，以筆數與首個序號定位，含no model file written)，先於建立資料夾與寫出任何檔案
 *
 * 全部模型檔之內容先組好再寫出：建立資料夾失敗同步throw invalid fd: can not create the folder(不寫任何檔)；某檔寫出失敗則先經diag記錄(save file catch)，再同步throw can not write model file (file 第幾個 of 共幾個, 其前已寫出幾個)，
 * 已寫出者不回復、其後之表不寫(前版只記錄而繼續，呼叫端無從得知)；訊息不含路徑與系統錯誤原文
 *
 * fd為undefined或null者為未給而用預設；給了而不是有內容之字串(空字串、數字、物件等)、含孤立代理字元、任一段以點結尾者，於建立資料夾之前同步throw固定詞彙invalid fd: must be a non-empty string、string contains lone surrogate、must not end with a dot(R46)
 *
 * fd、tabs、tabs內之欄位型別與opt不可讀(已撤銷之Proxy、Symbol.toStringTag或ownKeys陷阱拋錯之物件，或成員為存取器而拋錯者)時，於建立資料夾與寫出任何檔案之前同步throw固定詞彙invalid fd、invalid tabs、invalid opt、invalid opt.type: must be a readable value(不含原例外文字；第557項, R23)，
 * 不被當成未給而寫入預設資料夾，亦不把不可讀之值當型別字串寫入models檔；可讀而型別不符者照既有行為
 *
 * @param {String} [fd='./models'] 輸入models儲存的資料夾名稱字串，未給(undefined、null)者為預設'./models'，給了而無效者同步throw
 * @param {Object} [tabs={}] 輸入各資料表物件，預設{}
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.type='js'] 輸入資料表類型字串，可有'js'、'json'，預設'js'
 * @param {Function} [diag] 輸入wsemi之getDiag所回傳之診斷輸出實例，預設為本模組之預設出口
 * @returns {undefined} 無回傳值
 */
function genModelsByTabs(fd, tabs, opt = {}, diag) {
    // console.log('genModelsByTabs')

    //diag, 不合契約者用預設出口
    if (!isfun(diag) || !isfun(diag.brief)) {
        diag = getDiag(undefined, { safeKeys: SAFE_KEYS })
    }
    // console.log('fd', fd)
    // console.log('tabs', tabs)
    // console.log('opt', opt)

    //fd, 未給者(undefined、null)為預設; 給了而不是有內容之字串、不可讀、含孤立代理字元或任一段以點結尾者同步throw invalid fd(R46), 不改用預設而寫入沒有人指定之資料夾; 檢核與建構之opt.fdModels同一份, 其訊息以opt.開頭
    try {
        fd = getLoc('fd', fd, './models')
    }
    catch (err) {
        throw new Error(`invalid ${err.message.slice('invalid opt.'.length)}`)
    }

    //tabs, 判斷函數判為無效(含空物件)後分辨不可讀(R23): 不可讀者同步throw invalid tabs, 不被當成空而靜默不產生任何檔案
    if (!iseobj(tabs)) {
        assertReadable(tabs, 'tabs', { ownKeys: true })
    }

    //type, opt容器本身不可讀(讀其成員即拋錯)者同步throw invalid opt, 成員type為存取器而拋錯者同步throw invalid opt.type(R23, 共同規則四.1、四.2; 皆為固定詞彙)
    let type
    try {
        type = get(opt, 'type')
    }
    catch (err) {
        assertReadable(opt, 'opt')
        throw new Error('invalid opt.type: must be a readable value')
    }
    if (type !== 'js' && type !== 'json') {
        type = 'js'
    }
    //console.log('type', type)

    //讀取全部資料表與欄位型別(快照, 含讀取拋錯與不可讀之拒絕)先於建立資料夾與任何寫檔: 失敗時不留下部分產出(R23)
    let tabList = getEntries(tabs).map(([name, kpType]) => [name, normFields(kpType)])
    let nTabs = tabList.length

    //表名須為可作為檔名之字串(isModelFileName): 有任一不合者整批拒絕(固定詞彙, 不回顯名稱, 以筆數與首個序號定位), 先於建立資料夾與任何寫檔(表名如../x會寫到資料夾外)
    let badNames = []
    tabList.forEach(([name], i) => {
        if (!isModelFileName(name)) {
            badNames.push(i)
        }
    })
    if (badNames.length > 0) {
        throw new Error(`${MSG_NAME} (${badNames.length} of ${nTabs} tables, first at index ${badNames[0]}), no model file written`)
    }

    //型別名須為DT_NAMES之鍵: 有任一不合者整批拒絕(固定詞彙, 不回顯型別名, 以筆數與首個序號定位), 先於建立資料夾與任何寫檔(型別名不再原樣寫入模型檔)
    let nFields = 0
    let badTypes = []
    tabList.forEach(([, norm], i) => {
        norm.forEach(([, t], j) => {
            nFields++
            if (!DT_NAMES.includes(t)) {
                badTypes.push([i, j])
            }
        })
    })
    if (badTypes.length > 0) {
        throw new Error(`${MSG_TYPE} (${badTypes.length} of ${nFields} fields, first at table index ${badTypes[0][0]}, field index ${badTypes[0][1]}), no model file written`)
    }

    //全部模型檔之內容先組好(無診斷輸出、無寫檔), 其後才建立資料夾與寫檔
    let plans = tabList.map(([name, norm]) => {
        let { fields, notices } = getFields(norm)
        let content = type === 'js' ? getJsModel(name, fields) : getJsonModel(name, fields)
        return { name, content, notices }
    })

    //fsCreateFolder, 既有之連結(符號連結、junction)指向資料夾者視為已存在(followLink); 建立失敗(如為既有檔案、無權限)者同步throw固定詞彙, 不寫任何檔(前版忽略其回傳而逐檔寫入失敗)
    let rf = fsCreateFolder(fd, { followLink: true })
    if (rf.error) {
        throw new Error(MSG_FD)
    }

    //dir
    let dir = strright(fd, 1) === '/' ? fd : `${fd}/`

    //each, 逐表寫檔: 寫檔失敗者先記診斷輸出, 再同步throw固定詞彙(已寫出者不回復, 其後之表不寫; 前版只記錄而繼續, 呼叫端無從得知)
    plans.forEach(({ name, content, notices }, k) => {
        for (let i = 0; i < notices; i++) {
            diag('Can not use TEXT type for primary key. It will change type to STRING automatically.')
        }
        let fn = `${dir}${name}.${type}`
        let r = fsWriteText(fn, content) //不拋錯, 失敗時回傳error; 目標為他檔之硬連結時只取代本名稱, 不改到另一名稱之內容
        if (r.error) {
            diag('save file catch', { name, type, ...diag.brief(r.error) }, () => r.error)
            throw new Error(`${MSG_WRITE} (file ${k + 1} of ${nTabs}, ${k} written before it)`)
        }
        diag('generate file:', { name, type }, () => fn)
    })

}


export default genModelsByTabs
