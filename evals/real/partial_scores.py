"""Offline paired totals for partial.py report. Manual claim review is separate."""
import json
import sys
from pathlib import Path

from partial import CASES


def compare(data):
    rows = data["rows"]
    arms = "ABK" if data["candidate"] else "AB"
    new = arms[-1]
    expected = {k + a + n for k in CASES for a in arms for n in "123"}
    if set(rows) != expected or len({r["trace"] for r in rows.values()}) != len(expected):
        raise ValueError("missing or duplicate runs")

    def totals(a, keys=CASES, runs="123"):
        records = [rows[k + a + n] for k in keys for n in runs]
        return {col:sum(r[col] for r in records)
                for col in ("functional","ready","portable","commands","uncached","output")}

    rounds = [{a:totals(a, runs=n) for a in arms} for n in "123"]
    merged = {a:totals(a) for a in arms}
    by_case = {k:{a:totals(a, keys=k)["ready"] for a in arms} for k in CASES}
    gains = {a:[k for k,d in by_case.items() if d[new] > d[a]] for a in arms[:-1]}
    losses = {a:[k for k,d in by_case.items() if d[new] < d[a]] for a in arms[:-1]}
    tests = {
        "everyRound": all(r[new]["ready"] > r["A"]["ready"] for r in rounds),
        "margin": 10 * (merged[new]["ready"] - merged["A"]["ready"]) >= 3 * len(CASES),
        "functional": all(r[new]["functional"] >= r["A"]["functional"] for r in rounds),
        "breadth": len(gains["A"]) >= 3,
        "retained": all(merged[new][k] >= merged["B"][k] for k in ("functional", "ready")),
    }
    return dict(pooled=merged, rounds=rounds, projects=by_case, gains=gains, losses=losses,
                stability=tests, numericCriteriaMet=all(tests.values()))


if __name__ == "__main__":
    print(json.dumps(compare(json.loads(Path(sys.argv[1]).read_text())), indent=2))
