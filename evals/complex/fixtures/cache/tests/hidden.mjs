import test from "node:test";
import assert from "node:assert/strict";
import { createCache } from "../src/cache.mjs";

function flight() {
  const jobs = [];
  const cache = createCache(() => new Promise((resolve, reject) => jobs.push({ resolve, reject })), () => 1, 10);
  return { jobs, read: () => cache.read("a", "1"), drop: () => cache.drop("a", "1") };
}
const tick = () => new Promise(done => setImmediate(done));

test("merge", async () => {
  const { jobs, read } = flight();
  const a = read(), b = read();
  await tick();
  assert.equal(jobs.length, 1);
  jobs[0].resolve(0);
  assert.deepEqual(await Promise.all([a, b, read()]), [0, 0, 0]);
});

test("lateSuccess", async () => {
  const { jobs, read, drop } = flight();
  const old = read();
  await tick();
  drop();
  const fresh = read();
  await tick();
  jobs[1].resolve("fresh");
  assert.equal(await fresh, "fresh");
  jobs[0].resolve("old");
  assert.equal(await old, "old");
  assert.equal(await read(), "fresh");
});

test("lateFailure", async () => {
  const { jobs, read, drop } = flight();
  const old = read();
  await tick();
  drop();
  const fresh = read();
  await tick();
  jobs[0].reject(new Error("offline"));
  await assert.rejects(old, /offline/);
  const other = read();
  await tick();
  assert.equal(jobs.length, 2);
  jobs[1].resolve(2);
  assert.deepEqual(await Promise.all([other, fresh]), [2, 2]);
});

test("tuple", async () => {
  let calls = 0;
  const c = createCache(() => ++calls, () => 1, 5);
  assert.equal(await c.read("x:y", "z"), 1);
  assert.equal(await c.read("x", "y:z"), 2);
  c.drop("x", "y:z");
  assert.equal(await c.read("x:y", "z"), 1);
});

test("expiry", async () => {
  let time = 0, n = 0;
  const c = createCache(() => { time += 50; return n++ ? 4 : null; }, () => time, 10);
  assert.equal(await c.read("t", "z"), null);
  time = 59;
  assert.equal(await c.read("t", "z"), null);
  time = 60;
  assert.equal(await c.read("t", "z"), 4);
});

test("retry", async () => {
  let n = 0;
  const c = createCache(() => { if (!n++) throw new Error("retry"); return 7; }, () => 1, 20);
  await assert.rejects(c.read("a", "b"), /retry/);
  assert.equal(await c.read("a", "b"), 7);
});
