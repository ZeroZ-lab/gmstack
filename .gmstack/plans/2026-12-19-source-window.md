# On-demand source reads

Baseline fd5dc91. Limit the runtime change to the Feature investigation stage and a read-only CLI. Keep numbered steps, project overrides, pilot checks, TDD, real-entry checks, fresh diff, full verify and independent review. No dependencies, config changes, installation or publication.

1. Test tests/source.test.mjs through node skills/gm/scripts/source.mjs. Use explicit paths with -s name,other and optional -C radius, or file:start-end. Return labeled, merged windows, deduplicate exact content with provenance, allow explicit reuse of previously visible block digests. Missing matches and omitted output need a nonzero exit and actionable diagnostics. Reject binary, invalid input, links and traversal. Keep memory and stdout bounded. Run node --test tests/source.test.mjs before and after.
2. Add the command to skills/gm/playbooks/feature.md without changing numbered lines. Cover incomplete results and fallback in README and CHANGELOG. Verify unchanged --start and --show steps against the baseline.
3. Compare the two versions with identical grid B prompts F1/F2/F3 twice. Track actual adoption, source output, duplicate lines, commands, inputs and outputs, hidden checks, standalone verification and replay. Re-run each regression on the old implementation. Add a fixed-input source comparison so prompt variance is visible. Report losses, incomplete checks and data claims. Run npm run validate, npm test, Python diagnostic tests and hook syntax. Independent review should check scope, stale evidence, omitted results and data claims.

The candidate did not meet the quality gate. It produced only 3/6 passing replays and increased input and output tokens. The direct CLI test remains positive, showing 713 bytes of repeated full-file output versus 64 bytes for two symbol windows. Keep this tool as an unapproved workspace candidate until adoption and replay quality improve.

Adoption follow-up emitted the installed absolute path in feature-context. The latest six-pair replay improved from 4/6 to 5/6 but still failed the quality gate and showed no source.mjs command adoption. Keep the candidate uncommitted.
