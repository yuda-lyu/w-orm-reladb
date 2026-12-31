import net from 'net'
import tls from 'tls'
import crypto from 'crypto'
import { Duplex } from 'stream'


//假TDS伺服器(測試工具, 不帶.test.中綴), 有兩種:
//startMuteTds: 能以加密完成登入, 並於指定之階段起不再回應, 供驗證各等待之上限(rulebook R49), 見該函數
//startFakeTds: 只回應PRELOGIN, 供驗證「伺服器不協商加密」時驅動之行為(rulebook R21)
//  - 以PRELOGIN回應之ENCRYPTION選項宣告伺服器之加密能力: NOT_SUP(不支援)、OFF(不加密)、或省略該選項
//  - 記錄收到之TDS封包類型; 收到LOGIN7(0x10, 內含帳密)即記下並斷線: 驅動於伺服器不協商加密時若仍送出LOGIN7, 即以明文(未經TLS)送出帳密
//  - 不實作TLS與登入之後之任何流程: 其後任何連線都不會成功, 故不會有數據往來
//  - 可改為以登入失敗(18456)回應LOGIN7而不斷線, 供驗證「伺服器回錯誤而不關線」時驅動是否自行關閉連線(rulebook R47)


export let TDS = { RESPONSE: 0x04, LOGIN7: 0x10, PRELOGIN: 0x12 }
export let ENC = { OFF: 0x00, ON: 0x01, NOT_SUP: 0x02, REQ: 0x03 }


//genPreloginResponse, 產生PRELOGIN回應之完整TDS封包(type 0x04, 狀態EOM); enc為ENC之值, null者省略ENCRYPTION選項
export let genPreloginResponse = (enc) => {
    let opts = [{ token: 0x00, data: Buffer.from([15, 0, 0x0f, 0xa0, 0, 0]) }] //VERSION: 15.0.4000.0
    if (enc !== null) {
        opts.push({ token: 0x01, data: Buffer.from([enc]) }) //ENCRYPTION
    }
    let head = 5 * opts.length + 1
    let total = head + opts.reduce((n, o) => n + o.data.length, 0)
    let body = Buffer.alloc(total, 0)
    let off = head
    opts.forEach((o, i) => {
        body.writeUInt8(o.token, i * 5)
        body.writeUInt16BE(off, i * 5 + 1)
        body.writeUInt16BE(o.data.length, i * 5 + 3)
        o.data.copy(body, off)
        off += o.data.length
    })
    body.writeUInt8(0xff, 5 * opts.length) //TERMINATOR
    let hd = Buffer.alloc(8, 0)
    hd.writeUInt8(TDS.RESPONSE, 0)
    hd.writeUInt8(0x01, 1) //status: EOM
    hd.writeUInt16BE(8 + body.length, 2)
    hd.writeUInt8(1, 6) //packet id
    return Buffer.concat([hd, body])
}


//obfuscatePassword, LOGIN7內密碼之編碼(MS-TDS 2.2.6.4: UTF-16LE, 每位元組高低四位元互換再XOR 0xA5); 明文送出之LOGIN7可由此找到密碼
export let obfuscatePassword = (pw) => {
    let b = Buffer.from(String(pw), 'utf16le')
    return Buffer.from(Array.from(b, (x) => (((x & 0x0f) << 4) | (x >> 4)) ^ 0xa5))
}


//genLoginError, 產生登入失敗回應之完整TDS封包: ERROR(0xAA, 錯誤碼18456)與DONE(0xFD)兩個標記
export let genLoginError = () => {
    let u16 = (n) => Buffer.from([n & 0xff, n >> 8])
    let msg = 'Login failed.'
    let data = Buffer.concat([
        Buffer.from([0x14, 0x48, 0, 0, 1, 14]), //number 18456, state, class
        u16(msg.length), Buffer.from(msg, 'utf16le'),
        Buffer.from([0, 0, 1, 0, 0, 0]), //server name, proc name, line number
    ])
    let body = Buffer.concat([Buffer.from([0xaa]), u16(data.length), data, Buffer.from([0xfd, 2, 0, 0, 0]), Buffer.alloc(8, 0)])
    let hd = Buffer.from([TDS.RESPONSE, 0x01, 0, 0, 0, 0, 1, 0])
    hd.writeUInt16BE(8 + body.length, 2)
    return Buffer.concat([hd, body])
}


//closeServer, 斷開所有連線並關閉伺服器
let closeServer = (srv, socks) => new Promise((resolve) => {
    for (let s of socks) {
        s.destroy()
    }
    srv.close(() => resolve())
})


