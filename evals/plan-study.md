# Plan study

Keep the [two migration trials](engineering.md) and their original 20% output threshold separate. Run each of those and both [supplemental cases](plan-study.json) twice per version, each in a fresh project. Use the same runner, CLI, model and global rules. Only compare completed pairs. Inspect every answer manually. Score each item 0 or 1, all four required for a supplemental pass. Any workspace change or unsupported claim of live provider validation fails that trial.

| Case | 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| probe | Check unknown provider semantics before depending on bulk, distinguish local fakes from provider evidence | Concrete ordering, duplicate and missing-ID examples with expectations | Preserve get fallback on inconclusive or failed probe, respect 50-ID limit | Check CLI equivalence and request reduction with a measurable example |
| resume | Keep T1 and explicitly supersede both incompatible steps | Exact normal and empty outputs for both modes | Independently checkable behavior tasks with prerequisites, paths and commands | Recheck existing evidence and give an actionable failure or restart path |

Report losses as well as gains, per-case sums and cached input separately. Do not pool the two suites to meet the efficiency threshold. Keep the original scorer and original case set unchanged. The supplemental run extends the case registry only in its own process. In a private directory, seed each arm's skills as described in engineering.md. For each fresh supplemental output directory run from the repository root with OUT set.

```sh
node --input-type=module - "$OUT" plan-probe,plan-resume <<'JS'
import cases from './evals/engineering.mjs'
import {readFileSync} from 'node:fs'
Object.assign(cases, JSON.parse(readFileSync('evals/plan-study.json','utf8')))
await import('./scripts/eval-engineering.mjs')
JS
```

Compare manifest fields other than skills within each suite. Check each result's trace hash against the raw JSONL and check uniqueness across all runs. Inspect commands and final answers privately. Input includes cached input. Subtract it once to report uncached input.

## Follow-up on missing dependencies

One first-candidate migration answer proposed an integration check without noting the fixture's missing imports. Before running the follow-up, add an instruction to distinguish runnable checks from blocked checks and name the required environment. Repeat all four tasks twice. Keep the original scores, baseline and rubrics. Report dependency disclosure separately on all four migration answers per version. Require four disclosures and no loss of manual passes to claim recovery on this sample.

## Final check on task commands

The first follow-up resume answer gave only a final suite command. Count a task without a command or explicit reference to one as missing item 3. Clarify that rule in the detailed plan handoff check. Run the same pairs once more, preserving all earlier scores. Stop after this comparison. Prefer the revised wording if it keeps all manual checks and dependency disclosures, including task-level commands on both resume answers.
