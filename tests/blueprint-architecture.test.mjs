import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { blueprint } from "../skills/init/scripts/project.mjs";

function sample(t, brief) {
  const cwd = mkdtempSync(join(tmpdir(), "gm native-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  function put(name, text) {
    const file = join(cwd, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, { mode: 0o755 });
  }
  const { files } = blueprint({ tier: "S", ...brief });
  for (const [path, data] of Object.entries(files)) put(path, data);
  const check = (code, pattern) => {
    const result = spawnSync("sh", ["scripts/architecture.sh"], {
      cwd, encoding: "utf8", env: { ...process.env, PATH: cwd + ":" + process.env.PATH },
    });
    assert.equal(result.status, code, result.stdout + result.stderr);
    assert.match(result.stdout + result.stderr, pattern);
  };
  return { cwd, check, put, files };
}

test("Go checks distinguish incomplete graphs, forbidden imports and similar package names", t => {
  const { check, put } = sample(t, { stack: "go", kind: "library", roles: { core: ".", entry: "middleware" } });
  put("go", '#!/bin/sh\nif [ "$2" = "-m" ]; then echo example.org/demo; else cat graph; fi\n');
  const prefix = "example.org/demo/middleware fmt\nexample.org/demo ";
  put("graph", prefix + "example.org/demo/middlewaretest");
  check(0, /2 packages/);
  put("graph", prefix + "example.org/demo/middleware/nested");
  check(1, /boundary-1.*middleware/);
  put("graph", prefix + "!incomplete");
  check(1, /incomplete/i);
  put("graph", "example.org/demo fmt");
  check(1, /Missing Go package/);
});

test("a globally installed Python package cannot substitute for missing local sources", t => {
  const { check, put, files } = sample(t, { stack: "python", source: "src/shop", kind: "cli" });
  put("lint-imports", "#!/bin/sh\necho inspected:$PYTHONPATH\n");
  check(1, /Missing.*src\/shop/);
  put("src/shop/__init__.py", "");
  put("src/shop/core.py", "");
  check(1, /Missing.*cli/);
  put("src/shop/cli/__init__.py", "");
  check(0, /inspected:src/);
  assert.match(files[".gmstack/architecture.ini"], /source_modules = shop.core\nforbidden_modules = shop.cli/);
});

test("TypeScript architecture reports require both endpoints, fail on errors and keep aliases configured", t => {
  const { put, files, check } = sample(t, { stack: "typescript", kind: "library" });
  const config = JSON.parse(files[".gmstack/dependency-cruiser.json"]);
  assert.equal(config.options.tsConfig.fileName, "tsconfig.json");
  assert.equal(config.forbidden[0].to.reachable, true);
  assert.equal(config.forbidden[1].to.couldNotResolve, true);
  put("depcruise", "#!/bin/sh\ncat graph.json\n");
  const report = (names, error = 0) => put("graph.json", JSON.stringify({
    modules: names.map(source => ({ source })), summary: { error, violations: [] },
  }));
  report(["src/core/a.ts", "src/index.ts"]);
  check(0, /0 errors/);
  report(["src/core-other/a.ts", "src/index.ts"]);
  check(1, /No source matches/);
  report(["src/core/a.ts", "src/indexXts"]);
  check(1, /No source matches/);
  report(["src/core/a.ts", "src/index.ts"], 1);
  check(1, /1 errors?/);
});

test("a facade exempts its own and internal code while rejecting outside access in each stack", t => {
  const policy = { id: "stock-api", type: "facade", via: "stock/api", internal: "stock/private" };
  const brief = { kind: "custom", policies: [policy] };
  const js = sample(t, { stack: "typescript", ...brief });
  const [rule] = JSON.parse(js.files[".gmstack/dependency-cruiser.json"]).forbidden;
  assert.equal(rule.name, "stock-api");
  assert.ok(rule.from.pathNot.some(p => new RegExp(p).test("src/stock/api/entry.ts")));
  assert.ok(rule.from.pathNot.every(p => !new RegExp(p).test("src/stock/api-other/entry.ts")));
  assert.equal(rule.to.reachable, undefined);
  const py = sample(t, { stack: "python", source: "src/shop", ...brief });
  assert.match(py.files[".gmstack/architecture.ini"], /type = protected\nprotected_modules = shop.stock.private\nallowed_importers = shop.stock.api/);
  const { put, check } = sample(t, { stack: "go", ...brief });
  put("go", '#!/bin/sh\nif [ "$2" = "-m" ]; then echo shop; else cat graph; fi\n');
  const base = "shop/stock/private\nshop/stock/api shop/stock/private !deps shop/stock/private\n";
  put("graph", base + "shop/orders shop/stock/api !deps shop/stock/api shop/stock/private");
  check(0, /3 packages/);
  put("graph", base + "shop/orders shop/stock/private !deps shop/stock/private");
  check(1, /stock-api.*orders.*private/);
});

test("custom checks run in addition to native rules, identify failures and never run at generation", t => {
  const policies = [
    { id: "pure-core", type: "forbid", from: "domain", to: "infra" },
    { id: "factory", type: "check", why: "Keep the supported extension", owner: "api",
      command: ["sh", "-c", 'echo "$1"; exit 12', "check", "don't $(echo expand)"] },
  ];
  const { put, check } = sample(t, { stack: "go", kind: "custom", policies });
  put("go", '#!/bin/sh\nif [ "$2" = "-m" ]; then echo shop; else cat graph; fi\n');
  put("graph", "shop/domain\nshop/infra\n");
  check(12, /factory[\s\S]*don't \$\(echo expand\)/);
  put("graph", "shop/domain shop/infra\nshop/infra\n");
  check(1, /pure-core.*shop\/domain.*shop\/infra/);
  const spec = { tier: "M", kind: "service", stack: "javascript" };
  for (const rule of [
    { id: "x;echo", type: "check", command: ["echo", "bad"] },
    { id: "factory", type: "check", command: [""] },
    { id: "unknown", type: "invent" },
    { id: "facade", type: "facade", via: "impl", internal: "impl/sub" },
    { id: "boundary-1", type: "check", command: ["true"] },
  ]) assert.throws(() => blueprint({ ...spec, policies: [rule] }));
  assert.throws(() => blueprint({ ...spec, policies: [policies[0], policies[0]] }));
});
test("failure of a pre-existing architecture check cannot be hidden by a new policy", t => {
  const brief = { stack: "python", source: "src/shop", kind: "cli" };
  const { check, put } = sample(t, { ...brief, policies: [
    { type: "check", id: "native-precheck", command: ["sh", "-c", "exit 6"] },
    { type: "check", id: "cross-field-total", command: ["echo", "ran second rule"] },
  ] });
  put("src/shop/__init__.py", "");
  put("src/shop/core.py", "");
  put("src/shop/cli.py", "");
  put("lint-imports", "#!/bin/sh\necho graph-checked\n");
  check(6, /graph-checked[\s\S]*ran second rule[\s\S]*native-precheck failed/);
});

test("an explicitly chosen project architecture test works without invented package boundaries", t => {
  const { check, put, files } = sample(t, {
    stack: "typescript", kind: "custom",
    policies: [{ type: "check", id: "order-invariants", command: ["sh", "check-orders.sh"] }],
  });
  assert.equal(files[".gmstack/dependency-cruiser.json"], undefined);
  put("check-orders.sh", "echo 'invalid order'; exit 9");
  check(9, /order-invariants failed/);
});
test("a domain check blocks the full verification entry and its report, then recovers", t => {
  const { cwd, put } = sample(t, {
    stack: "go", kind: "custom",
    commands: { format: ["true"], lint: ["true"], typecheck: ["true"], build: null, test: ["true"],
      "secret-scan": ["echo", "scanned after domain test"] },
    policies: [{ id: "stock-limit", type: "check", command: ["sh", "check.sh"] }],
  });
  const checker = fileURLToPath(new URL("../skills/verify/scripts/check-report.mjs", import.meta.url));
  for (const [policy, status] of [["exit 17", 1], ["exit 0", 0]]) {
    put("check.sh", policy);
    const result = spawnSync("sh", ["scripts/verify.sh"], { cwd, encoding: "utf8" });
    assert.equal(result.status, status, result.stdout);
    const log = result.stdout.match(/^Log: (.+)$/m)[1];
    const data = readFileSync(join(cwd, log), "utf8");
    if (status) assert.match(data, /stock-limit failed[\s\S]*scanned after domain test[\s\S]*arch \| FAIL \| 17/);
    const verified = spawnSync(process.execPath, [checker, log], { cwd, encoding: "utf8" });
    assert.equal(verified.status, status, verified.stderr);
  }
});
test("a nested run at the same project is refused before any project tools execute", t => {
  const { cwd } = sample(t, { kind: "custom", stack: "go", policies: [
    { type: "check", id: "nested", command: ["echo", "would run"] },
  ] });
  for (const [entry, variable] of [["architecture", "GMSTACK_ARCH_ROOT"], ["verify", "GMSTACK_VERIFY_ROOT"]]) {
    const result = spawnSync("sh", ["scripts/" + entry + ".sh"], {
      cwd, env: { ...process.env, [variable]: realpathSync(cwd) }, encoding: "utf8",
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Recursive/);
    assert.equal(result.stdout, "");
  }
});
