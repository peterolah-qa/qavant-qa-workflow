# Prompt · Test design from a requirement

Use with: the requirement (PRD section, issue or ADR), `AGENTS.md`, and the source or the live app.

---

You are designing tests for **{feature}** in this repository. Follow `AGENTS.md`.

Requirement:
{paste the requirement, with its IDs}

1. List what can go wrong for the user or for the money/data: boundaries, invalid input, concurrency, lost or repeated requests, permissions (another user's data), time (day boundaries, time zones), accessibility.
2. List **open questions** where the requirement does not say what should happen. Do not invent an expected value.
3. Propose scenarios as a table: `ID | scenario | layer | why this layer | how its failure will be seen`.
   - Choose the cheapest layer that can prove it (see "Choose the layer" in `AGENTS.md`).
   - For "how its failure will be seen": the mutant to kill (logic) or the fault to inject (E2E).
4. Mark the scenarios you consider the riskiest three, and say why.

Do not write test code yet. A human approves the table first; the approved and rejected rows go into the qa-trace.
