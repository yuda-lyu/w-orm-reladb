# w-orm-reladb
An operator for relational database in nodejs.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-orm-reladb.svg?style=flat)](https://npmjs.org/package/w-orm-reladb) 
[![license](https://img.shields.io/npm/l/w-orm-reladb.svg?style=flat)](https://npmjs.org/package/w-orm-reladb) 
[![npm download](https://img.shields.io/npm/dt/w-orm-reladb.svg)](https://npmjs.org/package/w-orm-reladb) 
[![npm download](https://img.shields.io/npm/dm/w-orm-reladb.svg)](https://npmjs.org/package/w-orm-reladb) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-orm-reladb.svg)](https://www.jsdelivr.com/package/npm/w-orm-reladb)

## 定位
以MSSQL或SQLite為後端之w-orm系列資料庫操作套件

## 何時用 / 不適用
- 適用:以 SQL Server(MSSQL)或 SQLite 檔為後端,依資料表定義檔(models)以 w-orm 系列共用之函數存取
- 適用:需交易(`genTransaction`),或要由既有資料庫反向產生 models(`genModelsByDB`)
- 不適用:PostgreSQL 請用 w-orm-postgresql,MongoDB 請用 w-orm-mongodb,Access `.mdb` 請用 w-orm-mdb
- 不適用:無資料表結構之文件或鍵值儲存,請用 w-orm-lmdb、w-orm-level 或 w-orm-lowdb;只要由既有資料庫產生 models 檔而不操作資料請用 w-auto-sequelize

## API 一覽
<!-- wpt:api:start files=WOrmReladb.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WOrmReladb | [opt], [opt.url], [opt.storage], [opt.useEncryption], [opt.db], [opt.cl], [opt.fdModels], [opt.modelType], [opt.logging], [opt.logDetail], [opt.funLog], [opt.pk], [opt.autoGenPk], [opt.useStable], [opt.connectTimeoutMs], [opt.queryTimeoutMs] | 操作關聯式資料庫 |

<!-- wpt:api:end -->

## Before Installation
> If you need to use encrypted sqlite, you need to manually install `@journeyapps/sqlcipher`, as follows:
>1. Open visual studio code by system administrator.
>2. Open the project folder, and need to make sure the words of path are `ascii` for Python 2.7.
>3. Install `windows-build-tools` into npm global first, and specify with `vs2015`. Use command to install: `npm i -g windows-build-tools --vs2015`.
>4. Install `@journeyapps/sqlcipher` second, use command to install: `npm i @journeyapps/sqlcipher`.

## Installation

### Using npm(ES6 module):

> **Note:** `@journeyapps/sqlcipher` is not compiled into the *.umd file by default, and it is not tied to the dependents for general use in package.json.

```alias
npm i w-orm-reladb
```

> **Note:** `sqlite3` is listed in `optionalDependencies`. When its own install script fails (npm 11 and earlier run it, and it downloads a prebuilt file from GitHub), npm leaves `sqlite3` out and the rest of the installation succeeds; the other databases work without it.
> - The functions reject with `Please install sqlite3 package manually`: `sqlite3` is not installed (its script failed, or the packages were installed with `--omit=optional`). Run `npm i sqlite3`.
> - The functions reject with `Could not locate the bindings file`: `sqlite3` is installed, but its script was not run, as npm 12 does by default. Run `npm approve-scripts sqlite3` and then `npm rebuild sqlite3`.

## 用法

以下以 SQLite 為例,於本機建立 `./demo.sqlite` 與 `./demo-models/`,免任何前置服務。實例之方法為 `select(find, option)`、`selectByPk(pk, option)`、`insert(data, option)`、`insertBulk(data, option)`、`save(data, option)`、`del(data, option)`、`delAll(find, option)`、`createStorage()`、`genModelsByDB(option)`、`genModelsByTabs(fd, tabs, opt)`、`init()`、`genTransaction()`,並發出 `change`、`error` 事件。`genModelsByDB` 之資料庫種類、主機、埠、帳密與 SQLite 檔位置須於其 `option` 給定,不沿用建構時之 `opt.url`、`opt.storage`。`opt.url` 內之帳號與密碼以百分比編碼書寫(`encodeURIComponent(password)`),見 [User name and password in `opt.url`](#user-name-and-password-in-opturl)。

下例用 JSON 格式之 models(`modelType: 'json'`);預設之 `js` 格式為 CommonJS 模組,放在 `package.json` 為 `"type": "module"` 之專案內會載入失敗。

```js
import WOrm from 'w-orm-reladb'

let opt = { url: 'sqlite://:', storage: './demo.sqlite', db: 'worm', cl: 'users', fdModels: './demo-models', modelType: 'json' }
let wo = WOrm(opt)

//依資料表定義產生 ./demo-models/users.json, 再建立資料表
wo.genModelsByTabs(opt.fdModels, { users: { id: { type: 'STRING', pk: true }, name: 'TEXT', value: 'DOUBLE' } }, { type: 'json' })
// => generate file: { name: 'users', type: 'json' }
await wo.createStorage()

console.log(await wo.insert({ id: 'peter', name: 'Peter', value: 123 }))
// => { n: 1, nInserted: 1, ok: 1 }
console.log(await wo.selectByPk('peter'))
// => { id: 'peter', name: 'Peter', value: 123 }
console.log(await wo.select({ value: { $gt: 100 } }))
// => [ { id: 'peter', name: 'Peter', value: 123 } ]
console.log(await wo.del({ id: 'peter' }))
// => [ { n: 1, nDeleted: 1, ok: 1 } ]
```

#### Example for mssql
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-orm-reladb/blob/master/g-mssql.mjs)]
```alias
import wo from 'w-orm-reladb'


let username = 'username'
let password = 'password'
let opt = {
    url: `mssql://${username}:${password}@localhost:1433`,
    db: 'worm',
    cl: 'users',
    fdModels: './models',
    // modelType: 'json',
    // autoGenPk: false,
}

let rs = [
    {
        id: 'id-peter',
        name: 'peter',
        value: 123,
    },
    {
        id: 'id-rosemary',
        name: 'rosemary',
        value: 123.456,
    },
    {
        id: '',
        name: 'kettle',
        value: 456,
    },
]

let rsm = [
    {
        id: 'id-peter',
        name: 'peter(modify)'
    },
    {
        id: 'id-rosemary',
        name: 'rosemary(modify)'
    },
    {
        id: '',
        name: 'kettle(modify)'
    },
]

async function test() {


    //w
    let w = wo(opt)


    //createStorage, create table for mssql
    await w.createStorage()
    console.log('createStorage')


    //genModelsByDB, disable if got models
    // await w.genModelsByDB({
    //     username,
    //     password,
    //     dialect: 'mssql', //default
    //     host: 'localhost', //default
    //     port: 1433, //default
    //     db: opt.db,
    //     fdModels: opt.fdModels,
    // })


    //on
    w.on('change', function(mode, data, res) {
        console.log('change', mode)
    })
    w.on('error', function(mode, data, err) {
        console.log('error', mode, err)
    })


    //delAll
    await w.delAll()
        .then(function(msg) {
            console.log('delAll then', msg)
        })
        .catch(function(msg) {
            console.log('delAll catch', msg)
        })


    //insert
    await w.insert(rs)
        .then(function(msg) {
            console.log('insert then', msg)
        })
        .catch(function(msg) {
            console.log('insert catch', msg)
        })


    //save
    await w.save(rsm, { autoInsert: false })
        .then(function(msg) {
            console.log('save then', msg)
        })
        .catch(function(msg) {
            console.log('save catch', msg)
        })


    //select all
    let ss = await w.select()
    console.log('select all', ss)


    //select
    let so = await w.select({ id: 'id-rosemary' })
    console.log('select', so)


    //select by $and, $gt, $lt
    let spa = await w.select({ '$and': [{ value: { '$gt': 123 } }, { value: { '$lt': 200 } }] })
    console.log('select by $and, $gt, $lt', spa)


    //select by $or, $gte, $lte
    let spb = await w.select({ '$or': [{ value: { '$lte': -1 } }, { value: { '$gte': 200 } }] })
    console.log('select by $or, $gte, $lte', spb)


    //select by $or, $and, $ne, $in, $nin
    let spc = await w.select({ '$or': [{ '$and': [{ value: { '$ne': 123 } }, { value: { '$in': [123, 321, 123.456, 456] } }, { value: { '$nin': [456, 654] } }] }, { '$or': [{ value: { '$lte': -1 } }, { value: { '$gte': 400 } }] }] })
    console.log('select by $or, $and, $ne, $in, $nin', spc)


    //select by equality (there is no pattern matching: filter in memory for substrings)
    let sr = await w.select({ name: 'peter(modify)' })
    console.log('selectEq', sr)


    //del
    let d = []
    if (ss) {
        d = ss.filter(function(v) {
            return v.name !== 'kettle'
        })
    }
    await w.del(d)
        .then(function(msg) {
            console.log('del then', msg)
        })
        .catch(function(msg) {
            console.log('del catch', msg)
        })


}
test()
// createStorage
// change delAll
// delAll then { n: 0, nDeleted: 0, ok: 1 }
// change insert
// insert then { n: 3, nInserted: 3, ok: 1 }
// change save
// save then [
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 0, nInserted: 0, nModified: 0, ok: 1 } //autoInsert=false
//   { n: 1, nInserted: 1, nModified: 0, ok: 1 } //autoInsert=true
// ]
// select all [
//   { id: 'id-peter', name: 'peter(modify)', value: 123 },
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 },
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// select [
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 }
// ]
// select by $and, $gt, $lt [
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 }
// ]
// select by $or, $gte, $lte [
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// select by $or, $and, $ne, $in, $nin [
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 },
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// selectEq [
//   { id: 'id-peter', name: 'peter(modify)', value: 123 }
// ]
// change del
// del then [
//   { n: 1, nDeleted: 1, ok: 1 },
//   { n: 1, nDeleted: 1, ok: 1 }
// ]
```

#### Example of commit transaction for mssql
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-orm-reladb/blob/master/g-mssql-transaction-commit.mjs)]
```alias
import wo from 'w-orm-reladb'


let username = 'username'
let password = 'password'
let opt = {
    url: `mssql://${username}:${password}@localhost:1433`,
    db: 'worm',
    cl: 'users',
    fdModels: './models',
    // modelType: 'json',
    // autoGenPk: false,
}

let rs = [
    {
        id: 'id-peter',
        name: 'peter',
        value: 123,
    },
    {
        id: 'id-rosemary',
        name: 'rosemary',
        value: 123.456,
    },
    {
        id: '',
        name: 'kettle',
        value: 456,
    },
]

let rsm = [
    {
        id: 'id-peter',
        name: 'peter(modify)'
    },
    {
        id: 'id-rosemary',
        name: 'rosemary(modify)'
    },
    {
        id: '',
        name: 'kettle(modify)'
    },
]

async function testCommit() {


    //w
    let w = wo(opt)


    //createStorage, create table for mssql
    await w.createStorage()
    console.log('createStorage')


    //genModelsByDB, disable if got models
    // await w.genModelsByDB({
    //     username,
    //     password,
    //     dialect: 'mssql', //default
    //     host: 'localhost', //default
    //     port: 1433, //default
    //     db: opt.db,
    //     fdModels: opt.fdModels,
    // })


    //on
    w.on('change', function(mode, data, res) {
        console.log('change', mode)
    })
    w.on('error', function(mode, data, err) {
        console.log('error', mode, err)
    })


    //delAll
    await w.delAll()
        .then(function(msg) {
            console.log('delAll then', msg)
        })
        .catch(function(msg) {
            console.log('delAll catch', msg)
        })


    //connState
    let instance = await w.init()
    let transaction = await w.genTransaction()
    let connState = {
        instance, //可由外部初始化共用instance, 可單獨使用不另外給transaction
        transaction, //若外部使用共用之transaction, 亦需使用共用instance
    }
    console.log('init')


    //insert
    await w.insert(rs, connState)
        .then(function(msg) {
            console.log('insert then', msg)
        })
        .catch(function(msg) {
            console.log('insert catch', msg)
        })


    //save
    await w.save(rsm, { ...connState, autoInsert: false })
        .then(function(msg) {
            console.log('save then', msg)
        })
        .catch(function(msg) {
            console.log('save catch', msg)
        })


    //del
    await w.del({ id: 'id-rosemary' }, connState)
        .then(function(msg) {
            console.log('del then', msg)
        })
        .catch(function(msg) {
            console.log('del catch', msg)
        })


    //select all
    let ssBeforeCommit = await w.select({}, connState)
    console.log('select all (before commit)', ssBeforeCommit) //此時select可查到暫時有效的數據
    // => [
    //     { id: 'id-peter', name: 'peter(modify)', value: 123 },
    //     { id: '{random id}', name: 'kettle', value: 456 }
    // ]


    //commit
    await transaction.commit()
    console.log('commit')


    //close
    await instance.close()
    console.log('close')


    //select all
    let ssFinal = await w.select()
    console.log('select all (final)', ssFinal)
    // => [
    //     { id: 'id-peter', name: 'peter(modify)', value: 123 },
    //     { id: '{random id}', name: 'kettle', value: 456 }
    // ]


    //check
    let rPeter = ssFinal.filter((v) => {
        return v.name === 'peter(modify)'
    })
    let bPeter = rPeter?.[0]?.value === 123

    let rRosemary = ssFinal.filter((v) => {
        return v.name === 'rosemary(modify)'
    })
    let bRosemary = rRosemary?.[0]?.value === 123.456

    let rKettle = ssFinal.filter((v) => {
        return v.name === 'kettle'
    })
    let bKettle = rKettle?.[0]?.value === 456

    if (bPeter && !bRosemary && bKettle) {
        console.log('commit success')
    }
    else {
        console.log('commit error')
    }


}
testCommit()
// createStorage
// change delAll
// delAll then { n: 2, ok: 1 }
// init
// change insert
// insert then { n: 3, nInserted: 3, ok: 1 }
// change save
// save then [
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 0, nInserted: 0, nModified: 0, ok: 1 } //autoInsert=false
//   { n: 1, nInserted: 1, nModified: 0, ok: 1 } //autoInsert=true
// ]
// change del
// del then [
//   { n: 1, nDeleted: 1, ok: 1 }
// ]
// select all (before commit) [
//   { id: 'id-peter', name: 'peter(modify)', value: 123 },
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// commit
// close
// select all (final) [
//   { id: 'id-peter', name: 'peter(modify)', value: 123 },
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// commit success
```

#### Example of rollback transaction for mssql
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-orm-reladb/blob/master/g-mssql-transaction-rollback.mjs)]
```alias
import wo from 'w-orm-reladb'


let username = 'username'
let password = 'password'
let opt = {
    url: `mssql://${username}:${password}@localhost:1433`,
    db: 'worm',
    cl: 'users',
    fdModels: './models',
    // modelType: 'json',
    // autoGenPk: false,
}

let rs = [
    {
        id: 'id-peter',
        name: 'peter',
        value: 123,
    },
    {
        id: 'id-rosemary',
        name: 'rosemary',
        value: 123.456,
    },
    {
        id: '',
        name: 'kettle',
        value: 456,
    },
]

let rsm = [
    {
        id: 'id-peter',
        name: 'peter(modify)'
    },
    {
        id: 'id-rosemary',
        name: 'rosemary(modify)'
    },
    {
        id: '',
        name: 'kettle(modify)'
    },
]

async function testRollback() {


    //w
    let w = wo(opt)


    //createStorage, create table for mssql
    await w.createStorage()
    console.log('createStorage')


    //genModelsByDB, disable if got models
    // await w.genModelsByDB({
    //     username,
    //     password,
    //     dialect: 'mssql', //default
    //     host: 'localhost', //default
    //     port: 1433, //default
    //     db: opt.db,
    //     fdModels: opt.fdModels,
    // })


    //on
    w.on('change', function(mode, data, res) {
        console.log('change', mode)
    })
    w.on('error', function(mode, data, err) {
        console.log('error', mode, err)
    })


    //delAll
    await w.delAll()
        .then(function(msg) {
            console.log('delAll then', msg)
        })
        .catch(function(msg) {
            console.log('delAll catch', msg)
        })


    //connState
    let instance = await w.init()
    let transaction = await w.genTransaction()
    let connState = {
        instance, //可由外部初始化共用instance, 可單獨使用不另外給transaction
        transaction, //若外部使用共用之transaction, 亦需使用共用instance
    }
    console.log('init')


    //insert
    await w.insert(rs, connState)
        .then(function(msg) {
            console.log('insert then', msg)
        })
        .catch(function(msg) {
            console.log('insert catch', msg)
        })


    //save
    await w.save(rsm, { ...connState, autoInsert: false })
        .then(function(msg) {
            console.log('save then', msg)
        })
        .catch(function(msg) {
            console.log('save catch', msg)
        })


    //del
    await w.del({ id: 'id-rosemary' }, connState)
        .then(function(msg) {
            console.log('del then', msg)
        })
        .catch(function(msg) {
            console.log('del catch', msg)
        })


    //select all
    let ssBeforeRollback = await w.select({}, connState)
    console.log('select all (before rollback)', ssBeforeRollback) //此時select可查到暫時有效的數據
    // => [
    //     { id: 'id-peter', name: 'peter(modify)', value: 123 },
    //     { id: '{random id}', name: 'kettle', value: 456 }
    // ]


    //rollback
    await transaction.rollback()
    console.log('rollback')


    //close
    await instance.close()
    console.log('close')


    //select all
    let ssFinal = await w.select()
    console.log('select all (final)', ssFinal)
    // => []


    //check
    let rPeter = ssFinal.filter((v) => {
        return v.name === 'peter(modify)'
    })
    let bPeter = rPeter?.[0]?.value === 123

    let rRosemary = ssFinal.filter((v) => {
        return v.name === 'rosemary(modify)'
    })
    let bRosemary = rRosemary?.[0]?.value === 123.456

    let rKettle = ssFinal.filter((v) => {
        return v.name === 'kettle'
    })
    let bKettle = rKettle?.[0]?.value === 456

    if (!bPeter && !bRosemary && !bKettle) {
        console.log('rollback success')
    }
    else {
        console.log('rollback error')
    }


}
testRollback()
// createStorage
// change delAll
// delAll then { n: 0, nDeleted: 0, ok: 1 }
// init
// change insert
// insert then { n: 3, nInserted: 3, ok: 1 }
// change save
// save then [
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 0, nInserted: 0, nModified: 0, ok: 1 } //autoInsert=false
//   { n: 1, nInserted: 1, nModified: 0, ok: 1 } //autoInsert=true
// ]
// change del
// del then [
//   { n: 1, nDeleted: 1, ok: 1 }
// ]
// select all (before rollback) [
//   { id: 'id-peter', name: 'peter(modify)', value: 123 },
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// rollback
// close
// select all (final) []
// rollback success
```

#### Example for sqlite
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-orm-reladb/blob/master/g-sqlite.mjs)]
```alias
import fs from 'fs'
import wo from 'w-orm-reladb'


let username = 'username'
let password = 'password'
let opt = {
    url: `sqlite://${username}:${password}`,
    db: 'worm',
    cl: 'users',
    fdModels: './models',
    // modelType: 'json',
    // autoGenPk: false,
    storage: './worm.sqlite',
}

//因worm.sqlite可能為加密數據, 若有切換useEncryption時得先刪除, 再通過createStorage重新產生
if (fs.existsSync(opt.storage)) {
    fs.unlinkSync(opt.storage)
}

let rs = [
    {
        id: 'id-peter',
        name: 'peter',
        value: 123,
    },
    {
        id: 'id-rosemary',
        name: 'rosemary',
        value: 123.456,
    },
    {
        id: '',
        name: 'kettle',
        value: 456,
    },
]

let rsm = [
    {
        id: 'id-peter',
        name: 'peter(modify)'
    },
    {
        id: 'id-rosemary',
        name: 'rosemary(modify)'
    },
    {
        id: '',
        name: 'kettle(modify)'
    },
]

async function test() {
    //測試sqlite


    //w
    let w = wo(opt)


    //genModelsByDB, disable if got models
    // await w.genModelsByDB({
    //     username,
    //     password,
    //     dialect: 'mssql', //default
    //     host: 'localhost', //default
    //     port: 1433, //default
    //     db: opt.db,
    //     fdModels: opt.fdModels,
    // })


    //createStorage, create table for sqlite
    await w.createStorage()
    console.log('createStorage')


    //on
    w.on('change', function(mode, data, res) {
        console.log('change', mode)
    })
    w.on('error', function(mode, data, err) {
        console.log('error', mode, err)
    })


    //delAll
    await w.delAll()
        .then(function(msg) {
            console.log('delAll then', msg)
        })
        .catch(function(msg) {
            console.log('delAll catch', msg)
        })


    //insert
    await w.insert(rs)
        .then(function(msg) {
            console.log('insert then', msg)
        })
        .catch(function(msg) {
            console.log('insert catch', msg)
        })


    //save
    await w.save(rsm, { autoInsert: false })
        .then(function(msg) {
            console.log('save then', msg)
        })
        .catch(function(msg) {
            console.log('save catch', msg)
        })


    //select all
    let ss = await w.select()
    console.log('select all', ss)


    //select
    let so = await w.select({ id: 'id-rosemary' })
    console.log('select', so)


    //select by $and, $gt, $lt
    let spa = await w.select({ '$and': [{ value: { '$gt': 123 } }, { value: { '$lt': 200 } }] })
    console.log('select by $and, $gt, $lt', spa)


    //select by $or, $gte, $lte
    let spb = await w.select({ '$or': [{ value: { '$lte': -1 } }, { value: { '$gte': 200 } }] })
    console.log('select by $or, $gte, $lte', spb)


    //select by $or, $and, $ne, $in, $nin
    let spc = await w.select({ '$or': [{ '$and': [{ value: { '$ne': 123 } }, { value: { '$in': [123, 321, 123.456, 456] } }, { value: { '$nin': [456, 654] } }] }, { '$or': [{ value: { '$lte': -1 } }, { value: { '$gte': 400 } }] }] })
    console.log('select by $or, $and, $ne, $in, $nin', spc)


    //select by equality (there is no pattern matching: filter in memory for substrings)
    let sr = await w.select({ name: 'peter(modify)' })
    console.log('selectEq', sr)


    //del
    let d = []
    if (ss) {
        d = ss.filter(function(v) {
            return v.name !== 'kettle'
        })
    }
    await w.del(d)
        .then(function(msg) {
            console.log('del then', msg)
        })
        .catch(function(msg) {
            console.log('del catch', msg)
        })


}
test()
// createStorage
// change delAll
// delAll then { n: 0, nDeleted: 0, ok: 1 }
// change insert
// insert then { n: 3, nInserted: 3, ok: 1 }
// change save
// save then [
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 0, nInserted: 0, nModified: 0, ok: 1 } //autoInsert=false
//   { n: 1, nInserted: 1, nModified: 0, ok: 1 } //autoInsert=true
// ]
// select all [
//   { id: 'id-peter', name: 'peter(modify)', value: 123 },
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 },
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// select [
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 }
// ]
// select by $and, $gt, $lt [
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 }
// ]
// select by $or, $gte, $lte [
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// select by $or, $and, $ne, $in, $nin [
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 },
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// selectEq [
//   { id: 'id-peter', name: 'peter(modify)', value: 123 }
// ]
// change del
// del then [
//   { n: 1, nDeleted: 1, ok: 1 },
//   { n: 1, nDeleted: 1, ok: 1 }
// ]
```

#### Example commit transaction for sqlite
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-orm-reladb/blob/master/g-sqlite-transaction-commit.mjs)]
```alias
import fs from 'fs'
import wo from 'w-orm-reladb'


let username = 'username'
let password = 'password'
let opt = {
    url: `sqlite://${username}:${password}`,
    db: 'worm',
    cl: 'users',
    fdModels: './models',
    // modelType: 'json',
    // autoGenPk: false,
    storage: './worm.sqlite',
}

