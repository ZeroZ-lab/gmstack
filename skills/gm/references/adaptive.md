## Adaptive execution

Use compact execution only for a clear, local change with one known verification entry and no pilot request, plan-document trigger or unresolved risk. Otherwise follow the full workflow above. Return to it immediately if scope grows, a check is ambiguous or a new dependency appears. Keep every step, approval, evidence and independent review requirement.

- Track step IDs in session. Batch independent reads by phase. Start feature reads with known identifiers and a narrow window (`-s name,caller -C 3 --max-bytes 12000`). Expand only where a definition, caller or test is unclear. Bare files need identifiers. Use numeric ranges only with known line counts. Follow the normal fallback for incomplete reads.
- Reuse one executable probe when a regression test exercises the exact public interface. Run it separately at each required checkpoint. Preserve red and green logs, real-entry evidence and refactor baseline comparisons. Add coverage for any missing behavior.
- Read status, staged and unstaged diffs, new in-scope files, diff checks, snapshot IDs and missing cleanup rules together. Refresh after edits. Run full verification alone.
