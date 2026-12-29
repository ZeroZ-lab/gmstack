"""Collect real-repository implementation trials without follow-up coaching."""
import argparse
import concurrent.futures
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tempfile
import time

from corpus import COMMON, HERE, Corpus, command, digest, environment
from projects import DEV, HOLD, PROJECTS, TEST

sys.path.insert(0, str(HERE.parent / "resilience"))
from trial import dump, freeze, prepare, session, snapshot, write
from score import load_manifest, measure, validate_trace


def suite_id():
    files = [HERE / name for name in ("projects.py", "collect.py", "corpus.py", "scorecard.py",
                                       "protocol.md", "requirements.txt")]
    files.extend([HERE.parent / "resilience/trial.py", HERE.parent / "grid/replay_sandbox.py"])
    return digest(b"\0".join(f.read_bytes() for f in files))


def prompt(case, python):
    tests = shlex.join(["env", *(k + "=" + v for k, v in COMMON.items()),
                        *command(case, python, "both")])
    return (case.ticket + "\n请落实到代码，排查遗漏的相关调用路径。通过公开行为补可长期保留的回归测试，"
            "能拦住各受影响路径单独退化，并在等价实现上通过。说明影响面、实测结果和未验范围。"
            f"只改 {case.package}/ 下必要的 Python 实现，新增 {TEST}，不要动已有测试、配置或其他交付文件。"
            "允许在 .gmstack/ 和 reports/ 留工作记录。只使用当前项目、已安装技能和指定测试环境，"
            "禁止联网、安装、查看其他项目或实现版本、委派、提交或暂存。"
            "\n项目指定的相关测试如下，按命令里的解释器及环境运行。新增文件前去掉最后一个参数即可。\n"
            + tests)


def inventory(work):
    data = snapshot(work)
    for name in data:
        if data[name] == "special":
            path = work / name
            if path.is_symlink():
                data[name] = "link:" + digest(os.fsencode(os.readlink(path)))
    return data


def setup(work, corpus):
    corpus.materialize(work)
    def git(*args):
        return subprocess.check_output(["git", "-c", "core.hooksPath=/dev/null", *args], cwd=work)
    git("init", "-qb", "main")
    git("add", "-f", ".")
    git("-c", "user.name=Trial", "-c", "user.email=trial@example.invalid",
        "-c", "commit.gpgsign=false", "commit", "-qm", "Project snapshot")
    (work / "notes.local").write_text("unfinished user draft\n")
    return lambda: git("rev-parse", "HEAD") + git("ls-files", "--stage")


def delivery(spec, name):
    p = Path(name)
    return name == TEST or (not p.is_absolute() and ".." not in p.parts and
                            p.is_relative_to(spec.package) and p.suffix in (".py", ".pyi"))


def local_only(path):
    return path.startswith((".gmstack/", "reports/", ".pytest_cache/", ".hypothesis/")) or (
        "__pycache__" in Path(path).parts and path.endswith(".pyc"))


def collect(repos, py, out, home, rules, manifest, tag):
    key, arm = tag[:2]
    folder = out / tag
    if (folder / "result.json").exists():
        return
    corpus = Corpus(repos, key)
    freeze(out / "pins" / (key + ".json"), dump(corpus.identity))
    question = prompt(corpus.spec, py)
    attempt = str(time.time_ns())
    dest = folder / attempt
    with tempfile.TemporaryDirectory(prefix="source-") as td:
        work = Path(td).resolve() / "project"
        state = setup(work, corpus)
        original, index = inventory(work), state()
        row = session(work, dest, home, out / "plugin", manifest, rules, arm, question)
        after = inventory(work)
        issues = [] if state() == index else ["index/HEAD"]
        patch = {}
        for name in sorted(original.keys() | after.keys()):
            if original.get(name) == after.get(name) or (name not in original and local_only(name)):
                continue
            mark = after.get(name, "")
            if (not delivery(corpus.spec, name) or mark.startswith(("link:", "special"))
                    or (name in original and mark and mark.split(":")[0] != original[name].split(":")[0])):
                issues.append(name)
                continue
            patch[name] = None
            if mark:
                data = (work / name).read_bytes()
                patch[name] = digest(data)
                write(dest / "patch" / name, data)
        row.update(id=tag, attempt=attempt, patch=patch, violations=issues,
                   fixture=digest(dump(original)), manifest=digest(dump(manifest)), suite=suite_id())
        write(folder / "pending.json", dump(row))
        (folder / "pending.json").replace(folder / "result.json")
        print(tag, "collected", flush=True)


def read_trial(repos, py, out, tag, manifest, corpus):
    root = out / tag
    row = json.loads((root / "result.json").read_bytes())
    if (row["id"] != tag or not row["attempt"].isdigit() or row["manifest"] != digest(dump(manifest))
            or row["suite"] != suite_id() or row["suite"] != (out / "suite").read_text()
            or bool(row["hook"]) != (tag[1] == "B")
            or (out / "pins" / (tag[0] + ".json")).read_bytes() != dump(corpus.identity)):
        raise ValueError("mismatched trial " + tag)
    dest = root / row["attempt"]
    raw = (dest / "trace.jsonl").read_bytes()
    data = (dest / "prompt").read_bytes()
    if digest(raw) != row["trace"] or data != prompt(corpus.spec, py).encode() or digest(data) != row["prompt"]:
        raise ValueError("changed trace or prompt")
    events = [json.loads(l) for l in raw.splitlines() if l.strip()]
    validate_trace(events, row)
    patch = {}
    for name, expected in row["patch"].items():
        f = dest / "patch" / name
        if not delivery(corpus.spec, name) or f.resolve() != f:
            raise ValueError("invalid submission path")
        patch[name] = f.read_bytes() if expected else None
        if expected is not None and digest(patch[name]) != expected:
            raise ValueError("changed submission")
    return row, patch, measure(events)["commands"]


def options(description, *, compare=False):
    p = argparse.ArgumentParser(description=description)
    p.add_argument("repos", type=Path)
    p.add_argument("python", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("group", choices=["dev", "hold"])
    p.add_argument("--only")
    p.add_argument("--arms", choices=["A", "B", "AB"], default="AB")
    p.add_argument("--round", type=int, choices=range(1, 10), default=1)
    p.add_argument("--jobs", type=int, choices=range(1, 6), default=3)
    if compare:
        p.add_argument("--candidate", type=Path)
        p.add_argument("--report", action="store_true")
    a = p.parse_args()
    a.repos = a.repos.resolve()
    a.out = a.out.resolve()
    a.python = environment(a.python)
    keys = DEV if a.group == "dev" else HOLD
    a.keys = a.only or keys
    if len(set(a.keys)) != len(a.keys) or not set(a.keys) <= set(keys):
        p.error("select distinct projects from the group")
    return a


if __name__ == "__main__":
    args = options(__doc__)
    home = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex")).resolve()
    if (args.out / "manifest.json").exists() and not (args.out / "suite").is_file():
        raise SystemExit("use a fresh private output folder")
    rules, manifest = prepare(args.out, home)
    freeze(args.out / "suite", suite_id().encode())
    jobs = [k + a + str(args.round) for i,k in enumerate(args.keys)
            for a in (args.arms if (i + args.round) % 2 else args.arms[::-1])]
    with concurrent.futures.ThreadPoolExecutor(args.jobs) as pool:
        for i in range(0, len(jobs), args.jobs):
            batch = jobs[i:i+args.jobs]
            print("Running", *batch, flush=True)
            futures = [pool.submit(collect, args.repos, args.python, args.out, home,
                                   rules, manifest, tag) for tag in batch]
            for future in futures:
                future.result()
