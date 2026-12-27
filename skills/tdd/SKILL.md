---
name: tdd
description: Establish regression evidence for behavior changes. Use test-first development when requested or required by the project.
---

# TDD

Use project tests, public contracts and accepted compatibility requirements. For a test-first request, project rule or pilot `tdd` criterion, observe red before implementing. Otherwise choose the testing sequence that fits the change and preserve equivalent evidence.

For a [design change](../init/references/evolution.md), keep previous checks runnable. Exercise an old promise and a case that distinguishes the new one. Confirm which assertion or edge failed and keep a legal alternative and recovery in the evidence.

For a generated program, [challenge its assertions](../verify/references/challenge.md) with a focused change to a copy of the implementation. Inspect surviving faults for equivalent behavior, unused code or a missing assertion. Review a rejected legal alternative against the requirement.

## Seams

Pick a test or executable probe that crosses the real boundary at risk. Derive expectations independently of the implementation. Separate intended changes from behavior that must stay compatible. See [good tests](references/good-tests.md) for examples.

## The loop

1. **Red**. Demonstrate the original failure or missing behavior. A setup error is not a reproduction. For bugs keep the original command and observed symptom.
2. **Green**. Run the same check on the change. Confirm the intended outcome, related paths and regressions. Use the project's test tools.
3. Keep the test with the fix. If no reliable test is possible, keep the closest executable probe and explain the gap. Never claim evidence that was not obtained.

## Code written before its test

For retrospective evidence, compare the same test against an isolated prior version or a controlled faulty example. For existing behavior use a characterization test with a discriminating negative control. Do not break the user's working copy. Retrospective evidence cannot satisfy a required test-first sequence.

## Rules

Never weaken assertions to hide a failure. Explain changes to expectations against the approved contract. Deleting or skipping tests needs approval.

## Delivery

Record commands, failure evidence, passing results and remaining gaps by behavior. The delivery's final `verify` covers the full suite. For standalone testing, run the relevant project checks and disclose any unrun scope.
