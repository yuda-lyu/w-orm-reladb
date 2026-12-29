const fs = require('fs')
const { createRequire } = require('module')


//codes, 各model檔上次載入時之內容, 鍵為絕對路徑
let codes = new Map()


//readCode, 取檔案內容; 讀不到者(不存在、為資料夾等)為null, 由其後之require依既有方式處置
let readCode = (fn) => {
    try {
        return fs.readFileSync(fn, 'utf8')
    }
    catch (err) {
        return null
    }
}


//載入js格式之model檔並呼叫其定義函數
//註: 不可直接以require(fn)載入: 發布用dist經rollup之commonjs外掛打包時, 引數非字面值之require會被換成必拋[Could not dynamically require]之樁,
//故以Node內建module之createRequire依model檔之絕對路徑產生require函數載入, 其解析與模組快取皆同require
//註: 檔案內容與上次載入時不同者清除該檔之模組快取而重新載入(R45), 令同一行程內改寫model檔後之操作用新定義, 與json格式一致; 相同者沿用快取, 檔案不重複執行.
//只比對model檔自身, 其再require之其他檔不追蹤
//註: fn須為絕對路徑, 呼叫端(本套件與w-orm-mdb之importModels)皆以path.resolve產生; 被w-orm-mdb等深層引用, 勿改簽章或路徑
function requireModel(fn, sequelize, DataTypes) {
    let req = createRequire(fn)
    let code = readCode(fn)
    if (code !== null && codes.get(fn) !== code) {
        delete req.cache[req.resolve(fn)]
    }
    let define = req(fn)
    codes.set(fn, code) //載入成功才記, 失敗者下次再載入
    return define(sequelize, DataTypes)
}

module.exports = requireModel
