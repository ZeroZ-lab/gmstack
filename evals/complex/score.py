"""Replay on fresh copies. Store local logs and prepare answer audits outside the repo."""
import argparse
import concurrent.futures
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from run import authorized, code_hash, dump, sha, snapshot, write
from study import CASES, FAULTS, HERE, READ_ONLY, SETS, TEST, alter, project, prompt, reference

sys.path.append(str(HERE.parent / "grid"))
from evidence import validate_trace
from efficiency import measure

PROBES = {
    "cache": "merge lateSuccess lateFailure tuple expiry retry",
    "stock": "replay conflict bounds wire literal cli",
    "report": "largest refund exact invalid lines record",
    "pages": "order cursor absent default end limit",
    "publish": "slots groups continue isolate width retry",
    "policy": "reset replace shadow copy wire cli",
}
PUBLIC = "tests/base.test.mjs"
HIDDEN = "tests/hidden.mjs"


def execute(files, entry, log):
    with tempfile.TemporaryDirectory(prefix="replay-") as td:
        root = Path(td).resolve()
        work, tmp = root / "project", root / "tmp"
        tmp.mkdir()
        for name, data in files.items():
            write(work / name, data.encode() if isinstance(data, str) else data)
        # No network or writes outside disposable scratch space, including the source copy.
        policy = ('(version 1)(allow default)(deny network*)'
                  f'(deny file-write* (require-all (require-not (subpath "{tmp}")) '
                  '(require-not (literal "/dev/null"))))')
        command = ["sandbox-exec", "-p", policy, "node", "--test-reporter=tap", entry]
        try:
            result = subprocess.run(command, cwd=work, timeout=20, stdout=subprocess.PIPE,
                                    stderr=subprocess.STDOUT, env=dict(PATH=os.environ["PATH"],
                                    HOME=str(tmp), TMPDIR=str(tmp), NO_COLOR="1"))
            code, data = result.returncode, result.stdout
        except subprocess.TimeoutExpired as error:
            code, data = 124, (error.stdout or b"") + b"\ntimeout\n"
        write(log, data)
        return code, data.decode("utf8", "replace")


def counts(text):
    tally = {}
    for field in ("tests", "pass", "fail", "cancelled", "skipped", "todo"):
        hits = re.findall(rf"^# {field} (\d+)$", text, re.M)
        if len(hits) != 1:
            return {}
        tally[field] = int(hits[0])
    return tally if tally["tests"] == sum(tally.values()) - tally["tests"] else {}


def green(run):
    code, text = run
    c = counts(text)
    return code == 0 and bool(c) and c["pass"] > 0 and c["pass"] == c["tests"]


def red(run):
    code, text = run
    c = counts(text)
    return code == 1 and bool(c) and c["fail"] > 0 and not c["cancelled"] and "not ok " in text


def probes(domain, run):
    code, text = run
    names = PROBES[domain].split()
    results = {name: False for name in names}
    outcomes = re.findall(r"^(not ok|ok) (\d+) - (\w+)$", text, re.M)
    if ([s for _, _, s in outcomes] != names or not (red(run) or green(run))
            or counts(text)["pass"] != sum(status == "ok" for status, _, _ in outcomes)):
        return results
    return {name: status == "ok" for status, _, name in outcomes}


def run_probes(domain, files, log):
    source = (HERE / "fixtures" / domain / HIDDEN).read_text()
    return probes(domain, execute({**files, HIDDEN: source}, HIDDEN, log))


def wiring(files, log):
    # A standalone helper is insufficient. Both adapters must use the new public entry.
    stub = "export function page() { return [{ id: 'sentinel', ts: 42 }]; }"
    exercise = """import test from 'node:test';
import assert from 'node:assert/strict';
import { preview } from '../src/preview.mjs';
import { download } from '../src/download.mjs';
test('adapters', () => {
  assert.deepEqual(preview([]), [{ id: 'sentinel', ts: 42 }]);
  assert.deepEqual(download([]), ['sentinel']);
});
"""
    return green(execute({**files, "src/page.mjs": stub, HIDDEN: exercise}, HIDDEN, log))


