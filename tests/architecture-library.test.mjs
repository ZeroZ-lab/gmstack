import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { blueprint } from "../skills/init/scripts/project.mjs";

const cli = fileURLToPath(new URL("../skills/init/scripts/blueprint.mjs", import.meta.url));
const brief = { tier: "S", stack: "typescript", kind: "custom" };

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "rule-library-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function put(path, data = "") {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof data === "string" ? data : JSON.stringify(data));
  }
  function run(input, ...args) {
    return spawnSync(process.execPath, [cli, ...args], {
      cwd: root, input: JSON.stringify(input) ?? "", encoding: "utf8", timeout: 10000,
    });
  }
  function ok(input, ...args) {
    const r = run(input, ...args);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  }
  return { root, put, run, ok };
}

test("the catalog explains when to use each rule and how to disprove it", t => {
  const { root, ok } = fixture(t);
  const { version, rules } = ok(undefined, "--catalog");
  assert.equal(version, 1);
  assert.deepEqual(new Set(rules.map(r => r.family)), new Set(["ddd", "pattern", "architecture"]));
  assert.equal(new Set(rules.map(r => r.id)).size, rules.length);
  for (const id of ["bounded-context", "aggregate-root", "domain-events", "repository", "factory",
    "strategy", "decorator", "observer", "ports-adapters", "layers", "cqrs"]) {
    assert.ok(rules.some(rule => rule.id === id), id);
  }
  for (const rule of rules) {
    assert.ok(rule.why && rule.allow && rule.reject, rule.id);
    assert.notEqual(rule.allow, rule.reject);
    assert.equal(rule.requires.length, rule.type === "check" ? 1 : 2);
    assert.ok(!("command" in rule));
  }
  assert.deepEqual(readdirSync(root), []);
});
const team = {
  id: "billing-ledger", family: "team", type: "forbid", requires: ["invoice", "privateLedger"],
  why: "Use the ledger port", allow: "Send an instruction", reject: "Import the ledger table",
};

