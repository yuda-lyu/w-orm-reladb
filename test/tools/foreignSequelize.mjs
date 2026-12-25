import Module from 'module'
import path from 'path'
import Sequelize from 'sequelize'


//另一份sequelize(模擬使用端自己另裝一份者): 與測試所匯入者同版而各自載入, 故其Transaction等類別不是同一個
//作法: 換掉sequelize各檔之模組快取後重新載入, 完成後換回; 方言之檔於建構實例時才載入, 故建構實例亦須於換上期間執行(見mkForeign)


let req = Module.createRequire(path.resolve('package.json'))
let isSeqFile = (k) => /[\\/]node_modules[\\/]sequelize[\\/]/.test(k)

//take, 取出快取內sequelize各檔之模組並自快取移除
let take = () => {
    let ms = {}
    for (let k of Object.keys(req.cache)) {
        if (isSeqFile(k)) {
            ms[k] = req.cache[k]
            delete req.cache[k]
        }
    }
    return ms
}

//within, 換上另一份之模組快取而執行fn, 結束後一律換回
let mods = {}
let within = (fn) => {
    let old = take()
    Object.assign(req.cache, mods)
    try {
        return fn()
    }
    finally {
        mods = take()
        Object.assign(req.cache, old)
    }
}

let Foreign = within(() => req('sequelize'))
if (Foreign === Sequelize || Foreign.Transaction === Sequelize.Transaction) {
    throw new Error('foreignSequelize: not another copy')
}


/**
 * 以另一份sequelize建構實例
 *
 * @param {Object} opt 輸入sequelize之設定物件
 * @returns {Object} 回傳另一份sequelize之實例，由呼叫者關閉
 */
function mkForeign(opt) {
    return within(() => new Foreign(opt))
}


export default mkForeign
