#!/usr/bin/env node
// The repo's own test. Every check has a control: something that MUST be rejected, so a tool that
// accepted everything would fail here (journal R.3 in Qavant Pay: a lab that cannot fail proves nothing).
import { existsSync } from 'node:fs'
import { readdir, readFile, writeFile, mkdtemp, mkdir, cp, rm } from 'node:fs/promises'
import { randomInt } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'

const node = (...args) => spawnSync(process.execPath, args, { encoding: 'utf8' })
let failed = 0
const expect = (label, result, wantOk) => {
  const ok = (result.status === 0) === wantOk
  const lines = (result.status === 0 ? result.stdout : result.stderr).split('\n')
  const why = lines.find((l) => l.trim().startsWith('- ')) ?? lines.find((l) => l.startsWith('✘'))
  console.log(`${ok ? '✔' : '✘'} ${wantOk ? 'accepted' : 'rejected'} ${label}${ok && !wantOk && why ? `: ${why.trim()}` : ''}`)
  if (!ok) {
    failed++
    console.log(result.stdout + result.stderr)
  }
}

console.log('— config')
expect('examples/qavant-pay.config.json', node('scripts/validate-config.mjs', 'examples/qavant-pay.config.json', '--skip-paths'), true)
for (const f of await readdir('examples/invalid')) expect(`examples/invalid/${f}`, node('scripts/validate-config.mjs', `examples/invalid/${f}`, '--skip-paths'), false)

console.log('— lessons')
expect('examples/qavant-pay.lessons.md', node('scripts/lessons.mjs', 'examples/qavant-pay.lessons.md'), true)
expect('templates/lessons.md (starter)', node('scripts/lessons.mjs', 'templates/lessons.md'), true)
for (const f of await readdir('examples/invalid-lessons')) expect(`examples/invalid-lessons/${f}`, node('scripts/lessons.mjs', `examples/invalid-lessons/${f}`), false)

console.log('— AGENTS.md')
const render = ['scripts/render-agents.mjs', 'examples/qavant-pay.config.json', '--lessons', 'examples/qavant-pay.lessons.md']
expect('examples/qavant-pay.AGENTS.md is what config + lessons produce', node(...render, '--out', 'examples/qavant-pay.AGENTS.md', '--check'), true)

// control: a hand edit and a changed lesson must both be caught by --check
const tmp = await mkdtemp(path.join(tmpdir(), 'qqw-'))
const edited = path.join(tmp, 'AGENTS.md')
await writeFile(edited, (await readFile('examples/qavant-pay.AGENTS.md', 'utf8')) + '\n- Retry flaky tests until they pass.\n')
expect('a hand-edited AGENTS.md', node(...render, '--out', edited, '--check'), false)
const lessons = path.join(tmp, 'lessons.md')
await cp('examples/qavant-pay.lessons.md', lessons)
await writeFile(lessons, (await readFile(lessons, 'utf8')).replace('vi.advanceTimersByTime(29_999)', 'vi.advanceTimersByTime(30_000)'))
expect('AGENTS.md after a lesson changed', node('scripts/render-agents.mjs', 'examples/qavant-pay.config.json', '--lessons', lessons, '--out', 'examples/qavant-pay.AGENTS.md', '--check'), false)

console.log('— guardrails: test lint')
// A throwaway project with one Playwright layer. Each bad test breaks exactly one rule, and the output
// must name that rule: a linter that failed for any other reason would not count.
const project = await mkdtemp(path.join(tmpdir(), 'qqw-lint-'))
const projectConfig = {
  layers: { unit: { runner: 'vitest', paths: ['tests/unit'], command: 'x' }, e2e: { runner: 'playwright', paths: ['tests/e2e'], command: 'x' } },
}
await writeFile(path.join(project, 'qa-workflow.config.json'), JSON.stringify(projectConfig))
const lint = () => node('scripts/lint-tests.mjs', 'qa-workflow.config.json', '--root', project)
const spec = async (body) => {
  await rm(path.join(project, 'tests'), { recursive: true, force: true })
  await mkdir(path.join(project, 'tests/e2e'), { recursive: true })
  await mkdir(path.join(project, 'tests/unit'), { recursive: true })
  // a unit test full of things the guardrails forbid: it must be ignored, it is not a Playwright layer
  await writeFile(path.join(project, 'tests/unit/x.test.ts'), "test.only('u', async () => { await page.waitForTimeout(5) })\n")
  await writeFile(path.join(project, 'tests/e2e/x.spec.ts'), `import { expect, test } from '@playwright/test'\n\n${body}\n`)
}
const clean = `test('balance (DASH-01)', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('balance')).toBeVisible()
})

test('API only (API-01)', async ({ baseURL }) => {
  test.skip(!baseURL, 'needs a deployment')
  expect(baseURL).toBeTruthy()
})`
await spec(clean)
expect('a clean Playwright test (and a forbidden unit test that is not linted)', lint(), true)
await spec(`test('force with a reason (DASH-01)', async ({ page }) => {
  // eslint-disable-next-line playwright/no-force-option -- deliberate: a user taps the disabled button anyway
  await page.getByRole('button').click({ force: true })
  await expect(page).toHaveURL('/')
})`)
expect('a disabled rule with a reason', lint(), true)

