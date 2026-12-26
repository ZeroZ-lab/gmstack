import test from "node:test";
import assert from "node:assert/strict";
import { drain } from "../src/feed.mjs";
test("one page", async () => {
  const seen = [];
  assert.equal(await drain(() => ({ items: [1], next: null }), x => seen.push(x), () => {}, null), 1);
  assert.deepEqual(seen, [1]);
});
