# <img src="./assets/icon.png" width="40" height="40" align="center" alt=""> gmstack

gmstack helps an AI coding agent turn project requirements into checks, make changes within existing boundaries and show which results it verified. Start with a task in an existing repository or define the rules for a new project.

## Install from GitHub

In Claude Code, run these commands and restart or use `/reload-plugins`.

```text
/plugin marketplace add ZeroZ-lab/gmstack
/plugin install gmstack@gmstack
```

For updates use `/plugin marketplace update gmstack`. From a shell you can also run `claude plugin marketplace add ZeroZ-lab/gmstack` and `claude plugin install gmstack@gmstack`.

## Install in DeepSeek Harness

In **Plugins → Add plugin → Install a third-party plugin**, enter `dsh-gmstack`, the GitHub repository URL or a local checkout path. See [package metadata](package.json) for the required DSH version.

DSH uses short names such as `gm` and `plan`. Its routing hook needs `/bin/sh` and is skipped on Windows. Skills remain available.

## Try it locally

```sh
git clone https://github.com/ZeroZ-lab/gmstack.git
claude --plugin-dir /path/to/gmstack
```

Open your project and try one request.

```text
/gmstack:gm explain why the CLI rounds -1.5 incorrectly, without edits
/gmstack:gm fix the rounding bug and keep a regression test
/gmstack:gm add a --json option while preserving default output
/gmstack:gm review the changes since main
/gmstack:gm can we release?
```

For a proposal without edits, ask `/gmstack:plan` for a plan in chat. For design and implementation, start with `gm`. Codex hosts can use the [bundled plugin manifest](.codex-plugin/plugin.json) and the same [skills](skills/gm/SKILL.md).

## Automatic routing

The Claude Code and DSH session hook provides routing guidance in project directories. You can disable it for one session with `GMSTACK_ROUTING=off`, or put `off` in `.gmstack/routing` for a project or `~/.config/gmstack/routing` for your account.

Diagnosis, status and standalone reviews stay read-only. A fix starts with a reproduction. A refactor compares the same behavior before and after. A feature checks the real entry point for each acceptance criterion.

## Skills

### Seven core skills

| Skill | Use it for |
|---|---|
| [gm](skills/gm/SKILL.md) | Choose a [workflow](skills/gm/references/playbook-index.md) and apply project extensions |
| [plan](skills/plan/SKILL.md) | Scope, dependencies, risks and acceptance checks |
| [tdd](skills/tdd/SKILL.md) | Regression evidence and required test-first work |
| [verify](skills/verify/SKILL.md) | Run project checks and inspect actual coverage and results |
| [review](skills/review/SKILL.md) | Independently assess a pinned change and its evidence. Start a standalone review with the [gm review playbook](skills/gm/playbooks/review.md) |
| [init](skills/init/SKILL.md) | Set up or onboard a project with the [gm init playbook](skills/gm/playbooks/init.md) while preserving existing tools |
| [checklist](skills/checklist/SKILL.md) | Track requirements, evidence and approved exceptions |

### On-demand tools

| Skill | Use it for |
|---|---|
| [deslop](skills/deslop/SKILL.md) | Clean up an in-scope diff when needed |
| [unslop](skills/unslop/SKILL.md) | Edit English or Chinese prose on request or by project rule |

## Delivery and follow-up

[Shared delivery](skills/gm/references/delivery.md) keeps one record per task. Finish documentation and cleanup, inspect the whole diff, then verify and independently review the same snapshot. Later edits require renewed evidence. A missing reviewer blocks approval.

- **Local delivery** is opt-in for bounded work on shell hosts without native Skill/Read tools. Ask for it explicitly. [Local rules](skills/gm/references/local.md) retain final checks and independent review. Use full instructions for shared contracts, risk or uncertainty.
- **Long tasks** use [checkpoints](skills/gm/references/checkpoints.md) across modules, agents or sessions. Back up ignored journals before cleaning a checkout.
- **Project playbooks** can [extend a step](skills/gm/references/project-playbooks.md) or define a standalone workflow. Check anchors after upgrades.
- **Release decisions** require current verification, independent review and a complete checklist. A successful [Count](skills/checklist/scripts/count.mjs) only confirms parsing. Without CHECKLIST.md, report available evidence and keep release closed.

## Initializing a repository

