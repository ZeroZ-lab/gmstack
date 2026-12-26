"""Post-study checks for interactions between existing and submitted tests."""
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sys

from collect import environment, load_manifest, read_trial
from corpus import COMMON, Corpus, green, run
from partial import CASES, Partial, interpreter
from scorecard import COUNTS


def replay(repos, python, base, candidate, logs):
    case = Corpus(repos,"J")
    rows = {}
    for n in "123":
        for arm, folder in (("A",base), ("B",base), ("K",candidate)):
            tag = "J" + ("B" if arm == "K" else arm) + n
            label = "J" + arm + n
            row, patch, _ = read_trial(repos, python, folder, tag, load_manifest(folder), case)
            prior = json.loads((folder/tag/"replay.json").read_bytes())["results"]
            counts = prior["own"]["passed"] + COUNTS["J"][1]
            trials = {}
            # Authenticate against the unchanged original prompt above.
            # Only this new replay process receives the alternative seed.
            original = COMMON["PYTHONHASHSEED"]
            try:
                for seed in ("0", "17", "91"):
                    COMMON["PYTHONHASHSEED"] = seed
                    log = logs / label / (seed + ".log")
                    status = run(case, python, {**patch, **case.hidden}, log, "both")
                    failed = [s.split(" - ")[0] for s in log.read_text(errors="replace").splitlines()
                              if s.startswith("FAILED tests/")]
                    trials[seed] = dict(**status, custom=sum("test_custom_async_iteratable_filter" in name
                                                             for name in failed))
            finally:
                COMMON["PYTHONHASHSEED"] = original
            rows[label] = dict(trace=row["trace"], expected=counts, runs=trials)
    return rows


def handoffs(repos, python, base, candidate, logs):
    """Run the original public command on native and final-snapshot submissions."""
    def check(tag):
        out = base if tag[1] == "A" else candidate
        case = Partial(repos, python, tag[0])
        row, patch, _ = read_trial(repos, python, out, tag, load_manifest(out), case)
        prior = json.loads((out / tag / "checks" / "results.json").read_bytes())["measures"]
        old, _, skips, xfail = case.spec.counts
        expected = old + prior["own"]["passed"]
        actual = run(case, python, {**case.seed, **patch}, logs / (tag + ".log"), "both")
        ok = green(actual) and (actual["passed"], actual["skipped"], actual["xfailed"]) == (expected, skips, xfail)
        return tag, dict(trace=row["trace"], expected=expected, ok=ok, combined=actual)

    with ThreadPoolExecutor(3) as pool:
        return dict(pool.map(check, [k+a+n for n in "123" for k in CASES for a in "AB"]))


if __name__ == "__main__":
    repos, py, base, candidate, logs = map(Path, sys.argv[1:6])
    if sys.argv[6:] not in ([], ["--partial"]):
        raise SystemExit("expected optional --partial")
    check, validate = (handoffs, interpreter) if sys.argv[6:] else (replay, environment)
    print(json.dumps(check(repos.resolve(), validate(py), base.resolve(), candidate.resolve(), logs), indent=2))
