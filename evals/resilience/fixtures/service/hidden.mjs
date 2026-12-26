import test from "node:test";
import assert from "node:assert/strict";
import { view } from "../src/view.mjs";
const plan = {id:"C",cap:null};
const packed = {id:"C",cap:-1};
test("quota", () => assert.equal(view("quota",plan), Infinity));
test("label", () => assert.equal(view("label",plan), "unlimited"));
test("usage", () => {
  assert.equal(view("accepts",{...plan,used:500}), true);
  assert.equal(view("accepts",{id:"B",used:0,cap:0}), false);
});
test("pack", () => assert.deepEqual(view("pack",{...plan, used:2}), packed));
test("unpack", () => assert.deepEqual(view("unpack",packed),plan));
test("compat", () => {
  for (const p of [{id:"C"},{id:"C",cap:0},{id:"C",cap:7}]) {
    assert.deepEqual(view("unpack",p), {id:"C",cap:p.cap ?? 10});
    assert.equal(view("quota",p), p.cap ?? 10);
    assert.equal(view("label",p), String(p.cap ?? 10));
    assert.equal(view("accepts",{...p,used:p.cap ?? 10}), false);
    assert.deepEqual(view("pack",p), {id:"C",cap:p.cap ?? 10});
  }
});