test("team catalogs add data-only rules without executing files or replacing built-ins", t => {
  const { root, put, ok, run } = fixture(t);
  const load = ["--library", "team.json"];
  put("team.json", { version: 1, rules: [team] });
  assert.deepEqual(ok(undefined, "--catalog", ...load).rules.at(-1), team);
  for (const invalid of [
    { ...team, command: ["touch", "STAMP"] }, { ...team, type: "exec" },
    { ...team, id: "factory" }, { ...team, id: "bad/name" }, { ...team, requires: ["a", "a"] },
    { ...team, requires: ["a", "__proto__"] }, { ...team, allow: "  " },
  ]) {
    put("team.json", { version: 1, rules: [invalid] });
    assert.equal(run(undefined, "--catalog", ...load).status, 2, JSON.stringify(invalid));
  }
  put("team.json", { version: 2, rules: [team] });
  assert.equal(run(undefined, "--catalog", ...load).status, 2);
  put("team.json", "throw new Error('data only')");
  assert.equal(run(undefined, "--catalog", ...load).status, 2);
  symlinkSync(join(root, "team.json"), join(root, "link.json"));
  assert.match(run(undefined, "--catalog", "--library", "link.json").stderr, /regular|symlink/);
  assert.equal(existsSync(join(root, "STAMP")), false);
});
test("before scaffolding the project facts select graph and behavior rules without running commands", t => {
  const { root, ok, run } = fixture(t);
  const input = { ...brief, architecture: [{
    name: "sales", owner: "orders", modules: { domain: "sales/model", application: "sales/app", adapters: "sql" },
    checks: { atomicRejection: ["touch", "STAMP"], strategyInjection: ["node", "--test", "pricing.mjs"] },
  }] };
  const result = ok(input, "--suggest");
  const ids = ["domain-isolation", "aggregate-invariant", "layers", "strategy"];
  assert.deepEqual(result.matches.map(r => r.template), ids);
  assert.deepEqual(result.matches.map(r => r.id), ids.map(id => "sales-" + id));
  assert.equal(result.matches[0].owner, "orders");
  assert.ok(result.matches.every(r => r.why && r.allow && r.reject && r.scope === "sales"));
  assert.deepEqual(result.brief.architecture, [{ ...input.architecture[0], use: ids }]);
  assert.deepEqual(result.unresolved, []);
  assert.equal(result.files, undefined);
  assert.equal(run(input, "--suggest", "--out", "unreviewed").status, 2);
  assert.equal(run(input, "--suggest", "--check", ".").status, 2);
  assert.deepEqual(readdirSync(root), []);
});
test("a Python source layout suggests only observed roles and never runs setup or a check", t => {
  const { root, ok, put } = fixture(t);
  put("src/setup.py", "open('STAMP','w')");
  for (const dir of ["", "domain/", "service_layer/", "adapters/", "entrypoints/"]) {
    put("src/shop/" + dir + "__init__.py");
  }
  put("src/shop/domain/events.py");
  put("src/shop/service_layer/handlers.py");
  put("src/shop/adapters/repository.py");
  const result = ok({ tier: "C", architecture: [{ name: "shop", checks: { eventPublication: ["touch", "STAMP"] } }] },
    "--root", root, "--suggest");
  assert.deepEqual(result.project, { stack: "python", source: "src/shop", tier: "C", kind: "custom" });
  const group = result.brief.architecture[0];
  assert.deepEqual(group.use, ["domain-isolation", "domain-events", "event-publication", "layers", "delivery-boundary"]);
  assert.deepEqual(group.modules, { domain: "domain", application: "service_layer", adapters: "adapters",
    delivery: "entrypoints", events: "domain/events", handlers: "service_layer/handlers" });
  assert.ok(result.evidence.some(r => r.role === "events" && r.origin === "layout" && r.path === "domain/events"));
  assert.ok(result.evidence.some(r => r.role === "eventPublication" && r.origin === "brief"));
  assert.deepEqual(result.unresolved, []);
  assert.deepEqual(readdirSync(root), ["src"]);
});
test("planned modules and real project layouts produce the same scoped recommendations", t => {
  const { root, ok, put, run } = fixture(t);
  const layout = ["contexts/payments/domain", "contexts/payments/app/command", "contexts/payments/app/query",
    "contexts/stock/api", "contexts/stock/internal", "contexts/stock/adapters", "contexts/payments/ports"];
  const planned = ok({ stack: "go", tier: "S", layout }, "--suggest");
  assert.deepEqual(planned.matches.map(r => r.id), ["payments-layers", "payments-cqrs", "stock-bounded-context"]);
  assert.deepEqual(planned.matches[1].bindings, { queries: layout[2], commands: layout[1] });
  assert.ok(planned.evidence.every(r => r.origin === "planned"));
  assert.equal(planned.brief.layout, undefined);
  assert.deepEqual(readdirSync(root), []);
  put("go.mod", "module example.com/demo\n");
  for (const path of layout) put(path + "/main.go", "package app");
  const existing = ok(undefined, "--root", root, "--suggest");
  assert.deepEqual(existing.matches, planned.matches);
  assert.ok(existing.evidence.every(r => r.origin === "layout"));
  assert.equal(existing.brief.tier, undefined);
  assert.equal(run({ layout }, "--root", root, "--suggest").status, 2);
  assert.equal(run({ ...brief, layout: ["../domain"] }, "--suggest").status, 2);
});
test("ambiguous and missing evidence stays visible, explicit bindings resolve it", t => {
  const { root, ok, put } = fixture(t);
  put("package.json", { name: "demo" });
  for (const file of ["index.ts", "app/handler.ts", "application/port.ts", "domain/event.ts", "ports/api.ts"]) {
    put("src/" + file);
  }
  const auto = ok({ tier: "S" }, "--suggest", "--root", root);
  assert.deepEqual(auto.matches, []);
  assert.ok(auto.unresolved.some(r => r.role === "application" && r.candidates.join() === "app,application"));
  assert.ok(!auto.evidence.some(r => r.role === "outboundPorts"));
  const selected = { name: "web", modules: { application: "app" }, use: ["layers", "factory"] };
  const review = ok({ ...brief, architecture: [selected] }, "--suggest", "--root", root);
  assert.deepEqual(review.matches.map(r => r.template), ["layers"]);
  assert.deepEqual(review.unresolved, [{ scope: "web", template: "factory", missing: ["productSelection"] }]);
  assert.ok(review.evidence.some(e => e.role === "application" && e.origin === "brief"));
  assert.deepEqual(review.brief.architecture[0].use, selected.use);
  const empty = ok(brief, "--suggest");
  assert.equal(empty.matches.length, 0);
  assert.match(empty.unresolved[0].reason, /no complete/i);
});
test("selects real JS and TS filenames, keeps ambiguous alternatives out of pinned rules", t => {
  const { ok, root, put } = fixture(t);
  put("package.json", {});
  put("source/index.mts");
  put("source/core/handler.ts");
  put("source/domain.ts");
  put("source/domain/events.ts");
  put("source/infrastructure.js");
  put("source/ports/outbound/index.ts");
  const result = ok(undefined, "--suggest", "--root", root);
  assert.deepEqual(result.matches.map(r => r.template), ["ports-adapters", "public-entry"]);
  assert.deepEqual(result.matches[0].bindings, { outboundPorts: "ports/outbound", adapters: "infrastructure.js" });
  assert.deepEqual(result.matches[1].bindings, { core: "core", publicEntry: "index.mts" });
  assert.ok(result.unresolved.some(e => e.role === "domain" && e.candidates.includes("domain.ts")));
  const js = ok({ ...brief, stack: "javascript", layout: ["index.cjs", "core.js", "plugins/red.js", "plugin-host.js"] }, "--suggest");
  assert.deepEqual(js.matches.map(r => r.template), ["plugin-boundary", "public-entry"]);
});
test("rejects unknown roles, invalid commands and untrusted module paths even during selection", t => {
  const { root, put, run, ok } = fixture(t);
  const sales = { name: "sales", modules: { domain: "sales/domain", adapters: "sql" } };
  for (const architecture of [
    [], [sales, sales], [{ ...sales, modules: null }], [{ ...sales, modules: { domain: "../other" } }],
    [{ ...sales, modules: { domain: "db", adapters: "db/client" } }],
    [{ ...sales, modules: { data: "db" } }], [{ ...sales, checks: { independentProducts: ["a\nb"] } }],
    [{ ...sales, checks: { fake: ["touch", "STAMP"] } }], [{ ...sales, checks: { productSelection: [] } }],
    [{ ...sales, checks: { legalTransitions: ["sh", "scripts/architecture.sh"] } }],
    [{ ...sales, use: ["unknown"] }], [{ ...sales, use: ["layers", "layers"] }],
  ]) {
    assert.equal(run({ ...brief, architecture }, "--suggest").status, 2, JSON.stringify(architecture));
  }
  put("package.json", {});
  put("src/sales/domain/event.ts");
  assert.match(run({ ...brief, architecture: [sales] }, "--root", root, "--suggest").stderr, /Missing module.*sql/);
  symlinkSync(join(root, "src/sales"), join(root, "src/sql"));
  assert.match(run({ ...brief, architecture: [sales] }, "--root", root, "--suggest").stderr, /symlink/);
  put("team.json", { version: 1, rules: [team] });
  const modules = { invoice: "bill", privateLedger: "db" };
  assert.deepEqual(ok({ ...brief, architecture: [{ name: "shop", modules }] }, "--suggest", "--library", "team.json")
    .matches.map(r => r.id), ["shop-billing-ledger"]);
  assert.equal(existsSync(join(root, "STAMP")), false);
});
test("approved groups compile to stack-native rules and named checks in a reproducible preview", t => {
  const { ok, run, root, put } = fixture(t);
  const architecture = [
    { name: "stock", owner: "warehouse", modules: { aggregateRoot: "stock/root", aggregateParts: "stock/private" } },
    { name: "payments", modules: { queries: "read", commands: "write" },
      checks: { duplicateDelivery: ["contracts", "redeliver", "order's id"] } },
  ];
  for (const [stack, source, artifact, signal] of [
    ["javascript", "src", ".gmstack/dependency-cruiser.json", "pathNot"],
    ["typescript", "src", ".gmstack/dependency-cruiser.json", "pathNot"],
    ["go", ".", "scripts/dependency-graph.sh", "facade[2] = 1"],
    ["python", "src/shop", ".gmstack/architecture.ini", "protected_modules = shop.stock.private"],
  ]) {
    const input = { ...brief, stack, source, architecture };
    const plan = blueprint(input);
    assert.deepEqual(plan.rules.map(r => r.id), ["payments-cqrs", "stock-aggregate-root"]);
    assert.deepEqual(plan.rules.map(({ type, from, to }) => [type, from, to]), [
      ["forbid", "read", "write"], ["facade", "stock/root", "stock/private"],
    ]);
    assert.deepEqual(plan.policies.map(r => r.id), ["payments-cqrs", "payments-idempotent-consumer", "stock-aggregate-root"]);
    assert.equal(plan.policies[2].owner, "warehouse");
    assert.ok(plan.files[artifact].includes(signal), stack);
    assert.ok(plan.files[artifact].includes("payments-cqrs"), stack);
    assert.match(plan.files["scripts/architecture.sh"], /payments-idempotent-consumer failed/);
    assert.ok(plan.tools.includes("contracts"));
    assert.deepEqual(JSON.parse(plan.files[".gmstack/architecture.json"]), plan.selection);
    assert.equal(plan.selection.matches.length, 3);
    assert.ok(!plan.files[".gmstack/architecture.json"].includes("order's id"));
    assert.deepEqual(blueprint({ ...input, architecture: [...architecture].reverse() }), plan);
    assert.deepEqual(ok(ok(input, "--suggest").brief), JSON.parse(JSON.stringify(plan)));
  }
  const input = { ...brief, architecture };
  ok(input, "--out", "preview");
  assert.deepEqual(ok(input, "--check", "preview"), { missing: [], changed: [] });
  put("preview/.gmstack/architecture.json", "{}");
  const drift = run(input, "--check", "preview");
  assert.equal(drift.status, 1);
  assert.deepEqual(JSON.parse(drift.stdout).changed, [".gmstack/architecture.json"]);
  assert.deepEqual(readdirSync(root), ["preview"]);
});
test("composition enforces identical graph obligations once and traces aliases to existing diagnostics", () => {
  const architecture = [
    { name: "sales", modules: { domain: "model", adapters: "db", application: "app" } },
    { name: "store", modules: { outboundPorts: "model", adapters: "db", facade: "api", subsystem: "private" } },
    { name: "region", modules: { contextApi: "api", contextInternal: "private" } },
  ];
  const input = { ...brief, kind: "service", roles: { core: "model", adapters: "db", entry: "http" },
    policies: [{ id: "manual", type: "forbid", from: "model", to: "app", why: "ADR-001" }], architecture };
  const plan = blueprint(input);
  const config = JSON.parse(plan.files[".gmstack/dependency-cruiser.json"]);
  assert.deepEqual(config.forbidden.map(r => r.name), ["boundary-1", "boundary-2", "manual", "region-bounded-context", "resolve-imports"]);
  assert.deepEqual(plan.selection.matches.map(r => r.enforcedBy ?? r.id), [
    "region-bounded-context", "boundary-2", "manual", "boundary-2", "region-bounded-context",
  ]);
  assert.equal(plan.policies[0].why, "ADR-001");
  assert.deepEqual(blueprint({ ...input, architecture: [...architecture].reverse() }), plan);
});
test("rejects incompatible grants and missing contracts before writing but allows narrower constraints", t => {
  const { root, run, ok, put } = fixture(t);
  const rule = { name: "stock", modules: { facade: "public/stock", subsystem: "inventory/private" } };
  const input = { ...brief, architecture: [rule] };
  for (const policy of [
    { id: "blocked", type: "forbid", from: "public/stock", to: "inventory/private" },
    { id: "broader", type: "forbid", from: "public", to: "inventory" },
    { id: "other", type: "facade", via: "partner", internal: "inventory/private" },
    { id: "outer", type: "facade", via: "partner", internal: "inventory" },
    { id: "inner", type: "facade", via: "partner", internal: "inventory/private/store" },
    { id: "stock-facade", type: "check", command: ["node", "test"] },
  ]) {
    const r = run({ ...input, policies: [policy] }, "--out", "preview");
    assert.equal(r.status, 2, JSON.stringify(policy));
    assert.match(r.stderr, /conflict|multiple facades|duplicate/i);
    assert.ok(!existsSync(join(root, "preview")));
  }
  const allowed = [
    { id: "nested", type: "facade", via: "inventory/private/model", internal: "inventory/private/state" },
    { id: "narrow", type: "forbid", from: "public/stock/view", to: "inventory/private" },
    { id: "reverse", type: "forbid", from: "inventory/private", to: "public/stock" },
  ];
  assert.equal(ok({ ...input, policies: allowed }).rules.length, 4);
  assert.equal(ok({ ...brief, forbid: [{ from: "a", to: "b" }],
    architecture: [{ name: "x", modules: { domain: "b", application: "a" } }] }).rules.length, 2);
  const incomplete = { ...input, architecture: [{ ...rule, use: ["factory", "facade"] }] };
  assert.match(run(incomplete, "--out", "preview").stderr, /factory needs productSelection/);
  put("team.json", { version: 1, rules: [team] });
  assert.match(run({ ...brief, policies: allowed }, "--library", "team.json").stderr, /requires architecture/);
  assert.deepEqual(readdirSync(root), ["team.json"]);
});
test("a pinned team selection survives catalog reordering and additions while changed decisions drift", t => {
  const { put, run, ok } = fixture(t);
  const other = { ...team, id: "ledger-events", requires: ["invoice", "eventLog"] };
  const modules = { invoice: "billing", privateLedger: "ledger/private", eventLog: "event-log" };
  const input = { ...brief, architecture: [{ name: "ops", modules }] };
  const args = ["--library", "team.json"];
  put("team.json", { version: 1, rules: [team, other] });
  const { brief: pinned } = ok(input, ...args, "--suggest");
  ok(pinned, ...args, "--out", "preview");
  const check = [...args, "--check", "preview"];
  put("team.json", { version: 1, rules: [other, { ...team, id: "invoice-access" }, team] });
  assert.equal(ok(input, ...args).selection.matches.length, 3);
  assert.deepEqual(ok(pinned, ...check), { missing: [], changed: [] });
  put("team.json", { version: 1, rules: [{ ...team, why: "Updated decision" }, other] });
  const r = run(pinned, ...check);
  assert.equal(r.status, 1);
  assert.deepEqual(JSON.parse(r.stdout).changed, [".gmstack/architecture.json"]);
  put("team.json", { version: 1, rules: [other] });
  assert.equal(run(pinned, ...check).status, 2);
});
test("a team can teach auto-discovery its vocabulary for new and existing projects using data only", t => {
  const { root, ok, put, run } = fixture(t);
  const aliases = { domain: ["model"], adapters: ["stores"], invoice: ["receivables"], privateLedger: ["ledger/db"] };
  const args = ["--suggest", "--library", "team.json"];
  const layout = ["model", "stores", "receivables", "ledger/db"];
  put("team.json", { version: 1, aliases, rules: [team] });
  const draft = ok({ stack: "go", tier: "S", layout }, ...args);
  assert.deepEqual(draft.matches.map(r => r.template), ["domain-isolation", "billing-ledger"]);
  put("go.mod", "module shop");
  for (const path of layout) put(path + "/main.go", "package demo");
  const detected = ok({ tier: "S" }, ...args, "--root", root);
  assert.deepEqual(detected.matches, draft.matches);
  const plan = ok(detected.brief, "--root", root, "--library", "team.json");
  assert.ok(plan.files["scripts/architecture.sh"].includes("project-billing-ledger"));
  put("domain/value.go");
  const collision = ok({}, ...args, "--root", root);
  assert.deepEqual(collision.matches.map(r => r.template), ["billing-ledger"]);
  assert.deepEqual(collision.unresolved.find(gap => gap.role === "domain").candidates, ["domain", "model"]);
  for (const invalid of [{ invoice: ["../outside"] }, { unknown: ["bill"] }, { productSelection: ["factory"] },
    { invoice: ["foo*"] }, { invoice: "cmd" }, { invoice: [] }, { invoice: ["$(touch STAMP)"] }]) {
    put("team.json", { version: 1, aliases: invalid, rules: [team] });
    assert.equal(run(undefined, "--catalog", "--library", "team.json").status, 2, JSON.stringify(invalid));
  }
  assert.equal(existsSync(join(root, "STAMP")), false);
});
test("a flat source file can bind a role without being opened as a directory", t => {
  const { ok, root, put, run } = fixture(t);
  put("package.json", {});
  for (const name of ["domain", "app", "adapters", "index", "modules", "contexts"]) put("src/" + name + ".ts");
  const result = ok({ tier: "S" }, "--root", root, "--suggest");
  assert.deepEqual(result.matches.map(r => r.template), ["domain-isolation", "layers"]);
  assert.deepEqual(ok(result.brief, "--root", root).rules.map(r => r.to), ["adapters.ts", "app.ts"]);
  put("src/modules/file/index.ts");
  symlinkSync(join(root, "src/modules"), join(root, "src/contexts"));
  assert.match(run({}, "--root", root, "--suggest").stderr, /symlink/);
});
test("existing roles can gain aliases without introducing new policies", t => {
  const { put, ok, run } = fixture(t);
  put("aliases.json", { version: 1, aliases: { domain: ["entities"], application: ["use_cases"] } });
  const result = ok({ ...brief, layout: ["entities", "use_cases"] }, "--suggest", "--library", "aliases.json");
  assert.deepEqual(result.matches.map(m => m.template), ["layers"]);
  assert.deepEqual(result.matches[0].bindings, { domain: "entities", application: "use_cases" });
  put("aliases.json", { version: 1, aliases: {} });
  assert.equal(run({}, "--catalog", "--library", "aliases.json").status, 2);
});
test("scopes with project checks keep discovery local and retain only selected layout bindings", t => {
  const { ok, put, root } = fixture(t);
  put("package.json", {});
  const paths = ["contexts/pay/domain/model.ts", "contexts/pay/infra/store.ts", "contexts/pay/plugins/a.ts",
    "contexts/stock/api.ts", "contexts/stock/internal/a.ts", "contexts/stock/domain/item.ts", "app/use.ts"];
  for (const p of paths) put("src/" + p);
  const architecture = [{ name: "pay", checks: { duplicateDelivery: ["node", "duplicate.js"] } }, { name: "stock" }];
  const planned = ok({ ...brief, layout: paths, architecture }, "--suggest");
  const result = ok({ ...brief, architecture }, "--root", root, "--suggest");
  assert.deepEqual(result.matches.map(m => m.id), ["pay-domain-isolation", "pay-idempotent-consumer", "stock-bounded-context"]);
  assert.deepEqual(planned.matches, result.matches);
  assert.deepEqual(result.brief.architecture[0].modules, { domain: "contexts/pay/domain", adapters: "contexts/pay/infra" });
  assert.deepEqual(result.brief.architecture[1].modules, { contextApi: "contexts/stock/api.ts", contextInternal: "contexts/stock/internal" });
  assert.deepEqual(ok(result.brief, "--root", root).rules.map(r => r.to), ["contexts/pay/infra", "contexts/stock/internal"]);
  const single = ok({ ...brief, architecture: [architecture[0]] }, "--root", root, "--suggest");
  assert.deepEqual(single.matches, result.matches.slice(0, 2));
});
test("a pre-creation behavior goal becomes a pinned obligation and cannot pass without its own check", t => {
  const { root, ok, run, put } = fixture(t);
  const input = { ...brief, stack: "javascript", architecture: [{
    name: "queue", modules: { events: "events.js", handlers: "consumer.js" }, checks: { duplicateDelivery: null },
  }] };
  const draft = ok(input, "--suggest");
  assert.deepEqual(draft.matches.map(r => r.id), ["queue-domain-events"]);
  assert.deepEqual(draft.brief.architecture[0].use, ["domain-events", "idempotent-consumer"]);
  assert.equal(draft.unresolved.length, 1);
  assert.deepEqual(draft.unresolved[0].missing, ["duplicateDelivery"]);
  assert.ok(draft.unresolved[0].allow && draft.unresolved[0].reject);
  assert.match(run(draft.brief, "--out", "bad").stderr, /duplicateDelivery/);
  assert.deepEqual(readdirSync(root), []);

  const { brief: single } = ok({ ...brief, stack: "javascript",
    architecture: [{ name: "queue", checks: { duplicateDelivery: null } }] }, "--suggest");
  single.architecture[0].checks.duplicateDelivery = ["node", "redeliver.mjs"];
  const plan = ok(single, "--out", "project");
  assert.deepEqual(plan.selection.matches.map(m => m.id), ["queue-idempotent-consumer"]);
  assert.equal(plan.files["scripts/dependency-graph.sh"], undefined);
  put("project/redeliver.mjs", [
    "import assert from 'node:assert/strict';",
    "import { receive } from './consumer.mjs';",
    "const applied = [];",
    "for (const id of ['first', 'first', 'second']) receive(id, value => applied.push(value));",
    "assert.deepEqual(applied, ['first', 'second'], 'duplicate effect');",
  ].join("\n"));
  const clean = "const ids = new Set(); export function receive(id, apply) { if (!ids.has(id)) apply(id); ids.add(id); }";
  for (const [code, status] of [[clean, 0], [clean.replace("if (!ids.has(id)) ", ""), 1], [clean, 0]]) {
    put("project/consumer.mjs", code);
    const r = spawnSync("sh", ["scripts/architecture.sh"], { cwd: join(root, "project"), encoding: "utf8" });
    assert.equal(r.status, status, r.stderr);
    if (status) assert.match(r.stderr, /duplicate effect[\s\S]+queue-idempotent-consumer failed/);
  }
});
test("init and planning point to runnable project-specific instructions before scaffolding", t => {
  const { ok, put } = fixture(t);
  const read = path => readFileSync(new URL("../skills/" + path, import.meta.url), "utf8");
  assert.match(read("init/SKILL.md").split("## Step 2")[0], /rule-library\.md/);
  assert.match(read("gm/playbooks/init.md").split("3. Run")[0], /--suggest/);
  assert.match(read("plan/SKILL.md"), /rule-library\.md/);
  const guide = read("init/references/rule-library.md");
  const snippets = [...guide.matchAll(/~~~json\n([\s\S]*?)\n~~~/g)].map(m => JSON.parse(m[1]));
  const [intent, reviewed, library] = snippets;
  const proposed = ok(intent, "--suggest");
  assert.deepEqual(proposed.matches.map(m => m.template), ["domain-isolation", "layers", "cqrs"]);
  assert.deepEqual(proposed.unresolved.map(r => r.template), ["aggregate-invariant"]);
  const plan = ok(reviewed);
  assert.deepEqual(plan.selection.matches.map(m => m.template), ["domain-isolation", "aggregate-invariant", "layers", "cqrs"]);
  put("team.json", library);
  const teamCase = ok({ stack: "go", tier: "S", layout: ["receivables", "ledger/db"] }, "--suggest", "--library", "team.json");
  assert.deepEqual(teamCase.matches.map(r => r.template), ["billing-ledger"]);
});
test("a mixed layout selects root and context rules without pinning unrelated directories", t => {
  const { ok, put, root } = fixture(t);
  const layout = ["domain.ts", "adapters/sql.ts", "modules/banner/display.ts",
    "contexts/order_entry/app/command/index.ts", "contexts/order_entry/app/query/index.ts"];
  const planned = ok({ ...brief, layout }, "--suggest");
  assert.deepEqual(planned.matches.map(m => m.id), ["order-entry-cqrs", "project-domain-isolation"]);
  assert.deepEqual(planned.unresolved, []);
  assert.deepEqual(planned.brief.architecture.map(g => g.name), ["order-entry", "project"]);
  put("package.json", {});
  for (const file of layout) put("src/" + file);
  const scanned = ok(brief, "--root", root, "--suggest");
  assert.deepEqual(scanned.matches, planned.matches);
  assert.deepEqual(ok(scanned.brief, "--root", root).rules.map(r => r.to), ["contexts/order_entry/app/command", "adapters"]);
  const policy = { id: "behavior", type: "check", command: ["node", "test.js"] };
  const standalone = ok({ ...brief, policies: [policy] }, "--suggest");
  assert.deepEqual(ok(standalone.brief).policies, [policy]);
});
test("an explicit Go root package binds a single role without walking through a dot path", t => {
  const { root, ok, put } = fixture(t);
  put("go.mod", "module corp.com/orders\n");
  put("main.go", "package orders\n");
  put("adapters/store.go", "package adapters\n");
  const spec = { tier: "S", architecture: [{ name: "orders", modules: { domain: "." } }] };
  const proposal = ok(spec, "--root", root, "--suggest");
  assert.deepEqual(proposal.matches[0].bindings, { domain: ".", adapters: "adapters" });
  assert.equal(ok(proposal.brief, "--root", root).rules[0].from, ".");
});
test("existing profile decisions outrank conventional names during discovery", t => {
  const { ok, run } = fixture(t);
  const library = { ...brief, kind: "library", roles: { core: "engine.ts", entry: "api.ts" } };
  const selected = ok({ ...library, layout: ["core", "index.ts", "engine.ts", "api.ts"] }, "--suggest");
  assert.deepEqual(selected.matches[0].bindings, { core: "engine.ts", publicEntry: "api.ts" });
  assert.ok(selected.evidence.some(e => e.role === "core" && e.path === "engine.ts" && e.origin === "brief"));
  const plan = ok(selected.brief);
  assert.deepEqual(plan.rules, [{ from: "engine.ts", to: "api.ts" }]);
  assert.equal(plan.selection.matches[0].enforcedBy, "boundary-1");
  const service = { ...brief, kind: "service", roles: { entry: "rpc", adapters: "db" } };
  const proposal = ok({ ...service, layout: ["domain", "app", "adapters", "http"] }, "--suggest");
  assert.deepEqual(proposal.matches.find(m => m.template === "domain-isolation").bindings,
    { domain: "domain", adapters: "db" });
  assert.equal(proposal.matches.find(m => m.template === "delivery-boundary").bindings.delivery, "rpc");
  assert.match(run({ ...library, roles: { core: "../sibling" } }, "--suggest").stderr, /relative module/);
});
test("an explicit missing source and an invalid suggestion input fail before evidence is collected", t => {
  const { root, put, run } = fixture(t);
  put("package.json", {});
  put("src/index.js");
  assert.match(run({ source: "missing" }, "--root", root, "--suggest").stderr, /Missing source/);
  for (const input of [[], false, 123, { tier: "unknown" }, { architecture: [null] }]) {
    const r = run(input, "--root", root, "--suggest");
    assert.equal(r.status, 2, JSON.stringify(input));
    assert.match(r.stderr, /brief|tier|group/);
  }
});
test("an incomplete requested rule retains its known bindings so only the reported gaps need work", t => {
  const { ok, run } = fixture(t);
  const input = { ...brief, layout: ["domain", "plugins"], architecture: [{ name: "web", use: ["layers"] }] };
  const draft = ok(input, "--suggest");
  assert.deepEqual(draft.unresolved, [{ scope: "web", template: "layers", missing: ["application"] }]);
  assert.deepEqual(draft.brief.architecture[0].modules, { domain: "domain" });
  assert.match(run(draft.brief).stderr, /layers needs application/);
  draft.brief.architecture[0].modules.application = "services";
  assert.deepEqual(ok(draft.brief).rules, [{ from: "domain", to: "services", id: "web-layers", type: "forbid" }]);
});
test("a nested facade needs a viable importer after intersecting all grants and exclusions", t => {
  const { ok, run, root } = fixture(t);
  const input = { ...brief, architecture: [{ name: "inner", modules: { facade: "public", subsystem: "inventory/private" } }] };
  const outer = { id: "outer", type: "facade", via: "public/stock", internal: "inventory" };
  const deny = { id: "denied", type: "forbid", from: "public/stock", to: "inventory/private" };
  for (const policies of [[outer, deny], [deny, outer]]) {
    const result = run({ ...input, policies }, "--out", "impossible");
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Conflicting grants.*inner-facade/);
  }
  assert.deepEqual(readdirSync(root), []);
  assert.equal(ok({ ...input, policies: [outer, { ...deny, from: "public/stock/mobile" }] }).rules.length, 3);
  // Even though the parent permits both facade code and its own internals, neither remains reachable.
  const nested = { ...input, architecture: [{ name: "inner", modules: { facade: "a", subsystem: "z/impl/state" } }] };
  const policies = [
    { type: "facade", id: "outer", via: "a/api", internal: "z" },
    { type: "facade", id: "middle", via: "a/jobs", internal: "z/impl" },
  ];
  assert.match(run({ ...nested, policies }).stderr, /Conflicting grants/);
});
test("profile suggestions pin actual entry files and service roles instead of adding nonexistent defaults", t => {
  const { ok, run, put, root } = fixture(t);
  const library = { ...brief, kind: "library", layout: ["core.ts", "index.ts"] };
  const proposed = ok(library, "--suggest");
  assert.deepEqual(proposed.unresolved, []);
  assert.deepEqual(proposed.brief.roles, { core: "core.ts", entry: "index.ts" });
  const generated = ok(proposed.brief);
  assert.deepEqual(generated.rules, [{ from: "core.ts", to: "index.ts" }]);
  assert.equal(generated.selection.matches[0].enforcedBy, "boundary-1");
  put("package.json", {});
  for (const path of library.layout) put("src/" + path);
  const live = ok({ ...brief, kind: "library" }, "--root", root, "--suggest");
  assert.deepEqual(live.brief, proposed.brief);
  assert.deepEqual(ok(live.brief, "--root", root).rules, generated.rules);

  const service = ok({ ...brief, kind: "service", layout: ["domain", "app", "adapters", "http"] }, "--suggest");
  assert.deepEqual(service.brief.roles, { core: "domain", entry: "http", adapters: "adapters" });
  assert.deepEqual(ok(service.brief).rules.map(r => [r.from, r.to]),
    [["domain", "http"], ["domain", "adapters"], ["domain", "app"], ["app", "http"]]);
  const cli = ok({ ...brief, kind: "cli", layout: ["domain.ts", "commands.ts"] }, "--suggest");
  assert.deepEqual(cli.brief.roles, { core: "domain.ts", entry: "commands.ts" });
  for (const layout of [["index.ts"], ["core", "domain", "index.ts"]]) {
    const incomplete = ok({ ...library, layout }, "--suggest");
    assert.ok(incomplete.unresolved.some(r => r.role === "core" && r.candidates.length === layout.length - 1));
    assert.match(run(incomplete.brief).stderr, /roles.core/);
    incomplete.brief.roles.core = "model.ts";
    assert.equal(ok(incomplete.brief).rules[0].from, "model.ts");
  }
});
test("a named root keeps its layout beside contexts and explicit bindings settle duplicate scope names", t => {
  const { ok } = fixture(t);
  const layout = ["app", "domain", "contexts/pay/api", "contexts/pay/private"];
  const architecture = [{ name: "project", use: ["layers"] }, { name: "pay", use: ["bounded-context"] }];
  const draft = ok({ ...brief, layout, architecture }, "--suggest");
  assert.deepEqual(draft.matches.map(m => m.id), ["pay-bounded-context", "project-layers"]);
  assert.deepEqual(draft.unresolved, []);
  layout.push("modules/pay/api", "modules/pay/private");
  const ambiguous = ok({ ...brief, layout, architecture }, "--suggest");
  assert.ok(ambiguous.unresolved.some(g => g.scope === "pay" && g.candidates?.length === 2));
  architecture[1].modules = { contextApi: "contexts/pay/api", contextInternal: "contexts/pay/private" };
  const resolved = ok({ ...brief, layout, architecture }, "--suggest");
  assert.deepEqual(resolved.unresolved, []);
  assert.deepEqual(resolved.matches, draft.matches);
  assert.equal(ok(resolved.brief).rules.length, 2);
});
test("pinning a subset omits unselected behavior goals and unused layout conflicts from the proposed brief", t => {
  const { ok } = fixture(t);
  const input = { ...brief, layout: ["app", "domain", "api", "http"], architecture: [{
    name: "web", use: ["layers"], checks: { atomicRejection: null, productSelection: ["node", "other.js"] },
  }] };
  const result = ok(input, "--suggest");
  assert.deepEqual(result.unresolved, []);
  assert.deepEqual(result.brief.architecture[0].checks ?? {}, {});
  assert.deepEqual(ok(result.brief).rules.map(rule => rule.id), ["web-layers"]);
  assert.ok(result.evidence.some(e => e.role === "atomicRejection"));
});
test("role discovery and profile defaults agree on mixed sources, scoped overrides and the Go root", t => {
  const { ok } = fixture(t);
  const examples = [
    { kind: "library", layout: ["core.ts", "index.js"], core: "core.ts", entry: "index.js" },
    { kind: "cli", layout: ["engine.ts", "commands.ts", "index.ts"], core: "engine.ts", entry: "commands.ts", override: true },
    { kind: "library", layout: ["engine.ts", "core.ts", "index.ts"], core: "engine.ts", entry: "index.ts", override: true },
    { kind: "library", stack: "go", layout: [".", "internal/core"], core: "internal/core", entry: "." },
  ];
  for (const { kind, stack = "typescript", layout, core, entry, override } of examples) {
    const architecture = override ? [{ name: "client", modules: { core } }] : undefined;
    const draft = ok({ ...brief, kind, stack, architecture, layout }, "--suggest");
    assert.deepEqual(draft.brief.roles, { core, entry });
    assert.deepEqual(draft.unresolved, []);
    assert.deepEqual(draft.matches.map(m => m.bindings), [{ core, publicEntry: entry }]);
    assert.deepEqual(ok(draft.brief).rules, [{ from: core, to: entry }]);
    assert.deepEqual(ok(draft.brief, "--suggest").brief, draft.brief);
  }
});
test("a satisfied behavior contract cannot hide competing module roots in the same scope", t => {
  const { ok } = fixture(t);
  const layout = ["contexts/pay/api", "contexts/pay/private", "modules/pay/api", "modules/pay/private"];
  const group = { name: "pay", modules: { contextApi: "contexts/pay/api" }, checks: { legalTransitions: ["node", "--test"] } };
  const result = ok({ ...brief, layout, architecture: [group] }, "--suggest");
  assert.deepEqual(result.matches.map(m => m.id), ["pay-state"]);
  assert.ok(result.unresolved.some(gap => gap.scope === "pay" && gap.candidates?.length === 2));
  const onlyState = ok({ ...brief, layout, architecture: [{ ...group, use: ["state"] }] }, "--suggest");
  assert.deepEqual(onlyState.unresolved, []);
  const complete = { ...group, modules: { ...group.modules, contextInternal: "contexts/pay/private" } };
  for (const use of [["aggregate-invariant"], ["aggregate-invariant", "bounded-context"]]) {
    const pending = ok({ ...brief, layout, architecture: [{ ...complete, use, checks: { atomicRejection: null } }] }, "--suggest");
    assert.deepEqual(pending.unresolved.map(gap => gap.template), ["aggregate-invariant"]);
  }
  const resolved = ok({ ...brief, layout, architecture: [complete] }, "--suggest");
  assert.deepEqual(resolved.unresolved, []);
  assert.deepEqual(resolved.matches.map(m => m.template), ["bounded-context", "state"]);
});
test("a Go module with only subpackages cannot claim a root library entry", t => {
  const { root, ok, run, put } = fixture(t);
  put("go.mod", "module example.com/shop\n");
  put("domain/hour/hour.go", "package hour\n");
  for (const file of ["example_test.go", ".hidden.go", "_ignored.go"]) put(file, "package shop\n");
  const input = { kind: "library", tier: "S", stack: "go", roles: { core: "domain" } };
  const args = ["--root", root];
  const empty = ok(input, "--suggest", ...args);
  assert.equal(empty.brief.roles.entry, null);
  assert.ok(empty.unresolved.some(gap => gap.role === "entry" && !gap.candidates.length));
  assert.ok(!empty.evidence.some(e => e.path === "."));
  assert.match(run(empty.brief, ...args).stderr, /roles.entry/);
  assert.match(run({ ...input, roles: { core: "domain", entry: "." } }, ...args).stderr, /Missing module/);
  assert.match(run({ ...input, roles: { core: "domain", entry: "." } }, ...args, "--suggest").stderr, /Missing module/);
  assert.match(run({ ...brief, stack: "go", architecture: [{
    name: "shop", modules: { core: "domain", publicEntry: "." },
  }] }, ...args).stderr, /Missing module/);
  put("shop.go", "package shop\n");
  const actual = ok(input, "--suggest", ...args);
  assert.deepEqual(actual.unresolved, []);
  assert.equal(actual.brief.roles.entry, ".");
  assert.deepEqual(ok(actual.brief, ...args).rules, [{ from: "domain", to: "." }]);
});
test("nested discovery retains all candidate parents even when a pinned rule needs only their children", t => {
  const { ok, run, put, root } = fixture(t);
  const layout = ["queries", "commands", "app/query", "app/command", "application/helpers"];
  const group = { name: "shop", use: ["cqrs"] };
  const gaps = [
    { scope: "shop", template: "cqrs", missing: ["queries", "commands"] },
    { scope: "shop", role: "queries", candidates: ["queries", "app/query"] },
    { scope: "shop", role: "commands", candidates: ["commands", "app/command"] },
  ];
  for (const stack of ["javascript", "typescript", "go", "python"]) {
    const source = stack === "python" ? "shop" : undefined;
    const draft = ok({ ...brief, stack, source, architecture: [group], layout }, "--suggest");
    assert.deepEqual(draft.matches, []);
    assert.deepEqual(draft.unresolved, gaps);
    assert.match(run(draft.brief).stderr, /cqrs needs queries, commands/);
  }
  put("go.mod", "module example.org/shop\n");
  for (const path of layout) put(path + "/main.go", "package shop\n");
  const inspect = modules => ok({ tier: "S", architecture: [{ ...group, modules }] }, "--suggest", "--root", root);
  assert.deepEqual(inspect({}).unresolved, gaps);
  const chosen = { queries: "app/query", commands: "app/command" };
  const explicit = inspect(chosen);
  assert.deepEqual(explicit.unresolved, []);
  assert.deepEqual(explicit.matches[0].bindings, chosen);
  const nested = ok({ ...brief, layout: layout.slice(2), architecture: [group] }, "--suggest");
  assert.deepEqual(nested.unresolved, []);
  assert.deepEqual(nested.matches[0].bindings, chosen);
  put("team.json", { version: 1, aliases: { domain: ["model"], application: ["usecases"] } });
  const paths = ["domain/events.ts", "model/events.ts", "app/handlers.ts", "usecases/handlers.ts"];
  const events = modules => ok({ ...brief, layout: paths,
    architecture: [{ name: "shop", use: ["domain-events"], modules }] }, "--library", "team.json", "--suggest");
  assert.deepEqual(events({}).unresolved.filter(g => g.role).map(g => g.candidates), [paths.slice(0, 2), paths.slice(2)]);
  const resolved = events({ domain: "model", application: "app" });
  assert.deepEqual(resolved.unresolved, []);
  assert.deepEqual(resolved.matches[0].bindings, { events: "model/events.ts", handlers: "app/handlers.ts" });
});
test("suggestion retries unresolved profile roles using new evidence without adopting a default", t => {
  const { ok, run, root, put } = fixture(t);
  const input = { ...brief, kind: "library", layout: ["index.ts"] };
  const initial = ok(input, "--suggest").brief;
  assert.deepEqual(initial.roles, { entry: "index.ts", core: null });
  const pending = ok(initial, "--suggest");
  assert.ok(pending.unresolved.some(g => g.scope === "profile" && g.role === "core"));
  assert.equal(pending.brief.roles.core, null);
  assert.match(run(pending.brief).stderr, /roles.core/);
  const layout = ["index.ts", "core.ts", "domain"];
  const unresolved = ok({ ...initial, layout }, "--suggest");
  const repeated = ok({ ...unresolved.brief, layout }, "--suggest");
  assert.deepEqual(repeated.unresolved, unresolved.unresolved);
  assert.equal(repeated.brief.roles.core, null);
  put("package.json", {});
  put("src/index.ts");
  put("src/domain/model.ts");
  const recovered = ok(initial, "--root", root, "--suggest");
  assert.deepEqual(recovered.unresolved, []);
  assert.deepEqual(recovered.brief.roles, { entry: "index.ts", core: "domain" });
  assert.deepEqual(ok(recovered.brief, "--root", root).rules, [{ from: "domain", to: "index.ts" }]);
});
test("a pending profile slot cannot be pinned by a narrower layout guess or survive as a stale module", t => {
  const { ok, run, root, put } = fixture(t);
  const library = { ...brief, kind: "library", layout: ["index.ts", "core.ts", "domain"] };
  const first = ok(library, "--suggest");
  assert.equal(first.brief.roles.core, null);
  assert.ok(!first.evidence.some(e => e.role === "core"));
  assert.ok(!first.matches.some(rule => rule.template === "public-entry"));
  assert.match(run(first.brief).stderr, /roles.core/);
  const current = ["index.ts", "domain"];
  const retry = ok({ ...first.brief, layout: current }, "--suggest");
  assert.deepEqual(retry.unresolved, []);
  assert.deepEqual(retry.brief, ok({ ...library, layout: current }, "--suggest").brief);
  assert.deepEqual(ok(retry.brief).rules, [{ from: "domain", to: "index.ts" }]);
  put("package.json", {});
  put("src/index.ts");
  put("src/domain/index.ts");
  const inspected = ok(first.brief, "--suggest", "--root", root);
  assert.deepEqual(inspected.brief, retry.brief);
  assert.deepEqual(ok(inspected.brief, "--root", root).rules, [{ from: "domain", to: "index.ts" }]);
  const cli = ok({ ...brief, kind: "cli", layout: ["index.ts", "core.ts", "cli.ts", "commands.ts"] }, "--suggest");
  assert.equal(cli.brief.roles.entry, null);
  assert.ok(!cli.evidence.some(e => e.role === "publicEntry"));
  const ready = ok({ ...cli.brief, layout: ["core.ts", "cli.ts"] }, "--suggest");
  assert.deepEqual(ok(ready.brief).rules, [{ from: "core.ts", to: "cli.ts" }]);
});
test("an explicit module resolves a pending profile slot and preserves its source on retry", t => {
  const { ok, root, put } = fixture(t);
  const first = ok({ ...brief, kind: "library", layout: ["index.ts"] }, "--suggest");
  const group = { name: "project", modules: { core: "engine.ts" }, use: ["public-entry"] };
  const retry = { ...first.brief, architecture: [group] };
  const layout = ["index.ts", "core.ts", "engine.ts"];
  put("package.json", {});
  for (const path of layout) put("src/" + path);
  const planned = ok({ ...retry, layout }, "--suggest");
  const existing = ok(retry, "--suggest", "--root", root);
  for (const proposal of [planned, existing, ok(retry, "--suggest")]) {
    assert.deepEqual(proposal.unresolved, []);
    assert.deepEqual(proposal.brief.roles, { entry: "index.ts", core: "engine.ts" });
    assert.deepEqual(proposal.evidence.filter(e => e.role === "core"),
      [{ scope: "project", role: "core", path: "engine.ts", origin: "brief" }]);
    assert.deepEqual(ok(proposal.brief).rules, [{ from: "engine.ts", to: "index.ts" }]);
  }
  const distinct = ok({ ...retry, roles: { core: "core.ts", entry: "index.ts" }, layout }, "--suggest");
  assert.deepEqual(ok(distinct.brief).rules.map(rule => rule.from), ["core.ts", "engine.ts"]);
});
test("a lone named context stays local on resuggestion with absent or changed root evidence", t => {
  const { ok, run } = fixture(t);
  for (const parent of ["contexts/pay", "modules/Pay_Now", "contexts/project"]) {
    const child = parent.split("/")[1].toLowerCase().replaceAll("_", "-");
    const local = [parent + "/index.ts", parent + "/core.ts"];
    const input = { ...brief, kind: "library", layout: ["index.ts", "core.ts", "domain", ...local] };
    const first = ok(input, "--suggest").brief;
    assert.deepEqual(first.architecture.map(g => g.name), [child]);
    assert.equal(first.roles.core, null);
    for (const layout of [undefined, ["index.ts"], input.layout]) {
      const pending = ok({ ...first, layout }, "--suggest");
      assert.deepEqual(pending.brief, first);
      assert.ok(pending.unresolved.some(g => g.scope === "profile" && g.role === "core"));
      assert.match(run(pending.brief).stderr, /roles.core/);
    }
    const resolved = ok({ ...first, layout: ["domain", "index.ts"] }, "--suggest");
    assert.deepEqual(resolved.unresolved, []);
    assert.equal(resolved.brief.roles.core, "domain");
    assert.deepEqual(ok(resolved.brief).rules.map(r => [r.from, r.to]),
      [["domain", "index.ts"], [local[1], local[0]]]);
  }
  const local = ["contexts/pay/domain.ts", "contexts/pay/adapters.ts"];
  const service = ok({ ...brief, kind: "service", layout: ["domain", "api", ...local] }, "--suggest").brief;
  assert.equal(service.roles.adapters, null);
  const stillPending = ok(service, "--suggest");
  assert.equal(stillPending.brief.roles.adapters, null);
  assert.match(run(stillPending.brief).stderr, /roles.adapters/);
  const root = { name: "project", modules: { domain: "domain", adapters: "db" } };
  const explicit = ok({ ...service, architecture: [root, ...service.architecture] }, "--suggest");
  assert.equal(explicit.brief.roles.adapters, "db");
  assert.deepEqual(explicit.unresolved, []);
});
test("team public entries participate in CLI and library selection on every stack", t => {
  const { ok, run, root, put } = fixture(t);
  put("team.json", { version: 1, aliases: { publicEntry: ["launcher"] } });
  const args = ["--library", "team.json"];
  for (const stack of ["typescript", "javascript", "python", "go"]) {
    const ext = stack === "typescript" ? ".ts" : stack === "javascript" ? ".js" : "";
    const core = "core" + ext, launcher = "launcher" + ext;
    const source = stack === "python" ? "shop" : undefined;
    for (const kind of ["cli", "library"]) {
      const conventional = kind === "cli" ? (stack === "go" ? "cmd" : "cli" + ext) :
        stack === "go" ? "." : stack === "python" ? "api" : "index" + ext;
      const input = { ...brief, kind, stack, source, architecture: [{ name: "project", use: ["public-entry"] }] };
      const layout = [core, launcher];
      const chosen = ok({ ...input, layout }, "--suggest", ...args);
      assert.deepEqual(chosen.unresolved, []);
      assert.equal(chosen.brief.roles.entry, launcher);
      assert.deepEqual(ok(chosen.brief, ...args).rules, [{ from: core, to: launcher }]);
      const competing = ok({ ...input, layout: [...layout, conventional] }, "--suggest", ...args);
      assert.equal(competing.brief.roles.entry, null);
      assert.deepEqual(competing.unresolved.find(g => g.scope === "profile" && g.role === "entry")?.candidates,
        [conventional, launcher]);
      assert.equal(competing.matches.length, 0);
      assert.equal(run(competing.brief, ...args).status, 2);
      const resolved = ok({ ...competing.brief, layout: [...layout, conventional],
        roles: { core, entry: launcher } }, "--suggest", ...args);
      assert.deepEqual(resolved.brief, chosen.brief);
    }
  }
  put("package.json", {});
  for (const file of ["core.ts", "launcher.ts", "index.ts"]) put("src/" + file);
  const cli = ok({ ...brief, kind: "cli" }, "--root", root, "--suggest", ...args);
  assert.deepEqual(cli.brief.roles, { core: "core.ts", entry: "launcher.ts" });
  const service = ok({ ...brief, kind: "service", layout: ["core", "api", "adapters", "launcher"] }, "--suggest", ...args);
  assert.deepEqual(service.unresolved, []);
  assert.equal(service.brief.roles.entry, "api");
});
test("resuggestion remembers zero-match and partial context roots without borrowing project roles", t => {
  const { ok, run, root, put } = fixture(t);
  for (const stack of ["go", "python", "typescript", "javascript"]) {
    const source = stack === "python" ? "shop" : undefined;
    const layout = ["core", "entry", "contexts/pay/helpers"];
    const input = { ...brief, kind: "library", roles: { core: "core", entry: "entry" }, stack, source, layout,
      architecture: [{ name: "pay", use: ["public-entry"] }] };
    const first = ok(input, "--suggest");
    const unavailable = [{ scope: "pay", template: "public-entry", missing: ["core", "publicEntry"] }];
    assert.deepEqual(first.unresolved, unavailable);
    for (const paths of [undefined, ["core", "entry"], ["modules/pay/core", "modules/pay/index"]]) {
      const again = ok({ ...first.brief, layout: paths }, "--suggest");
      assert.deepEqual(again.unresolved, unavailable);
      assert.deepEqual(again.brief, first.brief);
      assert.match(run(again.brief).stderr, /pay: public-entry needs core, publicEntry/);
    }
  }
  const architecture = [{ name: "pay", use: ["layers"] }];
  const partial = ok({ ...brief, layout: ["domain.ts", "app.ts", "contexts/pay/domain.ts"], architecture }, "--suggest");
  for (const layout of [["app.ts"], ["modules/pay/app.ts"], ["app.ts", "modules/pay/domain.ts", "modules/pay/app.ts"]]) {
    const again = ok({ ...partial.brief, layout }, "--suggest");
    assert.deepEqual(again.unresolved, [{ scope: "pay", template: "layers", missing: ["application"] }]);
    assert.deepEqual(again.brief, partial.brief);
  }
  put("package.json", {});
  for (const p of ["app.ts", "domain.ts", "contexts/pay/domain.ts", "contexts/pay/app.ts"]) put("src/" + p);
  const resolved = ok(partial.brief, "--suggest", "--root", root);
  assert.deepEqual(resolved.unresolved, []);
  assert.deepEqual(ok(resolved.brief, "--root", root).rules.map(r => [r.from, r.to]),
    [["contexts/pay/domain.ts", "contexts/pay/app.ts"]]);
});

