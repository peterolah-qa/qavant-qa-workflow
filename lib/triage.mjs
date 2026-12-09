import { relative } from 'node:path'

// The pure part of failure triage (W6): read a Playwright JSON report, keep what a person (or a model) needs
// to judge a failure, mask it, and make a first guess. Nothing here talks to a network.

const tail = (lines, n) => (lines.length > n ? ['…', ...lines.slice(-n)] : lines)
const head = (lines, n) => (lines.length > n ? [...lines.slice(0, n), '…'] : lines)

/** Every test that failed (also when a retry passed) with its attempts, from a Playwright JSON report. */
export function failures(report, root = null) {
  const out = []
  // spec.file is relative to the config's rootDir (the testDir); make it relative to the repository,
  // so it can be compared with the files a PR changed
  const rootDir = report.config?.rootDir
  const repoPath = (file) => (root && rootDir ? relative(root, `${rootDir}/${file}`) : file)
  // absolute paths of the runner (/__w/app/app/tests/…) say nothing and differ per machine
  const local = (text) => (root ? String(text ?? '').split(`${root}/`).join('') : String(text ?? ''))
  const walk = (suite, path) => {
    const here = suite.title && !/\.[cm]?[jt]sx?$/.test(suite.title) ? [...path, suite.title] : path
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        if (t.status !== 'unexpected' && t.status !== 'flaky') continue
        const results = t.results ?? []
        const failedRun = results.find((r) => r.status !== 'passed' && r.status !== 'skipped') ?? results[0] ?? {}
        const error = failedRun.error ?? failedRun.errors?.[0] ?? {}
        out.push({
          title: [...here, spec.title].join(' › '),
          project: t.projectName,
          file: repoPath(spec.file),
          line: spec.line,
          outcome: t.status, // unexpected = failed every attempt, flaky = failed, then passed on retry
          attempts: results.map((r) => r.status),
          message: local(error.message),
          stack: local(error.stack),
          location: error.location ? `${root ? relative(root, error.location.file) : error.location.file}:${error.location.line}` : null,
          output: local([...(failedRun.stdout ?? []), ...(failedRun.stderr ?? [])].map((o) => o.text ?? '').join('')),
          attachments: (failedRun.attachments ?? []).map((a) => a.name),
        })
      }
    }
    for (const child of suite.suites ?? []) walk(child, here)
  }
  for (const suite of report.suites ?? []) walk(suite, [])
  return out
}

const ENVIRONMENT = /page\.goto: Timeout \d+ms exceeded|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|socket hang up|net::ERR_[A-Z_]+|\b(?:502|503|504)\b(?: Bad Gateway| Service Unavailable| Gateway Timeout)?|getaddrinfo|certificate|deploy (?:did not|never)|browserType\.launch/i
const TIMEOUT = /Timeout \d+ms exceeded|Test timeout of \d+ms exceeded|waiting for (?:locator|getBy)/i
const ASSERTION = /expect\(.*?\)\.(?:not\.)?to[A-Z]\w*|Expected[:\s]|Received[:\s]/

/**
 * A first guess from the evidence alone. Deliberately modest: it says which kind of evidence it saw,
 * and "unsure" when the evidence does not decide. A human (or the triage prompt) gives the verdict.
 */
export function guess(f, changed = []) {
  const text = `${f.message}\n${f.stack}\n${f.output}`
  const testChanged = changed.includes(f.file)
  const appChanged = changed.some((c) => !c.startsWith('tests/') && !c.startsWith('docs/') && !c.endsWith('.md'))
  // the evidence of WHY comes before the fact THAT it passed on retry: a connection reset that a retry
  // survived is the network, not a flaky test (found on the first real run, qavant-pay #99)
  if (ENVIRONMENT.test(text)) {
    const retried = f.outcome === 'flaky' ? `; it passed on retry (${f.attempts.join(' → ')})` : ''
    const what = text.match(ENVIRONMENT)[0]
    const slow = /^page\.goto/.test(what) ? ' (the site did not finish loading in time: the network, or the site itself is slow)' : ''
    return { verdict: 'environment', why: `network or deploy error in the evidence: ${what}${slow}${retried}` }
  }
  if (f.outcome === 'flaky') return { verdict: 'flaky', why: `failed, then passed on retry (${f.attempts.join(' → ')}): the same code gave two answers` }
  if (ASSERTION.test(text)) {
    if (testChanged && !appChanged) return { verdict: 'test bug?', why: 'an assertion failed and only the test changed in this PR' }
    if (appChanged && !testChanged) return { verdict: 'real bug?', why: 'an assertion failed and only application code changed in this PR' }
    return { verdict: 'unsure', why: 'an assertion failed; compare Expected and Received with the diff' }
  }
  if (TIMEOUT.test(text)) return { verdict: 'unsure', why: 'a wait timed out: either the element never appeared (bug) or the test waits for the wrong thing' }
  return { verdict: 'unsure', why: 'no pattern in the evidence decides it' }
}

/** Markdown for one failure; everything that came from the run goes through `mask`. */
export function evidence(f, g, mask, changed = []) {
  const msg = head(mask(f.message).trim().split('\n'), 40)
  const stack = head(mask(f.stack).split('\n').filter((l) => /^\s*at /.test(l) && !/node_modules/.test(l)), 8)
  const out = tail(mask(f.output).trim().split('\n').filter(Boolean), 15)
  return [
    `### ${mask(f.title)} · ${f.project}`,
    '',
    `- **First guess:** ${g.verdict}: ${g.why}`,
    `- **Where:** \`${f.file}:${f.line}\`${f.location && f.location !== `${f.file}:${f.line}` ? `, failed at \`${mask(f.location)}\`` : ''}`,
    `- **Attempts:** ${f.attempts.join(' → ') || 'none'}`,
    ...(changed.length ? [`- **Changed in this PR:** ${changed.length} file(s)${changed.includes(f.file) ? ', including this test' : ''}`] : []),
    ...(f.attachments.length ? [`- **In the report artifact:** ${f.attachments.join(', ')}`] : []),
    '',
    '```text',
    ...msg,
    ...(stack.length ? ['', ...stack] : []),
    ...(out.length ? ['', '--- output ---', ...out] : []),
    '```',
  ].join('\n')
}
