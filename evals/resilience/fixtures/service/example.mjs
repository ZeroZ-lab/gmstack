import test from "node:test";
import assert from "node:assert/strict";
import { view } from "../src/view.mjs";
test("default", () => assert.equal(view("quota", {id:"x"}), 10));