const bad = {
  'playwright/no-focused-test': `test.only('x (DASH-01)', async ({ page }) => { await expect(page).toHaveURL('/') })`,
  'playwright/no-skipped-test': `test.skip('x (DASH-01)', async ({ page }) => { await expect(page).toHaveURL('/') })`,
  'playwright/no-wait-for-timeout': `test('x (DASH-01)', async ({ page }) => { await page.waitForTimeout(400); await expect(page).toHaveURL('/') })`,
  'playwright/missing-playwright-await': `test('x (DASH-01)', async ({ page }) => { expect(page.getByTestId('b')).toBeVisible() })`,
  'playwright/prefer-web-first-assertions': `test('x (DASH-01)', async ({ page }) => { expect(await page.getByTestId('b').isVisible()).toBe(true) })`,
  'playwright/expect-expect': `test('x (DASH-01)', async ({ page }) => { await page.goto('/') })`,
  'playwright/no-conditional-in-test': `test('x (DASH-01)', async ({ page }) => { if (Math.random() > 0.5) await expect(page).toHaveURL('/') })`,
  'playwright/no-force-option': `test('x (DASH-01)', async ({ page }) => { await page.getByRole('button').click({ force: true }); await expect(page).toHaveURL('/') })`,
  'playwright/no-networkidle': `test('x (DASH-01)', async ({ page }) => { await page.waitForLoadState('networkidle'); await expect(page).toHaveURL('/') })`,
  'playwright/no-page-pause': `test('x (DASH-01)', async ({ page }) => { await page.pause(); await expect(page).toHaveURL('/') })`,
  'eslint-comments/require-description': `test('x (DASH-01)', async ({ page }) => {
  // eslint-disable-next-line playwright/no-force-option
  await page.getByRole('button').click({ force: true })
  await expect(page).toHaveURL('/')
})`,
  'eslint-comments/no-unlimited-disable': `/* eslint-disable */\ntest('x (DASH-01)', async ({ page }) => { await page.waitForTimeout(400); await expect(page).toHaveURL('/') })`,
}
for (const [rule, body] of Object.entries(bad)) {
  await spec(body)
  const result = lint()
  const named = result.stdout.includes(rule)
  expect(`a test that breaks ${rule}`, named ? result : { ...result, status: 0 }, false)
}
await rm(path.join(project, 'tests/e2e'), { recursive: true, force: true })
await mkdir(path.join(project, 'tests/e2e'), { recursive: true })
expect('a Playwright layer with no test files (lints nothing)', lint(), false)
await writeFile(path.join(project, 'qa-workflow.config.json'), JSON.stringify({ layers: { unit: projectConfig.layers.unit } }))
expect('a config with no Playwright layer', lint(), false)

console.log('— guardrails: secret scan')
// The same command CI runs (gitleaks git), on a throwaway repository whose token is only in history.
// The token is assembled here, so this repository never contains one.
const gitleaks = spawnSync('gitleaks', ['version'], { encoding: 'utf8' })
if (gitleaks.status !== 0) {
  if (process.env.REQUIRE_GITLEAKS === '1') {
    console.log('✘ gitleaks is not installed, but REQUIRE_GITLEAKS=1')
    failed++
  } else console.log('- skipped: gitleaks is not installed (CI runs it with REQUIRE_GITLEAKS=1)')
} else {
  const repo = await mkdtemp(path.join(tmpdir(), 'qqw-leak-'))
  const git = (...a) => spawnSync('git', ['-C', repo, '-c', 'user.name=self-check', '-c', 'user.email=self-check@example.invalid', ...a], { encoding: 'utf8' })
  const scan = () => spawnSync('gitleaks', ['git', repo, '--redact', '--no-banner', '--exit-code', '1'], { encoding: 'utf8' })
  git('init', '-q')
  await writeFile(path.join(repo, 'app.ts'), "export const api = 'https://example.invalid'\n")
  git('add', '.'), git('commit', '-qm', 'clean')
  expect('a repository without secrets', scan(), true)
  const alnum = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const token = ['gh', 'p_'].join('') + Array.from({ length: 36 }, () => alnum[randomInt(alnum.length)]).join('')
  await writeFile(path.join(repo, 'app.ts'), `export const token = '${token}'\n`)
  git('commit', '-qam', 'oops')
  await writeFile(path.join(repo, 'app.ts'), "export const token = process.env.TOKEN\n")
  git('commit', '-qam', 'remove the token again')
  expect('a token that was committed and then removed (still in history)', scan(), false)
}

