import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { apply } from "../src/stock.mjs";

const v = { v: 2, op: "a", sku: "S", delta: 3 };
const old = { sku: "S", delta: 2 };
const bad = (a, n) => assert.throws(() => apply({}, a), { message: "row " + n });

test("replay", () => {
  const initial = Object.freeze({ A: 0 });
  const rows = Object.freeze([v, old, old, { ...v, source: "retry" }].map(Object.freeze));
  assert.deepEqual(apply(initial, rows), { A: 0, S: 7 });
  assert.deepEqual(apply({}, [v]), { S: 3 });
});

test("conflict", () => {
  bad([old, v, { ...v, sku: "B" }], 3);
  bad([v, { ...v, delta: 0 }], 2);
  const initial = { S: 1 };
  assert.throws(() => apply(initial, [v, null]), { message: "row 2" });
  assert.deepEqual(initial, { S: 1 });
});

test("bounds", () => {
  bad([{ ...v, delta: -1 }, old], 1);
  bad([{ ...old, delta: Number.MAX_SAFE_INTEGER }, old], 2);
  bad([v, { ...old, delta: 1.5 }], 2);
});

test("wire", () => {
  for (const r of [null, [], { ...v, v: "2" }, { ...v, op: "" }, { ...old, op: "n" },
    { ...old, v: null }, { ...v, op: 1 }, { ...v, sku: "" }, { ...old, delta: "2" }]) bad([r], 1);
});

test("literal", () => {
  const r = { ...v, sku: "__proto__", op: "toString" };
  assert.deepEqual(apply({ constructor: 1 }, [r, r]), { constructor: 1, ["__proto__"]: 3 });
  const s = {};
  assert.notEqual(apply(s, []), s);
});

test("cli", () => {
  const run = rows => spawnSync(process.execPath, ["src/import.mjs"], {
    input: JSON.stringify({ initial: {}, rows }), encoding: "utf8", timeout: 3000
  });
  const ok = run([v, old, v]), err = run([old, v, { ...v, delta: 9 }]);
  assert.equal(ok.status, 0);
  assert.deepEqual(JSON.parse(ok.stdout), { S: 5 });
  assert.equal(ok.stderr, "");
  assert.deepEqual([err.status, err.stdout, err.stderr], [2, "", "row 3\n"]);
});
