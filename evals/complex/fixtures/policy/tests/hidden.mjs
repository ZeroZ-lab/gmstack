import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "../src/prefs.mjs";

const base = { alerts: true, delay: 30, labels: ["inbox"] };
const lower = { alerts: false, delay: 15, labels: ["client"] };
const reset = { alerts: null, delay: null, labels: null };

test("reset", () => {
  assert.deepEqual(resolve([lower, reset]), base);
  assert.deepEqual(resolve([lower, { alerts: null }, { delay: 1 }]), { ...lower, alerts: true, delay: 1 });
});
test("replace", () => {
  assert.deepEqual(resolve([lower, reset, { alerts: false, delay: 0, labels: [] }]),
    { alerts: false, delay: 0, labels: [] });
  assert.deepEqual(resolve([lower, { labels: ["b", "B", "a", "b"] }]).labels, ["b", "B", "a"]);
});
test("shadow", () => {
  for (const [layer, key] of [[{ delay: -1, alerts: 0 }, "alerts"], [{ delay: 1441 }, "delay"],
    [{ labels: [""], delay: 0.5 }, "delay"], [{ labels: [2] }, "labels"]]) {
    assert.throws(() => resolve([{}, layer, reset]), { name: "TypeError", message: "L2." + key });
  }
});
test("copy", () => {
  const value = resolve([lower]);
  value.labels.push("edited");
  assert.deepEqual(lower.labels, ["client"]);
  const a = resolve([reset]);
  a.labels.push("edited");
  assert.deepEqual(resolve([]), base);
});
test("wire", () => {
  assert.deepEqual(resolve([JSON.parse('{"__proto__":2,"unknown":9,"delay":1440}')]), { ...base, delay: 1440 });
  for (const v of [null, [], "bad", 7]) assert.throws(() => resolve([v]), { name: "TypeError", message: "L1" });
});
test("cli", () => {
  const run = x => spawnSync(process.execPath, ["src/show.mjs"], {
    input: JSON.stringify(x), encoding: "utf8", timeout: 3000
  });
  const a = run([lower, reset]), b = run([{ labels: [""] }, reset]);
  assert.deepEqual([a.status, JSON.parse(a.stdout), a.stderr], [0, base, ""]);
  assert.deepEqual([b.status, b.stdout, b.stderr], [2, "", "L1.labels\n"]);
});