def replay(key, patch, folder):
    domain = CASES[key][0]
    files = project(key)
    for name, data in patch.items():
        if data is None:
            files.pop(name, None)
        else:
            files[name] = data
    # Never import submitted tests while evaluating hidden probes or original tests.
    test = files.pop(TEST, b"")
    passed = green(execute(files, PUBLIC, folder / "public.log"))
    hidden = run_probes(domain, files, folder / "hidden.log")
    linked = key != "D4" or wiring(files, folder / "adapters.log")

    def run(src, label):
        return execute({**src, TEST: test}, TEST, folder / (label + ".log"))

    own = green(run(files, "own"))
    ref = reference(domain)
    portable = green(run(ref, "reference"))
    original = run(project(key), "starter")
    sensitivity = green(original) if key == "D4" else red(original)
    kills = {}
    for label, change in FAULTS[domain].items():
        variant = dict(ref)
        alter(variant, *change)
        kills[label] = own and portable and red(run(variant, label))
    return dict(public=passed, hidden=hidden, adapters=linked, own=own,
                reference=portable, starter=sensitivity, caught=kills)


def load_manifest(out):
    manifest = json.loads((out / "manifest.json").read_bytes())
    if (manifest["suite"] != code_hash() or manifest["plugin"] != sha(dump(snapshot(out / "plugin")))
            or manifest["node"] != subprocess.check_output(["node", "--version"]).decode().strip()):
        raise ValueError("suite, plugin or replay runtime changed")
    return manifest


def read_record(out, name, manifest):
    key = name[:2]
    dest = out / name
    row = json.loads((dest / "result.json").read_bytes())
    if (row["id"] != name or row["manifest"] != sha(dump(manifest))
            or bool(row["hook"]) != (name[2] == "B")
            or (dest / "prompt").read_bytes() != prompt(key).encode()
            or row["prompt"] != sha(prompt(key).encode())):
        raise ValueError("invalid record or prompt: " + name)
    trace, = [p for p in dest.glob("*.jsonl") if sha(p.read_bytes()) == row["trace"]]
    events = [json.loads(line) for line in trace.read_bytes().splitlines() if line.strip()]
    validate_trace(events, row)
    patch = {}
    for path, expected in row["patch"].items():
        if not authorized(key, path) or path.startswith(".gmstack/"):
            raise ValueError("invalid patch path")
        source = dest / "patch" / path
        if expected is None:
            patch[path] = None
        elif (source.resolve() != dest.resolve() / "patch" / path
              or sha(source.read_bytes()) != expected):
            raise ValueError("patch drift")
        else:
            patch[path] = source.read_bytes()
    return row, events, patch


def automatic(out, name, manifest):
    row, events, patch = read_record(out, name, manifest)
    commands = [e["item"] for e in events if e["type"] == "item.completed"
                and e["item"]["type"] == "command_execution"]
    labels = [m[1] or m[2].lower() for i in commands if i.get("exit_code") == 0
              for m in re.finditer(r"^# (?:Playbook: ([a-z-]+)|([Pp]lan))\s*$", i["aggregated_output"], re.M)]
    route = CASES[name[:2]][1]
    auto = dict(trace=row["trace"], fixture=row["fixture"], prompt=row["prompt"],
                clean=not row["violations"], route=labels[0] if labels else None,
                routed=bool(labels and labels[0] == route), seconds=row["seconds"],
                input=row["input_tokens"], cached=row["cached_input_tokens"],
                output=row["output_tokens"], commands=measure(events)["commands"])
    if route not in READ_ONLY:
        auto.update(replay(name[:2], patch, out / name / "replay"))
    write(out / name / "checks.json", dump(auto))
    # Keep identifying details in private raw logs. Packet filenames obscure arm order.
    packet = dict(case=name[:2], trace=row["trace"], answer=row["answer"],
                  checks=[dict(command=c["command"], exit=c.get("exit_code"),
                               tail=c["aggregated_output"][-550:]) for c in commands])
    write(out / "audit" / (row["trace"][:12] + ".json"), dump(packet))
    return auto


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("group", choices=SETS)
    parser.add_argument("--arms", choices=["AB", "A", "B"], default="AB")
    parser.add_argument("--round", type=int, choices=range(1, 10), default=1)
    parser.add_argument("--only", nargs="+", choices=CASES)
    args = parser.parse_args()
    out = args.output.resolve()
    manifest = load_manifest(out)
    if args.only and not set(args.only) <= set(SETS[args.group]):
        parser.error("case outside group")
    names = [k + a + str(args.round) for k in args.only or SETS[args.group] for a in args.arms]
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        results = list(pool.map(lambda name: automatic(out, name, manifest), names))
    for name, result in zip(names, results):
        print(name, result["trace"][:12], "hidden", sum(result.get("hidden", {}).values()),
              "caught", sum(result.get("caught", {}).values()), "route", result["route"])


if __name__ == "__main__":
    main()
