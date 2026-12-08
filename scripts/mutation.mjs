#!/usr/bin/env node
// Mutation testing on the logic layer (W4): "no test without a seen failure", checked by a machine.
//
//   node mutation.mjs <qa-workflow.config.json> (--base <sha|ref> | --all) [--root .] [--dry-run]
//
// Mutates the logic files (config.logicPaths) the change touches – or all of them with --all – with StrykerJS
// and the project's unit runner. The rule: every mutant is killed by a test, or disabled in the code WITH a
// reason (`// Stryker disable next-line <mutator>: <why this mutant cannot change behaviour>`).
// A surviving mutant, an uncovered one, or a disable without a reason fails the run.
//
// Stryker runs IN PLACE, because workspace packages are resolved through symlinks that point at the real files
// (a sandbox copy would never be loaded, and every mutant would "survive"). So the run refuses a dirty working
// tree, and checks afterwards that every file is back: anything left over is undone with `git checkout`.
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { changedFiles, git, mergeBase, TEST_FILE, under } from '../lib/git.mjs'

const RUNNERS = { vitest: '@stryker-mutator/vitest-runner', jest: '@stryker-mutator/jest-runner' }
const SOURCE = /\.(?:[cm]?[jt]sx?)$/

/** `// Stryker disable …` without `: reason` – the comment exists, the justification does not */
export function disablesWithoutReason(text) {
  return text
    .split('\n')
    .map((line, i) => ({ line: i + 1, text: line }))
    .filter(({ text }) => /Stryker disable/.test(text) && !/Stryker disable(?:-next-line| next-line)?\s+[\w,]+\s*:\s*\S/.test(text))
}

const args = process.argv.slice(2)
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const configFile = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
const root = path.resolve(flag('--root', '.'))
const base = flag('--base')
const all = args.includes('--all')
if (!configFile || (!base && !all)) {
  console.error('usage: mutation.mjs <qa-workflow.config.json> (--base <sha|ref> | --all) [--root .] [--dry-run]')
  process.exit(2)
}
const config = JSON.parse(await readFile(path.resolve(root, configFile), 'utf8'))
const logic = config.logicPaths ?? []
if (logic.length === 0) {
  console.log('mutation: no logicPaths in the config, nothing to mutate')
  process.exit(0)
}
const isLogic = (f) => SOURCE.test(f) && !TEST_FILE.test(f) && !f.endsWith('.d.ts') && under(f, logic)
const files = all
  ? git(root, 'ls-files', '--', ...logic).out.split('\n').filter((f) => f && isLogic(f))
  : changedFiles(root, mergeBase(root, base)).filter((f) => f.status !== 'D' && isLogic(f.path)).map((f) => f.path)

// a disable without a reason is a finding even before Stryker runs
const findings = []
for (const f of files) {
  for (const d of disablesWithoutReason(await readFile(path.join(root, f), 'utf8'))) {
    findings.push(`${f}:${d.line}: a Stryker disable without a reason – write why this mutant cannot change behaviour: ${d.text.trim()}`)
  }
}
console.log(files.length ? `mutation: ${files.length} logic file(s)${all ? ' (all)' : ' touched by this change'}` : 'mutation: no logic file touched by this change, nothing to mutate')
for (const f of files) console.log(`  ${f}`)
if (args.includes('--dry-run') || files.length === 0) {
  for (const f of findings) console.log(`✘ ${f}`)
  process.exit(findings.length ? 1 : 0)
}

// — preconditions
const runner = config.stack?.unit
if (!RUNNERS[runner]) {
  console.error(`✘ stack.unit is "${runner}"; mutation testing supports ${Object.keys(RUNNERS).join(', ')}`)
  process.exit(1)
}
for (const pkg of ['@stryker-mutator/core', RUNNERS[runner]]) {
  if (!existsSync(path.join(root, 'node_modules', pkg, 'package.json'))) {
    console.error(`✘ ${pkg} is not installed in the project. Add it as a devDependency (same version as @stryker-mutator/core).`)
    process.exit(1)
  }
}
const dirty = git(root, 'status', '--porcelain', '--untracked-files=no').out.trim()
if (dirty) {
  console.error(`✘ the working tree has uncommitted changes. Stryker mutates files in place; commit or stash first:\n${dirty}`)
  process.exit(1)
}

// — run
const out = await mkdtemp(path.join(tmpdir(), 'qqw-mutation-'))
const report = path.join(out, 'mutation.json')
const strykerConfig = path.join(out, 'stryker.config.json')
await writeFile(strykerConfig, JSON.stringify({
  testRunner: runner,
  plugins: ['@stryker-mutator/*'],
  mutate: files,
  inPlace: true,
  coverageAnalysis: 'perTest',
  ...(runner === 'vitest' ? { vitest: { related: false } } : {}),
  reporters: ['json', 'html', 'progress'],
  jsonReporter: { fileName: report },
  htmlReporter: { fileName: path.join(root, 'reports/mutation/mutation.html') },
  timeoutMS: 10_000,
  cleanTempDir: 'always',
}, null, 2))
const run = spawnSync('npx', ['stryker', 'run', strykerConfig], { cwd: root, stdio: 'inherit' })

const left = git(root, 'status', '--porcelain', '--untracked-files=no').out.trim()
if (left) {
  console.error(`✘ files were not restored after the run. Undo with: git checkout -- .\n${left}`)
  process.exit(1)
}
if (run.status !== 0 || !existsSync(report)) {
  console.error('✘ Stryker did not finish (see above): the initial test run must pass before any mutant counts')
  process.exit(1)
}

// — verdict
const result = JSON.parse(await readFile(report, 'utf8'))
const count = {}
for (const [file, data] of Object.entries(result.files)) {
  const lines = data.source.split('\n')
  for (const m of data.mutants) {
    count[m.status] = (count[m.status] ?? 0) + 1
    if (m.status !== 'Survived' && m.status !== 'NoCoverage') continue
    const { start, end } = m.location
    const original = start.line === end.line ? lines[start.line - 1].slice(start.column - 1, end.column - 1) : lines[start.line - 1].slice(start.column - 1) + ' …'
    findings.push(`${path.relative(root, path.resolve(root, file))}:${start.line}:${start.column} ${m.status === 'NoCoverage' ? 'no test runs this code' : 'survived'} – ${m.mutatorName}: ${JSON.stringify(original.trim()).slice(0, 80)} → ${JSON.stringify(m.replacement ?? '').slice(0, 60)}`)
  }
}
const detected = (count.Killed ?? 0) + (count.Timeout ?? 0)
const valid = detected + (count.Survived ?? 0) + (count.NoCoverage ?? 0)
const score = valid ? ((100 * detected) / valid).toFixed(2) : '100.00'
console.log(`\nmutation: ${score} % of ${valid} mutants detected (killed ${count.Killed ?? 0}, timeout ${count.Timeout ?? 0}, survived ${count.Survived ?? 0}, no coverage ${count.NoCoverage ?? 0}); ${count.Ignored ?? 0} disabled with a reason`)
const ci = process.env.GITHUB_ACTIONS === 'true'
for (const f of findings) {
  console.log(`✘ ${f}`)
  if (ci) console.log(`::error title=Mutation::${f}`)
}
if (findings.length) {
  console.error(`\n✘ ${findings.length} finding(s). Kill each mutant with a test, or disable it with the reason it cannot change behaviour. Report: reports/mutation/mutation.html`)
  process.exit(1)
}
console.log('✔ every mutant is killed by a test or disabled with a reason')
