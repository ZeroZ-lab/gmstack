# Project policies and model autonomy

Keep the nine public skill names, workflow step numbers, approval boundaries, independent review and evidence checks. Preserve the existing uncommitted pipeline work. No change to a consumer's CI, installed tools, dependencies, checklist catalog or release evidence version. No business-specific prompts.

| ID | Acceptance and task | Depends on | Check at the repository root |
|---|---|---|---|
| report | Generate a reviewable project policy with the shell entry. Check its seven ordered results, exits and explicit omissions. The same input must fail under a stricter policy. | none | node --test tests/render-verify.test.mjs tests/verify-report.test.mjs |
| integration | Apply the check to feature verification and release evidence, including reuse. A zero-exit wrapper cannot hide a failed or missing step. Keep custom entry points compatible. | report | node --test tests/flow.test.mjs tests/gate.test.mjs |
| skills | Inspect 9 skills and 10 playbooks. Hand mechanical judgments to project tools. Keep method and wording choices open. Preserve project-specific gates, evidence, extension anchors where possible and explicit standalone uses. | none | node --test tests/skill-policy.test.mjs tests/check-playbooks.test.mjs tests/source.test.mjs |
| contract | Document owners, compatibility and remaining gaps. Verify package and run marked project fixtures with real tools. | integration, skills | npm run validate, npm test, sh -n on hooks and reference, npm pack, check generated reports and playbooks |

The reviewed scripts/verify.sh declares its tier and optional steps. The report checker reads that policy and the observed output as data. It never executes the project. The release gate compares the tier against the validated checklist. Unknown custom reports retain existing trust and review requirements. Missing output for a managed project fails closed. Preserve logs, digests, stage order and review binding. No external service. An opaque log alone cannot prove architecture coverage. Use positive and negative fixtures and human review for the meaning of a rule.

Prefer existing native verifiers to a second language-specific policy engine. Keep prior custom scripts when adopting. Regenerate only after project approval. A rollback restores the previous approved entry and compatible plugin together. Check text-based workflow anchors with check-playbooks.mjs before upgrading. Checkpoint names match the table. This work does not change existing project configs or authorize publication.
