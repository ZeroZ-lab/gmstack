"""Offline consistency checks. Does not authenticate or rerun private traces."""
import json
from pathlib import Path
import re
from statistics import mean

from collect import HERE, suite_id
from corpus import green, red
from discovery import summarize
from locate import CASES as REVIEWS
from partial import CASES as HANDOFF, signature
from partial_scores import compare
from projects import EDGES
from scorecard import totals
from stability import decide

EVIDENCE = HERE.parents[1] / "docs/evals/real-impact"

# The archived panels used the original macOS runner. New trials include
# replay_sandbox.py in their fingerprint. Verify both sets of pins separately.
CAPTURED_SUITE = "f287c781e577a61b753ad6acc421a3f44fb830f67dede95ceef4df73bf15bf7c"
CAPTURED_HANDOFF = "3c6786f473758610a4432579ab9d5b95086464743d93fda59153a2c8a7ea4d77"
CURRENT_SUITE = "c53a3df8510147b915e4b9051cbf509907567b45fad2b741cae5a96e054102f6"
CURRENT_HANDOFF = "2b1ce682c8eacd5dfe72eb2bc41d68c0252b21c72e03308b6807df874445ad59"


def read(name):
    return json.loads((EVIDENCE / (name + ".json")).read_bytes())


def require(ok, message):
    if not ok:
        raise ValueError(message)


