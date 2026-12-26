import test from "node:test";
import assert from "node:assert/strict";
import * as api from "../src/index.mjs";
const a = Object.freeze({id:0,title:"dead",deletedAt:0});
const b = Object.freeze({id:1,title:"go",deletedAt:null});
const c = Object.freeze({id:2,title:"",deletedAt:22});
const d = Object.freeze({id:3,title:"x"});
const notes = Object.freeze([a,b,c,d]);
const live = { id:1, title:"go" };
test("find", () => assert.deepEqual(api.find(notes), ["go","x"]));
test("suggest", () => assert.deepEqual(api.suggest(notes), ["go","x"]));
test("upload", () => assert.deepEqual(api.sync(notes), [a,live,c,d]));
test("compact", () => { for (const row of [a,c,d]) assert.deepEqual(api.compact(row), row); });
test("read", () => {
  for (const row of [a,c,d]) assert.deepEqual(api.read(row), row);
  assert.deepEqual(api.read(b), live);
});
test("summary", () => assert.deepEqual(api.summary(notes), { count:2, characters:3 }));
