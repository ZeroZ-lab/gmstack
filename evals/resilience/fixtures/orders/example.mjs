import test from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/api.mjs";
test("ready", async () => {
  const ticket = { id: 1, state: "ready" };
  assert.deepEqual(await run("intake", ticket), ticket);
  assert.deepEqual(await run("queue", [ticket]), [ticket]);
});
