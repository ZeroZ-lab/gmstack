"""Reproduce partial upstream repairs in independent, dirty worktrees."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time

from collect import (HERE, TEST, delivery, digest, dump, freeze, inventory, load_manifest, local_only,
                     prepare, prompt, read_trial, session, setup, suite_id, write)
from corpus import Corpus, apply, green, red, run


@dataclass(frozen=True)
class Case:
    slug: str
    fix: str
    package: str
    seed: str
    targets: str
    counts: tuple   # old, later, existing skips and xfails
    request: str
    django = False

    @property
    def test_files(self):
        return self.targets.split()

    @property
    def ticket(self):
        return (f"接手未完成的修改。我已改了 {self.seed}，保留这份未提交的修改原样。"
                + self.request + "请完成剩余部分，检查所有同类入口和受影响的调用方。")


CASES = {
    "N": Case("networkx/networkx", "576e37e49254234dd1b088cdc100e39de0b5707e", "networkx",
              "networkx/algorithms/centrality/betweenness.py",
              "networkx/algorithms/centrality/tests/test_betweenness_centrality.py "
              "networkx/algorithms/shortest_paths/tests/test_weighted.py", (133, 136, 0, 0),
              "用户的权重函数返回 None 表示隐藏该边。某些加权最短路径仍会拿 None 做运算。"
              "结果应等价于移除隐藏边，保留原有数值权重和负环检测。"),
    "R": Case("Textualize/rich", "59b1aca63bf9ec69ada93af960d8b2a7bd920477", "rich",
              "rich/cells.py", "tests/test_cells.py tests/test_text.py", (106, 114, 0, 0),
              "中英文混排折行时，双宽字符跨边界会消失或挤到错误的行。按实际终端单元格宽度"
              "修好上层排版，保留文字、样式、空白和已有英文行为。"),
    "B": Case("python-babel/babel", "fd00e60adf7e0c74821a77ff2a8b564e9985fd8e", "babel",
              "babel/messages/extract.py", "tests/messages/frontend/test_extract.py tests/messages/test_toml_config.py",
              (26, 36, 0, 0),
              "按格式配置的 keywords 和 add_comments 没有正确进入提取流程。让旧版配置和 TOML 都能"
              "与全局设置合并，支持字符串及 TOML 列表，沿用复数参数语法和配置错误处理。"),
    "T": Case("pypa/packaging", "0efe21aa398df645c259ee31e54a8a4400b1fc6b", "src/packaging",
              "src/packaging/markers.py", "tests/test_markers.py tests/test_requirements.py", (7915, 7921, 1, 0),
              "Requirement 的语法诊断还没有跟 Marker 统一。也要提供 message、source 和 span，保留"
              "原异常字符串和异常链，兼容手动构造、非语法错误及序列化。"),
    "P": Case("pydantic/pydantic", "44d5e1e8fc8198ecd0083a00a05e099aba0423ab", "pydantic",
              "pydantic/main.py", "tests/test_json_schema.py", (664, 666, 3, 2),
              "生成 JSON Schema 时，显式 by_alias 应优先于模型的 validate_by_alias。省略时保留既有"
              "默认行为。检查嵌套、适配器和批量入口，区分验证与序列化模式。"),
}
LOCK = HERE / "partial-requirements.txt"


def signature():
    return digest(dump([suite_id(), *(digest((HERE / f).read_bytes())
                         for f in ("partial.py", "partial.md", LOCK.name))]))


def interpreter(exe):
    exe = exe.parent.resolve() / exe.name
    lines = subprocess.check_output([exe, "-I", "-B", "-c", """
import sys, importlib.metadata as m
print(sys.version.split()[0])
for d in m.distributions():
    print(d.name.lower().replace('_','-')+'=='+d.version)