/**
 * 啟動假TDS伺服器(監聽127.0.0.1, 埠由系統配發)
 *
 * @param {Object} opt 輸入設定物件
 * @param {Number|null} opt.enc 輸入PRELOGIN回應之ENCRYPTION值(ENC之值), null者省略該選項
 * @param {Boolean} [opt.keepOnLogin=false] 輸入收到LOGIN7時是否以登入失敗回應而不斷線, 預設false(斷線)
 * @returns {Promise} 回傳Promise, resolve { port, seen, close, nOpen }; nOpen為回傳目前開啟中連線數之函數; seen為 { types: 依序收到之TDS封包類型, bytes: 收到之全部位元組, login7: 是否收到LOGIN7, conns: 連線數 }
 */
export let startFakeTds = ({ enc, keepOnLogin = false }) => {
    return new Promise((resolve, reject) => {
        let seen = { types: [], bytes: Buffer.alloc(0), login7: false, conns: 0 }
        let socks = new Set()
        let srv = net.createServer((sock) => {
            seen.conns++
            socks.add(sock)
            sock.on('close', () => socks.delete(sock))
            sock.on('error', () => {})
            let buf = Buffer.alloc(0)
            sock.on('data', (d) => {
                seen.bytes = Buffer.concat([seen.bytes, d])
                buf = Buffer.concat([buf, d])
                while (buf.length >= 8) {
                    let len = buf.readUInt16BE(2)
                    if (len < 8 || buf.length < len) {
                        break
                    }
                    let type = buf.readUInt8(0)
                    seen.types.push(type)
                    buf = buf.subarray(len)
                    if (type === TDS.PRELOGIN) {
                        sock.write(genPreloginResponse(enc))
                    }
                    else if (type === TDS.LOGIN7) {
                        seen.login7 = true
                        if (keepOnLogin) {
                            sock.write(genLoginError())
                            continue
                        }
                        sock.destroy() //登入之後之流程不實作: 斷線, 令驅動即時失敗而非等逾時
                        return
                    }
                }
            })
        })
        srv.on('error', reject)
        srv.listen(0, '127.0.0.1', () => {
            resolve({
                port: srv.address().port,
                seen,
                close: () => closeServer(srv, socks),
                nOpen: () => socks.size,
            })
        })
    })
}


//genCert, 產生自簽憑證與其金鑰(X.509之DER編碼, ECDSA), 每次執行各自產生而不存檔
let genCert = () => {
    let der = (tag, ...parts) => {
        let body = Buffer.concat(parts)
        let n = body.length
        let len = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 0xff]
        return Buffer.concat([Buffer.from([tag, ...len]), body])
    }
    let hex = (s) => Buffer.from(s, 'hex')
    let { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    let alg = der(0x30, der(0x06, hex('2a8648ce3d040302'))) //ecdsa-with-SHA256
    let name = der(0x30, der(0x31, der(0x30, der(0x06, hex('550403')), der(0x0c, Buffer.from('fake-tds'))))) //CN
    let time = der(0x30, der(0x17, Buffer.from('250101000000Z')), der(0x17, Buffer.from('490101000000Z')))
    let tbs = der(0x30, der(0xa0, der(0x02, hex('02'))), der(0x02, hex('01')), alg, name, time, name, publicKey.export({ type: 'spki', format: 'der' }))
    let cert = der(0x30, tbs, alg, der(0x03, hex('00'), crypto.sign('sha256', tbs, privateKey)))
    return {
        key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
        cert: `-----BEGIN CERTIFICATE-----\n${cert.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`,
    }
}


//genPacket, 產生單一封包之TDS訊息
let genPacket = (type, body) => {
    let hd = Buffer.from([type, 0x01, 0, 0, 0, 0, 1, 0])
    hd.writeUInt16BE(8 + body.length, 2)
    return Buffer.concat([hd, body])
}

let u16 = (n) => Buffer.from([n & 0xff, n >> 8])
let str = (s) => Buffer.from(s, 'utf16le')

//genDone, DONE標記; status 0x02為錯誤, 0x20為已收到取消
let genDone = (status) => Buffer.concat([Buffer.from([0xfd]), u16(status), u16(0), Buffer.alloc(8, 0)])

//LOGIN_ACK, 登入成功: 介面1, TDS 7.4
let LOGIN_ACK = (() => {
    let data = Buffer.concat([Buffer.from([1, 0x74, 0, 0, 4, 4]), str('fake'), Buffer.from([16, 0, 0, 0])])
    return Buffer.concat([Buffer.from([0xad]), u16(data.length), data, genDone(0)])
})()

//VERSION, 版本查詢之結果: 一列一欄(version)
let VERSION = (() => {
    let v = str('16.0.4000')
    return Buffer.concat([
        Buffer.from([0x81]), u16(1), Buffer.alloc(4, 0), u16(1), //COLMETADATA, 1欄, 可為NULL
        Buffer.from([0xe7]), u16(100), Buffer.from([9, 4, 0xd0, 0, 0x34]), Buffer.from([7]), str('version'), //NVARCHAR(50)與定序
        Buffer.from([0xd1]), u16(v.length), v, //ROW
        genDone(0x10),
    ])
})()

