# QA trace · <feature> (#<issue>)

**Status:** 1 · design | 2 · decided | 3 · implemented | 4 · proven in the PR | 5 · merged (say where it was proven)

One file per feature, in the `trace.dir` of the config. The QA gate requires a trace for every requirement ID
that a new test names, and checks that a trace touched by a PR has the sections below.

## 1 · Requirement

What the feature must do, with its requirement IDs (defined in the requirements source). Link the issue.

## 2 · What can go wrong

The risks the tests must cover: money, security, concurrency, data loss, accessibility. One line each.

## 3 · AI proposal

The scenarios the AI suggested ([prompt](https://github.com/peterolah-qa/qavant-qa-workflow/blob/v1/prompts/test-design.md)),
each with its layer and one line of reasoning from the layer filter. Paste them as proposed, not as kept.

## 4 · Human decision

What was kept, moved to another layer or rejected, and why. Open questions answered before any code.

## 5 · Tests and seen failures

| Scenario | Layer | Test (file › title) | Seen failure: the mutant or injected fault that made it fail for the right reason |
| --- | --- | --- | --- |
| | | | |

A test that passes with its guard removed is not done.

## 6 · Lessons

The Do/Don't pairs this feature added to the lessons file, or "none".
