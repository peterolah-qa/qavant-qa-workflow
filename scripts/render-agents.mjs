#!/usr/bin/env node
// Renders the project's AGENTS.md from qa-workflow.config.json and the lessons file.
//   node scripts/render-agents.mjs <config> [--lessons <file>] [--out <file>] [--root <dir>] [--check]
// --check writes nothing and fails when the file on disk differs from what the config and lessons produce,
// so rules can never silently go stale: change the config or a lesson, and CI asks for a re-render.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseLessons } from './lessons.mjs'
import { WHY } from '../guardrails/rules.mjs'

const args = process.argv.slice(2)
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const configFile = args[0]
if (!configFile || configFile.startsWith('--')) {
  console.error('usage: render-agents.mjs <config> [--lessons <file>] [--out <file>] [--root <dir>] [--check]')
  process.exit(2)
}
const root = opt('--root') ?? '.'
const config = JSON.parse(await readFile(path.resolve(root, configFile), 'utf8'))
const lessonsFile = opt('--lessons') ?? config.ai?.lessonsFile ?? '.ai/lessons.md'
const outFile = opt('--out') ?? config.ai?.agentsFile ?? 'AGENTS.md'
const check = args.includes('--check')

const here = path.dirname(fileURLToPath(import.meta.url))
const template = await readFile(path.join(here, '../templates/AGENTS.md.tmpl'), 'utf8')

let lessonsMd
try {
  lessonsMd = await readFile(path.resolve(root, lessonsFile), 'utf8')
} catch {
  console.error(`✘ ${lessonsFile} not found – start from templates/lessons.md`)
  process.exit(1)
}
const { lessons, problems } = parseLessons(lessonsMd)
if (problems.length) {
  console.error(`✘ ${lessonsFile}: ${problems.length} problem(s)`)
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}

const cell = (s = '') => String(s).replaceAll('|', '\\|').replaceAll('\n', ' ')
const layersTable = Object.entries(config.layers)
  .map(([name, l]) => `| ${name} | ${l.paths.map((p) => `\`${p}\``).join(', ')} | \`${cell(l.command)}\` | ${cell(l.notes)} |`)
  .join('\n')
const fixturesTable = (config.fixtures ?? []).length
  ? config.fixtures.map((f) => `| \`${f.name}\` | ${f.kind} | \`${f.path}\` | ${cell(f.use)} |`).join('\n')
  : '| – | – | – | No fixtures listed yet: add them to the config before generating tests. |'
const lessonsBlock = lessons.length
  ? lessons.map((l) => `### ${l.id} · ${l.title}\n\n${l.body}`).join('\n\n')
  : 'No lessons yet. The first review correction that the AI could repeat becomes L-001: a Do/Don\'t pair in the lessons file, in a PR labelled `ai-lesson`.'

const values = {
  configFile,
  lessonsFile,
  name: config.project.name,
  domain: config.project.domain ?? '(no description in the config)',
  layersTable,
  fixturesTable,
  idPattern: config.requirements.idPattern,
  traceDir: config.trace.dir,
  logicPaths: (config.logicPaths ?? []).map((p) => `\`${p}\``).join(', ') || 'none listed',
  lessons: lessonsBlock,
  guardrails: Object.entries(WHY).map(([rule, why]) => `- \`${rule}\`: ${why}`).join('\n'),
}
const rendered = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
  if (!(key in values)) throw new Error(`template uses {{${key}}}, which the renderer does not know`)
  return values[key]
})

const target = path.resolve(root, outFile)
if (check) {
  const current = await readFile(target, 'utf8').catch(() => null)
  if (current !== rendered) {
    console.error(`✘ ${outFile} is ${current === null ? 'missing' : 'out of date'}. Run:`)
    console.error(`  node <qavant-qa-workflow>/scripts/render-agents.mjs ${configFile}`)
    process.exit(1)
  }
  console.log(`✔ ${outFile} is up to date (${lessons.length} lesson(s))`)
} else {
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, rendered)
  console.log(`✔ wrote ${outFile} (${lessons.length} lesson(s))`)
}
