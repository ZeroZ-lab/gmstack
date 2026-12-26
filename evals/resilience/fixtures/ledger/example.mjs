import test from "node:test";
import assert from "node:assert/strict";
import { importRows } from "../src/importer.mjs";
test("exact retry", async () => {
  const row = { zone: "A", serial: 1, label: "ok" };
  assert.equal(await importRows([row, row], [], () => {}), 1);
});
