// The guardrail rules and why each exists. No imports, so the AGENTS.md renderer can list them
// without loading ESLint. guardrails/eslint.config.mjs turns every entry into an error.
/** Rule → why it exists. Printed next to every finding and listed in AGENTS.md. */
export const WHY = {
  'playwright/no-focused-test': 'test.only silently drops every other test from the run',
  'playwright/no-skipped-test': 'an unconditional skip hides a test forever; a conditional skip with a reason is fine',
  'playwright/require-annotation-reason': 'a skip or fixme must say why, or nobody knows when to remove it',
  'playwright/no-wait-for-timeout': 'a fixed sleep is either too short (flaky) or too long (slow); wait for a state instead',
  'playwright/no-wait-for-selector': 'use a web-first assertion, it retries and reports what it saw',
  'playwright/no-networkidle': 'networkidle is unreliable with polling, analytics and service workers',
  'playwright/no-page-pause': 'page.pause() hangs CI until the timeout',
  'playwright/no-element-handle': 'element handles go stale; locators re-query',
  'playwright/no-eval': 'page.$eval bypasses auto-waiting; use a locator and an assertion',
  'playwright/no-force-option': 'force clicks skip the actionability checks a user would hit; if it is deliberate, disable with a reason',
  'playwright/missing-playwright-await': 'a missing await makes an assertion that never runs: a test that cannot fail',
  'playwright/prefer-web-first-assertions': 'expect(await x.isVisible()).toBe(true) checks once; toBeVisible() retries',
  'playwright/no-useless-await': 'awaiting a sync call hides which calls really are async',
  'playwright/no-useless-not': 'not.toBeHidden() is toBeVisible() with a worse failure message',
  'playwright/no-conditional-in-test': 'a branch in a test means one of the paths is never checked',
  'playwright/no-conditional-expect': 'an expect inside a branch may never run',
  'playwright/no-standalone-expect': 'an expect outside a test runs at import time, not as a test',
  'playwright/expect-expect': 'a test without an assertion only proves that nothing threw',
  'playwright/valid-expect': 'expect() without a matcher asserts nothing',
  'playwright/no-commented-out-tests': 'commented-out tests are skipped tests nobody can see',
  'eslint-comments/require-description': 'every disabled rule says why: `// eslint-disable-next-line rule -- reason`',
  'eslint-comments/no-unlimited-disable': 'a bare eslint-disable switches off every guardrail at once',
  'eslint-comments/no-unused-disable': 'a disable that no longer matches anything is a stale excuse',
}
