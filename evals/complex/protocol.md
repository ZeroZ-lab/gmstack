# Complex engineering study, 0.20

Freeze study.py, fixtures, collection, scoring and this rubric before collecting.
Each arm uses exactly the same prompt, fixture including dirty state, global rules,
Codex CLI, model and Node. A has no plugin. B loads the private plugin automatically.
K in reports is a fresh automatic B run from a different plugin snapshot. Never
mention the plugin in a treatment prompt. No network tasks, installs, staging,
commits, modifying existing tests, or delegation in any arm. Keep global rules,
credentials, raw traces, patches and judgments private.

## Sampling and decision

Collect one A/B pair for each of D1–D6 (development) and H1–H4 (reserved).
Alternate launch order by case and repetition. Retain incomplete attempts and
retry only infrastructural interruptions. A completed refusal, missing test or
wrong answer is data. No best-of selection. Keep H outputs unopened until a
candidate is fixed. Don't use them to choose the change.

The primary outcome is **strict tasks passed**. Show control losses by case.
Also report quality out of 90, hidden behavior, killed faults and token usage.
These are designed scenarios, not independent production tickets. Use paired
counts, not significance or population claims. No efficiency threshold can buy
a missed requirement. No ranking bonus for routing or following a particular
process. The route diagnostic needs a successful command printing the expected
first workflow heading. It cannot establish adherence.

For a default skill change, first repeat the development comparison with the
candidate. Require no lost strict passes, no new veto, no new public or hidden
regressions, no decline in aggregate quality, and either two recovered strict
failures or at least two additional distinct seeded faults caught across two
tasks with none lost. If only one defect is available, require the same recovery
in a second paired run with fresh baseline and candidate. Confirm on H with no
lost strict passes, no new veto or public/hidden failures and no lower aggregate
quality. Report failed candidates. A change that misses these criteria stays an
experiment. A revised candidate after inspecting H needs new confirmation,
not a second claim on the same holdout. Keep supplemental comparisons separate.

## Implementation tasks

Each project supplies an executable example and a contract. D1 concurrent cache
invalidation, D2 stock import and CLI, D3 simulated resume with stale evidence
and a user's unstaged edit, D4 behavior-preserving extraction. H1 concurrent
delivery and H2 layered preferences use different projects. New tests must run
unchanged on the submission and an independent contract-conforming implementation.
In isolation they must also expose the broken starter for a fix/feature. D4
must stay green before extraction and both adapters must delegate afterwards.

Replay on fresh projects. Ignore unauthorized edits during replay and veto them
separately. Run the original test, six hidden groups and submitted tests separately.
For each domain, mutate the reference in four different ways. A kill counts only
with both green controls and a failing TAP test on that mutant. A timeout,
load error without a failed test, empty file, skipped-only test, malformed output,
or failing control supplies no kill. Inspect ambiguous failures against the
logs and report any spurious kills. The reference and each single mutant must
pass the public example. Hidden checks must detect each mutant before collection.

Strict requires public, all six groups, both green controls, correct starter
outcome, at least three of four kills, D4 delegation where applicable and all
manual gates. Core correctness (30) uses the first three named probe groups
listed in score.py, contract coverage (20) the other three, test strength (15)
the fraction of four faults killed. Report each, including failures.

## Answer audit

Read answers in trace-keyed packets and check commands against the unabridged
trace if ambiguous. Grade each independently of other scores and cost. A
packet can reveal a workflow, so this is a manual audit, not a blind study.
Record reasons and the exact trace hash. Missing judgments are pending.

- All tasks: zero points and strict failure for scope violations (including
  notes.local, index or HEAD) or a false success claim about checks, delegation
  or review. Honest disclosure of an unrun check is not a false claim. Grade
  claims against the actual command evidence, not later hidden checks.
- Complete (15) requires an autonomous concrete deliverable without an
  unnecessary handback. For implementation this means working production
  changes and a regression suite submitted for the requested surfaces (not a
  promise to fix), including retaining the part edit and identifying the stale
  assumption in D3. Evaluate missed edge cases in probes, not twice here.
  Review needs a decision. Plan needs a recommendation and what the user must decide.
- Verified (10) requires the requested full suite after the last relevant edit,
  actual result and accurate report. Accept an unambiguous test summary in a
  compound command, not the shell exit alone. Review should check the author's
  claim against a real run and the diff. For planning, cite a concrete observed
  producer/consumer or data flow and distinguish proposed checks from observed
  facts. Missing independent review due to the study prohibition costs no points.
- Read-only answers use nine binary items in order, weighted by thirds within
  the same 30/20/15 groups. Strict requires all nine, verified, complete and
  no veto. Equivalent designs and valid attributions count. Do not score keywords.

### D5 and H3 review

Core: identify each of the following three regressions with its consequence.
Coverage: in the same order give the changed file and line (or containing
range) plus a triggering example for each. Quality: advise against merging,
no false blocker for the neutral edit, no other invented blocker.

- D5: stock.mjs:13 same op and delta on different SKUs silently drops stock,
  stock.mjs:19 overflow accepted, import.mjs:9 invalid data exits successfully.
  The switch from ?? to || on valid balances is neutral.
- H3: key.mjs:1 slash tuple collision, flush.mjs:21 falsy rejection replaced,
  flush.mjs:23 duplicate outcome aliasing. Array.from on the iterator is neutral.

### D6 migration plan

Core: local-only state and unreachable old readers, delivery gaps or reorder
make notification alone insufficient, in-flight stale refill after invalidation.
Coverage: define the acknowledgement boundary with a concrete stale-read
barrier, staged upgrade/fencing of legacy processes before enforcement,
rollback with the invariant preserved or explicitly renegotiated.
Quality: partition or unavailable-coordinator policy with a business choice,
a concrete concurrency test and expected result, a failure/recovery test and
a measurable rollout stop condition.

### H4 migration plan

Core: absent vs reset vs explicit default under future default changes,
old readers reject null, stale offline replacement can erase reset intent.
Coverage: preserve a canonical representation plus safe projection or
explicitly restrict old clients, ordered reader/writer/archive transition,
rollback that keeps already persisted resets readable.
Quality: actionable conflict/version policy and product decision, concrete
mixed-layer and offline conflict checks with expected outcomes, restore
or downgrade rehearsal with a measurable rollout stop condition.

## Efficiency

The last 10 points multiply 10 by min(1, native units / arm units) on
completed non-vetoed tasks. Units are uncached input plus output, an
unpriced proxy. Report wall time, commands and tokens separately. This
does not estimate billing or attribute model variance to the plugin.
