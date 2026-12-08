# Prompt · Generate approved tests with live context

Use with: the approved scenarios from the qa-trace, `AGENTS.md`, and **Playwright MCP** connected to the running app (local dev server or a deploy preview).

---

Write tests for these approved scenarios only:
{paste approved rows}

Rules:
1. Before writing a locator, take an **accessibility snapshot** of the page through Playwright MCP and use what is there. If an element has no stable test id or role, say so instead of inventing one.
2. Prepare state with the fixtures and mocks listed in `AGENTS.md`; use the UI only for the feature under test.
3. Put the requirement ID in each test title.
4. Follow every Do/Don't pair in "Lessons from review".
5. For each test, write one line for the qa-trace: the mutant or the injected fault that must make it fail.

Do not change application code to make a test pass. If you believe the app is wrong, write the failing test and explain.
