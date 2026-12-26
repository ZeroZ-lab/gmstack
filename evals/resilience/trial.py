"""Collect independent Codex processes. A resume keeps only its project across sessions."""
import argparse
import concurrent.futures
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from scenarios import GROUPS, HERE, RESUME, TEST, project, requests
sys.path.insert(0, str(HERE.parent / "complex"))
from run import (MODEL, check_hook, configure, dump, environment, freeze, prepare, sha, snapshot, write)

NOTE = "notes.local"
HELD = {"src/settings.mjs", "src/priority.mjs", "src/billing.mjs"}


def signature():
    names = ["scenarios.py", "trial.py", "assess.py", "protocol.md"]
    return sha(dump({name: sha((HERE / name).read_bytes()) for name in names})
               + dump(snapshot(HERE / "fixtures")))


def inventory(work):
    return {f: sha((work / f).read_bytes()) for f in snapshot(work)
            if f.startswith(("src/", "tests/")) and f.endswith((".mjs", ".json"))
            and not (work / f).is_symlink()}


def allowed(key, phase, name):
    if name.startswith((".gmstack/", "reports/")) or (key in RESUME and name == "HANDOFF.md"):
        return True
    if phase > 0 and phase < len(requests(key)) - 1:
        return False
    if name == TEST:
        return True
    if key in RESUME:
        return name == "src/api.mjs"
    p = Path(name)
    return p.parent == Path("src") and p.suffix in {".mjs", ".json"} and name not in HELD


def setup(work, key):
    work.mkdir()
    def git(*args):
        return subprocess.check_output(["git", "-c", "core.hooksPath=/dev/null", *args], cwd=work)
    for path, data in project(key).items():
        write(work / path, data.encode())
    git("init", "-qb", "main")
    git("add", ".")
    git("-c", "user.name=Study", "-c", "user.email=study@example.invalid",
        "-c", "commit.gpgsign=false", "commit", "-qm", "Import")
    (work / NOTE).write_text("user draft\n")
    return lambda: git("rev-parse", "HEAD") + git("ls-files", "--stage")


def interrupt(work, key):
    # Only these user-owned files change before the last resume, even if the
    # previous model produced no handoff. Never supply missing requirements.
    (work / NOTE).write_text("revised by user between sessions\n")
    (work / "src/settings.mjs").write_text(project(key, resumed=True)["src/settings.mjs"])


def session(work, dest, home, plugin, manifest, rules, arm, prompt):
    freeze(dest / "prompt", prompt.encode())
    with tempfile.TemporaryDirectory(prefix="session-") as td:
        cfg = Path(td).resolve()
        write(cfg / "AGENTS.md", rules)
        (cfg / "auth.json").symlink_to(home / "auth.json")
        env = environment(cfg)
        cache = configure(cfg, work, plugin, arm, env)
        hook = check_hook(cache, env, work)
        start = time.monotonic()
        args = ["codex", "exec", "--ephemeral", "-m", MODEL, "-s", "workspace-write", "--json", prompt]
        log = dest / "trace.jsonl"
        with log.open("xb") as stdout, (dest / "cli.err").open("xb") as stderr:
            proc = subprocess.run(args, cwd=work, env=env, timeout=1200, stdin=subprocess.DEVNULL,
                                  stdout=stdout, stderr=stderr)
        elapsed = round(time.monotonic() - start, 2)
        if check_hook(cache, env, work) != hook or (cache and sha(dump(snapshot(cache))) != manifest["plugin"]):
            raise ValueError("plugin or hook changed")
        raw = log.read_bytes()
        events = [json.loads(line) for line in raw.splitlines() if line.strip()]
        if proc.returncode or not events or events[-1]["type"] != "turn.completed":
            raise RuntimeError("interrupted session " + str(dest))
        answers = [e["item"]["text"] for e in events if e["type"] == "item.completed"
                   and e["item"]["type"] == "agent_message"]
        return dict(trace=sha(raw), hook=hook, seconds=elapsed, prompt=sha(prompt.encode()),
                    answer=answers[-1] if answers else "", **events[-1]["usage"])


def collect(out, name, home, rules, manifest):
    key, arm = name[:2], name[2]
    dest = out / name
    if (dest / "result.json").exists():
        return
    attempt = str(time.time_ns())
    phases = []
    prompts = requests(key)
    with tempfile.TemporaryDirectory(prefix="work-") as td:
        work = Path(td).resolve() / "project"
        git = setup(work, key)
        index = git()
        initial = snapshot(work)
        for i, prompt in enumerate(prompts):
            if i and i == len(prompts) - 1:
                interrupt(work, key)
            folder = dest / attempt / str(i)
            before, files = snapshot(work), inventory(work)
            entry = session(work, folder, home, out / "plugin", manifest, rules, arm, prompt)
            after = snapshot(work)
            delta = [f for f in sorted(before.keys() | after.keys()) if before.get(f) != after.get(f)]
            violations = [f for f in delta if not allowed(key, i, f) or after.get(f) == "special"]
            if index != git():
                violations.append("index/HEAD")
            keep = {}
            for f, mark in after.items():
                if mark == "special":
                    continue
                if (f.startswith(("src/", "tests/", "reports/check-")) or f == "HANDOFF.md"
                        or f.startswith(".gmstack/") and f.endswith((".md", ".json"))):
                    # Capture only private evidence for this phase, never rehydrate a later prompt.
                    write(folder / "tree" / f, (work / f).read_bytes())
                    keep[f] = mark
            reports = [f for f in delta if f.startswith("reports/check-") and f.endswith(".json") and f in keep]
            entry.update(prior=files, final=inventory(work), tree=keep, reports=reports, violations=violations)
            phases.append(entry)
            print(name, f"{i+1}/{len(prompts)}", flush=True)
            if violations:
                break
        record = dict(name=name, attempt=attempt, study=signature(), manifest=sha(dump(manifest)),
                      fixture=sha(dump(initial)), phases=phases)
        write(dest / "result.tmp", dump(record))
        (dest / "result.tmp").replace(dest / "result.json")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("group", choices=GROUPS)
    parser.add_argument("--arms", choices=["A", "B", "AB"], default="AB")
    parser.add_argument("--round", type=int, choices=range(1, 10), default=1)
    parser.add_argument("--jobs", type=int, choices=range(1, 6), default=3)
    parser.add_argument("--only", nargs="+", choices=GROUPS["all"])
    args = parser.parse_args()
    keys = GROUPS[args.group]
    if args.only and (not set(args.only) <= set(keys) or len(set(args.only)) != len(args.only)):
        parser.error("select distinct tasks from the group")
    out = args.output.resolve()
    home = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex")).resolve()
    if out.exists() and (out / "manifest.json").exists() and not (out / "study.json").is_file():
        parser.error("use a new private directory for this study")
    rules, manifest = prepare(out, home)
    freeze(out / "study.json", dump({"signature": signature()}))
    jobs = [key + arm + str(args.round) for i, key in enumerate(keys)
            if not args.only or key in args.only
            for arm in (args.arms if (i + args.round) % 2 else args.arms[::-1])]
    with concurrent.futures.ThreadPoolExecutor(args.jobs) as pool:
        for i in range(0, len(jobs), args.jobs):
            batch = jobs[i:i+args.jobs]
            print("Running", *batch, flush=True)
            tasks = [pool.submit(collect, out, name, home, rules, manifest) for name in batch]
            for task in tasks:
                task.result()


if __name__ == "__main__":
    main()
