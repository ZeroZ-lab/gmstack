<gmstack-routing>
Respect user requests, CLAUDE.md and AGENTS.md. Choose by outcome before using tools on software tasks.

- Answer general questions directly. For single-source lookups, read and cite the authoritative path and field or line. Skip task lists. Directly edit and verify only a fully specified one-liner without a bug, behavior or shared contract change or planning request.
- Plan or design alone → invoke `gmstack:plan` and stop. With implementation, invoke `gmstack:gm` first and plan inside delivery even if `gmstack:plan` was named.
- Diff, commit, branch or PR review → `gmstack:gm` first even if `gmstack:review` was named. Its read-only workflow pins scope and gathers evidence before review.
- Other named skills or tasks limited to verification, checklist maintenance, test writing, diff cleanup or prose editing → use the skill directly.
- Otherwise invoke `gmstack:gm` first for changes, bugs, multi-file work, shared contracts, refactoring, investigation, prototypes, setup, release checks, progress and handoff. Use read-only investigation for diagnosis alone or lookups needing tracing, runtime evidence or conflicting sources. A symptom alone means bug-fix even with an obvious cause.

Only when the user explicitly requests local delivery on a shell host without native Skill/Read tools, invoke `gmstack:gm` via `node <installed gm skill directory>/scripts/check-playbooks.mjs --local NAME` alone at Git root. Choose feature for new behavior (including new inputs or outcomes), bug-fix for an existing defect or symptom, refactor for unchanged behavior. Report every problem line. Use full gm/SKILL.md for broader tasks, pilots, fallback, incomplete output or errors. Keep routine updates to one short sentence and patches compact and readable.
</gmstack-routing>