//因worm.sqlite可能為加密數據, 若有切換useEncryption時得先刪除, 再通過createStorage重新產生
if (fs.existsSync(opt.storage)) {
    fs.unlinkSync(opt.storage)
}

let rs = [
    {
        id: 'id-peter',
        name: 'peter',
        value: 123,
    },
    {
        id: 'id-rosemary',
        name: 'rosemary',
        value: 123.456,
    },
    {
        id: '',
        name: 'kettle',
        value: 456,
    },
]

let rsm = [
    {
        id: 'id-peter',
        name: 'peter(modify)'
    },
    {
        id: 'id-rosemary',
        name: 'rosemary(modify)'
    },
    {
        id: '',
        name: 'kettle(modify)'
    },
]

async function testCommit() {


    //w
    let w = wo(opt)


    //createStorage, create table for sqlite
    await w.createStorage()
    console.log('createStorage')


    //genModelsByDB, disable if got models
    // await w.genModelsByDB({
    //     username,
    //     password,
    //     dialect: 'mssql', //default
    //     host: 'localhost', //default
    //     port: 1433, //default
    //     db: opt.db,
    //     fdModels: opt.fdModels,
    // })


    //on
    w.on('change', function(mode, data, res) {
        console.log('change', mode)
    })
    w.on('error', function(mode, data, err) {
        console.log('error', mode, err)
    })


    //delAll
    await w.delAll()
        .then(function(msg) {
            console.log('delAll then', msg)
        })
        .catch(function(msg) {
            console.log('delAll catch', msg)
        })


    //connState
    let instance = await w.init()
    let transaction = await w.genTransaction()
    let connState = {
        instance, //可由外部初始化共用instance, 可單獨使用不另外給transaction
        transaction, //若外部使用共用之transaction, 亦需使用共用instance
    }
    console.log('init')


    //insert
    await w.insert(rs, connState)
        .then(function(msg) {
            console.log('insert then', msg)
        })
        .catch(function(msg) {
            console.log('insert catch', msg)
        })


    //save
    await w.save(rsm, { ...connState, autoInsert: false })
        .then(function(msg) {
            console.log('save then', msg)
        })
        .catch(function(msg) {
            console.log('save catch', msg)
        })


    //del
    await w.del({ id: 'id-rosemary' }, connState)
        .then(function(msg) {
            console.log('del then', msg)
        })
        .catch(function(msg) {
            console.log('del catch', msg)
        })


    //select all
    let ssBeforeCommit = await w.select({}, connState)
    console.log('select all (before commit)', ssBeforeCommit) //此時select可查到暫時有效的數據
    // => [
    //     { id: 'id-peter', name: 'peter(modify)', value: 123 },
    //     { id: '{random id}', name: 'kettle', value: 456 }
    // ]


    //commit
    await transaction.commit()
    console.log('commit')


    //close
    await instance.close()
    console.log('close')


    //select all
    let ssFinal = await w.select()
    console.log('select all (final)', ssFinal)
    // => [
    //     { id: 'id-peter', name: 'peter(modify)', value: 123 },
    //     { id: '{random id}', name: 'kettle', value: 456 }
    // ]


    //check
    let rPeter = ssFinal.filter((v) => {
        return v.name === 'peter(modify)'
    })
    let bPeter = rPeter?.[0]?.value === 123

    let rRosemary = ssFinal.filter((v) => {
        return v.name === 'rosemary(modify)'
    })
    let bRosemary = rRosemary?.[0]?.value === 123.456

    let rKettle = ssFinal.filter((v) => {
        return v.name === 'kettle'
    })
    let bKettle = rKettle?.[0]?.value === 456

    if (bPeter && !bRosemary && bKettle) {
        console.log('commit success')
    }
    else {
        console.log('commit error')
    }


}
testCommit()
// createStorage
// change delAll
// delAll then { n: 0, nDeleted: 0, ok: 1 }
// init
// change insert
// insert then { n: 3, nInserted: 3, ok: 1 }
// change save
// save then [
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 0, nInserted: 0, nModified: 0, ok: 1 } //autoInsert=false
//   { n: 1, nInserted: 1, nModified: 0, ok: 1 } //autoInsert=true
// ]
// change del
// del then [
//   { n: 1, nDeleted: 1, ok: 1 }
// ]
// select all (before commit) [
//   { id: 'id-peter', name: 'peter(modify)', value: 123 },
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// commit
// close
// select all (final) [
//   { id: 'id-peter', name: 'peter(modify)', value: 123 },
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// commit success
```

#### Example rollback transaction for sqlite
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-orm-reladb/blob/master/g-sqlite-transaction-rollback.mjs)]
```alias
import fs from 'fs'
import wo from 'w-orm-reladb'


let username = 'username'
let password = 'password'
let opt = {
    url: `sqlite://${username}:${password}`,
    db: 'worm',
    cl: 'users',
    fdModels: './models',
    // modelType: 'json',
    // autoGenPk: false,
    storage: './worm.sqlite',
}

//因worm.sqlite可能為加密數據, 若有切換useEncryption時得先刪除, 再通過createStorage重新產生
if (fs.existsSync(opt.storage)) {
    fs.unlinkSync(opt.storage)
}

let rs = [
    {
        id: 'id-peter',
        name: 'peter',
        value: 123,
    },
    {
        id: 'id-rosemary',
        name: 'rosemary',
        value: 123.456,
    },
    {
        id: '',
        name: 'kettle',
        value: 456,
    },
]

let rsm = [
    {
        id: 'id-peter',
        name: 'peter(modify)'
    },
    {
        id: 'id-rosemary',
        name: 'rosemary(modify)'
    },
    {
        id: '',
        name: 'kettle(modify)'
    },
]

async function testRollback() {


    //w
    let w = wo(opt)


    //createStorage, create table for sqlite
    await w.createStorage()
    console.log('createStorage')


    //genModelsByDB, disable if got models
    // await w.genModelsByDB({
    //     username,
    //     password,
    //     dialect: 'mssql', //default
    //     host: 'localhost', //default
    //     port: 1433, //default
    //     db: opt.db,
    //     fdModels: opt.fdModels,
    // })


    //on
    w.on('change', function(mode, data, res) {
        console.log('change', mode)
    })
    w.on('error', function(mode, data, err) {
        console.log('error', mode, err)
    })


    //delAll
    await w.delAll()
        .then(function(msg) {
            console.log('delAll then', msg)
        })
        .catch(function(msg) {
            console.log('delAll catch', msg)
        })


    //connState
    let instance = await w.init()
    let transaction = await w.genTransaction()
    let connState = {
        instance, //可由外部初始化共用instance, 可單獨使用不另外給transaction
        transaction, //若外部使用共用之transaction, 亦需使用共用instance
    }
    console.log('init')


    //insert
    await w.insert(rs, connState)
        .then(function(msg) {
            console.log('insert then', msg)
        })
        .catch(function(msg) {
            console.log('insert catch', msg)
        })


    //save
    await w.save(rsm, { ...connState, autoInsert: false })
        .then(function(msg) {
            console.log('save then', msg)
        })
        .catch(function(msg) {
            console.log('save catch', msg)
        })


    //del
    await w.del({ id: 'id-rosemary' }, connState)
        .then(function(msg) {
            console.log('del then', msg)
        })
        .catch(function(msg) {
            console.log('del catch', msg)
        })


    //select all
    let ssBeforeRollback = await w.select({}, connState)
    console.log('select all (before rollback)', ssBeforeRollback) //此時select可查到暫時有效的數據
    // => [
    //     { id: 'id-peter', name: 'peter(modify)', value: 123 },
    //     { id: '{random id}', name: 'kettle', value: 456 }
    // ]


    //rollback
    await transaction.rollback()
    console.log('rollback')


    //close
    await instance.close()
    console.log('close')


    //select all
    let ssFinal = await w.select()
    console.log('select all (final)', ssFinal)
    // => []


    //check
    let rPeter = ssFinal.filter((v) => {
        return v.name === 'peter(modify)'
    })
    let bPeter = rPeter?.[0]?.value === 123

    let rRosemary = ssFinal.filter((v) => {
        return v.name === 'rosemary(modify)'
    })
    let bRosemary = rRosemary?.[0]?.value === 123.456

    let rKettle = ssFinal.filter((v) => {
        return v.name === 'kettle'
    })
    let bKettle = rKettle?.[0]?.value === 456

    if (!bPeter && !bRosemary && !bKettle) {
        console.log('rollback success')
    }
    else {
        console.log('rollback error')
    }


}
testRollback()
// createStorage
// change delAll
// delAll then { n: 0, nDeleted: 0, ok: 1 }
// init
// change insert
// insert then { n: 3, nInserted: 3, ok: 1 }
// change save
// save then [
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 0, nInserted: 0, nModified: 0, ok: 1 } //autoInsert=false
//   { n: 1, nInserted: 1, nModified: 0, ok: 1 } //autoInsert=true
// ]
// change del
// del then [
//   { n: 1, nDeleted: 1, ok: 1 }
// ]
// select all (before rollback) [
//   { id: 'id-peter', name: 'peter(modify)', value: 123 },
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// rollback
// close
// select all (final) []
// rollback success
```

#### Example of sqlcipher for sqlite
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-orm-reladb/blob/master/g-sqlite-encryption.mjs)]
```alias
import fs from 'fs'
import wo from 'w-orm-reladb'


let username = 'username'
let password = 'password'
let opt = {
    url: `sqlite://${username}:${password}`,
    db: 'worm',
    cl: 'users',
    fdModels: './models',
    // modelType: 'json',
    // autoGenPk: false,
    storage: './worm.sqlite',
    useEncryption: true,
}

//因worm.sqlite可能為加密數據, 若有切換useEncryption時得先刪除, 再通過createStorage重新產生
if (fs.existsSync(opt.storage)) {
    fs.unlinkSync(opt.storage)
}

let rs = [
    {
        id: 'id-peter',
        name: 'peter',
        value: 123,
    },
    {
        id: 'id-rosemary',
        name: 'rosemary',
        value: 123.456,
    },
    {
        id: '',
        name: 'kettle',
        value: 456,
    },
]

let rsm = [
    {
        id: 'id-peter',
        name: 'peter(modify)'
    },
    {
        id: 'id-rosemary',
        name: 'rosemary(modify)'
    },
    {
        id: '',
        name: 'kettle(modify)'
    },
]

async function test() {
    //測試加密sqlite
    //安裝@journeyapps/sqlcipher方式：
    //1.visual studio code得使用系統管理員權限開啟
    //2.開啟專案資料夾, 確定路徑內不能含有中文, 否則python2.7無法接受
    //3.先安裝windows-build-tools並指定安裝vs2015, 使用指令安裝至全域: npm i -g windows-build-tools --vs2015
    //4.若切換或重新安裝nodejs, 因全域環境不同, 記得得要重裝windows-build-tools
    //5.安裝@journeyapps/sqlcipher: npm i @journeyapps/sqlcipher


    //w
    let w = wo(opt)


    //genModelsByDB, disable if got models
    // await w.genModelsByDB({
    //     username,
    //     password,
    //     dialect: 'mssql', //default
    //     host: 'localhost', //default
    //     port: 1433, //default
    //     db: opt.db,
    //     fdModels: opt.fdModels,
    // })


    //createStorage, create table for sqlite
    await w.createStorage()
    console.log('createStorage')


    //on
    w.on('change', function(mode, data, res) {
        console.log('change', mode)
    })
    w.on('error', function(mode, data, err) {
        console.log('error', mode, err)
    })


    //delAll
    await w.delAll()
        .then(function(msg) {
            console.log('delAll then', msg)
        })
        .catch(function(msg) {
            console.log('delAll catch', msg)
        })


    //insert
    await w.insert(rs)
        .then(function(msg) {
            console.log('insert then', msg)
        })
        .catch(function(msg) {
            console.log('insert catch', msg)
        })


    //save
    await w.save(rsm, { autoInsert: false })
        .then(function(msg) {
            console.log('save then', msg)
        })
        .catch(function(msg) {
            console.log('save catch', msg)
        })


    //select all
    let ss = await w.select()
    console.log('select all', ss)


    //select
    let so = await w.select({ id: 'id-rosemary' })
    console.log('select', so)


    //select by $and, $gt, $lt
    let spa = await w.select({ '$and': [{ value: { '$gt': 123 } }, { value: { '$lt': 200 } }] })
    console.log('select by $and, $gt, $lt', spa)


    //select by $or, $gte, $lte
    let spb = await w.select({ '$or': [{ value: { '$lte': -1 } }, { value: { '$gte': 200 } }] })
    console.log('select by $or, $gte, $lte', spb)


    //select by $or, $and, $ne, $in, $nin
    let spc = await w.select({ '$or': [{ '$and': [{ value: { '$ne': 123 } }, { value: { '$in': [123, 321, 123.456, 456] } }, { value: { '$nin': [456, 654] } }] }, { '$or': [{ value: { '$lte': -1 } }, { value: { '$gte': 400 } }] }] })
    console.log('select by $or, $and, $ne, $in, $nin', spc)


    //select by equality (there is no pattern matching: filter in memory for substrings)
    let sr = await w.select({ name: 'peter(modify)' })
    console.log('selectEq', sr)


    //del
    let d = []
    if (ss) {
        d = ss.filter(function(v) {
            return v.name !== 'kettle'
        })
    }
    await w.del(d)
        .then(function(msg) {
            console.log('del then', msg)
        })
        .catch(function(msg) {
            console.log('del catch', msg)
        })


}
test()
// createStorage
// change delAll
// delAll then { n: 0, nDeleted: 0, ok: 1 }
// change insert
// insert then { n: 3, nInserted: 3, ok: 1 }
// change save
// save then [
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 0, nInserted: 0, nModified: 0, ok: 1 } //autoInsert=false
//   { n: 1, nInserted: 1, nModified: 0, ok: 1 } //autoInsert=true
// ]
// select all [
//   { id: 'id-peter', name: 'peter(modify)', value: 123 },
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 },
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// select [
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 }
// ]
// select by $and, $gt, $lt [
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 }
// ]
// select by $or, $gte, $lte [
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// select by $or, $and, $ne, $in, $nin [
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 },
//   { id: '{random id}', name: 'kettle', value: 456 }
// ]
// selectEq [
//   { id: 'id-peter', name: 'peter(modify)', value: 123 }
// ]
// change del
// del then [
//   { n: 1, nDeleted: 1, ok: 1 },
//   { n: 1, nDeleted: 1, ok: 1 }
// ]
```

#### Example for genModelsByTabs
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-orm-reladb/blob/master/sp-genModelsByTabs.mjs)]
```alias
import wo from 'w-orm-reladb'


let username = 'username'
let password = 'password'
let opt = {
    url: `mssql://${username}:${password}@localhost:1433`,
    db: 'worm',
    cl: 'users',
    fdModels: './models',
    // modelType: 'json',
    // autoGenPk: false,
}

let fd = opt.fdModels
let tabs = {
    tb1: {
        id: {
            type: 'STRING', //主鍵不能使用TEXT
            pk: true,
        },
        title: 'TEXT',
        price: 'DOUBLE',
        isActive: 'INTEGER',
    },
    tb2: {
        sid: {
            type: 'STRING', //主鍵不能使用TEXT
            pk: true,
        },
        name: 'TEXT',
        size: 'DOUBLE',
        age: 'INTEGER',
    },
    tb3: {
        keyINTEGER: 'INTEGER',
        keyBIGINT: 'BIGINT',
        keyFLOAT: 'FLOAT', //精確度7位
        keyDOUBLE: 'DOUBLE', //精確度15~16位
        keyDECIMAL: 'DECIMAL', //精確度28~29位
        keyDATE: 'DATE',
        keyBOOLEAN: 'BOOLEAN',
        keySTRING: 'STRING',
        keyTEXT: 'TEXT',
    },
}

async function test() {
    //測試使用數據tabs並呼叫genModelsByTabs來產生models


    //w
    let w = wo(opt)


    //genModelsByTabs, 預設產生js格式的設定檔
    w.genModelsByTabs(fd, tabs)


    //genModelsByTabs, 產生json格式的設定檔
    w.genModelsByTabs(fd, tabs, { type: 'json' })


}
test()
// generate file:  ./models/tb1.js
// generate file:  ./models/tb2.js
// generate file:  ./models/tb3.js
// generate file:  ./models/tb1.json
// generate file:  ./models/tb2.json
// generate file:  ./models/tb3.json

// tb1.json
// {
//     table: 'tb1',
//     fields: {
//         id: {
//             type: 'DataTypes.STRING',
//             primaryKey: true,
//             allowNull: false,
//             autoIncrement: false,
//             comment: null,
//         },
//         title: {
//             type: 'DataTypes.TEXT',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//         price: {
//             type: 'DataTypes.DOUBLE',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//         isActive: {
//             type: 'DataTypes.INTEGER',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//     },
//     options: {
//         tableName: 'tb1',
//     },
// }

// tb1.js
// module.exports = function(sequelize, DataTypes) {
//     return sequelize.define('tb1', {
//     "id": {
//         "type": DataTypes.STRING,
//         "primaryKey": true,
//         "allowNull": false,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "title": {
//         "type": DataTypes.TEXT,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "price": {
//         "type": DataTypes.DOUBLE,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "isActive": {
//         "type": DataTypes.INTEGER,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     }
// }, {
//         tableName: 'tb1'
//     });
// };

// tb2.json
// {
//     table: 'tb2',
//     fields: {
//         sid: {
//             type: 'DataTypes.STRING',
//             primaryKey: true,
//             allowNull: false,
//             autoIncrement: false,
//             comment: null,
//         },
//         name: {
//             type: 'DataTypes.TEXT',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//         size: {
//             type: 'DataTypes.DOUBLE',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//         age: {
//             type: 'DataTypes.INTEGER',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//     },
//     options: {
//         tableName: 'tb2',
//     },
// }

// tb2.js
// module.exports = function(sequelize, DataTypes) {
//     return sequelize.define('tb2', {
//     "sid": {
//         "type": DataTypes.STRING,
//         "primaryKey": true,
//         "allowNull": false,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "name": {
//         "type": DataTypes.TEXT,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "size": {
//         "type": DataTypes.DOUBLE,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "age": {
//         "type": DataTypes.INTEGER,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     }
// }, {
//         tableName: 'tb2'
//     });
// };
    
// tb3.json
// {
//     table: 'tb3',
//     fields: {
//         keyINTEGER: {
//             type: 'DataTypes.INTEGER',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//         keyBIGINT: {
//             type: 'DataTypes.BIGINT',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//         keyFLOAT: {
//             type: 'DataTypes.FLOAT',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//         keyDOUBLE: {
//             type: 'DataTypes.DOUBLE',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//         keyDECIMAL: {
//             type: 'DataTypes.DECIMAL',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//         keyDATE: {
//             type: 'DataTypes.DATE',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//         keyBOOLEAN: {
//             type: 'DataTypes.BOOLEAN',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//         keySTRING: {
//             type: 'DataTypes.STRING',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//         keyTEXT: {
//             type: 'DataTypes.TEXT',
//             primaryKey: false,
//             allowNull: true,
//             autoIncrement: false,
//             comment: null,
//         },
//     },
//     options: {
//         tableName: 'tb3',
//     },
// }

// tb3.js
// module.exports = function(sequelize, DataTypes) {
//     return sequelize.define('tb3', {
//     "keyINTEGER": {
//         "type": DataTypes.INTEGER,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "keyBIGINT": {
//         "type": DataTypes.BIGINT,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "keyFLOAT": {
//         "type": DataTypes.FLOAT,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "keyDOUBLE": {
//         "type": DataTypes.DOUBLE,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "keyDECIMAL": {
//         "type": DataTypes.DECIMAL,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "keyDATE": {
//         "type": DataTypes.DATE,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "keyBOOLEAN": {
//         "type": DataTypes.BOOLEAN,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "keySTRING": {
//         "type": DataTypes.STRING,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     },
//     "keyTEXT": {
//         "type": DataTypes.TEXT,
//         "primaryKey": false,
//         "allowNull": true,
//         "autoIncrement": false,
//         "comment": null
//     }
// }, {
//         tableName: 'tb3'
//     });
// };
```

## Behaviour and breaking changes

### User name and password in `opt.url`

Write the user name and the password percent-encoded; the constructor decodes both. The `pg` and `mongodb` drivers read their connection strings the same way:

```alias
let opt = {
    url: `mssql://${encodeURIComponent(username)}:${encodeURIComponent(password)}@localhost:1433`,
}
```

- Letters and digits stay as they are. `%`, `:` and `@` have to be encoded (`%25`, `%3A`, `%40`); other characters (`/`, `?`, `#`, `+`, a space, non-ASCII text) may be encoded.
- The only `@` in the url is the one in front of the host, and the only `://` is the one after the database type. An encrypted sqlite url (`opt.useEncryption`) has no host and therefore no `@`: `sqlite://<user>:<password>`. The key of the file is `<user>:<password>` after decoding.
- A user name or a password that cannot be decoded, or that contains a `NUL` character after decoding, an `@` too many or too few, and a second `://` make the constructor throw `invalid username or password in opt.url`. The message does not show the values.
- The host and the port are not decoded. A sqlite url without `opt.useEncryption` uses no user name and no password: what follows `sqlite://` is neither checked nor decoded, and `sqlite://` alone is enough.
- `option.username` and `option.password` of `genModelsByDB` are not part of a url: give the plain values, they are **not** decoded.

### `insert` with `option.returnList`

An aggregate count answers "how many rows were new", but not **which ones** — and the latter is what deduplication actually needs, when only new rows should trigger an expensive downstream action. Setting `returnList` hands back the per row verdict that `insert` already computes internally:

```alias
let rs = await w.insert(data, { returnList: true })
// => [ { n: 1, nInserted: 1, ok: 1 }, { n: 1, nInserted: 0, ok: 1 }, ... ]
let fresh = data.filter((v, k) => rs[k].nInserted === 1)
```

The returned array is the same length as the input and in the same order. Each element carries `n: 1` and `ok: 1` — any failure in `insert` is a batch level error and rejects, so a per row element never reports a failure. `rs.filter(v => v.nInserted === 1).length` equals the `nInserted` of the default aggregate form, and invalid input returns `[]` instead of the aggregate empty result.

The switch is static: the shape is decided solely by the value you write at the call site, never by the data or by what happened at run time. Treat the two values as two separate contracts and do not share result handling code between call sites that use different ones.

### `insert` and `insertBulk`

Both write rows that do not yet exist, both return `{ n, nInserted, ok }`, and both are all or nothing when you give them several rows. They differ in what happens when a primary key already exists, so `insertBulk` is **not** a faster `insert`:

| Situation | `insert` | `insertBulk` |
|---|---|---|
| Primary key already exists | that row is skipped, the batch still returns `ok: 1` | the whole call **rejects, and not a single row is written** |
| Duplicate primary keys inside one batch | only the first one counts toward `nInserted` | treated as a conflict, the whole call rejects |
| Another constraint is violated (a unique column; on sqlite also `CHECK`, `NOT NULL` and triggers) | the whole call **rejects, and not a single row is written** (two exceptions, see below) | the same |
| A row in the middle fails (validation, timeout, lost connection) | the whole call rejects and nothing is written (two exceptions, see below) | the same |
| `nInserted` | rows actually inserted, `0 ≤ nInserted ≤ n` | equals `n` whenever the call succeeds |
| Use it for | ordinary writes against a table that may already hold data | bulk import where no conflict is expected |

With no conflict the two are indistinguishable, so you may swap them under that assumption — and if the assumption is wrong, `insertBulk` tells you by rejecting rather than silently skipping.

**What "already exists" means.** Only the primary key counts. After a conflict `insert` looks the key up, and a row that is outside the `defaultScope` of the model or that is soft deleted (`paranoid`) still occupies its key, so it is skipped as well. Any other conflict rejects with the error object of `sequelize`. Its `message` is often only `Validation error`; the cause given by the database is in `err.parent.message`:

