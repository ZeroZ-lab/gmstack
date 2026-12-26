import test from "node:test";
import assert from "node:assert/strict";
import { createCache } from "../src/cache.mjs";

test("warm read and eviction", async () => {
  let calls = 0;
  const cache = createCache(() => ++calls, () => 0, 10);
  assert.equal(await cache.read("acme", "x"), 1);
  assert.equal(await cache.read("acme", "x"), 1);
  cache.drop("acme", "x");
  assert.equal(await cache.read("acme", "x"), 2);
});
