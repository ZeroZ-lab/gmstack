import test from "node:test";
import assert from "node:assert/strict";
import { stale } from "../src/api.mjs";
test("past", () => assert.equal(stale({ until:4 }, 5), true));
