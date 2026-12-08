#!/usr/bin/env node
// The repo's own test: the example config must pass, and every config in examples/invalid must FAIL.
// A validator that accepts everything would pass the first half; the second half is the control run (journal R.3).
import { readdir } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'

const run = (file) => spawnSync(process.execPath, ['scripts/validate-config.mjs', file, '--skip-paths'], { encoding: 'utf8' })
let failed = 0

const ok = run('examples/qavant-pay.config.json')
process.stdout.write(ok.stdout + ok.stderr)
if (ok.status !== 0) failed++

for (const f of await readdir('examples/invalid')) {
  const r = run(`examples/invalid/${f}`)
  const caught = r.status === 1
  console.log(`${caught ? '✔ rejected' : '✘ ACCEPTED'} examples/invalid/${f}${caught ? `: ${r.stderr.split('\n')[1]?.trim()}` : ''}`)
  if (!caught) failed++
}

if (failed) {
  console.error(`\n${failed} check(s) failed`)
  process.exit(1)
}
console.log('\nself-check passed')
