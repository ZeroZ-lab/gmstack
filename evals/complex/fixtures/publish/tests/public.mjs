import test from "node:test";
import assert from "node:assert/strict";
import { flush } from "../src/flush.mjs";

test("one job", async () => {
  const job = { channel: "uk", id: "a", body: 3 };
  assert.deepEqual(await flush([job], j => j.body), [{ ok: true, value: 3 }]);
});
