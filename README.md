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
| 4 · Automatic gates | Lint rules (no `waitForTimeout`, no `.nth()`, no test without `expect`), secret scanning, burn-in of changed specs, a qa-trace for every feature, mutation testing on the logic layer | CI, before any human looks |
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

1. Add `qa-workflow.config.json` to the project ([schema](schema/qa-workflow.config.schema.json), [example from Qavant Pay](examples/qavant-pay.config.json)).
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
```

`ai-rules` validates the config and the lessons, fails when `AGENTS.md` is stale or edited by hand, and fails a PR labelled `ai-lesson` that does not add the lesson its review taught. (`config-check.yml` runs the config part alone.)

### The feedback loop

A reviewer corrects a mistake the AI could repeat → labels the PR `ai-lesson` → the PR adds a **Do/Don't pair with the real code** to the lessons file → `AGENTS.md` is re-rendered → the next generation starts from it. Concrete examples from the repository work far better on a model than abstract rules.

`init.mjs` will write both for a new project (W7).

## Status

| | Part | State |
| --- | --- | --- |
| W0 | Repo skeleton, config schema + validator, reusable config check, versioning | ✅ v1.0.0 |
| W1 | AGENTS.md with Do/Don't pairs and fixtures catalogue, versioned prompts, `ai-lesson` loop | ✅ v1.1.0 |
| W2 | Guardrails: eslint-plugin-playwright with custom rules, secret scanning | planned ([#3](https://github.com/peterolah-qa/qavant-qa-workflow/issues/3)) |
| W3 | QA gate: PR template, qa-trace per feature, burn-in of changed specs | planned ([#4](https://github.com/peterolah-qa/qavant-qa-workflow/issues/4)) |
| W4 | Mutation testing on the logic layer, fault injection for E2E | planned ([#5](https://github.com/peterolah-qa/qavant-qa-workflow/issues/5)) |
| W5 | Golden set from 7 real bugs, results per model | planned ([#6](https://github.com/peterolah-qa/qavant-qa-workflow/issues/6)) |
| W6 | Failure triage in CI with masked logs | planned ([#7](https://github.com/peterolah-qa/qavant-qa-workflow/issues/7)) |
| W7 | `init.mjs` and adoption in a second repository | planned ([#8](https://github.com/peterolah-qa/qavant-qa-workflow/issues/8)) |

## Versioning

Releases are tagged `vMAJOR.MINOR.PATCH`. The tag **`v1` moves** to the newest compatible release, so projects pin `@v1` and get fixes without changing their CI. A change that breaks an existing config or call starts `v2`. Every release is listed in the [changelog](CHANGELOG.md).

## Developing

```bash
npm ci
npm test   # every check has a control that must be rejected
node scripts/validate-config.mjs path/to/qa-workflow.config.json --root path/to/project
node scripts/lessons.mjs path/to/.ai/lessons.md
npm run render:example   # after changing the template or the example lessons
```

Every check in the self-check has a control: invalid configs, incomplete lessons, a hand-edited `AGENTS.md`. A tool that accepted everything would fail it.

---

Built by **[Qavant](https://qavant.dev)**, QA automation and security testing.