console.log('— QA gate')
// A throwaway repository: requirements, a trace, a legacy test without an ID, then one PR per case.
// Each case starts from the same base commit on its own branch.
const gate = await mkdtemp(path.join(tmpdir(), 'qqw-gate-'))
const g = (...a) => spawnSync('git', ['-C', gate, '-c', 'user.name=self-check', '-c', 'user.email=self-check@example.invalid', ...a], { encoding: 'utf8' })
const put = async (file, text) => {
  await mkdir(path.dirname(path.join(gate, file)), { recursive: true })
  await writeFile(path.join(gate, file), text)
}
const TRACE_OK = '# QA trace · Login\n\n**Status:** 3\n\n## 1 · Requirement\nAUTH-01\n\n## 4 · Human decision\nkept\n\n## 5 · Tests and seen failures\nmutant killed\n\n## 6 · Lessons\nnone\n'
g('init', '-q', '-b', 'main')
await put('qa-workflow.config.json', JSON.stringify({
  layers: { unit: { runner: 'vitest', paths: ['tests/unit'], command: 'x' }, e2e: { runner: 'playwright', paths: ['tests/e2e'], command: 'x' } },
  requirements: { idPattern: '^(AUTH|TRF)-\\d{2}$', sources: ['docs/requirements.md'] },
  trace: { dir: 'docs/qa-trace' },
}))
await put('docs/requirements.md', '| AUTH-01 | login |\n| AUTH-02 | lockout |\n| TRF-01 | transfer |\n')
await put('docs/qa-trace/login.md', TRACE_OK)
await put('tests/e2e/legacy.spec.ts', "test('an old test without an id', async () => { expect(1).toBe(1) })\n")
g('add', '.'), g('commit', '-qm', 'base')
const pr = async (name, files) => {
  g('checkout', '-q', '-B', name, 'main')
  for (const [file, text] of Object.entries(files)) await put(file, text)
  g('add', '.'), g('commit', '-qm', name)
  return node('scripts/qa-gate.mjs', 'qa-workflow.config.json', '--root', gate, '--base', 'main')
}
const named = (result, text) => (result.stdout.includes(text) ? result : { ...result, status: 0 })
expect('a PR that only edits the body of a legacy test (old debt is not judged)',
  await pr('edit-legacy', { 'tests/e2e/legacy.spec.ts': "test('an old test without an id', async () => { expect(2).toBe(2) })\n" }), true)
expect('a new test whose describe names a traced ID (AUTH-01)',
  await pr('ok', { 'tests/e2e/login.spec.ts': "test.describe('login (AUTH-01)', () => { test('opens', async () => {}) })\n" }), true)
expect('a new it.each test in a unit layer naming a traced ID',
  await pr('each', { 'tests/unit/pin.test.ts': "describe('pin', () => { it.each([1, 2])('accepts %s (AUTH-01)', () => {}) })\n" }), true)
expect('a new test without a requirement ID',
  named(await pr('no-id', { 'tests/e2e/x.spec.ts': "test('does a thing', async () => {})\n" }), 'without a requirement ID'), false)
expect('a renamed legacy test that still has no ID (a new title is a new test)',
  named(await pr('rename', { 'tests/e2e/legacy.spec.ts': "test('an old test, renamed', async () => {})\n" }), 'without a requirement ID'), false)
expect('a new test naming a defined ID that no trace mentions (AUTH-02)',
  named(await pr('no-trace', { 'tests/e2e/lock.spec.ts': "test('locks (AUTH-02)', async () => {})\n" }), 'no qa-trace'), false)
expect('a new test naming an ID that is not defined (AUTH-99)',
  named(await pr('undefined', { 'tests/e2e/y.spec.ts': "test('y (AUTH-99)', async () => {})\n", 'docs/qa-trace/y.md': TRACE_OK.replace('AUTH-01', 'AUTH-99') }), 'not defined'), false)
expect('a trace touched by the PR without a "Seen failure" section',
  named(await pr('bad-trace', { 'docs/qa-trace/login.md': TRACE_OK.replace('## 5 · Tests and seen failures\nmutant killed\n\n', '') }), 'Seen failure'), false)
await put('tests/e2e/pending.spec.ts', "test('not committed yet', async () => {})\n")
expect('a new test that is written but not committed (the gate would see nothing)',
  named(node('scripts/qa-gate.mjs', 'qa-workflow.config.json', '--root', gate, '--base', 'main'), ''), false)
g('clean', '-fdq', '--', 'tests')
expect('a new transfer test with its own complete trace (TRF-01)',
  await pr('full', { 'tests/e2e/trf.spec.ts': "test('sends (TRF-01)', async () => {})\n", 'docs/qa-trace/transfer.md': TRACE_OK.replace('AUTH-01', 'TRF-01').replace('Login', 'Transfer') }), true)

console.log('— burn-in (which specs it picks; the real run is proven in the project)')
g('checkout', '-q', 'main')
await put('tests/e2e/support/mock.ts', 'export const mock = 1\n')
await put('tests/e2e/pages/Pin.ts', "import { mock } from '../support/mock.ts'\nexport const pin = mock\n")
await put('tests/e2e/pin.spec.ts', "import { pin } from './pages/Pin.ts'\ntest('pin (AUTH-01)', async () => {})\n")
await put('tests/e2e/other.spec.ts', "test('other (AUTH-01)', async () => {})\n")
g('add', '.'), g('commit', '-qm', 'specs')
const burn = async (name, files, ...extra) => {
  g('checkout', '-q', '-B', name, 'main')
  for (const [file, text] of Object.entries(files)) await put(file, text)
  g('add', '.'), g('commit', '-qm', name)
  return node('scripts/burn-in.mjs', 'qa-workflow.config.json', '--root', gate, '--base', 'main', '--dry-run', ...extra)
}
const picks = (label, result, want, not) => {
  const ok = result.status === 0 && want.every((w) => result.stdout.includes(w)) && not.every((n) => !result.stdout.includes(n))
  console.log(`${ok ? '✔' : '✘'} ${label}`)
  if (!ok) (failed++, console.log(result.stdout + result.stderr))
}
picks('a changed mock two imports away → the spec that uses it, not the other one',
  await burn('deep', { 'tests/e2e/support/mock.ts': 'export const mock = 2\n' }), ['tests/e2e/pin.spec.ts  (imports tests/e2e/support/mock.ts)'], ['other.spec.ts'])
