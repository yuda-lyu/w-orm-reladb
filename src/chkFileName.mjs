import path from 'path'


/**
 * 檢核檔案路徑之最末段(檔名)不以半形空白結尾，供getLoc之檢核函數使用
 *
 * 註: Windows開檔時去除檔名尾端之空白，而與另一名稱為同一檔；資料夾之名稱不去除，故只檢最末段。依Windows之規則取最末段，不隨平台改變
 * 註: 供w-orm-mdb匯入，與chkStoreOpt.mjs之chkOpt、getLoc同
 *
 * @param {String} v 輸入檔案路徑字串
 * @returns {String|null} 回傳固定原因字串，合格者為null
 */
let chkFileName = (v) => (path.win32.resolve('c:/', v).endsWith(' ') ? 'must not end with a space' : null)


export default chkFileName
