import Module from 'module'
import { EventEmitter } from 'events'


//驅動之替身(測試工具, 不帶.test.中綴): 供sequelize載入, 以真的sequelize連線管理與查詢流程驗本套件之逾時處置(rulebook R49), 不連網
//  - 由act決定每一步之結果: 引數{ kind, sql, conn }, kind為'connect'、'query'(sql為語句文字; mssql之交易控制為BEGIN、COMMIT、ROLLBACK、SAVE)、'setup'(連線後由sequelize自送之設定)與'end'(皆只postgres); conn為第幾條連線(由1起)
//    回傳undefined者照常成功; 'mute'為永不回應; 'cancel'為於每句上限(驅動或伺服器所收到之設定值)到時回報已取消; { ms }為ms毫秒後成功; { err }為失敗; { rows }為所得之列, 未給者為空, 要求回傳所寫入之列者為一列
//  - postgres之首條連線於取得版本後即由sequelize關閉, 其後另開一條
//  - 比真驅動少者: 不經網路與協定解析, 驅動自己之連線與取消計時; 由api-timeout(假TDS伺服器與真tedious)與真資料庫之案補足


//withStubs, 於fn執行期間以替身取代所列之驅動(鍵為套件名)
export let withStubs = async (libs, fn) => {
    let old = Module._load
    Module._load = function(request, ...rest) {
        return Object.hasOwn(libs, request) ? libs[request] : old.call(this, request, ...rest)
    }
    try {
        return await fn()
    }
    finally {
        Module._load = old
    }
}


//rowsOf, 未指定所得之列者
let rowsOf = (sql) => (/\b(OUTPUT INSERTED|RETURNING)\b/.test(sql) ? [{ id: 'a', name: null }] : [])


//genStep, 依act之結果執行一步: done為完成函數(err, rows), late為每句上限之{ ms, genErr }; 回傳中止函數, 其後done不再被呼叫
let genStep = (r, done, late) => {
    let isDone = false
    let end = (...args) => {
        if (!isDone) {
            isDone = true
            done(...args)
        }
    }
    let t = null
    if (r === 'cancel') {
        t = setTimeout(() => end(late.genErr()), late.ms)
    }
    else if (r !== 'mute') {
        let run = () => end(r?.err ?? null, r?.rows)
        r?.ms ? t = setTimeout(run, r.ms) : queueMicrotask(run)
    }
    return (err) => {
        clearTimeout(t)
        end(err)
    }
}


/**
 * 產生pg之替身
 *
 * @param {Function} act 輸入決定各步結果之函數
 * @returns {Object} 回傳{ lib, log }，log依序記['new', 設定]、['query'或'setup', 語句, 第幾條連線]、['end', 第幾條連線]、['kill', 第幾條連線]
 */
export let genPg = (act = () => undefined) => {
    let log = []
    let n = 0
    class Client extends EventEmitter {
        constructor(cfg) {
            super()
            this.n = ++n
            this.cfg = cfg
            this.stops = new Set()
            log.push(['new', cfg])
            this.connection = new EventEmitter()
            this.connection.stream = {
                destroy: () => {
                    if (this.dead) {
                        return
                    }
                    this.dead = true
                    log.push(['kill', this.n])
                    let err = new Error('Connection terminated unexpectedly')
                    let isIdle = this.stops.size === 0
                    for (let stop of this.stops) {
                        stop(err)
                    }
                    this.emit('end')
                    if (isIdle && this.ready && !this._ending) {
                        this.emit('error', err)
                    }
                },
            }
        }

        step(o, done) {
            let stop = genStep(act({ ...o, conn: this.n }), (...args) => {
                this.stops.delete(stop)
                done(...args)
            }, {
                ms: this.cfg.statement_timeout,
                genErr: () => Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' }),
            })
            this.stops.add(stop)
        }

        connect(cb) {
            this.step({ kind: 'connect' }, (err) => {
                if (!err) {
                    this.ready = true
                    this.connection.emit('parameterStatus', { parameterName: 'server_version', parameterValue: '17.0' })
                    this.connection.emit('parameterStatus', { parameterName: 'standard_conforming_strings', parameterValue: 'on' })
                }
                cb(err)
            })
        }

        query(sql, ...rest) {
            let cb = rest.pop()
            let isSetup = cb === undefined //連線後由sequelize自送之設定
            let pm = null
            if (isSetup) {
                pm = new Promise((resolve, reject) => {
                    cb = (err, r) => (err ? reject(err) : resolve(r))
                })
            }
            let kind = isSetup ? 'setup' : 'query'
            log.push([kind, sql, this.n])
            this.step({ kind, sql }, (err, rows = rowsOf(sql)) => cb(err, { rows, rowCount: rows.length, command: 'SELECT' }))
            return pm
        }

        end(cb) {
            this._ending = true
            log.push(['end', this.n])
            this.step({ kind: 'end' }, cb)
        }
    }
    return { lib: { Client, types: { getTypeParser() {}, setTypeParser() {} } }, log }
}


