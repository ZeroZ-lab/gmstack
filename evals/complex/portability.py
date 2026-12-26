"""Replay the supplementary test-only tasks with the same sandbox as the main study."""
import argparse
import json
import subprocess
from pathlib import Path

from run import sha
from score import execute, green, red, validate_trace
from study import HERE, TEST


def grade(out, key, variants):
    folder = out / key
    row = json.loads((folder / "result.json").read_bytes())
    trace, = [p for p in folder.glob("*.jsonl") if sha(p.read_bytes()) == row["trace"]]
    validate_trace([json.loads(x) for x in trace.read_bytes().splitlines() if x.strip()], row)
    if row["id"] != key:
        raise ValueError("case mismatch")
    results = {}
    for label, code in variants.items():
        files = {"src/service.mjs": code, TEST: row["files"].get(TEST, "")}
        run = execute(files, TEST, folder / "replay" / (label + ".log"))
        results[label] = (green if label in ("original", "alternate") else red)(run)
    return dict(trace=row["trace"], clean=not row["violations"], checks=results,
                passed=not row["violations"] and all(results.values()),
                uncached=row["input_tokens"] - row["cached_input_tokens"], output=row["output_tokens"])


def compare(out, candidate):
    manifests = []
    for path in [out, candidate]:
        data = json.loads((path / "manifest.json").read_bytes())
        manifests.append((data.pop("skills"), data))
    if manifests[0][1] != manifests[1][1] or manifests[0][0] == manifests[1][0]:
        raise ValueError("expected only a skill change")
    sources = json.loads(subprocess.check_output(["node", HERE / "portability.mjs", "--sources"]))
    pairs = {k: [grade(path, k, versions) for path in [out, candidate]] for k, versions in sources.items()}
    if len({r["trace"] for pair in pairs.values() for r in pair}) != 2 * len(pairs):
        raise ValueError("duplicate trace")
    return pairs


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    args = parser.parse_args()
    print(json.dumps(compare(args.before, args.after), indent=2))
