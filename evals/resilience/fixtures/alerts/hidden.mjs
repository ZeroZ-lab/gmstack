import test from "node:test";
import assert from "node:assert/strict";
import { level, notifications as send } from "../src/api.mjs";
import { prefix } from "../src/settings.mjs";
const e = (id, severity = "critical") => Object.freeze({ id, severity });
test("stage", () => assert.equal(level(" Warning "), "warn"));
test("retained", () => {
  assert.equal(level("CRITICAL"), "page");
  assert.equal(level("page"), "info");
});
test("current", () => assert.deepEqual(send([e("x")]), [prefix + "/page/x"]));
test("inactive", () => assert.deepEqual(send([e("q", "info"), e("q", "WARNING")]), [prefix + "/warn/q"]));
test("repeat", () => assert.deepEqual(send([e("s"), e("s","warning")]), [prefix + "/page/s"]));
test("frozen", () => {
  const list = Object.freeze([e("b", " warning "), e("a"), e("b")]);
  for (let i = 0; i < 2; i++) assert.deepEqual(send(list), [prefix + "/warn/b", prefix + "/page/a"]);
});
