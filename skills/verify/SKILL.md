---
name: verify
description: Run the project's verification entry and check its actual results and coverage. Use for verification requests and delivery checks.
---

# Verify

Require explicit human approval for lint/type/test/coverage/architecture config, new ignores, skips or disables, test deletion, verify entry, CI or CODEOWNERS changes. Never weaken checks to pass.

For evolving designs or rule effectiveness follow [generated checks](../init/references/generated-checks.md#verify).

1. Find required checks, packages and entry in AGENTS.md, scripts, build targets or metadata. Keep stricter rules. With a root .gmstack/workspace.json use the [full workspace run](references/workspaces.md#verify-for-delivery). If a managed entry is missing, report `BLOCKED: no verify entry point`, propose the [contract](references/verify-contract.md) and run available checks separately.
2. Reuse only a [matching complete run](../gm/references/delivery.md#reusing-the-cleanup-run) when permitted. Otherwise run the entry on the final snapshot. Respect permissions and dependency locks. Keep the real exit and log. The [Node helper](scripts/test-output.mjs) is optional for standalone tests.
3. Inspect coverage and results. For generated pipelines run `node <verify directory>/scripts/check-report.mjs <log>` from the project root under the [report contract](references/verify-contract.md#check-a-report). Use native reports for custom pipelines. Missing tools, warnings alone, skips or wrong packages cannot satisfy required checks. Verify lint at every managed tier and architecture at S/C or wherever enabled.
4. Report snapshot, command, exit, log and gaps once. [Compare baseline failures](references/verify-contract.md#compare-two-runs) when needed. Credit only criteria actually proven. Local results cannot establish CI or trigger behavior.
