#!/usr/bin/env node
// Fault injection, re-runnable (W4): the "seen failure" of every E2E (or unit) test as a file, not a memory.
//
//   node faults.mjs <qa-workflow.config.json> <feature.faults.json> [--root .] [--only E1,E3] [--write]
//
// For each fault in the file: run the named test WITHOUT the fault (it must pass), put the fault into the code
// (it must occur exactly once, L-005), run the named test again (it must fail; a test that did not run is
// INVALID, not a kill, L-006), and put the code back, always, also on Ctrl+C. --write records the verdicts and
// the commit in the file, which the QA gate checks.
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { git, under } from '../lib/git.mjs'
import { escapeRegExp, inject, outcomes, verdict } from '../lib/faults.mjs'

const args = process.argv.slice(2)
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const positional = args.filter((a, i) => !a.startsWith('--') && !['--root', '--only'].includes(args[i - 1]))
const [configFile, faultsFile] = positional
const root = path.resolve(flag('--root', '.'))
const only = flag('--only')?.split(',')
if (!configFile || !faultsFile) {
  console.error('usage: faults.mjs <qa-workflow.config.json> <feature.faults.json> [--root .] [--only E1,E3] [--write]')
  process.exit(2)
}
const config = JSON.parse(await readFile(path.resolve(root, configFile), 'utf8'))
const faultsPath = path.resolve(root, faultsFile)
const spec = JSON.parse(await readFile(faultsPath, 'utf8'))
const faults = spec.faults.filter((f) => !only || only.includes(f.id))

const runnerOf = (testFile) => {
  const layer = Object.values(config.layers).find((l) => under(testFile, l.paths))
  if (!layer?.runner) throw new Error(`${testFile} is in no layer with a "runner" in ${configFile}`)
  return layer.runner
}
const tmp = await mkdtemp(path.join(tmpdir(), 'qqw-faults-'))
let n = 0
function runTest(test) {
  const runner = runnerOf(test.file)
  const out = path.join(tmp, `report-${++n}.json`)
  const pattern = escapeRegExp(test.title)
  const cmd = runner === 'playwright'
    ? ['playwright', 'test', test.file, '-g', pattern, '--retries=0', '--reporter=json', ...(test.project ? ['--project', test.project] : [])]
    : runner === 'vitest'
      ? ['vitest', 'run', test.file, '-t', pattern, '--reporter=json', `--outputFile=${out}`]
      : ['jest', test.file, '-t', pattern, '--json', `--outputFile=${out}`]
  const r = spawnSync('npx', cmd, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: out, CI: process.env.CI ?? '1' } })
  if (!existsSync(out)) return { runner, results: [], log: (r.stdout + r.stderr).slice(-1500) }
  return { runner, results: outcomes(runner, JSON.parse(readFileSync(out, 'utf8')), test.title) }
}

// the code is put back on every exit path, also Ctrl+C
let restore = null
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => { if (restore) await restore(); process.exit(130) })

const head = git(root, 'rev-parse', '--short', 'HEAD').out.trim()
const baselines = new Map()
const results = {}
console.log(`faults: ${faults.length} fault(s) from ${faultsFile} at ${head}`)
for (const f of faults) {
  const key = JSON.stringify(f.test)
  if (!baselines.has(key)) baselines.set(key, runTest(f.test))
  const baseline = baselines.get(key)

  const target = path.join(root, f.file)
  if (git(root, 'status', '--porcelain', '--', f.file).out.trim()) {
    results[f.id] = { verdict: 'NOT INJECTED', why: `${f.file} has uncommitted changes` }
  } else {
    const original = await readFile(target, 'utf8')
    const injected = inject(original, f.find, f.replace)
    if (!injected.ok) {
      results[f.id] = { verdict: 'NOT INJECTED', why: injected.reason }
    } else {
      restore = () => writeFile(target, original)
      try {
        await writeFile(target, injected.text)
        const run = runTest(f.test)
        results[f.id] = verdict(baseline.results, run.results)
        if (results[f.id].verdict === 'INVALID' && run.log) results[f.id].log = run.log
      } finally {
        await restore()
        restore = null
        if ((await readFile(target, 'utf8')) !== original) throw new Error(`${f.file} was not restored: git checkout -- ${f.file}`)
      }
    }
  }
  const r = results[f.id]
  console.log(`${r.verdict === 'KILLED' ? '✔' : '✘'} ${f.id} ${r.verdict}  ${f.what}`)
  for (const t of r.failed ?? []) console.log(`    failed: ${t}`)
  if (r.why) console.log(`    ${r.why}`)
  if (r.log) console.log(r.log.split('\n').map((l) => `    | ${l}`).join('\n'))
}

// a table for the qa-trace
console.log('\n| Fault | What | Test | Verdict |\n| --- | --- | --- | --- |')
for (const f of faults) console.log(`| ${f.id} | ${f.what} | \`${f.test.file}\` › ${f.test.title} | ${results[f.id].verdict} |`)

if (args.includes('--write')) {
  const date = new Date().toISOString().slice(0, 10)
  spec.results = { ...(spec.results ?? {}) }
  for (const f of faults) spec.results[f.id] = { verdict: results[f.id].verdict, commit: head, date, ...(results[f.id].failed ? { failed: results[f.id].failed } : {}) }
  await writeFile(faultsPath, JSON.stringify(spec, null, 2) + '\n')
  console.log(`\nresults written to ${faultsFile}`)
}
const bad = faults.filter((f) => results[f.id].verdict !== 'KILLED')
if (bad.length) {
  console.error(`\n✘ ${bad.length} of ${faults.length} fault(s) not killed by the named test: ${bad.map((f) => `${f.id} ${results[f.id].verdict}`).join(', ')}`)
  process.exit(1)
}
console.log(`\n✔ all ${faults.length} fault(s) killed by the named test`)
