import { parseModule, walk } from './astWalk.mjs'


//genGuard, genModelsByTabs.mjs之結構守門(第1204項, rulebook R29; 第1238項起出口改為wsemi之cvJsStr、cvJsKey與./json5Text.mjs): 以acorn掃描原始碼, 守住[寫入模型檔之外來文字只經單一字串字面值出口]之結構,
//使日後新增之組字站點(樣板字串之運算式、字串拼接、取代、再解析、模組層可變狀態)於未經審查前即失敗; 判準寫成規則(violations)與站點全集(templateSites、exitCalls、builderCalls、imports),
//全集由測試檔(unit-gen-guard.test.mjs)以人工分類之期望表逐項釘住. 掃描不受換行(LF/CRLF)影響(以AST之位置取原文, 再把空白折為單一空格).


//可變狀態之操作(對模組層之非函數繫結呼叫者視為改動)
const MUTATORS = ['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'set', 'add', 'delete', 'clear', 'fill', 'assign', 'defineProperty', 'defineProperties', 'setPrototypeOf']

//禁用之成員名(取代、再解析、切分重組): 外來文字不得經它們組出程式碼
const FORBID_PROPS = ['replace', 'replaceAll', 'parse', 'split']

//禁用之識別字(動態執行、JSON與JSON5直接使用: 序列化只經./json5Text.mjs之json5Text, 其含後處理)
const FORBID_IDS = ['eval', 'Function', 'JSON', 'JSON5', 'require', 'vm', 'replace', 'replaceAll']

//組字之呼叫(站點全集釘住, 新增者須審查)
const BUILDER_PROPS = ['join', 'concat', 'repeat', 'padStart', 'padEnd', 'fromCharCode', 'fromCodePoint']

//單一出口之函數名(cvJsStr、cvJsKey取自wsemi之同名檔, json5Text取自./json5Text.mjs; 匯入之來源由unit-gen-guard之匯入全集釘住)
const EXIT_FNS = ['cvJsStr', 'cvJsKey', 'json5Text']


let norm = (s) => s.replace(/\s+/g, ' ').trim()

/**
 * 掃描genModelsByTabs.mjs之原始碼
 *
 * @param {String} text 輸入原始碼文字(LF或CRLF)
 * @returns {Object} 回傳{ violations: [字串], templateSites: [{ fn, expr, n }], exitCalls: [{ fn, call, n }], builderCalls: [{ fn, call, n }], imports: [字串] }(各全集依鍵排序、同鍵合併計數)
 */
export function scanGen(text) {
    let ast = parseModule(text)
    let violations = []
    let v = (node, msg) => {
        violations.push(`L${node.loc.start.line} ${msg}`)
    }
    let src = (node) => norm(text.slice(node.start, node.end))

    //parent與祖先
    let parentOf = new Map()
    walk(ast, (n, p) => {
        parentOf.set(n, p)
    })
    let fnOf = (node) => {
        //最近之具名函數: 函數宣告, 或賦值給變數之箭頭與函數運算式; 匿名回調(forEach之箭頭等)歸其外層
        let cur = parentOf.get(node)
        while (cur) {
            if (cur.type === 'FunctionDeclaration' && cur.id) {
                return { name: cur.id.name, node: cur }
            }
            if (cur.type === 'ArrowFunctionExpression' || cur.type === 'FunctionExpression') {
                let p = parentOf.get(cur)
                if (p && p.type === 'VariableDeclarator' && p.id.type === 'Identifier') {
                    return { name: p.id.name, node: cur }
                }
            }
            cur = parentOf.get(cur)
        }
        return { name: '(module)', node: ast }
    }

    //模組層繫結
    let topNames = new Set()
    let topFnNames = new Set()
    let imports = []
    for (let n of ast.body) {
        if (n.type === 'ImportDeclaration') {
            imports.push(String(n.source.value))
            for (let s of n.specifiers) {
                topNames.add(s.local.name)
            }
        }
        else if (n.type === 'FunctionDeclaration') {
            topNames.add(n.id.name)
            topFnNames.add(n.id.name)
        }
        else if (n.type === 'VariableDeclaration') {
            for (let d of n.declarations) {
                if (d.id.type !== 'Identifier') {
                    v(d, `module-level destructuring: ${src(d)}`)
                    continue
                }
                let name = d.id.name
                topNames.add(name)
                let init = d.init
                let isFn = init !== null && (init.type === 'ArrowFunctionExpression' || init.type === 'FunctionExpression')
                if (isFn) {
                    topFnNames.add(name)
                }
                if (n.kind !== 'const' && !isFn) {
                    v(d, `module-level ${n.kind} (mutable state): ${name}`)
                }
                if (n.kind === 'const' && !isFn) {
                    let ok = false
                    if (init !== null) {
                        if (init.type === 'Literal') {
                            ok = true
                        }
                        else if (init.type === 'TemplateLiteral' && init.expressions.length === 0) {
                            ok = true
                        }
                        else if (init.type === 'ArrayExpression' && init.elements.every((e) => e !== null && e.type === 'Literal')) {
                            ok = true //字面值陣列(其改動由可變操作與指派之檢查攔下)
                        }
                        else if (init.type === 'CallExpression' && init.callee.type === 'MemberExpression' && init.callee.object.type === 'Identifier' && init.callee.object.name === 'Object' && init.callee.property.name === 'freeze') {
                            ok = true
                        }
                    }
                    if (!ok) {
                        v(d, `module-level const with a non-constant initializer: ${name}`)
                    }
                }
            }
        }
        else if (n.type === 'ClassDeclaration') {
            topNames.add(n.id.name)
        }
    }

    //可變狀態: 指派、遞增與可變操作之對象
    let rootId = (node) => {
        let cur = node
        while (cur && cur.type === 'MemberExpression') {
            cur = cur.object
        }
        return cur && cur.type === 'Identifier' ? cur.name : null
    }

    //站點全集
    let tpl = new Map()
    let exits = new Map()
    let builders = new Map()
    let add = (m, key, node) => {
        let cur = m.get(key) || { n: 0, lines: [] }
        cur.n++
        if (node) {
            cur.lines.push(node.loc.start.line)
        }
        m.set(key, cur)
    }

    walk(ast, (n) => {
        //禁用識別字
        if (n.type === 'Identifier' && FORBID_IDS.includes(n.name)) {
            //僅視為使用: 排除物件鍵與成員名(如obj.parse已於下方以FORBID_PROPS判)
            let p = parentOf.get(n)
            let asKey = p && ((p.type === 'Property' && p.key === n && !p.computed) || (p.type === 'MemberExpression' && p.property === n && !p.computed))
            if (!asKey) {
                v(n, `forbidden identifier: ${n.name}`)
            }
        }
        //禁用成員名
        if (n.type === 'MemberExpression' && !n.computed && n.property.type === 'Identifier' && FORBID_PROPS.includes(n.property.name)) {
            v(n, `forbidden member: .${n.property.name}`)
        }
        if (n.type === 'MemberExpression' && n.computed && n.property.type === 'Literal' && FORBID_PROPS.includes(String(n.property.value))) {
            v(n, `forbidden member: [${src(n.property)}]`)
        }
        //標記樣板字串(如String.raw)
        if (n.type === 'TaggedTemplateExpression') {
            v(n, `tagged template: ${src(n)}`)
        }
        //字串拼接: +只許有數字字面值之運算元; 不許+=
        if (n.type === 'BinaryExpression' && n.operator === '+') {
            let numeric = (x) => x.type === 'Literal' && typeof x.value === 'number'
            if (!numeric(n.left) && !numeric(n.right)) {
                v(n, `string concatenation with +: ${src(n)}`)
            }
        }
        if (n.type === 'AssignmentExpression' && n.operator === '+=') {
            v(n, `+= : ${src(n)}`)
        }
        //可變狀態
        if (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression') {
            let target = n.type === 'AssignmentExpression' ? n.left : n.argument
            let r = rootId(target)
            if (r !== null && topNames.has(r)) {
                let local = false
                //以祖先函數內是否宣告同名者近似判定遮蔽(參數或let/const/var); 無遮蔽者為對模組層繫結之改動
                let cur = parentOf.get(n)
                while (cur && !local) {
                    if (/Function/.test(cur.type)) {
                        let declared = new Set()
                        for (let p of cur.params) {
                            walk(p, (x) => {
                                if (x.type === 'Identifier') {
                                    declared.add(x.name)
                                }
                            })
                        }
                        walk(cur.body, (x) => {
                            if (x.type === 'VariableDeclarator') {
                                walk(x.id, (y) => {
                                    if (y.type === 'Identifier') {
                                        declared.add(y.name)
                                    }
                                })
                            }
                        })
                        if (declared.has(r)) {
                            local = true
                        }
                    }
                    cur = parentOf.get(cur)
                }
                if (!local) {
                    v(n, `mutation of module-level binding: ${src(n)}`)
                }
            }
        }
        if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed && MUTATORS.includes(n.callee.property.name)) {
            let r = rootId(n.callee.object)
            if (r !== null && topNames.has(r) && !topFnNames.has(r)) {
                //成員呼叫之物件為模組層之非函數繫結者(Object.defineProperty(o, ...)之物件為Object, 不在模組層繫結內, 不受影響)
                v(n, `mutating call on module-level binding: ${src(n)}`)
            }
        }
        //樣板字串之運算式
        if (n.type === 'TemplateLiteral') {
            let f = fnOf(n).name
            for (let e of n.expressions) {
                add(tpl, `${f}\u0000${src(e)}`, e)
            }
        }
        //單一出口與組字之呼叫
        if (n.type === 'CallExpression') {
            let f = fnOf(n).name
            if (n.callee.type === 'Identifier' && EXIT_FNS.includes(n.callee.name)) {
                add(exits, `${f}\u0000${src(n)}`, n)
            }
            if (n.callee.type === 'MemberExpression' && !n.callee.computed && BUILDER_PROPS.includes(n.callee.property.name)) {
                add(builders, `${f}\u0000${src(n)}`, n)
            }
            if (n.callee.type === 'MemberExpression' && n.callee.object.type === 'Identifier' && n.callee.object.name === 'String' && ['fromCharCode', 'fromCodePoint', 'raw'].includes(n.callee.property.name)) {
                add(builders, `${f}\u0000${src(n)}`, n)
            }
        }
    })

    //外來文字站點之結構檢查: 運算式為單一出口之呼叫, 或其別名(同函數內以單一出口之呼叫初始化之區域變數)
    let aliasOk = (fnNode, name) => {
        let ok = false
        walk(fnNode, (x) => {
            if (x.type === 'VariableDeclarator' && x.id.type === 'Identifier' && x.id.name === name && x.init && x.init.type === 'CallExpression' && x.init.callee.type === 'Identifier' && EXIT_FNS.includes(x.init.callee.name)) {
                ok = true
            }
        })
        return ok
    }
    walk(ast, (n) => {
        if (n.type === 'TemplateLiteral') {
            let fi = fnOf(n)
            for (let e of n.expressions) {
                if (e.type === 'Identifier' && aliasOk(fi.node, e.name)) {
                    add(exits, `${fi.name}\u0000alias:${e.name}`, e)
                }
            }
        }
    })

    //必要之守衛呼叫(型別名與表名之檢查須存在於genModelsByTabs之內)
    let guards = { typeCheck: false, nameCheck: false }
    walk(ast, (n) => {
        if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && n.callee.object.type === 'Identifier' && n.callee.object.name === 'DT_NAMES' && n.callee.property.name === 'includes' && fnOf(n).name === 'genModelsByTabs') {
            guards.typeCheck = true
        }
        if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'isModelFileName' && fnOf(n).name === 'genModelsByTabs') {
            guards.nameCheck = true
        }
    })
    if (!guards.typeCheck) {
        violations.push('missing guard: DT_NAMES.includes(...) in genModelsByTabs')
    }
    if (!guards.nameCheck) {
        violations.push('missing guard: isModelFileName(...) in genModelsByTabs')
    }

    let toRows = (m, a) => [...m.entries()].map(([k, o]) => {
        let [f, x] = k.split('\u0000')
        return { fn: f, [a]: x, n: o.n, lines: o.lines }
    }).sort((p, q) => (p.fn + p[a]) < (q.fn + q[a]) ? -1 : (p.fn + p[a]) > (q.fn + q[a]) ? 1 : 0)

    return {
        violations,
        templateSites: toRows(tpl, 'expr'),
        exitCalls: toRows(exits, 'call'),
        builderCalls: toRows(builders, 'call'),
        imports: imports.slice().sort(),
    }
}
