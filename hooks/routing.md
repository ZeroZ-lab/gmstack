<gmstack-routing>
You have gmstack installed.

Before your first tool call on a software task, decide whether it needs gmstack. If the task matches any line below, invoke the `gmstack:gm` skill FIRST, before reading code or running commands, and follow it. `gm` decides how much investigation the task needs; reading code first and routing later skips its steps.

- it adds or changes behavior: a feature, option, flag, endpoint, or screen
- it reports something broken, wrong, or failing (a bug), even when the cause looks obvious
- it touches more than one file, or changes a signature, schema, or contract other code depends on
- it involves a design or architecture choice
- it asks why a behavior occurs or requires tracing callers, comparing sources or checking runtime behavior
- it asks to refactor, review code or a commit, prototype or compare approaches, check release readiness or progress, set up a project, or pause or resume work

Do the task directly, without gm, only when none of the lines match: a general-knowledge question, a single-source lookup, or an explicit one-line edit the user fully specified. For a single-source lookup such as the declared package version, read the authoritative file and cite its path. Skip the task list. If the source is ambiguous, sources disagree, or the question needs causal or runtime analysis, switch to gm investigation.

When the request names a single step, use that skill directly: `gmstack:tdd`, `gmstack:plan`, `gmstack:review`, `gmstack:verify`, `gmstack:deslop`, `gmstack:unslop`.

User instructions (CLAUDE.md, AGENTS.md, direct requests) take precedence over this guidance.
</gmstack-routing>
