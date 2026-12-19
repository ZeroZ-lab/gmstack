# Feature source investigation

Base is the unchanged cb127ece working tree. Preserve previous work and all 14 steps, extension anchors, planning, TDD, verification, surface checks, review, pilots and checkpoints. No release or external changes.

1. Test resolved Feature and extension order in tests/check-playbooks.test.mjs. Add first-pass guidance before step 3 in skills/gm/playbooks/feature.md. Locate files without dumping source, then batch independent reads of needed ranges and rules. Reopen unknown, missing, changed or stale ranges. Keep verification commands independent. Document in README and CHANGELOG.
2. Compare the automatic grid arm on F1 F2 F3 twice each with identical fixtures and settings. Keep the scorer unchanged. For investigation only, measure cross-command repeated unique source lines before edits. Check pre-edit cutoff manually. Report total calls, token counts, hidden probes and independent old-implementation regression replay. Require no loss on quality and routing. Report the grid output threshold separately.
3. Check CLI --start and --show and all 97 numbered steps, run npm run validate, npm test and hook syntax. Independently review the final snapshot.

Initial trials printed source before the feature workflow arrived. Include skills/gm/SKILL.md for a Feature-only routing hint. Carry both original checks forward and compare both candidates against the same baseline. No change to other routes.

The first trial combined final verification with other work twice. Add a third variant that explicitly limits batching to reads and requires a standalone verification result. Measure that separately from replay quality. Use evals/grid/source_reads.py for the diagnostic only.

The third variant retained standalone checks but did not reduce total command count. Test a final narrow variant by adding the standalone requirement to the first candidate without the shared routing change. Keep the standalone, quality, routing and step checks as selection criteria. Compare duplicate line appearances, investigation calls, total commands and token costs. Report all candidates, including regressions.
