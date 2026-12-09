#!/usr/bin/env node
// Adopt the workflow in an existing repository (W7): read what is there, propose a config, write the files.
//
//   node init.mjs [--root .] [--write] [--force] [--name "Project"] [--repository owner/repo]
//
// Without --write it only shows what it found and what it would write. It never overwrites a file unless --force.
// It does not edit the project's own CI: burn-in and triage go into the job that already runs the tests, and
// only the project knows how to reach its app, so the snippet is printed instead.
import { existsSync, readdirSync, statSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { git } from '../lib/git.mjs'

const args = process.argv.slice(2)
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const root = path.resolve(flag('--root', '.'))
const write = args.includes('--write')
const force = args.includes('--force')
const here = path.dirname(fileURLToPath(import.meta.url))
const exists = (p) => existsSync(path.join(root, p))
const read = async (p) => (exists(p) ? readFile(path.join(root, p), 'utf8') : null)
const TEST_FILE = /\.(spec|test)\.[cm]?[jt]sx?$/
const hasTests = (dir, pattern = TEST_FILE) => {
  if (!exists(dir) || !statSync(path.join(root, dir)).isDirectory()) return false
  const walk = (d) => readdirSync(path.join(root, d), { withFileTypes: true }).some((e) =>
    e.isDirectory() ? !['node_modules', 'dist', 'build'].includes(e.name) && walk(`${d}/${e.name}`) : pattern.test(e.name))
  return walk(dir)
}
const norm = (p) => p.replace(/^\.\//, '').replace(/\/$/, '')

// — what the repository is
const pkg = JSON.parse((await read('package.json')) ?? '{}')
const deps = { ...pkg.dependencies, ...pkg.devDependencies }
const language = exists('tsconfig.json') || deps.typescript ? 'typescript' : 'javascript'
const e2e = deps['@playwright/test'] ? 'playwright' : 'none'
const unit = deps.vitest ? 'vitest' : deps.jest ? 'jest' : null
const packageManager = exists('pnpm-lock.yaml') ? 'pnpm' : exists('yarn.lock') ? 'yarn' : 'npm'
const remote = git(root, 'remote', 'get-url', 'origin').out.trim()
const repository = flag('--repository') ?? remote.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/)?.[1] ?? 'owner/repo'
const name = flag('--name') ?? pkg.name ?? path.basename(root)

// — layers: Playwright test dirs from its config (the deepest ones), unit dirs from where unit tests live
const layers = {}
if (e2e === 'playwright') {
  const configFile = ['playwright.config.ts', 'playwright.config.js', 'playwright.config.mjs'].find(exists)
  const text = (configFile && (await read(configFile))) ?? ''
  const dirs = [...new Set([...text.matchAll(/testDir:\s*['"`]([^'"`]+)['"`]/g)].map((m) => norm(m[1])))]
  const found = dirs.length ? dirs : ['tests']
  const deepest = found.filter((d) => !found.some((o) => o !== d && o.startsWith(`${d}/`)))
  for (const dir of deepest) {
    const layer = /api/i.test(path.basename(dir)) ? 'api' : deepest.length === 1 ? 'e2e' : path.basename(dir)
    layers[layer] = { runner: 'playwright', paths: [dir], command: `npx playwright test ${deepest.length > 1 ? dir : ''}`.trim() }
  }
}
if (unit) {
  const UNIT = /\.test\.[cm]?[jt]sx?$/
  for (const [layer, dir] of [['unit', 'tests/unit'], ['integration', 'tests/integration'], ['unit', 'test'], ['unit', 'src']]) {
    if (!layers[layer] && hasTests(dir, UNIT)) layers[layer] = { runner: unit, paths: [dir], command: unit === 'vitest' ? `npx vitest run ${dir}` : `npx jest ${dir}` }
  }
}
const logicPaths = unit
  ? [...(exists('packages') ? readdirSync(path.join(root, 'packages')).map((p) => `packages/${p}/src`).filter(exists) : []), ...(exists('src') ? ['src'] : [])]
  : []

// — requirements: reuse the IDs the project already writes, or start a file
const requirementsFile = 'docs/requirements.md'
const existing = await read(requirementsFile)
const prefixes = [...new Set([...(existing ?? '').matchAll(/\b([A-Z][A-Z0-9]{1,5})-\d{2}\b/g)].map((m) => m[1]))].sort()
const idPattern = prefixes.length ? `^(${prefixes.join('|')})-\\d{2}$` : '^[A-Z][A-Z0-9]{1,5}-\\d{2}$'

const config = {
  $schema: 'https://raw.githubusercontent.com/peterolah-qa/qavant-qa-workflow/v1/schema/qa-workflow.config.schema.json',
  schemaVersion: 1,
  project: { name, repository },
  stack: { language, e2e, ...(unit ? { unit } : {}), packageManager },
  layers,
  logicPaths,
  fixtures: [],
  requirements: { idPattern, sources: [requirementsFile] },
  trace: { dir: 'docs/qa-trace' },
  ai: { agentsFile: 'AGENTS.md', lessonsFile: '.ai/lessons.md' },
}

// — the files
const template = (f) => readFile(path.join(here, '../templates', f), 'utf8')
const files = {
  'qa-workflow.config.json': JSON.stringify(config, null, 2) + '\n',
  '.ai/lessons.md': (await template('lessons.md')).replace('{project}', name).split('\n## L-001')[0].trimEnd() + '\n',
  'CLAUDE.md': '@AGENTS.md\n',
  [requirementsFile]: `# Requirements · ${name}\n\nEvery test a PR adds names the ID it proves in its title, e.g. \`… (HOME-01)\`; the QA gate checks it.\nIDs match \`${idPattern}\`.\n\n| ID | Requirement | Status |\n| --- | --- | --- |\n`,
  'docs/qa-trace/README.md': `# QA traces\n\nOne file per feature, from the [template](https://github.com/peterolah-qa/qavant-qa-workflow/blob/v1/templates/qa-trace.md): what the AI proposed, what a human kept or rejected and why, each test and how it was seen failing. The QA gate requires a trace for every requirement ID a new test names.\n`,
  '.github/pull_request_template.md': (await template('pull_request_template.md')).split('\n').slice(1).join('\n'),
  '.github/workflows/qa-workflow.yml': [
    '# Gates from peterolah-qa/qavant-qa-workflow (written by init.mjs). They run on every PR event, also when a label changes.',
    'name: QA workflow',
    'on:',
    '  pull_request:',
    '    types: [opened, synchronize, reopened, labeled, unlabeled]',
    'permissions:',
    '  contents: read',
    '  pull-requests: read',
    'concurrency:',
    '  group: qa-workflow-${{ github.event.pull_request.number }}',
    '  cancel-in-progress: true',
    'jobs:',
    '  ai-rules:',
    '    name: AI rules',
    '    uses: peterolah-qa/qavant-qa-workflow/.github/workflows/ai-rules.yml@v1',
    '  guardrails:',
    '    name: Guardrails',
    '    uses: peterolah-qa/qavant-qa-workflow/.github/workflows/guardrails.yml@v1',
    '  qa-gate:',
    '    name: QA gate',
    '    uses: peterolah-qa/qavant-qa-workflow/.github/workflows/qa-gate.yml@v1',
    ...(logicPaths.length ? ['  mutation:', '    name: Mutation', '    uses: peterolah-qa/qavant-qa-workflow/.github/workflows/mutation.yml@v1'] : []),
    '',
  ].join('\n'),
}

console.log(`init: ${name} (${repository})`)
console.log(`  stack: ${language}, e2e ${e2e}${unit ? `, unit ${unit}` : ''}, ${packageManager}`)
for (const [layer, l] of Object.entries(layers)) console.log(`  layer ${layer}: ${l.runner} in ${l.paths.join(', ')}`)
if (!Object.keys(layers).length) console.log('  no test layer found: add one to the config by hand')
console.log(`  logic (mutation): ${logicPaths.length ? logicPaths.join(', ') : 'none, so no mutation job'}`)
console.log(`  requirement IDs: ${idPattern}${prefixes.length ? ` (from ${requirementsFile})` : ' (generic: narrow it to your prefixes)'}`)
console.log('')
const planned = []
for (const [file, content] of Object.entries(files)) {
  const there = exists(file)
  const action = there && !force ? 'keep (exists)' : there ? 'overwrite (--force)' : 'create'
  planned.push({ file, content, write: action !== 'keep (exists)' })
  console.log(`  ${action.padEnd(19)} ${file}`)
}
console.log('  render              AGENTS.md (from the config and the lessons)')
if (!write) {
  console.log('\nNothing written. Run again with --write.')
  process.exit(0)
}
for (const p of planned.filter((p) => p.write)) {
  await mkdir(path.dirname(path.join(root, p.file)), { recursive: true })
  await writeFile(path.join(root, p.file), p.content)
}
const run = (script, ...a) => spawnSync('node', [path.join(here, script), ...a], { cwd: root, encoding: 'utf8' })
const steps = [
  ['validate-config.mjs', 'qa-workflow.config.json', '--root', root],
  ['render-agents.mjs', 'qa-workflow.config.json', '--root', root],
]
for (const [script, ...a] of steps) {
  const r = run(script, ...a)
  process.stdout.write(r.stdout + r.stderr)
  if (r.status !== 0) process.exit(1)
}

// — where the project stands today: findings to fix, debt to know about
console.log('\nadoption report')
const lint = run('lint-tests.mjs', 'qa-workflow.config.json', '--root', root)
console.log(`  test lint: ${(lint.stdout + lint.stderr).trim().split('\n').at(-1)}`)
const commits = git(root, 'rev-list', '--count', 'HEAD').out.trim()
console.log(`  secret scan: run \`gitleaks git . --redact\` locally before the first PR (${commits} commits of history)`)
console.log(`
next steps
  1. Review qa-workflow.config.json: layer commands, the ID pattern, and the fixtures the AI should use.
  2. Fix the test lint findings (or disable one line with a reason) before the first PR: CI runs the same check.
  3. Add burn-in and triage to the job that already runs Playwright (it knows how to reach the app):
       - uses: actions/checkout@v5 with fetch-depth: 0, then check out peterolah-qa/qavant-qa-workflow@v1 into .qa-workflow
       - run: node .qa-workflow/scripts/burn-in.mjs qa-workflow.config.json --base \${{ github.event.pull_request.base.sha }}   (on pull_request)
       - run: node .qa-workflow/scripts/triage.mjs --report <playwright json report> --base …   (if: failure())
     In a container job: git config --global --add safe.directory "$GITHUB_WORKSPACE"
  4. After the first green PR: make the new checks required on the default branch.`)