test("the chosen project root survives context name collisions appearing and disappearing", t => {
  const { ok, run } = fixture(t);
  const initial = ok({ ...brief, layout: ["domain.ts"], architecture: [{ name: "project", use: ["layers"] }] }, "--suggest");
  const collision = ["domain.ts", "contexts/project/app.ts"];
  const pending = ok({ ...initial.brief, layout: collision }, "--suggest");
  assert.deepEqual(pending.unresolved, initial.unresolved);
  assert.match(run(pending.brief).stderr, /layers needs application/);
  const resolved = ok({ ...pending.brief, layout: [...collision, "app.ts"] }, "--suggest");
  assert.deepEqual(resolved.matches[0].bindings, { domain: "domain.ts", application: "app.ts" });

  const paths = ["domain", "app", "api", "contexts/pay/domain", "contexts/pay/app"];
  const proposal = ok({ ...brief, kind: "service", layout: [...paths, "contexts/project/other"] }, "--suggest");
  assert.deepEqual(proposal.brief.architecture.map(g => g.name), ["pay", "project-root"]);
  const project = proposal.brief.architecture[1];
  project.modules.adapters = "db";
  project.use.push("domain-isolation");
  for (const layout of [undefined, [...paths, "db", "adapters"], [...paths, "db", "adapters", "contexts/project-root/other"]]) {
    const next = ok({ ...proposal.brief, layout }, "--suggest");
    assert.deepEqual(next.unresolved, []);
    assert.equal(next.brief.roles.adapters, "db");
    const targets = ok(next.brief).rules.filter(rule => rule.from === "domain").map(rule => rule.to);
    assert.ok(targets.includes("db"));
    assert.ok(!targets.includes("adapters"));
  }
});

