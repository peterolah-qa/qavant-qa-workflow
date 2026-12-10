# Changelog

## v1.8.0 – 2026-12-10

- Burn-in: an API request whose connection broke before an answer (`apiRequestContext.*: ECONNRESET | ETIMEDOUT | EPIPE | socket hang up`) counts like a page that never arrived: reported apart, within the same budget, never twice for the same test. `ECONNREFUSED` and `ENOTFOUND` are not counted (a wrong host or port fails every run), and no HTTP status is (a 500 is an answer)
- Why: in qavant-pay #105 three burn-ins of one change failed 4 times in all, every time on a reset connection from the runner to Netlify (three `read ECONNRESET`, one JS bundle cut off mid-transfer, seen in the trace); 439 of 440 runs green. The rule of v1.7.0 knew only `page.goto`
- Not yet covered (next): a page that "arrives" with a reset sub-resource (the JS bundle) passes `page.goto` and fails later on an assertion; telling that apart needs the test fixture to record failed same-origin requests
- Self-check: six new verdict cases with controls (refused, unknown host, an assertion mentioning ECONNRESET, the same test twice); dropping the rule makes them fail. Real Playwright: a reset passes within the budget, a refusal fails

## v1.7.0 – 2026-12-09

- Burn-in: a run whose page never arrived (`page.goto` with `net::ERR_*` or a navigation timeout) is reported apart and does not count as a flaky test, while such runs stay within `--environment-budget` (default 2 % of the runs, at least one) and no test hits them twice. Any other failure fails the burn-in as before; above the budget it says it **cannot judge** and points at the environment; a red run with nothing failed in the report (a syntax error, a crash) never passes. The verdict reads this run's JSON report (`--report`, default `results.json`); without a fresh one every failure counts, so a project that does not opt in behaves as before. Warnings and a job-summary section list every lost page
- Why: in qavant-tests (PR #4) two burn-ins of the same change failed on one run in 185 each, once `net::ERR_TIMED_OUT`, once no `DOMContentLoaded` in 45 s, both inside `page.goto` on a page with no external blocking resource. 300 requests from a laptop all answered in < 0.7 s; the 20 runs before showed the same hang on the runners every few runs, hidden there by retries. "Fix the cause; do not add retries" sent people to fix tests that were fine
- `lib/burn-in.mjs`: the pure verdict. Self-check: ten verdict cases with controls (an assertion next to a lost page, an assertion that mentions `page.goto`, a test timeout, the same test twice, over the budget, ANSI colours); removing the repeat rule or the colour stripping makes it fail. Proven on real Playwright runs: clean, one lost page, the same test twice, two tests over the budget, an assertion, no JSON report, a spec that does not compile

## v1.6.1 – 2026-12-09

- Git errors "dubious ownership" carry the fix, for every tool (burn-in, QA gate, mutation, triage): set `safe.directory` in the same step, because a step with its own `HOME` reads another `.gitconfig`. Found adopting qavant-tests, where the burn-in step set `HOME: /root` like the test step and no longer saw the trust set earlier
- Triage: a `page.goto` timeout is *environment* (the site did not load in time), not *flaky*, also when a retry passed. Found on the live-site monitor in qavant-tests

## v1.6.0 – 2026-12-09 (W7)

- `scripts/init.mjs`: adopts the workflow in an existing repository. Detects Playwright projects and their test folders (the deepest ones), Vitest or Jest test folders, `packages/*/src` or `src` as the logic layer, the requirement prefixes already used in `docs/requirements.md`, the GitHub remote. Writes the config, an empty lessons file, `AGENTS.md`, `CLAUDE.md`, requirements and trace folders, the PR template and the CI caller (mutation only when there is logic). Dry run by default; never overwrites; ends with an adoption report
- An empty lessons file is valid: a new project starts with no lessons, and `AGENTS.md` says how the first one is made
- First adoption: peterolah-qa/qavant-tests (a Playwright-only monitor of a live site). On Qavant Pay, init reproduced the hand-made structure; fixtures and environment-specific commands stay a human's job
- Self-check: init on a Playwright-only repository and on a monorepo; dry run writes nothing; existing files are never overwritten

## v1.5.2 – 2026-12-08

- Triage: network or deploy evidence wins over "passed on retry". The first real run (qavant-pay #99) guessed *flaky* for a `read ECONNRESET` that a retry survived, which points at the test instead of the network; now *environment*, with the retry noted

## v1.5.1 – 2026-12-08

- Triage: a PR diff that cannot be read is stated in the summary (it was only in the log, so the guesses were silently weaker). Found in CI: in the Playwright container git refused the workspace, because `safe.directory` was only set in the burn-in step, which a failed run skips
- Triage: runner paths (`/__w/app/app/…`) become repository paths in stack and output

## v1.5.0 – 2026-12-08 (W6)

- Failure triage (`scripts/triage.mjs`, `lib/triage.mjs`): turns a Playwright JSON report into masked evidence per failing test (attempts, error, the test's own stack frames, output tail, the PR's changed files), a first guess from patterns (environment, flaky, test bug?, real bug?, unsure) and a ready prompt per failure; job summary + files; never fails the job itself
- Masking (`lib/mask.mjs`): cookies (attributes kept), bearer/basic credentials, URL passwords, GitHub/Anthropic/AWS/Netlify tokens, JWTs, private keys, UUIDs (often the session id itself), long random strings, and the values of secret-looking environment variables (paths like PWD are not secrets); triage refuses to write output that masking would still change
- `AGENTS.md`: what to do when CI fails
- Self-check: 11 kinds of secret planted at runtime, readable evidence kept, every first guess, the CLI end to end; breaking the cookie and token rules makes it fail
- W5 (golden set) postponed

## v1.4.1 – 2026-12-08

- QA gate: fails when tests or traces have uncommitted changes, instead of judging the last commit and reporting "0 new tests". Found in Qavant Pay, where a local run before `git commit` gave a green light about nothing (journal 6.12)

## v1.4.0 – 2026-12-08 (W4)

- Mutation gate (`scripts/mutation.mjs`, reusable `mutation.yml`, job *Logic layer*): StrykerJS on the files of `logicPaths` a change touches (or `--all`), with the project's Vitest or Jest. Every mutant killed, or disabled with a reason; a disable without a reason, a survivor or an uncovered mutant fails. Runs in place (workspace symlinks), refuses a dirty tree, verifies the restore
- Fault injection (`scripts/faults.mjs`, `lib/faults.mjs`, `schema/faults.schema.json`): faults as JSON next to the trace; baseline run, exactly-once injection (L-005), the named test must fail, a test that did not run is INVALID (L-006), the code is always restored; `--write` records verdicts and the commit. Playwright, Vitest and Jest reports
- QA gate: a faults file touched by a PR must be valid and every fault KILLED; every faults file must still fit the code
- `AGENTS.md`: how to treat equivalent mutants (rewrite before disabling; a line disable hides every mutant of that mutator on the line) and how to record a fault
- Self-check: 12 fault-injection decisions, 5 faults-file cases, 4 mutation cases; breaking the verdict or the disable-reason check makes it fail

## v1.3.0 – 2026-12-08 (W3)

- QA gate (`scripts/qa-gate.mjs`, reusable `qa-gate.yml`, job *Traceability*): every test a PR adds names a requirement ID in its title or describe, the ID is defined in `requirements.sources`, a qa-trace in `trace.dir` mentions it, and a trace the PR touches has its sections. Existing tests are not judged; `--debt` reports how many carry an ID
- Test titles are read from the syntax tree (`lib/test-titles.mjs`): `test`, `it`, `describe`, `test.describe`, modifiers and `*.each`, without running anything
- Burn-in (`scripts/burn-in.mjs`): the Playwright specs a PR touches (changed, or importing a changed page object, fixture or mock) run 5× with no retries; above `--max` only the changed specs; no npm install needed
- Templates: `qa-trace.md` (the sections the gate checks), `pull_request_template.md`
- `AGENTS.md` states both gates
- Self-check: 9 QA-gate cases and 5 burn-in cases in a throwaway repository; breaking the trace check or the import graph makes it fail
- `@typescript-eslint/typescript-estree` 8.74.0 and `typescript` 6.0.3 as direct dependencies (they were only transitive)

## v1.2.0 – 2026-12-08 (W2)

- Guardrails for Playwright tests: `guardrails/eslint.config.mjs` with 23 rules from eslint-plugin-playwright and eslint-comments, each with the reason it exists (`guardrails/rules.mjs`); a finding prints the reason
- `scripts/lint-tests.mjs`: lints every layer with `"runner": "playwright"`; the project needs no ESLint setup; fails when it lints nothing
- A rule may be disabled on one line only, with a reason (`-- why`); a bare `eslint-disable` and a stale disable are findings
- Secret scan: gitleaks v8.30.1 over the whole history (fixes CVE-2026-63728), built from source and verified by the Go checksum database
- Reusable workflow `guardrails.yml` with the jobs *Test lint* and *Secret scan*
- `AGENTS.md` lists the enforced rules, so the AI knows them before it writes a test
- Config schema: optional `runner` per layer – compatible with v1.0 and v1.1 configs
- Self-check: one rejected test per rule (the output must name it), an empty Playwright layer, and a token committed then removed; the repository's own history is scanned
- ESLint 10.16.0, eslint-plugin-playwright 2.12.2, typescript-eslint 8.74.0, @eslint-community/eslint-plugin-eslint-comments 4.8.1

## v1.1.0 – 2026-12-08 (W1)

- `AGENTS.md` generated from the config and the lessons (`scripts/render-agents.mjs`, `--check` for CI): layer filter, fixtures catalogue, locator and waiting rules, requirement IDs, "no test without a seen failure", security
- Lessons file with Do/Don't pairs from real reviews, validated (`scripts/lessons.mjs`); 4 lessons from Qavant Pay as the example
- Versioned prompts: test design, layer filter, generation with Playwright MCP, failure triage
- Reusable workflow `ai-rules.yml`: config, lessons, stale `AGENTS.md`, and the `ai-lesson` feedback loop
- Config schema: optional `ai` section (`agentsFile`, `lessonsFile`) – compatible with v1.0 configs
- ajv 8.17.1 → 8.20.0 (GHSA-2g4f-4pwh-qvx6, ReDoS with `$data`, which the validator does not use); `npm audit` in the self-check

## v1.0.0 – 2026-12-08 (W0)

- Config schema (`schema/qa-workflow.config.schema.json`) and validator: schema first, then every path the config names must exist
- Reusable workflow `config-check.yml` for projects (`uses: …@v1`)
- Self-check with a control: broken configs in `examples/invalid` must be rejected
- Example config from Qavant Pay