/**
 * 產生tedious之替身
 *
 * @param {Function} act 輸入決定各步結果之函數
 * @returns {Object} 回傳{ lib, log }，log依序記['new', 設定之options]、['query', 語句, 第幾條連線]、['kill', 第幾條連線]
 */
export let genTedious = (act = () => undefined) => {
    let log = []
    let n = 0
    class RequestError extends Error {
        constructor(msg, code) {
            super(msg)
            this.code = code
        }
    }
    class Request extends EventEmitter {
        constructor(sql, cb) {
            super()
            Object.assign(this, { sql, cb })
        }

        addParameter() {}
    }
    class Connection extends EventEmitter {
        constructor(cfg) {
            super()
            this.n = ++n
            this.options = cfg.options
            this.STATE = { INITIALIZED: { name: 'Initialized' } }
            this.state = this.STATE.INITIALIZED
            this.stop = null
            log.push(['new', cfg.options])
        }

        step(o, done) {
            this.stop = genStep(act({ ...o, conn: this.n }), (...args) => {
                this.stop = null
                done(...args)
            }, {
                ms: this.options.requestTimeout,
                genErr: () => new RequestError(`Timeout: Request failed to complete in ${this.options.requestTimeout}ms`, 'ETIMEOUT'),
            })
        }

        connect() {
            this.step({ kind: 'connect' }, (err) => {
                if (!err) {
                    this.state = { name: 'LoggedIn' }
                }
                this.emit('connect', err)
            })
        }

        send(sql, cb, onRow = () => {}) {
            if (this.state.name !== 'LoggedIn') {
                cb(new RequestError('Requests can only be made in the LoggedIn state', 'EINVALIDSTATE'))
                return
            }
            log.push(['query', sql, this.n])
            this.step({ kind: 'query', sql }, (err, rows = rowsOf(sql)) => {
                if (err) {
                    cb(err)
                    return
                }
                for (let row of rows) {
                    onRow(Object.entries(row).map(([colName, value]) => ({ metadata: { colName, type: { id: 0 } }, value })))
                }
                cb(null, rows.length)
            })
        }

        execSql(rq) {
            this.send(rq.sql, rq.cb, (cols) => rq.emit('row', cols))
        }

        beginTransaction(cb) {
            this.send('BEGIN', cb)
        }

        commitTransaction(cb) {
            this.send('COMMIT', cb)
        }

        rollbackTransaction(cb) {
            this.send('ROLLBACK', cb)
        }

        saveTransaction(cb) {
            this.send('SAVE', cb)
        }

        close() {
            if (this.closed) {
                return
            }
            this.closed = true
            this.state = { name: 'Final' }
            log.push(['kill', this.n])
            this.stop?.(new RequestError('Connection closed before request completed.', 'ECLOSE'))
            process.nextTick(() => this.emit('end'))
        }
    }
    let ISOLATION_LEVEL = {}
    return { lib: { Connection, Request, RequestError, ISOLATION_LEVEL, TYPES: { NVarChar: 1, Int: 2, BigInt: 3, Numeric: 4, VarChar: 5, Bit: 6, VarBinary: 7 } }, log }
}