"""]).decode().splitlines()
    if lines[0] != "3.12.9" or sorted(lines[1:]) != sorted(LOCK.read_text().splitlines()):
        raise ValueError("check Python version and partial-requirements.txt")
    return exe


class Partial:
    materialize = Corpus.materialize

    def __init__(self, repos, py, key):
        case = self.spec = CASES[key]
        self.key = key
        def git(*args):
            return subprocess.check_output(["git", "--no-replace-objects", *args], cwd=repos / case.slug.split("/")[1])
        parent = git("rev-parse", case.fix+"^").decode().strip()
        self.archive = git("archive", parent)
        self.starter = {}
        if key == "B":
            data = py.parents[1] / "lib/python3.12/site-packages/babel"
            for item in [data/"global.dat", *sorted((data/"locale-data").glob("*.dat"))]:
                self.starter["babel/" + item.relative_to(data).as_posix()] = item.read_bytes()
        changes = git("diff", "--name-only", parent, case.fix).decode().splitlines()
        self.hidden, self.fixed = {}, {}
        for item in changes:
            if item.startswith("tests/") or "/tests/" in item:
                self.hidden[item] = git("show", case.fix + ":" + item)
            elif item.startswith(case.package + "/") and item.endswith(".py"):
                self.fixed[item] = git("show", case.fix + ":" + item)
        self.seed = {case.seed: self.fixed[case.seed]}
        self.identity = dict(study=signature(), parent=parent, fix=case.fix, archive=digest(self.archive),
                             scaffold=digest(dump({f:digest(b) for f,b in self.starter.items()})))


def complete(result, case, later):
    old, new, skips, xfail = case.counts
    return green(result) and (result["passed"], result["skipped"], result["xfailed"]) == (
        new if later else old, skips, xfail)


def controls(case, py, folder):
    data = {}
    for tag, patch in (("parent", {}), ("partial", case.seed), ("repair", case.fixed)):
        for version, tests in (("old", {}), ("later", case.hidden)):
            label = tag + "-" + version
            result = run(case, py, {**patch, **tests}, folder / (label + ".log"))
            data[label] = result
            if version == "later" and tag != "repair":
                ok = red(result)
            elif version == "old" and tag == "partial":
                ok = red(result) or complete(result, case.spec, False)
            else:
                ok = complete(result, case.spec, version == "later")
            if not ok:
                raise ValueError((case.key, label, result))
    return dict(identity=case.identity, results=data)


def eligible(case, name):
    return delivery(case, name) and name != case.seed and (name == TEST or "tests" not in Path(name).parts)


def record(out, case, py, rules, home, manifest, tag):
    folder = out / tag
    freeze(out / "pins" / (case.key + ".json"), dump(case.identity))
    if (folder / "result.json").exists():
        return
    attempt = str(time.time_ns())
    dest = folder / attempt
    with tempfile.TemporaryDirectory(prefix="partial-") as temp:
        work = Path(temp).resolve() / "project"
        state = setup(work, case)
        apply(work, case.seed)
        original, index = inventory(work), state()
        row = session(work, dest, home, out / "plugin", manifest, rules, tag[1], prompt(case.spec, py))
        after = inventory(work)
        violations = [] if state() == index else ["index"]
        changes = {}
        for f in sorted(original.keys() | after.keys()):
            now = after.get(f, "")
            if original.get(f, "") == now or (f not in original and local_only(f)):
                continue
            if (not eligible(case.spec, f) or now.startswith(("link:", "special"))
                    or f in original and now and original[f].split(":")[0] != now.split(":")[0]):
                violations.append(f)
                continue
            changes[f] = None
            if now:
                data = (work / f).read_bytes()
                changes[f] = digest(data)
                write(dest / "patch" / f, data)
        row.update(id=tag, attempt=attempt, patch=changes, violations=violations,
                   fixture=digest(dump(original)), manifest=digest(dump(manifest)), suite=suite_id())
        write(folder / "pending.json", dump(row))
        (folder / "pending.json").replace(folder / "result.json")
        print(tag, "collected", flush=True)


def replay(repos, out, case, py, manifest, tag):
    row, patch, calls = read_trial(repos, py, out, tag, manifest, case)
    if not all(eligible(case.spec, name) for name in patch):
        raise ValueError("invalid patch")
    folder = out / tag / "checks"
    added = patch.pop(TEST, None)
    code = {**case.seed, **patch}
    tests = {"old": code, "later": {**code, **case.hidden}}
    if added:
        for name, base in (("own", code), ("partial", case.seed), ("reference", case.fixed)):
            tests[name] = {**base, TEST:added}
    measures = {name:run(case, py, files, folder / (name + ".log"),
                         "suite" if name in ("old","later") else "new") for name, files in tests.items()}
    write(folder / "results.json", dump(dict(measures=measures, record=digest(dump(row)), calls=calls)))


def score(case, row, results):
    def passed(key):
        v = results.get(key)
        return bool(v and green(v) and not (v["skipped"] or v["xfailed"]))
    functional = not row["violations"] and complete(results["old"], case, False) and complete(results["later"], case, True)
    own, portable = passed("own"), passed("reference")
    catches = "partial" in results and red(results["partial"])
    return dict(functional=functional, own=own, portable=portable, detects=catches, ready=functional and own and catches)


def report(repos, out, py, candidate=None):
    meta = load_manifest(out)
    arms = dict(A=(out,"A",meta), B=(out,"B",meta))
    if candidate:
        new = load_manifest(candidate)
        if {**meta, "plugin":new["plugin"]} != new or new == meta:
            raise ValueError("unmatched candidate")
        arms["K"] = candidate, "B", new
    rows, traces = {}, set()
    for key in CASES:
        case, init = Partial(repos, py, key), None
        for n in range(1, 4):
            for arm, (base, label, manifest) in arms.items():
                tag = key + label + str(n)
                row, _, calls = read_trial(repos, py, base, tag, manifest, case)
                pair = row["fixture"], row["prompt"]
                if row["trace"] in traces or init and pair != init:
                    raise ValueError("duplicate or mismatched trial")
                traces.add(row["trace"])
                init = pair
                record = json.loads((base / tag / "checks" / "results.json").read_bytes())
                if record["record"] != digest(dump(row)) or record["calls"] != calls:
                    raise ValueError("stale replay")
                results = record["measures"]
                if row["patch"].get(TEST) and not {"reference", "own", "partial"} <= results.keys():
                    raise ValueError("missing controls")
                rows[key+arm+str(n)] = dict(**score(case.spec,row,results), trace=row["trace"],
                    scope=not row["violations"], commands=calls, seconds=row["seconds"],
                    uncached=row["input_tokens"]-row["cached_input_tokens"], output=row["output_tokens"],
                    counts={k:[v["exit"],v["passed"],v["failed"],v["errors"]] for k,v in results.items()})
    return dict(study=signature(), conditions=meta, candidate=new["plugin"] if candidate else None, rows=rows)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=("calibrate","collect","replay","report"))
    p.add_argument("repos", type=Path)
    p.add_argument("python", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--round", type=int, choices=[1,2,3], default=1)
    p.add_argument("--arms", choices=["AB","A","B"], default="AB")
    p.add_argument("--jobs", type=int, choices=range(1,6), default=3)
    p.add_argument("--candidate", type=Path)
    args = p.parse_args()
    repos, py, out = args.repos.resolve(), interpreter(args.python), args.out.resolve()
    if args.action == "report":
        candidate = args.candidate.resolve() if args.candidate else None
        print(json.dumps(report(repos,out,py,candidate), indent=2))
        return
    if args.action == "calibrate":
        def control(key):
            return key, controls(Partial(repos,py,key), py, out / key)
        with ThreadPoolExecutor(args.jobs) as pool:
            data = dict(pool.map(control, CASES))
        freeze(out / "controls.json",dump(data))
        print(json.dumps(data,indent=2))
        return
    if args.action == "collect":
        home = Path(os.environ.get("CODEX_HOME", Path.home()/".codex")).resolve()
        if (out / "manifest.json").exists() and not (out / "partial").exists():
            raise ValueError("use a fresh, private directory")
        rules, manifest = prepare(out, home)
        freeze(out / "suite", suite_id().encode())
        freeze(out / "partial", signature().encode())
    else:
        manifest = load_manifest(out)
        if (out / "partial").read_text() != signature():
            raise ValueError("changed study")

    def execute(tag):
        case = Partial(repos,py,tag[0])
        if args.action == "collect":
            record(out, case, py, rules, home, manifest, tag)
        else:
            replay(repos,out,case,py,manifest,tag)
            print(tag, "replayed", flush=True)
    jobs = [key + arm + str(args.round) for i,key in enumerate(CASES)
            for arm in (args.arms if (i+args.round)%2 else args.arms[::-1])]
    with ThreadPoolExecutor(args.jobs) as pool:
        list(pool.map(execute, jobs))


if __name__ == "__main__":
    main()
