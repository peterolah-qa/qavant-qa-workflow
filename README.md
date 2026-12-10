# Qavant QA workflow

**AI-assisted test engineering that a team can adopt, measure and trust.**
The AI proposes; automatic gates check the mechanical part; a human decides on the part that needs judgement. Every step leaves evidence in the repository.

[![Self-check](https://github.com/peterolah-qa/qavant-qa-workflow/actions/workflows/self-check.yml/badge.svg)](https://github.com/peterolah-qa/qavant-qa-workflow/actions/workflows/self-check.yml)

Used in production by **[Qavant Pay](https://github.com/peterolah-qa/qavant-pay)**, a deployed demo bank with 327 automated tests.

## The workflow on one page

```mermaid
flowchart LR
    R["<b>1 · Rules & context</b><br/>AGENTS.md · Do/Don't pairs<br/>fixtures catalogue · live DOM"]
    D["<b>2 · Test design</b><br/>PRD/ADR → scenarios<br/>→ layer filter"]
    G["<b>3 · Generation</b><br/>state via API & fixtures<br/>UI only for the feature"]
    A["<b>4 · Automatic gates</b><br/>lint rules · secret scan<br/>burn-in · qa-trace · mutation"]
    H["<b>5 · Human review</b><br/>oracle + coverage only"]
    M["<b>6 · Metrics & learning</b><br/>lead time · flake rate<br/>escaped bugs · golden set"]
    R --> D -->|human approves| G --> A --> H --> M
    M -.->|ai-lesson → new Do/Don't pair| R
```

| Stage | What happens | Who decides |
| --- | --- | --- |
| 1 · Rules & context | The AI reads versioned rules with **real Do/Don't examples from the repo**, the catalogue of fixtures and API helpers, and the live app (Playwright MCP / accessibility tree), so it does not invent locators | The rules, maintained by QA |
| 2 · Test design | Scenarios from the requirements. **Every scenario first goes through the layer filter**: E2E only for journeys where UI and backend must meet; boundaries and combinations go to unit and API tests | A human approves the list |
| 3 · Generation | Tests prepare state through API and fixtures and use the UI only for the feature under test | The AI drafts |
| 4 · Automatic gates | [23 lint rules](guardrails/rules.mjs) (no `waitForTimeout`, no missing `await`, no test without `expect`, no disable without a reason), secret scanning of the whole history, burn-in of changed specs, a qa-trace for every feature, mutation testing on the logic layer | CI, before any human looks |
| 5 · Human review | Only what a machine cannot judge: does the test check the business requirement (the oracle), and is the coverage meaningful | A human |
| 6 · Metrics & learning | Lead time from requirement to a stable merged test, flake rate, escaped bugs. A golden set of known bugs measures the workflow itself whenever the model or the rules change | QA |

## Principles

- **AI output is untrusted input** until a gate or a person has verified it.
- **No test without a seen failure.** Logic: mutation testing on changed files. E2E: fault injection through `page.route()`. Mutation runs against a browser suite would take hours and measure network noise.
- **Cheap to write is not cheap to keep.** The layer filter runs before generation, not after.
- **No self-healing.** A changed locator is a suggestion in a PR, never a silent fix. A self-healing test can heal itself around a real bug.
- **Security by construction.** Synthetic test data only, logs masked before anything reaches an AI, secret scanning in CI.
- **Measured, not believed.** Vanity metrics such as "tests generated" are not tracked.

## Adopting it

**The short way** (W7): in the project's root, with this repository checked out next to it:

```bash
node ../qavant-qa-workflow/scripts/init.mjs            # shows what it found and what it would write
node ../qavant-qa-workflow/scripts/init.mjs --write    # writes it; never overwrites an existing file
```

It reads the repository (Playwright projects and their test folders, Vitest or Jest, `packages/*/src` or `src`, the requirement IDs already in `docs/requirements.md`, the GitHub remote), writes the config, an empty lessons file, `AGENTS.md`, `CLAUDE.md`, the requirements and trace folders, the PR template and the CI caller, and ends with an **adoption report**: the test-lint findings to fix before the first PR. It does not edit the project's own test job; burn-in and triage go there by hand (below). What it cannot know, a human adds: the fixtures the AI must use, and the commands that need a database or a server.

Run on Qavant Pay, where everything had been set up by hand, it found the same four layers, the same logic layer and the same requirement prefixes; the commands were generic and the 7 fixtures missing. On [qavant-tests](https://github.com/peterolah-qa/qavant-tests), a Playwright-only monitor of a live site, it was the first adoption.

**Or by hand:**

1. Add `qa-workflow.config.json` to the project ([schema](schema/qa-workflow.config.schema.json), [example from Qavant Pay](examples/qavant-pay.config.json)). Mark each layer's `runner`; the guardrails lint every `"runner": "playwright"` layer.
2. Start the lessons file from [templates/lessons.md](templates/lessons.md) (default `.ai/lessons.md`). It is the only hand-written part of the rules.
3. Generate the rules the AI reads: `node <qavant-qa-workflow>/scripts/render-agents.mjs qa-workflow.config.json` → `AGENTS.md` ([what it looks like for Qavant Pay](examples/qavant-pay.AGENTS.md)).
4. Give the AI the live app through Playwright MCP ([example config](examples/mcp.json)) and the [prompts](prompts/).
5. Call the gates from CI:

```yaml
on:
  pull_request:
    types: [opened, synchronize, reopened, labeled, unlabeled]
jobs:
  ai-rules:
    uses: peterolah-qa/qavant-qa-workflow/.github/workflows/ai-rules.yml@v1
  guardrails:
    name: Guardrails
    uses: peterolah-qa/qavant-qa-workflow/.github/workflows/guardrails.yml@v1
  qa-gate:
    name: QA gate
    uses: peterolah-qa/qavant-qa-workflow/.github/workflows/qa-gate.yml@v1
  mutation:
    name: Mutation
    uses: peterolah-qa/qavant-qa-workflow/.github/workflows/mutation.yml@v1
```

`ai-rules` validates the config and the lessons, fails when `AGENTS.md` is stale or edited by hand, and fails a PR labelled `ai-lesson` that does not add the lesson its review taught. (`config-check.yml` runs the config part alone.)

`guardrails` runs two jobs. **Test lint** checks the Playwright tests against [23 rules](guardrails/rules.mjs), each with the reason it exists, so the finding explains itself; the project needs no ESLint setup. A rule may be switched off on one line only, with a reason (`// eslint-disable-next-line <rule> -- <why>`), which the reviewer judges. It also fails when it lints nothing. **Secret scan** runs gitleaks over every commit, so a token that was committed and deleted again is still found; the project's `.gitleaks.toml` and `.gitleaksignore` are honoured.

`qa-gate` checks every test the PR **adds**: its title (or a describe around it) names a requirement ID, the ID is defined in the requirements, and a qa-trace mentions it; a trace the PR touches must have its sections ([template](templates/qa-trace.md)). Existing tests are not judged, so adopting it never turns a project red; the job reports how many of them carry an ID. Copy the [PR template](templates/pull_request_template.md) to `.github/pull_request_template.md`.

**Burn-in** runs in the project's own Playwright job, after the suite, because only that job knows how to reach the app (deploy preview, local server, container):

```yaml
      - uses: actions/checkout@v5 # the project, with fetch-depth: 0
      - uses: actions/checkout@v5
        with: { repository: peterolah-qa/qavant-qa-workflow, ref: v1, path: .qa-workflow }
      - name: Burn-in of the specs this PR touches
        if: github.event_name == 'pull_request'
        run: node .qa-workflow/scripts/burn-in.mjs qa-workflow.config.json --base ${{ github.event.pull_request.base.sha }}
```

It picks the specs that changed and the specs that import a changed page object, fixture or mock, and runs them 5 times with no retries. It needs no npm install.

A run whose page never arrived (`page.goto` with `net::ERR_*` or a navigation timeout), or whose API request lost its connection before an answer (`ECONNRESET`, `ETIMEDOUT`, `EPIPE`, `socket hang up`; v1.8.0), did not judge the test. A refused connection or an unknown host is not counted: that is a wrong address, and it fails every run. When the project's JSON reporter writes a report (`--report`, default `results.json`), such runs are listed apart, as a warning and in the job summary, and do not fail the burn-in while they stay within `--environment-budget` (default 2 % of the runs, at least one) and no test hits them twice. Any other failure fails it, as before; above the budget the burn-in says it cannot judge. Without a fresh JSON report every failure counts. Found in qavant-tests, where one load in about 185 from the runners never got an answer while a laptop got 300 of 300.

### No test without a seen failure (W4)

**Mutation** (`mutation.yml`, job *Logic layer*) runs [StrykerJS](https://stryker-mutator.io) on the files of `logicPaths` a PR touches, with the project's own unit runner (Vitest or Jest; add `@stryker-mutator/core` and the runner as devDependencies). Every mutant must be killed by a test, or disabled in the code **with the reason** it cannot change behaviour. It runs in place, because workspace packages resolve through symlinks to the real files and a sandbox copy would never be loaded; so it refuses a dirty working tree and checks that every file is back afterwards.

**Fault injection** (`faults.mjs`) is for what a mutant cannot reach: a UI that must hide an amount, a notice that must appear. A fault is a few lines of JSON next to the qa-trace ([schema](schema/faults.schema.json), [example](https://github.com/peterolah-qa/qavant-pay/blob/main/docs/qa-trace/R1-home-dashboard.faults.json)):

```json
{ "id": "E3", "what": "hiding is not remembered in the tab",
  "file": "apps/web/src/hooks/useHiddenAmounts.ts",
  "find": "const [hidden, setHidden] = useState(read)",
  "replace": "const [hidden, setHidden] = useState<boolean>(() => read() && false)",
  "test": { "file": "tests/e2e/dashboard.spec.ts", "title": "S11 · hidden stays hidden", "project": "mobile-chrome" } }
```

```bash
node <qavant-qa-workflow>/scripts/faults.mjs qa-workflow.config.json docs/qa-trace/R1-home-dashboard.faults.json --write
```

For each fault it runs the named test **without** the fault (it must pass, or its failure would prove nothing), puts the fault in (the `find` must occur exactly once), runs the test again (it must fail; a test that did not run because the build broke is **INVALID**, not a kill) and puts the code back, also on Ctrl+C. `--write` records the verdicts and the commit; the QA gate fails a PR whose faults file has a fault that is not KILLED, or a fault whose code has changed so it no longer fits.

### The feedback loop

A reviewer corrects a mistake the AI could repeat → labels the PR `ai-lesson` → the PR adds a **Do/Don't pair with the real code** to the lessons file → `AGENTS.md` is re-rendered → the next generation starts from it. Concrete examples from the repository work far better on a model than abstract rules.

`init.mjs` will write both for a new project (W7).


### Triage of a failed run (W6)

When the Playwright job fails, `triage.mjs` turns its JSON report into evidence a person can judge in a minute, and into a ready prompt for a model ([prompts/triage.md](prompts/triage.md)). Per failing test: title, project, file and line, the attempts (`failed → passed` is flaky), the error, the test's own stack frames, the end of its output, and which files the PR changed. Then a **first guess** from patterns, not from a model, and modest on purpose: *environment* (network, deploy), *flaky* (passed on retry), *test bug?* / *real bug?* (an assertion failed and only the test / only the app changed), otherwise *unsure*.

**Everything is masked before it is written:** cookies (attributes like `Path` stay), bearer and basic credentials, passwords in URLs, GitHub, Anthropic, AWS and Netlify tokens, JWTs, private keys, UUIDs (in many apps the session id itself), long random strings, and the value of every environment variable whose name says it is a secret. Masking twice must change nothing, or the script refuses to write. The summary goes to the job summary; the files to an artifact. It never fails the job itself.

```js
// playwright.config.ts: a JSON report in CI
reporter: process.env.CI ? [['html', { open: 'never' }], ['github'], ['json', { outputFile: 'reports/playwright.json' }]] : …
```

```yaml
      - name: Triage of the failures (masked)
        if: failure()
        # in a container job, git needs: git config --global --add safe.directory "$GITHUB_WORKSPACE"
        run: node .qa-workflow/scripts/triage.mjs --report reports/playwright.json --base "${{ github.event.pull_request.base.sha }}"
      - uses: actions/upload-artifact@v6
        if: failure()
        with: { name: triage, path: triage/, retention-days: 14 }
```

The raw HTML report and the traces are **not** masked (a trace records request headers, cookies included). Keep them for maintainers: short retention, and only test accounts in the tests.

## Status

| | Part | State |
| --- | --- | --- |
| W0 | Repo skeleton, config schema + validator, reusable config check, versioning | ✅ v1.0.0 |
| W1 | AGENTS.md with Do/Don't pairs and fixtures catalogue, versioned prompts, `ai-lesson` loop | ✅ v1.1.0 |
| W2 | Guardrails: 23 test lint rules with reasons, secret scan of the whole history | ✅ v1.2.0 |
| W3 | QA gate: new tests name a traced requirement, qa-trace template, PR template, burn-in of touched specs | ✅ v1.3.0 |
| W4 | Mutation gate on the logic layer (StrykerJS), re-runnable fault injection with verdicts the QA gate checks | ✅ v1.4.0 |
| W5 | Golden set from 7 real bugs, results per model | postponed ([#6](https://github.com/peterolah-qa/qavant-qa-workflow/issues/6)) |
| W6 | Failure triage in CI: masked evidence, a first guess, a ready prompt | ✅ v1.5.0 |
| W7 | `init.mjs` and adoption in a second repository ([qavant-tests](https://github.com/peterolah-qa/qavant-tests)) | ✅ v1.6.0 |

## Versioning

Releases are tagged `vMAJOR.MINOR.PATCH`. The tag **`v1` moves** to the newest compatible release, so projects pin `@v1` and get fixes without changing their CI. A change that breaks an existing config or call starts `v2`. Every release is listed in the [changelog](CHANGELOG.md).

## Developing

```bash
npm ci
npm test   # every check has a control that must be rejected
node scripts/validate-config.mjs path/to/qa-workflow.config.json --root path/to/project
node scripts/lessons.mjs path/to/.ai/lessons.md
node scripts/lint-tests.mjs qa-workflow.config.json --root path/to/project
node scripts/qa-gate.mjs qa-workflow.config.json --root path/to/project --base origin/main --debt
node scripts/burn-in.mjs qa-workflow.config.json --root path/to/project --base origin/main --dry-run
node scripts/mutation.mjs qa-workflow.config.json --root path/to/project --all          # needs a clean working tree
node scripts/faults.mjs qa-workflow.config.json path/to/feature.faults.json --root path/to/project
node scripts/triage.mjs --report path/to/project/reports/playwright.json --root path/to/project --base origin/main
node scripts/init.mjs --root path/to/new/project                                          # dry run
npm run render:example   # after changing the template or the example lessons
```

Every check in the self-check has a control: invalid configs, incomplete lessons, a hand-edited `AGENTS.md`, one test per guardrail rule that must be rejected **with that rule named**, a Playwright layer with no files, a token that was committed and removed again, nine QA-gate cases in a throwaway repository (a renamed test without an ID, an undefined ID, a trace without its "Seen failure" section …) the specs burn-in picks through the import graph and its verdict on pages that never arrived (an assertion next to one, the same test twice, over the budget), every fault-injection verdict (KILLED, SURVIVED, INVALID, BASELINE) and faults files that are unrun, not killed, invalid or out of date, eleven kinds of secret planted at runtime that must not survive masking, every first guess of the triage, and init on two kinds of repository (a Playwright-only monitor and a monorepo with unit tests). A tool that accepted everything would fail it. The secret-scan controls need [gitleaks](https://github.com/gitleaks/gitleaks) locally; CI requires them.

---

Built by **[Qavant](https://qavant.dev)**, QA automation and security testing.
