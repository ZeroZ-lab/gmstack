# Principles

Use these as optional questions when evidence is unclear. The project defines its constraints and required checks.

- Design · [Data shape first](#data-shape-first) · [Model the domain](#model-the-domain) · [Guard the boundaries](#guard-the-boundaries) · [Idempotent operations](#idempotent-operations)
- Changes · [Smallest change](#smallest-change) · [Subtract before adding](#subtract-before-adding) · [Verifiable units](#verifiable-units)
- Investigation · [Fix root causes](#fix-root-causes) · [Attack the premise](#attack-the-premise) · [Guard the context window](#guard-the-context-window)
- Checks · [Test behavior, not implementation](#test-behavior-not-implementation) · [Prove it works](#prove-it-works)

## Attack the premise

Which assumption would explain the failed attempts? What observation could rule it out?

## Data shape first

Which data crosses a boundary? What invariants must survive storage or concurrent updates?

## Fix root causes

Trace symptoms to the first fault. Fix it there, guard only legitimate inputs and keep the reproduction as a regression test.

## Guard the boundaries

Where does the project validate outside input, translate errors and protect internal invariants?

## Guard the context window

Which evidence is relevant to the decision, and what can be cited rather than repeated?

## Idempotent operations

Check target state first. Reruns must converge after partial failure.

## Model the domain

Which transitions are valid? How does the project prevent or report invalid ones?

## Prove it works

Exercise the real artifact. Record command, exit and log or output. Show the same bug failing before and passing after.

## Smallest change

Which changes are necessary for the goal? Can unrelated cleanup stay out of scope?

## Subtract before adding

Which old paths still have callers? When is it safe to retire them?

## Test behavior, not implementation

Assert public results and side effects on core, failure and edge paths. Avoid private call counts, unread snapshots and mocking the subject.

## Verifiable units

What observable result would establish each part of the change?