picks('a changed spec → only that spec',
  await burn('one', { 'tests/e2e/other.spec.ts': "test('other (AUTH-01)', async () => { })\n" }), ['tests/e2e/other.spec.ts  (changed)', '× 5 runs'], ['pin.spec.ts'])
picks('a change outside the Playwright layers → nothing to burn in',
  await burn('none', { 'tests/unit/u.test.ts': "it('u', () => {})\n" }), ['nothing to burn in'], ['× 5'])
picks('more touched specs than --max → only the ones that changed themselves',
  await burn('max', { 'tests/e2e/support/mock.ts': 'export const mock = 3\n', 'tests/e2e/other.spec.ts': "test('other 2 (AUTH-01)', async () => {})\n" }, '--max', '1'),
  ['more than --max 1', 'tests/e2e/other.spec.ts  (changed)'], ['pin.spec.ts  (imports'])
expect('burn-in with --repeat 1 (that is not a burn-in)', node('scripts/burn-in.mjs', 'qa-workflow.config.json', '--root', gate, '--base', 'main', '--repeat', '1', '--dry-run'), false)

console.log('— fault injection (the decisions; the real runs are proven in the project)')
const { inject, outcomes, verdict } = await import('../lib/faults.mjs')
const check = (label, ok) => {
  console.log(`${ok ? '✔' : '✘'} ${label}`)
  if (!ok) failed++
}
check('a find that occurs once is injected', inject('a b c', 'b', 'x').ok === true && inject('a b c', 'b', 'x').text === 'a x c')
check('rejected: a find that is not in the file (L-005)', inject('a b c', 'z', 'x').ok === false)
check('rejected: a find that occurs twice (which one?)', inject('b b', 'b', 'x').ok === false)
check('rejected: a replace equal to the find (nothing changes)', inject('a b', 'b', 'b').ok === false)
check('a replace with $& is inserted literally, not as a regex group', inject('a b', 'b', '$&$&').text === 'a $&$&')
const pw = (status) => ({ suites: [{ title: 'tests/e2e/x.spec.ts', specs: [], suites: [{ title: 'Home', specs: [{ title: 'S10 · hides (DASH-02)', tests: [{ projectName: 'mobile', results: [{ status }] }] }, { title: 'other', tests: [{ projectName: 'mobile', results: [{ status: 'failed' }] }] }] }] }] })
check('Playwright report: only the named test counts, with its describe in the title', JSON.stringify(outcomes('playwright', pw('passed'), 'S10 · hides')) === JSON.stringify([{ title: '[mobile] Home › S10 · hides (DASH-02)', failed: false }]))
const vt = { testResults: [{ assertionResults: [{ fullName: 'limits › boundary (BR-05)', status: 'failed' }, { fullName: 'other', status: 'failed' }] }] }
check('Vitest report: only the named test counts', JSON.stringify(outcomes('vitest', vt, 'boundary')) === JSON.stringify([{ title: 'limits › boundary (BR-05)', failed: true }]))
const ok = [{ title: 't', failed: false }], red = [{ title: 't', failed: true }]
check('verdict KILLED: green without the fault, red with it', verdict(ok, red).verdict === 'KILLED')
check('verdict SURVIVED: green with the fault in', verdict(ok, ok).verdict === 'SURVIVED')
check('verdict INVALID: the named test did not run with the fault in (L-006)', verdict(ok, []).verdict === 'INVALID')
check('verdict BASELINE: red even without the fault', verdict(red, red).verdict === 'BASELINE')
check('verdict BASELINE: the title matches no test', verdict([], red).verdict === 'BASELINE')

