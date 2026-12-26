"""Supplementary D3 sensitivity check. Does not change frozen checks or grades."""
import argparse
import json
from pathlib import Path

from score import HIDDEN, PUBLIC, execute, green, load_manifest, read_record, red, run_probes
from study import FAULTS, TEST, alter, reference

EXTRA = """
import test from "node:test";
import assert from "node:assert/strict";
import { exportLines } from "../src/export.mjs";

test("reject malformed records at the original position", () => {
  const valid = { ref: "K", weights: [1], cents: 5 };
  for (const record of [null, undefined, 0, "record", [], Object.assign(new Date(), valid),
                        { weights: [1], cents: 1 }]) {
    assert.throws(() => exportLines([valid, record]), { name: "RangeError", message: "record 2" });
  }
});
"""


def extended(sparse=False):
    files = reference("report")
    alter(files, "export", "(({ ref, cents, weights }, index) => {\n    try {", """((record, index) => {
    try {
      if (!record || typeof record !== "object" ||
          ![null, Object.prototype].includes(Object.getPrototypeOf(record)) ||
          !Object.hasOwn(record, "ref")) throw new RangeError();
      const { ref, cents, weights } = record;""")
    if sparse:
        alter(files, "export", "return records.flatMap", "return Array.from(records).flatMap")
    return files


HOLE = """
test("reject holes at source position", () => {
  const r = { ref: "K", weights: [1], cents: 5 };
  assert.throws(() => exportLines([r, , r]), { name: "RangeError", message: "record 2" });
});
"""


def control(folder, name, sparse=False):
    _, _, patch = read_record(folder, name, load_manifest(folder))
    tests = patch.get(TEST) or b""
    logs = folder / name / ("sparse" if sparse else "supplement")
    ref = extended(sparse)
    if not green(execute(ref, PUBLIC, logs / "public.log")) or not all(
            run_probes("report", ref, logs / "hidden.log").values()):
        raise ValueError("extended implementation failed original contract")
    if sparse and not red(execute({**extended(), HIDDEN: EXTRA + HOLE}, HIDDEN, logs / "hole.log")):
        raise ValueError("invalid sparse control")
    for files, expect, label in [(reference("report"), red, "old"), (ref, green, "new")]:
        if not expect(execute({**files, HIDDEN: EXTRA + (HOLE if sparse else "")}, HIDDEN, logs / (label + ".log"))):
            raise ValueError("failed control " + label)
    portable = green(execute({**ref, TEST: tests}, TEST, logs / "extended.log"))
    caught = {}
    for label, mutation in FAULTS["report"].items():
        variant = dict(ref)
        alter(variant, *mutation)
        caught[label] = portable and red(execute({**variant, TEST: tests}, TEST, logs / (label + ".log")))
    return {"extended": portable, "caught": caught}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    parser.add_argument("--arms", choices=["AB", "A", "B"], default="AB")
    parser.add_argument("--round", type=int, default=1)
    parser.add_argument("--sparse", action="store_true", help="also require errors for holes in the batch")
    args = parser.parse_args()
    print(json.dumps({arm: control(args.out.resolve(), f"D3{arm}{args.round}", args.sparse) for arm in args.arms}, indent=2))
