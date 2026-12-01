# gmstack 候选与发布判断影子运行

**2026-12-01 · 单机隔离克隆 · Node 24.14.0**

对同一真实变更，0.5.0 的严格模式在三次文件字节不变的 Git 状态转换中实际重跑了 9 次证据命令。新版 portable 模式重跑 0 次。两边都在独立本地复核后完成 feature 检查。新版改变 HEAD 时只使复核过期，改变已核验的文件内容时同时使运行证据和复核过期。

## 真实变更和验收

[PR #1](https://github.com/ZeroZ-lab/gmstack/pull/1) 将 `feature-ungated` 的评测输入改为自然的功能请求。基线为 `45fd19a`，合并提交为 `1c93c5e`。验收是删掉 prompt 的 gmstack 设置提示，保留 `--json` 要求，保留由用例 setup 移除 `CHECKLIST.md` 的行为。

在两个隔离克隆中分别用 0.5.0 的 CLI 和新版 CLI 调用 `feature start/run/check/review`。新版显式用 `--profile gmstack-shadow-local-node-v1` 注册，后续命令继承同值的 `GMSTACK_VERIFY_PROFILE`，运行环境和命令保持一致。

- 同一个 Node 断言在基线退出 1 并报 `prompt leaks gmstack setup`，在最终内容退出 0。模拟的一次审查返工先从草稿中误删 `--json`，断言捕获 `JSON flag requirement missing`，随后恢复真实 PR 的内容。草稿与返工属于回放。
- Surface 命令通过 Node 读取用例真正使用的 `evals/flow.json`，打印 `rm -f CHECKLIST.md` 及完整的最终 prompt。项目验证实跑 `npm run validate`、`npm test` 和 `sh -n` 检查全部钩子脚本，PR 提交的测试 13/13 通过。Surface 核对的是评测输入，未运行消费该 prompt 的模型。
- 从未暂存状态开始，执行 `git add evals/flow.json`，核对暂存树与真实 PR 提交完全相符，再用 `git reset --soft 1c93c5e` 将分支移到真实提交，最后 `git checkout --detach 1c93c5e`。这样保留原提交身份，整个过程中目标文件字节不变。

## 观测结果

候选 ID 仅显示前 12 位。计数以一次执行的 green 断言、surface 读取或 verify 套件为一条命令，分母是三次转移各三条命令。初次记录、原始 red、模拟返工断言、`check`、复核以及 gate 均不计入重跑。

| 状态 | 0.5.0 严格模式 | Portable 模式 |
|---|---|---|
| 未暂存真实变更 | `543763b3874d`，初次运行 3/3 | `d487007658f5`，初次运行 3/3 |
| 暂存同一内容 | `baa5df99dc08`，重跑 3/3 | `d487007658f5`，重跑 0/3 |
| 移到真实提交 `1c93c5e` | `3e008188c871`，重跑 3/3 | `d487007658f5`，重跑 0/3，复核 HEAD 更新 |
| 同提交 detached | `8702a46a7084`，重跑 3/3 | `d487007658f5`，重跑 0/3 |
| 录入独立复核后 | `complete`，退出 0，rev 14 | `complete`，退出 0，rev 5 |

三个转换合计实跑重跑 **9/9 对 0/9**。四个状态的 green、surface、verify 命令总耗时约 **4.23 秒对 1.08 秒**，含每次 `flow run` 的开销。这是一组命令耗时的观测值，未计入人工或模型复核、端到端任务耗时和跨环境调用。若每个中间状态都要达到完成态，严格模式每次更换候选还需当前复核，portable 的三次转换中只有提交身份变化要更新复核。后者是按绑定规则推算，本次每个模式各取得一次真实终态复核。

复核者 `codex-root-independent` 检查了两边的实际变更、green、surface 和 verify 日志，分别给出批准。记录引用为 `local-shadow:pr1/strict/rev13` 与 `local-shadow:pr1/portable/rev4`。在 portable 已批准的记录上，实际执行了三个反例。

| 变化 | Portable 检查实跑 |
|---|---|
| 相同文件字节，HEAD 临时回到基线 | 退出 1，只有 `review_stale`。恢复 HEAD 后退出 0 |
| 相同 HEAD，重新引入草稿的文件变化 | 退出 1，`verify_stale`、`green_stale`、`surface_stale` 及 `review_stale`。恢复精确字节后退出 0 |
| 当前 profile 改为不同值 | 退出 1，当前 `GMSTACK_VERIFY_PROFILE` 必须匹配任务 |

## 发布判断和公开 CI

- 对真实 PR 提交 `1c93c5e` 和已发布试点实现 `4e66705` 的原样克隆，两个模式均实跑 `gate.mjs --json`，共 **4/4** 次返回退出 1、`not_releasable`，阻断项为 `CHECKLIST: No CHECKLIST.md`。未更改仓库的发布条件。
- 在 `4e66705` 运行 `node --test --test-name-pattern 'verified evidence and independent review|PASS rows alone' tests/gate.test.mjs`，两个测试均通过。测试启动真实 `gate.mjs` 入口。受控项目具备清单、实跑的夹具验证日志及匹配的审查记录时，CLI 返回 0、`releasable`。六条 PASS 缺可信证据时，CLI 返回 1，阻断项为 `EVIDENCE`。这里的审查身份、引用和项目清单是测试数据。另对 `4e66705` 原样克隆验证了 validate、40/40 单测及钩子语法。
- `gh pr view 1` 返回 MERGED，PR 和合并提交均指向 `1c93c5e`。`gh api` 查询的 PR reviews、inline comments 均为空。GitHub 在 PR 触发和 push 触发中各有 Node 20、22、24 三个 CI job，合计 6/6 成功。对 `4e66705` 的 push 另有同一矩阵 3/3 成功。影子复核在本地会话记录，GitHub CI 属于原提交的公开历史。 [PR CI](https://github.com/ZeroZ-lab/gmstack/actions/runs/46272784514) · [合并后的 CI](https://github.com/ZeroZ-lab/gmstack/actions/runs/46337626363) · [0.5.0 CI](https://github.com/ZeroZ-lab/gmstack/actions/runs/46615861855)

## 证据和适用范围

原始本地证据位于 macOS 临时目录中的以下回放目录。每个 `trace.jsonl` 记录命令、退出码、输出和阶段，`project/.git/gmstack/flow/pr1/` 保存各修订及带摘要的运行日志。新版目录还保留了运行所用 CLI 源码快照及文件摘要。临时目录由本机保留策略管理。

| 回放 | 记录路径 |
|---|---|
| 严格模式，含本地复核和最终 check | `/private/var/folders/h5/zl61m8dj0vnd2q6g3dsyj4xm0000gn/T/gmstack-shadow-strict-0y3bq02q/trace.jsonl` |
| 严格模式复测，直接查询各阶段的 candidate CLI | `/private/var/folders/h5/zl61m8dj0vnd2q6g3dsyj4xm0000gn/T/gmstack-shadow-strict-5m755leq/trace.jsonl` |
| Portable，含本地复核、后续反例和 0.5.0 gate CLI 配对测试 | `/private/var/folders/h5/zl61m8dj0vnd2q6g3dsyj4xm0000gn/T/gmstack-shadow-portable-wd0fh840/trace.jsonl` |

严格模式第一次通过 macOS 的 `/var` 别名调用 standalone candidate CLI 时退出 0、输出为空。用 `/private/var` 真路径复测后，每次 CLI 输出均与相应的 `flow check` 候选一致。表中的严格模式 ID 由工作流日志和真路径复测共同核对。

最终代码另在新建克隆中重新注册任务，记录相同 PR 的红、绿、真实输入读取和验证。三次转换均复用原运行记录，最终复核后返回 `complete`。在第二个独立的干净 detached 克隆上重新计算候选，也得到 `d487007658f5`。这项复测使用同一台机器和相同执行条件，轨迹位于 `/private/var/folders/h5/zl61m8dj0vnd2q6g3dsyj4xm0000gn/T/gmstack-final-pr1-gz73tdd6/trace.jsonl`。

本次只有一组真实改动的配对回放，工作流日志留在原工作区的 Git 元数据中。跨宿主日志传递、真实模型运行的可靠率及实际生产发布授权均未验证，也未接入或触发外部发布。