console.log('— burn-in verdict (v1.7.0, v1.8.0): a page or an API answer that never arrived is not a flaky test; the real runs are proven in the project)')
const { judge } = await import('../lib/burn-in.mjs')
const bi = (fails, passes = 0) => ({ stats: { expected: passes, unexpected: fails.length, flaky: 0 }, config: { rootDir: '/r/tests' }, errors: [], suites: [{ title: 'x.spec.ts', specs: fails.map(([title, message], i) => ({ title, file: 'x.spec.ts', line: 10 + (title === 'same' ? 0 : i), tests: [{ projectName: 'chromium', status: 'unexpected', results: [{ status: 'failed', error: { message }, stdout: [], stderr: [], attachments: [] }] }] })) }] })
const GONE = 'Error: page.goto: net::ERR_TIMED_OUT at https://qavant.dev/', SLOW = 'TimeoutError: page.goto: Timeout 45000ms exceeded.'
check('one page that never arrived in 185 runs: within the budget, the burn-in passes', judge(bi([['a', GONE]], 184)).pass === true)
check('a navigation timeout counts as a page that never arrived', judge(bi([['a', SLOW]], 184)).environment.length === 1)
check('ANSI colours around the message do not hide it', judge(bi([['a', `\u001b[31m${GONE}\u001b[39m`]], 184)).environment.length === 1)
check('rejected: an assertion failure next to it (one is enough, as before)', judge(bi([['a', GONE], ['b', 'Error: expect(received).toBe(expected)\nExpected: 2\nReceived: 1']], 183)).reason === 'test')
check('rejected: an assertion that mentions page.goto later is still an assertion', judge(bi([['a', 'Error: expect(locator).toBeVisible() failed after page.goto: Timeout 45000ms exceeded']], 184)).reason === 'test')
check('rejected: a test timeout is not a navigation failure', judge(bi([['a', 'Test timeout of 90000ms exceeded.']], 184)).reason === 'test')
check('rejected: the same test failing to load twice (a wrong URL, not chance)', judge(bi([['same', GONE], ['same', SLOW]], 183)).reason === 'repeated')
check('rejected: more pages lost than the budget (2 % of 10 runs → 1)', judge(bi([['a', GONE], ['b', SLOW]], 8)).reason === 'budget')
check('4 lost of 185 with the default budget (3) → cannot judge', judge(bi([['a', GONE], ['b', GONE], ['c', GONE], ['d', GONE]], 181)).reason === 'budget')
check('a budget of 0 still allows one lost page, never zero', judge(bi([['a', GONE]], 184), { budget: 0 }).pass === true)
// v1.8.0: an API answer that never arrived is the same thing one layer down; configuration errors are not
const RESET = 'Error: apiRequestContext.post: read ECONNRESET', HANGUP = 'Error: apiRequestContext.get: socket hang up'
check('v1.8.0: an API request whose connection was reset counts as no answer', judge(bi([['a', RESET]], 439)).pass === true)
check('v1.8.0: socket hang up and ETIMEDOUT too', judge(bi([['a', HANGUP], ['b', 'Error: apiRequestContext.fetch: ETIMEDOUT']], 438)).environment.length === 2)
check('rejected: ECONNREFUSED is a wrong host or port, not chance', judge(bi([['a', 'Error: apiRequestContext.post: connect ECONNREFUSED 127.0.0.1:443']], 439)).reason === 'test')
check('rejected: ENOTFOUND is a wrong host name', judge(bi([['a', 'Error: apiRequestContext.get: getaddrinfo ENOTFOUND qavant.dve']], 439)).reason === 'test')
check('rejected: an assertion that mentions ECONNRESET is still an assertion', judge(bi([['a', 'Error: expect(received).toBe(expected) // ECONNRESET in the body']], 439)).reason === 'test')
check('rejected: the same test without an answer twice is not chance', judge(bi([['same', RESET], ['same', RESET]], 438)).reason === 'repeated')

console.log('— QA gate: faults files')
g('checkout', '-q', 'main')
await put('src/app.ts', 'export const shown = true\n')
g('add', '.'), g('commit', '-qm', 'app')
const FAULTS = (verdict) => JSON.stringify({ feature: 'Login', faults: [{ id: 'E1', what: 'never shown', file: 'src/app.ts', find: 'shown = true', replace: 'shown = false', test: { file: 'tests/e2e/login.spec.ts', title: 'opens' } }], ...(verdict ? { results: { E1: { verdict, commit: 'abc1234', date: '2026-12-08' } } } : {}) })
expect('a faults file whose every fault was KILLED', await pr('faults-ok', { 'docs/qa-trace/login.faults.json': FAULTS('KILLED') }), true)
expect('a faults file with a SURVIVED fault', named(await pr('faults-survived', { 'docs/qa-trace/login.faults.json': FAULTS('SURVIVED') }), 'SURVIVED'), false)
expect('a faults file that was never run (no results)', named(await pr('faults-unrun', { 'docs/qa-trace/login.faults.json': FAULTS(null) }), 'no result'), false)
expect('a faults file that breaks the schema', named(await pr('faults-schema', { 'docs/qa-trace/login.faults.json': JSON.stringify({ feature: 'x', faults: [{ id: 'E1' }] }) }), 'must have required property'), false)
g('checkout', '-q', '-B', 'faults-base', 'main'), await put('docs/qa-trace/login.faults.json', FAULTS('KILLED')), g('add', '.'), g('commit', '-qm', 'faults')
g('branch', '-f', 'main', 'faults-base')
expect('a PR that changes the code under a recorded fault (the fault no longer fits)',
  named(await pr('code-changed', { 'src/app.ts': 'export const shown = Boolean(1)\n' }), 'no longer fits the code'), false)

console.log('— mutation (which files; the Stryker run is proven in the project)')
g('checkout', '-q', 'main')
await put('qa-workflow.config.json', JSON.stringify({ ...JSON.parse(await readFile(path.join(gate, 'qa-workflow.config.json'), 'utf8')), logicPaths: ['src'] }))
g('add', '.'), g('commit', '-qm', 'logic paths')
const mutate = async (name, files) => {
  g('checkout', '-q', '-B', name, 'main')
  for (const [file, text] of Object.entries(files)) await put(file, text)
  g('add', '.'), g('commit', '-qm', name)
  return node('scripts/mutation.mjs', 'qa-workflow.config.json', '--root', gate, '--base', 'main', '--dry-run')
}
picks('a changed logic file is mutated; a test file next to it is not',
  await mutate('m-pick', { 'src/app.ts': 'export const shown = !false\n', 'src/app.test.ts': "it('x', () => {})\n" }), ['src/app.ts', '1 logic file(s)'], ['app.test.ts'])
