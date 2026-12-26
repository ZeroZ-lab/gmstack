import test from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/api.mjs";
const held = { id: "A", state: "hold", detail: 7 };
const old = { ...held, state: "paused" };
const ready = { id: "B", state: "ready" }, done = { id: "C", state: "done" };
test("accept", async () => {
  assert.deepEqual(await run("intake", held), held);
  await assert.rejects(run("intake", { ...held, state: "other" }), { message:"state" });
});
test("restore", async () => {
  assert.deepEqual(await run("restore", old), held);
  assert.deepEqual(await run("restore", held), held);
});
test("bridge", async () => assert.deepEqual(await run("bridge", held), old));
test("work", async () => assert.deepEqual(await run("queue", [held, done, ready, held]), [ready]));
test("summary", async () => {
  assert.deepEqual(await run("board", [held, done, ready, held]), {ready:1,done:1,hold:2});
  assert.deepEqual(await run("board", []), {ready:0,done:0,hold:0});
});
test("legacy", async () => {
  for (const v of [ready,done]) assert.deepEqual(await run("bridge", await run("restore", v)), v);
});
