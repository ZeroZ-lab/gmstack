# gmstack documentation

Start with [installation and everyday use](../README.md). Run examples in these guides from the repository root unless a project directory is specified.

| Area | Responsibility | Guide |
|---|---|---|
| Daily changes | The host supplies routing guidance. The gm skill selects a workflow and checks project extensions. Plan, test, verify and review share the acceptance criteria. | [Workflows and commands](workflows.md) |
| Project governance | Init preserves existing tooling. Checklist records evidence. Gate evaluates the release candidate. Checkpoints track worktree changes across sessions. | [Skill responsibilities](skill-audit.md) |
| Generated checks | Design and adaptation produce a preview. Evolution compares revisions. Challenges exercise legal alternatives and controlled failures. | [Project rules](project-rules.md) · [By skill](../skills/init/references/generated-checks.md) |
| Development | Offline regression, host-driven evaluation and historical replay have different costs and evidence. | [Testing and evaluation](development.md) |

## Historical records

These records describe their own revisions. Use current skill files for present behavior. Keep existing paths stable because checkers and tests read saved observations directly.

- [Original design](DESIGN.md), [early plans](plans/) and [later plans](../.gmstack/plans/) record decisions and superseded proposals.
- [Study archive](evals/) contains reports, paired results and regression inputs. [Protocols and fixtures](../evals/) describe replay conditions.
- [Adaptive experiment](evals/2026-12-26-adaptive.md) and [local delivery study](evals/2026-12-27-efficiency.md) document earlier candidates. Their costs cannot predict current performance.
- [Onboarding and verification](evals/2026-12-29-onboarding.md) records pinned project checks and isolated preparation timings.
- [Blind trials](evals/2026-12-27-blind.md), [adaptation](evals/2026-12-27-adapt.md), [evolution](evals/2026-12-27-evolution.md) and [challenges](evals/2026-12-27-challenge.md) document the rule generator.
