---
name: tdd
description: Implement a change test-first or add a regression test with red and green evidence. Skip conceptual questions about testing.
---

# TDD

Require TDD for behavior changes. Read [good tests](references/good-tests.md) before writing or editing tests. Exclude disposable prototypes, generated code, pure config and docs.

## Seams

First list public seams (API, CLI, HTTP, UI), what each catches and misses. Show the user or include in the report if away. Prioritize critical paths and tricky logic. Exercise the real call pattern. If a unit misses it, go deeper. Without a suitable seam report the gap and risk, run the closest executable check and retain it with the reason.

## The loop

One vertical slice at a time. Never batch tests ahead of code.

1. **Red**. Name and test one behavior through real code. Use independent expectations from specs, literals or worked examples. For bugs reproduce the exact symptom and, when committing, include the regression test before or with the fix.
2. Run that test alone. Proceed only after observing and quoting the predicted mismatch. Fix unrelated errors or a wrong test and retry. For existing behavior use the procedure below.
3. **Green**. Implement only enough to pass. Rerun that test, then the full suite. Report every failure by name, even unrelated ones.
4. Repeat. Refactor separately once green with behavior unchanged.

## Code written before its test

Run the passing test, temporarily undo or break the targeted implementation, rerun and quote the actual mismatch after confirming it matches the prediction. Restore exactly, confirm with `git diff` and rerun to green.

## Rules

Never fit tests to bugs. Explain any weakened assertion and require a genuine behavior change. Deleting or skipping tests needs approval. Mock only external boundaries, never own modules. Fix flakes by pinning time, seeding randomness and isolating files.

## Evidence to report

Per new test give `<name> · red: <command> → "<quoted failure>" · green: <command> → pass`. Include full-suite command, exit and counts.
