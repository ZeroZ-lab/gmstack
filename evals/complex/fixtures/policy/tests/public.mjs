import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "../src/prefs.mjs";

test("local override", () => {
  assert.deepEqual(resolve([{ delay: 20 }, { alerts: false }]),
    { alerts: false, delay: 20, labels: ["inbox"] });
});