[Init](skills/init/SKILL.md) reuses existing commands and documents. On repeat runs it adds only missing content and reports conflicts. A conflicting root CHECKLIST.md stays intact until you agree on a mapping. Protected changes and new ignore rules require approval.

Keep tier, tags and evidence in the root CHECKLIST.md. At M, README holds requirements and decisions, and the checklist holds risks. At S/C, [move the existing content and link to it](skills/init/references/templates.md#document-ownership-and-tier-upgrades). Create .env.example with the first environment setting, CHANGELOG.md with the first real change and ADRs with actual decisions at S/C. Deferred files still have checklist rows. Missing hosting blocks CI setup.

For shared reviews, cite accessible results for the tested revision. If a local log is missing in another checkout, [recheck the evidence](skills/checklist/SKILL.md#recheck) before retaining PASS.

### Check an existing package

Run the [read-only doctor](skills/init/references/doctor.md) from the plugin checkout. It reports runtime pins, CI hints, package scripts and workflow issues. Add `--plan preview.json` to check a proposed command list without installing or executing project tools.

~~~sh
node skills/init/scripts/doctor.mjs --root /path/to/package --json
~~~

For a monorepo with generated entries, run `workspace.mjs discover` to [preview the package map](skills/verify/references/workspaces.md). Review the draft and declare missing dependencies. Use `workspace.mjs plan --since origin/main` to see the affected checks. Use a full run for delivery. When independent checks can safely overlap, `workspace.mjs run --jobs 4` runs up to four packages together and the root last. The default is serial.

[Compare detailed logs](skills/verify/references/verify-contract.md#compare-two-runs) to separate new failures from baseline failures. [Recheck PASS citations](skills/checklist/references/recheck.md) when resuming a review.

## Before the first feature

Tell `gm` what users must be able to do and which dependencies must stay separate. For example, “Build a booking service. Customers can install the query package without write handlers. Rejecting an invalid change leaves the reservation intact.”

[Init](skills/init/SKILL.md) maps those promises to project checks. Review the preview and commands before adoption. Keep existing tools and stricter checks. Confirm that legal examples pass and violations fail for the expected reason.

To preview the read-only package boundary from a checkout, run the following command. It prints the proposed checks without writing project files.

~~~sh
node skills/init/scripts/blueprint.mjs --design <<'JSON'
{
  "stack":"go","tier":"S",
  "requirements":{"portable":"Ship the read side without write handlers."},
  "decisions":[{"name":"lookup","covers":["portable"],"why":"Keep the customer distribution read-only.",
    "modules":{"queries":"schedule","commands":"reservations"}}]
}
JSON
~~~

| Need | Reference |
|---|---|
| Prepare a project | [Design from a request](skills/init/references/design.md) · [Preview a pipeline](skills/init/references/blueprint.md) |
| Use an existing package | [Bind its public API and commands](skills/init/references/adaptation.md) |
| Change a requirement | [Compare approved and proposed checks](skills/init/references/evolution.md) |
| Check a rule | [Try faults and legal alternatives](skills/verify/references/challenge.md) |
| Inspect a generated run | [Verify report contract](skills/verify/references/verify-contract.md) |
| Enable stronger evidence tracking | [Feature pilot](skills/gm/references/feature-pilot.md) · [Release pilot](skills/gm/references/gate-pilot.md) |

## Checking a refactor test against a fault

On an isolated host, use [probe.mjs](skills/gm/scripts/probe.mjs) with reviewed, self-contained Node tests. It runs one baseline and independent temporary variants. Check the failing assertion for each fault. Exit 2 indicates blocked or invalid evidence. This helper does not sandbox untrusted code.

## Develop

From a source checkout, run the offline plugin checks and Node tests.

```sh
npm run validate
npm test
sh -n hooks/session-start.sh
```

The following repository guides include CLI examples, offline Python tests, host setup, live evaluation costs and study limitations.

- [Project rules and previews](https://github.com/ZeroZ-lab/gmstack/blob/main/docs/project-rules.md)
- [Workflows, local delivery, checkpoints and CLI examples](https://github.com/ZeroZ-lab/gmstack/blob/main/docs/workflows.md)
- [Development and evaluation](https://github.com/ZeroZ-lab/gmstack/blob/main/docs/development.md)
- [Architecture and historical records](https://github.com/ZeroZ-lab/gmstack/blob/main/docs/README.md)

Originally part of [gm-skills](https://github.com/ZeroZ-lab/gm-skills). See [LICENSE](LICENSE).
