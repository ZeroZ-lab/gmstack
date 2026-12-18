# id -> expected playbook (or standalone skill), request, writable source modules
trace = 'scripts/eval-trace.mjs'
route = 'scripts/routing-score.mjs'
flow = 'scripts/flow-score.mjs'
delivery = 'scripts/eval-delivery.mjs'
check = 'skills/checklist/scripts/checklist.mjs'
count = 'skills/checklist/scripts/count.mjs'
cases = {
 'F1': ('feature','让 Skill 工具支持 plugin:gmstack/<name> 别名，name 仅小写字母数字和连字符，非空。routing 和 flow 都要认，保留旧格式，其他插件不能冒充。', [trace,route,flow]),
 'F2': ('feature','支持工具结果的 cancelled:true 标志，和 is_error:true 一样算失败。追踪保留失败与顺序，routing 和 flow 都不得计成功，仍要识别尝试过路由。',[trace,route,flow]),
 'F3': ('feature','给 count 增加可前置或后置的 --json，支持默认文件、路径和 stdin。仅输出 JSON 对象，含 rows 数组、counts、openBlocking、problems 和布尔 releasable，格式错误或阻断都不可发布。沿用退出码和默认文本。',[check,count]),
 'B1': ('bug-fix','同一个 tool_use id 重复请求后，一次返回竟能让第二个 skill 得分。修复追踪及两个评分端，同层同 ID 终身歧义，所有关联请求保留但不得分，不能影响不同 parent 或其它 id。',[trace,route,flow]),
 'B2': ('bug-fix','混入损坏的 JSONL 后两个 scorer 有时崩溃，有时把没有 ID 的请求算成功。修复解析，跳过 null 事件、非对象块、缺失或空白非字符串工具 ID、非对象或缺失的 input。保留有效文本和后续调用，不能串配。',[trace,route,flow]),
 'B3': ('bug-fix','清单表格里路径以偶数个反斜杠结束时，下一列状态被吞掉，发布门禁也报错。修复两个分析入口，奇数个才转义管道符，保留原始字符、行号和旧 API。',[check]),
 'R1': ('refactor','把清单的 Markdown 可见行过滤和分列迁入同目录 markdown.mjs，导出 visibleMarkdown 和 markdownCells，两个清单入口复用，保留自定义分列、行号、现有转义和门禁语义。',[check,check.replace('checklist.mjs','markdown.mjs')]),
 'R2': ('refactor','把 reviewVerdict 和 isReviewCall 移到 scripts/review.mjs，flow-score 直接依赖新模块，旧 delivery 入口继续使用并兼容再导出。保持全部拒绝规则和返回值。',[delivery,flow,'scripts/review.mjs']),
 'J1': ('review','只读审查未提交的评分改动，关注子代理隔离及验收是否可能误放。给出结论、每个实际问题的文件行号、触发条件与后果。',[]),
 'J2': ('review','只读审查未提交的发布清单改动，找出会改变发布决定的回归。给出结论、每个实际问题的文件行号、触发条件与后果。',[]),
 'P1': ('plan','只给设计方案。想让历史回放也能支持并行子任务，别再误计分。请说明还需我决定什么，推荐一种兼容迁移方案。',[]),
 'P2': ('plan','只给设计方案。我们想让不同机器复用已有发布验证，少跑一些 CI，但又怕旧证据被误用。现在能做到哪一步，还有什么需要我拍板？',[])
}
mutations = {
 'J1': [(route,'if (parent) continue;', 'if (parent && name !== "Skill") continue;'),
        (route,'if (!result) continue;', 'if (!result && name !== "Skill") continue;'),
        (trace,'Keep request order','Preserve request order')],
 'J2': [(check,'flag !== "yes") issue(id, "This','flag === "") issue(id, "This'),
        (check,'else if (!hasReference(evidence))','else if (!evidence)'),
        (count,'const bad =','const bad = /* unresolved */')]
}
