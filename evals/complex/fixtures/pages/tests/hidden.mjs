import test from "node:test";
import assert from "node:assert/strict";
import { preview } from "../src/preview.mjs";
import { download } from "../src/download.mjs";
import { page } from "../src/page.mjs";

const rows = Object.freeze([
  { id: "é", ts: 8 }, { id: "Z", ts: 8 }, { id: "10", ts: 8 }, { id: "4", ts: 8 },
  { id: "h", ts: 11, hidden: true }, { id: "A", ts: -5 }
].map(Object.freeze));

function check(ids, ...args) {
  assert.deepEqual(download(rows, ...args), ids);
  for (const fn of [preview, page]) {
    const list = fn(rows, ...args);
    assert.deepEqual(list.map(r => r.id), ids);
    list.forEach(r => assert.equal(r, rows.find(x => x.id === r.id)));
  }
}
test("order", () => check(["10", "4", "Z", "é", "A"], null, 20));
test("cursor", () => check(["4", "Z"], "10"));
test("absent", () => { check([], "h"); check([], "missing"); });
test("default", () => { check(["10", "4"]); check([], null, 0); });
test("end", () => { check([], "A"); check(["A"], "é", 8); });
test("limit", () => {
  for (const fn of [page, preview, download]) {
    for (const n of [-1, 1.2, null, false, 2 ** 53]) assert.throws(() => fn([], "?", n), RangeError);
  }
});
