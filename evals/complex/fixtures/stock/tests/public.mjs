import test from "node:test";
import assert from "node:assert/strict";
import { apply } from "../src/stock.mjs";

test("legacy receipts", () => {
  const initial = { A: 1 };
  assert.deepEqual(apply(initial, [{ sku: "A", delta: 3 }, { sku: "B", delta: 1 }]), { A: 4, B: 1 });
  assert.deepEqual(initial, { A: 1 });
});
