import fs from 'fs'
import net from 'net'
import path from 'path'
import Sequelize from 'sequelize'
import { badVals, tryCases } from './storeOptCases.mjs'


//本檔供unit-storeopt於子行程使用(會改動sequelize、net與工作目錄而不還原)


//watch, 令Sequelize於建立實例時拋錯(移除其種類; 於掛鉤內拋錯不會中止建立), net之connect亦攔下, 皆只記錄而不連線、不開檔
//回傳{ W, conns }: W(opt)建構一個實例, 其close()執行一次select, 令建構成功者用到所採用之設定; conns為各次W之紀錄(建構拋錯者亦佔一項), 每次建立實例記[種類 主機:埠 資料庫, sqlite檔之絕對路徑], 沒有者為[]
export let watch = (WOrm) => {
    let conns = []
    net.Socket.prototype.connect = () => {
        conns.at(-1).push('socket')
        throw new Error('no connection in this test')
    }
    Sequelize.addHook('beforeInit', (cfg, opt) => {
        conns.at(-1).push(`${opt.dialect} ${opt.host}:${opt.port} ${cfg.database}`, opt.storage)
        delete opt.dialect
    })
    let W = (...args) => {
        conns.push([])
        let wo = WOrm(...args)
        return { close: () => wo.select().catch(() => {}) }
    }
    return { W, conns }
}


//tryAll, 逐值建構並回傳{ 案名: [結果, 建出之項目, 連線] }: tryCases之全部案, 其組成路徑之鍵為storage與fdModels; 另加此二鍵之無效值, tryCases只對url、db、cl為之
export let tryAll = async({ W, conns }, dir, loc) => {
    let n0 = conns.length
    let rs = await tryCases(W, dir, loc, ['storage', 'fdModels'])
    for (let key of ['storage', 'fdModels']) {
        for (let [nm, mk] of [...badVals, ['a lone surrogate', () => 'a\uD800']]) {
            let d = path.join(dir, `${key} ${nm}`)
            fs.mkdirSync(d)
            process.chdir(d)
            let r = 'constructed'
            try {
                await W({ ...loc, [key]: mk() }).close()
            }
            catch (err) {
                r = err.message
            }
            rs[`opt.${key} is ${nm}`] = [r, fs.readdirSync(d)]
        }
    }
    process.chdir(dir)
    return Object.fromEntries(Object.entries(rs).map(([k, v], i) => [k, [...v, conns[n0 + i]]]))
}
