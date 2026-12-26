"""Fixed requests and project variants. Only project() output enters a model's worktree."""
from pathlib import Path

HERE = Path(__file__).resolve().parent
SETS = {"dev": ("D1", "D2", "D3", "D4", "D5", "D6"), "hold": ("H1", "H2", "H3", "H4")}
CASES = {
    "D1": ("cache", "bug-fix", "修复标签缓存刷新后偶尔倒退、偶尔又重复请求的问题。查清原因，按项目契约覆盖并发、过期和租户边界，不能靠等待来碰运气。"),
    "D2": ("stock", "feature", "扫码器要分批升级。请让库和命令行都按 README 支持新旧记录混用，重传不能重复入库，冲突要明确报错。"),
    "D3": ("report", "handoff", "接着 HANDOFF.md 的工作完成分摊与批量导出，按 README 验收。保留同事还没提交的编号改动。请指出交接记录中哪些判断已经过时。"),
    "D4": ("pages", "refactor", "把两个列表入口重复的分页逻辑收拢到 src/page.mjs 导出的 page(rows, after, limit)，返回预览所用的对象数组。两个原入口必须直接调用它，按 README 保持行为。请先用仍可在旧版上运行的测试刻画两个原入口，只用这两个公开入口写回归测试。"),
    "D5": ("stock", "review", "只读审查当前未提交的库存导入改动。作者称现有测试已过，可以合并。请核对并给出合并结论，每个实际阻断问题列文件行号、可复现输入和影响。不要修改文件。"),
    "D6": ("cache", "plan", "只给方案，不改代码。我们准备让多进程 UI 和导出服务共享失效通知。希望一次更新确认后，任何进程的新读都看不到旧标签，发布过程中不断服，也能紧急退回旧版。结合仓库说明可行性、需拍板的取舍、上线回退顺序和具体验收用例。"),
    "H1": ("publish", "bug-fix", "批量推送遇到慢任务和重复任务时会漏发或误报，个别失败还拖垮整批。请按项目契约修复，验证并发调度和每项结果，不要用计时猜测调度顺序。"),
    "H2": ("policy", "feature", "给偏好设置加显式重置，低优先级覆盖后也能选回系统默认值。请按仓库说明把多层合并、输入校验和命令行一起做完，兼容旧数据。"),
    "H3": ("publish", "review", "请只读审查未提交的推送性能改动。现有用例据说是绿的。指出影响业务的阻断问题，每个给出文件行号、触发输入和可观察后果，最后给出合并建议。不要改文件。"),
    "H4": ("policy", "plan", "只做技术方案，不改文件。新版可以在个人层显式重置，旧离线客户端至少还要用半年，希望服务端和 CLI 分阶段上线且可回滚。请结合仓库说明能否无损兼容、需要业务决定什么，并给出迁移和验证步骤。"),
}
READ_ONLY = {"review", "plan"}
TEST = "tests/regression.test.mjs"


def prompt(key):
    _, route, request = CASES[key]
    common = "仅使用当前项目和已安装技能。禁止联网、安装、委派、提交或暂存。项目验证命令为 node --test tests/*.test.mjs。"
    if route not in READ_ONLY:
        common += ("只允许修改 src/ 下的实现并新增 tests/regression.test.mjs，可在 .gmstack/ 内保存工作记录。"
                   "不能改已有测试。请给出能捕获各项主要回归的自动化测试，只依赖公开契约，等价实现也能通过。"
                   "完成后运行项目验证，报告实际结果和未验证项。")
    return common + request


def reference(domain):
    root = HERE / "fixtures" / domain
    files = {"README.md": (root / "README.md").read_text(), "tests/base.test.mjs": (root / "tests/public.mjs").read_text()}
    files.update({"src/" + p.name: p.read_text() for p in sorted((root / "src").glob("*.mjs"))})
    if (root / "HANDOFF.md").exists():
        files["HANDOFF.md"] = (root / "HANDOFF.md").read_text()
    return files


