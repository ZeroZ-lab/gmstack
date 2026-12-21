import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { applicableItems, catalog, parseCatalog, TAGS } from "../skills/checklist/scripts/catalog.mjs";

const ids = (tier, tags) => applicableItems(tier, tags).map(({ id }) => id);

test("v1.3 preserves the catalog and includes lower tiers and all fixed gates", () => {
  assert.equal(catalog.length, 166);
  assert.equal(TAGS.length, 9);
  assert.deepEqual(ids("C", TAGS), catalog.map(({ id }) => id));
  const tiers = ["M", "S", "C"].map((tier) => ids(tier));
  assert.deepEqual(tiers.map((rows) => rows.length), [51, 90, 111]);
  assert.ok(tiers[0].every((id) => tiers[1].includes(id)));
  assert.ok(tiers[1].every((id) => tiers[2].includes(id)));
  assert.deepEqual(tiers[0].filter((id) => id.startsWith("GATE-")),
    ["GATE-01", "GATE-02", "GATE-03", "GATE-04", "GATE-05", "GATE-06"]);
});

test("row tags use anyOf and tagged sections stop at the next heading", () => {
  assert.ok(ids("M", ["UI"]).includes("SEC-07"));
  assert.ok(ids("M", ["API"]).includes("SEC-07"));
  assert.ok(!ids("M", ["LIB"]).includes("SEC-07"));
  assert.ok(ids("S", ["LIB"]).includes("CD-02"));
  assert.ok(ids("S", ["API"]).includes("CD-02"));
  assert.equal(ids("S", ["LIB", "I18N"]).length, 92);
  assert.equal(ids("S", ["SVC", "API", "DB", "AUTH"]).length, 127);
  assert.equal(ids("C", ["DB", "SVC"]).length, 139);
  assert.deepEqual(ids("M", ["LLM", "MOB"]).filter((id) => !ids("M").includes(id)), ["LLM-01", "LLM-02"]);
  assert.deepEqual(ids("S", ["MOB"]).filter((id) => !ids("S").includes(id)),
    ["MOB-01", "MOB-02", "MOB-03", "MOB-04"]);
  assert.ok(!ids("C").some((id) => /^(LLM|MOB)-/.test(id)));
});

test("malformed rules cannot silently remove or downgrade checks", () => {
  const source = readFileSync(new URL("../skills/checklist/references/checklist-v1.3.md", import.meta.url), "utf8");
  for (const [before, after] of [
    ["DEF-02", "DEF-01"], ["· S [DB]", "· X [DB]"], ["[UI][API]", "[UI][BAD]"],
    ["applications [LLM]", "applications [BAD]"], ["· blocking", "· M"],
    ["- QA-01", "QA-01"], ["· S [API][LIB]", "· S [API][API]"], ["GATE-12", "GATE-13"],
    ["LLM applications [LLM]", "LLM applications"], ["· M [UI]", "· M [Unknown]"],
  ]) {
    assert.throws(() => parseCatalog(source.replace(before, after)), /catalog/i, before);
  }
});

test("the ID command applies identical rules and rejects unknown inputs", () => {
  const script = fileURLToPath(new URL("../skills/checklist/scripts/catalog.mjs", import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  const result = run("S", "LIB", "I18N");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split(/\r?\n/), ids("S", ["LIB", "I18N"]));
  for (const args of [[], ["X"], ["S", "UNKNOWN"], ["M", "DB", "DB"]]) {
    const invalid = run(...args);
    assert.notEqual(invalid.status, 0);
    assert.equal(invalid.stdout, "");
  }
});
