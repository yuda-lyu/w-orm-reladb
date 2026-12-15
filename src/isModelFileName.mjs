import isFileName from 'wsemi/src/isFileName.mjs'
import chkOrmStr from 'wsemi/src/chkOrmStr.mjs'


/**
 * 判斷是否可作為models檔之檔名主體(資料表名稱)
 *
 * 寫出models檔(genModelsByTabs)與匯入models檔(importModels)共用之單一判定: 須為字串、為wsemi之isFileName所接受之單一路徑段
 * (不含分隔字元、不為'.'與'..'、不含NUL，Windows另含<>:"|?*與控制字元), 且為良構字串(不含孤立代理字元，寫成utf8檔名時會被改寫而指向他檔)；
 * 其餘(含數字等非字串)一律false
 *
 * @ignore
 * @param {*} v 輸入任意值，通常為資料表名稱
 * @returns {Boolean} 回傳判斷布林值
 */
function isModelFileName(v) {
    return isFileName(v) && chkOrmStr(v) === null
}


export default isModelFileName
