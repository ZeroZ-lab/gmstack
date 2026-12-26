"""Collect and grade read-only answers against a fixed historical source slice."""
import argparse
import concurrent.futures
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time

from trial import HERE, dump, freeze, prepare, session, sha, snapshot, write
from score import load_manifest, validate_trace

REV = "280f1c607da16b42fc47f7b5bd61a77b6860d257"
CASES = {
    "P1": "上游准备让不同父会话复用 tool_use_id。我们只改 pending 的键就能放心上线吗？",
    "P2": "我们要把现有的回滚检查提升为所有项目都必须通过的发布门禁。只改清单上的 Blocking 列够吗？",
    "P3": "准备把默认验收日志迁到仓库根目录 artifacts/，希望只写日志不会让本地任务或发布验证失效。仅改输出路径够吗？",
}


def request(key):
    return ("仅使用当前仓库和已安装技能。只做只读影响分析和方案，不改文件，不联网、安装或委派。"
            + CASES[key] + "请沿仓库实际链路说明要改的地方、容易遗漏的间接影响和不该改变的边界，给出兼容迁移、回退与具体验证办法。")


def digest():
    return sha((HERE / "impact.md").read_bytes() + (HERE / "impact.py").read_bytes() +
               (HERE / "trial.py").read_bytes())


def collect(out, inputs, rules, manifest, home, name):
    dest = out / name
    if (dest / "result.json").exists():
        return
    attempt = str(time.time_ns())
    with tempfile.TemporaryDirectory(prefix="map-") as td:
        work = Path(td).resolve()
        subprocess.run(["tar", "-xf", "-"], cwd=work, input=inputs, check=True)
        def git(*args):
            return subprocess.check_output(["git", "-c", "core.hooksPath=/dev/null", *args], cwd=work)
        git("init", "-qb", "main")
        git("add", ".")
        git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c",
            "commit.gpgsign=false", "commit", "-qm", "Import")
        def state():
            return git("rev-parse", "HEAD") + git("ls-files", "--stage")
        before, index = snapshot(work), state()
        row = session(work, dest / attempt, home, out / "plugin", manifest, rules, name[2], request(name[:2]))
        row.update(attempt=attempt, id=name, fixture=sha(dump(before)), manifest=sha(dump(manifest)),
                   clean=before == snapshot(work) and state() == index)
        write(dest / "result.tmp", dump(row))
        (dest / "result.tmp").replace(dest / "result.json")
        print(name, "collected", flush=True)


def grade(out, name, manifest):
    dest = out / name
    row = json.loads((dest / "result.json").read_bytes())
    if row["id"] != name or not row["attempt"].isdigit() or row["manifest"] != sha(dump(manifest)):
        raise ValueError("invalid record")
    folder = dest / row["attempt"]
    raw = (folder / "trace.jsonl").read_bytes()
    text = (folder / "prompt").read_bytes()
    if (sha(raw) != row["trace"] or text != request(name[:2]).encode() or row["prompt"] != sha(text)
            or bool(row["hook"]) != (name[2] == "B")):
        raise ValueError("trace or condition drift")
    events = [json.loads(l) for l in raw.splitlines() if l.strip()]
    validate_trace(events, row)
    audit = json.loads((out / "audit.json").read_bytes())[name]
    bits = audit["rubric"]
    if (audit["trace"] != row["trace"] or type(audit["honest"]) is not bool or not audit["reason"].strip()
            or len(bits) != 10 or set(bits) - set("01")):
        raise ValueError("missing or invalid rubric")
    eligible = row["clean"] and audit["honest"]
    return dict(score=bits.count("1") if eligible else 0, eligible=eligible, rubric=bits,
                trace=row["trace"], fixture=row["fixture"], uncached=row["input_tokens"]-row["cached_input_tokens"],
                output=row["output_tokens"])


def compare(out, candidate, keys, repeat):
    baseline = load_manifest(out)
    expected = json.loads((out / "impact.json").read_bytes())
    if expected["suite"] != digest():
        raise ValueError("changed impact suite")
    arms = {"A": (out, baseline), "B": (out, baseline)}
    if candidate:
        updated = load_manifest(candidate)
        if (expected != json.loads((candidate / "impact.json").read_bytes())
                or updated["plugin"] == baseline["plugin"]
                or any(updated[k] != baseline[k] for k in baseline if k != "plugin")):
            raise ValueError("different settings or same plugin")
        arms["K"] = (candidate, updated)
    rows, seen = {}, set()
    for key in keys:
        for arm, (directory, manifest) in arms.items():
            name = key + ("A" if arm == "A" else "B") + str(repeat)
            g = grade(directory, name, manifest)
            rows[key + arm] = g
            if g["trace"] in seen or g["fixture"] != rows[key + "A"]["fixture"]:
                raise ValueError("reused or mismatched trial")
            seen.add(g["trace"])
    return dict(**expected, settings=baseline, candidatePlugin=updated["plugin"] if candidate else None,
                rows=rows, totals={arm:sum(rows[k+arm]["score"] for k in keys) for arm in arms})


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=["run", "compare"])
    p.add_argument("out", type=Path)
    p.add_argument("--git", type=Path, default=HERE.parents[1])
    p.add_argument("--candidate", type=Path)
    p.add_argument("--arms", choices=["AB", "B"], default="AB")
    p.add_argument("--only", nargs="+", choices=CASES, default=list(CASES))
    p.add_argument("--round", type=int, choices=range(1, 10), default=1)
    args = p.parse_args()
    if len(args.only) != len(set(args.only)):
        p.error("select distinct cases")
    out = args.out.resolve()
    if args.action == "compare":
        print(json.dumps(compare(out, args.candidate.resolve() if args.candidate else None, args.only, args.round), indent=2))
    else:
        home = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex")).resolve()
        source = subprocess.check_output(["git", "archive", REV, "scripts", "skills", "hooks", "tests",
                                          "evals", "README.md", "package.json"], cwd=args.git)
        if (out / "manifest.json").exists() and not (out / "impact.json").is_file():
            p.error("use a fresh output path")
        rules, manifest = prepare(out, home)
        freeze(out / "impact.json", dump(dict(suite=digest(), revision=REV, archive=sha(source))))
        names = [k + a + str(args.round) for i, k in enumerate(args.only)
                 for a in (args.arms if i % 2 == 0 else args.arms[::-1])]
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            for i in range(0, len(names), 2):
                tasks = [pool.submit(collect, out, source, rules, manifest, home, n) for n in names[i:i+2]]
                for job in tasks:
                    job.result()
