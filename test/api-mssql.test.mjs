import net from 'net'
import { execFile } from 'child_process'
import { promisify } from 'util'
import Sequelize from 'sequelize'
import { defineSuites } from './api-suite.mjs'
import { defineWhitelistSuites } from './api-find-whitelist.mjs'
import { defineDateWriteSuites } from './api-date-write.mjs'
import { defineWellformedSuites } from './api-wellformed.mjs'
import { defineLowerCaseSuites } from './api-lower-cases.mjs'
import { defineScopeSuites } from './api-scope.mjs'
import { defineFloatSuites } from './api-float.mjs'
import { definePkGivenSuites } from './api-pkgiven.mjs'
import { definePkOwnSuites } from './api-pkown.mjs'
import { defineConstraintSuites } from './api-constraint.mjs'
import { defineRowInputSuites } from './api-rowinput.mjs'
import { defineCallSnapSuites } from './api-callsnap.mjs'
import { defineConnErrSuites } from './api-connerr.mjs'
import { defineTdsEncryptRealSuites } from './api-tdsencrypt-real.mjs'
import { defineUrlCredRealSuites } from './api-urlcred-real.mjs'
import { defineTimeoutRealSuites } from './api-timeout-real.mjs'


//測試自行創建docker容器供MSSQL服務, 測試結束即銷毀, 故僅需環境已安裝docker


let execFileAsync = promisify(execFile)

let ctName = 'worm-test-mssql'
let ctImage = 'mcr.microsoft.com/mssql/server:2022-latest'
let saPassword = 'Worm#Mssql2026'
let ctHost = '127.0.0.1' //容器對外之位址, 只綁本機, 不對區域網路開放
let ctPort = null //容器對外埠, 由getFreePort動態取得, 避免與既有MSSQL服務衝突
let sqAdmin = null //以sa長駐之連線, 供案中即時查看伺服器端狀態


let delay = (ms) => {
    return new Promise((resolve) => {
        setTimeout(resolve, ms)
    })
}

//getFreePort, 由系統配發空閒埠(與容器綁於同一位址)
let getFreePort = () => {
    return new Promise((resolve, reject) => {
        let srv = net.createServer()
        srv.on('error', reject)
        srv.listen(0, ctHost, () => {
            let port = srv.address().port
            srv.close(() => {
                resolve(port)
            })
        })
    })
}

//docker, 以陣列傳參不經shell, 避免路徑與引號轉譯問題
let docker = (args) => {
    return execFileAsync('docker', args)
}

//sqlcmd, 於容器內以sa執行語句, -b令錯誤時回傳非0離開碼
let sqlcmd = (args) => {
    return docker(['exec', ctName, '/opt/mssql-tools18/bin/sqlcmd', '-C', '-S', 'localhost', '-U', 'sa', '-P', saPassword, '-b', ...args])
}

//startContainer, 創建容器並等待服務就緒, 再建置測試用資料庫與帳號
let startContainer = async () => {

    //check docker
    await docker(['version', '--format', '{{.Server.Version}}'])
        .catch(() => {
            throw new Error('需先安裝並啟動docker才能執行mssql測試')
        })

    //清除前次殘留容器(-v連其匿名volume一併移除)
    await docker(['rm', '-f', '-v', ctName]).catch(() => {})

    //run, getFreePort取得埠到docker綁定之間可能被同機其他程序佔用(綁定失敗), 故換埠重試
    for (let i = 0; ; i++) {
        ctPort = await getFreePort()
        try {
            await docker(['run', '-d', '--rm', '--name', ctName, '-e', 'ACCEPT_EULA=Y', '-e', `MSSQL_SA_PASSWORD=${saPassword}`, '-p', `${ctHost}:${ctPort}:1433`, ctImage])
            break
        }
        catch (err) {
            if (i >= 4 || String(err.message).indexOf('bind') < 0) {
                throw err
            }
            await docker(['rm', '-f', '-v', ctName]).catch(() => {})
        }
    }

    //等待服務就緒, 首次需拉取映像故給予較長時間
    let ready = false
    for (let i = 0; i < 90; i++) {
        let ok = await sqlcmd(['-Q', 'SELECT 1'])
            .then(() => true)
            .catch(() => false)
        if (ok) {
            ready = true
            break
        }
        await delay(2000)
    }
    if (!ready) {
        throw new Error('mssql容器啟動逾時')
    }

    //建置資料庫worm與帳號username/password(db_owner)
    await sqlcmd(['-Q', 'CREATE DATABASE worm;'])
    await sqlcmd(['-Q', `CREATE LOGIN username WITH PASSWORD='password', CHECK_POLICY=OFF, CHECK_EXPIRATION=OFF, DEFAULT_DATABASE=worm;`])
    await sqlcmd(['-d', 'worm', '-Q', 'CREATE USER username FOR LOGIN username; ALTER ROLE db_owner ADD MEMBER username;'])

}

//stopContainer, 銷毀容器: 強制移除須帶-v, 否則映像宣告之VOLUME會成為懸置之匿名volume(逐次累積而佔滿磁碟); 移除後回驗容器與其volume皆已不存在
let stopContainer = async () => {

    //vols, 先記下容器掛載之volume名稱(移除後即無從查詢)
    let vols = await docker(['inspect', '-f', '{{range .Mounts}}{{if eq .Type "volume"}}{{.Name}} {{end}}{{end}}', ctName])
        .then((r) => String(r.stdout).trim().split(/\s+/).filter((v) => v !== ''))
        .catch(() => [])

    await docker(['rm', '-f', '-v', ctName]).catch(() => {})

    //回驗: 容器已不存在
    let left = await docker(['ps', '-a', '-q', '--filter', `name=^${ctName}$`]).then((r) => String(r.stdout).trim())
    if (left !== '') {
        throw new Error(`mssql容器[${ctName}]移除後仍存在`)
    }

    //回驗: 其volume已隨容器移除
    for (let v of vols) {
        let still = await docker(['volume', 'inspect', v]).then(() => true, () => false)
        if (still) {
            throw new Error(`mssql容器[${ctName}]之volume[${v}]未隨容器移除`)
        }
    }

}


