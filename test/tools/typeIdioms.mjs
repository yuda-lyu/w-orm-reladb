import { parseModule, nodesOf } from './astWalk.mjs'


//以AST列出原始碼中之「手寫型別判斷」站點(應改用wsemi之isstr、isbol、isfun、isobj、isarr0等之處; 第1204項OR4、OR11~OR16、OR18):
//  typeof: typeof X與'string'、'boolean'、'function'之相等或不等比較(含==、!=)
//  Array.isArray: 呼叫Array.isArray
//  toString.call: 呼叫Object.prototype.toString.call
//不計: typeof X與'object'、'undefined'、'number'等之比較(wsemi之判斷函數無等價者或語意不同, 另案), 以及instanceof
//盲點: 以別名間接呼叫(如let isA = Array.isArray; isA(x))不列; 以字串組出之比較值不列; 本套件之src未使用此類寫法(自測見unit-typeidioms.test.mjs)

let KINDS = ['string', 'boolean', 'function']

let isTypeofCmp = (n) => {
    if (n.type !== 'BinaryExpression' || !['===', '!==', '==', '!='].includes(n.operator)) {
        return false
    }
    let sides = [n.left, n.right]
    let ty = sides.find((s) => s.type === 'UnaryExpression' && s.operator === 'typeof')
    let lit = sides.find((s) => s.type === 'Literal' && typeof s.value === 'string')
    return !!ty && !!lit && KINDS.includes(lit.value)
}

let isArrayIsArray = (n) => {
    return n.type === 'CallExpression' &&
        n.callee.type === 'MemberExpression' &&
        n.callee.object.type === 'Identifier' && n.callee.object.name === 'Array' &&
        ((!n.callee.computed && n.callee.property.name === 'isArray') || (n.callee.computed && n.callee.property.type === 'Literal' && n.callee.property.value === 'isArray'))
}

let isTagCall = (n, text) => {
    return n.type === 'CallExpression' && text.slice(n.callee.start, n.callee.end).replace(/\s+/g, '') === 'Object.prototype.toString.call'
}


function listIdioms(text) {
    let ns = nodesOf(parseModule(text))
    let r = []
    for (let n of ns) {
        if (isTypeofCmp(n)) {
            r.push({ kind: 'typeof', line: n.loc.start.line })
        }
        else if (isArrayIsArray(n)) {
            r.push({ kind: 'Array.isArray', line: n.loc.start.line })
        }
        else if (isTagCall(n, text)) {
            r.push({ kind: 'toString.call', line: n.loc.start.line })
        }
    }
    return r.sort((a, b) => a.line - b.line)
}


export { listIdioms }
