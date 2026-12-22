# Principles

- Design · [Data shape first](#data-shape-first) · [Model the domain](#model-the-domain) · [Guard the boundaries](#guard-the-boundaries) · [Idempotent operations](#idempotent-operations)
- Changes · [Smallest change](#smallest-change) · [Subtract before adding](#subtract-before-adding) · [Verifiable units](#verifiable-units)
- Investigation · [Fix root causes](#fix-root-causes) · [Attack the premise](#attack-the-premise) · [Guard the context window](#guard-the-context-window)
- Checks · [Test behavior, not implementation](#test-behavior-not-implementation) · [Prove it works](#prove-it-works)

## Attack the premise

After two failed fixes, name their shared assumption. Try the cheapest way to disprove it. Follow the result. Avoid speculative retries and sleeps.

## Data shape first

Define stored, exchanged and concurrently shared data before logic. Exclude illegal states with required fields and tagged variants.

## Fix root causes

Trace symptoms to the first fault. Fix it there, guard only legitimate inputs and keep the reproduction as a regression test.

## Guard the boundaries

Validate and parse external input once. Translate errors into one path at the edge. Keep domain logic pure and trust internal types.

## Guard the context window

Delegate bulk searches for summaries. Read only needed sections once. Save long output and cite paths.

## Idempotent operations

Check target state first. Reruns must converge after partial failure.

## Model the domain

Centralize states and transitions in a model, registry or reducer. Prevent illegal transitions or fail loudly.

## Prove it works

Exercise the real artifact. Record command, exit and log or output. Show the same bug failing before and passing after.

## Smallest change

Prefer deletion or local edits. Abstract only for a second real caller. Avoid speculative options and unrelated cleanup.

## Subtract before adding

First remove dead code, unused flags and obsolete paths in scope. Verify separately. Ship API replacement, caller migration and old API removal together.

## Test behavior, not implementation

Assert public results and side effects on core, failure and edge paths. Avoid private call counts, unread snapshots and mocking the subject.

## Verifiable units

Split into testable units. Check each before the next. Keep each commit or PR green.
