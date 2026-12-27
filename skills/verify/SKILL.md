---
name: verify
description: Run the project's verification entry and check its actual results and coverage. Use for verification requests and delivery checks.
---

# Verify

Require explicit human approval for lint/type/test/coverage/architecture config, new ignores, skips or disables, test deletion, verify entry, CI or CODEOWNERS changes. Never weaken checks to pass.

For an [evolving design](../init/references/evolution.md), verify both generations against the same implementation in separate copies. Use `--evolve` with `--check` and `--log` to locate failures in a fresh detailed log for verbatim files. Keep the actual exit, report check, revision and manual reviews separate.

For evidence about the checks themselves, use [rule challenges](references/challenge.md). Plan first. Run only reviewed probes in isolation. Keep each target diagnostic, control result and gap separate from the full verification result.

1. Identify the required checks, packages and project entry point in AGENTS.md, scripts, build targets or package metadata. Respect stronger project rules. If a managed project lacks an entry, report `BLOCKED: no verify entry point` and propose the [contract](references/verify-contract.md). Run available checks separately and identify gaps.
2. Reuse only a [matching complete run](../gm/references/delivery.md#reusing-the-cleanup-run) when permitted. Otherwise run the actual entry on the final snapshot. Keep the real exit code and log. Honor dependency locks and permissions. Missing required tools fail. The [Node output helper](scripts/test-output.mjs) is optional for verbose standalone tests.
3. Check the result behind the exit code. For generated pipelines run `node <verify directory>/scripts/check-report.mjs <log>` from the project root. The [report contract](references/verify-contract.md#check-a-report) covers missing, inconsistent and skipped results. For custom pipelines use their native reports. A required check that was skipped, only warned or covered the wrong packages cannot pass. Verify lint at every managed tier and architecture at S/C or wherever enabled.
4. Report the covered snapshot, command, exit, log and unresolved failures or omissions. Cite the step summary once. For checklist updates provide evidence only for criteria the run proves. Local success alone cannot establish a CI run or automated trigger.
