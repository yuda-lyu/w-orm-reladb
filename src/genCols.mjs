//sqlite之生成欄(GENERATED ALWAYS AS)由資料庫計算, 不可給值; 數據帶有者(如自select讀回之列)寫入時略去該欄(R50).
//model檔之欄位定義不帶可辨認之標記, 故由資料庫拒絕時之訊息得知, 記下後重做: 沒有生成欄或未給該欄者不多送任何語句


//gens, 各model已得知之生成欄之屬性名; model屬於單一sequelize實例, 隨其結束
let gens = new WeakMap()


/**
 * 略去數據中已得知之生成欄
 *
 * @ignore
 * @param {Object} md 輸入資料表model物件
 * @param {Object} v 輸入數據物件
 * @returns {Object} 回傳數據物件，沒有此類欄位者為原物件
 */
function omitGen(md, v) {
    let ks = (gens.get(md) ?? []).filter((k) => Object.hasOwn(v, k))
    if (ks.length === 0) {
        return v
    }
    let r = { ...v }
    for (let k of ks) {
        delete r[k]
    }
    return r
}


//getGenCol, 由資料庫拒絕寫入生成欄之訊息取欄名, 其他錯誤為undefined; 拋出之值可為任意值(model之hook所拋), 沒有parent者與讀取即拋錯者皆屬其他錯誤, 令原值照其通道交出
let getGenCol = (err) => {
    try {
        return /^SQLITE_ERROR: cannot (?:INSERT into|UPDATE) generated column "(.*)"$/s.exec(err.parent.message)?.[1]
    }
    catch (e) {
        return undefined
    }
}


/**
 * 由寫入失敗之錯誤得知生成欄；每次得知一欄
 *
 * 註: 以實際送出之列判定，不看先前是否已得知：同一實例上並行之呼叫可能在得知前皆已送出，須各自重做
 * 註: 未送出該欄而仍被拒者為hook或觸發器所寫，不足以證明該資料表之該欄為生成欄，故不再略去，免得其後之寫入漏存該值
 *
 * @ignore
 * @param {Object} md 輸入資料表model物件
 * @param {Array} rows 輸入該次實際送出之數據陣列，即經omitGen者
 * @param {*} err 輸入錯誤值
 * @returns {Boolean} 回傳所送出之數據是否帶有該欄，為true者應略去後重做
 */
function learnGen(md, rows, err) {
    let col = getGenCol(err)
    let k = Object.keys(md.rawAttributes).find((k) => md.rawAttributes[k].field === col)
    if (k === undefined) {
        return false
    }
    let ks = (gens.get(md) ?? []).filter((v) => v !== k)
    let isSent = rows.some((v) => Object.hasOwn(v, k))
    gens.set(md, isSent ? [...ks, k] : ks)
    return isSent
}


export { omitGen, learnGen }
