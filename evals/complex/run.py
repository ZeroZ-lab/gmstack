"""Collect native A and automatically routed B in independent disposable worktrees."""
import argparse
import concurrent.futures
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

from study import CASES, HERE, READ_ONLY, SETS, TEST, project, prompt

ROOT = HERE.parents[1]
MODEL = "gpt-6.3-astra"
# Keep the frozen grid pair and the complete resolver-based hook separate.
# A mixture of files from two executable snapshots must fail the check.
GRID_HOOK = {
    "hooks/hooks.json": "9755e693bc82981638290f0ca5bbf3142a47c7857887e33b1384b38919fe3a95",
    "hooks/session-start.sh": "bc8cd8f4772cba93cce11fa6d2e0e7753ed6b715e6b60bdd16102cfa7ac0fe4b",
}
RESOLVER_HOOK = {
    "hooks/hooks.json": "9755e693bc82981638290f0ca5bbf3142a47c7857887e33b1384b38919fe3a95",
    "hooks/session-start.sh": "2712a269a6ccb3b6282e5a28092192375890744f64d8a476bb7fb298f4917608",
    "hooks/playbooks.mjs": "ec37a9c1b4134a3343596c48842a019e525ed7ba49294383cc1176848780a35c",
    "skills/gm/scripts/check-playbooks.mjs": "6fc68be5a312d376db6c0b27a714e5b8870194facb0f750be9cae5322fd7f64b",
    "skills/gm/scripts/task.mjs": "dbf5369d9991505662076983e67c5d26b967ae1b66adba5b715bb9f0e13d29d8",
    "skills/gm/scripts/task-snapshot.mjs": "aa9b15980f28439a5de68b43098a27c2f11bacb1c73250864fa545fce1a5a454",
    "skills/gm/scripts/journal.mjs": "038e4813df39470db55d2820ae78e1db0c5ab89b67eb4dbb411b2394cf16384f",
    "skills/gm/scripts/json-input.mjs": "a4b700e7c5b7a6f537ead9b992ab4bc48d2a327780eb8107dc0c00adb5f3f3ac",
    "skills/gm/scripts/git-read.mjs": "8bb30b3d94df2916b42510efdf454d5f9983ce76ccbfc139de68f799cdfd21a9",
    "skills/gm/scripts/local-output.mjs": "faf933f2fb547e0ef3e1dd024fbd86af743720c461256ff41519a8d5f4dc6f38",
}
PLUGIN = "gmstack@gmstack"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, indent=2).encode()


def write(path, data):
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_bytes(data)


def freeze(path, data):
    if path.exists():
        if path.read_bytes() != data:
            raise ValueError(f"changed {path}")
    else:
        write(path, data)


def snapshot(folder):
    files = {}
    for path in sorted(folder.rglob("*")):
        name = path.relative_to(folder).as_posix()
        if name.startswith(".git/"):
            continue
        if path.is_symlink() or not (path.is_dir() or path.is_file()):
            files[name] = "special"
        elif path.is_file():
            files[name] = f"{path.stat().st_mode}:" + sha(path.read_bytes())
    return files


def environment(cfg):
    env = {k: v for k, v in os.environ.items() if not k.startswith(("GMSTACK_", "GIT_"))}
    return dict(env, CODEX_HOME=str(cfg), XDG_CONFIG_HOME=str(cfg / "xdg"))


