---
name: verify
description: Run project checks and report step results, exit codes and logs. Use for requested verification and gmstack verification steps.
---

# Verify

Require explicit human approval before changing lint/type/test/coverage/architecture config, adding ignore, skip or disable entries, deleting or skipping tests, or editing verify, CI or CODEOWNERS. Never loosen checks to pass.

1. Only reuse cleanup when the caller permits and [all conditions](../gm/references/delivery.md#reusing-the-cleanup-run) hold. Cite the original result and log as reused and return.
2. Find verify in AGENTS.md, then `scripts/verify.sh`, Makefile/justfile target or package.json script. If absent with CHECKLIST.md, report `BLOCKED: no verify entry point`. Propose [contract](references/verify-contract.md) setup and stop for approval. If both are missing note `no verify entry point` and run project build, lint, typecheck, tests and CI checks separately.
3. Install missing project dependencies respecting locks. Never install machine tools. Missing tool means FAIL. Provide its install command.
4. Run from root. Capture actual exit and log without masking errors through pipes. Check anomalies against contract (step order, completion, table, `.gmstack/reports/` log or existing `reports/` log, failure exit).
5. Report command, exit and log, then a Step | Result | Exit | Time table. Quote first real error and log line per failure. List unrun checks with reasons and deviations, even if none. FAIL stays FAIL.
6. Pass evidence to `checklist` when CHECKLIST.md exists (CI-02, AGT-03 and covered rows).
