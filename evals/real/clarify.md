# Check the known-entry wording

In the initial location study the model sometimes interpreted the listed
entry as exempt from the count and repeated it. Those answers got zero
under the frozen scope check even when the other implementation paths
were correct. Preserve the entire first study and its score.

Run three new native and scoped-plugin pairs per case. Use the same
projects, candidate, prompts, grader, budgets and decision as the
[original](locate.md), with [one wording change](../../docs/evals/real-impact/clarify.patch)
in a separate checkout. Prohibit including the known file in the output
array explicitly. Do not coach individual trials or adjust scores.
Report both scope compliance and omissions among identified paths. If
an advantage depends on excluding answers that mentioned the known entry,
do not attribute it to discovery. The two studies reuse the same six
cases. They are a sensitivity check rather than a new independent sample.
