# Playbook: investigation

**When**: an answer requires causal or runtime analysis, tracing behavior across modules, or resolving ambiguous or conflicting evidence. For a single-source lookup, read the declaration and cite its location directly.

**Start**: before step 1, create the task list and follow [gm execution](../SKILL.md#execution) for named skills and evidence.

The output is an answer backed by evidence. **No code changes.** Temporary probes (a scratch script, a debug run) are allowed outside the repo's tracked files and are removed afterwards.

1. Restate the question in one sentence and what a complete answer looks like.
2. Gather evidence from the relevant code, history or runtime. Choose the fastest reliable way to distinguish explanations.
3. Form the answer. Where competing explanations exist, list them and check each against the evidence until one survives.
4. Distinguish observations from inferences. Cite decisive evidence and state remaining uncertainty.
5. Clean up probes: delete scratch files; confirm `git status` shows nothing new from you.
6. Report the answer first, then supporting evidence, limitations and what would settle open questions. Flag any defect without starting an unrequested fix.
