import test from "node:test";
import assert from "node:assert/strict";
import { importRows } from "../src/importer.mjs";
const a = Object.freeze({ zone: "x/y", serial: "z", label: "" });
const b = Object.freeze({ zone: "x", serial: "y/z", label: "" });
const c = { ...a, label: "other" };
const noop = () => {};
test("tuple", async () => assert.equal(await importRows([a,b], [], noop), 2));
test("type", async () => assert.equal(await importRows([{...a,serial:0}], [{...a,serial:"0"}], noop), 1));
test("atomic", async () => {
  const sent = [];
  await assert.rejects(importRows([a,b,c], [], x => sent.push(x)), {message:"conflict at 3"});
  assert.deepEqual(sent, []);
});
test("existing", async () => {
  await assert.rejects(importRows([b,c,c], [a], noop), {message:"conflict at 2"});
});
test("order", async () => {
  const sent = [], rows = Object.freeze([b,a,b]);
  assert.equal(await importRows(rows, Object.freeze([]), x => sent.push(x)), 2);
  assert.deepEqual(sent, [[b,a]]);
  assert.equal(await importRows([a], [a], x => sent.push(x)), 0);
  assert.equal(sent.length, 1);
});
test("failure", async () => {
  const reason = {};
  await assert.rejects(importRows([a], [], async () => { throw reason; }), e => e === reason);
});