```alias
try {
    await w.insert({ id: 'b', email: 'user@example.com' }) // the e-mail is already used by another row
}
catch (err) {
    console.log(err.message) // Validation error
    console.log(err.parent && err.parent.message) // SQLITE_CONSTRAINT: UNIQUE constraint failed: users.email
}
```

`insertBulk` is considerably faster, because `insert` has to write row by row to report an exact `nInserted`; a row that already exists costs `insert` a second statement, the look-up of its key. Measured on Windows 11 / Node 26 / sequelize 6 on a machine that was running other work, so read the ratios rather than the absolute times (median of 3 runs; 5000 rows on mssql: one run):

| Rows | Case | sqlite | mssql |
|---|---|---|---|
| 1000 | `insert`, all rows new | 427 ms | 2579 ms |
| 1000 | `insert`, all rows already exist | 1265 ms | 5917 ms |
| 1000 | `insertBulk`, all rows new | 27 ms | 130 ms |
| 5000 | `insert`, all rows new | 1900 ms | 11627 ms |
| 5000 | `insert`, all rows already exist | 5899 ms | 32809 ms |
| 5000 | `insertBulk`, all rows new | 73 ms | 915 ms |

The all-or-nothing guarantee is provided by a transaction, not by the batch statement alone: mssql splits a large batch into several statements because of its bind parameter limit, so without one an interrupted batch would leave earlier rows behind. When you pass `option.transaction`, a SAVEPOINT is used instead, so a failure rolls back only this call and leaves the rest of your transaction untouched; whether it is committed stays your decision. The transaction you pass may itself be a nested one of `sequelize`. `insert` of a single row needs no transaction of its own: one statement is already all or nothing.

What to know about these transactions:

