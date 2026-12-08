<!-- Copy to .github/pull_request_template.md. The QA gate checks the tests and the trace; this asks for the rest. -->

## What and why

<!-- One paragraph. Link the issue: Closes #… -->

## Requirements

<!-- The requirement IDs this PR implements or proves. New tests must name them in their titles (the QA gate checks). -->

## Tests

<!-- Per new or changed test: layer → file › title. Why this layer and not a cheaper one. -->

## Seen failure

<!-- How each new test was seen failing for the right reason: the mutant, the injected fault, the removed guard. -->

## qa-trace

<!-- docs/qa-trace/… for a feature; "not needed: no new test" otherwise. -->

## AI use

<!-- What the AI proposed or generated, what a human changed, and what it got wrong (→ an `ai-lesson`?). "none" is a valid answer. -->

## Checklist

- [ ] New tests name their requirement ID, and each ID has a qa-trace (QA gate)
- [ ] Every new test was seen failing for the right reason
- [ ] Touched specs pass the burn-in (5 runs, no retries)
- [ ] A review correction the AI could repeat → `ai-lesson` label and a Do/Don't pair