//countAdmin, 以sa長駐之連線查個數(語句須以n為欄名); 案中之等候一律用此而不用sqlcmd: docker exec於整機滿載時一次可逾15秒
let countAdmin = async (sql) => {
    let [rows] = await sqAdmin.query(sql)
    return rows[0].n
}


//killSessions, 令指定行程(tedious登入時回報之host_process_id)之連線於伺服器端被終止(KILL), 回傳被終止之連線數(api-connerr之hook);
//inflight情境先等語句進入伺服器端執行(WAITFOR, 以可觀察條件輪詢而非固定延時)再終止
let killSessions = async ({ pid, scenario }) => {
    let pidN = Number(pid)
    let mine = `s.login_name = 'username' AND s.is_user_process = 1 AND s.host_process_id = ${pidN}`
    if (scenario === 'inflight') {
        let waiting = 0
        for (let i = 0; i < 120 && waiting < 1; i++) {
            waiting = await countAdmin(`SELECT COUNT(*) AS n FROM sys.dm_exec_requests r JOIN sys.dm_exec_sessions s ON s.session_id = r.session_id WHERE r.wait_type = 'WAITFOR' AND ${mine}`)
            if (waiting < 1) {
                await delay(250)
            }
        }
    }
    let n = await countAdmin(`SELECT COUNT(*) AS n FROM sys.dm_exec_sessions s WHERE ${mine}`)
    await sqAdmin.query(`DECLARE @k nvarchar(max) = N''; SELECT @k = @k + N'KILL ' + CAST(s.session_id AS nvarchar(10)) + N';' FROM sys.dm_exec_sessions s WHERE ${mine}; EXEC(@k);`)
    return n
}


//waitBlocked, 等到username之連線有語句被其他連線之鎖擋住而等候(api-constraint之死結案; 以可觀察條件輪詢而非固定延時)
let waitBlocked = async () => {
    for (let i = 0; i < 300; i++) {
        if (await countAdmin(`SELECT COUNT(*) AS n FROM sys.dm_exec_requests r JOIN sys.dm_exec_sessions s ON s.session_id = r.session_id WHERE r.blocking_session_id <> 0 AND s.login_name = 'username'`) >= 1) {
            return
        }
        await delay(50)
    }
    throw new Error('no blocked request')
}


//encInfo, 該行程(tedious登入時回報之host_process_id)之各連線之program_name與encrypt_option(api-tdsencrypt-real之hook, R21-7)
let encInfo = async ({ pid }) => {
    let r = await sqlcmd(['-h', '-1', '-W', '-s', ',', '-Q', `SET NOCOUNT ON; SELECT s.program_name, c.encrypt_option FROM sys.dm_exec_sessions s JOIN sys.dm_exec_connections c ON c.session_id = s.session_id WHERE s.login_name = 'username' AND s.is_user_process = 1 AND s.host_process_id = ${Number(pid)}`])
    return String(r.stdout).split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '').map((l) => {
        let [app, enc] = l.split(',')
        return { app, enc }
    })
}


let getOpt = (ex = {}) => {
    return {
        url: `mssql://username:password@${ctHost}:${ctPort}`,
        db: 'worm',
        cl: 'users',
        fdModels: './models',
        ...ex,
    }
}


before(async function() {
    this.timeout(600000) //含拉取映像與服務啟動
    await startContainer()
    sqAdmin = new Sequelize('master', 'sa', saPassword, { dialect: 'mssql', host: ctHost, port: ctPort, logging: false, pool: { min: 1, idle: 3600000 }, dialectOptions: { options: { trustServerCertificate: true } } })
    await sqAdmin.authenticate()
})

after(async function() {
    this.timeout(120000)
    if (sqAdmin) {
        await sqAdmin.close().catch(() => {}) //關閉失敗不得使容器殘留
    }
    await stopContainer()
})


defineSuites('mssql', getOpt)
defineWhitelistSuites('mssql', getOpt)
defineDateWriteSuites('mssql', getOpt)
defineWellformedSuites('mssql', getOpt)
defineLowerCaseSuites('mssql', getOpt)
defineScopeSuites('mssql', getOpt)
defineFloatSuites('mssql', getOpt)
definePkGivenSuites('mssql', getOpt)
definePkOwnSuites('mssql', getOpt)
defineConstraintSuites('mssql', getOpt, { waitBlocked })
defineRowInputSuites('mssql', getOpt)
defineCallSnapSuites('mssql', getOpt)
defineConnErrSuites('mssql', getOpt, { kill: killSessions, sleepSql: `WAITFOR DELAY '00:00:30'` })
defineTdsEncryptRealSuites('mssql', getOpt, { encInfo, getDirect: () => ({ host: ctHost, port: ctPort, username: 'username', password: 'password', database: 'worm' }) })
defineUrlCredRealSuites('mssql', getOpt, { getAdmin: () => ({ host: ctHost, port: ctPort, username: 'sa', password: saPassword }) })
defineTimeoutRealSuites('mssql', getOpt)
