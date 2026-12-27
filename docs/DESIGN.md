# gmstack 设计草案 v0.1

> 状态：设计已定稿，M0–M3 已实现。决策汇总见第 12 节。skill 正文用英文，本设计文档仍用中文。
>
> M2 偏离原设计的一处：hook 开关没有做成 `setup` 命令，而是用环境变量 `GMSTACK_ROUTING=off`、项目级 `.gmstack/routing`、用户级 `~/.config/gmstack/routing` 三种方式，免得为一个开关多占一个 skill 名额。M3 计划中的路由评测提前做了基础版（`evals/routing.json` + `scripts/eval-routing.mjs`）。
>
> M3 相对原设计的调整：(1) 检查脚本多了 `--show <名字>`，直接输出合并后的 playbook，agent 不再自己拼接；(2) 合并后内置步骤保留原编号，插入的步骤记为 `6a`、`6b`，正文里"第 6 步"这类引用不会错位；(3) 用户级目录用 `~/.config/gmstack/playbooks/`，和路由开关放在一起，而不是 pstack 的 `~/.agents/playbooks/`；(4) 评测分成两套：路由评测（只读，判断选对没有）和流程评测（`evals/flow.json` + `scripts/eval-flow.mjs`，真实执行，按步骤标记统计完成率）。
>
> M1 的 tdd / plan / review / bug-fix 参考了 superpowers（test-driven-development、writing-plans、code-reviewer、systematic-debugging）、mattpocock（tdd、code-review、diagnosing-bugs）和 pstack（tdd、architect、bug-fix、feature）。
> 骨架参考 [pstack-claude](https://github.com/michael-denyer/pstack-claude)，底座是现有的 `checklist-project-init`（工程 checklist v1.2）。

## 1. 目标与非目标

gmstack 的职责是为项目生成可执行的工程流水线。建项前先明确模块职责、允许的依赖方向、兼容性要求和交付条件。团队决定哪些约束属于这个项目，模型在约束内自主选择实现方式。

能由工具判定的约束，优先交给项目现有的 lint、类型检查、架构检查和测试。每条新增的架构规则用一组允许与违规的例子验证，确认本地和 CI 共用的入口能拦截违规。需要判断的事项交给明确的评审人。衡量套件效果时，先看规则能否拦住真实违规、放行合规实现，以及能否在不同项目中重复生成和执行。

**目标**
- 一个入口覆盖 AI 开发全周期：立项初始化 → 日常开发（功能 / 修 bug / 重构 / 调查）→ 审查 → 发布门禁 → 复盘。
- 所有"完成"都以可核验证据为准，证据统一落到仓库里的 `CHECKLIST.md` 和验证报告。
- 项目能覆盖或扩展内置流程，不必 fork 整套。

**非目标**
- 不做多模型、多厂商编排（pstack 的 arena / 多家族审查）。v1 只用 Claude Code 自带的子代理。
- 不做形式化验证、视频、教学类 skill。
- v1 不追求覆盖十几个 harness，只做 Claude Code；Codex 放到后面。

## 2. 从 pstack 借什么、改什么

| pstack 的做法 | gmstack 的取舍 |
|---|---|
| 单入口 `poteto-mode` + SessionStart hook 路由 | **借**：入口 `gm`，同样用 hook 路由 |
| 22 个 playbook | **精简**到 10 个，覆盖初始化和发布门禁这两块 pstack 没有的 |
| 约 25 个 `principle-*` 独立 skill | **改**：原则放进入口 skill 的 `references/principles/`，按路径读取，不占 skill 列表的预算 |
| 证据写在回复和 `.audit/` 决策记录里 | **改**：证据统一写进 `CHECKLIST.md`（项目级、长期）和 `.gmstack/reports/`（单次） |
| 项目级 playbook 放 `.agents/playbooks/`，用 After / Before / Replace 锚点扩展 | **借**，保留同样的锚点语法和一致性检查脚本 |
| 独立审查者，没有就 BLOCKED | **借**，并接到 GATE 门禁上 |
| 可逆操作直接做，不可逆操作停下 | **借**，不可逆清单直接复用 AGENTS.md 里的人工审批列表 |

## 3. 架构：四层 + 项目状态

```
┌──────────────────────────────────────────────┐
│ 入口层   gm（路由器）                          │  判断任务 → 选 playbook → 跑完 → 报告
├──────────────────────────────────────────────┤
│ 流程层   playbooks/*.md                       │  按项目约定执行并跟踪验收结果
├──────────────────────────────────────────────┤
│ 能力层   独立 skill（init / plan / tdd / …）   │  可以被 playbook 调用，也可以单独用
├──────────────────────────────────────────────┤
│ 原则层   references/principles/*.md           │  playbook 步骤按需引用，回复里注明用了哪条
└──────────────────────────────────────────────┘
            ↓ 读写
┌──────────────────────────────────────────────┐
│ 项目状态  AGENTS.md · CHECKLIST.md · verify 入口 │
│          docs/（PRD / ADR / risks）· .gmstack/reports/   │
│          .gmstack/playbooks/（项目级扩展）           │
│          .gmstack/trail/（单次任务决策记录，不提交）   │
└──────────────────────────────────────────────┘
```

项目状态层是 gmstack 和 pstack 最大的区别：pstack 每次会话自带规则；gmstack 把规则、门禁和证据**留在仓库里**，换一个 agent 或一个人来接手，也能按同一套状态继续。

## 4. 入口 `gm` 的职责

1. 区分查询、方案、实施、评审和发布。只读请求保持只读。缺少清单时仍可报告有证据的项目进展，发布门禁保持关闭。
2. 建项前确认职责、依赖方向、工具和验收条件。保留项目中更严格的规定。新增自动化规则须用允许和禁止的真实样例验证。
3. 由模型决定调查工具、实现顺序和代码结构。项目明确要求的流程和测试顺序继续有效。高风险、跨模块和共享契约变更要有可复核的方案。
4. 用项目检查执行可判定的规则。交付前核验最终版本，并由独立审查者检查需求、遗漏和证据。无法完成独立审查时标记阻塞。
5. 保护已有工作和未经批准不得变更的配置。披露失败、缺失和不确定性，不能靠改规则让检查通过。

[九个技能的职责与迁移说明](skill-audit.md)记录了本轮取舍。

## 5. Playbook（v1：10 个）

实施任务保留验收、验证和独立审查。其他流程按目标选取必要步骤。

| Playbook | 何时用 | 和骨架相比的关键差异 |
|---|---|---|
| **init** | 新建项目或接入已有项目 | 先确认工程边界，再生成检查和验收样例 |
| **feature** | 新功能 | 先写验收标准，回填 PRD-02；跨边界时必须走 plan |
| **bug-fix** | 修 bug | 先复现，修完重跑失败用例；附修复前失败、修复后通过的证据 |
| **refactor** | 重构 | 保留基线，比较改造前后的可观察行为 |
| **investigation** | 调查、回答"为什么" | 不改代码，产出结论 + 证据 |
| **prototype** | 有分歧、能跑一下就能决定 | 产物可丢弃，不进 CHECKLIST |
| **review** | 审查一个 diff 或 PR | 独立子代理执行，输出分级问题清单 |
| **gate** | "能发布了吗" | 重新核验 PASS 项，按 GATE 判断，列出阻断项 |
| **progress** | "检查进度" | 默认只读，基于当前证据报告进展和缺口 |
| **handoff** | 暂停、交接、新会话接续 | 写 `.gmstack/trail/` 交接记录；接续时先读它 |

## 6. 能力层

[技能分工](skill-audit.md)列出九个入口、各自保留的判断和交给工具的检查。`deslop` 和 `unslop` 可按需调用。交付使用同一份最终验证证据。

## 7. 原则

[十二条工程原则](../skills/gm/references/principles.md)用于帮助判断风险。编码策略、调试手段和工具选择由实现者按项目决定。验收依据来自项目契约和实际结果。

## 8. 证据模型

延续 checklist v1.2 的证据格式，所有 playbook 共用：

```
<日期或 commit> · <命令> · exit=<码> · <日志路径 | CI 链接 | 文件:行号 | PR 号>
```

- 单次任务的验证报告写入 `.gmstack/reports/verify-<时间戳>-<进程号>.log`（被 .gitignore 忽略）。
- 影响 checklist 条目的结论回填 `CHECKLIST.md`。
- 决策记录写入 `.gmstack/trail/<任务>.md`，默认不提交。

## 9. 项目级扩展

- 项目在 `.gmstack/playbooks/<名字>.md` 里扩展或新增 playbook，frontmatter 写 `extends`（基于哪个内置 playbook）和 `when`（适用于什么请求）。
- 修改语法沿用 pstack：`**After** "原步骤文字"`、`**Before**`、`**Replace**`、`**In**`。
- 附带一个检查脚本 `skills/gm/scripts/check-playbooks.mjs`：内置 playbook 升级导致锚点失效时报错，不允许 agent 猜测插入位置。`--show <名字>` 输出合并后的 playbook。
- 用户级扩展放 `~/.config/gmstack/playbooks/`，先于项目级应用；同名独立 playbook 以项目级为准。
- 引号里的文字必须恰好命中被扩展 playbook 的一个步骤；两个扩展不能 Replace 同一步；Replace 带硬规则的步骤（verify、review、tdd、证据）会打印提示，硬规则照样生效。
- 格式说明见 `skills/gm/references/project-playbooks.md`。

## 10. 打包与分发

以下保留初版设计与历次评测的历史记录。当前支持范围、流程和调用方式以 [README](../README.md) 和各技能正文为准。

- 一个插件 `gmstack`，内含上面的多个 skill，外加一个 SessionStart hook（可关闭）。

### SessionStart hook（参照 pstack）

pstack 的做法：`hooks/hooks.json` 注册 SessionStart，在会话开始、恢复、清空和压缩后（matcher `startup|resume|clear|compact`）运行 `session-start.sh`，向上下文注入一段路由说明：
- 满足以下任一条件时调用入口 skill：改动超过一个文件或改了被别处调用的签名；涉及设计或架构选择；原因未知的 bug 或性能问题。
- 更小的任务（单文件、有明确测试、问答、一行改动）直接做，在真实产物上验证。
- 意图已经很明确时，直接调用对应的 skill（tdd、architect 等）。
- 用户指令（CLAUDE.md、AGENTS.md、直接要求）优先；与其他插件的会话启动指令共存。

gmstack 照此实现，再加一条：仓库根目录有 `CHECKLIST.md` 时，在注入的说明里提示这是一个受 gmstack 管理的项目。**默认开启**；开关放在用户或项目配置里，由 `setup` 类命令切换。
- 仓库结构：

```
.claude-plugin/plugin.json
hooks/session-start.*            # 路由提示
skills/gm/SKILL.md
skills/gm/playbooks/*.md
skills/gm/references/principles/*.md
skills/init/ · checklist/ · plan/ · tdd/ · verify/ · review/ · deslop/ · unslop/
scripts/check-playbooks.mjs
docs/DESIGN.md
```

- 已在 gm-skills 的 `.claude-plugin/external-plugins.json` 里登记为外部插件（只进 Claude marketplace），也可以直接用本仓库自带的 `marketplace.json` 安装。

## 11. 里程碑

| 阶段 | 内容 | 完成标准 |
|---|---|---|
| M0 | 拆分 checklist-project-init 为 init / checklist / verify；搭好 `gm` 入口 + init、gate、progress 三个 playbook | 在一个空目录跑通 init，再跑 gate 能给出阻断项 |
| M1 | feature、bug-fix、review、plan、tdd + 12 条原则 | 在真实项目上完成一次功能、一次修 bug，CHECKLIST 证据齐全 |
| M2 | refactor、investigation、prototype、handoff、deslop、unslop；SessionStart hook | 不点名 skill，直接描述任务就能路由正确 |
| M3 | 项目级 playbook 扩展 + 检查脚本；评测集 | 准备一组典型请求，统计路由正确率和流程完成率 |
| M4 | Codex 支持（可选） | — |

## 12. 决策汇总

- 名字 `gmstack`
- v1 只做 Claude Code
- tdd 自己写，参考 superpowers / mattpocock / pstack
- skill 正文用英文；现有中文 checklist 迁移时翻译
- SessionStart 路由 hook 默认开启，可在配置里关闭（开关见 README "Automatic routing"）
- 入口 skill 名 `gm`（调用形式 `/gmstack:gm`）
- 原则放在 `skills/gm/references/principles/`，不做成独立 skill（理由见第 7 节）

暂无待定项。

## 13. 评测记录

流程评测（`scripts/eval-flow.mjs`）暴露过的问题和对应修改。数字是 sonnet、tinycalc fixture 上的结果，单个用例用 `--repeat 3` 统计。

| 现象 | 原因 | 修改 |
|---|---|---|
| Agent 照着做测试先行，但不调用 `tdd` skill；`count.mjs`、`deslop` 被跳过 | 步骤里"用 X skill"被当成建议 | `gm` 加规则：步骤点名的 skill 必须用 Skill 工具调用 |
| bug 原因一眼可见时直接改代码，跳过回归测试 | `gm` 写着"小改动不需要 playbook"，bug-fix 的 When 写着"原因未证实" | bug 报告一律走 bug-fix；明显的原因在回归测试变红之前也只是假设 |
| 从来不建任务列表，"报告前核对任务列表"从未生效 | headless 下 `TaskCreate` 是延迟加载工具，要先 `ToolSearch` | 每个 playbook 开头加 **Start** 行，写明加载方式；`validate` 检查这一行 |
| `deslop` 以"diff 很小，没什么可清理"为由跳过 | 把 skill 的结论提前下了 | "没什么可做"是 skill 跑完后给的结论；`deslop` 无改动时也要输出一行证据 |
| 撞到 5 小时额度的运行被算成低分 | 评测脚本不区分"失败"和"没跑完" | 两个评测脚本识别为 INCOMPLETE，退出码 3，不计入比率 |
| "新建项目"直接调用 `init` skill，绕过 `gm`：没有任务列表、没有独立审查，还自己跑了 `brew install gitleaks` | `init` 的描述也匹配建项目请求；"装软件前先问"只写在 `gm` 里 | `init` 开头要求先经过 `gm`；`gm`、`init`、`verify` 都写明不准在机器上装软件，缺工具就让那一步 FAIL 并给出安装命令 |
| 评测里的 agent 能在宿主机上做任何事（上面的 `brew install` 就是这样发生的） | 流程评测放开了 Bash，没有隔离 | 两个评测脚本都用 `--settings` 打开 Claude Code 自带沙箱：只能写临时副本、临时目录和评测专用的 npm 缓存，网络只放行 npm registry，禁止退出沙箱重试，沙箱起不来就直接失败；另外拒绝 `sudo`、`brew`、全局安装、`git push`。已实测写家目录、访问其他网站、`brew install` 都被拦下 |
| review 用例里 agent 不派审查子代理，自己审完并注明"不独立" | Claude Code 自带的"除非用户要求，不要派子代理"压过了 review skill 的步骤 | review skill 写明：要求 gmstack 审查，或 playbook 走到独立审查这一步，本身就是派子代理的请求；确实派不了时要标"不独立" |
| investigation 读了 playbook 但从不建任务列表（0/5） | `gm` 写着"问题属于小事，不需要 playbook"，和 investigation 自相矛盾 | 小事只指与本仓库无关的常识问题；关于本仓库的问题走 investigation，包括任务列表。之后在沙箱里又掉到 0/3，于是把"先建任务列表"写进第 1 步本身，回到 2/3，仍不稳定 |

流程评测覆盖全部 10 个 playbook（12 个用例；handoff 分暂停和恢复两例，init 从空仓库开始）。新增的 9 个用例首轮 60/67，修改后 refactor、prototype、review、gate、progress、handoff-pause 各 1 次全过，handoff-resume、init 各 2 次全过，investigation 3 次全过；路由评测仍 15/15。

加沙箱后（0.4.1 + 本轮修改）12 个用例全量跑一次 93/98；修完 review 子代理和 prototype 标记后，review 2 次、prototype 3 次全过，investigation 的任务列表 2/3；路由评测 15/15。

bug-fix 用例（各 3 次）：完成率 79% → 91%（`tdd` 修好）→ 100%（`deslop` 修好，33/33，每步 3/3）。同一版本下 feature 两个用例 20/20，路由评测 15/15。经验：规则写在 agent 动手前最后读到的文件里（playbook 开头）比写在入口 skill 里更管用；能被工具摩擦打断的步骤（延迟加载）要把绕过方法写出来。
