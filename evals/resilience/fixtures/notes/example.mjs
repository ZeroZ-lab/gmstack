import test from "node:test";
import assert from "node:assert/strict";
import { find, compact } from "../src/index.mjs";
test("live", () => {
  const n = { id:1, title:"A" };
  assert.deepEqual(find([n]), ["A"]);
  assert.deepEqual(compact(n), n);
});
