import test from "node:test";
import assert from "node:assert/strict";
import { windows } from "../src/windows.mjs";
test("single window", () => assert.deepEqual(windows([[2,1]]), [{min:1,max:2,count:2}]));
