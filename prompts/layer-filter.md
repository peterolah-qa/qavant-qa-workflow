# Prompt · Layer filter (review of proposed scenarios)

Use with: a list of proposed scenarios and `AGENTS.md`.

---

For each scenario below, answer: **could a lower layer prove the same thing?**

- Pure logic, boundary values, combinations → unit
- Contract, status codes, permissions, concurrency on the server → API or integration
- A journey where the UI and the backend must meet, or a UI state that only exists in the browser → E2E

Return a table: `scenario | proposed layer | layer after the filter | reason`.
Flag every E2E scenario that does not need a browser. Cheap to write is not cheap to keep.
