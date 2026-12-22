# Worked examples

## Local edit

`docs/usage.md` — fix the link to `#export` and confirm the heading resolves in the rendered page.

## Uncertain dependency

Goal AC1 is to keep instant search responsive with a third-party index. AC2 requires no stale results after a filter change. Assume cancellation may arrive too late.

| ID | Depends on | Outcome and check |
|---|---|---|
| T1 | None | In a controlled adapter test, resolve the old query last. If the provider still delivers that response, or cancellation is unverified, require a local request ID guard in T2. |
| T2 | T1 | AC2. In the search view, select red then blue. Deliver blue before red. Only blue results remain, including after the late response. |
| T3 | T2 | AC1. Replay the same 100 searches on both versions. Require p95 below the agreed 200 ms target and repeat AC2 at the UI. |

If the adapter cannot cancel, retire the cancellation-only branch. Keep the timing fixture, record the guard decision and rerun the race test before measuring latency.
