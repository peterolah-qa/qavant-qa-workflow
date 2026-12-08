// Guardrails for Playwright tests, written by people or by an AI agent.
// Each rule below blocks a way a test can look green without proving anything, or go flaky.
// The project needs no ESLint of its own: scripts/lint-tests.mjs runs this config against the paths
// of every layer whose `runner` is "playwright" in qa-workflow.config.json.
import playwright from 'eslint-plugin-playwright'
import comments from '@eslint-community/eslint-plugin-eslint-comments'
import tseslint from 'typescript-eslint'
import { WHY } from './rules.mjs'

export { WHY }


/**
 * @param {string[]} files globs of the Playwright test files
 * @param {{ assertFunctionPatterns?: string[] }} [options]
 */
export function guardrails(files, options = {}) {
  const assertFunctionPatterns = options.assertFunctionPatterns ?? ['^expect[A-Z]', '^assert[A-Z]?', '\\.expect[A-Z]']
  return [
    {
      files,
      languageOptions: { parser: tseslint.parser, ecmaVersion: 'latest', sourceType: 'module' },
      linterOptions: { reportUnusedDisableDirectives: 'off' }, // eslint-comments/no-unused-disable reports it, with a reason
      plugins: { playwright, 'eslint-comments': comments },
      rules: {
        ...Object.fromEntries(Object.keys(WHY).map((rule) => [rule, 'error'])),
        'playwright/no-skipped-test': ['error', { allowConditional: true }],
        'playwright/expect-expect': ['error', { assertFunctionPatterns }],
      },
    },
  ]
}