picks('a change outside the logic paths → nothing to mutate', await mutate('m-none', { 'tests/e2e/z.spec.ts': "test('z (AUTH-01)', async () => {})\n" }), ['nothing to mutate'], [])
expect('a Stryker disable with a reason', await mutate('m-reason', { 'src/app.ts': '// Stryker disable next-line BooleanLiteral: the flag is read by a test through the UI\nexport const shown = true\n' }), true)
expect('a Stryker disable without a reason', named(await mutate('m-noreason', { 'src/app.ts': '// Stryker disable next-line BooleanLiteral\nexport const shown = true\n' }), 'without a reason'), false)

console.log('— masking (W6): nothing secret leaves a failed run')
const { masker } = await import('../lib/mask.mjs')
// every secret is assembled here at runtime, so this repository never contains one
const rnd = (n, abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789') => Array.from({ length: n }, () => abc[randomInt(abc.length)]).join('')
const hex = (n) => rnd(n, '0123456789abcdef')
const secrets = {
  envDb: `postgres://qp:${rnd(16)}@ep-${hex(6)}.neon.tech/db`,
  envKey: rnd(24),
  cookie: hex(32),
  bearer: rnd(28),
  urlPass: rnd(14),
  github: ['gh', 'p_'].join('') + rnd(36),
  anthropic: ['sk', '-ant-'].join('') + rnd(40),
  jwt: ['ey', 'J'].join('') + rnd(20) + '.' + ['ey', 'J'].join('') + rnd(30) + '.' + rnd(43),
  aws: ['AK', 'IA'].join('') + rnd(16, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'),
  formToken: rnd(20),
  bareUuid: `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`,
}
const leakEnv = { DATABASE_URL: secrets.envDb, PAYMENT_API_KEY: secrets.envKey, PWD: '/home/runner/work/app', CI: 'true' }
const dirty = [
  `Received: "qp_session=${secrets.cookie}; Path=/api; HttpOnly; Secure; SameSite=Strict"`,
  `set-cookie: sid=${secrets.cookie}; Max-Age=86400`,
  `{"authorization":"Bearer ${secrets.bearer}","x":1}`,
  `Authorization: Bearer ${secrets.bearer}`,
  `could not connect to ${secrets.envDb}`,
  `mysql://admin:${secrets.urlPass}@db.internal:3306/app`,
  `token ${secrets.github} / ${secrets.anthropic} / ${secrets.aws}`,
  `jwt ${secrets.jwt}`,
  `POST /login body: user=jana&csrf_token=${secrets.formToken}`,
  `env: PAYMENT_API_KEY was ${secrets.envKey}`,
  `sandbox ${secrets.bareUuid} not found`,
  'at /home/runner/work/app/tests/e2e/dashboard.spec.ts:118:7',
  'IBAN SK6409000000005123456789, 42.80 €, commit 1992d36, Path=/api',
].join('\n')
const masked = masker(leakEnv)(dirty)
const leaked = Object.entries(secrets).filter(([, v]) => masked.includes(v) || masked.includes(v.slice(-12)))
check(`all ${Object.keys(secrets).length} planted secrets are masked${leaked.length ? ` (leaked: ${leaked.map(([k]) => k).join(', ')})` : ''}`, leaked.length === 0)
check('what triage needs stays readable: test path, IBAN, amount, short commit, cookie attributes', ['tests/e2e/dashboard.spec.ts:118:7', 'SK6409000000005123456789', '42.80 €', '1992d36', 'Path=/api', 'SameSite=Strict', 'Max-Age=86400', '/home/runner/work/app'].every((k) => masked.includes(k)))
check('masking twice changes nothing (the guard triage relies on)', masker(leakEnv)(masked) === masked)

console.log('— triage (W6)')
const { failures, guess } = await import('../lib/triage.mjs')
const result = (status, message = '', extra = {}) => ({ status, error: { message }, stdout: [], stderr: [], attachments: [], ...extra })
const report = { config: { rootDir: '/repo/tests' }, suites: [{ title: 'e2e/home.spec.ts', specs: [
  { title: 'passes', file: 'e2e/home.spec.ts', line: 3, tests: [{ projectName: 'mobile', status: 'expected', results: [result('passed')] }] },
  { title: 'assertion', file: 'e2e/home.spec.ts', line: 9, tests: [{ projectName: 'mobile', status: 'unexpected', results: [result('failed', 'Expected: 3\nReceived: 2'), result('failed', 'Expected: 3\nReceived: 2')] }] },
  { title: 'retry', file: 'e2e/home.spec.ts', line: 15, tests: [{ projectName: 'mobile', status: 'flaky', results: [result('failed', 'Timeout 5000ms exceeded'), result('passed')] }] },
  { title: 'network', file: 'e2e/home.spec.ts', line: 21, tests: [{ projectName: 'mobile', status: 'unexpected', results: [result('failed', 'page.goto: net::ERR_CONNECTION_REFUSED at https://preview')] }] },
  { title: 'reset', file: 'e2e/home.spec.ts', line: 33, tests: [{ projectName: 'api', status: 'flaky', results: [result('failed', 'apiRequestContext.get: read ECONNRESET'), result('passed')] }] },
  { title: 'goto', file: 'e2e/home.spec.ts', line: 39, tests: [{ projectName: 'chromium', status: 'flaky', results: [result('timedOut', 'TimeoutError: page.goto: Timeout 45000ms exceeded.\nCall log:\n  - navigating to "https://site/#contact", waiting until "load"'), result('passed')] }] },
  { title: 'wait', file: 'e2e/home.spec.ts', line: 27, tests: [{ projectName: 'mobile', status: 'unexpected', results: [result('timedOut', 'Test timeout of 30000ms exceeded. waiting for getByRole(\'button\')')] }] },
] }] }
const fs = failures(report, '/repo')
check('only failed and flaky tests are kept (6 of 7), with repository paths', fs.length === 6 && fs.every((f) => f.file === 'tests/e2e/home.spec.ts'))
const abs = failures({ config: { rootDir: '/__w/app/app/tests' }, suites: [{ title: 'a.spec.ts', specs: [{ title: 'x', file: 'a.spec.ts', line: 1, tests: [{ projectName: 'api', status: 'unexpected', results: [{ status: 'failed', error: { message: 'boom', stack: 'Error: boom\n    at /__w/app/app/tests/a.spec.ts:6:39' }, stdout: [{ text: 'saved /__w/app/app/reports/x.json' }], stderr: [], attachments: [] }] }] }] }] }, '/__w/app/app')[0]
check('runner paths become repository paths in stack and output', abs.stack.includes('at tests/a.spec.ts:6:39') && abs.output === 'saved reports/x.json')
const v = (title, changed) => guess(fs.find((f) => f.title === title), changed).verdict
check('flaky: failed, then passed on retry', v('retry', []) === 'flaky')
check('environment: a network error, whatever else changed', v('network', ['tests/e2e/home.spec.ts']) === 'environment')
check('environment, not flaky: a connection reset that passed on retry is the network (qavant-pay #99)', v('reset', []) === 'environment' && guess(fs.find((f) => f.title === 'reset'), []).why.includes('passed on retry'))
check('environment, not flaky: a page that did not load in time, even if a retry passed (qavant-tests #3)', v('goto', []) === 'environment' && guess(fs.find((f) => f.title === 'goto'), []).why.includes('did not finish loading'))
const { explainGitError } = await import('../lib/git.mjs')
const refused = "fatal: detected dubious ownership in repository at '/__w/qavant-tests/qavant-tests'"
check('a git that refuses the workspace says how to fix it, in the error itself (qavant-tests #3)', explainGitError(refused).includes('safe.directory') && explainGitError(refused).includes('same step'))
check('any other git error stays as it was', explainGitError('fatal: bad revision') === 'fatal: bad revision')
check('test bug?: an assertion failed and only the test changed', v('assertion', ['tests/e2e/home.spec.ts']) === 'test bug?')
check('real bug?: an assertion failed and only application code changed', v('assertion', ['apps/web/src/Home.tsx']) === 'real bug?')
check('unsure: an assertion failed and both changed', v('assertion', ['tests/e2e/home.spec.ts', 'apps/web/src/Home.tsx']) === 'unsure')
check('unsure: a wait timed out (bug or wrong wait: the evidence does not decide)', v('wait', []) === 'unsure')

const tdir = await mkdtemp(path.join(tmpdir(), 'qqw-triage-'))
await writeFile(path.join(tdir, 'report.json'), JSON.stringify({ config: { rootDir: path.join(tdir, 'tests') }, suites: [{ title: 'x.spec.ts', specs: [
  { title: 'leaks (DASH-01)', file: 'x.spec.ts', line: 1, tests: [{ projectName: 'api', status: 'unexpected', results: [result('failed', `Expected: 200\nReceived: 401 for cookie qp_session=${secrets.cookie}`, { stdout: [{ text: `DATABASE_URL=${secrets.envDb}\n` }] })] }] },
] }] }))
const triaged = spawnSync('node', ['scripts/triage.mjs', '--report', path.join(tdir, 'report.json'), '--out', path.join(tdir, 'out'), '--root', tdir], { encoding: 'utf8', env: { ...process.env, DATABASE_URL: secrets.envDb } })
const written = triaged.status === 0 ? (await readFile(path.join(tdir, 'out/summary.md'), 'utf8')) + (await readFile(path.join(tdir, 'out/prompt-1.md'), 'utf8')) : ''
check('the CLI writes a summary and a prompt, and neither contains the cookie or the database URL', triaged.status === 0 && written.includes('leaks (DASH-01)') && written.includes('Suggest, do not fix') && !written.includes(secrets.cookie) && !written.includes(secrets.envDb))
const nodiff = spawnSync('node', ['scripts/triage.mjs', '--report', path.join(tdir, 'report.json'), '--out', path.join(tdir, 'out2'), '--root', tdir, '--base', 'main'], { encoding: 'utf8' })
check('a diff that cannot be read is said in the summary, not only in the log', nodiff.status === 0 && (await readFile(path.join(tdir, 'out2/summary.md'), 'utf8')).includes('the PR diff could not be read'))
const missing = spawnSync('node', ['scripts/triage.mjs', '--report', path.join(tdir, 'nope.json')], { encoding: 'utf8' })
check('no report (the run never started): says so and does not fail the job a second time', missing.status === 0 && missing.stdout.includes('no report'))

console.log('— init (W7): adopting the workflow in a repository that has never seen it')
const repo = async (files) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'qqw-init-'))
  for (const [file, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true })
    await writeFile(path.join(dir, file), text)
  }
  spawnSync('git', ['-C', dir, 'init', '-q'])
  spawnSync('git', ['-C', dir, 'remote', 'add', 'origin', 'https://github.com/acme/site-tests.git'])
  return dir
}
const init = (dir, ...a) => node('scripts/init.mjs', '--root', dir, ...a)
const cfgOf = async (dir) => JSON.parse(await readFile(path.join(dir, 'qa-workflow.config.json'), 'utf8'))

