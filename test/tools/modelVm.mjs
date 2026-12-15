import vm from 'vm'
import Sequelize from 'sequelize'


//載入genModelsByTabs產出之js模型檔於獨立context並以替身sequelize、DataTypes執行, 回傳define之呼叫紀錄與載入環境之全域變化
//替身DataTypes只認sequelize真實DataTypes之鍵(取到不存在之鍵即拋錯), 取到之值為{ dt: 鍵名 }
//載入環境之全域於載入前後逐鍵比對: 產出檔被執行外來文字(如以賦值建立全域變數)即現形為新增之鍵

let DT_KEYS = Object.keys(Sequelize.DataTypes)

let mkDataTypes = () => {
    return new Proxy({}, {
        get: (t, k) => {
            if (typeof k !== 'string') {
                return undefined
            }
            if (DT_KEYS.indexOf(k) < 0) {
                throw new Error('DataTypes has no such key')
            }
            return { dt: k }
        },
    })
}

let runJsModel = (code) => {
    let calls = []
    let ctx = vm.createContext({ module: { exports: {} } })
    let before = Object.getOwnPropertyNames(ctx)
    vm.runInContext(code, ctx, { timeout: 2000, filename: 'model.js' })
    let fn = ctx.module.exports
    if (typeof fn !== 'function') {
        throw new Error('module.exports is not a function')
    }
    let seq = {
        define: (name, attrs, options) => {
            calls.push({ name, attrs, options })
            return {}
        },
    }
    fn(seq, mkDataTypes())
    let after = Object.getOwnPropertyNames(ctx)
    let added = after.filter((k) => before.indexOf(k) < 0)
    return { calls, added }
}

export { runJsModel, DT_KEYS }
