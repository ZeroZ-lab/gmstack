import test from "node:test";
import assert from "node:assert/strict";
import { drain } from "../src/feed.mjs";
const noop = () => {};
const page = { items: [1,2], next: null };
test("cursors", async () => {
  const keys = [null, false, "", 0], seen = [];
  const n = await drain(c => {
    assert.equal(c, keys[seen.length]);
    seen.push(c);
    return { items: [0,0], next: keys[seen.length] ?? null };
  }, noop, noop, null);
  assert.equal(n, 8);
});
test("empty", async () => {
  const saved = [];
  await drain(c => c === 1 ? { items: [], next: 2 } : page, noop, c => saved.push(c), 1);
  assert.deepEqual(saved, [2, null]);
});
test("order", async () => {
  const events = [];
  const end = async label => { events.push(label); await Promise.resolve(); events.push("done"); };
  await drain(() => page, end, end, 1);
  assert.deepEqual(events, [1,"done",2,"done",null,"done"]);
});
test("restart", async () => {
  let cursor = 1;
  const src = n => n === 1 ? { items: [3], next: 2 } : page;
  const reason = {};
  await assert.rejects(drain(src, x => { if (x === 2) throw reason; }, x => { cursor = x; }, cursor), e => e === reason);
  assert.equal(cursor, 2);
  const seen = [];
  await drain(src, x => seen.push(x), noop, cursor);
  assert.deepEqual(seen, [1,2]);
});
test("save", async () => {
  const events = [];
  await assert.rejects(drain(n => { events.push(n); return { items: [1], next: 2 }; },
    x => events.push("sent"), async () => { throw 0; }, 1), e => e === 0);
  assert.deepEqual(events, [1,"sent"]);
});
test("source", async () => {
  const events = [];
  await assert.rejects(drain(() => Promise.reject("stop"), noop, x => events.push(x), 0), e => e === "stop");
  assert.deepEqual(events, []);
});
