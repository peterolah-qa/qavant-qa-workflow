// Finds every test in a test file and returns its full title: the describe titles around it plus its own.
// Works for Playwright (test, test.describe) and Vitest/Jest (it, test, describe, *.each) without running
// anything: it parses the file with the TypeScript ESTree parser.
import { parse } from '@typescript-eslint/typescript-estree'

const TEST = new Set(['test', 'it'])
const GROUP = new Set(['describe'])
const MODIFIERS = new Set(['only', 'skip', 'fixme', 'fail', 'slow', 'concurrent', 'todo', 'serial', 'parallel', 'sequential'])

/** `test.describe.serial` → { base: 'test', path: ['describe', 'serial'] } */
function calleeChain(node) {
  const path = []
  while (node?.type === 'MemberExpression') {
    if (node.property.type !== 'Identifier') return null
    path.unshift(node.property.name)
    node = node.object
  }
  return node?.type === 'Identifier' ? { base: node.name, path } : null
}

/** 'test' | 'group' | null for a call like test(...), test.describe(...), it.each([...])(...) */
function kindOf(call) {
  let callee = call.callee
  if (callee.type === 'CallExpression') {
    const inner = calleeChain(callee.callee) // it.each([...]) → the call that returns the test function
    if (!inner || inner.path.at(-1) !== 'each') return null
    callee = callee.callee.object
  }
  const chain = calleeChain(callee)
  if (!chain) return null
  const path = chain.path.filter((p) => !MODIFIERS.has(p))
  if (GROUP.has(chain.base) && path.length === 0) return 'group'
  if (TEST.has(chain.base) && path.length === 0) return 'test'
  if (TEST.has(chain.base) && path.length === 1 && GROUP.has(path[0])) return 'group' // test.describe
  return null
}

/** The title as written; template literals keep their ${…} parts as text, so IDs inside them still count. */
function titleOf(arg, source) {
  if (!arg) return null
  if (arg.type === 'Literal' && typeof arg.value === 'string') return arg.value
  if (arg.type === 'TemplateLiteral') return source.slice(arg.range[0] + 1, arg.range[1] - 1)
  return null
}

/**
 * @param {string} source
 * @returns {{ title: string, line: number }[]} full titles, " › "-joined, in source order
 */
export function testTitles(source) {
  const ast = parse(source, { range: true, loc: true, jsx: true })
  const out = []
  const walk = (node, groups) => {
    if (!node || typeof node.type !== 'string') return
    if (node.type === 'CallExpression') {
      const kind = kindOf(node)
      const title = kind && titleOf(node.arguments[0], source)
      if (kind === 'test' && title != null) {
        out.push({ title: [...groups, title].join(' › '), line: node.loc.start.line })
        return
      }
      if (kind === 'group' && title != null) {
        for (const arg of node.arguments.slice(1)) walk(arg, [...groups, title])
        return
      }
    }
    for (const key of Object.keys(node)) {
      if (key === 'parent' || key === 'range' || key === 'loc') continue
      const value = node[key]
      if (Array.isArray(value)) value.forEach((v) => walk(v, groups))
      else if (value && typeof value === 'object') walk(value, groups)
    }
  }
  walk(ast, [])
  return out
}
