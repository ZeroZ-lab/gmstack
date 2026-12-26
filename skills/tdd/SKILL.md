---
name: tdd
description: Implement a change test-first or add a regression test with red and green evidence. Skip conceptual questions about testing.
---

# TDD

Use TDD for behavior changes except disposable prototypes, generated code, pure config and docs. Read [good tests](references/good-tests.md) before writing or editing tests.

## Seams

List public seams (API, CLI, HTTP, UI) and what each catches and misses. Share up front or report if the user is away. Prioritize critical paths and tricky logic. Choose the narrowest seam exercising the real call path.

Before writing assertions, separate what callers guarantee from what the implementation must check. Trace each expected result or rejection to the request, public contract or an established compatibility requirement. Probe unspecified behavior separately and report material gaps. Never change production code just to satisfy an invented expectation.

For resource lifetime fixes, find an existing independent consumer that bypasses the main entry point, especially a custom extension in tests. Read its call site. Preserve the caller's usage in a regression test and replay it in the failing runtime.

Try abandoning the adapter itself early with an ordinary input. A new wrapper can create its own cleanup obligation even when the underlying object needs none. Separate owned resources from caller responsibilities.

If a reliable test is impractical, explain why and state the risk before editing. Retain the closest executable check, run it before and after, and explain any missing red evidence.

## The loop

One vertical slice at a time. Never batch tests ahead of code.

1. **Red**. Test one named behavior through real code. Derive expectations independently from specs, literals or worked examples. For bugs reproduce the exact symptom. If committing, include the regression test before or with the fix.
2. Run that test alone. Observe and quote the predicted mismatch before proceeding. Correct unrelated errors or faulty tests and retry. For existing behavior follow the procedure below.
3. **Green**. Implement only enough to pass. Rerun that test, then related tests.
4. Repeat. Defer optional refactoring to cleanup or review. Preserve behavior.

## Code written before its test

Confirm green. Temporarily break the targeted implementation, rerun and quote the expected mismatch from the output. Restore exactly, confirm with `git diff` and rerun to green.

## Rules

Never fit tests to bugs. Weaken assertions only for a genuine behavior change and explain why. Deleting or skipping tests needs approval. Mock only external boundaries. Fix flakes by pinning time, seeding randomness and isolating files.

## Delivery

Run the full suite on the final changes before delivery. Report command, exit, counts and every failure by name, even unrelated ones.
Per new test or fallback check give `<name> · red: <command> → "<quoted failure>" · green: <command> → pass`.
