#!/usr/bin/env node
// Lints the Playwright tests of a project with the guardrails (guardrails/eslint.config.mjs).
// The project needs no ESLint setup of its own: the files are the paths of every layer whose
// `runner` is "playwright" in its qa-workflow.config.json.
//
//   node lint-tests.mjs <qa-workflow.config.json> [--root <project dir>]
//
// Exit 1 on any finding, and also when no file was linted: a guardrail that checks nothing proves nothing.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { ESLint } from 'eslint'
import { guardrails, WHY } from '../guardrails/eslint.config.mjs'

const args = process.argv.slice(2)
const rootFlag = args.indexOf('--root')
const root = path.resolve(rootFlag >= 0 ? args[rootFlag + 1] : '.')
const configFile = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--root')
if (!configFile) {
  console.error('usage: lint-tests.mjs <qa-workflow.config.json> [--root <project dir>]')
  process.exit(2)
}
const config = JSON.parse(await readFile(path.resolve(root, configFile), 'utf8'))

const paths = Object.values(config.layers ?? {})
  .filter((layer) => layer.runner === 'playwright')
  .flatMap((layer) => layer.paths)
if (paths.length === 0) {
  console.error(`✘ no layer in ${configFile} has "runner": "playwright", so there is nothing to lint. Mark the Playwright layers in the config.`)
  process.exit(1)
}

const globs = paths.map((p) => `${p.replace(/\/$/, '')}/**/*.{ts,tsx,mts,cts,js,mjs,cjs}`)
const eslint = new ESLint({ cwd: root, overrideConfigFile: true, overrideConfig: guardrails(globs), errorOnUnmatchedPattern: false })
const results = await eslint.lintFiles(globs)

if (results.length === 0) {
  console.error(`✘ linted 0 files under ${paths.join(', ')}: a guardrail that checks nothing proves nothing. Check the paths in the config.`)
  process.exit(1)
}

const ci = process.env.GITHUB_ACTIONS === 'true'
let findings = 0
for (const r of results) {
  for (const m of r.messages) {
    findings++
    const file = path.relative(root, r.filePath)
    const rule = m.ruleId ?? 'parse error'
    console.log(`✘ ${file}:${m.line}:${m.column}  ${rule}\n    ${m.message}${WHY[rule] ? `\n    why: ${WHY[rule]}` : ''}`)
    if (ci) console.log(`::error file=${file},line=${m.line},col=${m.column},title=${rule}::${m.message}${WHY[rule] ? ` – ${WHY[rule]}` : ''}`)
  }
}
const summary = `${results.length} file(s) under ${paths.join(', ')}, ${Object.keys(WHY).length} guardrail rules`
if (findings) {
  console.error(`\n✘ ${findings} finding(s) in ${summary}`)
  process.exit(1)
}
console.log(`✔ ${summary}: no findings`)