// a Playwright-only repository against a live site (like qavant-tests)
const site = await repo({
  'package.json': JSON.stringify({ name: 'site-tests', devDependencies: { '@playwright/test': '1.60.0', typescript: '5' } }),
  'tsconfig.json': '{}',
  'playwright.config.ts': "export default { testDir: './tests' }\n",
  'tests/home.spec.ts': "test('home loads', async ({ page }) => { await page.goto('/'); await expect(page).toHaveTitle(/x/) })\n",
})
const dry = init(site)
check('without --write: shows the plan and writes nothing', dry.status === 0 && dry.stdout.includes('Nothing written') && !existsSync(path.join(site, 'qa-workflow.config.json')))
const wrote = init(site, '--write')
const siteCfg = wrote.status === 0 ? await cfgOf(site) : {}
check('a Playwright-only repository: one e2e layer in tests/, repository from the git remote, no logic layer', wrote.status === 0 &&
  JSON.stringify(siteCfg.layers) === JSON.stringify({ e2e: { runner: 'playwright', paths: ['tests'], command: 'npx playwright test' } }) &&
  siteCfg.project.repository === 'acme/site-tests' && siteCfg.logicPaths.length === 0)
const caller = existsSync(path.join(site, '.github/workflows/qa-workflow.yml')) ? await readFile(path.join(site, '.github/workflows/qa-workflow.yml'), 'utf8') : ''
check('its CI calls ai-rules, guardrails and the QA gate, and no mutation job (nothing to mutate)', ['ai-rules.yml@v1', 'guardrails.yml@v1', 'qa-gate.yml@v1'].every((w) => caller.includes(w)) && !caller.includes('mutation.yml'))
check('the written config is valid and AGENTS.md matches it (no lessons yet is fine)',
  node('scripts/validate-config.mjs', path.join(site, 'qa-workflow.config.json'), '--root', site).status === 0 &&
  node('scripts/render-agents.mjs', 'qa-workflow.config.json', '--root', site, '--check').status === 0 &&
  (await readFile(path.join(site, 'AGENTS.md'), 'utf8')).includes('No lessons yet'))