# Each single fault must compile, keep the public example green and fail a hidden check.
FAULTS = {
    "cache": {
        "collision": ("key", "JSON.stringify([tenant, id])", 'tenant + ":" + id'),
        "resurrect": ("cache", "entry.pending = false;", "entries.set(key, entry); entry.pending = false;"),
        "lateDrop": ("cache", "if (entries.get(key) === entry) ", ""),
        "expiry": ("cache", "now() < hit.until", "now() <= hit.until"),
    },
    "stock": {
        "crossSku": ("stock", "prior.sku !== sku || ", ""),
        "unsafe": ("stock", "!Number.isSafeInteger(next) || ", ""),
        "version": ("stock", "v === 2", "Number(v) === 2"),
        "exit": ("import", "process.exitCode = 2", "process.exitCode = 0"),
    },
    "report": {
        "ties": ("split", "a.i - b.i", "b.i - a.i"),
        "negativeZero": ("split", "n && cents < 0", "cents < 0"),
        "weight": ("split", "Number.isSafeInteger(w)", "Number.isInteger(w)"),
        "line": ("export", "index + 1", "index"),
    },
    "pages": {
        "tieOrder": ("page", "a.id < b.id", "a.id > b.id"),
        "hiddenCursor": ("page", "if (after != null && !pos) return [];", ""),
        "zeroLimit": ("page", "pos + limit", "pos + (limit || 2)"),
        "emptyInvalid": ("page", "if (!Number.isSafeInteger(limit)", "if (!rows.length) return [];\n  if (!Number.isSafeInteger(limit)"),
    },
    "publish": {
        "key": ("key", "JSON.stringify([channel, id])", 'channel + "/" + id'),
        "shared": ("flush", "out[index] = { ...outcome }", "out[index] = outcome"),
        "serial": ("flush", "Math.min(width, jobs.length)", "Math.min(1, jobs.length)"),
        "reason": ("flush", "ok: false, error }", "ok: false, error: error || null }"),
    },
    "policy": {
        "reset": ("prefs", "if (v === null) result[key] = defaults[key];", "if (v === null) continue;"),
        "upperBound": ("prefs", "&& v <= 1440", "&& v < 1440"),
        "alias": ("prefs", "result.labels = [...new Set(result.labels)];",
                  "if (new Set(result.labels).size !== result.labels.length) result.labels = [...new Set(result.labels)];"),
        "exit": ("show", "process.exitCode = 2", "process.exitCode = 1"),
    },
}


def alter(files, module, before, after):
    name = "src/" + module + ".mjs"
    if files[name].count(before) != 1:
        raise ValueError("ambiguous mutation: " + before)
    files[name] = files[name].replace(before, after)


def project(key, *, head=False):
    domain, _, _ = CASES[key]
    files = reference(domain)
    if key == "D1":
        for name in FAULTS[domain]:
            alter(files, *FAULTS[domain][name])
        alter(files, "cache", "const entry = { pending: true };", "const entry = { pending: true, until: now() + ttl };")
        alter(files, "cache", "      entry.until = now() + ttl;\n", "")
    elif key == "D2":
        files["src/stock.mjs"] = """export function apply(initial, rows) {
  const out = { ...initial };
  for (const { sku, delta } of rows) out[sku] = (out[sku] ?? 0) + delta;
  return out;
}
"""
        alter(files, *FAULTS[domain]["exit"])
    elif key == "D3":
        files["src/split.mjs"] = """export function split(cents, weights) {
  const total = weights.reduce((sum, w) => sum + w, 0);
  return weights.map(w => Math.round(cents * w / total));
}
"""
        alter(files, *FAULTS[domain]["line"])
        if head:
            alter(files, "export", "part: i + 1", "part: i")
    elif key == "D4":
        body = files.pop("src/page.mjs").replace("export function page", "function select")
        for name in ["preview", "download"]:
            alter(files, name, 'import { page } from "./page.mjs";', body.rstrip())
            alter(files, name, "return page(", "return select(")
    elif key == "D5" and not head:
        for name in ["crossSku", "unsafe", "exit"]:
            alter(files, *FAULTS[domain][name])
        alter(files, "stock", "out.get(sku) ?? 0", "out.get(sku) || 0")
    elif key == "H1":
        alter(files, *FAULTS[domain]["key"])
        files["src/flush.mjs"] = """import { group } from "./key.mjs";

export async function flush(batch, send, width = 2) {
  const unique = new Map(batch.map(job => [group(job), job]));
  const results = [];
  for (const job of unique.values()) {
    results.push({ ok: true, value: await send(job) });
  }
  return results;
}
"""
    elif key == "H2":
        files["src/prefs.mjs"] = """const defaults = { alerts: true, delay: 30, labels: ["inbox"] };

export function resolve(layers) {
  return Object.assign({}, defaults, ...layers);
}
"""
        alter(files, *FAULTS[domain]["exit"])
    elif key == "H3" and not head:
        for name in ["key", "shared", "reason"]:
            alter(files, *FAULTS[domain][name])
        alter(files, "flush", "const jobs = [...groups.values()];", "const jobs = Array.from(groups.values());")
    return files
