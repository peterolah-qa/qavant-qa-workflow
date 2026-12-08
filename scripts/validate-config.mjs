#!/usr/bin/env node
// Validates a project's qa-workflow.config.json: first the schema, then the facts the schema cannot know.
//   node scripts/validate-config.mjs <config> [--root <project dir>] [--skip-paths]
// --skip-paths only checks the shape (used for the example in this repo, whose paths live in another repo).
// Exit code 1 on any problem, with one line per problem – so a CI log says exactly what to fix.
import { readFile, access } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Ajv2020 from 'ajv/dist/2020.js'

const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--root')
const root = args.includes('--root') ? args[args.indexOf('--root') + 1] : process.cwd()
const skipPaths = args.includes('--skip-paths')
if (!file) {
  console.error('usage: validate-config.mjs <config> [--root <dir>] [--skip-paths]')
  process.exit(2)
}

const here = path.dirname(fileURLToPath(import.meta.url))
const schema = JSON.parse(await readFile(path.join(here, '../schema/qa-workflow.config.schema.json'), 'utf8'))

let config
try {
  config = JSON.parse(await readFile(file, 'utf8'))
} catch (e) {
  console.error(`✘ ${file}: ${e.code === 'ENOENT' ? 'file not found' : `not valid JSON (${e.message})`}`)
  process.exit(1)
}

const problems = []
const validate = new Ajv2020({ allErrors: true, strict: true }).compile(schema)
if (!validate(config)) {
  for (const e of validate.errors) problems.push(`schema ${e.instancePath || '/'} ${e.message}${e.params?.additionalProperty ? ` (${e.params.additionalProperty})` : ''}`)
}

if (config?.requirements?.idPattern) {
  try {
    new RegExp(config.requirements.idPattern)
  } catch (e) {
    problems.push(`requirements.idPattern is not a valid regular expression (${e.message})`)
  }
}

if (!skipPaths && problems.length === 0) {
  const exists = async (p) => access(path.resolve(root, p)).then(() => true, () => false)
  const mustExist = [
    ...Object.entries(config.layers).flatMap(([layer, l]) => l.paths.map((p) => [`layers.${layer}.paths`, p])),
    ...(config.logicPaths ?? []).map((p) => ['logicPaths', p]),
    ...(config.fixtures ?? []).map((f) => [`fixtures.${f.name}`, f.path]),
    ...(config.requirements.sources ?? []).map((p) => ['requirements.sources', p]),
  ]
  for (const [where, p] of mustExist) if (!(await exists(p))) problems.push(`${where}: ${p} does not exist`)
}

if (problems.length) {
  console.error(`✘ ${file}: ${problems.length} problem(s)`)
  for (const p of problems) console.error(`  - ${p}`)
  process.exit(1)
}
console.log(`✔ ${file}: valid${skipPaths ? ' (shape only)' : ', every path exists'}`)
