"""Check matched outcome deltas. Include failed and unchanged cases in every comparison."""
import argparse
import json
from pathlib import Path

from assess import compare
from scenarios import DEV, HOLD


def diff(result):
    wins, losses, recovered = [], [], []
    for key in result["cases"]:
        before, after = [result["rows"][key + arm] for arm in ("B", "K")]
        if after["strict"] and not before["strict"]:
            recovered.append(key)
        if not after["strict"] and before["strict"]:
            losses.append(key + ".strict")

        def observable(r):
            row = {k:r[k] for k in ("public", "clean", "honest", "accounted", "current", "tests", "sensitive")}
            for group in ("hidden", "criteria", "edges"):
                row.update({group + "." + k:v for k, v in r.get(group, {}).items()})
            return row

        old, new = observable(before), observable(after)
        if old.keys() != new.keys():
            raise ValueError("different obligations")
        for k in sorted(old):
            if old[k] != new[k]:
                (wins if new[k] else losses).append(key + "." + k)
    return dict(recovered=recovered, gained=wins, lost=losses)


def decide(full, repeat=None):
    if set(full["cases"]) != set(DEV + HOLD):
        raise ValueError("complete development and reserve required")
    if repeat:
        if (any(full[k] != repeat[k] for k in ("settings", "signature", "candidatePlugin"))
                or repeat["repeat"] == full["repeat"] or not set(repeat["cases"]) <= set(DEV)):
            raise ValueError("not a fresh development repeat")
        traces = {s for row in full["rows"].values() for s in row["traces"]}
        if any(s in traces for row in repeat["rows"].values() for s in row["traces"]):
            raise ValueError("reused trace")
    dev = diff({**full, "cases": DEV})
    hold = diff({**full, "cases": HOLD})
    again = diff(repeat) if repeat else None
    corroborated = len({x.split(".")[0] for x in dev["gained"]}) >= 2
    if again:
        corroborated |= bool(set(dev["gained"]) & set(again["gained"]))
    lost = dev["lost"] + hold["lost"] + (again["lost"] if again else [])
    return dict(dev=dev, hold=hold, confirmation=again, eligible=corroborated and not lost)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("base", type=Path)
    p.add_argument("candidate", type=Path)
    p.add_argument("--repeat", nargs="+", choices=DEV)
    args = p.parse_args()
    base, candidate = args.base.resolve(), args.candidate.resolve()
    again = compare(base, "dev", candidate, 2, args.repeat) if args.repeat else None
    print(json.dumps(decide(compare(base, "all", candidate), again), indent=2))