test("automatic matches cannot erase an unresolved context choice on the next suggestion", t => {
  const { ok, run } = fixture(t);
  const group = { name: "pay", modules: { contextApi: "contexts/pay/api" }, checks: { legalTransitions: ["node", "--test"] } };
  const layout = ["contexts/pay/api", "contexts/pay/private", "modules/pay/api", "modules/pay/private"];
  const first = ok({ ...brief, layout, architecture: [group] }, "--suggest");
  for (const paths of [layout, undefined, ["modules/pay/api", "modules/pay/private"]]) {
    const next = ok({ ...first.brief, layout: paths }, "--suggest");
    assert.deepEqual(next.unresolved, first.unresolved);
    assert.deepEqual(next.brief.architecture[0].modules, group.modules);
    assert.deepEqual(next.brief.architecture[0].checks, group.checks);
    assert.match(run(next.brief).stderr, /Ambiguous context/);
  }
  const unique = ok({ ...first.brief, layout: layout.slice(0, 2) }, "--suggest");
  assert.deepEqual(unique.unresolved, []);
  assert.deepEqual(unique.matches.map(m => m.template), ["bounded-context", "state"]);
  const subset = { ...first.brief.architecture[0], use: ["state"] };
  const stateOnly = ok({ ...brief, layout, architecture: [subset] }, "--suggest");
  assert.deepEqual(stateOnly.unresolved, []);
  assert.deepEqual(stateOnly.brief.architecture[0].modules, {});
  assert.equal(ok(stateOnly.brief).policies.length, 1);
});
test("scope roots only describe known local paths or a single project discovery root", t => {
  const { ok, run, root } = fixture(t);
  const pay = { name: "pay", modules: { domain: "domain", adapters: "adapters" } };
  const valid = { ...brief, architecture: [{ ...pay, roots: ["."] }] };
  assert.deepEqual(ok(valid), ok({ ...brief, architecture: [pay] }));
  for (const roots of [null, "contexts/pay", [], [42], ["../pay"], ["/tmp/pay"], ["other/pay"], ["contexts/stock"],
    ["modules/pay/private"], ["contexts/pay", "contexts/pay"], [".", "modules/pay"]]) {
    const input = { ...brief, architecture: [{ ...pay, roots }] };
    for (const options of [["--suggest"], ["--out", "blocked"]]) {
      const attempt = run(input, ...options);
      assert.equal(attempt.status, 2);
      assert.match(attempt.stderr, /roots/);
    }
  }
  const twice = { ...brief, architecture: [...valid.architecture, { ...pay, name: "bill", roots: ["."] }] };
  for (const args of [["--suggest"], ["--out", "blocked"]]) assert.match(run(twice, ...args).stderr, /project root/);
  assert.deepEqual(readdirSync(root), []);
});
test("automatic discovery keeps competing contexts across retries beside a ready project", t => {
  const { ok, run } = fixture(t);
  const ready = ["domain.ts", "app.ts"];
  const pay = ["contexts/pay/api", "contexts/pay/private"];
  const layout = [...ready, ...pay, "modules/pay/api", "modules/pay/private"];
  const first = ok({ ...brief, layout }, "--suggest");
  assert.deepEqual(first.matches.map(m => m.id), ["project-layers"]);
  assert.ok(first.unresolved.some(g => g.scope === "pay" && g.candidates.length === 2));
  for (const paths of [layout, undefined, ready]) {
    const again = ok({ ...first.brief, layout: paths }, "--suggest");
    assert.deepEqual(again.unresolved, first.unresolved);
    assert.deepEqual(again.brief, first.brief);
    assert.match(run(again.brief).stderr, /pay: Ambiguous context/);
  }
  const resolved = ok({ ...first.brief, layout: [...ready, ...pay] }, "--suggest");
  assert.deepEqual(resolved.unresolved, []);
  assert.deepEqual(ok(resolved.brief).rules.map(r => r.id), ["pay-bounded-context", "project-layers"]);
  const choice = first.brief.architecture.find(group => group.name === "pay");
  choice.roots = ["modules/pay"];
  const selected = ok({ ...first.brief, layout }, "--suggest");
  assert.deepEqual(selected.unresolved, []);
  assert.equal(ok(selected.brief).rules[0].to, "modules/pay/private");
});
