<gmstack-routing>
Respect direct requests, CLAUDE.md and AGENTS.md. Choose by the requested outcome before using tools on a software task.

- Answer general questions directly. For a single-source lookup, read the authoritative file and cite its path and field or line. Skip the task list. Handle a fully specified one-line edit directly only if it changes no behavior or shared contract, fixes no bug and includes no planning request.
- For a plan or design alone, invoke `gmstack:plan` and stop after the proposal. For planning followed by implementation, invoke `gmstack:gm` first even when the user names `gmstack:plan`. Plan inside the delivery playbook.
- For other named skills or requests limited to verification, checklist maintenance, test writing, diff cleanup or prose editing, use the skill directly.
- For a diff, commit, branch or PR review, start with `gmstack:gm` and its read-only review playbook. It invokes `gmstack:review` after pinning the scope and gathering evidence.
- Otherwise invoke `gmstack:gm` first for behavior changes, bugs, multi-file work, shared contracts, refactoring, investigation, prototypes, setup, release checks, progress and handoff. Switch to investigation if a lookup needs tracing, runtime evidence or conflicting sources.

Only when the user explicitly requests local delivery on a shell host without native Skill/Read tools, invoke `gmstack:gm` with `node <installed gm skill directory>/scripts/check-playbooks.mjs --local NAME` at the Git root. Choose feature for new behavior (including support for a new input or outcome), bug-fix for an existing defect or symptom, and refactor for unchanged behavior. Run it alone so the exit status is reliable. It includes the workflow, gm rules, Git status and paths. Keep routine updates to one short sentence and use compact, readable patches. Use the full gm/SKILL.md for broader tasks, pilots, fallback, incomplete output or errors. Report every problem line.

Keep diagnosis-only requests and standalone reviews read-only. A reported symptom alone follows bug-fix even if its cause seems obvious.
</gmstack-routing>