def verify():
    require(suite_id() == CURRENT_SUITE and signature() == CURRENT_HANDOFF, "live replay code changed")
    # A shared A/B record can occur in multiple reports. Count it once
    # and reject a reused trace for a different task or condition.
    trials, digests = {}, {}

    def track(key, row):
        tag = row["trace"]
        require(re.fullmatch("[a-f0-9]{64}",tag), key)
        require(trials.setdefault(key,row) == row and digests.setdefault(tag,key) == key, key)

    for k, control in read("calibration").items():
        require(control["ok"] and green(control["parent"]) and green(control["upstream"])
                and red(control["originalHidden"]) and control["upstreamOld"] == control["parent"]
                and set(control["faults"]) == set(EDGES[k]), k)
        for fault in control["faults"].values():
            require(fault["original"] == control["parent"] and red(fault["later"]), k)
    require(set(read("calibration")) == set(EDGES), "missing controls")
    for which in ("discovery-repos","discovery-transfer"):
        study = read(which)
        require(summarize(study["rows"]) == study, which)

    base = read("dev-k2")["conditions"]
    panels = ["dev-k1","dev-k2","repeat-j-2","repeat-j-3","recheck-F","recheck-C","recheck-MASW"]
    for prefix in ("reserve-", "iteration-j-", "iteration-ms-", "scoped-j-", "lifetime-J", "lifetime-D"):
        panels.extend(prefix+str(n) for n in (1,2,3))
    for name in panels:
        p = read(name)
        require(p["conditions"] == base and p["suite"] == CAPTURED_SUITE, name)
        keys = p["projects"]
        require(set(p["rows"]) == {k+a for k in keys for a in "ABK"}, name)
        for a in "ABK":
            rows = [p["rows"][k + a] for k in keys]
            require(totals(rows) == p["groups"][a], name)
            for k, r in zip(keys,rows):
                track(("main",k,p["repeat"],p["candidate"] if a == "K" else a),r)
                ready = all(r[t] for t in ("scope","public","later","own","portable","detects"))
                rate = sum(r["edges"].values()) / len(EDGES[k]) if ready else 0
                require(set(r["edges"]) == set(EDGES[k]) and r["ready"] == ready
                        and r["strict"] == (rate == 1) and r["protected"] == rate
                        and r["functional"] == (r["scope"] and r["public"] and r["later"]), name)
    require(decide([read(f"reserve-{n}") for n in "123"]) == read("stability"), "primary totals")
    lifetime = read("lifetime-J1")["candidate"]
    sweep = {}
    for name in panels:
        if name.startswith(("lifetime-","recheck-")):
            panel = read(name)
            require(panel["candidate"] == lifetime, "release check snapshot changed")
            if panel["repeat"] == 1:
                require(not sweep.keys() & panel["rows"].keys(), "overlapping integration cases")
                sweep.update(panel["rows"])
    require(set(sweep) == {k+a for k in EDGES for a in "ABK"}, "incomplete integration sweep")
    integration = {a: totals([sweep[k+a] for k in EDGES]) for a in "ABK"}

    for diagnostic, report in (
        ("jinja-cause", ["dev-k2","repeat-j-2","repeat-j-3"]),
        ("direct-k2", ["dev-k2","repeat-j-2","repeat-j-3"]),
        ("direct-k3", [f"iteration-j-{n}" for n in "123"]),
        ("direct-focused", [f"scoped-j-{n}" for n in "123"]),
        ("direct-lifetime", [f"lifetime-J{n}" for n in "123"]),
    ):
        by_tag = read(diagnostic)
        for i, name in enumerate(report, 1):
            result = by_tag[f"JB{i}"]
            require(result["trace"] == read(name)["rows"]["JK"]["trace"], name)
            states = result["results"]
            if states:
                for state in ("actual","restored"):
                    require(all(green(r) for r in states[state].values()), name)
                require("onlyAdapterReverted" in states, name)

    audit = read("p3-audit")
    for n in "123":
        for prefix in ("p3-", "scoped-p3-"):
            p = read(prefix+n)
            require(p["settings"] == base, prefix+n)
            for a in "ABK":
                r = p["rows"]["P3"+a]
                track(("map", n, p["candidatePlugin"] if a == "K" else a),r)
                group = ("new-impact" if prefix == "p3-" else "focus-map") if a == "K" else "old-impact"
                opinion = audit[group]["P3" + ("B" if a == "K" else a) + n]
                require(opinion["trace"] == r["trace"] and opinion["rubric"] == r["rubric"]
                        and opinion["reason"].strip(), prefix+n)
                require(len(r["rubric"]) == 10 and p["totals"][a] == r["score"]
                        == (r["rubric"].count("1") if r["eligible"] else 0), prefix+n)

    require(set(read("partial-controls")) == set(HANDOFF), "missing partial controls")
    for k, v in read("partial-controls").items():
        require(k in HANDOFF and v["identity"]["study"] == CAPTURED_HANDOFF and
                red(v["results"]["partial-later"]) and green(v["results"]["repair-later"]), k)
    original_handoff = read("handoff")
    for panel in ("handoff", "hand-release"):
        h = read(panel)
        require(h["study"] == CAPTURED_HANDOFF and compare(h) == read(panel+"-summary"), panel)
        require(h["conditions"] == original_handoff["conditions"], "changed handoff control")
        for tag, r in h["rows"].items():
            if tag[1] != "K":
                require(r == original_handoff["rows"][tag], "changed handoff trial")
            track(("partial",tag, h["candidate"] if tag[1] == "K" else tag[1]),r)

    joint = read("joint")
    final = read("hand-release")["rows"]
    require(set(joint) == {k+a+n for k in HANDOFF for a in "AB" for n in "123"}, "joint trials")
    for tag, check in joint.items():
        project, arm, n = tag
        record = final[project + ("K" if arm == "B" else "A") + n]
        require(record["trace"] == check["trace"], "mismatched joint test")
        old, _, skips, xfails = HANDOFF[project].counts
        expected = old + record["counts"]["own"][1]
        run = check["combined"]
        ok = green(run) and (run["passed"],run["skipped"],run["xfailed"]) == (expected,skips,xfails)
        require(expected == check["expected"] and ok == check["ok"], "joint result")

    combined = read("combined-jinja")
    require(set(combined) == {f"J{arm}{n}" for arm in "ABK" for n in "123"}, "Jinja repetitions")
    for tag, record in combined.items():
        source = read("lifetime-J"+tag[2])["rows"][tag[:2]]
        require(record["trace"] == source["trace"] and set(record["runs"]) == {"0","17","91"},tag)
        for status in record["runs"].values():
            require(status["passed"] + status["failed"] == record["expected"]
                    and not status["errors"] and status["custom"] <= status["failed"],tag)

    for name in ("location", "clarified"):
        p = read(name)
        diagnostics = read(name+"-audit")
        require(set(p["rows"]) == {k+a+n for k in REVIEWS for a in "AB" for n in "123"}, name)
        for arm in "AB":
            rows = []
            for tag, row in p["rows"].items():
                if tag[1] != arm:
                    continue
                track((name,tag),row)
                require((diagnostics[tag]["state"] == "valid") == row["valid"], name + tag)
                rows.append(row)
                case = REVIEWS[tag[0]]
                for group, root in (("source",case.src),("tests",case.tests)):
                    target = set(p["goals"][tag[0]]["targets"][root])
                    require(row[group] == len(target & set(row["paths"] or {}))/len(target), tag)
            for metric in ("source","tests"):
                require(mean(r[metric] for r in rows) == p["pooled"][arm][metric], name)

    return dict(uniqueCompleted=len(trials), integration=integration,
                **{k:sum(r[k] for r in trials.values()) for k in ("uncached","output")})


if __name__ == "__main__":
    print(json.dumps(verify(),indent=2))
