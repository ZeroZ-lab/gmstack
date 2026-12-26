import test from "node:test";
import assert from "node:assert/strict";
import { stale, invalidations as list } from "../src/api.mjs";
import { prefix } from "../src/settings.mjs";
const r = (key,until) => Object.freeze({key,until});
const id = key => prefix + "#" + key;
test("stage", () => assert.equal(stale(r("x",0),0), true));
test("retained", () => {
  assert.equal(stale({key:"x"}, 5), false);
  assert.equal(stale(r("x",null), 5), false);
});
test("current", () => assert.deepEqual(list([r("x",4)],4), [id("x")]));
test("revised", () => assert.deepEqual(list([r("z",1),r("z",null)],3), []));
test("order", () => assert.deepEqual(list([r("s",9),r("a",1),r("s",3)],4), [id("s"),id("a")]));
test("frozen", () => {
  const input = Object.freeze([r("x",0),r("y",1),r("x",0)]);
  assert.deepEqual(list(input, 0), [id("x")]);
  assert.deepEqual(list(input, 1), [id("x"),id("y")]);
});
