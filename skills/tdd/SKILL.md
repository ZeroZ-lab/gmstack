---
name: tdd
description: Establish regression evidence for behavior changes. Use test-first development when requested or required by the project.
---

# TDD

Use project tests and public contracts. Test first when requested, required by the project or selected for a pilot `tdd` criterion. Otherwise preserve equivalent regression evidence. For design changes or generated tests follow [generated checks](../init/references/generated-checks.md#tdd).

## Seams

Exercise the actual boundary at risk. Derive expectations independently, including compatibility and allowed changes. See [good tests](references/good-tests.md).

## The loop

1. **Red**. Demonstrate the missing behavior. For bugs keep the original command and symptom. Setup failures cannot prove a regression.
2. **Green**. Repeat the same check and test related behavior. Keep the test with the fix. If no reliable seam exists, keep the closest executable probe and report the gap.

## Code written before its test

Run the same test on an isolated earlier version or controlled fault. Characterize existing behavior with a discriminating negative control. Never break the working copy. Retrospective results cannot satisfy test-first requirements.

## Rules

Never weaken assertions. Justify expectation changes against the approved contract. Test deletion or skips need approval.

## Delivery

Record commands, failures, passing results and gaps by behavior. Leave full verification to delivery’s `verify`. For standalone work run relevant project checks and disclose untested scope.
