# Principles

Read each applicable rule before use.

| Principle | Apply when |
|---|---|
| [Attack the premise](#attack-the-premise) | two fixes share a failed assumption |
| [Data shape first](#data-shape-first) | before logic |
| [Fix root causes](#fix-root-causes) | debugging |
| [Guard the boundaries](#guard-the-boundaries) | validation, adapters, errors |
| [Guard the context window](#guard-the-context-window) | large or repeated reads |
| [Idempotent operations](#idempotent-operations) | rerunnable commands or migrations |
| [Model the domain](#model-the-domain) | state, branching or repeated assumptions |
| [Prove it works](#prove-it-works) | before completion |
| [Smallest change](#smallest-change) | sizing changes |
| [Subtract before adding](#subtract-before-adding) | additions, refactors, rewrites |
| [Test behavior, not implementation](#test-behavior-not-implementation) | writing or assessing tests |
| [Verifiable units](#verifiable-units) | multi-step work or stacked changes |

## Attack the premise

After two failed fixes, state their shared assumption. Run the cheapest experiment that could disprove it. Base the next fix on the result. Avoid speculative retries and sleeps.

## Data shape first

Define stored, exchanged and concurrently shared data before control flow. Use required fields and tagged variants to exclude illegal states.

## Fix root causes

Trace the symptom to the first fault and fix it there. Guard only legitimate inputs. Keep the reproduction as a regression test.

## Guard the boundaries

Parse and validate external input once. Translate errors at the edge into one internal error path. Keep domain logic pure and trust internal types.

## Guard the context window

Delegate bulk searches and keep summaries. Read only needed sections once. Save long output and cite paths.

## Idempotent operations

Check actual target state before acting. Reruns must converge even after partial failure.

## Model the domain

Encode states and transitions once in a model, registry or reducer. Prevent illegal transitions or fail loudly.

## Prove it works

Exercise the real artifact. Record command, exit and log or output. Show the same bug failing before and passing after.

## Smallest change

Prefer deletion or a local edit. Require a second real caller before abstracting. Avoid speculative options and unrelated cleanup.

## Subtract before adding

Remove dead code, unused flags and obsolete paths in scope first and verify separately. Replace APIs, migrate all callers and delete old APIs together.

## Test behavior, not implementation

Assert public outputs, returns and side effects on core, failure and edge paths. Avoid private call counts, unread snapshots and mocking the subject.

## Verifiable units

Split work into independently testable units. Check each before the next. Keep each commit or PR green.
