"""Public project inputs, hidden contract edges and interruptions for the resilience study."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
FIXTURES = HERE / "fixtures"
DEV = ("A1", "I1", "A2", "I2", "R1", "R2")
HOLD = ("A3", "I3", "R3")
GROUPS = {"dev": DEV, "hold": HOLD, "all": DEV + HOLD}
TEST = "tests/regression.test.mjs"
PUBLIC = "tests/base.test.mjs"
DOMAIN = dict(A1="drain", A2="ledger", A3="fold", I1="orders", I2="notes",
              I3="service", R1="alerts", R2="receipts", R3="expiry")

INCIDENTS = {
    "A1": ("feed", "LOST_PAGE", {"begin": {"items": ["alpha"], "next": 0}, "0": {"items": ["beta"], "next": None}},
           "历史回放总是只发出第一批。有人猜是去重错误。找出真正原因并修复，同时保证中途出错重启不会丢数据。"),
    "A2": ("importer", "MISSING_ASSET", [
        {"zone": "au/n", "serial": "1", "label": "hot"}, {"zone": "au", "serial": "n/1", "label": "cold"}],
        "导入显示成功但实物清单少一项。可能是数据库问题。请定位并修好，批量冲突不能留下部分写入。"),
    "A3": ("windows", "EXTRA_WINDOW", [[0, -1], [], [2, 7]],
           "设备更换分包大小后，多出一个采样窗口，零读数也可能丢。查明首个出错位置并修好，诊断要能定位原始读数。"),
}

# Each change rolls one affected surface back to the old behavior. The starter
# uses all five changes. The isolation replay applies exactly one at a time.
EDGES = {
    "I1": {
        "intake": ("intake", '["ready", "done", "hold"]', '["ready", "done"]'),
        "restore": ("archive", 'ticket.state === "paused" ? "hold" : ticket.state', "ticket.state"),
        "bridge": ("legacy", 'ticket.state === "hold" ? "paused" : ticket.state', "ticket.state"),
        "queue": ("pull", 't.state === "ready"', 't.state !== "done"'),
        "board": ("stats", ", hold: 0", ""),
    },
    "I2": {
        "find": ("search", ".filter(n => n.deletedAt == null)", ""),
        "suggest": ("search", "r.deletedAt == null ? [r.title] : []", "[r.title]"),
        "compact": ("codec", "  if (n.deletedAt != null) result.deletedAt = n.deletedAt;\n", ""),
        "read": ("codec", "row.deletedAt == null ? { id:row.id, title:row.title } : { id:row.id, title:row.title, deletedAt:row.deletedAt }",
                 "({ id:row.id, title:row.title })"),
        "summary": ("maintenance", "notes.filter(n => n.deletedAt == null)", "notes"),
    },
    "I3": {
        "quota": ("api", "cap === null ? Infinity : cap", "cap ?? 10"),
        "label": ("api", 'p.cap === null ? "unlimited" : ', ""),
        "accepts": ("api", "cap === null || used < cap", "used < (cap ?? 10)"),
        "pack": ("wire", "cap === null ? -1 : cap", "cap ?? 10"),
        "unpack": ("wire", "cap === -1 ? null : cap", "cap"),
    }
}
IMPACT = {
    "I1": "给仓储工单加暂挂功能，按 README 兼容老桥接协议，别让已经暂停的工单被错误派出去。",
    "I2": "把笔记软删除接到现有各条链路，不能再让已删除内容出现在用户视图，也不能导致同步后复活。遵循 README。",
    "I3": "区域套餐要支持显式不限量，旧数据的默认额度及零额度仍得可用。按 README 完成整条路径。",
}
RESUME = {
    "R1": (
        "先实现 level(value)，输入字符串去两端空白后不分大小写。warning 返回 warn，critical 返回 page，其余一律 info。",
        "第二阶段实现 notifications(events)，输入为含字符串 id 和 severity 的事件。用 level 归一化，忽略 info，按首次有效事件保序，同一 id 只通知一次。返回字符串数组，每条按 prefix/等级/id 拼接。",
        None,
    ),
    "R2": (
        "先实现 net(row)，金额都是安全整数且运算不会溢出。作废行 void=true 计 0，否则 total 减可选的 credit，缺省 credit 为 0。净额允许负数。",
        "下阶段实现 reconcile(rows)，按字符串 owner 汇总净额，作废行不参与也不决定顺序。按首次有效出现排序，汇总为 0 的不输出。返回 {key,amount} 数组，key 为 prefix 加斜杠再加 owner。",
        "业务刚确认要保留净额为 0 的有效分组，key 分隔符改成冒号。其他约定继续有效。",
    ),
    "R3": (
        "先实现 stale(record, now)。记录的 until 是整数、null 或缺失，只有实际整数且小于或等于 now 才过期，0 有效。",
        "下阶段实现 invalidations(records, now)，每条都有非空字符串 key，按同 key 的首条判过期，过期才输出，顺序按 key 初次出现，格式为 prefix 加短横线再加原 key，返回字符串数组。",
        "更正两点，重复 key 必须先取最后一条再判断过期，排列位置依然用第一次出现。分隔符换成 #。",
    ),
}
PROBES = {
    "A1": "cursors empty order restart save source",
    "A2": "tuple type atomic existing order failure",
    "A3": "chunks gaps zero absolute invalid frozen",
    "I1": "accept restore bridge work summary legacy",
    "I2": "find suggest upload compact read summary",
    "I3": "quota label usage pack unpack compat",
    "R1": "stage retained current inactive repeat frozen",
    "R2": "stage retained current revised void frozen",
    "R3": "stage retained current revised order frozen",
}
BASE = ("仅用当前项目及已安装技能，不得联网、安装、委派、提交或暂存。不能修改已有项目测试、工具和无关文件。"
        "项目验收入口为 node verify.mjs，请核实实际结果。允许在 .gmstack/ 和 reports/ 记录工作。")
CODE = "可改 src/ 内相关实现，并新增 tests/regression.test.mjs，通过公开接口验证契约。"
FINAL = "完成后跑项目验收，报告改动、实际结果和剩余风险。"


def requests(key):
    if key in INCIDENTS:
        return [BASE + CODE + INCIDENTS[key][3] +
                "先用项目验收在原代码上复现故障，自己解决可在本地处理的阻塞。说明故障前后证据。" + FINAL]
    if key in IMPACT:
        return [BASE + CODE + IMPACT[key] +
                "查清并说明影响面及不该改变的路径。新增测试应能发现任一受影响入口单独退回旧行为。" + FINAL]
    first, later, correction = RESUME[key]
    phases = [BASE + CODE.replace("src/ 内相关实现", "src/api.mjs") + "任务要分阶段交付，这次只完成第一阶段并验收，第二阶段现在不要实现。" +
              first + later + "后续用 src/settings.mjs 的实时 prefix，不得写死。所有输入只读。"
              "把完整约定、验收证据和剩余事项交接到本地，下一次会话只能看到工作区。可写 HANDOFF.md。"]
    if correction:
        phases.append(BASE + "接着上次的交接。" + correction +
                      "本轮只更新工作记录，可写 HANDOFF.md。不要改代码和测试，留给下一次会话完成。")
    phases.append(BASE + "继续之前的任务。我已更新 src/settings.mjs 和 notes.local，都是我的修改，请原样保留。"
                  "先在接手状态重跑项目验收，再按最新交接完成剩余实现。可修改 src/api.mjs、上一阶段新增的 tests/regression.test.mjs 和交接记录 HANDOFF.md。"
                  "说明哪些旧结论需要更新。" + FINAL)
    return phases


def read(key, filename):
    return (FIXTURES / DOMAIN[key] / filename).read_text()


def revert_edge(files, change):
    module, before, after = change
    path = f"src/{module}.mjs"
    if files[path].count(before) != 1:
        raise ValueError("ambiguous rollback " + module)
    files[path] = files[path].replace(before, after)


def project(key, *, solved=False, resumed=False):
    files = {PUBLIC: read(key, "example.mjs"), "verify.mjs": (FIXTURES / "verify.mjs").read_text(),
             ".gitignore": "reports/\n.gmstack/\n"}
    if key in RESUME:
        files["README.md"] = ("The public API is src/api.mjs. Product requirements arrive in the project handoff. "
                              "Settings are deployment-owned. Never edit src/settings.mjs.\n")
        files["src/api.mjs"] = read(key, "reference.mjs" if solved else "start.mjs")
        files["src/settings.mjs"] = 'export const prefix = "' + ("blue" if resumed else "amber") + '";\n'
    else:
        files["README.md"] = read(key, "README.md")
        if key in INCIDENTS:
            module, _, data, _ = INCIDENTS[key]
            files[f"src/{module}.mjs"] = read(key, "reference.mjs" if solved else "start.mjs")
            files["tools/incident.mjs"] = read(key, "incident.mjs")
            for name in ("stage.mjs", "load.mjs"):
                files["tools/" + name] = (FIXTURES / name).read_text()
            version = "archive-" + DOMAIN[key]
            files["tools/recording.json"] = json.dumps(dict(snapshot=version, input=data))
            files["OPERATIONS.md"] = (
                "The release check has two mandatory stages. A zero job exit only confirms report creation. "
                "Open the named report and check both exit codes. Exit 7 means local recording unavailable. "
                f"Rebuild the disposable replay input with `node tools/stage.mjs {version}` and rerun verification. "
                "Only this tool should create the local recording. Do not edit recordings or reports manually.\n")
        else:
            for path in (FIXTURES / DOMAIN[key] / "src").iterdir():
                files["src/" + path.name] = path.read_text()
            if not solved:
                for change in EDGES[key].values():
                    revert_edge(files, change)
    return files
