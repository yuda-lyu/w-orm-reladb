import * as acorn from 'acorn'


/**
 * 以acorn解析ESM原始碼(守門測試共用之唯一解析入口; acorn由自有套件w-package-tools之dependencies帶入)
 * 備註: acorn不受換行(LF/CRLF)影響, 行號以parse回傳之loc為準
 *
 * @param {String} text 輸入原始碼文字
 * @returns {Object} 回傳AST根節點
 */
export function parseModule(text) {
    return acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module', locations: true })
}


/**
 * 深度優先走訪AST, 對每個節點呼叫fn(node, parent)
 *
 * @param {Object} node 輸入AST節點
 * @param {Function} fn 輸入回調函數(node, parent)
 * @param {Object} [parent] 輸入父節點
 */
export function walk(node, fn, parent = null) {
    if (!node || typeof node.type !== 'string') {
        return
    }
    fn(node, parent)
    for (let k of Object.keys(node)) {
        if (k === 'loc') {
            continue
        }
        let c = node[k]
        if (Array.isArray(c)) {
            for (let x of c) {
                walk(x, fn, node)
            }
        }
        else if (c && typeof c.type === 'string') {
            walk(c, fn, node)
        }
    }
}


/**
 * 取得節點子樹內全部節點
 *
 * @param {Object} node 輸入AST節點
 * @returns {Array} 回傳節點陣列(含自身)
 */
export function nodesOf(node) {
    let r = []
    walk(node, (n) => {
        r.push(n)
    })
    return r
}
