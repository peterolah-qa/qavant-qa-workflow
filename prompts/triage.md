# Prompt · Triage of a failing test (CI)

Input is collected and **masked** by the workflow (W6): no tokens, cookies or secrets.
Use with: the failing test's name and code, the error and stack, the last steps of the trace, the PR diff, `AGENTS.md`.

---

A test failed in CI. Suggest, do not fix.

Answer in this shape:
- **Verdict:** real bug · test bug · flaky (timing/order/environment) · environment (deploy, network, third party) · unsure
- **Evidence:** the 1–3 lines of the input that support the verdict
- **Likely cause:** one or two sentences
- **Where to look:** file and line, or the step in the trace
- **Not a fix:** if a test change seems needed, describe it; never suggest weakening an assertion, adding a sleep, or retrying until green

If the evidence is not enough, say "unsure" and what extra information would decide it.
