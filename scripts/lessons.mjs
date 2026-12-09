#!/usr/bin/env node
// Do/Don't pairs learned in review – the only hand-written part of the AI rules.
// Format (one per lesson, see templates/lessons.md):
//
//   ## L-001 · Short title
//   **Source:** owner/repo#123 (journal 2.4)
//   **Why:** one or two sentences: what went wrong and why
//   **Don't**
//   ```ts
//   …
//   ```
//   **Do**
//   ```ts
//   …
//   ```
//
//   node scripts/lessons.mjs <lessons.md>     validates and lists the lessons, exit 1 on a problem
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const fence = (label) => new RegExp(`\\*\\*${label}\\*\\*\\s*\\n(\`\`\`[a-z]*\\n[\\s\\S]*?\\n\`\`\`)`)

/** Parses lessons; returns { lessons, problems }. Problems name the lesson and what is missing. */
export function parseLessons(markdown) {
  const problems = []
  const lessons = []
  const parts = markdown.split(/^## /m).slice(1)
  for (const part of parts) {
    const header = part.split('\n', 1)[0].trim()
    const m = /^(L-\d{3}) · (.+)$/.exec(header)
    if (!m) {
      problems.push(`"## ${header}": heading must be "## L-NNN · Title"`)
      continue
    }
    const [, id, title] = m
    const source = /^\*\*Source:\*\*\s*(.+)$/m.exec(part)?.[1]?.trim()
    const why = /^\*\*Why:\*\*\s*(.+)$/m.exec(part)?.[1]?.trim()
    const dont = fence("Don't").exec(part)?.[1]
    const doIt = fence('Do').exec(part)?.[1]
    const missing = [!source && 'Source', !why && 'Why', !dont && "Don't code block", !doIt && 'Do code block'].filter(Boolean)
    if (missing.length) problems.push(`${id}: missing ${missing.join(', ')}`)
    if (dont && doIt && dont === doIt) problems.push(`${id}: Do and Don't are the same code`)
    if (lessons.some((l) => l.id === id)) problems.push(`${id}: duplicate id`)
    lessons.push({ id, title, source, why, dont, do: doIt, body: part.slice(header.length).trim() })
  }
  // no lessons yet is fine: a new project starts with none, and inventing one would be a fake rule (W7)
  return { lessons, problems }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2]
  if (!file) {
    console.error('usage: lessons.mjs <lessons.md>')
    process.exit(2)
  }
  const { lessons, problems } = parseLessons(await readFile(file, 'utf8'))
  if (problems.length) {
    console.error(`✘ ${file}: ${problems.length} problem(s)`)
    for (const p of problems) console.error(`  - ${p}`)
    process.exit(1)
  }
  console.log(`✔ ${file}: ${lessons.length} lesson(s)`)
  for (const l of lessons) console.log(`  ${l.id} · ${l.title}`)
}
