"""Compare three predeclared, complete holdout panels, preserving project pairing."""
import json
from pathlib import Path
from statistics import mean

from projects import HOLD
from scorecard import totals


def decide(panels):
    if sorted(p["repeat"] for p in panels) != [1, 2, 3]:
        raise ValueError("need three fresh panels")
    panels = sorted(panels, key=lambda p: p["repeat"])
    traces = set()
    rounds = []
    scores = {k:{arm:[] for arm in "ABK"} for k in HOLD}
    for p in panels:
        if (p["projects"] != HOLD or not p["candidate"]
                or any(p[field] != panels[0][field] for field in ("conditions", "suite", "candidate"))):
            raise ValueError("changed cases or conditions")
        for k in HOLD:
            for arm in "ABK":
                row = p["rows"][k + arm]
                if row["trace"] in traces:
                    raise ValueError("reused trace")
                traces.add(row["trace"])
                scores[k][arm].append(row["protected"])
        rounds.append({arm:totals([p["rows"][k + arm] for k in HOLD]) for arm in "ABK"})
    pooled = {arm:totals([p["rows"][k + arm] for p in panels for k in HOLD]) for arm in "ABK"}
    gains = {arm:[k for k, group in scores.items() if mean(group["K"]) > mean(group[arm])] for arm in "AB"}
    losses = {arm:[k for k, group in scores.items() if mean(group["K"]) < mean(group[arm])] for arm in "AB"}
    old, base, new = (pooled[a] for a in "ABK")
    tests = {
        "everyRound": all(p["K"]["protected"] > p["A"]["protected"] for p in rounds),
        "margin": new["protected"] - old["protected"] >= 0.10 - 1e-9,
        "functional": all(p["K"]["functional"] >= p["A"]["functional"] for p in rounds),
        "strict": new["strict"] > old["strict"],
        "breadth": len(gains["A"]) >= 3,
        "aboveBase": new["protected"] > base["protected"] and new["functional"] >= base["functional"],
    }
    confirmation = {
        "functional": new["functional"] >= base["functional"],
        "strict": new["strict"] >= base["strict"],
        "breadth": len(gains["B"]) >= 2,
    }
    return {"rounds": rounds, "pooled": pooled, "gains": gains, "losses": losses, "stability": tests,
            "numericCriteriaMet": all(tests.values()), "independentConfirmation": confirmation}


if __name__ == "__main__":
    import sys
    print(json.dumps(decide([json.loads(Path(f).read_bytes()) for f in sys.argv[1:]]), indent=2))
