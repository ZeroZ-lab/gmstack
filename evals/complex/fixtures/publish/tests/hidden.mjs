import test from "node:test";
import assert from "node:assert/strict";
import { flush } from "../src/flush.mjs";

const list = ["a", "b", "a", "c", "d"].map((id, i) => Object.freeze({ channel: "q", id, body: i }));
const tick = () => new Promise(done => setImmediate(done));
const ok = value => ({ ok: true, value });

test("slots", async () => {
  const active = [];
  const p = flush(list, job => new Promise(resolve => active.push({ resolve, job })));
  await tick();
  assert.deepEqual(active.map(x => x.job.id), ["a", "b"]);
  active[1].resolve(1);
  await tick();
  assert.deepEqual(active.map(x => x.job.id), ["a", "b", "c"]);
  active[2].resolve(3);
  await tick();
  active[3].resolve(4);
  active[0].resolve(0);
  assert.deepEqual(await p, [0, 1, 0, 3, 4].map(ok));
});

test("groups", async () => {
  const seen = [];
  const result = await flush(Object.freeze(list), j => { seen.push(j); return j.body; }, 1);
  assert.deepEqual(seen, [list[0], list[1], list[3], list[4]]);
  assert.equal(seen[0], list[0]);
  assert.deepEqual(result, [0, 1, 0, 3, 4].map(ok));
  assert.notEqual(result[0], result[2]);
});

test("continue", async () => {
  const err = new Error("unknown route");
  const results = await flush(list, j => {
    if (j.id === "a") throw err;
    if (j.id === "b") return Promise.reject(0);
    return false;
  }, 1);
  assert.equal(results[0].error, err);
  assert.deepEqual(results, [{ ok: false, error: err }, { ok: false, error: 0 },
    { ok: false, error: err }, ok(false), ok(false)]);
});

test("isolate", async () => {
  const jobs = [{ channel: "a/b", id: "c" }, { channel: "a", id: "b/c" }, { channel: "x", id: "c" }];
  assert.deepEqual(await flush(jobs, j => j.channel, 3), ["a/b", "a", "x"].map(ok));
});

test("width", async () => {
  for (const width of [0, -1, 1.5, "2", null, 2 ** 53]) {
    await assert.rejects(flush([], () => 1, width), RangeError);
  }
  assert.deepEqual(await flush([], () => 1), []);
});

test("retry", async () => {
  let n = 0;
  const send = () => { if (!n++) throw 0; return 42; };
  const jobs = [list[0], list[2]];
  assert.deepEqual(await flush(jobs, send), [{ ok: false, error: 0 }, { ok: false, error: 0 }]);
  assert.deepEqual(await flush(jobs, send), [ok(42), ok(42)]);
  assert.equal(n, 2);
});
