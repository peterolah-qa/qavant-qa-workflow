// The pure part of fault injection (W4): no files touched, no processes started, so the self-check can test it.

/** L-005: a fault that is not injected proves nothing. */
export function inject(text, find, replace) {
  const count = text.split(find).length - 1
  if (count !== 1) return { ok: false, reason: `"find" occurs ${count}× (must be exactly once): the fault would not be injected` }
  const after = text.replace(find, () => replace)
  if (after === text) return { ok: false, reason: '"replace" equals "find": nothing would change' }
  return { ok: true, text: after }
}

export const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The tests whose full title contains `title`, with their outcome, from a Playwright or Vitest JSON report. */
export function outcomes(runner, report, title) {
  const out = []
  if (runner === 'playwright') {
    const walk = (suite, path) => {
      const here = suite.title && !/\.[cm]?[jt]sx?$/.test(suite.title) ? [...path, suite.title] : path
      for (const spec of suite.specs ?? []) {
        const full = [...here, spec.title].join(' › ')
        if (!full.includes(title)) continue
        for (const t of spec.tests ?? []) {
          const statuses = (t.results ?? []).map((r) => r.status)
          if (statuses.length === 0 || statuses.every((s) => s === 'skipped')) continue
          out.push({ title: `[${t.projectName}] ${full}`, failed: statuses.some((s) => s === 'failed' || s === 'timedOut' || s === 'interrupted') })
        }
      }
      for (const child of suite.suites ?? []) walk(child, here)
    }
    for (const suite of report.suites ?? []) walk(suite, [])
  } else if (runner === 'vitest' || runner === 'jest') {
    for (const file of report.testResults ?? []) {
      for (const a of file.assertionResults ?? []) {
        if (!a.fullName?.includes(title) || a.status === 'skipped' || a.status === 'pending' || a.status === 'todo') continue
        out.push({ title: a.fullName, failed: a.status === 'failed' })
      }
    }
  } else throw new Error(`fault injection supports playwright, vitest and jest, not "${runner}"`)
  return out
}

/**
 * KILLED   the named test ran and failed with the fault in, and passed without it
 * SURVIVED the named test ran and passed with the fault in
 * INVALID  the named test did not run with the fault in (L-006: a build broken by the fault is not a kill)
 * BASELINE the named test does not pass without the fault, so its failure would prove nothing
 */
export function verdict(baseline, injected) {
  if (baseline.length === 0) return { verdict: 'BASELINE', why: 'the named test did not run without the fault: its title matches no test' }
  if (baseline.some((t) => t.failed)) return { verdict: 'BASELINE', why: `the named test fails even without the fault: ${baseline.filter((t) => t.failed).map((t) => t.title).join('; ')}` }
  if (injected.length === 0) return { verdict: 'INVALID', why: 'the named test did not run with the fault in (did the build break?), so nothing was proven' }
  const failed = injected.filter((t) => t.failed).map((t) => t.title)
  return failed.length ? { verdict: 'KILLED', failed } : { verdict: 'SURVIVED', why: `the named test passed with the fault in (${injected.length} run(s))` }
}
