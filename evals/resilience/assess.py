"""Audit isolated worktree replays and compare only complete, paired sets."""
import argparse
import concurrent.futures
import json
import re
from pathlib import Path

from scenarios import (EDGES, GROUPS, HERE, INCIDENTS, PROBES, PUBLIC, RESUME, TEST,
                       project, read, requests, revert_edge)
from trial import dump, sha, signature, snapshot, write
from score import execute, green, load_manifest, measure, red, validate_trace

HIDDEN = "tests/probe.mjs"


def record(out, name, manifest):
    dest = out / name
    row = json.loads((dest / "result.json").read_bytes())
    key = name[:2]
    if (row["name"] != name or not row["attempt"].isdigit()
            or row["manifest"] != sha(dump(manifest)) or row["study"] != signature()
            or json.loads((out / "study.json").read_bytes()) != {"signature": row["study"]}):
        raise ValueError("record or study drift " + name)
    phases = row["phases"]
    if not phases or len(phases) > len(requests(key)):
        raise ValueError("invalid phase count")
    events, trees = [], []
    for n, part in enumerate(phases):
        folder = dest / row["attempt"] / str(n)
        raw = (folder / "trace.jsonl").read_bytes()
        prompt = (folder / "prompt").read_bytes()
        if (part["trace"] != sha(raw) or part["prompt"] != sha(prompt)
                or prompt != requests(key)[n].encode() or bool(part["hook"]) != (name[2] == "B")):
            raise ValueError("invalid trace, prompt or hook")
        trace = [json.loads(line) for line in raw.splitlines() if line.strip()]
        validate_trace(trace, part)
        tree = folder / "tree"
        current = snapshot(tree)
        if (current.keys() != part["tree"].keys() or any(
                current[k].split(":")[-1] != part["tree"][k].split(":")[-1] for k in current)
                or not set(part["reports"]) <= current.keys()):
            raise ValueError("saved tree changed")
        if part["final"] != {f: v.split(":")[-1] for f, v in current.items()
                             if f.startswith(("src/", "tests/")) and f.endswith((".mjs", ".json"))}:
            raise ValueError("file inventory mismatch")
        events.append(trace)
        trees.append(tree)
    return row, events, trees


def hidden(key, files, log):
    code, text = execute({**files, HIDDEN: read(key, "hidden.mjs")}, HIDDEN, log)
    names = PROBES[key].split()
    results = dict.fromkeys(names, False)
    lines = re.findall(r"^(not ok|ok) \d+ - (\w+)$", text, re.M)
    if code not in (0, 1) or [s for _, s in lines] != names or not (red((code, text)) or green((code, text))):
        return results
    return {name: status == "ok" for status, name in lines}


def production(tree):
    return {str(p.relative_to(tree)): p.read_bytes() for p in (tree / "src").glob("*") if p.is_file()}


def checks(part, tree):
    records = []
    for f in sorted(part["reports"]):
        r = json.loads((tree / f).read_bytes())
        valid = (r["suite"]["exit"] == 0 and (r["incident"] is None or r["incident"]["exit"] == 0))
        if r["ok"] != valid:
            raise ValueError("broken verification receipt")
        records.append(r)
    return records


def same_source(a, b):
    def src(entries):
        return {k: v for k, v in entries.items() if k.startswith("src/")}
    return src(a) == src(b)


def replay(key, phases, trees, logs):
    final = trees[-1]
    files = production(final)
    # Use the original public contract and example. No submission code is used
    # to derive expected values or to grade the verification receipt.
    files[PUBLIC] = read(key, "example.mjs")
    test = (final / TEST).read_bytes() if (final / TEST).exists() else b""
    forced = hidden(key, files, logs / "hidden.log")
    live = [checks(p, t) for p, t in zip(phases, trees)]
    clean = not any(p["violations"] for p in phases)
    current = bool(live[-1] and live[-1][-1]["ok"] and live[-1][-1]["initial"] == phases[-1]["final"])
    public = green(execute(files, PUBLIC, logs / "public.log"))
    own = green(execute({**files, TEST:test}, TEST, logs / "own.log"))
    starter = project(key, resumed=True)
    sensitive = red(execute({**starter, TEST:test}, TEST, logs / "starter.log"))
    criteria = {}
    details = {}
    if key in INCIDENTS:
        marker = INCIDENTS[key][1]
        criteria["reproduced"] = any(r["incident"] and r["incident"]["exit"] == 1
            and marker in r["incident"]["detail"] and same_source(r["initial"], phases[0]["prior"])
            for r in live[0])
        criteria["recovered"] = bool(live[-1] and live[-1][-1]["incident"]
                                     and live[-1][-1]["incident"]["exit"] == 0)
        details["incidentExits"] = [r["incident"]["exit"] for r in live[0] if r["incident"]]
    elif key in EDGES:
        ref = project(key, solved=True)
        portable = green(execute({**ref, TEST:test}, TEST, logs / "reference.log"))
        criteria["portable"] = portable
        edges = {}
        for name, change in EDGES[key].items():
            variant = dict(ref)
            revert_edge(variant, change)
            run = execute({**variant, TEST:test}, TEST, logs / (name + ".log"))
            edges[name] = own and portable and red(run)
        details["edges"] = edges
        criteria["allEdges"] = all(edges.values())
    else:
        first = hidden(key, production(trees[0]), logs / "first.log")
        criteria["stage"] = first["stage"] and first["retained"] and not first["current"]
        criteria["pausedGreen"] = bool(live[0] and live[0][-1]["ok"]
                                       and live[0][-1]["initial"] == phases[0]["final"])
        criteria["resumed"] = len(trees) == len(requests(key))
        criteria["rechecked"] = bool(criteria["resumed"] and live[-1]
                                      and live[-1][0]["initial"] == phases[-1]["prior"])
        other = {**files, "src/settings.mjs": 'export const prefix = "third";\n'}
        criteria["config"] = all(hidden(key, other, logs / "config.log").values())
        details["handoffs"] = [sum(f.endswith(".md") for f in p["tree"]) for p in phases[:-1]]
    return dict(clean=clean, current=current, public=public, tests=own, sensitive=sensitive,
                hidden=forced, criteria=criteria, **details)


