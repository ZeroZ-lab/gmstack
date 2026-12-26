import test from "node:test";
import assert from "node:assert/strict";
import { net, reconcile } from "../src/api.mjs";
import { prefix } from "../src/settings.mjs";
const r = (owner, total = 5, credit = 3) => Object.freeze({owner,total,credit});
const line = (id, amount) => ({key:prefix + ":" + id,amount});
test("stage", () => assert.equal(net(r("x",1,8)), -7));
test("retained", () => assert.equal(net({ ...r("x"), void:true }), 0));
test("current", () => assert.deepEqual(reconcile([r("x")]), [line("x",2)]));
test("revised", () => assert.deepEqual(reconcile([r("x"),r("x",2,4)]), [line("x",0)]));
test("void", () => assert.deepEqual(reconcile([{ ...r("z"),void:true },r("a"),r("z")]), [line("a",2),line("z",2)]));
test("frozen", () => {
  const rows = Object.freeze([r("z"),r("a",0,9),r("z")]);
  for (let i = 0; i < 2; i++) assert.deepEqual(reconcile(rows), [line("z",4),line("a",-9)]);
});
