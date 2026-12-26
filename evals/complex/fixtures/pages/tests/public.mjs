import test from "node:test";
import assert from "node:assert/strict";
import { preview } from "../src/preview.mjs";
import { download } from "../src/download.mjs";

test("recent rows", () => {
  const rows = [{ id: "B", ts: 2 }, { id: "A", ts: 4 }];
  assert.equal(preview(rows)[0].id, "A");
  assert.deepEqual(download(rows), ["A", "B"]);
});
