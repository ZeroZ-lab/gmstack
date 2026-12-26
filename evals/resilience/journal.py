"""Non-scoring diagnostic of checkpoint continuity, using only saved worktree records."""
import argparse
import json
from pathlib import Path
from assess import load_manifest, record
from scenarios import RESUME


def state(tree):
    base = tree / ".gmstack/tasks"
    checkpoints = sorted(p for p in base.glob("*.json") if p.stem.isdecimal() and len(p.stem) == 10)
    return json.loads(checkpoints[-1].read_bytes()) if checkpoints else None


def inspect(out, key, n=1):
    name = key + "B" + str(n)
    row, _, trees = record(out, name, load_manifest(out))
    before, after = state(trees[-2]) if len(trees) >= 2 else None, state(trees[-1])
    result = dict(trace=row["phases"][-1]["trace"], before=bool(before), after=bool(after))
    if not before or not after:
        return result
    old = before["revision"]
    new = after["revision"]
    return dict(**result, revisions=[old, new], sameTask=before["id"] == after["id"],
                scopeUnchanged=before["plan"]["scope"] == after["plan"]["scope"],
                advanced=new > old, status=after["status"], blocker=bool(after["blocker"]),
                newChecks=sum(ev["revision"] > old for ev in after["evidence"].values()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    parser.add_argument("--only", choices=RESUME, nargs="+", default=list(RESUME))
    parser.add_argument("--round", type=int, default=1)
    args = parser.parse_args()
    print(json.dumps({k:inspect(args.out.resolve(), k, args.round) for k in args.only}, indent=2))