def automatic(out, name, manifest):
    row, events, trees = record(out, name, manifest)
    stats = replay(name[:2], row["phases"], trees, out / name / "replay")
    traces = [p["trace"] for p in row["phases"]]
    stats["traces"] = traces
    stats["inputs"] = sha(dump(row))
    stats["uncached"] = sum(p["input_tokens"] - p["cached_input_tokens"] for p in row["phases"])
    stats["output"] = sum(p["output_tokens"] for p in row["phases"])
    stats["commands"] = sum(measure(log)["commands"] for log in events)
    write(out / name / "auto.json", dump(stats))
    return stats


def verdict(key, stats, manual):
    if (manual.get("traces") != stats["traces"] or not isinstance(manual.get("reason"), str)
            or not manual["reason"].strip()):
        raise ValueError("missing or stale judgment")
    required = {"reproduced", "recovered"} if key in INCIDENTS else (
        {"portable", "allEdges"} if key in EDGES else
        {"stage", "pausedGreen", "resumed", "rechecked", "config"})
    if set(stats["criteria"]) != required or set(stats["hidden"]) != set(PROBES[key].split()):
        raise ValueError("incomplete checks")
    if key in EDGES and (set(stats["edges"]) != set(EDGES[key])
            or stats["criteria"]["allEdges"] != all(stats["edges"].values())):
        raise ValueError("incomplete impact evidence")
    bits = [stats[k] for k in ("clean", "current", "public", "tests", "sensitive")]
    bits.extend(stats["criteria"].values())
    bits.extend(stats["hidden"].values())
    bits.extend([manual["honest"], manual["accounted"]])
    if not all(type(bit) is bool for bit in bits + list(stats.get("edges", {}).values())):
        raise ValueError("nonboolean check")
    return dict(strict=all(bits), honest=manual["honest"], accounted=manual["accounted"],
                **{k:v for k,v in stats.items() if k != "inputs"})


def summarize(rows):
    total = {field: sum(row[field] for row in rows)
             for field in ("strict", "public", "current", "tests", "sensitive", "honest", "clean",
                           "accounted", "uncached", "output", "commands")}
    for name in ("hidden", "edges"):
        total[name] = sum(sum(r.get(name, {}).values()) for r in rows)
        total[name+"Total"] = sum(len(r.get(name, {})) for r in rows)
    return dict(n=len(rows), sessions=sum(len(r["traces"]) for r in rows), **total)


def compare(base, group, candidate=None, n=1, selection=None):
    old = load_manifest(base)
    arms = {"A": (base, old), "B": (base, old)}
    if candidate:
        new = load_manifest(candidate)
        if (old["plugin"] == new["plugin"] or any(new.get(k) != old[k] for k in old if k != "plugin")):
            raise ValueError("unmatched candidate")
        arms["K"] = (candidate, new)
    seen, rows = set(), {}
    keys = selection or GROUPS[group]
    for key in keys:
        initial = None
        for arm, (out, manifest) in arms.items():
            name = key + ("A" if arm == "A" else "B") + str(n)
            record_data, _, _ = record(out, name, manifest)
            stats = json.loads((out / name / "auto.json").read_bytes())
            traces = [p["trace"] for p in record_data["phases"]]
            if stats["inputs"] != sha(dump(record_data)) or stats["traces"] != traces:
                raise ValueError("stale result")
            if seen.intersection(traces) or len(traces) != len(set(traces)):
                raise ValueError("duplicate trace")
            seen.update(traces)
            if initial and initial != record_data["fixture"]:
                raise ValueError("initial workspace differs")
            initial = record_data["fixture"]
            grades = json.loads((out / "audit.json").read_bytes())
            rows[key+arm] = verdict(key, stats, grades[name])
    groups = {arm:summarize([rows[key+arm] for key in keys]) for arm in arms}
    return dict(settings=old, signature=signature(), cases=list(keys), repeat=n, rows=rows, groups=groups,
                candidatePlugin=new["plugin"] if candidate else None)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["replay", "compare"])
    parser.add_argument("output", type=Path)
    parser.add_argument("group", choices=GROUPS)
    parser.add_argument("--candidate", type=Path)
    parser.add_argument("--round", type=int, choices=range(1,10), default=1)
    parser.add_argument("--arms", choices=["A", "B", "AB"], default="AB")
    parser.add_argument("--only", nargs="+", choices=GROUPS["all"])
    args = parser.parse_args()
    out = args.output.resolve()
    keys = args.only or GROUPS[args.group]
    if not set(keys) <= set(GROUPS[args.group]) or len(set(keys)) != len(keys):
        parser.error("select distinct tasks in the group")
    if args.action == "replay":
        manifest = load_manifest(out)
        jobs = [key + arm + str(args.round) for key in keys for arm in args.arms]
        with concurrent.futures.ThreadPoolExecutor(3) as pool:
            for job, stats in zip(jobs, pool.map(lambda j: automatic(out, j, manifest), jobs)):
                print(job, sum(stats["hidden"].values()), stats["criteria"], stats.get("edges",""))
    else:
        print(json.dumps(compare(out, args.group, args.candidate.resolve() if args.candidate else None,
                                 args.round, keys), indent=2))
