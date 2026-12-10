import { failures } from './triage.mjs'

// The pure part of the burn-in verdict (v1.7.0, v1.8.0): which failures say something about the tests, and which
// only say that the page – or an API answer (v1.8.0) – never arrived. Nothing here runs a browser.
//
// Found in qavant-tests (PR #4, 2026-12-09): two burn-ins of the same change failed on one run in 185 each,
// once net::ERR_TIMED_OUT, once no DOMContentLoaded in 45 s, both inside page.goto. The page has no external
// blocking resource, 300 requests from a laptop all answered in < 0.7 s, and the 20 runs before showed the same
// hang on the runners every few runs. A burn-in that calls that "this test is flaky" sends people to fix a
// test that is fine. A burn-in that ignores it hides an environment that cannot judge anything. So: report it
// apart, and stop when there is too much of it.

/** The navigation itself failed: the page never arrived, so the test was not judged in that run. */
export const NAVIGATION = /^(?:\w*Error: )?page\.goto: (?:net::ERR_[A-Z_]+|Timeout \d+ms exceeded)/
/**
 * v1.8.0: an API request whose connection broke before an answer came back – the same "never arrived", one layer
 * down. Found in qavant-pay #105 (2026-12-10): three burn-ins of one change, 4 failures, all a reset connection
 * from the runner to Netlify (three `read ECONNRESET`, one JS bundle cut off mid-transfer); 439 of 440 runs
 * green. Only transport errors that say "no answer": not ECONNREFUSED or ENOTFOUND (a wrong host or port fails
 * every run, and is a configuration error, not chance), and never an HTTP status – a 500 is an answer.
 */
export const NO_ANSWER = /^(?:\w*Error: )?apiRequestContext\.(?:get|post|put|patch|delete|head|fetch): (?:(?:read|write) )?(?:ECONNRESET|ETIMEDOUT|EPIPE|socket hang up)\b/
const neverArrived = (message) => NAVIGATION.test(message) || NO_ANSWER.test(message)
const plain = (text) => String(text ?? '').replace(/\u001b\[[0-9;]*m/g, '').trimStart()

/**
 * @param report   Playwright JSON report of the burn-in run (--retries=0, --repeat-each=N)
 * @param budget   share of the runs that may fail on navigation before the burn-in cannot judge (default 2 %)
 * @returns {{ runs, environment, other, budget, pass, reason }}
 */
export function judge(report, { budget = 0.02, root = null } = {}) {
  const stats = report.stats ?? {}
  const runs = (stats.expected ?? 0) + (stats.unexpected ?? 0) + (stats.flaky ?? 0)
  const failed = failures(report, root)
  const environment = failed.filter((f) => neverArrived(plain(f.message)))
  const other = failed.filter((f) => !environment.includes(f))
  const allowed = Math.max(1, Math.floor(runs * budget))
  const result = { runs, environment, other, budget: allowed }

  if (other.length > 0) return { ...result, pass: false, reason: 'test' }
  // the same test failing to load its page more than once is not chance: a wrong URL, a redirect loop
  const key = (f) => `${f.file}:${f.line}${f.project ? ` (${f.project})` : ''}`
  const counts = new Map()
  for (const f of environment) counts.set(key(f), (counts.get(key(f)) ?? 0) + 1)
  const repeated = [...counts].filter(([, n]) => n > 1)
  if (repeated.length > 0) return { ...result, pass: false, reason: 'repeated', repeated }
  if (environment.length > allowed) return { ...result, pass: false, reason: 'budget' }
  // a red exit code with no failure in the report (a crash, a config error) is never a pass
  if (failed.length === 0 && (stats.unexpected ?? 0) > 0) return { ...result, pass: false, reason: 'test' }
  return { ...result, pass: true, reason: environment.length ? 'environment within budget' : 'clean' }
}
