/**
 * 組出sqlcipher設定加密金鑰之敘述: PRAGMA key = '使用者名稱:密碼'
 *
 * 使用者名稱與密碼為呼叫端所給之外來值, 置於SQL字串字面值內, 其中之單引號一律改為兩個單引號(SQL字串字面值唯一之跳脫規則), 使其不會提早結束字面值而使其後之文字成為敘述;
 * 其餘字元(反斜線、換行、雙引號、中文、空白)原樣(SQL字串字面值內無其他跳脫)
 *
 * @ignore
 * @param {String} username 輸入使用者名稱字串
 * @param {String} password 輸入密碼字串
 * @returns {String} 回傳敘述字串
 */
function getPragmaKeySql(username, password) {
    let q = (s) => s.split('\'').join('\'\'')
    return `PRAGMA key = '${q(username)}:${q(password)}'`
}


export default getPragmaKeySql
