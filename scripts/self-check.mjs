#!/usr/bin/env node
// The repo's own test. Every check has a control: something that MUST be rejected, so a tool that
// accepted everything would fail here (journal R.3 in Qavant Pay: a lab that cannot fail proves nothing).
import { readdir, readFile, writeFile, mkdtemp, cp } from 'node:fs/promises'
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

if (failed) {
  console.error(`\n${failed} check(s) failed`)
  process.exit(1)
}
console.log('\nself-check passed')
