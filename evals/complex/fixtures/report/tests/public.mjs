import test from "node:test";
import assert from "node:assert/strict";
import { split } from "../src/split.mjs";

test("even", () => assert.deepEqual(split(100, [1, 1]), [50, 50]));
