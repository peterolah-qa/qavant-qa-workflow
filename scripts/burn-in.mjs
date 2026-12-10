#!/usr/bin/env node
// Burn-in (W3): run the Playwright specs a PR touches several times in a row, without retries,
// so a flaky test is caught before it is merged instead of weeks later on main.
//
//   node burn-in.mjs <qa-workflow.config.json> --base <sha|ref> [--repeat 5] [--max 10] [--root .] [--dry-run] [-- <playwright args>]
//
// A spec is touched when it changed, or when a file it imports (page object, fixture, mock) changed.
// More than --max touched specs (a shared fixture changed): only the specs that changed themselves
// are burned in, and the output says so. The rest of the suite already ran once in the same job.
//
// A run whose page never arrived (page.goto: net::ERR_* or a navigation timeout), or whose API request lost its
// connection before an answer (ECONNRESET, ETIMEDOUT, EPIPE, socket hang up; v1.8.0), did not judge the test. With a
// JSON report (--report, default results.json, where the project's JSON reporter writes) such runs are reported
// apart and do not fail the burn-in while they stay within --environment-budget (default 2 % of the runs, at
// least 1) and no test hits them twice. Any other failure fails it, as before. No report: every failure counts.
import { appendFileSync, existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { changedFiles, git, mergeBase, TEST_FILE, under } from '../lib/git.mjs'
import { judge } from '../lib/burn-in.mjs'

const all = process.argv.slice(2)
const dash = all.indexOf('--')
const args = dash >= 0 ? all.slice(0, dash) : all
const passThrough = dash >= 0 ? all.slice(dash + 1) : []
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const configFile = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
const root = path.resolve(flag('--root', '.'))
const base = flag('--base')
const repeat = Number(flag('--repeat', 5))
const max = Number(flag('--max', 10))
const reportFile = path.resolve(root, flag('--report', 'results.json'))
const budget = Number(flag('--environment-budget', 0.02))
if (!configFile || !base || !(repeat >= 2) || !(max >= 1) || !(budget >= 0 && budget < 0.2)) {
  console.error('usage: burn-in.mjs <qa-workflow.config.json> --base <sha|ref> [--repeat 5 (≥2)] [--max 10] [--report results.json] [--environment-budget 0.02 (<0.2)] [--root .] [--dry-run] [-- <playwright args>]')
  process.exit(2)
}
const config = JSON.parse(await readFile(path.resolve(root, configFile), 'utf8'))
const dirs = Object.values(config.layers).filter((l) => l.runner === 'playwright').flatMap((l) => l.paths)
if (dirs.length === 0) {
  console.error(`✘ no layer in ${configFile} has "runner": "playwright"`)
  process.exit(1)
}

const changed = new Set(changedFiles(root, mergeBase(root, base), 'HEAD').filter((f) => f.status !== 'D').map((f) => f.path))
const files = git(root, 'ls-files', '--', ...dirs).out.split('\n').filter(Boolean)
const specs = files.filter((f) => TEST_FILE.test(f))

// relative imports only: the test tree's own page objects, fixtures and mocks
const IMPORT = /(?:import|export)\s[^'"]*?from\s*['"](\.{1,2}\/[^'"]+)['"]|import\s*\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)|import\s+['"](\.{1,2}\/[^'"]+)['"]/g
const EXT = ['', '.ts', '.tsx', '.mts', '.js', '.mjs', '/index.ts', '/index.js']
const resolve = (from, spec) => {
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec))
  const swapped = target.replace(/\.js$/, '.ts')
  return [...EXT.map((e) => target + e), swapped].find((c) => existsSync(path.join(root, c))) ?? null
}
const imports = new Map()
const importsOf = async (file) => {
  if (!imports.has(file)) {
    const text = await readFile(path.join(root, file), 'utf8').catch(() => '')
    imports.set(file, [...text.matchAll(IMPORT)].map((m) => resolve(file, m[1] ?? m[2] ?? m[3])).filter(Boolean))
  }
  return imports.get(file)
}
/** why a spec is touched: itself, or the first changed file in its import closure */
const touchedBy = async (spec) => {
  if (changed.has(spec)) return 'changed'
  const seen = new Set([spec])
  const queue = [spec]
  while (queue.length) {
    for (const dep of await importsOf(queue.shift())) {
      if (seen.has(dep)) continue
      if (changed.has(dep)) return `imports ${dep}`
      seen.add(dep)
      queue.push(dep)
    }
  }
  return null
}

