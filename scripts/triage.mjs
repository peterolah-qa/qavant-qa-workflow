#!/usr/bin/env node
// Failure triage (W6): when a Playwright run fails in CI, turn its report into evidence a person can judge in a
// minute – masked, with a first guess – and a ready prompt for a model (prompts/triage.md). It never fails the
// job itself: the tests already did.
//
//   node triage.mjs --report <playwright.json> [--base <sha>] [--root .] [--out triage]
//
// Writes <out>/summary.md (also to $GITHUB_STEP_SUMMARY in Actions) and <out>/prompt-<n>.md per failure.
// Everything taken from the run is masked first (lib/mask.mjs): cookies, bearer tokens, URL passwords,
// provider tokens, long random strings, and the value of every secret-looking environment variable.
import { existsSync } from 'node:fs'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { changedFiles, mergeBase } from '../lib/git.mjs'
import { masker } from '../lib/mask.mjs'
import { evidence, failures, guess } from '../lib/triage.mjs'

const args = process.argv.slice(2)
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback)
const root = path.resolve(flag('--root', '.'))
const reportFile = flag('--report')
const out = path.resolve(root, flag('--out', 'triage'))
const base = flag('--base')
if (!reportFile) {
  console.error('usage: triage.mjs --report <playwright.json> [--base <sha>] [--root .] [--out triage]')
  process.exit(2)
}
const reportPath = path.resolve(root, reportFile)
if (!existsSync(reportPath)) {
  console.log(`triage: no report at ${reportFile} (did the run start at all?), nothing to triage`)
  process.exit(0)
}

const mask = masker(process.env)
const report = JSON.parse(await readFile(reportPath, 'utf8'))
const failed = failures(report, root)
let changed = []
let diffNote = base ? null : 'no PR base given, so the guesses do not know what changed'
if (base) {
  try {
    changed = changedFiles(root, mergeBase(root, base)).map((f) => f.path)
  } catch (e) {
    // said in the summary, not only in the log: without the diff the guesses are weaker, and the reader must know
    diffNote = `the PR diff could not be read (${e.message.split('\n')[0]}), so the guesses do not know what changed. In a container job: git config --global --add safe.directory "$GITHUB_WORKSPACE"`
  }
}

const guesses = failed.map((f) => guess(f, changed))
const count = (v) => guesses.filter((g) => g.verdict === v).length
const kinds = ['real bug?', 'test bug?', 'flaky', 'environment', 'unsure'].filter(count).map((v) => `${count(v)} ${v}`)
const stats = report.stats ?? {}
const lines = [
  `## Triage · ${failed.length} failing test(s)`,
  '',
  failed.length
    ? `First guesses: ${kinds.join(', ')}. They come from patterns in the evidence, not from a model: read the evidence, then decide.`
    : `Nothing failed in this report (${stats.expected ?? 0} passed, ${stats.skipped ?? 0} skipped).`,
  '',
  'Masked: cookies, tokens, URL passwords, long random strings and secret environment values. The raw report and traces are in the job artifact.',
  '',
  ...(diffNote ? [`> **Note:** ${mask(diffNote)}`, ''] : []),
  ...failed.flatMap((f, i) => [evidence(f, guesses[i], mask, changed), '']),
]
const summary = lines.join('\n')

// a final guard: what goes out must already be fully masked (masking twice changes nothing)
if (mask(summary) !== summary) throw new Error('triage: the summary is not stable under masking; refusing to write it')

await mkdir(out, { recursive: true })
await writeFile(path.join(out, 'summary.md'), summary + '\n')
const here = path.dirname(fileURLToPath(import.meta.url))
const prompt = await readFile(path.join(here, '../prompts/triage.md'), 'utf8')
for (const [i, f] of failed.entries()) {
  const body = [
    prompt.trim(),
    '',
    '---',
    '',
    '## Evidence (masked)',
    '',
    evidence(f, guesses[i], mask, changed),
    '',
    `Files changed in this PR: ${changed.length ? changed.map((c) => `\`${c}\``).join(', ') : 'unknown'}`,
    '',
    'Read `AGENTS.md` of the repository before answering.',
  ].join('\n')
  await writeFile(path.join(out, `prompt-${i + 1}.md`), body + '\n')
}
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary.slice(0, 900_000) + '\n')
console.log(summary)
console.log(`\ntriage: written to ${path.relative(root, out) || '.'}/ (summary.md, ${failed.length} prompt file(s))`)
