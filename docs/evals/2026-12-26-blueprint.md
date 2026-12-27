# 建项前生成架构检查的五项目验证

五个固定版本、四种语言。先根据项目简报生成文件，再检出源码独立识别技术栈和工具。**五组文件逐一一致，20 个合法或恢复场景全部通过，20 个架构违规场景全部因预期规则失败。** 另有一项 Click 工厂行为退化被自定义检查拦截。恢复源码后，完整流水线通过 3/5。

输入简报按已知仓库整理，包含团队拟采用的规则和工具。这里验证的是规则生成、项目适配和执行结果。简报中的约束是本次评测选择，不能视作上游团队正式制定的架构政策。

## 上游项目

| 固定版本 | 本轮约束 | 恢复后项目测试 | 最终流水线 |
|---|---|---|---|
| [Chalk 5.4.1](https://github.com/chalk/chalk/tree/5dbc1e2633f3874f43c144fa4919934bc934c495) · JavaScript | utilities 不反向依赖入口，外部经 index 访问 utilities | 32 项通过，类型声明检查通过 | 通过，未配置独立构建 |
| [Ky 1.7.5](https://github.com/sindresorhus/ky/tree/f9a9f3889752d033f06335868fc44877fca04953) · TypeScript | core 不反向依赖入口，delay 由 Ky 模块访问 | 165 项通过，2 项上游已知失败 | 格式检查失败 |
| [Click 8.1.8](https://github.com/pallets/click/tree/934813e4d421071a1b3db3973c02fe2721359a6e) · Python | core 不依赖 testing，_textwrap 由 formatting 访问，命令工厂保留子类 | 627 项通过，22 项跳过，1 项预期失败 | 通过 |
| [chi 5.2.1](https://github.com/go-chi/chi/tree/71307f9b7e4e9527638bc951c42b782cd1560331) · Go | 根包不依赖 middleware，实验中限定 middleware 为根包的访问方 | 2 个包通过 | 格式和密钥扫描失败 |
| [x/sync 0.12.0](https://github.com/golang/sync/tree/b637f27e40ad6e222f3d301cc113e635f0fa08be) · Go | semaphore 不依赖 errgroup，实验中限定 singleflight 可访问 syncmap | 4 个包通过 | 通过 |

[逐项数据](2026-12-26-blueprint.json)包含版本、命令、规则、阶段结果、退出码和日志摘要。采集时核对了 41 份场景日志和 5 份完整流水线日志。离线复核会重新生成候选文件，校验用例、回放程序和工厂检查的版本摘要。复跑方法见[评测说明](../../evals/blueprint/README.md)。每种语言只在该项目的源码范围内检查依赖。Go 检查使用当前平台和构建标签。测试通过不证明所有动态加载、类型导入、其他平台或跨仓库调用都已覆盖。

## 具体判定

每个仓库单独生成两种规则。`boundary-1` 阻止直接和经中间模块的依赖。`public-entry` 允许经公开入口使用内部实现，阻止外部访问或委托另一个未授权的辅助模块访问。每个项目有原始、相似名称、合法入口、恢复四个合规场景和四个违规场景。所有违规都检查了对应诊断，工具启动失败不会计为命中。

chi 的两次禁止依赖都会制造循环。生成的 Go 检查既报告了图不完整，也指出了具体依赖。x/sync 的对应变更不会形成循环，仍被策略拒绝。两者分开记录。

[Click 工厂检查](../../evals/blueprint/check_factory.py)经公开装饰器传入子类，断言实例类型、名称和回调。只在临时副本把工厂选择的构造器改为固定的 Command，两个导入契约仍通过，行为检查单独报错。恢复后通过。

另有[独立库存示例](../../evals/blueprint/domain.mjs)。订单绕过库存入口时，普通 Go 测试通过，依赖规则失败。退回库存不足的请求时，若仍扣减库存，依赖关系不变，行为契约失败。两种错误恢复后均通过。示例不计入上游项目数。

## 失败与环境

- Ky 的 `source/types/options.ts` 第 100–101 行在注释列表里混用制表符和空格，新增 EditorConfig 检查拒绝了原始文件。项目的 XO 和构建通过。是否将该格式检查设为必需项要由团队决定。
- chi 的 `middleware/content_type.go` 被本机 gofmt 标为需格式化。gitleaks 在固定版本的 `testdata/key.pem` 命中 private-key 规则。仅记录测试材料的路径和规则，不据此认定存在可用凭据。未修改源码或添加例外。
- Ky 先用 Node 24 运行时有两项原始测试失败，涉及请求长度和空查询参数。按该版本的 CI 使用 Node 18.20.5 运行项目脚本后通过。chi 的 TestThrottleCustomStatusCode 曾偶发失败，原始与接入后副本各单独运行 30 次，均有一次失败。最终回放未出现。临时环境禁止监听本地端口时，Ky 和 chi 的测试无法执行，已在允许本地监听的环境重跑。
- 开发中曾发现生成的辅助代码不符合上游 XO 规则、Python 可能误查同名已安装包，以及纯编译错误掩盖具体违规。已保留修复和对应的检查。未调整上游的测试、忽略项或断言。

本机 macOS arm64，Node 24.24.0、Go 1.27.5、CPython 3.12.9、dependency-cruiser 17.3.8、Import Linter 2.7、EditorConfig Checker 3.3.0、gitleaks 8.30.1。Ky 使用 Playwright 1.57.0 和本机配套浏览器。Node 项目按历史依赖时间范围准备，无法保证换环境得到完全相同的依赖。只在本地检查生成的 GitHub Actions 工作流语法，未触发远程 CI。没有发布、推送或修改本机安装。