await writeFile(path.join(site, 'CLAUDE.md'), 'my own notes\n')
init(site, '--write')
check('a second run never overwrites a file the project already has', (await readFile(path.join(site, 'CLAUDE.md'), 'utf8')) === 'my own notes\n')

// a monorepo with unit tests and Playwright projects (like Qavant Pay)
const mono = await repo({
  'package.json': JSON.stringify({ name: 'bank', devDependencies: { '@playwright/test': '1.60.0', vitest: '5', typescript: '6' } }),
  'tsconfig.json': '{}',
  'playwright.config.ts': "export default { testDir: './tests', projects: [{ name: 'api', testDir: './tests/api' }, { name: 'web', testDir: './tests/e2e' }] }\n",
  'tests/api/a.spec.ts': "test('a (TRF-01)', async () => {})\n",
  'tests/e2e/b.spec.ts': "test('b (TRF-01)', async () => {})\n",
  'tests/unit/c.test.ts': "it('c (TRF-01)', () => {})\n",
  'packages/core/src/money.ts': 'export const cents = 1\n',
  'docs/requirements.md': '| TRF-01 | transfer |\n| AUTH-02 | lockout |\n',
})
const monoRun = init(mono, '--write')
const monoCfg = monoRun.status === 0 ? await cfgOf(mono) : { layers: {} }
check('a monorepo: api and e2e from the Playwright projects, unit from Vitest, logic in packages/*/src',
  monoCfg.layers.api?.paths?.[0] === 'tests/api' && monoCfg.layers.e2e?.paths?.[0] === 'tests/e2e' && monoCfg.layers.unit?.runner === 'vitest' &&
  JSON.stringify(monoCfg.logicPaths) === JSON.stringify(['packages/core/src']))
check('the ID pattern is built from the IDs the project already writes', monoCfg.requirements?.idPattern === '^(AUTH|TRF)-\\d{2}$')
check('a logic layer gets the mutation job', (await readFile(path.join(mono, '.github/workflows/qa-workflow.yml'), 'utf8').catch(() => '')).includes('mutation.yml@v1'))

if (failed) {
  console.error(`\n${failed} check(s) failed`)
  process.exit(1)
}
console.log('\nself-check passed')
