# Changelog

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
