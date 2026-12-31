# Playbook: init

**When**: creating a new project, or bringing an existing repo under gmstack.

**Start**: before step 1, create the task list and follow [gm execution](../SKILL.md#execution) for named skills and evidence. Apply the [init evidence rules](../../init/SKILL.md#step-4--verify-and-deliver) during steps 5–9.

1. Restate the goal: project name, what it is for, new or onboard.
2. Run the `init` skill's Step 0 (mode) and Step 1 (collect). Before creating files, define module ownership, allowed and forbidden dependencies and how this project will enforce them. For supported stacks, run [blueprint.mjs --design](../../init/references/design.md) on the requirements or [--suggest](../../init/references/rule-library.md) on a layout or existing package. Select applicable rules and [preview their enforcement](../../init/references/blueprint.md). Group unresolved material design questions for the user. For an existing package with requirements, [bind the design](../../init/references/adaptation.md) using `--design --root` and compare against the original checks.
3. Run the `init` skill's Step 2 (skeleton). In onboard mode, list existing files that were left untouched. Report minimal additions and any conflicts. If the root checklist is incompatible, skip only dependent writes and Count, and report onboarding blocked.
4. Run the `init` skill's Step 3 (CHECKLIST.md). Skip this step if the root checklist format conflicts.
5. Run the `verify` skill. Record the real result; do not retry by loosening anything. For each new automated boundary rule, prove an allowed example passes and a forbidden one fails in `arch` for the expected reason in isolation. Verify the clean project and keep both results.
6. Update CHECKLIST.md from the verify result via the `checklist` skill. Skip this step if the format conflict remains.
7. Independent review: spawn a fresh subagent with the goal and the repo path. Ask it to check that (a) no CHECKLIST row is PASS without evidence in the required format, (b) no template file is marked PASS, (c) every enabled item matches the tier and tags, (d) `.gitignore` covers `.env`, `.gmstack/tasks/`, `.gmstack/trail/` and `.gmstack/reports/`, (e) nothing contains a real secret. Fix what it finds. Include deferred rows, repeated runs and shared configuration visibility in the review. Apply fixes only within granted permissions and report unresolved blockers.
8. Run the approved secret scanner (default gitleaks) or cite its current result. Hold the initial commit for unresolved conflicts or unsafe ignores. Ask the user before the initial commit. Never push.
9. Report per the `init` skill's Step 4 list.
