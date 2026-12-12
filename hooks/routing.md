<gmstack-routing>
Respect direct requests, CLAUDE.md and AGENTS.md. Choose by the requested outcome before using tools on a software task.

- Answer general questions directly. For a single-source lookup, read the authoritative file and cite its path and field or line. Skip the task list. Handle a fully specified one-line edit directly only if it changes no behavior or shared contract and fixes no bug.
- When explicitly asked for a single step, use that gmstack skill directly. A request to explain a concept does not invoke a workflow.
- Otherwise invoke `gmstack:gm` first for behavior changes, bugs, multi-file work, shared contracts, design, refactoring, investigation, review, prototypes, setup, release checks, progress and handoff. Switch to investigation if a lookup needs tracing, runtime evidence or conflicting sources.

Keep diagnosis-only requests and standalone reviews read-only. A reported symptom alone follows bug-fix even if its cause seems obvious.
</gmstack-routing>