- **Let a call settle before you commit or roll back the transaction you passed to it.** Otherwise the call can reject half way and leave a part of its rows.
- **A transaction that has ended is refused by every function that writes.** If the transaction in `option.transaction`, or any transaction it is nested in, has already been committed or rolled back, `insert` (one row or several), `insertBulk`, `save`, `del` and `delAll` reject before anything is changed, and the `error` event is emitted once (`commit has been called on this transaction(<id>), you can no longer use it`, or `rollback has been …`). `save` and `del` reject as a whole here; they do not report it row by row. `select` and `selectByPk` do not check the outer transactions.
- **Rolling back a nested transaction that had a nested transaction of its own** goes back only to the start of the latest inner one, because `sequelize` 6 gives both the same savepoint name. This holds for every row written before that point, no matter who wrote it. Roll back the outermost transaction if all of it has to be undone.
- **Two exceptions.** `insert` of several rows does not use a transaction on an encrypted sqlite file (`opt.useEncryption`, the driver does not support it) and on `postgres` (one failed statement invalidates the whole transaction there, so existing rows could not be skipped; not tested, use `w-orm-postgresql`). The rows before the failing one stay written in these two cases. `insertBulk` on an encrypted sqlite file is a single statement and stays all or nothing.
- **Locks are held until the whole batch ends.** Others who write to the same sqlite file, or to the same range of an mssql table, wait, and fail when they reach the limits of [Waiting limits](#waiting-limits). Split very large batches.
- **Deadlocks on mssql** (error 1205) are handled by doing the whole batch again, at most 3 times in total. Inside **your** transaction this is not possible: the server has rolled back all of it, so you have to redo the transaction yourself. `mysql` and `mariadb` were not tested and are not redone; nothing was written, so you can call again.
- **A commit whose reply is lost** (the connection breaks at that moment) rejects although every row is written; nothing can tell the two cases apart. Calling `insert` again with the same primary keys is safe (the rows are skipped, `nInserted: 0`). If the keys were generated for you, look before you call again, because new keys would be generated.
- **A commit that fails** (on sqlite `SQLITE_BUSY`, when another connection keeps a read open for longer than the waiting limit) writes nothing, and the connection of that transaction is closed, so you can call again. If the transaction is yours and its `commit()` fails, close the instance (`instance.close()`): its connection would keep the lock.
- When a commit or a rollback fails, `sequelize` itself prints one line with `console.warn`. It does not pass through `opt.funLog`.
- **The connection of the transaction is closed before the call returns** on sqlite. When no instance made by `init()` is open, the file can be moved or deleted right away. If the connection cannot be closed, because a hook has left a prepared statement open on `options.transaction.connection`, the call still returns its result and writes one diagnostic line `sequelize close failed`, but the file stays in use until the hook's own code finalizes the statement and closes that connection. When the connection belongs to a transaction of yours whose `commit()` or `rollback()` failed, finalizing the statement is enough: `instance.close()` then closes it. Called before that, `instance.close()` rejects with `SQLITE_BUSY`, and you have to call it once more after the statement is finalized. When your transaction ends successfully, finalize the statement **before** the transaction ends: otherwise closing its connection fails with an uncaught exception, and `instance.close()` does not close it later, so the hook has to close that connection itself. While such a statement is still reading, later writes to the file fail with `SQLITE_BUSY`, so the hook itself has to call `finalize()` on every statement it prepares.
- **Hooks of the model** (`beforeCreate` and others) can run more than once for the same row, because a row or a batch may be tried again. Do not put an action into a hook that must happen only once.
- **A hook that reads or writes the database** has to pass `options.transaction` (the second argument of the hook) to its own queries. The rows of a batch are written on another connection than the one `sequelize` uses for a query without a transaction, so such a query waits for the locks of the batch while the batch waits for the hook, until the [waiting limit](#waiting-limits) is reached and the whole call rejects (what the hook has written by itself before that stays). On sqlite a read does not wait, but it does not see the rows of the batch.
- **A hook may open nested transactions** on `options.transaction` (`findOrCreate` of `sequelize` does so by itself), as deep as it likes. When the call rejects, what the hook wrote in them is undone together with the rows of the call; the exception is `insert` of a single row, `save`, `del` and `delAll`, which open no transaction of their own. When you roll back the nested transaction you passed to the call, what the hook wrote is undone as well; this includes the read hooks (`beforeFind`) of `select`, `selectByPk` and `save`.
- **`options.transaction` inside a hook is not the object you passed** as `option.transaction`; your own object keeps its `id`, `name` and `savepoints`.
  - `insert` of a single row, `save`, `del`, `delAll`, `select` and `selectByPk`: it is a stand-in for your transaction. Its connection, its state, `afterCommit`, `commit` and `rollback` are those of your transaction, and properties you have put on your transaction can be read from it. It has another `id`: do not recognize your transaction by `===` or by `id`, and do not store properties on it, because they do not reach your object. The same holds where a batch opens no savepoint: `insert` of several rows on `postgres`, and `insert` and `insertBulk` on an encrypted sqlite file.
  - `insert` of several rows and `insertBulk`: it is the savepoint of that call. What a hook registers on it with `afterCommit` runs before the call returns, and a later rollback of your transaction does not take it back. `commit` and `rollback` end the savepoint only, and properties you have put on your transaction cannot be read from it. For work that has to wait for your commit, register `afterCommit` on your own transaction.
- **A hook that throws after the row was written** (`afterCreate` and others) makes `insert` of a single row reject although the row stays, because no transaction is used there. If that hook throws a `UniqueConstraintError`, with one row or with several, the row is taken for one that already existed: the call resolves, the row stays and `nInserted` is one too low.
- **The primary key has to be stored as you give it.** A setter on the primary key column, or a `beforeCreate` that rewrites the key, is not supported: the look-up of an existing key uses the value you passed.
- **`PRIMARY KEY ON CONFLICT ROLLBACK`** (sqlite) is not supported by `insert` of several rows: a key conflict makes the database itself roll back the whole transaction, so the call may reject and leave a part of the rows.

### Rows, fields and `nModified` of a write

**Every item of the array is one row.**

| `data` | `insert`, `insertBulk`, `save` | `del` |
|---|---|---|
| `[row, row]`: the same object twice, without a primary key | two rows, each with a key of its own; with `opt.autoGenPk: false` the call rejects. Your object is not changed | each item reports `ok: 0` |
| `[{}]` | one row without a primary key: a key is generated and the row is written; with `opt.autoGenPk: false` the call rejects | the row reports `ok: 0` |
| two rows with the same primary key | `insert` writes the first and skips the others, `insertBulk` rejects, `save` applies them in order, so the last value given for a field wins | the first deletes the row, the others report `nDeleted: 0` and `ok: 1` |
| an item that is not an object: `null`, a number, a string, an array, a `Date`, a `Map` | the call rejects before anything is written, with `invalid data[<index>]: must be an object` (the first such item); the `error` event is emitted once, whatever `opt.autoGenPk` is | that item reports `ok: 0` |
| `{}`, `[]`, `[null]`, `null`, a string, a number | no data: the empty result | `[]` |

A row is an object with own fields; instances of a class and objects without a prototype are rows, too. Only `Array.isArray` decides whether `data` is an array. Only own, enumerable fields are checked and stored; an accessor on the prototype is not called (`constructor` and `Symbol.toStringTag` of an object inside a row are the exception: they are read while it is copied).

A call without data still checks its options, in the same way as a call with data: an `option` that cannot be read, an instance that is closed, and a transaction that has ended or is not a transaction reject, and the `error` event is emitted once. When the options are fine, the empty result is returned and no connection is made.

**A field whose value is `undefined` counts as not given.**

| Where | `undefined` | `null` |
|---|---|---|
| a new row (`insert`, `insertBulk`, `save`) | the default of the column, or `NULL` when it has none; a setter of the model is not called | stored as `NULL` |
| an existing row (`save`) | the stored value stays and does not count as a change | stored as `NULL` |
| inside the value of a JSON column | written as JSON does it: a key of an object is left out, an item of an array becomes `null` | stored as `null` |

`insertBulk` writes all rows with one statement: when one row of the batch gives a field, the rows that do not give it store `NULL` in it, also when the column has a default.

**A field given to `save` replaces the stored value as a whole.** Objects and arrays in a JSON column are not merged: saving `{ b: 1 }` over `{ a: 1, b: 2 }` leaves `{ b: 1 }`. To change a part, read the value, change it and save all of it.

**`nModified` compares what is stored, not how you wrote it.** `save` of values that are already stored reports `nModified: 0`, writes nothing, runs no update hook and leaves `updatedAt` as it is. This includes values that are written differently but stored the same: a `Date` and its ISO string, `5` and `'5'`, `1.555` in a `DECIMAL(10,2)` column that holds `1.56`, an object in a JSON column, and a value that a setter of the model converts. A key that is not a field of the model and a `VIRTUAL` field are not stored and do not count, unless a setter turns them into a field that is. It takes no additional query.

When the stored value cannot be told from what the driver returns, `save` writes and reports `nModified: 1`, although the content stays the same:

- `DECIMAL` values with more than 15 significant digits, and on sqlite `BIGINT` values beyond the safe integers of JavaScript: they are read back as rounded numbers.
- a number in a text column that has more than 9 integer digits, 5 decimals or 13 digits in all, or that is below 0.0001 and not 0: sqlite may write it in another form (`0.00001` becomes `1.0e-05`).
- a value that the database itself changes in a way the model does not show: a trigger, a hook such as `beforeUpdate`, a column whose real type differs from the model.
- on `postgres`, `mysql` and `mariadb` (not tested), values that are read back in another form than they were sent.

**A `BLOB` column takes bytes in every form.** A typed array (`Uint8Array`, `Float64Array` and the others), a `DataView`, an `ArrayBuffer` and a `SharedArrayBuffer` are stored as the bytes they show, from their `byteOffset` on and for their `byteLength`, as a `Buffer` is; a length of 0 stores empty content. They are read back as a `Buffer`. This holds for `insert`, `insertBulk` and `save`, and saving the same bytes again reports `nModified: 0`. When the column has a setter, the setter receives the value as you gave it, and so do the validators, the hooks and the `change` event if the setter stores it unchanged. In a `STRING.BINARY` or `CHAR.BINARY` column the setter then runs a second time with a `Buffer`, because `sequelize` accepts only that there. Without a setter, the validators and the hooks see a `Buffer`. `null` stores `NULL`, a string its UTF-8 bytes and an array of numbers one byte for each number, in `insertBulk` as in `insert`. A `STRING.BINARY` column takes bytes and an array of numbers in the same way. Only a `BLOB` column turns a string into its UTF-8 bytes everywhere: give a `Buffer` to every other binary column (`STRING.BINARY`, `CHAR.BINARY`, a type written as a string), because on sqlite a string is stored there as text and mssql refuses it in most of them. Bytes inside the value of a JSON column are written the way `JSON.stringify` writes them (a `Uint8Array` as `{"0":1,"1":2}`, a `Buffer` as `{"type":"Buffer","data":[1,2]}`, an `ArrayBuffer` as `{}`), so convert them to text yourself, for example to base64.

**A text, number, date or boolean column does not take bytes.** When a `Buffer`, a typed array, a `DataView`, an `ArrayBuffer` or a `SharedArrayBuffer` would be stored in a column of the type `STRING`, `CHAR`, `TEXT`, `CITEXT`, `UUID`, `ENUM`, `BOOLEAN`, `DATE`, `DATEONLY`, `TIME` or any number type, `insert` and `insertBulk` reject as a whole and write nothing, and in `save` that row reports `ok: 0` while the other rows are saved, with `invalid data: bytes can not be stored at [data[<index>].<field>]`. Convert the bytes to text yourself: `buf.toString('utf8')` when they are text, `buf.toString('base64')` when they are not.

- What counts is the value that is stored, after the setters and the hooks of the model: a setter or a hook that turns the bytes into text is fine, and one that turns text into bytes is an error. `DATE` and `DATEONLY` columns, and `BOOLEAN` columns without a setter, are the exception: `sequelize` converts what you give before any hook runs, so there the value you give counts. What a setter or a hook puts into such a column with `set` is converted by `sequelize` first (a `Buffer` in a `DATE` column becomes a valid date), and the converted value is stored.
- `sequelize` refuses a typed array, a `DataView` or an `ArrayBuffer` in a text column when it validates the row. A hook that runs after the validation, such as `beforeCreate`, is too late to turn it into text: do it in `beforeValidate`, or give a `Buffer`, which the validation accepts.
- Only the columns that are written count. In `save` of an existing row these are the given ones, not the defaults of the model for the others.
- A type written as a string in the model, as `genModelsByDB` does for a type that `sequelize` does not have, is read by its name: `'NCHAR(10)'`, `'MONEY'` and `'SMALLDATETIME'` do not take bytes, while `'VARBINARY(50)'`, `'IMAGE'` and `'BLOB'` take them like a `BLOB` column, and so do `STRING.BINARY` and `CHAR.BINARY`. All type names in the documentation of SQLite are known, also `'UNSIGNED BIG INT'`, `'INT8'` and `'VARYING CHARACTER(255)'`. A name that belongs to neither group, such as `'BIT'` or `'XML'`, is not checked.
- A `VIRTUAL` field and a key that is not in the model are not stored, so they are not checked.
- In a `BOOLEAN` column a `Buffer` of one byte with the value 0 or 1 is stored as `false` or `true`: some databases return a boolean in this form. All other bytes are an error there.
- What a hook or your own code writes through the model itself is not checked. The exception is a hook that passes the `options` it received on to a write of the same model: that write is checked like the one it belongs to. A write to another model is not checked, also with these `options`.
- Where `insert` of several rows does not use a transaction (on `postgres` and with an encrypted sqlite file), and the model has a setter or a hook, the rows before the refused one may already be written when `insert` rejects.

**A `Blob` or a `File` cannot be stored**, because its content can only be read asynchronously: `insert` and `insertBulk` reject as a whole, and in `save` that row reports `ok: 0`, with `invalid data: a Blob can not be stored at [data[<index>].<field>]`. Give its bytes instead: `Buffer.from(await blob.arrayBuffer())`. What counts is the value that is stored, so a `Blob` that a setter, a hook or the default value of the model puts into a column is refused as well. A `VIRTUAL` field, a key that is not in the model, a field whose setter turns the `Blob` into something else, and a `Blob` in a JSON column with a `toJSON` function of its own (its result is stored) are not affected. Only the `Blob` of the running environment is known: one of another implementation, such as jsdom, is treated as a plain object.

**What you give is copied at the moment of the call, with the content of every `Buffer`.** This holds for `data`, `find` and the key of `selectByPk`, also when the call waits in the queue; of `option` the first level is copied, and `option.instance` and `option.transaction` are used as they are. You may change, clear or reuse all of it as soon as the function has returned its promise. Bytes whose `ArrayBuffer` has been transferred away, or resized below them, cannot be copied: the call rejects with `invalid data: must be a readable value`. The rows that `save` and `del` hand to the `error` and `change` events while they work are copies too, so a listener that changes them does not change what is stored.

### Closed instances

`init()` hands you an instance you can share across calls through `option.instance`, and `instance.close()` ends it. Every `init()` returns an instance with a connection of its own: `close()` ends only that instance, can be called more than once, and does not affect other instances or calls that are still running. Once closed, **every function that is given this instance rejects immediately** with a message naming the closed state — including `selectByPk`, which does not fall back to its usual `null`. This matters because a closed instance and "no such row" would otherwise look identical, and a deduplication caller reading that as "not present yet" would re-run the whole batch downstream. Do not keep using an instance after closing it; call `init()` again for a new one.

A call without `option.instance` opens a connection of its own and closes it at the end; the instances you hold stay open. The file of an sqlite database can be deleted or moved when every instance you made with `init()` is closed and no call is running.

`genTransaction()` opens the transaction on the instance that `init()` returned last and that is not closed yet. An `init()` that is still running, or that failed, does not count. Give both to the function: `{ instance, transaction }`.

### Events `change` and `error`

- `change` is emitted after the operation as a whole has succeeded, also when it changed no row (the key exists already, nothing matched, the content is the same). Look at `res` for the numbers: `nInserted`, `nModified`, `nDeleted`. While `save` works, it also emits `change` with the mode `insert` for each row it adds.
- Every listener is called, also when another one fails. A listener that throws, or whose promise rejects, does not change the result of the call and does not become an unhandled rejection: one diagnostic line is written for each failure (`change handler threw`, `error handler threw`, see [Diagnostic output](#diagnostic-output-optlogdetail-optfunlog-and-optlogging)).
- The call does not wait for a promise that a listener returns.

### Do not wait for this package inside a hook

With `opt.useStable` (the default) one queue runs the operations of all `WOrmReladb` objects of the process one after the other. A hook, a setter or a validation function of a model runs in the middle of an operation. When it waits for a function of this package (`await w.select()`), that function waits for the operation to end and the operation waits for the hook: **neither ever finishes**, and every later call waits too.

- To read or write the database in a hook, use the models of `sequelize` directly, with the `options.transaction` that the hook receives: `await instance.constructor.count({ transaction: options.transaction })`.
- Starting a call without waiting for it is fine, and so is any call in a `change` or `error` listener, because the operation does not wait for listeners.

### Condition (`find`) whitelist for `select` and `delAll`

`select(find)` and `delAll(find)` accept the same series wide whitelist (shared with the other `w-orm-*` packages through `cvOrmFind` of `wsemi`) and translate it through one function, so **the rows `delAll` deletes are exactly the rows `select` returns** for the same `find`. Anything outside the whitelist **rejects as a whole** (and emits `error`) before the model files are loaded and before a connection is made or any SQL is sent: nothing is ignored, reinterpreted or deleted. The error message is `invalid find: <reason> at [<path>]`; no part of the message echoes the offending value: neither the shared whitelist check nor the column type check quotes it (item 1204; the column type check names the column kind and the path only, for example `invalid find: value does not match column type [date] at [<path>]`).

| Form | Meaning |
|---|---|
| `find` omitted, `undefined` or `{}` | all rows (for `delAll`: **every row is deleted**, see below) |
| `{ col: value }` | equality; several columns are combined with AND; the value is a string (no NUL, no lone surrogate), a finite number, a boolean, a valid `Date`, or `null` (`IS NULL`) |
| `$eq` `$ne` `$gt` `$gte` `$lt` `$lte` | comparison with a scalar (`null` only for `$eq` / `$ne`); several operators on one column are combined with AND |
| `$in` `$nin` | an array of scalars (no `null`); `$in: []` matches nothing, `$nin: []` rejects |
| `$and` `$or` | a non empty array of non empty condition objects, **at most 999 items** (SQLite fails at 1000 flat items; 999 is the shared limit for the packages running on SQLite) |

Limits: nesting depth 32, `$in` / `$nin` at most 10000 values, at most 100000 nodes, column names of 1 to 128 characters matching `^[\p{L}_][\p{L}\p{M}\p{N}_]*$` (so no dots, quotes, hyphens, spaces or a leading `$`).

Everything else rejects, among them: a `find` that is not a plain condition object (`null`, an array, a string, a number, a boolean, a function, a `Date`, a `RegExp`, a `Map`, a class instance …, which are **never** treated as `{}`), `$not` `$nor` `$regex` `$options` `$exists` `$where` `$expr` `$like` `$ilike` and any other operator, `$and` / `$or` inside a column, sequelize `Op` symbols, a `RegExp` value, an array as a column value (write `$in`), `undefined`, functions, symbols, `BigInt`, `Buffer`, `NaN`, `±Infinity` and invalid `Date` values, symbol keys, getters and non enumerable keys, sparse arrays or arrays with extra properties, empty operator objects, empty `$and` / `$or` or a `{}` inside them.

On top of the whitelist this package checks, and rejects what cannot be translated with its meaning intact: values that do not fit the column type (for example `'abc'` or `'1e3'` against an integer column, a decimal string with more fractional digits than the column's scale, a date string without a time zone such as `'2020-01-01'` — use a `Date`, an epoch number or `'2020-01-01T00:00:00Z'` — or an integer beyond `Number.MAX_SAFE_INTEGER`, which should be passed as a decimal string instead) and column names that the model does not list (see below).

Differences from MongoDB you should know: `NULL` follows SQL three valued logic, so `$ne` and `$nin` do not match rows whose column is `NULL`. To say it explicitly use the portable forms (they return the same rows on every `w-orm-*` package): leave `NULL` out with `{ $and: [{ f: { $ne: null } }, { f: { $ne: x } }] }`, or keep it with `{ $or: [{ f: null }, { f: { $ne: x } }] }`. Equality and comparison of strings follow the database collation (sqlite compares binary and is case sensitive, the default collation of mssql is case insensitive), and there is no pattern matching: to search for a substring, `select` and filter in memory.

**`delAll` needs care.** `delAll()`, `delAll(undefined)` and `delAll({})` delete every row without asking; only a condition makes it a partial delete. Use it sparingly and prefer `del` for single rows; a `find` that is not a condition object rejects instead of deleting everything. Check what a condition matches with `select(find)` first. If the condition comes from a variable that may be `undefined`, `null` or an empty array, decide that yourself before calling: `undefined` values and `$nin: []` reject (they are never ignored), `$in: []` matches nothing.

Column names in a `find` must match the model exactly: the attribute name, or the database column name (`field`) of exactly one attribute. Any other spelling is rejected with `unknown column name`: a different letter case, full width forms, a column the model does not list (sqlite's hidden `rowid` included) or a virtual attribute. Databases resolve identifiers with their own collation rules (the default collation of mssql treats `id`, `ID`, `ＩＤ`, `id ` and `ɪd` as the same column) and the ORM rewrites names before they reach the database, so a spelling that is not an exact match could slip past the type checks above (`{ VALUE: { $lt: 'abc' } }` used to delete every non `NULL` row on sqlite); the error message suggests the closest name. Names that the ORM rewrites or re-interprets are rejected with `unsupported column name`: names outside the grammar above, names that are members of `Object.prototype` (such as `constructor`, `valueOf`), an attribute whose `field` is set but is not a string, or whose database column name is empty, contains quote characters, brackets or dots, or starts and ends with `$`; an attribute whose column is also the name of another attribute, and an attribute that shares its column with an attribute defined later (only the last one defined of a shared column is accepted), are rejected as `ambiguous column name`, because the ORM would serialize the value with the type of the other attribute, or the type of the column is decided by another one. The `attrs` you hand to `cvFind` must be the `rawAttributes` of the model that runs the query (a plain object without symbol keys and with enumerable keys only), otherwise `cvFind` throws `invalid ctx`. `delAll` is also refused for a model whose `defaultScope` has `limit`, `offset`, `group`, `having`, a non-empty `include`, or a `where` that uses `Op.and` (`select` and `delete` would not touch the same rows). The model must therefore list every column you query (a model generated by `genModelsByTabs` does). A name that matches nothing is rejected before the database is reached, an empty `$in` included (`delAll({ misspelled: { $in: [] } })` rejects instead of matching nothing silently). A `DATE` value (a `Date`, an epoch number, truncated to whole milliseconds, or an ISO string with a time zone) must fall in the years 1 to 9999 (UTC) and is always sent as a `Date`.

A primary key value whose type does not fit the primary key column (for example `'abc'` or `12.4` for an integer key; a number for a string key is converted to its string form instead) is an invalid key: `selectByPk` returns `null`, `del` reports that row with `ok: 0`, and `insert`, `insertBulk` and `save` reject without writing anything. A string key with a lone surrogate or a NUL is refused as well, with a different outcome for `save` (that row only gets `ok: 0`), see "Well formed strings" below.

Model files are only read, never rewritten; an `id` column that lacks `primaryKey: true` is treated as the primary key in memory.

### Breaking changes: condition whitelist

The condition syntax was cut down to the whitelist above (series wide, issue "condition whitelist"). The "before" column is what the previous release (1.1.9) did, checked by running it on sqlite against six rows; there is no transition period.

| `find` | before (1.1.9) | now |
|---|---|---|
| `null`, `[]`, `[{ id: 'a' }]`, a string, a number, `true`, a function, a `BigInt`, a `Symbol`, a `Proxy` around `{}` as the whole `find` | `select` returned **every row** and `delAll` **deleted every row** (treated as `{}`) | rejects: `invalid find: condition must be a plain object …` (a `Proxy` around `{}`: `an empty find must be an ordinary object`) |
| `$not`, `$nor`, `$exists` | supported | rejects (`unsupported operator`); express it with `$ne` / `$nin` / `$and` / `$or` (see the portable forms above) |
| `$regex` with `$options`, a `RegExp` value | literal substring match through `LIKE` | rejects; `select` and filter in memory |
| an array as a column value, `{ col: [1, 2] }` | treated as `$in` (a `null` inside included) | rejects: `array value is not supported, use $in`; write `{ col: { $in: [1, 2] } }` |
| sequelize `Op` symbols as keys (`Op.or`, `Op.in`, `Op.between`, `Op.like`, `Op.and`, `Op.not` …) | accepted | rejects: `symbol key is not allowed` |
| `null` inside `$in` | accepted (`IN (…) OR IS NULL`) | rejects; use `{ $or: [{ col: null }, { col: { $in: […] } }] }` |
| `null` inside `$nin` | accepted (`NOT IN (…) AND IS NOT NULL`) | rejects; drop the `null`: `{ col: { $nin: […] } }` already skips `NULL` rows (SQL three valued logic); for `$nin: [null]` alone use `{ col: { $ne: null } }` |
| `$nin: []` | matched **every row** (`delAll` deleted all) | rejects |
| `$and: [{}]`, `$or: [{}]` | matched **every row** | rejects: `empty condition` |
| a getter or non enumerable property, an array with extra properties, a string with a lone surrogate | accepted (the getter was called) | rejects |
| a `Buffer` value on a column the model does not classify (for example `BLOB`) | accepted (`= X'…'`) | rejects: `unsupported value type` |
| a string containing NUL | database error | rejects |
| `$and` / `$or` with 999 items | `select` failed on sqlite with `Expression tree is too large` while `delAll` went through | accepted (the translation turns long lists, and columns listed side by side, into balanced trees, so nesting and length do not add up to the database limits), the limit is 999 items |
| `$and` / `$or` with more than 999 items | database error on sqlite | rejects before the database is reached |
| `$in` / `$nin` with more than 10000 values | accepted | rejects |
| a chain of 32 nested `$and` levels | rejects (`find is too deep`) | accepted (the limit is 32 levels) |
| a column name outside `^[\p{L}_][\p{L}\p{M}\p{N}_]*$` (for example `p$x`) | accepted when the model listed that column | rejects: `unsupported column name` |
| the same object repeated so that the condition expands exponentially | database error or the process ran out of memory | rejects: `condition is too large` |

Known limit of `mssql`: SQL Server compiles a long chain of `<>` conditions on the same column in more than linear time (measured on SQL Server 2022: 998 conditions in a statement take well under a second, 1500 take about 2.4 s, 3000 about 10 s, 3992 about 25 s). The translation does not change this (a `$nin` list is expanded by SQL Server into the same chain), and such a statement ends like any other once it takes longer than `opt.queryTimeoutMs`. Split such a condition into several calls of at most about a thousand conditions per statement.

`select(null, connState)` and `delAll(null)` style calls must become `select({}, connState)` / `delAll({})` (or no argument). The option `ctx.escape` of `cvFind` is no longer used (it was only needed by `$regex`) and is ignored. `ctx.dialect` is used for one thing: how many decimals a `DECIMAL` column without a precision takes (any number on `'sqlite'` and `'postgres'`; none on the others, and when it is not given).

### Dates on write: years 1 to 9999

`insert`, `insertBulk` and `save` **reject** a `DATE` or `DATEONLY` value that is not a valid time in the years 1 to 9999, on every dialect. Why: sqlite stores a date as text (`'2026-01-01 00:00:00.000 +00:00'`), and a year outside the range gives text that does not sort like the time it stands for. `new Date(8.64e15)`, the usual "never expires" sentinel, is stored as `'275760-09-13 …'`, which sorts *before* `'3000-…'`, so `delAll({ d: { $lt: someDate } })` deleted it and `$gt` missed it. mssql (`datetimeoffset`, `date`) only covers years 1 to 9999 anyway and fails in the database; this package now refuses before sending, so both dialects behave the same.

| Column | The value is checked as | Rejected examples | Accepted examples |
|---|---|---|---|
| `DATE` | the time it stands for (a `Date`, an epoch number, a date string, whatever `new Date(value)` accepts), by its UTC year | `new Date(8.64e15)`, `new Date(-8.64e15)`, `new Date('+010000-01-01T00:00:00Z')`, `'0000-12-31T23:59:59.999Z'`, `8.64e15` | `new Date('0001-01-01T00:00:00.000Z')`, `new Date('9999-12-31T23:59:59.999Z')`, `null` |
| `DATEONLY` | the `YYYY-MM-DD` text that is actually stored (the calendar year of the host time zone for a `Date`) | the same values as above, `'+010000-01-01'`, `'0000-12-31'` | `'0001-01-01'`, `'9999-12-31'`, `'2026-06-15'` |

The whole call rejects (`save` too: it does not turn this into a per row `ok: 0`) and **nothing is written**, even for the valid rows of the same batch. The error is emitted once as the `error` event before the promise rejects, and no `change` event is emitted. The message never quotes the value, it names the position and the column of the first offender (in the order the model lists its attributes):

```alias
invalid data: date is not a valid time in years 1-9999 at [data[1].expireAt]
```

For a "never expires" marker write `null` (the usual choice, and `{ expireAt: null }` is queryable), or `new Date('9999-12-31T23:59:59.999Z')`.

A value that is not a valid time at all is rejected the same way: `new Date(NaN)`, `NaN`, `Infinity`, `''`, `false`, `'garbage'`, an epoch beyond ±8.64e15, a `BigInt` or a `Symbol` (only `0`, the epoch, is a valid falsy value). sqlite would store the text `Invalid date`, which sorts after every year, so `$gt` and `delAll` would match it by mistake, and mssql fails in the database. Objects that sequelize converts more than once (`Date` subclasses, `new Number(…)`, arrays, objects with their own `valueOf` / `toString`) are evaluated once and replaced in the copy of your data by the checked value, so what is checked is exactly what is stored. `Sequelize.fn` / `literal` / `col` values are SQL expressions you chose and are not checked. Only the value given for the attribute is checked: a custom `set` function of the model that rewrites it afterwards is not.

**Rows written before this version are not migrated or read differently.** A row that already holds an out of range date (sqlite text such as `275760-09-13 …`, `-271821-…`, `10000-…`, `0000-…`) still sorts wrongly: conditions on that column can match it by mistake or miss it, and `delAll` follows the same comparison. Clean it up yourself, for example by reading the rows without a date condition and writing `null` (or the 9999 value above) over the stored text:

```alias
let rows = await w.select({})
// sqlite returns the stored text; a well formed date starts with a 4 digit year from 0001
let bad = rows.filter((v) => typeof v.expireAt === 'string' && (!/^\d{4}-/.test(v.expireAt) || v.expireAt.startsWith('0000-')))
await w.save(bad.map((v) => ({ id: v.id, expireAt: null })))
```

### Breaking changes: dates on write

Checked by running the previous release (1.1.10) on sqlite.

| Written value (`DATE` / `DATEONLY` column) | before (1.1.10) | now |
|---|---|---|
| `new Date(8.64e15)`, `new Date(-8.64e15)`, `8.64e15`, `-8.64e15`, `'+010000-01-01T00:00:00Z'`, `'0000-12-31T23:59:59.999Z'` | stored as the text `275760-09-13 …`, `-271821-04-20 …`, `10000-01-01 …`, `0000-12-31 …` (in a `DATEONLY` column `275760-09-13`, `Invalid date`, `10000-01-01`, `0000-12-31`) | `insert` / `insertBulk` / `save` reject as a whole (`invalid data: date is not a valid time in years 1-9999 at [data[i].column]`), nothing is written |
| the same values on mssql | the database failed the conversion (`Conversion failed when converting date and/or time from character string.`): `insert` rejected but kept the valid rows before the offender, `insertBulk` rejected and wrote nothing, `save` resolved with `ok: 0` for that row and wrote the others | rejected before sending as a whole, nothing is written, with the same message |
| years 1 to 9999 (`0001-01-01T00:00:00.000Z` … `9999-12-31T23:59:59.999Z`) | stored | stored (unchanged) |
| `new Date(NaN)`, `NaN`, `''`, `false`, `'garbage'`, `1e16`, a `BigInt`, a `Symbol` | sqlite: stored as the text `Invalid date` (it sorts after every year); mssql: the database failed the conversion | rejected as a whole, nothing is written (`0`, the epoch, stays valid) |

`inDateRange` and `genDateChecker` are new exports of `src/cvFind.mjs`; the condition side (`select` / `delAll`) and the write side use the same range test.

### `defaultScope` of a model: always combined with AND

A model may carry a `defaultScope` (`{ defaultScope: { where: … } }` in its definition). The `where` of the scope is combined with AND with every condition this package sends to the database: the `find` of `select` and `delAll` (`scope AND find`), and the primary key condition of `selectByPk`, `del` and `save`. Only the `where` is covered: `insert`, `insertBulk` and `save` do not check the rows you write against the scope, and the other scope options (`limit`, `offset`, `group`, `having`, `include`) are applied by `select` and `selectByPk` only, while `del` and `delAll` ignore them (`delAll` refuses such a model, see below).

sequelize merges the two `where` objects by `Object.assign` by default, so a key of your `find` replaced the same key of the scope, and a scope written as `Sequelize.literal(…)` or `Sequelize.where(…)` was **dropped completely**: `select` returned rows outside the scope and `delAll` deleted them. This package now creates its Sequelize instance with `define: { whereMergeStrategy: 'and' }` and sets the same strategy on the model it imports (a model that declares `whereMergeStrategy: 'overwrite'` in its own options would otherwise override the instance default; it is switched to `'and'` after the import), so the scope and the condition are always joined with AND, for every kind of scope `where`: plain keys, `Op.or`, `Op.and`, `Sequelize.literal` and `Sequelize.where`. `delAll` stays refused for a model whose `defaultScope` has `limit`, `offset`, `group`, `having` or a non-empty `include` (`select` and the delete would not touch the same rows), and, kept as it was, for a `where` that uses `Op.and` (with the AND merge described here `select` and the delete now do touch the same rows for that case; the refusal is kept for compatibility, and its message still carries the older wording).

| Model `defaultScope.where` | before (1.1.13) | now |
|---|---|---|
| plain keys (`{ g: 'A' }`), `Op.or` | combined with AND (the condition built by this package has `Op.and` on top, so no key of the scope was replaced) | unchanged |
| `Sequelize.literal(…)`, `Sequelize.where(…)` | the scope was ignored: `select` returned every row matching the `find`, `delAll` deleted rows outside the scope (also `selectByPk` and `del`) | combined with AND |
| `Op.and` | `select` ignored the scope (`delAll` was refused) | `select` applies the scope (`delAll` is still refused) |
| any scope, `save` of a primary key that already exists **outside** the scope | with `Sequelize.literal` / `Sequelize.where` the scope was ignored and the row was updated (`nModified: 1`); with the other scopes it failed | fails for every kind of scope: the pre-read does not see the row, `save` turns to an insert, the insert hits the existing key and the call ends with `ok: 0` and `can not save data[i].<pk> in 3 tries`; the row is not touched (with `autoInsert: false` it reports `nModified: 0`) |

### Date conditions without a time zone: `ctx.dateNoTz` (`'local'`, `'floating'`) and `toFloating`

This is for packages that sit on top of `cvFind` (`w-orm-mdb` does); `select` and `delAll` of this package never set it, so they keep rejecting a date string without a time zone. `cvFind(find, { attrs, dateNoTz })` accepts `undefined` (default), `'local'` or `'floating'`; anything else throws `invalid ctx: dateNoTz must be 'local', 'floating' or undefined` (the value is not quoted).

- `'local'` reads a string without a time zone (`2026-01-01T00:00:00`, or with a single space) in the **host time zone** and rejects the years 1 to 99 (kept from the time it was built on JavaScript's `new Date(y, …)`, which maps them to 1900 to 1999). The host time zone is the name `Intl.DateTimeFormat().resolvedOptions().timeZone` gives, read once per call of `cvFind`, and the conversion is `time2msTZ` of `wsemi`: a time that does not exist there (the hour skipped when daylight saving time starts, a skipped day) is rejected with `invalid find: date-time does not exist in the host time zone at [<path>]`, a time that happens twice (when daylight saving time ends) with `invalid find: date-time occurs twice in the host time zone at [<path>]`, and when the host time zone has no usable name (`Intl` reports `Etc/Unknown` when it does not recognise the `TZ` setting) every such string is rejected (see the breaking change below). It has a known defect for backends that keep wall clock times without any time zone (such as Jet): in a time zone behind UTC (the Americas, for instance) the sentinel `9999-12-31 23:59:59` becomes year 10000 in UTC, sorts before `2026-…` as text and is **matched by `$lt` today and deleted by `delAll`**, and using the sentinel as a condition value is rejected; in a time zone with daylight saving time (Berlin, Lord Howe) a wall clock time inside the skipped hour is normalised when the backend's rows are turned into local `Date` values. Use `'floating'` for such backends.
- `'floating'` turns every `DATE` condition value (strings without a time zone, a `Date`, an epoch number, a string with a time zone; every element of `$in` / `$nin` too) into a **wall clock time** and sends that wall clock time as if it were UTC: a string without a time zone is taken as it is; a `Date`, an epoch number or a string with a time zone is first an instant and then read through its **local** fields (so `new Date(2026, 0, 1)` is always `2026-01-01T00:00:00Z`, whatever the host time zone). Years 1 to 9999 of the wall clock are accepted (`'local'` refuses 1 to 99); a time inside a skipped hour is valid; an ambiguous hour is compared by its wall clock (no "earlier one wins"). A date without a time (`'2026-01-01'`) is still rejected. Result: conditions that name the same wall clock time (a string without a time zone, or a `Date` / epoch built from the same local fields) give the same rows in every time zone (checked on 12 time zones, sqlite and mssql, 108 conditions each). A fixed instant such as `new Date('2026-01-01T00:00:00Z')` or an epoch constant is read through the host's local fields, so it names a different wall clock time in each time zone.
- `toFloating(v)` (exported by `src/cvFind.mjs`) applies the same rule to a `Date`, an epoch number or a string and returns the floating `Date`, or `null` when the value is not acceptable (it never throws). The caller builds the `DATE` values of its in-memory table with it, so that conditions and data live in the same floating space.

Three obligations of the caller, because breaking them silently returns or deletes the wrong rows: (1) **a floating `Date` is the result of the encoding, not an input**: `toFloating(toFloating(x))` and a `Date` read back from the table used as a `'floating'` condition shift the time a second time (not a no-op in any time zone but UTC); (2) **when `toFloating` returns `null`, reject the whole batch**; never store the original value or `NULL` instead (a `NULL` row is skipped by `$lt` / `$gt` and matched by `{ col: null }`, the very mistakes `'floating'` removes); (3) **use `'floating'` and `toFloating` together**: a table filled with ordinary dates and queried with `'floating'` (or the other way round) matches the wrong rows without any error.

### Well formed strings: primary keys, written data and names

A string with a **lone surrogate** (half of a UTF-16 surrogate pair; `s.isWellFormed()` is `false`) cannot be stored as it is: the database turns the lone half into U+FFFD (sqlite stores text as UTF-8), so different keys become one key. On sqlite `'a\uD800'`, `'a\uDC00'` and `'a\uFFFD'` are the same primary key: `insert` skipped the "duplicate", `save` overwrote the other row, `selectByPk` and `del` hit a row that was never meant (checked on the previous release, 1.1.12). The conditions of `select` and `delAll` have refused such strings for a long time; the write side and the primary key functions now apply the same standard, series wide (shared with the other `w-orm-*` packages through `chkOrmStr` and `chkOrmData` of `wsemi`). Everything below happens **before the model files are loaded, before a connection is made and before anything is read, written or deleted**, on the copy of your data that is used for writing (made when you call the function), and it does not depend on `opt.autoGenPk`: a bad key you supplied is never replaced by a generated one. U+FFFD itself and valid pairs (emoji, rare CJK characters) are well formed and accepted as before.

| What | Refused |
|---|---|
| the primary key value (a string; a `new String(…)` wrapper is not a string, it is refused as a key, see *Primary keys you supply*) | a lone surrogate, and also `NUL` (`\u0000`), the same standard as a `find` |
| every string value and key name inside the data of `insert`, `insertBulk` and `save` (nested objects, array items, `Map` / `Set` content, `Error` / `RegExp` text …), **whether or not the model has that column** | a lone surrogate (a `NUL` inside a value is not refused by this check) |
| `opt.url`, `opt.db`, `opt.cl`, `opt.storage`, `opt.fdModels` | a lone surrogate: **the constructor throws** `invalid opt.<name>: string contains lone surrogate` (two different names would otherwise point to the same storage, for example two sqlite files); a value that is given but is not a string with content is refused as well, see [Breaking changes: invalid `opt`, `url`, `db`, `cl`, `storage` and `fdModels`](#breaking-changes-invalid-opt-url-db-cl-storage-and-fdmodels-versions-after-11106) |
| `opt.storage` of `sqlite` (only there) | a `NUL` (`\u0000`) and the literal `':memory:'`: the constructor throws `invalid opt.storage: …` (see *Breaking changes: `opt.storage` of sqlite*); a `NUL` in `opt.db`, `opt.cl` or in `opt.storage` of another dialect is not checked |

| Function | What happens with a bad primary key or bad data |
|---|---|
| `insert`, `insertBulk` | the whole call rejects and **nothing is written**, the error is emitted once as the `error` event before the promise rejects, no `change` event |
| `save` | **only that row** reports `{ n: 1, nInserted: 0, nModified: 0, ok: 0, err }` (also with `autoInsert: false`), the other rows are processed as usual; nothing is read or written for the bad row, and when every row is bad no connection is made at all |
| `del` | only that row reports `{ n: 0, nDeleted: 0, ok: 0, err }`, the other rows are deleted as usual; only the primary key is checked, the other fields of the row you pass are not; when every row is bad no connection is made at all |
| `selectByPk` | `null` (a closed instance still rejects first) |
| `select`, `delAll` | unchanged: the condition check rejects with `invalid find: …` |

The messages are fixed words and **never quote the value**; the position uses the index of the row in your array (`data[0]` when you pass a single object):

```alias
invalid id: string contains lone surrogate at [data[1].id]
invalid id: string contains NUL at [data[1].id]
invalid data: string contains lone surrogate at [data[1].meta.tags[0]]
invalid data: string contains lone surrogate at [data[1].<invalid key>]
invalid opt.cl: string contains lone surrogate
invalid opt.storage: string contains NUL
invalid opt.storage: must be a file path, an in-memory database is not supported
```

Per row the primary key comes before the data and a key name before its value; for `insert` / `insertBulk` the row with the smallest index is reported. The other error messages that used to quote the primary key do not any more (`invalid id[…]` and `type does not match pk column` now read `invalid data[<index>].<pk>…`; the `save` message after three failed tries names the position instead of the key).

Known limits: a `new String('…')` inside the data that holds a valid pair is neither unwrapped nor refused (the check follows the characters you wrote; nobody should store wrapper objects); output of a custom `toJSON` / `toString` / `valueOf` is not inspected; a custom `set` function of the model that rewrites a value afterwards is not checked either.

**Rows written before this version are not migrated or read differently.** On sqlite a lone surrogate written earlier was already replaced by U+FFFD by the database: the original text is gone, and the stored text is well formed, so nothing changes for those rows. mssql (`nvarchar`) kept the lone surrogate. To find such rows and remove them:

```alias
let bad = (await w.select()).filter((v) => typeof v.id === 'string' && !v.id.isWellFormed())
// selectByPk(bad[0].id) is null and del reports it with ok: 0 from now on (invalid id); address the row through another column,
// for example await w.delAll({ name: bad[0].name }) (a condition with a lone surrogate is refused as well), or clear the table with await w.delAll()
```

**Equal text on mssql.** On mssql the string comparison follows the database collation, and the default collation (for example `SQL_Latin1_General_CP1_CI_AS`) treats **well formed** strings such as `'a'`, `'a'` followed by an emoji and `'a'` followed by U+FFFD as equal (checked on SQL Server 2022: all three compare equal under the default collation and different under `Latin1_General_100_BIN2`). That is a property of the collation, like the case insensitivity already described above, not a malformed string, so this check cannot and does not change it, and `createStorage` still creates the tables with the database default collation. If keys or values must be compared exactly, create the table (or the column) with a binary collation such as `Latin1_General_100_BIN2`; be aware that this also makes the comparison case sensitive. sqlite compares binary and is not affected.

### Breaking changes: well formed strings

Checked by running the previous release (1.1.12) on sqlite (and on mssql where stated); there is no transition period.

| Input | before (1.1.12) | now |
|---|---|---|
| `insert` of a row whose key has a lone surrogate (`'a\uD800'`) | sqlite: stored as `'a\uFFFD'`, or skipped as a duplicate when `'a\uFFFD'` already exists (`nInserted` short by one, `ok: 1`); mssql: stored with the lone surrogate, or skipped as a duplicate when a key that compares equal under the collation (such as `'a\uFFFD'`) exists | the whole call rejects, nothing written: `invalid id: string contains lone surrogate at [data[i].id]` |
| `insertBulk` of such a row | sqlite: stored as `'a\uFFFD'`, or rejects as a duplicate key (`Validation error`) when it exists; mssql: stored with the lone surrogate, or `Validation error` when an equal key exists | rejects, nothing written (same message) |
| `save` of such a row | sqlite: overwrote the row `'a\uFFFD'`; mssql: updated the row that compares equal (and replaced its stored key by the lone surrogate), or inserted a new row | that row `ok: 0` with the same message, the other rows are saved |
| `del` of such a key | sqlite: deleted the row `'a\uFFFD'` (`ok: 1`); mssql: deleted the row that compares equal | that row `ok: 0` with the same message |
| `selectByPk` of such a key | sqlite and mssql: returned the row `'a\uFFFD'` | `null` |
| a key containing NUL | sqlite: `insert` stored it, while `insertBulk` rejected, `save` and `del` reported `ok: 0` and `selectByPk` rejected, all with a database error (`SQLITE_ERROR: unrecognized token`); mssql: `insert`, `insertBulk` and `save` stored the key with the NUL, `del` found nothing (`n: 0`) and `selectByPk` returned `null` | the same refusal as a lone surrogate (`invalid id: string contains NUL …`); a NUL inside a data value is not refused |
| a lone surrogate in a string value or key name of the data, at any depth (also columns the model does not list, which sequelize drops silently) | stored as `U+FFFD` text (sqlite) or as it is (mssql), or dropped | `insert` / `insertBulk` reject as a whole, `save` marks that row `ok: 0` (`invalid data: … at [data[i].path]`) |
| `opt.url`, `opt.db`, `opt.cl` or `opt.storage` with a lone surrogate | accepted (the storage path was converted, so two names could share one file) | the constructor throws `invalid opt.<name>: string contains lone surrogate` |
| error messages of `insert`, `insertBulk`, `save`, `del` for a primary key of the wrong type | quoted the key value (`invalid data[0].id[12.4], type does not match pk column [id]`, `invalid id[NaN]`) | no value: `invalid data[0].id, type does not match pk column [id]` (`insert`, `insertBulk`, `save`), `invalid data[0].id` and `invalid data[0].id, type does not match pk column` (`del`) |

`chkPkWf` and `chkWf` are new exports of `src/cvFind.mjs`; `normPk` keeps its signature and result shape (`{ kind, v }`) and now answers `{ kind: 'invalid' }` for a string with a lone surrogate or NUL.

### Concurrency

The scope of the atomicity guarantee, by range:

| Range | Guaranteed | Provided by |
|---|---|---|
| Cross process — several processes against the same database | Yes | The database itself. `insert` and `save` write through single conditional statements, and the primary key unique constraint decides the winner. Independent of `opt.useStable`. |
| Single process — several parallel calls in one process | Yes **when `opt.useStable` is `true`** (the default) | A built-in queue that runs one operation at a time. |
| Single process, with `opt.useStable` set to `false` | As between processes; this package does not put the calls in order | The database itself |

What you can rely on when two callers work at the same time (two processes, or two objects in one process):

| Two callers | Result |
|---|---|
| both `insert` the same primary key | exactly one writes it, the other gets `nInserted: 0` |
| both `insert` overlapping batches, also in opposite order | every key is written once and `nInserted` adds up to the number of keys. On sqlite one waits for the other. On mssql the database may choose one of them as a deadlock victim, and that batch is done again; after 3 deadlocks in a row the call rejects and has written nothing |
| one `insert` meets an existing key, the other deletes that row before the look-up | the `insert` tries again and writes the row |
| one is in the middle of an `insert` of several rows, the other reads | the reader never sees rows that are rolled back later. On mssql a reader may have to wait until the batch is committed |
| one `save` has read a row, the other deletes it before the update | the `save` tries again and inserts the row (unless `autoInsert` is `false`) |
| both `save` different columns of one row | both columns are kept; for the same column the later one wins. Versions are not compared |

What is **not** guaranteed: whether `delAll` also removes a matching row that another caller inserts at the same moment. `save` and `del` work row by row, so when the connection breaks in the middle the call rejects and the rows handled before that moment stay saved or deleted; calling again with the same primary keys is safe. `delAll` can also reject after it has taken effect (a lost reply); calling it again is safe, but it also deletes matching rows that were added in between.

**Keep `opt.useStable` at its default `true`.** With `false` the calls of one process run at the same time, each on a connection of its own. They do not close the connection of one another, but they wait for each other's locks: on sqlite a call rejects with `SQLITE_BUSY` when the [waiting limit](#waiting-limits) is reached, and on mssql every call opens its own connections. Measured on sqlite with 30 parallel `insert` calls in a single process, 3 rounds: 30 rows each time and no rejection.

Cross process was measured with 2 independent processes against the same 20 primary keys: `nInserted` summed to exactly 20 with 20 rows in the table, and with each process writing a different column to those keys all 40 operations returned `ok: 1` with both columns preserved on all 20 rows. sqlite was repeated over 6 rounds to rule out timing dependent `SQLITE_BUSY`. Platform: Windows 11, Node 24, sequelize 6, MSSQL 2022.

### Waiting limits

Two options, in milliseconds, set how long a call waits for a server. They have no effect on `sqlite`.

| Option | Default | What it limits |
|---|---|---|
| `opt.connectTimeoutMs` | `30000` | making one connection, login included |
| `opt.queryTimeoutMs` | `300000` | one SQL statement, not the whole call. Waiting for a lock and receiving the rows count too |

An option takes a whole number from `1` to `2147483647`, or a string with such a number. Every other value, `0`, `null` and `Infinity` included, means the default; it does not mean "no limit". The options are read by the constructor. An instance made by `init()` and a transaction made by `genTransaction()` keep the limits of the object that made them, also when you pass them to another object.

```alias
let w = wo({ url, db, cl, fdModels, connectTimeoutMs: 10000, queryTimeoutMs: 60000 })
```

**After a timeout: may I send it again?** Look at the error first.

| Error | Was the statement carried out? | What to do |
|---|---|---|
| `err.code` is `'TIMEOUT'`, message `connection timeout` or `pool timeout` | no, it was never sent | call again |
| `err.code` is `'TIMEOUT'`, message `query timeout` or `commit timeout` | **unknown**: the server may have done it, or may still do it | look at the data before you repeat a write; see the list below |
| `err.code` is not set, and `err.parent.code` is `'ETIMEOUT'` (mssql) or `'57014'` (postgres) | no, it was cancelled, or rolled back as a whole | call again |

- `save` and `del` report a row that timed out as `ok: 0`, with the message in `err` and without a code: `query timeout` means unknown, the text of the driver means not carried out. The other rows are processed as usual.
- When `save` or `del` cannot connect again, or when the connection of a transaction of yours was cut, the whole call rejects. Without a transaction, the rows handled before stay written.
- Sending an unknown write again: `insert` with the same primary keys skips the rows that are there, `insertBulk` rejects with a key conflict when they are there, `save` writes the same values once more, and `del` does no harm. `delAll` also deletes matching rows that were added in between.
- On mssql most writes that time out are reported as unknown, because the driver gives the same error for a statement that was cancelled and for one that finished just before the cancellation arrived. `insert` of several rows and `insertBulk` run in a transaction that is rolled back, so there the outcome is known and you get the error of the driver.
- `insert` of several rows on `postgres` does not run in a transaction: the rows before the one that failed stay written.
- A transaction of yours stays usable after a statement was cancelled on mssql. On postgres every later statement in it fails until you roll it back. When the connection was cut, every later statement in it rejects at once with the same error.

What limits each wait, and what you get:

| Wait | mssql | postgres | sqlite | mysql, mariadb |
|---|---|---|---|---|
| connecting, login included | `opt.connectTimeoutMs`, then the connection is cut: `connection timeout` | the same | none: the file is opened directly | `opt.connectTimeoutMs`, passed to the driver as `connectTimeout`; error of the driver (not tested with the driver) |
| a free connection of the pool | 60 seconds, or `opt.connectTimeoutMs` plus 5 seconds when that is longer: `pool timeout` | the same | no pool | the same (not tested with the driver) |
| one statement | at `opt.queryTimeoutMs` the driver cancels it: the error of the driver for a read, `query timeout` for a write. The connection stays in use | at `opt.queryTimeoutMs` the server cancels it (`statement_timeout`): `57014`. The connection stays in use | about 6 seconds per statement while another connection locks the file, then `SQLITE_BUSY: database is locked`. No limit for a statement that is running | **no limit** |
| `BEGIN` of a transaction | as a read | as one statement | as one statement | **no limit** |
| `COMMIT` | at `opt.queryTimeoutMs`: `commit timeout` | as one statement | as one statement | **no limit** |
| the answer to a cancellation | 5 seconds more, then the connection is cut: `query timeout`, or `commit timeout` for `COMMIT` | the same | does not apply | does not apply |
| closing a connection | none: it is cut directly | 5 seconds, then it is cut. The result of the call does not change; one `sequelize close failed` diagnostic | none: the file is closed directly | the driver (not tested) |

- The limit is per statement, so a call that sends several can take longer. While a table or an sqlite file stays locked, `save` and `del` wait again for each row, because the lock may be released before the next one (measured on sqlite: 3 rows, 19 seconds, each `ok: 0`). With `opt.useStable: true` the other calls of the process wait behind it.
- When a server stops answering, the rest of the call does not wait for each row again: connecting fails, and the call rejects.
- `instance.close()` waits for a transaction of yours that you have neither committed nor rolled back, without a limit.
- `genModelsByDB` does not use the two options, because `w-auto-sequelize` makes that connection. The limits of the driver apply: on mssql 15 seconds for connecting and 15 seconds for each statement, on postgres none.
- On postgres behind PgBouncer, add `statement_timeout` to its `ignore_startup_parameters`, otherwise it refuses the connection (from its documentation, not tested).

mssql was tested with a real SQL Server 2022 and with a server that stops answering while connecting, at login, during a statement and during a cancellation. The drivers of `postgres`, `mysql` and `mariadb` are not installed with this package: `postgres` was tested with a stand-in for the driver and once with `pg` 8.23 and PostgreSQL 17, and for `mysql` and `mariadb` only the value passed to the driver was tested.

### Diagnostic output: `opt.logDetail`, `opt.funLog` and `opt.logging`

Everything this package prints goes through **one exit**: the shared diagnostic module of `wsemi` (`getDiag`, 1.9.31 or later; its JSDoc and rule R-DIAG-01 define the masking, the copy and the options, which are the same in every package that uses it). By default that exit writes only a fixed label and a short summary that holds **no data value, no primary key, no user identity, no error text of the back end and no path** — the console of a service is often collected by a log system, and a row's primary key (a user id or e-mail in downstream systems) or the text of a driver error must not end up there by accident. Connection strings and credentials (`opt.url`, the user name and the password, also as `user:password`, URL encoded, as `scheme://user:password@host` and as the value of `PRAGMA key`) and, for sqlite, the path of the database file are **never** printed, not even in the detailed forms below: they are replaced by `***`.

| Option | Default | Effect |
|---|---|---|
| `opt.logDetail` | `false` | `true` prints the masked detail after the label: `console.log(label, detail)` — the error a subscriber threw (`change handler threw Error: …`), the original error when a model cannot be imported (`can not import model { state: 'error', msg: … }`), the full SQL of `opt.logging` (`sql Executing (default): SELECT …`), the generated file path. It can show data values and ids: **for debugging only**. Anything other than `true` is ignored. |
| `opt.funLog` | none | A function `(label, safe, detail)`. When given, diagnostic output goes **only** to it, the console is not written. `label` is the fixed label, `safe` the summary without personal data (may be `undefined`; its keys are only `stmt`, `mode`, `cl`, `name`, `type`, `errType` and `errCode`), `detail` the full detail (the argument is absent when there is none), with credentials and the sqlite file path already replaced by `***`. Use it to mask and forward to your own logger. `detail` is a masked, bounded **copy** made by `wsemi`'s `maskDiagCopy` (see its JSDoc for the shapes and limits); no code of yours (getters, custom `inspect`) is run to build it. A `funLog` made by `wsemi`'s `genDiagFunLog` (as server adapters do) receives no `detail` at all. Anything but a function is ignored; a function that throws, or returns a promise that rejects, never affects the operation. |
| `opt.logging` | `false` | `true` records the SQL that is executed. By default only the kind of statement is printed (`sql { stmt: 'SELECT' }`); the full SQL needs `logDetail` or `funLog`. |

**Errors handed back to you.** What a function rejects with, the message of the `error` event and the `err` of a failed row (`save`, `del`) come from the back end, the driver, a model file or a getter of your data more often than from this package. In those values the credentials (the password when it has at least 4 characters, `user:password`, the credentials of a connection string, the value of `PRAGMA key`) are replaced by `***`: such a value is then a masked **copy** (still `instanceof` the same class, with its other fields), a value without credentials is the original object. A user name on its own and storage paths are not masked there, so `err.path` stays usable. The messages written by this package itself (`invalid find: …`, `invalid data[0].id, …`, `can not import model: …`, `instance is closed, …`) are fixed words and are handed back unchanged.

**These texts can contain data values.** Apart from the credentials, the `err` of a failed row and the text of the `error` event are the original text of the database, and `mssql` for example puts the value of the conflicting column into it (`The duplicate key value is (user@example.com)`). Decide for yourself what to do with it before you write it to a log or hand it to a front end, and never return it unchanged to a remote caller.

**SQL records carry values.** `select`, `selectByPk`, `del` and `delAll` (and the read inside `save`) embed the values of the condition in the SQL text — `WHERE users.id = 'a@b.c'` — so the full SQL contains primary keys and column values. `insert`, `insertBulk` and the update of `save` use bind parameters (`$1`, `$2`, …) and the package keeps the sequelize option `logQueryParameters` off, so their values do not appear (checked on sqlite). That is why the full SQL is available only when you ask for it twice (`logging: true` together with `logDetail: true` or `funLog`), and why it is meant for debugging, not for production.

What is printed by default:

| Where | Before (1.1.15 and earlier) | Now |
|---|---|---|
| a `change` or `error` subscriber throws | `console.log(err)`: the whole error, including whatever the subscriber put in its message | `change handler threw { mode: 'insert', errType: 'Error' }` — the operation, the error class (built-in classes and sequelize's, such as `SequelizeUniqueConstraintError`; others are `Error`), and a machine code from the declared sets (system codes such as `ENOENT`, sqlite `SQLITE_…`, mysql `ER_…`, mssql `ELOGIN` and listed error numbers such as `2627`, SQLSTATE such as `23505`) when there is one |
| a model cannot be imported (file missing or throwing) | `console.log({ state: 'error', msg: <the original error> })`, with file paths, driver text, host and login | `can not import model { cl: 'users', errType: 'Error' }`. **To see the original error, set `logDetail: true`** (or read it from `funLog`). The reject message `can not import model: …` is unchanged. When `createStorage` loaded the model but could not create the table (database unreachable, or the statement refused), the label and the message are `can not create table` (versions after 1.1.109). |
| `opt.logging: true` | sequelize wrote the full SQL with `console.log` | `sql { stmt: 'SELECT' }` per statement |
| `sqlcipher` does not support transactions | a fixed line | the same fixed line |
| closing the connection fails after `insert`, `insertBulk`, `save`, `del`, `delAll` or `createStorage` (versions after 1.1.103) | the call rejected, although the data was written | `sequelize close failed { mode: 'insert', errType: 'Error', errCode: 'ECONNRESET' }`; the call resolves |
| the constructor throws for an invalid `opt.url` | `…, opt.url[mssql://user:password@host]` (the password in the message) | `…, opt.url[mssql://***]` (same prefix, same `Error`; only the scheme is shown; see the breaking changes below) |
| `genModelsByTabs` | `generate file:  <path>`, `save file catch <error>` | `generate file: { name: 'users', type: 'js' }`, `save file catch { name: 'users', type: 'js', errType: 'Error', errCode: 'EISDIR' }` |
| `genModelsByDB` (needs `w-auto-sequelize` 1.0.52 or later) | sequelize's default logger wrote the full SQL of every table-structure query with `console.log`; when the list of tables or the foreign keys could not be read, `console.error(err)` wrote the whole error and the models were still generated | nothing on success; with `logging: true` one `genModelsByDB sql { stmt: 'SELECT' }` per statement (stdout); on failure one `genModelsByDB tables catch { errType: 'SequelizeConnectionError', errCode: 'SQLITE_CANTOPEN' }` or `genModelsByDB foreign keys catch { … }` (stderr, as before); since `w-auto-sequelize` 1.0.53 the promise then **rejects** (see "Breaking changes: `genModelsByDB` rejects on failure") |

```alias
// production: only labels and summaries on the console
let w = WOrmReladb({ url })

// debugging: the former detail, credentials still masked
let wd = WOrmReladb({ url, logging: true, logDetail: true })

// forward everything to your own logger, masking what you must
let wf = WOrmReladb({
    url,
    logging: true,
    funLog: (label, safe, detail) => {
        logger.info({ label, safe }) // safe holds no personal data
        // `detail` has full text, keys and values: mask it before it leaves your process
    },
})
```

`genModelsByDB` takes the same three options. By default it **inherits** the `logging`, `logDetail` and `funLog` given to the constructor; the `option` passed to a single call overrides them for that call (`logging` and `logDetail` must be booleans, `funLog` a function; anything else is ignored and the constructor's setting stays). Its labels carry the prefix `genModelsByDB ` (`genModelsByDB sql`, `genModelsByDB foreign keys catch`, `genModelsByDB tables catch`), and everything goes through the same exit, so the connection string `opt.url`, the credentials given to the constructor and those given to the call (`username`, `password`, and for sqlite the `storage` path, in the form you gave it and resolved) are masked as well, also in `detail`. What it rejects with is what `w-auto-sequelize` rejects with: its own fixed messages (`need username`, …) unchanged, back end errors with the call's credentials masked by `w-auto-sequelize`:

```alias
let w = WOrmReladb({ url, fdModels: './models', logging: true, funLog: (label, safe, detail) => { /* … */ } })

// inherits logging and funLog from the constructor
await w.genModelsByDB({ dialect: 'mssql', host, port, username, password })

// this call only: no SQL records
await w.genModelsByDB({ dialect: 'mssql', host, port, username, password, logging: false })

// this call only: a different receiver
await w.genModelsByDB({ dialect: 'mssql', host, port, username, password, funLog: (label, safe, detail) => { /* … */ } })
```

A `funLog` given at the constructor cannot be switched off for a single call (`null` counts as not given); give a different function instead.

### Breaking changes: diagnostic output

Only what is printed changes. The values a function resolves or rejects with, their timing, and the `change` and `error` events are the same as before.

- The detailed console output listed above is now opt-in (`opt.logDetail`).
- `opt.logging: true` no longer prints the SQL text by default: **to see the full SQL add `logDetail: true`, or read it from `funLog`**. By itself `logging: true` now prints only the kind of statement. It is passed to sequelize as a function, so the sequelize warning `SEQUELIZE0002` about `logging: true` is gone as well.

  ```alias
  // before (1.1.15 and earlier): full SQL on the console, ids and column values included
  WOrmReladb({ url, logging: true })

  // now: the same output, asked for explicitly (credentials in it are masked)
  WOrmReladb({ url, logging: true, logDetail: true })
  // or receive it yourself: funLog('sql', { stmt: 'SELECT' }, 'Executing (default): SELECT …')
  WOrmReladb({ url, logging: true, funLog: (label, safe, detail) => { /* … */ } })
  ```
- The constructor still throws an `Error` for an invalid `opt.url`, with the same message prefix as before (`no dialect in opt.url`, `invalid dialect in opt.url`, `invalid username or password in opt.url`, `invalid username in opt.url`, `invalid password in opt.url`, `invalid host in opt.url`, `invalid port in opt.url`), but the quoted `opt.url[…]` no longer carries the user name or the password (the message goes to stderr when nothing catches it). Since the shared diagnostic module (next section) it shows only the scheme: `<scheme>://***`.
- The summary may name the table (`cl`, or the table names you pass to `genModelsByTabs`) and the error class and machine code (`errType`, `errCode`): they are schema and program identifiers that are also part of the reject messages, so do not put personal data into table names. A user name on its own is masked only when it has at least 3 characters (shorter ones would blot out unrelated text); `user:password` and the connection string are always masked.
- `genModelsByDB` (with `w-auto-sequelize` 1.0.51 or later) no longer lets sequelize's default logger write the table-structure queries, and its failures to read the tables or the foreign keys are no longer written as a whole error object with `console.error`: both go through the exit described above (labels `genModelsByDB sql`, `genModelsByDB foreign keys catch`, `genModelsByDB tables catch`; the two failure labels still go to stderr). What it resolves with on success and the generated model files are the same as before. What happens on a failure to read the tables or the foreign keys changed later, with `w-auto-sequelize` 1.0.53: it rejects now instead of being "only reported" (see "Breaking changes: `genModelsByDB` rejects on failure" below).
- Not covered: sequelize prints a few fixed warnings itself (for example about `UNSIGNED` columns on sqlite).

### Breaking changes: shared diagnostic module (wsemi)

The masking and the diagnostic exit written for this package are replaced by the shared module of `wsemi` (1.9.31 or later; `w-auto-sequelize` 1.0.52 or later). Options and labels are the same; the following changes:

- **The constructor's error no longer shows the host.** The quoted `opt.url[…]` is `<scheme>://***` when the scheme is one of `mssql`, `sqlite`, `mysql`, `mariadb`, `postgres` (any case; the listed lower case form is shown), otherwise `***` (also without `://`). Example: `invalid port in opt.url, opt.url[mssql://***]` (before: `opt.url[mssql://***@db.local]`). A reversed, mistyped URL can no longer leak a password through the host part.
- **Rejected values, `error` event messages and the `err` of failed rows are masked when they carry credentials** (see "Errors handed back to you" above): such a value is now a copy, not the original object (before: always the original, credentials included). Values without credentials and the package's own messages are unchanged. With the default URL `mssql://username:password@localhost:1433` the word `password` counts as the password, so it is masked in such values too.
- **`logDetail: true` prints the label before the detail**: `console.log('sql', sql)` instead of `console.log(sql)`, `change handler threw Error: …`, `error handler threw Error: …`, `can not import model { state: 'error', … }`, `genModelsByDB sql Executing …`, `genModelsByDB tables catch Error [SequelizeConnectionError]: …` (before: the detail alone).
- **`errType` names sequelize's classes by their `name`**: `SequelizeUniqueConstraintError`, `SequelizeConnectionError`, … (before: the constructor name, `UniqueConstraintError`, `ConnectionError`); other non built-in classes are `Error`. **`errCode` comes only from declared sets** (system codes, sqlite, mysql, mssql with listed error numbers, SQLSTATE; also read from `original` and `parent`); an unlisted integer or string is no longer reported (before: any integer up to 99999 and codes matching a pattern).
- **`safe` is not text-masked any more and keeps only the keys `stmt`, `mode`, `cl`, `name`, `type`, `errType`, `errCode`**; its values are fixed identifiers of the package (statement kind, operation, table name, file type, error class and code).
- **`detail` is copied by `wsemi`'s `maskDiagCopy`**: `Map` and `Set` stay `Map` and `Set` (with masked content) instead of the marker `'[Object]'`, limits and markers follow its JSDoc. For sqlite the path of the database file (as given and resolved) is masked in `detail`, and so is the `path` an error carries itself (for example the file of a failed `genModelsByTabs` write: `save file catch Error: EISDIR: …, open '***'`).
- **`genModelsByTabs.mjs` used directly**: its 4th argument must be a diagnostic instance made by `wsemi`'s `getDiag` (a function with a `brief` method; the caller's `safeKeys` must include `name` and `type` to keep them). It is called only with the fixed labels `generate file:`, `save file catch` and the TEXT primary key notice. Anything else falls back to the module's own exit (labels and summaries on the console).

### Breaking changes: `genModelsByDB` rejects on failure

`genModelsByDB` returns the promise of `w-auto-sequelize` as it is. From `w-auto-sequelize` 1.0.53 (this package depends on `^1.0.53` now) **every failure rejects**; none is only logged any more (the "before" column of the last three rows is as documented by `w-auto-sequelize`; the first row is covered by `test/api-diaglog-gen.test.mjs`, which fails against 1.0.52):

| Failure | Before (`w-auto-sequelize` 1.0.52 and earlier) | Now (1.0.53 and later) |
|---|---|---|
| the list of tables cannot be read, a table cannot be described, the foreign keys cannot be read, the connection fails (wrong host or login, unreachable file, no permission, port without service, …) | the diagnostic output was written (`genModelsByDB tables catch …` or `genModelsByDB foreign keys catch …`) and the promise **resolved** with an empty or partial result: `{ tables: {}, foreignKeys: {} }` for a failed table list; when only the foreign key query failed the model files were still written, without `references` | the same diagnostic output is written first, then the promise **rejects** with the error of the back end (the call's credentials masked by `w-auto-sequelize`, the user name on its own and the storage path not masked); **no model file is written** and the connection is closed |
| `opt.fdModels` (the output directory) cannot be created (an existing file at that path, a parent that is a file, no permission) | the promise never settled and Node.js reported an `unhandledRejection` | rejects with the file system error (`code`, `path` kept) |
| a model file cannot be written | not specified | rejects with the file system error |
| the database has no table at all | resolves `{ tables: {}, foreignKeys: {} }` | unchanged: resolves `{ tables: {}, foreignKeys: {} }` — the only way to tell it from a failure is that a failure rejects |

What did **not** change: the resolved value and the generated files on success, the fixed rejections for missing options (`need username`, …), the diagnostic labels, streams and masking (see "Diagnostic output"). There is no option to restore the old behavior: a caller that did not handle the rejection of `genModelsByDB` now gets an `unhandledRejection`, so add a `catch`:

```alias
try {
    let models = await w.genModelsByDB({ dialect: 'mssql', host, port, username, password })
}
catch (err) {
    // reading the tables or the foreign keys failed, the directory could not be created,
    // a model file could not be written, or an option is missing
}
```

### Connections dropped by the server

A connection can be closed by the server or the network while it is idle (server restart, `KILL`, an idle timeout, a cable pulled): between two operations of an instance made by `init()`, or after `genTransaction()` while the transaction waits for its next statement. The driver reports it as an `error` event of the connection object, and an `error` event nobody listens to terminates a Node.js process. **This package is not exposed to that**: it never creates a driver connection itself, and `sequelize` 6 listens to the `error` event of every connection of `mssql`, `mysql`, `mariadb` and `postgres` as soon as it is established and removes the dead connection from its pool. So the process keeps running and prints no error text of the back end (nothing from this package; `sequelize` itself writes `Rolling back transaction … failed with error "…"` with `console.warn` when you roll back a transaction whose connection is gone). The operation that used the connection rejects (an operation with a dead `transaction`, and its `rollback`, reject too), and the next operation takes a fresh connection from the pool. `sqlite` has no such connection. Nothing changed in this package for this; it is a statement of what is guaranteed and tested (`test/api-connerr.mjs` on mssql with a real server, `test/unit-connerr.test.mjs` for the other dialects: the dependency on `sequelize` 6 is checked, so an upgrade to another major version has to be re-verified).

### Breaking changes: an sqlite storage that cannot be opened rejects instead of never settling

When the database file of an `sqlite` instance (`opt.storage`) **cannot be opened** (`SQLITE_CANTOPEN`: the path is a directory, a file name longer than the file system allows, no permission on the file, a path that is not valid on the platform, for example one with a character the file system does not allow), every operation that connects (`select`, `selectByPk`, `insert`, `insertBulk`, `save`, `del`, `delAll`, `createStorage`, `genTransaction`, and the `close` returned by `init()`) **never settled**: neither a resolve nor a reject. The cause is in `sequelize` 6 (it can be reproduced with plain `sequelize`, without this package): it keeps the `Database` whose opening failed in its connection table, and `close()` then waits for a callback of that never opened `Database` that never comes. The package closes the instance in the `finally` of every operation, so the rejection could not be delivered. Because the queue of `useStable` is shared by all instances of the process, one such call also blocked **every later `useStable` operation of every instance in the same process**, including those on healthy files.

Now the package drops the `Database` that is not open (`Database.open` strictly `false`) from the connection table before it closes the instance, so the error is delivered through the channel each function already has:

| Function | When the storage cannot be opened |
|---|---|
| `select`, `selectByPk`, `insert`, `insertBulk`, `delAll` | rejects with the error of the driver (`SQLITE_CANTOPEN: unable to open database file`, wrapped by `sequelize`); the `error` event is emitted before the rejection, as for any other failure |
| `save`, `del` | rejects when the failure is a connection error (this one is); an item whose own processing fails keeps its `ok: 0` with `err` |
| `createStorage` | rejects with `can not create table: <cl>` (the cause is in the diagnostic output, `errCode: 'SQLITE_CANTOPEN'`, with `opt.logDetail` or `opt.funLog` for the original text) |
| `genTransaction` | rejects with the error of the driver |
| the `close` of `init()` | resolves (it never rejected for this) |

The messages carry no credential of `opt.url`; the storage path is not masked in a rejected value (as before, `dspec` Q3).

- **Who is affected**: only code that relied on a call on an unopenable storage staying pending (for example one that raced it against its own timer, or that logged "still pending"). Such code now gets a rejection. (`':memory:'` as `opt.storage` is a different case: the constructor refuses it, see the next section.)
- **Not changed**: the resolved values and the errors of a storage that opens, and the failures that were already delivered (a parent path that is a file, a missing parent directory that cannot be created: `EEXIST`, `EPERM`, … from `mkdir`, which happen before any `Database` exists).
- **Scope of the guarantee**: the check is `Database.open === false` of `sqlite3`. `@journeyapps/sqlcipher` (the encrypted variant, not installed by default) is a fork of `sqlite3` and is expected to expose the same `open`, but it is **not tested here**; a `Database` without the `open` property is never dropped. `test/unit-sqlite-open.test.mjs` checks the dependency (`sequelize` 6, the `open` accessor of `sqlite3`, the shape of the connection manager of `sequelize`) so that an upgrade has to be re-verified.

### Breaking changes: `opt.storage` of sqlite: a `NUL` or the literal `':memory:'` is refused by the constructor

With the `sqlite` dialect `opt.storage` has to name a **file**. The constructor now throws, with a fixed message that does not quote the value, when `opt.storage`

- contains a `NUL` character (`\u0000`): `invalid opt.storage: string contains NUL`;
- is exactly the string `':memory:'`: `invalid opt.storage: must be a file path, an in-memory database is not supported`.

Why a `NUL`: sqlite3 cuts the file name at the `NUL`. Before this change `'a\u0000b.sqlite'` and `'a\u0000c.sqlite'` both opened the file `a` (checked: an `insert` through the first instance was returned by a `select` through the second), so two different names shared one file, the same kind of alias as with a lone surrogate (see *Well formed strings*). Why `':memory:'`: `opt.storage` goes through `path.resolve`, so `':memory:'` was never an in-memory database in this package: it becomes `<working directory>/:memory:` (on POSIX a file with that name; on Windows an invalid path, where every call failed). And every function of this package opens and closes its own connection, so an in-memory database could not keep the data from one call to the next; it cannot be supported.

| Input (dialect `sqlite`) | before | now |
|---|---|---|
| `opt.storage` with a `NUL` (anywhere in the string) | accepted; the file named by the text before the `NUL` was opened (and its folders created) | the constructor throws `invalid opt.storage: string contains NUL` |
| `opt.storage: ':memory:'` | accepted; POSIX: the file `<working directory>/:memory:`; Windows: `SQLITE_CANTOPEN` on every call | the constructor throws `invalid opt.storage: must be a file path, an in-memory database is not supported` |
| `./:memory:`, `x:memory:`, `:MEMORY:`, ` :memory:`, `file::memory:` | ordinary file names | unchanged: **only the exact string** `':memory:'` is refused (a path you write out as a path is a path) |
| any other dialect (`mssql`, `mysql`, `mariadb`, `postgres`) | `opt.storage` is not used | unchanged: these two rules do not apply |

A lone surrogate in `opt.storage` and in `opt.db` / `opt.cl` is still reported first (`invalid opt.<name>: string contains lone surrogate`), and an `opt.url` with an invalid dialect is reported as before. A refused constructor call changes nothing on disk and leaves your `opt.storage` as you gave it.

- **Who is affected**: code that passes `':memory:'` (it never got an in-memory database) or a name with a `NUL`. Use a real file path; for throwaway data use a file under `os.tmpdir()` and delete it afterwards. No option restores the old behavior.
- **Not changed**: every other `opt.storage`, including the ones that cannot be opened (see the previous section).

### Connection encryption of `mssql`

Every `mssql` connection of this package is opened by `sequelize` 6 with the `tedious` driver: the functions of an instance (`select`, `selectByPk`, `insert`, `insertBulk`, `save`, `del`, `delAll`, `createStorage`, and `genTransaction()`, which takes its connection when it is called; `init()` itself does not connect) and `genModelsByDB()` (through `w-auto-sequelize`, which builds its own `sequelize`). **None of them passes a connection-encryption option, and this package has no option to set one** (`opt` and the `option` of `genModelsByDB` have no `dialectOptions`, `encrypt` or `trustServerCertificate`), so the defaults of the dependencies apply:

| Setting | Value | Set by | Meaning |
|---|---|---|---|
| `encrypt` | `true` | default of `tedious` | the connection must be encrypted with TLS; the login (with the credentials) is sent only after the TLS handshake |
| `trustServerCertificate` | `true` | `sequelize` 6 (`mssql` connection manager) | the certificate of the server is **not validated** (a self-signed certificate, such as the one SQL Server creates by itself, is accepted). The traffic is encrypted against eavesdropping, but a man-in-the-middle who presents a certificate of his own is not detected |

Checked against a real SQL Server 2022 (`test/api-tdsencrypt-real.mjs`): the connections made by this package report `encrypt_option = TRUE` in `sys.dm_exec_connections`.

### Breaking changes: `tedious` 20, a server that does not negotiate encryption fails the connection

`tedious` is now `^20.3.8` (it requires **Node.js >= 22**). Up to `tedious` 20.3.6 (GHSA-wj7m-ffj3-574h) the default `encrypt: true` was not enforced: when the server answered the pre-login handshake with "encryption not supported" or "off", or left the encryption field out, the driver **silently continued without TLS and sent the login packet, with the user name and the password, unencrypted** (`trustServerCertificate: false` did not help). From 20.3.7 the connection fails instead: the connection error is `EENCRYPT` (`Server did not negotiate encryption, but the 'encrypt' config option is set to \`true\`…`).

| Function | When the server does not negotiate encryption |
|---|---|
| `select`, `selectByPk`, `insert`, `insertBulk`, `save`, `del`, `delAll`, `genTransaction`, `genModelsByDB` | rejects with a `SequelizeConnectionError` whose `original` / `parent` is the driver error with `code: 'EENCRYPT'` (`save` and `del` reject, as they do for any connection error) |
| `createStorage` | rejects with the fixed message `can not create table: <cl>` (the original text is in the diagnostic output with `opt.logDetail` or `opt.funLog`) |

- **Who is affected**: code that connects to a SQL Server (or something in front of it) that does not negotiate encryption. Before, it worked, with the login in clear text; now it fails. Nothing else changes: a server that negotiates encryption (the usual case, including the SQL Server 2022 container image) is connected exactly as before.
- **What to do**: make the server negotiate encryption (a certificate, or at least a server that supports encryption). **This package has no option to switch encryption off** and the default is not changed to unencrypted; an unencrypted `mssql` connection is not supported.
- **Not changed**: `sqlite`, `mysql`, `mariadb` and `postgres` (the drivers of these dialects are not dependencies of this package).
- Verified without a real server by a minimal TDS server that answers only the pre-login handshake (`test/api-tdsencrypt.test.mjs`): with "not supported", "off" and a missing field, the server receives only the pre-login packet — no login packet, no password bytes — for each function above; the same test run against `tedious` 19.2.2 shows the login packet (and the password bytes) arriving.

### Primary keys you supply: a key that is neither a string nor a finite number is refused

`insert`, `insertBulk` and `save` tell **"no key given"** from **"a key was given"**:

| | values |
|---|---|
| no primary key given | `undefined`, `null`, `''` (also a missing property): with `opt.autoGenPk: true` (default) a new key is generated, with `opt.autoGenPk: false` the call rejects with `invalid data[<i>].<pk>, autoGenPk is false` (as before) |
| a key was given, valid | a non-empty string or a finite number, **as primitive values** (a string column stores a number as text, an integer or decimal column as a number, see the rules of the key column) |
| a key was given, **refused** | everything else: `true` / `false`, an object, an array, `NaN`, `±Infinity`, a `BigInt`, a `Symbol`, a `Date`, a function, **`new String(…)` and `new Number(…)` (wrapper objects are not unwrapped)**, `new Boolean(…)`, a `Map`, a value that cannot be read (see *Input that cannot be read*) … |

A key you gave is **never replaced by a generated one**, with `opt.autoGenPk` either `true` or `false`. This is checked together with the well formed strings (before the model files are loaded, before a connection is made, on the copy of your data), and the message is a fixed phrase that does not quote the value:

```alias
invalid id: not a string or finite number at [data[1].id]
```

| Function | What happens with a refused key |
|---|---|
| `insert`, `insertBulk` | the whole call rejects and **nothing is written**; the `error` event is emitted once before the promise rejects; the row with the smallest index is reported |
| `save` | **only that row** reports `{ n: 1, nInserted: 0, nModified: 0, ok: 0, err }`, the other rows are saved as usual (also with `autoInsert: false`); the `error` event is emitted once for that row |
| `del`, `selectByPk` | `del` reports `{ n: 0, nDeleted: 0, ok: 0, err: 'invalid data[<i>].<pk>' }` for that row, `selectByPk` returns `null` (this includes `new String(…)` / `new Number(…)`: they are not unwrapped, so they never match a row) |
| `select`, `delAll` | unchanged: the condition check rejects with `invalid find: …` |

Why numbers stay valid here: the primary key column of a relational table can be an integer or a decimal column, and a string column accepts a finite number as its text (`insert({ id: 123 })` stores `'123'`, rule of the key column unchanged). Packages of this series whose keys are strings only refuse every non-string key; this package refuses what is neither a string nor a finite number. Like the other packages it only accepts **primitive values** as keys: a `new String('a')` or `new Number(5)` is an object, it is refused, not unwrapped (the predicates of `wsemi` also take primitive values only).

### Breaking changes: a supplied key that is neither a string nor a finite number

| Input | before | now |
|---|---|---|
| `insert` / `insertBulk` / `save` with `opt.autoGenPk: true` and an `id` of `true`, `{}`, `[]`, `NaN`, `Infinity`, `1n`, `Symbol()`, `new Date()`, a function, … | the key was treated as "not given": **a generated key was written instead** (the row was stored under a new key, `ok: 1`) | `insert` / `insertBulk` reject (nothing written), `save` marks that row `ok: 0`; message `invalid id: not a string or finite number at [data[i].id]` |
| the same with `opt.autoGenPk: false` | rejected with `invalid data[i].id, autoGenPk is false` (`save`: the **whole** call rejected) | the new message above; `save` marks only that row `ok: 0` |
| `undefined`, `null`, `''`, missing `id` | generated (`autoGenPk: true`) or `invalid data[i].id, autoGenPk is false` (`autoGenPk: false`) | unchanged |
| a string, a finite number | valid | unchanged |
| `new String('a')`, `new Number(5)`, `new String('')` (wrapper objects), in `insert` / `insertBulk` / `save` | their primitive value was used (`new String('')` counted as "not given" and got a generated key) | refused, not unwrapped: `insert` / `insertBulk` reject (nothing written), `save` marks that row `ok: 0`; message `invalid id: not a string or finite number at [data[i].id]`; the key check never calls `valueOf` (copying a `new Number` whose own `valueOf` throws fails earlier, while your data is copied: `invalid data: must be a readable value`) |
| `new String('a')`, `new Number(5)` in `del` / `selectByPk` | their primitive value was used (the row was deleted / returned) | `del` reports that row `ok: 0` (`invalid data[i].id`), `selectByPk` returns `null` |

- **Who is affected**: code that passes a key which is not a string or a number (an object or boolean mistakenly) with `autoGenPk: true` and relied on the row being stored under a generated key; and code that passes `new String(…)` / `new Number(…)` as a key (convert it with `String(x)` / `Number(x)` first). Pass no key (leave `id` out, or `undefined` / `null` / `''`) when you want one to be generated.
- `chkWf` of `src/cvFind.mjs` has a fourth parameter `strictPk` (default `false`, the behaviour of the previous release); `insert`, `insertBulk` and `save` pass `true`, `del` does not.

### Primary keys you supply: only an own, enumerable property counts

The key of a row (`opt.pk`, `id` by default) counts as **given** only when it is an **own, enumerable data property** of the row. A key that is **inherited** (on the prototype chain: `Object.create({ id: 'a1' })`, the `get id()` or the data property of a class prototype, whatever the type of the inherited value) or an **own non-enumerable** property is treated as **"no key given"**, exactly like a missing property:

| Function | What happens with an inherited (or own non-enumerable) key |
|---|---|
| `insert`, `insertBulk`, `save` with `opt.autoGenPk: true` (default) | a new key is generated and set as an own enumerable data property (`Object.defineProperty`, not an assignment: a prototype whose key is frozen, or has only a getter, does not make it throw); the row is written under the **new** key |
| the same with `opt.autoGenPk: false` | the whole call rejects with `invalid data[<i>].<pk>, autoGenPk is false` (as for a missing key) |
| `del` | that row reports `{ n: 0, nDeleted: 0, ok: 0, err: 'invalid data[<i>].<pk>' }` and **nothing is deleted** |
| `selectByPk` | takes a plain key, not a row: unchanged (a row object returns `null`) |

The check reads the value the same way as before and looks at the property descriptor only when a key was given (it never calls a getter for this, and a key that is `undefined`, `null` or `''` is not looked at): input with an own key is read exactly as often as before. A value that throws when it is read keeps the rule of *Input that cannot be read* (a refused key). Not changed: an **own** enumerable key (also an own accessor, which is copied as a data property when your data is copied, and an own key that shadows an inherited one), the other (non-key) fields of a row, and a single row whose fields are all inherited (the call returns the empty result, as before).

### Breaking changes: only an own, enumerable key counts

| Input | before | now |
|---|---|---|
| `insert`, `insertBulk`, `save` with a row whose key is **inherited** (e.g. `Object.create({ id: 'a1' })` plus own fields), no row with that key in the table | the inherited value was read as the key and the row was **written under it** (a number was stored as text) | `autoGenPk: true`: written under a generated key; `autoGenPk: false`: rejected (`invalid data[i].id, autoGenPk is false`) |
| the same, a row with that key already in the table | `insert` skipped it (`nInserted: 0`), `insertBulk` rejected (key conflict), **`save` updated that row** (`nModified: 1`) | a generated key (or the rejection above): the existing row is **not touched** |
| `del` with a row whose key is inherited | **deleted the row with that key** | that row reports `ok: 0` (`invalid data[i].id`), nothing is deleted |
| a class instance whose prototype has `get id()` or whose prototype is frozen, in `insert`, `insertBulk`, `save`, `del` | rejected with the raw `TypeError` (`Cannot set property id of … which has only a getter`, `Cannot assign to read only property`) | as above |
| an inherited key whose value is refused or malformed (an object, `NUL` in a string, …) | rejected as a refused or malformed key (`invalid id: …`) | treated as "no key given" like any inherited key; `del` reports `invalid data[i].id` |

- **Who is affected**: code that builds rows with `Object.create(template)`, class instances with the key on the prototype, or objects whose key was defined non-enumerable, and relied on the key being picked up. Give the key as an own property (`{ ...template, id }`, `Object.assign({}, row)`, or define it enumerable) to keep the old effect.
- The check of your data (well formed strings) ignores an inherited key, so its value is neither read nor checked (an inherited key that is an unreadable object, or a string with a lone surrogate, is "no key given" like any other). Accessors on the prototype are not called; a string with a lone surrogate in another inherited data property is refused, although it would not be stored.
- A key that you define as an own enumerable property is used, also when the prototype has a property of the same name that is frozen, has only a getter, or has a setter (the setter is not called).
- `chkWf` of `src/cvFind.mjs` (same signature) treats an inherited or non-enumerable key as not given, and `src/cvFind.mjs` also exports `isOwnPk(row, pk)`.

### Input that cannot be read

Some values throw as soon as they are looked at: a revoked `Proxy`, an object whose `Symbol.toStringTag` getter throws, a `Proxy` whose `ownKeys` trap throws, an array whose first element throws on reading. The predicates of `wsemi` (`isestr`, `isbol`, `iseobj`, `isearr`) answer `false` for them, which used to be read as "not the right type": the constructor silently used the default (`opt.cl` of a revoked `Proxy` became `'test'`), `genModelsByTabs` wrote into the default folder. Now, when such a predicate answers `false`, `chkReadable` of `wsemi` tells "cannot be read" from "readable, but the wrong type", and a value that cannot be read is refused **through the failure path of that function** with a fixed phrase that never contains the text of the original exception:

```alias
invalid <name>: must be a readable value
```

| Input | Name | Where | What happens |
|---|---|---|---|
| `opt` (the constructor argument) | `opt` | `new WOrmReladb(opt)` | throws (synchronously) |
| `opt.url`, `opt.db`, `opt.cl`, `opt.fdModels`, `opt.modelType`, `opt.pk`, `opt.storage`, `opt.autoGenPk`, `opt.useStable`, `opt.useEncryption` | `opt.<name>` | constructor | throws (synchronously); a readable value of the wrong type still falls back to the default, except for `url`, `db`, `cl`, `storage` and `fdModels`, which are refused (see [below](#breaking-changes-invalid-opt-url-db-cl-storage-and-fdmodels-versions-after-11106)) |
| `option` (second argument) | `option` | `select`, `selectByPk`, `insert`, `insertBulk`, `save`, `del`, `delAll` | rejects; the `error` event is emitted once with `data` = `null` (nothing is written, nothing is connected) |
| `data` itself, **or anything inside it that cannot be copied**: an `id` property, a member of a row, an item of the array, a `u8a` field that is a revoked `Proxy` or a throwing getter (also a `Date` whose prototype is `null`, bytes whose `ArrayBuffer` was transferred away, or a structure nested too deep) | `data` | `insert`, `insertBulk`, `save`, `del` | rejects; the `error` event is emitted once with `data` = `null`, nothing is written (a nested value is treated exactly like the top level: the copy step does not tell them apart); a readable value of the wrong type (`5`, a string, `null`, `{}`, `[]`) still returns the empty result as before |
| `pk` (first argument) | `pk` | `selectByPk` | rejects (the `error` event is emitted once, `data` = `null`); a readable value that is not a key (also `new String(…)`, `new Number(…)`) still returns `null` |
| `option` | `option` | `genModelsByDB` | throws (synchronously, as this function always did for input it cannot spread) |
| `option.db`, `option.fdModels`, `option.storage` | `option.<name>` | `genModelsByDB` | throws (synchronously); a readable value that is given but is not a string with content is refused as well (see [below](#breaking-changes-invalid-opt-url-db-cl-storage-and-fdmodels-versions-after-11106)) |
| `fd`, `tabs`, a field type inside `tabs`, `opt` | `fd`, `tabs`, `opt` | `genModelsByTabs` | throws (synchronously) |

An **accessor that throws** (the container is readable, one member throws when it is read; `chkReadable` does not call accessors, so this is caught where the member is read) is refused the same way and **its exception text is never passed on**, since the text is chosen by your object and may contain secrets: `invalid opt.<member>` (constructor), `invalid option.<member>` (`instance`, `transaction`, `returnList`, `autoInsert` of the second argument), `invalid pk` (`selectByPk`), `invalid opt.type` / `invalid tabs` (`genModelsByTabs`), `invalid option` (`genModelsByDB`, which cannot tell which member), and for a primary key that throws when it is read the message of a refused key (`invalid id: not a string or finite number at …`).

A value **inside** your data that cannot be read (an `id` property, a member of a row or an array item that is itself a revoked `Proxy` or a throwing getter) fails while your data is copied. The copy step does not tell the top level from a nested value, and it does not tell "cannot be read" from "cannot be copied" (a `Date` whose prototype is `null`, a structure nested too deep): every failure of the copy is `invalid data: must be a readable value`, with the same path as the top level (`error` event once, `data` = `null`, the promise rejects, nothing is written, no key is generated). After the copy no accessor of a row is called any more; an accessor on its prototype is not called at all. A value that is not copied (an `Error`, a `Blob`) can still throw when it is read later: that exception is handed back after masking (the text is your object's, not guaranteed by this package). Checking and generating happen before anything is written: `genModelsByTabs` reads all of `tabs` first, so a refused table leaves no folder and no file behind.

### Breaking changes: input that cannot be read

| Input | before | now |
|---|---|---|
| `opt.<name>` that cannot be read (see the table) | the constructor used the default value silently | the constructor throws `invalid opt.<name>: must be a readable value` |
| `opt` that cannot be read | the constructor threw the original exception (`Cannot perform 'get' on a proxy that has been revoked`) | `invalid opt: must be a readable value` |
| `option` that cannot be read (every function that takes it) | rejected with the original exception text and **no `error` event** | rejects with `invalid option: must be a readable value`, `error` event once, `data` = `null` |
| `opt.<name>` that is an accessor and throws | the constructor threw the original exception text | the constructor throws `invalid opt.<name>: must be a readable value` (no original text) |
| `option.instance`, `option.transaction`, `option.returnList`, `option.autoInsert` that throws when read | rejected with the original text and **no `error` event** (`select`, `selectByPk`, `delAll`, `del`, `insert`, `insertBulk`, `save`) | rejects with `invalid option.<member>: must be a readable value` (no original text), the `error` event is emitted once (`data` = `null`) |
| `data` that cannot be read | rejected with the original exception text, **no `error` event** (it failed while the data was copied) | rejects with `invalid data: must be a readable value`, `error` event once, `data` = `null` |
| a value **inside** `data` that cannot be read or copied (an `id` property, a member of a row, an array item, a `u8a` field that is a revoked `Proxy` or a throwing getter; a `Date` with a `null` prototype; a structure nested too deep) in `insert`, `insertBulk`, `save`, `del` | rejected with the original exception text (e.g. `Cannot perform 'IsArray' on a proxy that has been revoked`, `Maximum call stack size exceeded`), **no `error` event**; an array whose first item is such a getter and which has exactly one item already gave `invalid data` (and the `error` event) while the same getter in an array of two items gave the original text | rejects with `invalid data: must be a readable value`, `error` event once, `data` = `null`, whatever the position and the length of the array |
| `pk` that cannot be read | `selectByPk` rejected with the original text and no `error` event | rejects with `invalid pk: must be a readable value`, `error` event once |
| `pk` that is a wrapper (`new String(…)`, `new Number(…)`), also one whose `valueOf` throws | the primitive value was used (the row was returned); a throwing `valueOf` rejected with `invalid pk` | `null`: the wrapper is not unwrapped and `valueOf` is not called |
| `genModelsByDB(option)` with an `option` that cannot be spread (revoked proxy, throwing trap or getter) | threw the original exception | throws `invalid option: must be a readable value` |
| `genModelsByTabs` with `fd`, `tabs`, a field type or `opt` that cannot be read, or a getter that throws in them | used the default folder, produced nothing, wrote `[object Object]` as a type, or threw the original exception; tables before the failing one were already written | throws `invalid fd` / `invalid tabs` / `invalid opt` / `invalid opt.type: must be a readable value` before any folder or file is created |
| a primary key that throws when it is read (getter on the prototype) in `insert`, `insertBulk`, `save` | rejected with the original exception text (`save`: the whole call) | refused like any key that is neither a string nor a finite number (`invalid id: not a string or finite number at …`; `save`: that row `ok: 0`), without the original text |

- **Who is affected**: only code that passes such values (revoked proxies and throwing getters); every readable input behaves as before.
- Not changed: `select` and `delAll` (the condition check of `wsemi` reports `invalid find: an exception was thrown while reading the condition`).

### Breaking changes: a date string must name a date that exists and a time from `00:00:00` to `23:59:59`

JavaScript (and `moment`, used for `DATEONLY` columns) reads a date that does not exist as a later one (`2024-02-30` becomes `2024-03-01`) and `24:00` as the next day. Such strings are now refused in conditions and on write. On write this covers every notation that was accepted (ISO 8601 with or without a time zone, `2024/02/30`, `02/30/2024`, `30 Feb 2024`, two digit years, ...), as a string or a `String` object, and for `DATE` columns any value that `new Date` converts through such a string. Numbers and `Date` objects are not affected.

| where | before | now |
|---|---|---|
| `select`, `delAll` on a `DATE` column; `cvFind` with any `dateNoTz`; `toFloating` | `{ d: '2024-02-29T24:00:00Z' }` was compared with `2024-03-01T00:00:00Z` (`toFloating` returned that wall clock time); dates that do not exist were already refused | rejects `invalid find: value does not match column type [date] at [...]` (`toFloating` returns `null`; the value is not quoted since item 1204) |
| `insert`, `insertBulk`, `save` on `DATE` and `DATEONLY` columns | `'2023/02/29'` or `'2024-02-29 24:00'` were stored as a later day, and so was `'2024-02-30T00:00:00Z'` on `DATE` columns (`DATEONLY` columns already refused it) | the whole batch rejects `invalid data: date is not a valid time in years 1-9999 at [data[i].column]`, nothing is written |

Write `2024-03-01T00:00:00Z` for the end of `2024-02-29`.

### Breaking changes: `ctx.dateNoTz: 'local'` converts with `wsemi` and refuses a host time zone without a usable name

`'local'` now converts a string without a time zone with `time2msTZ` of `wsemi` (offsets taken from `Intl`) instead of building a `Date` from local fields and reading the fields back. Rules are unchanged: a skipped time is rejected, a repeated time takes the earlier one (versions after 1.1.109 reject it, see below), the years 1 to 99 are rejected, and the instant must fall in the years 1 to 9999 in UTC. Compared with the previous version on all 418 time zones of the runtime (639,080 strings around every change of offset from 1850 to 2100, plus random times of the years 100 to 9999), the results are the same except in the two cases below. `select` and `delAll` of this package do not use `'local'` and are not affected.

| where | before | now |
|---|---|---|
| `cvFind` with `dateNoTz: 'local'` when the host time zone has no usable name (`TZ` set to a name or a POSIX string that the runtime does not recognise: `Intl` reports `Etc/Unknown` and `Date` falls back to UTC) | the wall clock time was read as UTC | rejects `invalid find: value does not match column type [date] at [...]` |
| `cvFind` with `dateNoTz: 'local'`, a few changes of offset (seen around 1943-03-29 in Africa/Tunis, 1944 in Europe/Riga and Europe/Simferopol, 1976-04 in Africa/El_Aaiun, and 2040 to 2086 in Asia/Gaza and Asia/Hebron) | the result could depend on the dates the same process had converted before: a skipped time could be accepted and an existing time rejected | the answer of the time zone database, the same in every process |

### Model files written by `genModelsByTabs`: names and types are data

`genModelsByTabs(fd, tabs, opt)` writes the table names, the column names and the type names of `tabs` into model files. They are data, not code. Every text that comes from `tabs` is written through one string literal exit (`cvJsStr` and `cvJsKey` of `wsemi`, the same escape rules that `w-auto-sequelize` uses) in a `js` file; a `json` file is built as an object and then serialized (no text template, no token replacement, no text parsed back). A name that contains a quote, a backslash, a line break, `U+2028`, `U+2029`, a token such as `{name}` or `{fields}`, or the own key `__proto__` is written as that name and can no longer break the file or run code when the file is loaded. A guard test (`test/unit-gen-guard.test.mjs`) scans `src/genModelsByTabs.mjs` and fails when a text is put together there in another way.

Two kinds of input are refused, **the whole batch at once, before any folder or file is created**, with a fixed message that never quotes the name or the type and locates the first offender by its position:

| Input | Message (thrown synchronously) |
|---|---|
| a type name that is not a key of `DataTypes` of `sequelize` (`STRING(100)`, `DataTypes.STRING`, a misspelling, a key that is not a type) | `invalid type: not a sequelize DataTypes name (<m> of <n> fields, first at table index <i>, field index <j>), no model file written` |
| a table name that cannot be a file name (`isFileName` of `wsemi`: a path separator, `.` or `..`, `NUL`, on Windows also `<>:"\|?*` and control characters, an empty name; also a lone surrogate) | `invalid table name: not usable as a file name (<m> of <n> tables, first at index <i>), no model file written` |

An `fd` that is given but is not a string with content, contains a lone surrogate, or has a segment that ends with a dot throws `invalid fd: …` before a folder is made; `undefined` and `null` use `./models`.

A `js` model file is loaded again when its content has changed since it was last loaded, so models can be generated anew while the process runs. Files that a model file loads with `require` are not watched. A file that exists but cannot be loaded makes the functions reject with `can not import model: <cl>, failed to load <cl>.<type>`; the original error is in the diagnostic output.

Failures while writing are reported, not only logged: if the folder cannot be created `genModelsByTabs` throws `invalid fd: can not create the folder` (no file written); if a file cannot be written the diagnostic output (`save file catch`) is written first and then it throws `can not write model file (file <k> of <n>, <w> written before it)`. The files written before the failing one stay, the later tables are not written; the message carries neither the path nor the text of the system error. The models of all tables are put together before the first file is written.

### Breaking changes: `genModelsByTabs`, `importModels`, query error messages and `genModelsByDB` options (item 1204)

| What | Before | Now |
|---|---|---|
| a type name that is not a key of `DataTypes` (`STRING(100)`, `ENUM('a','b')`, `DataTypes.STRING`, an unknown name) in `tabs` | the text was written as `DataTypes.<text>` and became code of the model file: in a `js` file `STRING(100)` and `ENUM('a','b')` worked (a `json` file never did), `DataTypes.STRING` became `DataTypes.DataTypes.STRING` and an unknown name made a file that failed when loaded | the whole batch throws `invalid type: …`, no file is written. Give the bare type name (`STRING`); set a length, a precision or the values of an `ENUM` by editing the generated file. A key that needs an argument (`ENUM`, `ARRAY`) still passes the check and is written bare, so the generated file fails when it is loaded until the argument is added (as before) |
| the type `DOUBLE PRECISION` | written as `DataTypes.DOUBLE PRECISION` (a syntax error in the `js` file) | written as `DataTypes["DOUBLE PRECISION"]` |
| a primary key of type `TEXT` | the notice and the change to `STRING` never happened (a branch that could not be true) | the type is written as `STRING` and the notice `Can not use TEXT type for primary key. It will change type to STRING automatically.` goes to the diagnostic output once per such field, before the file is written |
| a table name that cannot be a file name (`../x`, `a/b`, an empty name, …) | the file was written outside the folder, or the failed write was only logged | the whole batch throws `invalid table name: …`, no file is written |
| a table or column name with a quote, a backslash, a line break, a token such as `{name}`, `U+2028`, `U+2029` or the key `__proto__` | a broken or different file (`o'k` made `define('o'k', …`), the `json` route failed to parse, a later call could replace a column named `DataTypes.<type used before>` by code, the column `__proto__` was dropped | written as a string literal (`'o\'k'`), the column `__proto__` is kept as an own key (`["__proto__"]` in the `js` file), `U+2028` and `U+2029` are written as `\u2028` and `\u2029` (before: the raw character in the `js` file); no state is kept between calls |
| a failed write or a folder that cannot be created | recorded in the diagnostic output only, the call returned and later tables were still written | throws (see above); the earlier files stay, the later tables are not written |
| `tabs` is an array (or another object with index keys) | an empty file named by the index was written for each item, the diagnostic `name` was a number | the index is the table name (a string) and a normal model is written |
| `opt.cl` of the constructor that cannot be a file name (`../x`, …), at `createStorage` and `init` | the path was built and a file outside `opt.fdModels` was loaded and run | nothing is loaded; the existing message `can not import model: <cl>, need to use genModelsByDB, genModelsByTabs or create <cl>.<type>` is returned (the reason is in the diagnostic output) |
| the message of a failed query condition (`select`, `delAll`, `cvFind`) | quoted the value: `invalid find: value [x] does not match column type [int] at [..]`, `number must be finite, got [NaN]`, `value must be a string, … got [[object Object]]` | the value is never quoted: `invalid find: value does not match column type [int] at [..]`, `number must be finite`, `value must be a string, finite number, boolean, Date or null`; the column kind and the path stay. `invalid ctx: dateNoTz must be 'local', 'floating' or undefined` no longer quotes the value either |
| `genModelsByDB(option)` with `option.db` or `option.fdModels` | the values given to the constructor (`opt.db`, `opt.fdModels`) replaced them, so `option.db` and `option.fdModels` had no effect | `option.db` and `option.fdModels` (a non empty string) win over the constructor's values and the models are written where `option.fdModels` points; a value that is not given (`undefined`, `null`) keeps the constructor's value, and a given value that is not a string with content is refused in versions after 1.1.106 (see [below](#breaking-changes-invalid-opt-url-db-cl-storage-and-fdmodels-versions-after-11106)) |
| `genTransaction()` before `init()` | rejected with the **string** `'invalid sequelize'` | rejects with an **`Error`** whose `message` is `invalid sequelize` (registered as the package's own fixed message like `invalid find: …`) |
| sqlite with `useEncryption: true` and a quote in the user name or the password | the `PRAGMA key` statement was cut at the quote | the quote is doubled (`''`), so the key is the user name and password as given |

What did **not** change: the signatures and the return values of every function; `need <name>` and the other fixed messages; the diagnostic labels and the masking; the syntax of query conditions. The constructor no longer writes into the `opt` object you pass (no key is added, changed or removed; a frozen or sealed `opt` is fine), reads each key once (accessors are not read twice) and reads `logDetail` and `funLog` after the keys of the connection. An `opt` that is a primitive (`5`, `'abc'`) still throws the original `TypeError` (since the version after 1.1.106: `invalid opt: must be an object`). The constructor reads your `opt` once and does not keep it: changing it afterwards (for example `opt.cl`) no longer changes an existing instance (before, the instance used your object, so a later change took effect at the next call); create a new instance to change the table or the storage.

**Known limits** (unchanged and not part of this change): two tables whose names differ only in case collide on a case insensitive file system (Windows, macOS); a column named `__proto__`, `constructor` or `prototype` is written to the model file but `sequelize` leaves it out of the table it creates, `sequelize`'s sqlite dialect drops the backticks of a name (`a`b` becomes `ab`) and turns a lone surrogate into `U+FFFD`; a `js` model file that was already loaded in the process is not read again after it is rewritten (the `require` cache of Node); a table name longer than the file system allows passes the name check and fails when it is written (the throw described above).

### Breaking change: a model without a primary key takes the column of `opt.pk` (1.1.94)

| What | Before | Now |
|---|---|---|
| no column of the model is marked `primaryKey` and `opt.pk` names another column than `id` (for example `uid`) | the column `id` was taken as the primary key if the model had one; if it had none, `sequelize` added an `id` column that the table does not have and every query failed | the column named by `opt.pk` is taken as the primary key (in memory only, the model file is not written) |

Nothing changes for a model that already marks a primary key, or when `opt.pk` is not given (`id`).

### Breaking changes: constraints on `insert`, all or nothing, errors of failed rows (versions after 1.1.103)

| What | Before | Now | What to do |
|---|---|---|---|
| `insert` of a new key that violates another constraint (unique column; on sqlite also `CHECK`, `NOT NULL`, trigger) | skipped, `ok: 1`, no `error` event | the call rejects and nothing is written | handle the rejection; the cause is in `err.parent.message`. On mssql a `UNIQUE` constraint accepts one `NULL` only: use a filtered unique index |
| `insert` of several rows that fails half way | the rows before the failure stayed | nothing is written (not for encrypted sqlite and `postgres`) | drop clean-up code; split very large batches, since locks are held until the end |
| a hook of the model that queries the database without `options.transaction`, during `insert` of several rows | the query ran between the rows | the rows are written in a transaction on another connection; the query waits for its locks and the whole call rejects at the waiting limit | pass `options.transaction` to every query inside a hook |
| a transaction you manage yourself with `sequelize.query('BEGIN')`, and `insert` of several rows inside it | on sqlite the rows belonged to it | the rows are written on another connection: the call waits for your locks and rejects at the waiting limit; if you hold no lock yet, the rows are committed at once and your `ROLLBACK` does not undo them | use `genTransaction()` and pass `option.transaction` |
| a primary key that a setter or `beforeCreate` rewrites, inserted again | skipped | not supported, the call rejects | give the final key yourself |
| `insertBulk` with a nested transaction as `option.transaction` | rolling that transaction back afterwards left the rows of earlier calls in place; if it had already been committed, the call rejected and undid its rows | rolling it back undoes the rows of every call; if it has ended, the call rejects and changes nothing | remove work-arounds; do not use a transaction after it has ended |
| `option.transaction` that is nested in a transaction which has already been committed or rolled back, in `insert` (one row or several), `insertBulk`, `save`, `del` and `delAll` | the call succeeded, and the rows were written to or deleted from the next outer transaction that was still open; if the outermost one had ended, sqlite rejected with `SQLITE_MISUSE: Database is closed` | the call rejects, the `error` event is emitted once and nothing is changed | start a new transaction after one of the outer ones has ended |
| `save` or `del` with an `option.transaction` that has itself been committed or rolled back | resolved with `ok: 0` and an `err` for every row, one `error` event for each | the call rejects, one `error` event | handle the rejection |
| `save` or `del` with an `option.transaction` that is not a transaction object (`{}`, a non-empty string, `true`) | resolved with `ok: 0` and an `err` for every row, one `error` event for each | the call rejects, one `error` event | pass the object of `genTransaction()`, or leave the option out |
| `insert` (one row or several), `save`, `del` or `delAll` with an object that has the `connection` of a transaction but no `sequelize` (`{ connection }`) as `option.transaction` | the rows were written to or deleted from that connection | the call rejects, one `error` event and nothing is changed | pass the transaction itself: the object of `genTransaction()`, or of `transaction()` on the `sequelize` of the instance that `init()` gave you (`instance.mds.<table>.sequelize.transaction()`) |
| `err` of a failed row of `save` or `del` | `Validation error` or `can not save data[k].id in 3 tries` | the message of the database, which can contain data values | do not compare the old texts; do not return the text unchanged to a remote caller |
| an error without a message | `Error`, `null`, `[object Object]`, or an unrelated `TypeError` | `unknown error`, or the whole value as JSON when a hook throws a value that is not an `Error` | do not compare the old texts; for an `AggregateError` without a message the text is the messages of its `errors`, joined with `; ` (an `AggregateError` that has a message gives that message only) |
| closing the connection fails after a write | the call rejected although the data was written | the call resolves; one diagnostic line `sequelize close failed` | read `opt.funLog` if you need to know |
| a hook that leaves a prepared statement open on the connection of the transaction (sqlite), in `insertBulk` | the failure to close was thrown as an uncaught exception | the call returns its result; one diagnostic line `sequelize close failed` | finalize the statement in the hook |
| a hook that opens a nested transaction on `options.transaction` (`findOrCreate` does), when `insertBulk` with your `option.transaction` rejects | a part of the rows, or of what the hook wrote, stayed in your transaction | nothing of the call stays | remove work-arounds |
| `options.transaction` inside a hook of `insert` (a single row), `save`, `del` and `delAll`, when you pass `option.transaction` | the object you passed | a stand-in with another `id`; its connection, its state, `afterCommit`, `commit`, `rollback` and reading your own properties work as before | do not compare it with `===` or by `id`, and do not store properties on it |
| `options.transaction` inside a hook of `insert` of several rows, when you pass `option.transaction` | the object you passed | the savepoint of the call, as in `insertBulk`: `afterCommit` registered on it runs before `insert` returns, and a later rollback of your transaction does not take it back; `commit` and `rollback` end the savepoint only; your own properties cannot be read from it | register `afterCommit` on your own transaction |
| `options.transaction` inside a hook of `insertBulk`, when you pass `option.transaction` | the savepoint of the call, with the `id` of your transaction | the same savepoint, with another `id` | do not recognize your transaction by `id` |
| `options.transaction` inside a read hook (`beforeFind`) of `select` and `selectByPk`, when you pass `option.transaction` | the object you passed; if the hook opened a nested transaction (`findOrCreate`), rolling back your own nested transaction afterwards left earlier rows in place | a stand-in with another `id`; rolling back undoes all of them | remove work-arounds; do not compare it with `===` or by `id` |
| `save` of an object with inherited fields | the update wrote inherited fields | only own enumerable fields are written | copy the fields onto the object |
| `option.autoInsert` that is not a boolean (`null`, `0`, `''`) | treated as `false` | the default `true` | pass `false` |
| a port in `opt.url` that is not an integer from 1 to 65535 | accepted | the constructor throws `invalid port in opt.url` | correct the url |
| a `%` in the user name or the password of `opt.url` | used as written | the user name and the password are percent-decoded; one that cannot be decoded makes the constructor throw `invalid username or password in opt.url` | write `%` as `%25`, also for an encrypted sqlite file; names and passwords of letters and digits only are not affected |
| `@`, `:`, `/` and other special characters in the user name or the password of `opt.url` | `@` and `:` could not be used: the constructor threw, or read the host from the wrong place | every character can be used when it is written percent-encoded | build the url with `encodeURIComponent()` (see [User name and password in `opt.url`](#user-name-and-password-in-opturl)); values without `%` that worked before, non-ASCII ones included, do not change |
| the url of an encrypted sqlite file (`opt.useEncryption`) with an `@` or a second `://`, for example `sqlite://user:abc@def`, `sqlite://user:abc@:` or `sqlite://user:abc://def` | accepted, and everything from the first `@` or the second `://` on was ignored without a notice: the file is encrypted with the password `abc` | the constructor throws `invalid username or password in opt.url` | open the file with the part in front of the `@` or of the second `://` (`sqlite://user:abc`), then change the key of the file yourself if you want the longer password |
| `change` listeners that modify the result | the caller received the modified result | listeners receive a copy | return values from your own code |

Smaller changes: credentials are replaced by `***` in the text of the `error` event also when the thrown value itself produces the text (`toJSON`, `toString`); the value the call rejects with is then the original object (from `wsemi` 1.9.128 on, a copy without these two functions). The text of the event for the whole call is taken from the original value and is the same as the `err` of a row; a value whose text cannot be read (a revoked `Proxy`) is reported as `unknown error` in both. The error for a transaction that has ended is now made by this package: its text ends with `you can no longer use it`, and it has no `sql` property. `can not save data[k].id in 3 tries` is still reported when the key exists but the row cannot be updated, for example a row outside the `defaultScope`. An `opt.modelType` other than `'js'` and `'json'` counts as not given, so the message about a missing model names the `.js` file that is really looked for. An `opt.url` with no `@`, or with more than one, is now reported as `invalid username or password in opt.url` instead of an invalid host or port; so is an `@` or a second `://` after the port (`mssql://user:password@host:1433@x`), which was ignored without a notice before, so that such a url could be used: remove everything after the port. When setting the key of an encrypted sqlite file fails, the connection is closed before the call rejects, so the file does not stay in use. When `genModelsByTabs` replaces a model file that is a hard link, the content under the other name stays as it was, and the detail of `save file catch` (`opt.logDetail`, `opt.funLog`) reads `operation failed (code EISDIR)` instead of the system text.

What did **not** change: a primary key that already exists is skipped and never overwritten, duplicate keys inside one batch count once, `returnList` has the length and the order of the input, rows are written in the order of the input, `insertBulk` rejects on a key conflict, one failed row of `save` or `del` does not stop the others, and `select` and `selectByPk` still reject when closing the connection fails, return the same rows in the same order and leave it to `sequelize` to refuse a transaction that has ended.

### Breaking changes: rows without a key, options of calls without data, `nModified`, bytes (versions after 1.1.104)

| What | Before | Now | What to do |
|---|---|---|---|
| `[row, row]`, the same object twice without a primary key, in `insert`, `insertBulk` and `save` | both items got the same generated key: `insert` wrote one row, `insertBulk` rejected, `save` wrote one row | each item is a row with a key of its own | remove duplicates yourself if you relied on it |
| `[{}]` in `insert`, `insertBulk` and `save` | the empty result, nothing written | a row with a generated key is written, or the call rejects with `opt.autoGenPk: false` | leave empty objects out |
| `[{}]` in `del` | `[]` | one item with `ok: 0` and `err`, one `error` event | leave empty objects out |
| `insert`, `insertBulk`, `save`, `del` without data (`{}`, `[]`) and with an `option` that cannot be read, a closed instance, an `option.transaction` that has ended or is not a transaction | the empty result | the call rejects, one `error` event, as with data | handle the rejection; do not pass an instance or a transaction after it has ended |
| `save` with a field that is `undefined` | counted as a change: `nModified: 1`, an update was sent | the field counts as not given | give `null` to clear a field |
| a new row with a field that is `undefined`, when the model has a setter for it | the setter was called with `undefined`, and what it set was stored | the setter is not called | give the value, or a default in the model |
| `save` of values that are stored already but written differently or read back in another form (dates, booleans and JSON on sqlite, numeric text, rounded `DECIMAL`, `BIGINT` on mssql, values converted by a setter), or with a `VIRTUAL` field | `nModified: 1`, the row was written again, update hooks ran and `updatedAt` changed | `nModified: 0`, nothing is written | do not use a repeated `save` to refresh `updatedAt` or to run hooks |
| `save` of a value that equals the stored one, in a field whose setter converts it to another | skipped, `nModified: 0` | the converted value is written, `nModified: 1` | give the value the setter expects |
| `save` in which the only change is a key of `setterMethods` that is not a field itself but sets one | skipped, `nModified: 0` | the field is written, `nModified: 1` | leave the key out when you do not want it applied |
| a typed array, a `DataView`, an `ArrayBuffer` or a `SharedArrayBuffer` in a `BLOB` column | a text was stored without a notice: `new Uint8Array([1, 2, 3])` as the bytes of `1,2,3`, a `DataView` as those of `[object DataView]`; `insertBulk` on mssql rejected | the bytes are stored | rows that were written this way hold the text: write them again |
| a `Blob` or a `File` in a field that is stored | `[object Blob]`, or `{}` in a JSON column, was stored without a notice; text columns, and `insertBulk` on mssql, rejected with another message | `insert` and `insertBulk` reject, the row of `save` reports `ok: 0` | give `Buffer.from(await blob.arrayBuffer())` |
| content of length 0 (`Buffer.alloc(0)`, `''`, `[]`) in a `BLOB` column on mssql, in `insert` and `save` | failed with an error of the protocol stream | empty content is stored, as on sqlite | none |
| the text of the `error` event of a whole call when the text of the thrown value cannot be read | `***` | `unknown error`, as in the `err` of a row | compare with `unknown error` |

What did **not** change: the shape of all results, the values that are stored apart from the bytes above, and the empty result of a call without data and without a wrong option.

### Breaking changes: bytes in text, number, date and boolean columns, `null` in a `BLOB` column on mssql (versions after 1.1.105)

| What | Before | Now | What to do |
|---|---|---|---|
| a `Buffer` in a text, number, date or boolean column | another value was stored without a notice: on mssql `Buffer.from('abc')` as two other characters in an `NVARCHAR` column and as another id in a `UNIQUEIDENTIFIER` column, on sqlite binary content in a text column and `NaN` in a `FLOAT` column; `insertBulk` on mssql stored `Buffer.from([1, 2, 3])` as 66051 in an `INTEGER` column | `insert` and `insertBulk` reject and write nothing, the row of `save` reports `ok: 0`, with `invalid data: bytes can not be stored at [data[<index>].<field>]` | give `buf.toString('utf8')` when the bytes are text, `buf.toString('base64')` when they are not, or use a `BLOB` column |
| a typed array, a `DataView`, an `ArrayBuffer` or a `SharedArrayBuffer` in such a column | rejected with another message (`string violation: …`, `Validation failed for parameter …`, `Invalid value …`), or another value was stored: a date in a `DATE` column, `[object Object]` in a `UUIDV4` column on sqlite. A `DataView` in a `UUID`, `UUIDV4`, `ENUM`, `TIME` or `BOOLEAN` column on sqlite ended the whole process | as above | as above, with `Buffer.from(…)` first |
| `null` in a `BLOB` column on mssql, in `insert` and `save` | rejected by the server, so `save` could not clear the field | `NULL` is stored; `save` reports `nModified: 1`, or 0 when it is `NULL` already | remove work-arounds |
| a string or an array of numbers in a `BLOB` column on mssql, in `insertBulk` | rejected by the server | the same bytes as with `insert` are stored | none |
| a number, a boolean or an object in a `BLOB` column on mssql, in `insertBulk` | a number or a boolean was stored as the bytes of an integer (`5` as `0x00000005`), an object was rejected | the bytes of its text are stored, as with `insert` (`5` as `0x35`) | give a `Buffer` |
| a string in a `STRING.BINARY` column on mssql, in `insertBulk` | rejected by the server | its UTF-8 bytes are stored, as with `insert` | none |
| a typed array, a `DataView`, an `ArrayBuffer`, a `SharedArrayBuffer` or an array of numbers in a `STRING.BINARY` column | `insert` and `save` rejected (`string violation: …`), `insertBulk` stored a text or was rejected | the bytes are stored | remove work-arounds |
| a `Buffer` of one byte that is neither 0 nor 1 in a `BOOLEAN` column | the number of that byte was stored on sqlite, `true` on mssql | an error, as other bytes in this column | give the boolean |
| changing or clearing a `Buffer` directly after the call, or in an `error` or `change` listener of `save` | the changed content could be stored, for the call itself or for the rows after it | what you gave is stored | none |

Rows that were written the old way are not changed: on sqlite such a field is read back as a `Buffer`, on mssql as wrong characters. Write them again from the source.

What did **not** change: values that are not bytes, `BLOB` columns apart from the two rows above, the messages about a `Blob`, and the shape of all results.

### Breaking changes: invalid `opt`, `url`, `db`, `cl`, `storage` and `fdModels` (versions after 1.1.106)

There is no transition period and no option for the old behavior. A refusal of `opt` or of one of its keys happens in the constructor, before `sequelize` is created, before any connection is made and before any file or folder is created. A refusal of a key of `genModelsByDB(option)` is thrown synchronously by the call (the function does not return a promise then), also before any connection is made and before any folder is created.

| What | Before | Now | What to do |
|---|---|---|---|
| `opt.url`, `opt.db`, `opt.cl`, `opt.storage` or `opt.fdModels` that is given but is not a string with content: an empty string (for example from an environment variable that is set but empty), a number, a `URL` object, a `String` wrapper, an array | ignored, and the default (`mssql://username:password@localhost:1433`, `worm`, `test`, `./worm.db`, `./models`) was used: the rows went to a place nobody had asked for, without any message | the constructor throws `invalid opt.<name>: must be a non-empty string`, whether or not the dialect uses that key; `undefined` and `null` still mean "not given" and use the default | pass a string, or leave the option out to use the default. Rows written before with an invalid `opt.storage` are in `./worm.db` of the working directory |
| an `opt` that is not an object: a string, a number, an array, a function, a `Map`, a `Date` | a string or a number threw the engine's `TypeError`; an array or a function was accepted and every default was used | the constructor throws `invalid opt: must be an object`. Class instances and objects without a prototype are accepted as before | pass `{ url, db, cl }` |
| `null` as `opt` | the engine's `TypeError` | every default is used, as with `undefined` | none |
| a segment of `opt.storage` or `opt.fdModels` that ends with a dot (`k.`, `a./k.sqlite`) | accepted; on Windows it led to the same file or folder as the name without the dot | the constructor throws `invalid opt.<name>: must not end with a dot` on every platform. The segments `.` and `..`, and an `opt.storage` that starts with `file:`, are accepted as before | use a name that does not end with a dot. On Windows the rows written under `k.` are in `k`; on other platforms rename the file or the folder first |
| an `opt.storage` whose last segment (the file name) ends with a space (`k `, `a/k.sqlite `) | accepted; on Windows `sqlite` opened the same file as for the name without the space | the constructor throws `invalid opt.storage: must not end with a space` on every platform and for every dialect. A space at the end of a folder name (`a /k.sqlite`) and an `opt.storage` that starts with `file:` are accepted as before | use a file name that does not end with a space. On Windows the rows written under `k ` are in `k`; on other platforms rename the file first |
| `genModelsByDB(option)`: an `option.db`, `option.fdModels` or `option.storage` that is given but is not a string with content | `option.db` and `option.fdModels` were ignored and the constructor's values were used; `option.storage` as an empty string led to the working directory, and any other value, also a key given as `undefined` or `null`, threw the `TypeError` of `path.resolve` | throws `invalid option.<name>: must be a non-empty string`; `undefined` and `null` mean "not given" for all three keys and use `opt.db`, `opt.fdModels` and `./worm.db` | pass a string, or leave the key out |
| `genModelsByDB(option)`: an `option.fdModels` or `option.storage` that the constructor would refuse as `opt.fdModels` or `opt.storage` (a segment that ends with a dot, a file name that ends with a space, a lone surrogate; with `dialect: 'sqlite'` also a `NUL` or `':memory:'`), or an `option.db` with a lone surrogate | not checked by this function | throws the same message with `option.` in place of `opt.`, for example `invalid option.fdModels: must not end with a dot` | as for the constructor |
| `opt.fdModels` with a lone surrogate | accepted; two different names could lead to the same folder | the constructor throws `invalid opt.fdModels: string contains lone surrogate`, as for the other four keys | use a well formed name |

What did **not** change: every valid setting, the other options (`modelType`, `pk`, `autoGenPk`, `useStable`, `useEncryption`, `logging` and so on: a readable value of the wrong type still falls back to the default), the messages for an `opt.url` that cannot be parsed, and `':memory:'` and `file:` as `opt.storage`. On Windows `opt.storage` names that differ only in letter case still lead to the same file; the constructor does not check this. SQL Server does not count the spaces at the end of a database name when it compares names, so `opt.db: 'worm'` and `opt.db: 'worm '` are the same database there; the constructor does not check this either.

### Breaking changes: listeners, arguments, instances, items that are not objects, model files (versions after 1.1.108)

There is no transition period and no option for the old behavior.

| What | Before | Now | What to do |
|---|---|---|---|
| `change` and `error` listeners | called in turn until one of them threw | every listener is called; one that throws, or whose promise rejects, gives one diagnostic line and changes nothing else | remove work-arounds |
| changing `find`, `option` or the object given as a key directly after the call | the changed content could be used, when the call waited in the queue | what you gave at the moment of the call is used, as for `data` | set everything before the call |
| an item that is not an object (`null`, a number, a string, an array, a `Date`, a `Map`, a function) in the array given to `insert`, `insertBulk` or `save` | an error of the JavaScript engine (`Cannot set properties of null …`); a `Date`, a `Map` or a function was stored as an empty row with a generated key; in `save` the other rows were written; with `opt.autoGenPk: false` the message was `invalid data[<index>].<pk>, autoGenPk is false` | the call rejects before anything is written, with `invalid data[<index>]: must be an object` | filter the array first. `[]` and `[null]` are still "no data" |
| a single object with a `Symbol.toStringTag` of its own or of its class | treated as "no data", or as an array when the tag was `Array` | one row, when it has a field. In an array it was a row before, too | none |
| an accessor on the prototype of a row (a `get` of a class, for example) | it was read by the checks | it is not called: only own, enumerable fields are checked and stored | give the value as an own field when it has to be stored |
| a row in an array that has an own field with the name of an accessor or of a read-only property of its prototype | the field could be lost, or the call rejected with `invalid data: must be a readable value` | the own field is stored | none |
| a row whose prototype is a `Proxy` with a throwing `ownKeys` or `getPrototypeOf` trap | the call could be rejected with `invalid data: must be a readable value` or with the text of the trap's own error | the traps are not triggered; the own fields are used | none |
| an `ArrayBuffer`, a `SharedArrayBuffer`, a `Date`, a `Map` or a `Set` from another realm (`vm`, `jest`) | an `ArrayBuffer` was stored as the text `[object ArrayBuffer]` in a `BLOB` column; `insertBulk` refused a `Date` in a text column | the same result as for a value of this realm | none |
| `init()` twice, or a call without `option.instance` while you hold an instance | closing one instance, and the end of a call without `option.instance`, ended the other instances as well: they rejected with `instance is closed, need to use init() to get a new instance`. With parallel calls and `opt.useStable: false` a connection could stay open, and the sqlite file could not be deleted | every instance has a connection of its own, stays usable until its own `close()`, and `close()` can be called more than once | close every instance that you make with `init()`; nothing else closes it any more |
| `createStorage()` together with other calls | ran at the same time as they did | waits in the queue as they do (`opt.useStable: true`) | do not wait for it inside a hook |
| a model file that exists but cannot be loaded (a syntax error, a definition that throws, JSON that is not valid) | rejected with `…, need to use genModelsByDB, genModelsByTabs or create <cl>.<type>` | rejects with `can not import model: <cl>, failed to load <cl>.<type>`; the original error is in the [diagnostic output](#diagnostic-output-optlogdetail-optfunlog-and-optlogging) with `logDetail` or `funLog`. A file that does not exist is reported as before | correct the file |
| a `js` model file that is rewritten while the process runs | the first version was used until the process ended | the file is loaded again when its content has changed, as a `json` file always was. Files that the model file loads with `require` are not watched | none |
| `genModelsByTabs(fd, tabs, opt)`: an `fd` that is given but is not a string with content | the default folder `./models` was used | throws `invalid fd: must be a non-empty string` before a folder is made; a lone surrogate and a segment that ends with a dot are refused as well. `undefined` and `null` still use the default | pass a string, or leave it out |
| a relative `opt.fdModels` | resolved at each call | resolved once, by the constructor, as `opt.storage` | give an absolute path when you change the working directory before you create the object |
| an sqlite url without `opt.useEncryption` that has no user name and password, such as `sqlite://` | the constructor threw `invalid username or password in opt.url` | accepted | none |
| `DECIMAL` without a precision on sqlite: a condition or a primary key with decimals (`select({ price: '12.34' })`) | rejected (`… with scale [0]`) | accepted, because sqlite stores the decimals. On mssql such a column is `DECIMAL(18,0)`, and the value is refused as before | none |
| `save` of a number below 0.0001, or with more than 13 digits, in a text column | could be taken as unchanged although sqlite stores it in another form (`0.00001` as `1.0e-05`) | written, `nModified: 1` | give the text itself when the form matters |

What did **not** change: the names, the arguments and the results of the functions, the names and the arguments of the events, the diagnostic labels, `[]` and `[null]` as "no data", and the `ok: 0` of `del` for an item without a key.

### Breaking changes: built-in values that carry fields, bytes, `Blob`, repeated local times, `DECIMAL` on postgres (versions after 1.1.109)

There is no transition period and no option for the old behavior.

| What | Before | Now | What to do |
|---|---|---|---|
| a built-in value with fields added to it (a `Blob`, a `File`, a `URL`, an `AbortSignal` …), and an object whose prototype comes from a built-in class, given as a row | its fields were stored as one row | it is not a row: in an array it rejects `insert`, `insertBulk` and `save` with `invalid data[<index>]: must be an object`, on its own it is "no data", and `del` gives `ok: 0` for it. Classes of your own are not affected, also those that extend `EventTarget` | give the fields as a plain object, for example `insert({ ...v })` |
| bytes whose `ArrayBuffer` was resized below them | stored as empty content | the call rejects with `invalid data: must be a readable value` | copy the bytes before you shrink the buffer |
| a `Blob`, a `File` or a `DOMException` given as `opt` | its fields were read as options | the constructor throws `invalid opt: must be an object` | give a plain object |
| `del` with an item that is not an object, whose key is an accessor | the accessor was called, and the whole call was rejected when it threw | the item gives `ok: 0` and the other rows are deleted | none |
| an item that is not an object, in the `data` of the `error` event of a refused batch | a copy | the object you gave | do not change it in a listener |
| a `Blob` that a setter, a hook or the default value of the model puts into a column | stored as the text `[object Blob]`, `[object Object]` or `{}` | `insert` and `insertBulk` reject, and `save` reports `ok: 0` for that row, with `invalid data: a Blob can not be stored at [data[<index>].<field>]` | store its bytes: `Buffer.from(await blob.arrayBuffer())` |
| a typed array, a `DataView` or an `ArrayBuffer` in a `BLOB` column with a setter | the setter ran twice, the second time with a `Buffer` | it runs once, with the value you gave; the validators, the hooks and the `change` event see that value too | accept every form of bytes in such a hook |
| a typed array, a `DataView` or an `ArrayBuffer` that a setter or a hook makes itself and puts into a `BLOB` column | stored as text, such as `1,2,3` | stored as its bytes | save the rows again that hold such text |
| `genTransaction()` while another `init()` is still running, or after one that failed | it could use the instance of that `init()` and reject | it uses the last instance whose `init()` succeeded | none |
| `DECIMAL` without a precision on `postgres`: a condition or a primary key with decimals (`select({ price: '0.05' })`) | rejected (`… with scale [0]`) | accepted, because postgres stores the decimals | none |
| `cvFind` with `dateNoTz: 'local'`: a time that happens twice in the host time zone | the earlier one was used | rejects with `invalid find: date-time occurs twice in the host time zone at [<path>]` | give the time with its offset (`2026-11-01T01:30:00-04:00`) or a `Date` |
| `cvFind` with `dateNoTz: 'local'`: a time that does not exist in the host time zone | rejected with `invalid find: value does not match column type [date] at [<path>]` | rejected with `invalid find: date-time does not exist in the host time zone at [<path>]` | compare with the new text |
| `createStorage`: the model file is loaded, but the table is not created (the database cannot be reached or opened, or it refuses the statement) | rejected with `can not import model: <cl>, need to use genModelsByDB, genModelsByTabs or create <cl>.<type>`, although the file was there; the diagnostic label was `can not import model` | rejects with `can not create table: <cl>`; the label is `can not create table`, and the original error is in the diagnostic output as before | compare with the new text |
| `sqlite3` in `package.json` | in `dependencies`: when its install script failed, the whole `npm install` failed | in `optionalDependencies`: npm leaves it out and goes on; only `sqlite` needs it, and then rejects with `Please install sqlite3 package manually` | do not install with `--omit=optional` when you use `sqlite` |

What did **not** change: `select` and `delAll` of this package never set `dateNoTz`, so they reject a date string without a time zone as before; `dateNoTz: 'floating'`; a `VIRTUAL` field and a JSON column whose `Blob` has a `toJSON` function of its own.

### Breaking changes: waiting limits, and model files written again by `genModelsByDB` (versions after 1.1.110)

There is no transition period. The names, the arguments and the results of the functions are unchanged, and nothing changes for a call that does not reach a limit. `sqlite` keeps its waiting limits.

**Waiting limits.** The two new options and the whole table are in [Waiting limits](#waiting-limits).

| What | Before | Now | What to do |
|---|---|---|---|
| mssql, one statement | at most 15 seconds | at most 5 minutes. A statement that waits for a lock waits as long, and with `opt.useStable: true` the other calls of the process wait behind it | `queryTimeoutMs: 15000` gives the former limit |
| mssql, connecting | at most 15 seconds | at most 30 seconds | `connectTimeoutMs: 15000` gives the former limit |
| postgres, connecting | no limit from this package | at most 30 seconds | set `connectTimeoutMs` when you need longer |
| postgres, one statement | no limit from this package | at most 5 minutes. The connection sends `statement_timeout`, which replaces a limit set on the role or the database | move such a limit to `queryTimeoutMs`. Behind PgBouncer, add `statement_timeout` to its `ignore_startup_parameters` |
| mysql and mariadb, connecting | the default of the driver | 30 seconds are passed to the driver as `connectTimeout` | set `connectTimeoutMs` |
| the error when connecting takes too long | the error of the driver, for example `Failed to connect to <host>:<port> in 15000ms` | `connection timeout` with `err.code` `'TIMEOUT'`, without `err.parent.code` | compare `err.code` |
| the error when no connection of the pool becomes free | `Operation timeout` | `pool timeout` with `err.code` `'TIMEOUT'` | compare `err.code` |
| mssql, the error of a write that takes too long | `Timeout: Request failed to complete in 15000ms`, `err.parent.code` `'ETIMEOUT'` | `query timeout` with `err.code` `'TIMEOUT'`, and `commit timeout` for `COMMIT`: the write may have been carried out. `insert` of several rows and `insertBulk` give the error of the driver as before once they are rolled back | look at the data before you send the write again |
| `createStorage()` that takes too long | rejected with the text `can not create table: <cl>` | rejects with the error of the timeout | expect an `Error` as well as the text |

**Model files.** Run `genModelsByDB` again to get these changes; a model file you already have works as before. They come from `w-auto-sequelize` 1.0.133, whose README lists all of them. What you can see in this package:

| Column | Before | Now | What to do |
|---|---|---|---|
| a default value that is a function or an expression, such as `lower('ABC')` or `(1 + 2)` | a row written without the column got the text of the expression in a text column, and was refused in a column of another type | the row gets the value the database computes | look for rows that hold such a text and correct them |
| a generated column of sqlite | not in the model file, so `select` did not return it | `select` returns it, and it can be used in a condition. `insert`, `insertBulk` and `save` leave out a value you give for it, so a row you have read can be changed and saved again | none |
| `money` and `smallmoney` of sqlite and mssql | the name of the type | `DECIMAL(19, 4)` and `DECIMAL(10, 4)`. Stored and returned as before; a condition has to be a number, or a text that is one | none |
| `smalldatetime` of mssql | the name of the type; a text such as `'2026-01-02 03:04:00'` could be written | `DATE`, as for `datetime`. `sequelize` 6 sends a date with its offset, which SQL Server refuses for these two types: `Conversion failed when converting character string to smalldatetime data type.` Reading is not affected | when you write such a column, put `type: 'SMALLDATETIME'` back into the model file |
| an array of postgres | the text form `'{1,2}'` was accepted by a write and by a condition | give an array: `[1, 2]`. The text form rejects with `values.map is not a function`, and a condition on the column is not possible | give arrays |
| `bit(1)` of postgres | a condition was refused | write and compare the text `'1'` or `'0'`; `true` and `false` are refused, as before | none |
| a type of postgres made by a user that is not an enum | the model file could not be loaded | it is loaded. Values are texts, such as `'(1,x)'` | none |
| a foreign key of more than one column on postgres | only the first column had `references` | every column has it | none |

A computed column of mssql and a generated column of postgres are in the model file, as before, and a write that holds a value for them is refused by the database. Leave the column out of the row.

### Breaking changes: errors of a model file in `src/importModels.mjs` (versions after 1.1.111)

This concerns only a program that imports `src/importModels.mjs` itself. The functions of this package reject with the same texts as before, and a model file that can be loaded gives the same model.

When the file cannot be used, the promise rejects with a fixed message that holds neither the path nor a part of the file. Compare `err.code`, not the message. The original error is in `err.cause`, which is not enumerable; do not show it to a user.

| The model file | Message | `err.code` | Before |
|---|---|---|---|
| (`js` and `json`) does not exist, or cannot be read | `can not read model file` | the code of the system, such as `'ENOENT'`, `'EISDIR'`, `'EBUSY'` | `json`: the error of the system, with the same code. `js`: the error of `require`, with the code `'MODULE_NOT_FOUND'` or the code of the system |
| (`json`) is not a JSON5 text | `invalid model file: must be a valid JSON5 text` | `'E_MODEL_PARSE'` | the `SyntaxError` of `json5` |
| (`json`) is a JSON5 text from which no model can be defined, for example `null`, a column that is `null`, a type that does not exist | `invalid model file: can not define a model from its content` | `'E_MODEL_DEFINE'` | a `TypeError`, or the error of `sequelize` |

An error that a `js` model file throws itself, such as a syntax error or a module that it requires and that is missing, is passed on unchanged, as before.

In the diagnostic output for such a file (see `opt.funLog`), `errType` is `'Error'` in the last two rows, where it was `'SyntaxError'` or `'TypeError'`.

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-orm-reladb/WOrm.html).
