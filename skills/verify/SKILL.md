---
name: verify
description: Run project checks and report step results, exit codes and logs. Use for requested verification and gmstack verification steps.
---

# Verify

Require explicit human approval for lint/type/test/coverage/architecture config changes, new ignores, skips or disables, test deletion or skipping, verify, CI or CODEOWNERS edits. Never loosen checks to pass.

1. Reuse cleanup only with caller permission and [all conditions](../gm/references/delivery.md#reusing-the-cleanup-run) met. Cite reused result and log, then return.
2. Find verify in AGENTS.md, then `scripts/verify.sh`, Makefile/justfile or package.json. If missing with CHECKLIST.md, report `BLOCKED: no verify entry point`, propose [contract](references/verify-contract.md) setup and await approval. If both absent, note `no verify entry point` and run build, lint, typecheck, tests and CI checks separately.
3. Install missing project dependencies respecting locks. Never install machine tools. Missing tools FAIL. Give install commands.
4. Run from root. Capture true exit and log without masking failures. When a wrapper only writes a report, inspect that run's required step results and snapshot. A failed or missing required result prevents PASS even on exit 0. For verbose standalone Node tests use `node <verify directory>/scripts/test-output.mjs -- <program> [args]` to omit ordinary passes. Keep required runners, journals and already concise commands unchanged. Check anomalies against contract (order, completion, table, `.gmstack/reports/` or existing `reports/` log, failure exit).
5. Report command, exit, log and Step | Result | Exit | Time table. Quote first real error and log line per failure. List unrun checks with reasons and deviations, even if none. FAIL stays FAIL.
6. With CHECKLIST.md pass evidence to `checklist` for CI-02, AGT-03 and covered rows.
