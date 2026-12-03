# Final delivery for the default loop and release checks

Move delivery edits before the default loop's final verification and review. In the standard release check, use the initial verify run to assess GATE-03, then pin the completed checklist. Verify and review that snapshot. If the initial run already covers the completed snapshot and matching inputs, cite it at the final check.

Extend the existing flow hooks and snapshot matcher with fixture-specific evidence. A separate verifier per playbook would duplicate worktree capture, tool pairing and review handling. The launcher supplies the initial snapshot and uses the base case ID when repeating an evaluation. Hooks record candidate, tool call ID, outcome and, for refactor probes, the observed output. The refactor probe runs the fixture build and samples bare output, precision formatting and an invalid argument through its CLI.

1. Test the default loop and gate ordering in the bundled instructions. Keep existing gate step text usable as project extension anchors. Check that late edits require fresh evidence before a releasable verdict.
2. Test repair on the original broken snapshot and handoff snapshot. The original command must produce `1.50` before the change and `-1.50` after it. A successful final verify and independent approval must cover the delivered snapshot.
3. Test refactor with successful verification and identical CLI results on the initial and final snapshots. Two verify calls on the final snapshot, changed error output or a review of stale files must fail. Preserve the feature evaluation's verify, acceptance and review order.
4. Run plugin validation, the test suite and hook syntax checks, then obtain independent review. Replay the fixtures with host-shaped events and real CLI outputs. Record whether a live model run was available.

The project keeps its existing verification entry points, dependencies and CI configuration.