const touched = []
for (const spec of specs) {
  const why = await touchedBy(spec)
  if (why) touched.push({ spec, why })
}
let selected = touched
if (touched.length > max) {
  selected = touched.filter((t) => t.why === 'changed')
  console.log(`burn-in: ${touched.length} specs are touched (more than --max ${max}): a shared file changed. Burning in only the ${selected.length} spec(s) that changed themselves; the whole suite already ran once.`)
}
if (selected.length === 0) {
  console.log('burn-in: no Playwright spec touched by this change, nothing to burn in')
  process.exit(0)
}
console.log(`burn-in: ${selected.length} spec(s) × ${repeat} runs, no retries`)
for (const t of selected) console.log(`  ${t.spec}  (${t.why})`)
if (args.includes('--dry-run')) process.exit(0)

const started = Date.now()
const run = spawnSync('npx', ['playwright', 'test', ...selected.map((t) => t.spec), `--repeat-each=${repeat}`, '--retries=0', ...passThrough], {
  cwd: root,
  stdio: 'inherit',
})
if (run.status === 0) process.exit(0)

const summary = (text) => process.env.GITHUB_STEP_SUMMARY && appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`)
const flaky = `✘ burn-in failed: a test touched by this change does not pass ${repeat} times in a row. Fix the cause; do not add retries.`
// only this run's report: an older results.json (the full suite before) would judge the wrong run
const fresh = existsSync(reportFile) && statSync(reportFile).mtimeMs >= started
if (!fresh) {
  console.error(`\n${flaky}\n  (no JSON report from this run at ${path.relative(root, reportFile)}: every failure counts, a page that never loaded too)`)
  process.exit(run.status ?? 1)
}
const report = JSON.parse(await readFile(reportFile, 'utf8'))
const v = judge(report, { budget, root })
const line = (f) => `  ${f.file}:${f.line} › ${f.title.split(' › ').at(-1)}${f.project ? ` (${f.project})` : ''}: ${f.message.split('\n')[0].replace(/^\w*Error: /, '')}`
if (v.environment.length) {
  console.log(`\nburn-in: ${v.environment.length} of ${v.runs} runs never got an answer (a page or an API response never arrived, the test was not judged):`)
  for (const f of v.environment) console.log(line(f))
}
// a red run with a global error, or with nothing failed in the report (a crash, a config error), is never a pass
if (report.errors?.length || (v.environment.length === 0 && v.other.length === 0)) {
  console.error(`\n✘ burn-in failed: the run is red, but not on a test (${report.errors?.[0]?.message?.split('\n')[0] ?? 'see the output above'}).`)
  process.exit(run.status ?? 1)
}
if (!v.pass) {
  if (v.reason === 'test') console.error(`\n${flaky}`)
  if (v.reason === 'repeated') console.error(`\n✘ burn-in failed: ${v.repeated.map(([k, n]) => `${k} got no answer ${n} times`).join('; ')}. That is not the network by chance: check the URL and what the page needs to start.`)
  if (v.reason === 'budget') console.error(`\n✘ burn-in cannot judge: ${v.environment.length} runs never got an answer, more than the budget of ${v.budget} (${budget * 100} % of ${v.runs} runs). The environment is too unstable to say anything about the tests. Find out why the site does not answer (the triage step has the evidence); do not add retries.`)
  summary(`### Burn-in\n\n${v.reason === 'budget' ? 'Cannot judge: too many runs never got an answer.' : 'Failed.'} ${v.environment.length} navigation failure(s), ${v.other.length} other failure(s) in ${v.runs} runs.`)
  process.exit(1)
}
const passed = v.runs - v.environment.length
console.log(`\n✔ burn-in passed: ${passed} of ${v.runs} runs passed and the other ${v.environment.length} never reached the test (budget ${v.budget}). Every run that got its answers passed. The environment failures stay visible in the job summary.`)
if (process.env.GITHUB_ACTIONS) for (const f of v.environment) console.log(`::warning file=${f.file},line=${f.line}::burn-in: no answer arrived (${f.message.split('\n')[0].replace(/^\w*Error: /, '')}); this run did not judge the test`)
summary(`### Burn-in\n\n✔ ${passed} of ${v.runs} runs passed. ${v.environment.length} run(s) never got an answer (not counted against the tests, budget ${v.budget}):\n\n${v.environment.map((f) => `- \`${f.file}:${f.line}\` ${f.title}${f.project ? ` (${f.project})` : ''}: \`${f.message.split('\n')[0].replace(/^\w*Error: /, '')}\``).join('\n')}\n`)
process.exit(0)