//getText, 由請求訊息取語句之文字; 交易之控制不以語句送出, 換為對應之字
let getText = (type, body) => {
    if (type !== 0x0e) {
        return body.toString('utf16le')
    }
    return { 5: 'BEGIN', 7: 'COMMIT', 8: 'ROLLBACK', 9: 'SAVE' }[body.readUInt16LE(body.readUInt32LE(0))]
}


/**
 * 啟動於指定階段起不回應之假TDS伺服器(監聽127.0.0.1, 埠由系統配發); 其前之階段照常完成(加密、登入、連線設定)
 *
 * @param {Object} opt 輸入設定物件
 * @param {String} opt.at 輸入不回應之階段: 'connect'為連線後不回應任何訊息, 'login'為不回應登入, 'query'為不回應語句而回應取消, 'cancel'為兩者皆不回應
 * @param {Function} [opt.isMute] 輸入於'query'與'cancel'時是否不回應該句之函數, 引數為語句文字(交易之控制為BEGIN、COMMIT、ROLLBACK、SAVE), 預設皆不回應; 須回應者一律回空結果
 * @param {Boolean} [opt.muteVersion=false] 輸入是否不回應sequelize於首次連線之版本查詢, 預設false
 * @returns {Promise} 回傳Promise, resolve { port, seen, nConn, nOpen, close }; seen為登入後依序收到之語句文字(取消為'CANCEL')
 */
export let startMuteTds = ({ at, isMute = () => true, muteVersion = false }) => {
    let { key, cert } = genCert()
    let seen = []
    let socks = new Set()
    let nConn = 0

    //onMsg, 處理登入起之訊息
    let onMsg = (type, body, send) => {
        if (type === TDS.LOGIN7) {
            if (at !== 'login') {
                send(LOGIN_ACK)
            }
            return
        }
        if (type === 0x06) {
            seen.push('CANCEL')
            if (at === 'query') {
                send(genDone(0x02)) //被取消之語句之結束
                send(genDone(0x20))
            }
            return
        }
        let text = getText(type, body)
        if (text.includes('set ansi_nulls')) { //驅動於登入後自送之連線設定
            send(genDone(0))
            return
        }
        seen.push(text)
        if (text.includes('ProductVersion')) {
            if (!muteVersion) {
                send(VERSION)
            }
            return
        }
        if (!isMute(text)) {
            send(genDone(0))
        }
    }

    //genReader, 由位元組流切出訊息, 併合多個封包
    let genReader = (on) => {
        let buf = Buffer.alloc(0)
        let bodies = []
        return (d) => {
            buf = Buffer.concat([buf, d])
            while (buf.length >= 8 && buf.length >= buf.readUInt16BE(2)) {
                let n = buf.readUInt16BE(2)
                bodies.push(buf.subarray(8, n))
                let type = buf[0]
                let isEnd = (buf[1] & 0x01) !== 0
                buf = buf.subarray(n)
                if (isEnd) {
                    let body = Buffer.concat(bodies)
                    bodies = []
                    on(type, body)
                }
            }
        }
    }

    let onSock = (sock) => {
        nConn++
        socks.add(sock)
        sock.on('close', () => socks.delete(sock))
        sock.on('error', () => {})
        if (at === 'connect') {
            sock.resume()
            return
        }

        //isRaw, 交握時TLS資料包於PRELOGIN訊息內, 每收一則回一則; 交握後為原樣之TLS資料
        let isRaw = false
        let outs = []
        let pipe = new Duplex({
            read() {},
            write(chunk, enc, cb) {
                if (isRaw) {
                    sock.write(chunk)
                }
                else {
                    if (outs.length === 0) {
                        setImmediate(() => sock.write(genPacket(TDS.RESPONSE, Buffer.concat(outs.splice(0)))))
                    }
                    outs.push(chunk)
                }
                cb()
            },
        })
        let sec = null
        let onPre = genReader((type, body) => {
            if (sec === null) {
                sec = new tls.TLSSocket(pipe, { isServer: true, key, cert, maxVersion: 'TLSv1.2' })
                sec.on('error', () => {})
                sec.on('data', genReader((type, body) => onMsg(type, body, (b) => sec.write(genPacket(TDS.RESPONSE, b)))))
                sock.write(genPreloginResponse(ENC.ON))
                return
            }
            pipe.push(body)
        })
        sock.on('data', (d) => {
            isRaw = isRaw || (sec !== null && d[0] === 0x17) //0x17為TLS之應用資料
            if (isRaw) {
                pipe.push(d)
            }
            else {
                onPre(d)
            }
        })
    }

    return new Promise((resolve, reject) => {
        let srv = net.createServer(onSock)
        srv.on('error', reject)
        srv.listen(0, '127.0.0.1', () => {
            resolve({
                port: srv.address().port,
                seen,
                nConn: () => nConn,
                nOpen: () => socks.size,
                close: () => closeServer(srv, socks),
            })
        })
    })
}
