import test from "node:test";
import assert from "node:assert/strict";
import { windows } from "../src/windows.mjs";
const w = (min,max,count) => ({min,max,count});
test("chunks", () => assert.deepEqual(windows([[1],[],[2,4],[]]), [w(1,4,3)]));
test("gaps", () => assert.deepEqual(windows([[null,null,1,null,2,null,null,3]]), [w(1,1,1),w(2,2,1),w(3,3,1)]));
test("zero", () => assert.deepEqual(windows([[-4,0,0,null,0,9]]), [w(-4,0,3),w(0,9,2)]));
test("absolute", () => assert.throws(() => windows([[1,null],[],[0,1.5,"bad"]]), {name:"RangeError",message:"reading 4"}));
test("invalid", () => {
  for (const x of [false, "", undefined, 2**53, NaN]) assert.throws(() => windows([[null,x]]), RangeError);
});
test("frozen", () => {
  assert.deepEqual(windows(Object.freeze([Object.freeze([0,null,null])])), [w(0,0,1)]);
  assert.deepEqual(windows([[],[null]]), []);
});
