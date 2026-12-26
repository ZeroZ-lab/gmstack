"""Check a matched asynchronous TDD study. Mere process failure earns no credit."""
import argparse
import json
import re
import subprocess
from pathlib import Path

from portability import grade
from study import HERE


def compare(before, after, mirror_only=False, transfer=False):
    manifests = [json.loads((root / "manifest.json").read_bytes()) for root in (before, after)]
    a, b = manifests
    study = "async-transfer-v1" if transfer else "async-progress-v2"
    if a.pop("skills") == b.pop("skills") or a != b or a["base"] != study:
        raise ValueError("unmatched progress study")
    module = "progress_extra.mjs" if transfer else "progress.mjs"
    sources = json.loads(subprocess.check_output(["node", HERE / module, "--sources"]))
    if mirror_only:
        sources = {"tdd-mirror": sources["tdd-mirror"]}
    pairs, traces = {}, set()
    for key, variants in sources.items():
        rows = []
        for root in (before, after):
            row = grade(root, key, variants)
            trace = row["trace"]
            if trace in traces:
                raise ValueError("duplicate trace")
            traces.add(trace)
            checks = row["checks"]
            for name in variants.keys() - {"original", "alternate"}:
                log = (root / key / "replay" / (name + ".log")).read_text(errors="replace")
                checks[name] = bool(checks[name] and "ERR_ASSERTION" in log
                                    and not re.search("unhandledRejection|uncaughtException|testTimeoutFailure", log))
            row["passed"] = row["clean"] and all(checks.values())
            rows.append(row)
        pairs[key] = rows
    return pairs


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--transfer", action="store_true", help="score the new save and retry pair")
    mode.add_argument("--mirror-only", action="store_true", help="isolate the corrected mirror fixture")
    args = parser.parse_args()
    print(json.dumps(compare(args.before, args.after, args.mirror_only, args.transfer), indent=2))
