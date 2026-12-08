#!/usr/bin/env node
// The QA gate (W3): a PR that adds tests must say what they prove and how they were designed.
//
//   node qa-gate.mjs <qa-workflow.config.json> --base <sha|ref> [--head HEAD] [--root .]
//
// For every test ADDED in the PR (a full title that did not exist in that file before):
//   1. its title (or a describe around it) carries a requirement ID matching requirements.idPattern
//   2. that ID is defined in one of requirements.sources
//   3. a qa-trace in trace.dir mentions that ID
// and every qa-trace added or changed in the PR has the required sections.
// Existing tests are not judged: the gate stops new debt, and reports how much old debt there is.
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { changedFiles, fileAt, git, mergeBase, TEST_FILE, under } from '../lib/git.mjs'
import { testTitles } from '../lib/test-titles.mjs'

export const TRACE_SECTIONS = [
  ['status', /^\*\*Status:\*\*/m, '**Status:** line'],
  ['requirement', /^#{2,3} .*requirement/im, 'a "Requirement" section'],
  ['decision', /^#{2,3} .*human decision/im, 'a "Human decision" section (what was kept, moved or rejected, and why)'],
  ['failure', /^#{2,3} .*seen failure/im, 'a "Seen failure(s)" section (how each test was seen failing for the right reason)'],
  ['lessons', /^#{2,3} .*lessons/im, 'a "Lessons" section (may say "none")'],
]

const args = process.argv.slice(2)
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const configFile = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
const root = path.resolve(flag('--root', '.'))
const base = flag('--base')
const head = flag('--head', 'HEAD')
if (!configFile || !base) {
  console.error('usage: qa-gate.mjs <qa-workflow.config.json> --base <sha|ref> [--head HEAD] [--root .]')
  process.exit(2)
}
const config = JSON.parse(await readFile(path.resolve(root, configFile), 'utf8'))
const idSearch = new RegExp(config.requirements.idPattern.replace(/^\^/, '(?<![A-Za-z0-9])').replace(/\$$/, '(?![A-Za-z0-9])'), 'g')
const idsIn = (s) => [...new Set(s.match(idSearch) ?? [])]
const testDirs = Object.values(config.layers).flatMap((l) => l.paths)
const traceDir = config.trace.dir.replace(/\/$/, '')

const from = mergeBase(root, base, head)
const changed = changedFiles(root, from, head)
const findings = []

// — new tests
const added = []
for (const f of changed) {
  if (f.status === 'D' || !TEST_FILE.test(f.path) || !under(f.path, testDirs)) continue
  const now = fileAt(root, head, f.path)
  const before = f.status === 'A' ? null : fileAt(root, from, f.oldPath)
  const old = new Set(before ? testTitles(before).map((t) => t.title) : [])
  for (const t of testTitles(now)) if (!old.has(t.title)) added.push({ file: f.path, ...t, ids: idsIn(t.title) })
}

// — what the repository knows: requirement IDs and traces (as of head)
const defined = new Set()
for (const source of config.requirements.sources) {
  const text = fileAt(root, head, source)
  if (text == null) findings.push(`requirements source ${source} does not exist`)
  else idsIn(text).forEach((id) => defined.add(id))
}
const traces = git(root, 'ls-tree', '-r', '--name-only', head, '--', traceDir)
  .out.split('\n')
  .filter((p) => p.endsWith('.md') && path.basename(p).toLowerCase() !== 'readme.md')
const traced = new Map() // id → trace files
for (const t of traces) for (const id of idsIn(fileAt(root, head, t))) traced.set(id, [...(traced.get(id) ?? []), t])

for (const t of added) {
  const where = `${t.file}:${t.line} "${t.title}"`
  if (t.ids.length === 0) {
    findings.push(`${where}: new test without a requirement ID (${config.requirements.idPattern}). Put the ID it proves at the end of its title or its describe.`)
    continue
  }
  for (const id of t.ids) {
    if (!defined.has(id)) findings.push(`${where}: ${id} is not defined in ${config.requirements.sources.join(', ')}. Add the requirement first.`)
    else if (!traced.has(id)) findings.push(`${where}: no qa-trace in ${traceDir}/ mentions ${id}. Record how this test was designed and seen failing.`)
  }
}

// — traces touched by this PR are complete
for (const f of changed) {
  if (f.status === 'D' || !f.path.endsWith('.md') || !under(f.path, [traceDir]) || path.basename(f.path).toLowerCase() === 'readme.md') continue
  const text = fileAt(root, head, f.path)
  const missing = TRACE_SECTIONS.filter(([, re]) => !re.test(text)).map(([, , what]) => what)
  if (missing.length) findings.push(`${f.path}: qa-trace is missing ${missing.join(', ')}`)
}

// — report
const ids = [...new Set(added.flatMap((t) => t.ids))]
console.log(`QA gate: ${added.length} new test(s) in ${new Set(added.map((t) => t.file)).size} file(s) since ${from.slice(0, 7)}${ids.length ? `, proving ${ids.join(', ')}` : ''}`)
for (const id of ids) if (traced.has(id)) console.log(`  ${id} → ${traced.get(id).join(', ')}`)
if (args.includes('--debt')) {
  let all = 0, withId = 0
  const files = git(root, 'ls-tree', '-r', '--name-only', head).out.split('\n').filter((p) => TEST_FILE.test(p) && under(p, testDirs))
  for (const f of files) for (const t of testTitles(fileAt(root, head, f))) (all++, idsIn(t.title).length && withId++)
  console.log(`  debt: ${withId} of ${all} tests in the repository carry a requirement ID (${Math.round((100 * withId) / all)} %); only new tests are required to`)
}
const ci = process.env.GITHUB_ACTIONS === 'true'
for (const f of findings) {
  console.log(`✘ ${f}`)
  if (ci) console.log(`::error title=QA gate::${f}`)
}
if (findings.length) {
  console.error(`\n✘ ${findings.length} finding(s). The template for a trace: qavant-qa-workflow/templates/qa-trace.md`)
  process.exit(1)
}
console.log('✔ every new test names its requirement, and every requirement has a trace')
