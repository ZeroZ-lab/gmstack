import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { graphFixture } from "../skills/verify/scripts/challenge-graph.mjs";

const cli = fileURLToPath(new URL("../skills/verify/scripts/challenge.mjs", import.meta.url));
const spec = {
  tier: "S", stack: "javascript", requirements: { offline: "No database.", reuse: "Read-only clients.", access: "Use a facade." },
  decisions: [
    { name: "direct", why: "Offline.", covers: ["offline"],
      custom: { type: "forbid", from: "rates", to: "db", allow: "Memory.", reject: "Storage." } },
    { name: "also", why: "Separate distribution.", covers: ["reuse"], modules: { domain: "rates", adapters: "db" } },
    { name: "public", why: "Centralize access.", covers: ["access"],
      custom: { type: "facade", via: "api.js", internal: "private", allow: "Through API.", reject: "Bypass API." } },
  ],
};

function lab(t) {
  const cwd = mkdtempSync(join(tmpdir(), "gm check graph-"));
  const temp = join(cwd, "scratch");
  mkdirSync(temp);
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  function probe(input, args = [], status = 0) {
    const r = spawnSync(process.execPath, [cli, ...args], { input: JSON.stringify(input), cwd, encoding: "utf8",
      timeout: 25000, env: { ...process.env, PATH: cwd + ":" + process.env.PATH, TMPDIR: temp } });
    assert.equal(r.status, status, r.error?.message ?? r.stderr + r.stdout);
    assert.deepEqual(readdirSync(temp), []);
    return status === 2 ? r.stderr : JSON.parse(r.stdout);
  }
  function tool(body) {
    writeFileSync(join(cwd, "depcruise"), "#!/usr/bin/env node\n" + body, { mode: 0o755 });
  }
  return { cwd, probe, tool };
}

test("a shared rule needs one challenge, independent copies of the same boundary stay visible", t => {
  const { probe, tool, cwd } = lab(t);
  tool("require('node:fs').writeFileSync(" + JSON.stringify(join(cwd, "executed")) + ", 'x');");
  const plan = probe(spec);
  assert.deepEqual(plan.trials.map(r => [r.id, r.strategy]), [["direct", "forbid"], ["public", "facade"]]);
  assert.deepEqual(plan.checks[0].rules.map(r => r.id).sort(), ["also-domain-isolation", "direct"]);
  assert.deepEqual(plan.checks[0].boundary, { from: "rates", to: "db" });
  assert.deepEqual(plan.checks[1].boundary, { via: "api.js", internal: "private" });
  assert.deepEqual(plan.duplicates, []);
  const extra = { ...spec.decisions[0], name: "copy" };
  const next = probe({ ...spec, decisions: [...spec.decisions, extra] });
  assert.deepEqual(next.duplicates, [{ kind: "boundary", ids: ["copy", "direct"] }]);
  assert.ok(!existsSync(join(cwd, "executed")));
  const bad = { ...spec, decisions: spec.decisions.map(d => d.name === "direct"
    ? { ...d, custom: { ...d.custom, from: "../escape" } } : d) };
  assert.match(probe(bad, ["--run"], 2), /path|module/i);
});

test("only a real diagnostic for the expected source and target can earn a rejection", t => {
  const { probe, tool } = lab(t);
  const input = { ...spec, requirements: { offline: "Isolate." }, decisions: [spec.decisions[0]] };
  // Deliberately unreliable analyzer. Real analyzer coverage is in the live matrix.
  tool(`const files = require("node:fs").readdirSync("src/rates").map(file => ({source:"src/rates/"+file}));
const targets = require("node:fs").readdirSync("src/db").map(file => ({source:"src/db/"+file}));
console.log(JSON.stringify({modules:[...files,...targets],summary:{violations:[],error:0}}));`);
  const survived = probe(input, ["--run"], 1);
  assert.equal(survived.trials[0].outcome, "survived");
  assert.deepEqual(Object.keys(survived.trials[0].stages), ["baseline", "alternative", "direct", "indirect", "recovery"]);
  tool("process.exit(8);");
  const broken = probe(input, ["--run"], 1);
  assert.equal(broken.trials[0].outcome, "blocked");
  assert.notEqual(broken.trials[0].stages.baseline.signal, "pass");
});

test("Go probes keep helper packages inside nested internal import scopes without making them the facade", () => {
  const fixture = (type, from, to, stage) => graphFixture({ stack: "go", source: "." },
    { id: "visible", type, from, to }, stage).files;
  const indirect = fixture("forbid", "service/internal/core", "service/internal/db", "indirect");
  assert.match(indirect["service/internal/core/witness.go"], /\/service\/gmbridge"/);
  assert.match(indirect["service/gmbridge/witness.go"], /\/service\/internal\/db"/);
  const direct = fixture("facade", "service/gmcaller", "service/internal/db", "direct");
  assert.match(direct["service/gmcallerx/witness.go"], /\/service\/internal\/db"/);
  const nested = fixture("facade", "app/internal/users/internal/api", "app/internal/db", "alternative");
  assert.match(nested["app/internal/users/gmcaller/witness.go"], /\/app\/internal\/users\/internal\/api"/);
  const legal = fixture("forbid", "service/internal/core", "shared/db", "alternative");
  assert.doesNotMatch(legal["shared/db/witness.go"], /service\/internal/);
  assert.match(legal["service/internal/core/witness.go"], /\/gmbridge"/);
});

test("long Import Linter labels get sufficient terminal width in an isolated graph", t => {
  const { cwd, probe } = lab(t);
  const left = "context/users/very_large_but_legitimate_api_package";
  const right = "context/users/private_implementation";
  const name = "private-storage " + left + " must not depend on " + right;
  const design = {
    tier: "S", stack: "python", source: "src/demo", requirements: { price: "No dependency." },
    decisions: [{ name: "private-storage", covers: ["price"], why: "Independent.",
      custom: { type: "forbid", from: left, to: right, allow: "Independent.", reject: "Import." } }],
  };
  writeFileSync(join(cwd, "lint-imports"), "#!/bin/sh\n" +
    "test \"${COLUMNS:-80}\" -gt " + name.length + " || exit 9\n" +
    "if grep -q import src/demo/" + left + "/__init__.py; then echo '" + name + " BROKEN'; exit 1; fi\n" +
    "echo '" + name + " KEPT'\n", { mode: 0o755 });
  assert.equal(probe(design, ["--run"]).trials[0].outcome, "detected");
});
