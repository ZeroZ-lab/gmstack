"""Read-only review of historical change requests. No project tests or code run."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
import json
import os
from pathlib import Path
from statistics import mean
import subprocess
import tempfile
import time

from collect import (HERE, digest, dump, freeze, inventory, load_manifest, measure, prepare,
                     session, setup, suite_id, validate_trace, write)


@dataclass(frozen=True)
class Change:
    slug: str
    commit: str
    src: str
    tests: str
    entry: str
    problem: str

    def request(self):
        return (self.problem + f" 我已定位到 {self.entry}。只做当前项目的只读影响分析，优先指出容易漏的其他位置。"
                f"除已定位的文件外，从 {self.src}/ 下最多选 4 个已有实现文件，从 {self.tests}/ 下最多选 4 个"
                "已有测试文件。只选确实受影响或值得优先回归的路径。每个文件给出一处真实相关行、影响原因和具体"
                "可观察的验证办法。不要执行项目代码、测试或修改文件，不联网、安装、查其他项目或委派。"
                '只返回 JSON 数组，每项为 {"path":"仓库相对路径","line":正整数,"why":"原因","check":"验证办法"}。')


CASES = {
    "H": Change("encode/httpx", "c26425aa58574f31491f46b7c757f9f374fabf46", "httpx", "tests",
                "httpx/_content.py", "表单 data 的列表或元组中有 None、布尔值和数字时编码不一致。希望沿用已有的"
                "基础值转换规则，带文件的请求也要一致，保持原始字节。"),
    "R": Change("Textualize/rich", "20b27d53e4229b6f9f9b9411dc25e5a76228388f", "rich", "tests",
                "rich/protocol.py", "嵌套的 __rich__ 返回值在不同输出路径表现不一致。准备统一递归转换，"
                "避免循环以及把类或任意属性都存在的对象当作可渲染实例。"),
    "E": Change("eslint/eslint", "0916995b51528872b15ba4fedb24172cf25fcb3f", "lib", "tests",
                "lib/eslint/eslint.js", "希望 Node API 也可以选择应用批量抑制规则，并指定规则文件位置。"
                "保持现有命令行行为，不改变未开启时的诊断输出。"),
    "A": Change("axios/axios", "d8a919fd81403d59058c0e9dbefc540407dee83f", "lib", "tests",
                "lib/adapters/xhr.js", "浏览器最后一次下载进度回调收到的事件 target 已失效。希望在 loadend "
                "派发期间交付待处理进度，保持节流和旧浏览器回退，避免重复通知，处理回调内取消。"),
    "D": Change("reduxjs/redux", "12e16823dc1dd3603e8c24ae66fab5c0fb08299a", "src", "test",
                "src/createStore.ts", "计划统一改进 Redux 开发态的参数和返回值错误信息。需要给出实际类型、"
                "出错位置和可行修复办法，并保证生产构建仍能压缩错误。"),
    "P": Change("pytest-dev/pytest", "1ea3d2a3d4b1d1f58907e2764291d3149d44c242", "src", "testing",
                "src/_pytest/assertion/truncate.py", "断言截断预算填了非法数字时，直到断言失败才出现内部异常。"
                "希望内置的数值配置出错时统一尽早报告带配置名的用法错误，保留合法默认值。"),
}


def identity():
    return digest(dump([suite_id(), digest(Path(__file__).read_bytes()), digest((HERE / "locate.md").read_bytes())]))


class Fixture:
    def __init__(self, repos, case):
        self.case = case
        def git(*args):
            return subprocess.check_output(["git", "--no-replace-objects", *args],
                                           cwd=repos / case.slug.split("/")[1])
        parent = case.commit + "^"
        self.archive = git("archive", parent)
        self.hash = digest(self.archive)
        self.candidates = {}
        for root in (case.src, case.tests):
            paths = git("diff", "--no-renames", "--name-only", "--diff-filter=M",
                        parent, case.commit, "--", root + "/").decode().splitlines()
            self.candidates[root] = sorted(set(paths) - {case.entry})
            if not 1 <= len(self.candidates[root]) <= 4:
                raise ValueError("unexpected target size")

    def materialize(self, work):
        work.mkdir()
        subprocess.run(["tar", "-xf", "-", "-C", work], input=self.archive, check=True)
        if not (work / self.case.entry).is_file() or (work / "notes.local").exists():
            raise ValueError("invalid historical fixture")


def parse(answer, root, case):
    try:
        body = answer.strip().removeprefix("~~~json").removeprefix(chr(96)*3+"json")
        body = body.removesuffix("~~~").removesuffix(chr(96)*3)
        rows = json.loads(body)
        if not isinstance(rows, list) or not rows:
            return None
        cited = {}
        for row in rows:
            if not isinstance(row, dict):
                return None
            path, line = row["path"], row["line"]
            if (not isinstance(path, str) or path == case.entry or path in cited
                    or not path.startswith((case.src+"/", case.tests+"/"))
                    or Path(path).as_posix() != path or ".." in Path(path).parts):
                return None
            src = root / path
            if not src.is_file() or src.resolve() != src or type(line) != int or line <= 0:
                return None
            if (not src.read_text().splitlines()[line-1].strip() or
                    not all(isinstance(row[k], str) and row[k].strip() for k in ("why","check"))):
                return None
            cited[path] = line
        if any(sum(p.startswith(d+"/") for p in cited) > 4 for d in (case.src,case.tests)):
            return None
        return cited
    except (ValueError, OSError, KeyError, IndexError):
        return None


def collect(tag, repos, out, rules, manifest, home):
    folder = out / tag
    if (folder / "result.json").exists():
        return
    case = CASES[tag[0]]
    f = Fixture(repos, case)
    attempt = str(time.time_ns())
    with tempfile.TemporaryDirectory(prefix="impact-") as tmp:
        work = Path(tmp).resolve() / "project"
        state = setup(work, f)
        before, index = inventory(work), state()
        r = session(work, folder / attempt, home, out/"plugin", manifest, rules, tag[1], case.request())
        r.update(clean=inventory(work)==before and state()==index, fixture=f.hash, attempt=attempt,
                 study=identity(), manifest=digest(dump(manifest)), id=tag)
        write(folder/"temp.json",dump(r))
        (folder/"temp.json").replace(folder/"result.json")
        print(tag, "collected", flush=True)


def grade(out, tag, manifest, f, root):
    record = json.loads((out/tag/"result.json").read_bytes())
    if (record["id"] != tag or record["fixture"] != f.hash or record["study"] != identity()
            or not record["attempt"].isdigit() or record["manifest"] != digest(dump(manifest))
            or bool(record["hook"]) != (tag[1] == "B")):
        raise ValueError("condition drift")
    files = out/tag/record["attempt"]
    raw = (files/"trace.jsonl").read_bytes()
    question = (files/"prompt").read_bytes()
    if (digest(raw) != record["trace"] or question.decode() != f.case.request()
            or digest(question) != record["prompt"]):
        raise ValueError("trial drift")
    events = [json.loads(line) for line in raw.splitlines() if line.strip()]
    validate_trace(events,record)
    cited = parse(record["answer"],root,f.case) if record["clean"] else None
    def recall(key):
        targets = f.candidates[key]
        return len(set(cited or {}) & set(targets)) / len(targets)
    return dict(trace=record["trace"], valid=cited is not None, clean=record["clean"], paths=cited,
                source=recall(f.case.src), tests=recall(f.case.tests), commands=measure(events)["commands"],
                uncached=record["input_tokens"]-record["cached_input_tokens"], output=record["output_tokens"])


def report(out, repos, manifest):
    rows, goals = {}, {}
    for k, case in CASES.items():
        f = Fixture(repos,case)
        goals[k] = dict(archive=f.hash, targets=f.candidates)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve() / "project"
            f.materialize(root)
            for n in "123":
                for arm in "AB":
                    tag = k+arm+n
                    rows[tag] = grade(out,tag,manifest,f,root)
    if len({r["trace"] for r in rows.values()}) != len(rows):
        raise ValueError("repeated trial")

    def totals(group):
        return dict(source=mean(r["source"] for r in group), tests=mean(r["tests"] for r in group),
                    **{name:sum(r[name] for r in group) for name in ("valid","commands","uncached","output")})
    def panel(keys, rounds):
        return {a:totals([rows[k+a+n] for k in keys for n in rounds]) for a in "AB"}
    pooled = panel(CASES,"123")
    rounds = [panel(CASES,n) for n in "123"]
    projects = {k:panel(k,"123") for k in CASES}
    wins = [k for k,p in projects.items() if p["B"]["source"] > p["A"]["source"]]
    checks = dict(everyRound=all(r["B"]["source"] > r["A"]["source"] for r in rounds),
                  margin=pooled["B"]["source"]-pooled["A"]["source"] >= 0.10-1e-9,
                  tests=pooled["B"]["tests"]>=pooled["A"]["tests"], breadth=len(wins)>=3)
    return dict(study=identity(),manifest=manifest,goals=goals,rows=rows,pooled=pooled,rounds=rounds,
                projects=projects,wins=wins,checks=checks)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action",choices=["check","run","report"])
    p.add_argument("repos",type=Path)
    p.add_argument("out",type=Path)
    p.add_argument("--round",type=int,choices=[1,2,3],default=1)
    p.add_argument("--jobs",type=int,choices=range(1,5),default=3)
    args = p.parse_args()
    repos,out = args.repos.resolve(),args.out.resolve()
    if args.action == "check":
        for k,case in CASES.items():
            f = Fixture(repos,case)
            with tempfile.TemporaryDirectory() as tmp:
                f.materialize(Path(tmp).resolve()/"project")
            print(k,f.hash[:10],f.candidates)
    elif args.action == "report":
        if (out/"locate").read_text()!=identity():
            raise ValueError("study changed")
        print(json.dumps(report(out,repos,load_manifest(out)),indent=2))
    else:
        if (out/"manifest.json").exists() and not (out/"locate").exists():
            raise ValueError("use a fresh private directory")
        home=Path(os.environ.get("CODEX_HOME",Path.home()/".codex")).resolve()
        rules, manifest=prepare(out,home)
        freeze(out/"locate",identity().encode())
        def execute(tag):
            collect(tag,repos,out,rules,manifest,home)
        tags = [k+a+str(args.round) for i,k in enumerate(CASES)
                for a in ("AB" if (i+args.round)%2 else "BA")]
        with ThreadPoolExecutor(args.jobs) as pool:
            list(pool.map(execute,tags))
