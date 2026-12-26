import test from "node:test";
import assert from "node:assert/strict";
import { level } from "../src/api.mjs";
test("info", () => assert.equal(level("info"), "info"));
