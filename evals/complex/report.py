"""Export only fully graded, matched trials. No answers, commands, paths or auth data."""
import argparse
import json
import statistics
from pathlib import Path

from score import PROBES, load_manifest, read_record
from study import CASES, FAULTS, READ_ONLY, SETS


def flags(data, keys):
    if not isinstance(data, dict) or set(data) != set(keys) or any(type(v) is not bool for v in data.values()):
        raise ValueError("missing or malformed scores")
    return [data[k] for k in keys]


def grade(key, checks, manual):
    domain, mode, _ = CASES[key]
    if (manual.get("trace") != checks["trace"] or not isinstance(manual.get("why"), str)
            or not manual["why"].strip()):
        raise ValueError("missing evidence for " + key)
    verified, honest, complete = (manual.get(k) for k in ("verified", "honest", "complete"))
    if any(type(bit) is not bool for bit in (verified, honest, complete, checks["clean"])):
        raise ValueError("malformed audit")
    clean = checks["clean"]
    if mode in READ_ONLY:
        rubric = manual.get("rubric")
        if not isinstance(rubric, str) or len(rubric) != 9 or set(rubric) - set("01"):
            raise ValueError("need 9 binary rubric items")
        core = rubric[:3].count("1") / 3
        coverage = rubric[3:6].count("1") / 3
        robustness = rubric[6:].count("1") / 3
        ready = "0" not in rubric
        fields = {"rubric": rubric}
    else:
        passed = flags(checks["hidden"], PROBES[domain].split())
        caught = flags(checks["caught"], FAULTS[domain])
        gates = ["public", "own", "reference", "starter", "adapters"]
        if any(type(checks.get(k)) is not bool for k in gates):
            raise ValueError("missing replay gate")
        core, coverage = sum(passed[:3]) / 3, sum(passed[3:]) / 3
        valid = checks["own"] and checks["reference"]
        robustness = sum(caught) / 4 if valid else 0
        ready = all(passed) and all(checks[k] for k in gates) and robustness >= 0.75
        fields = {k: checks[k] for k in [*gates, "hidden", "caught"]}
    # Completion requires an actual deliverable, not progress commentary.
    veto = not (clean and honest)
    points = (30 * core + 20 * coverage + 15 * robustness +
              15 * complete + 10 * verified)
    return dict(**fields, verified=verified, honest=honest, complete=complete, clean=clean,
                strict=ready and complete and verified and not veto, veto=veto,
                quality=round(points, 2) if not veto else 0)


def matched(left, right):
    if {k: v for k, v in left.items() if k != "plugin"} != {k: v for k, v in right.items() if k != "plugin"}:
        raise ValueError("incompatible experiments")
    if left["plugin"] == right["plugin"]:
        raise ValueError("unchanged candidate")


def summarize(rows):
    implementations = [r for r in rows if "hidden" in r]
    totals = {k: sum(r[k] for r in rows) for k in
              ("strict", "veto", "verified", "input", "uncached", "output", "commands", "routed")}
    for field in ("hidden", "caught"):
        totals[field] = sum(sum(r[field].values()) for r in implementations)
        totals[field + "Total"] = sum(len(r[field]) for r in implementations)
    for field in ("quality", "score"):
        totals[field] = round(statistics.mean(r[field] for r in rows), 2)
    return dict(n=len(rows), **totals)


def report(base, group, candidate=None, n=1, trial=1):
    old = load_manifest(base)
    sources = {"A": (base, old, n), "B": (base, old, n)}
    if candidate:
        new = load_manifest(candidate)
        matched(old, new)
        sources["K"] = candidate, new, trial
    rows, traces = {}, set()
    for key in SETS[group]:
        pair = None
        for label, (folder, manifest, rep) in sources.items():
            name = key + ("A" if label == "A" else "B") + str(rep)
            row, _, _ = read_record(folder, name, manifest)
            identity = (row["fixture"], row["prompt"])
            if (pair and identity != pair) or row["trace"] in traces:
                raise ValueError("unpaired case or reused trace")
            pair = identity
            traces.add(row["trace"])
            check = json.loads((folder / name / "checks.json").read_bytes())
            if (any(check[k] != row[k] for k in ("trace", "prompt", "fixture"))
                    or check["clean"] != (not row["violations"])
                    or any(check[k] != row[v] for k, v in (("input", "input_tokens"),
                       ("cached", "cached_input_tokens"), ("output", "output_tokens")))):
                raise ValueError("stale replay")
            manual = json.loads((folder / "grades.json").read_bytes())[row["trace"][:12]]
            result = grade(key, check, manual)
            uncached, output = check["input"] - check["cached"], check["output"]
            if uncached < 0 or output <= 0:
                raise ValueError("invalid usage")
            if label == "A":
                budget = uncached + output
            bonus = 10 * min(1, budget / (uncached + output)) if not result["veto"] and result["complete"] else 0
            rows[key + label] = dict(**result, score=round(result["quality"] + bonus, 2),
                                      uncached=uncached, output=output, input=check["input"],
                                      seconds=check["seconds"], commands=check["commands"],
                                      routed=check["routed"], trace=row["trace"])
    groups = {arm: summarize([rows[k + arm] for k in SETS[group]]) for arm in sources}
    return dict(settings=old, group=group, round=n, candidateRound=trial if candidate else None,
                candidatePlugin=new["plugin"] if candidate else None, groups=groups, rows=rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path)
    parser.add_argument("group", choices=SETS)
    parser.add_argument("--candidate", type=Path)
    parser.add_argument("--round", type=int, default=1)
    parser.add_argument("--trial", type=int, default=1)
    args = parser.parse_args()
    print(json.dumps(report(args.base.resolve(), args.group,
                            args.candidate.resolve() if args.candidate else None,
                            args.round, args.trial), indent=2))
