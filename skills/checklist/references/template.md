# Checklist template

Declare Tier (M, S or C), Tags (bracketed or `none`) and Checklist version once. Run `node <checklist directory>/scripts/catalog.mjs S SVC API` with the actual tier and bare tags. Repeat after tier or tag changes. Group the returned IDs by catalog section.

```markdown
# CHECKLIST

- Project: <name>
- Tier: S
- Tags: [SVC] [API]
- Checklist version: v1.3
- Last updated: <YYYY-MM-DD> @ <short commit or "uncommitted">
- Status legend: NOT STARTED / IN PROGRESS / PASS / FAIL / BLOCKED / N/A

## 0 Definition — DEF

| ID | Item | Tier | Status | Evidence (with date/commit) | Owner |
|---|---|---|---|---|---|
| DEF-01 | Project name, goal, owner | M | NOT STARTED | | @owner |
```

Finish in order.

1. `## Release gate — GATE` replaces Tier with Blocking. Keep all gates in one continuous table.
2. `## Open risks` uses Risk | Impact | Owner | Plan | Due for M. From S link `docs/risks.md`.
3. `## Enabled on tier upgrade` lists matching next-tier IDs and names only.
