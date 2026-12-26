import test from "node:test";
import assert from "node:assert/strict";
import { split } from "../src/split.mjs";
import { exportLines } from "../src/export.mjs";

test("largest", () => {
  assert.deepEqual(split(7, Object.freeze([4, 2, 1, 1])), [3, 2, 1, 1]);
  assert.deepEqual(split(2, [1, 1, 1, 1]), [1, 1, 0, 0]);
});

test("refund", () => {
  assert.deepEqual(split(-1, [0, 5, 5]), [0, -1, 0]);
  assert.deepEqual(split(-11, [2, 5]), [-3, -8]);
  assert.deepEqual(split(-0, [7]), [0]);
});

test("exact", () => {
  const m = Number.MAX_SAFE_INTEGER;
  assert.deepEqual(split(m, [m - 1, m]), [4503599627370495, 4503599627370496]);
  assert.deepEqual(split(1, [m - 1, m, m - 2]), [0, 1, 0]);
  assert.deepEqual(split(m - 1, [m, 1]), [m - 2, 1]);
});

test("invalid", () => {
  for (const a of [[2, []], [null, [1]], [3, [0]], [3, [1, -1]], [1, ["1"]],
    [1.1, [2]], [1, [1,,2]], [1, [2 ** 53]], [2 ** 53, [2, 1]], [0, null]]) {
    assert.throws(() => split(...a), RangeError);
  }
});

test("lines", () => {
  const r = Object.freeze({ ref: "A", cents: -1, weights: Object.freeze([0, 1]) });
  const pair = [{ ref: "A", part: 1, cents: 0 }, { ref: "A", part: 2, cents: -1 }];
  assert.deepEqual(exportLines([r, r]), [...pair, ...pair]);
  assert.deepEqual(exportLines([]), []);
});

test("record", () => {
  assert.throws(() => exportLines([{ ref: "r", cents: 9, weights: [1] }, {}, {}]),
    { name: "RangeError", message: "record 2" });
});
