import fs from 'fs'
import path from 'path'
import { defineCallSnapSuites } from './api-callsnap.mjs'


//呼叫當下之快照、逐實例之開關、批次之形狀(rulebook R42、R43、R44)於sqlite執行; 使用獨立之暫存storage檔, mssql者由api-mssql.test.mjs引入


let fd = path.resolve('./test/_tmp/api-callsnap-storage')


let getOpt = (ex = {}) => {
    return {
        url: 'sqlite://:',
        db: 'worm',
        cl: 'users',
        fdModels: './models',
        storage: path.join(fd, 'callsnap.sqlite'),
        ...ex,
    }
}


before(function() {
    fs.rmSync(fd, { recursive: true, force: true })
    fs.mkdirSync(fd, { recursive: true })
})


after(function() {
    fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
})


defineCallSnapSuites('sqlite', getOpt)
