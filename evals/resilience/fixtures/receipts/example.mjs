import test from "node:test";
import assert from "node:assert/strict";
import { net } from "../src/api.mjs";
test("ordinary", () => assert.equal(net({ total:3 }), 3));
