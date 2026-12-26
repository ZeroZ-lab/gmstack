# Isolating the lifetime check

In the short diagnostic variant the first Jinja attempt missed the
independent caller. The second fixed the behavior but its new tests
exercised outer rendering paths. The longer candidates had tested
an adapter that creates its own cleanup obligation even with ordinary
inputs. Keep the scoped plan and helper identical. Isolate this one
resource rule and state which usage the regression must preserve.

Run three new Jinja trials and three Django controls. Compare with
the original paired trials. Both are known development cases here.
Require a functional fix and a direct regression of the previously
missed usage in at least two Jinja runs, no strict loss, all three Django
implementations passing the 279 later tests and no loss on those original
tests. Verify that direct tests exercise the actual adapter under the
failing runtime and detect reverting only that adapter. Check all relevant
logs. Keep the short variant's complete record. Do not count tuning
trials as independent evidence of general superiority. No further
wording selection on these tasks if this intervention fails.

Run the remaining six historical changes once with the identical frozen
resource snapshot. Combine these results with its first Jinja and Django
runs for a full eight-project regression check against the original
round-one controls. This is an integration check on seen projects. A
functional or strict loss on a formerly passing project blocks default
adoption of this wording. Retain all outcomes and preceding experiments.
