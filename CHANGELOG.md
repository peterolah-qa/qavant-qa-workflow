# Changelog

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
