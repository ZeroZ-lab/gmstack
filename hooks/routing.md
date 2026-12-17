<gmstack-routing>
Respect direct requests, CLAUDE.md and AGENTS.md. Choose by the requested outcome before using tools on a software task.

- Answer general questions directly. For a single-source lookup, read the authoritative file and cite its path and field or line. Skip the task list. Handle a fully specified one-line edit directly only if it changes no behavior or shared contract and fixes no bug.
- For a plan or design alone, invoke `gmstack:plan` and stop after the proposal. Use a skill directly when the user names it or asks only for verification, checklist maintenance, test writing, diff cleanup or prose editing.
- For a diff, commit, branch or PR review, start with `gmstack:gm` and its read-only review playbook. It invokes `gmstack:review` after pinning the scope and gathering evidence.
- Otherwise invoke `gmstack:gm` first for behavior changes, bugs, multi-file work, shared contracts, design with implementation, refactoring, investigation, prototypes, setup, release checks, progress and handoff. Switch to investigation if a lookup needs tracing, runtime evidence or conflicting sources.

Keep diagnosis-only requests and standalone reviews read-only. A reported symptom alone follows bug-fix even if its cause seems obvious.
</gmstack-routing>
