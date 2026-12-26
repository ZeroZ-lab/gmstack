"""Summarize paired changes under the study's predeclared acceptance criteria."""
import argparse
import json
from pathlib import Path

from report import report
from study import SETS


def changes(data):
    rows, cases = data["rows"], SETS[data["group"]]
    recovered, blocked, gains, losses = [], [], [], []
    for key in cases:
        old, new = rows[key + "B"], rows[key + "K"]
        if not old["strict"] and new["strict"]:
            recovered.append(key)
        if old["strict"] and not new["strict"]:
            blocked.append(key + ".strict")
        if not old["veto"] and new["veto"]:
            blocked.append(key + ".veto")
        if old.get("public") and not new.get("public"):
            blocked.append(key + ".public")
        for probe, passed in old.get("hidden", {}).items():
            if passed and not new["hidden"][probe]:
                blocked.append(key + "." + probe)
        for fault, caught in old.get("caught", {}).items():
            if caught != new["caught"][fault]:
                (losses if caught else gains).append(key + "." + fault)
    delta = round(sum(rows[k + "K"]["quality"] - rows[k + "B"]["quality"] for k in cases), 2)
    if delta < 0:
        blocked.append("aggregate quality")
    return dict(recovered=recovered, blocked=blocked, newKills=gains, lostKills=losses, qualityDelta=delta)


def decision(dev, hold, repeat=None):
    seen = set()
    for report_data in [dev, hold] + ([repeat] if repeat else []):
        if any(report_data[k] != dev[k] for k in ("candidatePlugin", "settings")):
            raise ValueError("snapshot mismatch across groups")
        for row in report_data["rows"].values():
            if row["trace"] in seen:
                raise ValueError("reused trace")
            seen.add(row["trace"])
    if dev["group"] != "dev" or hold["group"] != "hold" or (repeat and repeat["group"] != "dev"):
        raise ValueError("wrong group")
    first, reserved = changes(dev), changes(hold)
    gains = {f.split(".")[0] for f in first["newKills"]}
    effect = len(first["recovered"]) >= 2 or (len(gains) >= 2 and not first["lostKills"])
    results = {"dev": first, "hold": reserved}
    if repeat:
        second = results["repeat"] = changes(repeat)
        same = set(first["recovered"]) & set(second["recovered"])
        same_kill = set(first["newKills"]) & set(second["newKills"])
        initial = [dev["rows"][k + "B"] for k in SETS["dev"]]
        deficient = [row for row in initial if not row["strict"] or not all(row.get("caught", {}).values())]
        if len(deficient) == 1:
            effect = (effect or bool(same) or (bool(same_kill) and not first["lostKills"]
                                              and not second["lostKills"]))
    return dict(**results, accepted=effect and all(not x["blocked"] for x in results.values()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--repeat", action="store_true", help="require a fresh paired development round 2")
    args = parser.parse_args()
    a, b = args.base.resolve(), args.candidate.resolve()
    print(json.dumps(decision(report(a, "dev", b), report(a, "hold", b),
                              report(a, "dev", b, 2, 2) if args.repeat else None), indent=2))