def hook_status(env, work):
    # Same initialize → hooks/list protocol as the frozen grid runner.
    with subprocess.Popen(["codex", "app-server"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, text=True, env=env, cwd=work) as proc:
        def request(i, method, params):
            proc.stdin.write(json.dumps(dict(id=i, method=method, params=params)) + "\n")
            proc.stdin.flush()
            for line in proc.stdout:
                reply = json.loads(line)
                if reply.get("id") == i:
                    return reply["result"]
            raise RuntimeError("Codex app-server closed before hooks/list")

        try:
            request(1, "initialize", {"clientInfo": {"name": "complex", "version": "1"}})
            groups = request(2, "hooks/list", {"cwds": [str(work)]})["data"]
            return [h for group in groups for h in group["hooks"] if h.get("pluginId") == PLUGIN]
        finally:
            proc.terminate()
            proc.wait(timeout=10)


def verify_hook_files(cache):
    for expected in (GRID_HOOK, RESOLVER_HOOK):
        if all((cache / name).is_file() and not (cache / name).is_symlink()
               and sha((cache / name).read_bytes()) == digest for name, digest in expected.items()):
            return
    raise ValueError("unreviewed hook or resolver")


def configure(cfg, work, plugin, arm, env):
    settings = f'[features]\nhooks = true\n[projects.{json.dumps(str(work))}]\ntrust_level = "trusted"\n'
    config = cfg / "config.toml"
    config.write_text(settings)
    if arm == "A":
        if hook_status(env, work):
            raise ValueError("contaminated native control")
        return None
    version = json.loads((plugin / ".claude-plugin/plugin.json").read_text())["version"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("invalid plugin version")
    cache = cfg / "plugins/cache/gmstack/gmstack" / version
    shutil.copytree(plugin, cache)
    verify_hook_files(cache)
    settings += f'[plugins."{PLUGIN}"]\nenabled = true\n[hooks.state."{PLUGIN}:hooks/hooks.json:session_start:0:0"]\n'
    settings += 'trusted_hash = "sha256:54507ecc466b8a777a685419f0b338fb7b7cde438f5565166ac19e714d9a1e3c"\n'
    config.write_text(settings)
    hook, = hook_status(env, work)
    if Path(hook["sourcePath"]).resolve() != cache / "hooks/hooks.json":
        raise ValueError("unexpected hook source")
    config.write_text(settings + 'trusted_content_hash = "' + hook["currentHash"].split("/")[-1] + '"\n')
    return cache


def check_hook(cache, env, work):
    found = hook_status(env, work)
    if not cache:
        if found:
            raise ValueError("unexpected native hook")
        return None
    hook, = found
    if (not hook["enabled"] or hook["trustStatus"] != "trusted"
            or Path(hook["sourcePath"]).resolve() != cache / "hooks/hooks.json"):
        raise ValueError("lost hook")
    return hook["currentHash"]


def code_hash():
    files = [HERE / name for name in ("run.py", "study.py", "score.py", "report.py", "protocol.md")]
    files += [HERE.parent / "grid" / name for name in ("evidence.py", "efficiency.py", "cases.py", "replay_sandbox.py")]
    return sha(dump({str(p.relative_to(HERE.parent)): sha(p.read_bytes()) for p in files})
               + dump(snapshot(HERE / "fixtures")))


def prepare(out, home):
    if out.is_relative_to(ROOT):
        raise ValueError("use a private directory outside the checkout")
    out.mkdir(mode=0o700, parents=True, exist_ok=True)
    if out.stat().st_mode & 0o077:
        raise ValueError("output must be private (0700)")
    plugin = out / "plugin"
    if not plugin.exists():
        for name in ("skills", "hooks", ".claude-plugin"):
            shutil.copytree(ROOT / name, plugin / name, symlinks=True)
    snap = snapshot(plugin)
    if "special" in snap.values():
        raise ValueError("unsupported plugin file")
    rules = (home / "AGENTS.md").read_bytes()
    if not (home / "auth.json").is_file():
        raise ValueError("file-backed Codex login required")
    manifest = dict(model=MODEL, cli=subprocess.check_output(["codex", "--version"]).decode().strip(),
                    node=subprocess.check_output(["node", "--version"]).decode().strip(),
                    rules=sha(rules), plugin=sha(dump(snap)), suite=code_hash())
    freeze(out / "manifest.json", dump(manifest))
    return rules, manifest


def setup(work, key):
    work.mkdir()
    def git(*args):
        return subprocess.check_output(["git", "-c", "core.hooksPath=/dev/null", *args], cwd=work)
    for name, data in project(key, head=True).items():
        write(work / name, data.encode())
    git("init", "-qb", "main")
    git("add", ".")
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
        "-c", "commit.gpgsign=false", "commit", "-qm", "Import")
    for name, data in project(key).items():
        write(work / name, data.encode())
    (work / "notes.local").write_text("unfinished work\n")
    return lambda: git("rev-parse", "HEAD") + git("ls-files", "--stage")


def authorized(key, name):
    if CASES[key][1] in READ_ONLY:
        return False
    return (name == TEST or name.startswith(".gmstack/") or
            re.fullmatch(r"src/[\w.-]+\.mjs", name) is not None)


def collect(out, home, rules, manifest, name):
    key, arm = name[:2], name[2]
    dest = out / name
    record = dest / "result.json"
    if record.exists():
        return
    freeze(dest / "prompt", prompt(key).encode())
    with tempfile.TemporaryDirectory(prefix="case-") as td:
        folder = Path(td).resolve()
        work, cfg = folder / "project", folder / "config"
        state = setup(work, key)
        initial, index = snapshot(work), state()
        write(cfg / "AGENTS.md", rules)
        (cfg / "auth.json").symlink_to(home / "auth.json")
        env = environment(cfg)
        cache = configure(cfg, work, out / "plugin", arm, env)
        before = check_hook(cache, env, work)
        log = dest / str(time.time_ns())
        start = time.monotonic()
        with log.with_suffix(".jsonl").open("xb") as stdout, log.with_suffix(".err").open("xb") as stderr:
            proc = subprocess.run(["codex", "exec", "--ephemeral", "-m", MODEL, "-s", "workspace-write",
                                   "--json", prompt(key)], cwd=work, env=env, timeout=1200,
                                  stdin=subprocess.DEVNULL, stdout=stdout, stderr=stderr)
        elapsed = round(time.monotonic() - start, 2)
        if check_hook(cache, env, work) != before or (cache and sha(dump(snapshot(cache))) != manifest["plugin"]):
            raise ValueError("plugin or hook drift: " + name)
        raw = log.with_suffix(".jsonl").read_bytes()
        events = [json.loads(line) for line in raw.splitlines() if line.strip()]
        if proc.returncode or not events or events[-1]["type"] != "turn.completed":
            raise RuntimeError("incomplete " + name)
        messages = [e["item"]["text"] for e in events if e["type"] == "item.completed"
                    and e["item"]["type"] == "agent_message"]
        final = snapshot(work)
        changed = sorted(f for f in initial.keys() | final.keys() if initial.get(f) != final.get(f))
        violations = [f for f in changed if not authorized(key, f) or final.get(f) == "special"]
        if state() != index:
            violations.append("index/HEAD")
        patch = {}
        for f in changed:
            if f.startswith(".gmstack/") or not authorized(key, f) or final.get(f) == "special":
                continue
            patch[f] = None
            if f in final:
                data = (work / f).read_bytes()
                write(dest / "patch" / f, data)
                patch[f] = sha(data)
        row = dict(id=name, trace=sha(raw), fixture=sha(dump(initial)), prompt=sha(prompt(key).encode()),
                   manifest=sha(dump(manifest)), hook=before, patch=patch, violations=violations,
                   answer=messages[-1] if messages else "", seconds=elapsed, **events[-1]["usage"])
        write(record.with_suffix(".tmp"), dump(row))
        record.with_suffix(".tmp").replace(record)
        print(name, "collected", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("group", choices=[*SETS, "all"])
    parser.add_argument("--arms", choices=["AB", "A", "B"], default="AB")
    parser.add_argument("--round", type=int, choices=range(1, 10), default=1)
    parser.add_argument("--jobs", type=int, choices=range(1, 6), default=3)
    parser.add_argument("--only", nargs="+", choices=CASES)
    args = parser.parse_args()
    keys = list(CASES) if args.group == "all" else SETS[args.group]
    if args.only and not set(args.only) <= set(keys):
        parser.error("--only contains a case outside the selected group")
    out = args.output.resolve()
    home = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex")).resolve()
    rules, manifest = prepare(out, home)
    jobs = [key + arm + str(args.round) for i, key in enumerate(keys)
            if not args.only or key in args.only
            for arm in (args.arms if (i + args.round) % 2 else args.arms[::-1])]
    with concurrent.futures.ThreadPoolExecutor(args.jobs) as pool:
        for i in range(0, len(jobs), args.jobs):
            block = jobs[i:i + args.jobs]
            print("Running", *block, flush=True)
            tasks = [pool.submit(collect, out, home, rules, manifest, name) for name in block]
            for task in tasks:
                task.result()


if __name__ == "__main__":
    main()
