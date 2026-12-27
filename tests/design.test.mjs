import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../skills/init/scripts/blueprint.mjs", import.meta.url));
const spec = {
  stack: "go", tier: "S", requirements: {
    stock: "Decide availability without the database or checkout orchestration.",
    read: "Looking up stock cannot issue an order.",
    records: "Confirm retention with the records team.",
  },
  assumptions: ["One Go module."],
  decisions: [
    { name: "stock", covers: ["stock"], why: "Quote stock offline.",
      modules: { domain: "quantities", application: "checkout", adapters: "postgres" } },
    { name: "reads", covers: ["read"], why: "Write-free lookups.",
      modules: { queries: "search", commands: "reserve" } },
    { name: "approval", covers: ["records"], why: "Dates depend on local policy.", manual: "Ask records." },
  ],
};

function lab(t) {
  const cwd = mkdtempSync(join(tmpdir(), "gm-design-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (value, ...args) => spawnSync(process.execPath, [cli, "--design", ...args], {
    cwd, encoding: "utf8", input: JSON.stringify(value), timeout: 15000,
  });
  function ok(input, ...args) {
    const r = run(input, ...args);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  }
  function bad(input, pattern) {
    const r = run(input, "--out", "bad");
    assert.equal(r.status, 2, JSON.stringify(input));
    assert.match(r.stderr, pattern);
    assert.ok(!existsSync(join(cwd, "bad")));
  }
  return { cwd, run, ok, bad };
}

test("requirement decisions choose and trace roles before any folders, without imposing unrelated patterns", t => {
  const { ok, run } = lab(t);
  const plan = ok(spec);
  assert.equal(plan.facts, null);
  assert.deepEqual(plan.rules.map(r => [r.id, r.from, r.to]), [
    ["reads-cqrs", "search", "reserve"],
    ["stock-domain-isolation", "quantities", "postgres"],
    ["stock-layers", "quantities", "checkout"],
  ]);
  const trace = JSON.parse(plan.files[".gmstack/design.json"]);
  assert.deepEqual(trace, plan.design);
  assert.deepEqual(trace.requirements, spec.requirements);
  assert.deepEqual(trace.assumptions, spec.assumptions);
  assert.deepEqual(trace.decisions[0].covers, ["stock"]);
  assert.deepEqual(trace.decisions[0].rules.map(r => r.id), ["stock-domain-isolation", "stock-layers"]);
  assert.deepEqual(trace.decisions[2].rules, []);
  assert.equal(trace.decisions[2].manual, "Ask records.");
  assert.match(plan.review.join(" "), /Ask records/);
  assert.deepEqual(plan.commands.lint, ["go", "vet", "./..."]);
  assert.deepEqual(plan.commands.arch, ["sh", "scripts/architecture.sh"]);
  assert.equal(run(spec, "--root", ".").status, 2);
  assert.equal(run(spec, "--suggest").status, 2);
  assert.equal(run(spec, "--catalog").status, 2);
  const renamed = structuredClone(spec);
  renamed.decisions[0].modules = { domain: "foo", application: "bar", adapters: "baz" };
  assert.deepEqual(ok(renamed).rules.map(r => r.id), plan.rules.map(r => r.id));
  const noRead = { ...spec, requirements: { stock: spec.requirements.stock }, decisions: [spec.decisions[0]] };
  assert.deepEqual(ok(noRead).rules.map(r => r.id), ["stock-domain-isolation", "stock-layers"]);
});

test("uncovered needs, fictional references and dropped or conflicting decisions block a writable preview", t => {
  const { bad } = lab(t);
  const [stock, reads, approval] = spec.decisions;
  const change = fields => ({ ...spec, decisions: [{ ...stock, ...fields }, reads, approval] });
  bad({ ...spec, decisions: [stock, reads] }, /records/);
  bad(change({ covers: ["absent"] }), /absent/);
  bad(change({ covers: ["stock", "stock"] }), /covers/);
  bad(change({ why: "  " }), /why/);
  bad(change({ name: "reads" }), /duplicate/i);
  bad(change({ name: "../spill" }), /name|scope/);
  bad(change({ manual: "Approved" }), /manual|one of/);
  bad(change({ modules: { domain: "alone" } }), /No complete|missing/i);
  bad(change({ use: ["domain-isolation"] }), /application/);
  bad(change({ use: ["domain-events"] }), /events/);
  bad(change({ modules: { domain: "internal", adapters: "internal/db" } }), /Overlapping/);
  bad(change({ checks: { atomicRejection: null } }), /check|atomicRejection/);
  bad({ ...spec, kind: "service" }, /kind/);
  bad({ ...spec, layout: ["none"] }, /layout/);
  bad({ ...spec, assumptions: [false] }, /assumptions/);
  bad({ ...spec, requirements: { ...spec.requirements, stock: " " } }, /requirement/);
  bad(change({ modules: { domain: "price", application: "../app" } }), /relative module/);
});

test("custom and catalog rules compose with one diagnostic, retain the decision and forbid contradictory grants", t => {
  const { ok, bad } = lab(t);
  const alone = { ...spec, requirements: { stock: spec.requirements.stock } };
  const decision = (name, custom) => ({ name, why: "Protect stock.", covers: ["stock"],
    custom: { ...custom, allow: "Quote.", reject: "Bypass." } });
  const guard = decision("stock-only", { type: "forbid", from: "quantities", to: "postgres" });
  const plan = ok({ ...spec, decisions: [...spec.decisions, guard] });
  assert.equal(plan.rules.length, 3);
  assert.equal(plan.design.decisions[0].rules[0].enforcedBy, "stock-only");
  assert.equal(plan.design.decisions.at(-1).rules[0].allow, "Quote.");
  const entry = decision("store", { type: "facade", via: "quantities", internal: "postgres" });
  bad({ ...alone, decisions: [guard, entry] }, /Conflicting grants/);
  bad({ ...alone, decisions: [entry, { ...guard, name: "store" }] }, /duplicate/i);
  bad({ ...alone, decisions: [decision("one", { type: "forbid", from: ".", to: "store", command: ["sh"] })] }, /command/);
  bad({ ...alone, decisions: [{ ...guard, custom: { ...guard.custom, reject: "Quote." } }] }, /examples|reject/);
});

test("team templates work before layout discovery and unused check obligations cannot vanish", t => {
  const { cwd, ok, bad } = lab(t);
  writeFileSync(join(cwd, "team.json"), JSON.stringify({ version: 1, rules: [{
    id: "export", family: "team", type: "forbid", requires: ["formatting", "disk"],
    why: "Portable output.", allow: "Format in memory.", reject: "Read disk.",
  }] }));
  const [stock, ...rest] = spec.decisions;
  const custom = { ...stock, modules: { formatting: "presentation", disk: "local" } };
  const input = { ...spec, decisions: [custom, ...rest] };
  assert.equal(ok(input, "--library", "team.json").rules.at(-1).id, "stock-export");
  bad(input, /formatting/);
  bad({ ...spec, decisions: [{ ...stock, use: ["layers", "domain-isolation"],
    checks: { atomicRejection: { allow: "yes", reject: "no", command: ["go", "test"] } } }, ...rest] }, /atomicRejection/);
});

function service(code, stack = "javascript") {
  return {
    stack, tier: "S", ...(stack === "python" && { source: "src/cart" }),
    requirements: { repeated: "A repeated request has one effect." },
    decisions: [{
      name: "apply", covers: ["repeated"], why: "The transport retries.",
      checks: { duplicateDelivery: { allow: "One action.", reject: "Two actions.", code } },
    }],
  };
}

test("preview, adoption and drift include the project program, without executing submitted source", t => {
  const { cwd, ok, run, bad } = lab(t);
  const code = "import {writeFileSync} from 'node:fs';\nwriteFileSync('ran', 'yes');\n" +
    "import {apply} from '../../work.mjs';\nasync function check(expect) {\n" +
    "  expect(await apply(['a','a']) === 1, 'unexpected duplicate');\n}";
  const input = service(code);
  const plan = ok(input, "--out", "preview");
  const file = ".gmstack/contracts/apply.duplicateDelivery.mjs";
  assert.ok(plan.files[file].includes(code));
  assert.equal(plan.design.decisions[0].rules[0].allow, "One action.");
  assert.equal(plan.design.decisions[0].rules[0].file, file);
  assert.equal(run(input, "--out", "preview").status, 2);
  assert.deepEqual(ok(input, "--check", "preview"), { changed: [], missing: [] });
  const root = join(cwd, "preview");
  for (const base of [cwd, root]) assert.ok(!existsSync(join(base, "ran")));
  const check = implementation => {
    writeFileSync(join(root, "work.mjs"), implementation);
    return spawnSync("sh", ["scripts/architecture.sh"], { cwd: root, encoding: "utf8", timeout: 5000 });
  };
  assert.equal(check("export const apply = events => new Set(events).size;").status, 0);
  assert.equal(readFileSync(join(root, "ran"), "utf8"), "yes");
  const fail = check("export const apply = events => events.length;");
  assert.equal(fail.status, 1);
  assert.match(fail.stderr, /unexpected duplicate/);
  assert.match(fail.stderr, /apply-idempotent-consumer failed/);
  assert.equal(check("export const apply = events => events.filter((e,i) => !events.slice(0,i).includes(e)).length;").status, 0);
  writeFileSync(join(root, file), "// removed");
  const result = run(input, "--check", "preview");
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).changed, [file]);
  const broken = service(code);
  broken.decisions[0].checks.duplicateDelivery.command = ["node", "-v"];
  bad(broken, /code|command/);
  bad(service(""), /code/);
});

test("missing assertions, swallowed failures and clean early exits fail closed, including after another success", t => {
  const { cwd, ok } = lab(t);
  for (const [id, code, reason] of [
    ["empty", "function check(expect) {}", /[Nn]o assertions/],
    ["gone", "function check() { process.exit(0) }", /completion/],
    ["hidden", "function check(e) { try { e(false, 'lost'); } catch {} e(true, 'next'); }", /lost/],
    ["promise", "function check(e) { e(Promise.resolve(false), 'not awaited'); }", /not awaited/],
  ]) {
    const input = service(code);
    input.decisions.push({ name: "extra", covers: ["repeated"], why: "Check the other effect.",
      custom: { type: "check", code: "function check(e) {e(true, 'ok');}", allow: "Good.", reject: "Bad." } });
    ok(input, "--out", id);
    const result = spawnSync("sh", ["scripts/architecture.sh"], { cwd: join(cwd, id), encoding: "utf8", timeout: 5000 });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, reason);
    assert.match(result.stderr, /apply-idempotent-consumer failed/);
    assert.match(result.stdout, /Policy extra/);
  }
});

test("native program paths are generated, while project commands and CI supply their own tools", t => {
  const { ok, bad } = lab(t);
  for (const [stack, suffix, tool] of [
    ["python", "py", "python"], ["go", "go", "go"], ["typescript", "mjs", "node"], ["javascript", "mjs", "node"],
  ]) {
    const input = service("SOURCE", stack);
    input.ci = { host: "github", setup: ["sh", "prepare.sh"] };
    const plan = ok(input);
    const path = ".gmstack/contracts/apply.duplicateDelivery." + suffix;
    assert.match(plan.files[path], /SOURCE/);
    assert.ok(plan.tools.includes(tool));
    assert.ok(plan.files["scripts/architecture.sh"].includes(path));
    assert.ok(plan.files[".github/workflows/gmstack.yml"]);
    if (stack === "python") assert.match(plan.files["scripts/architecture.sh"], /PYTHONPATH=src/);
  }
  const fallback = service("SOURCE");
  const check = fallback.decisions[0].checks.duplicateDelivery;
  delete check.code;
  check.command = ["node", "--test", "effects.mjs"];
  assert.match(ok(fallback).files["scripts/architecture.sh"], /effects\.mjs/);
  check.command = ["sh", "scripts/verify.sh"];
  bad(fallback, /recursive/i);
  check.command = ["node", "effects.mjs"];
  check.file = "../outside.mjs";
  bad(fallback, /file/);
});

test("a shared public test API changes independently of checks on every stack", t => {
  const { cwd, ok, bad, run } = lab(t);
  for (const [stack, ext] of [["go", "go"], ["python", "py"], ["typescript", "mjs"], ["javascript", "mjs"]]) {
    const input = service("function check() {}", stack);
    input.testApi = "FIRST";
    const a = ok(input);
    const file = ".gmstack/contracts/project_api." + ext;
    assert.equal(a.design.testApi, file);
    assert.equal(a.files[file], "FIRST\n");
    const b = ok({ ...input, testApi: "SECOND" });
    assert.deepEqual(Object.keys(a.files).filter(f => a.files[f] !== b.files[f]), [file]);
    if (stack === "go") assert.ok(a.files["scripts/architecture.sh"].includes(file));
  }
  bad({ ...spec, testApi: "unused" }, /testApi/);
  bad({ ...service("code"), testApi: "" }, /testApi/);
  const input = service("import {read} from './project_api.mjs';\nfunction check(e) { e(read() === 9, 'value changed'); }");
  input.testApi = "export {read} from '../../first.mjs';";
  ok(input, "--out", "one");
  const second = { ...input, testApi: "export {get as read} from '../../other.mjs';" };
  ok(second, "--out", "two");
  for (const [dir, path, code] of [["one", "first", "export const read = () => 9;"], ["two", "other", "export function get() { return 3*3 }"]]) {
    writeFileSync(join(cwd, dir, path + ".mjs"), code);
    const r = spawnSync("sh", ["scripts/architecture.sh"], { cwd: join(cwd, dir), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  }
  assert.deepEqual(JSON.parse(run(second, "--check", "one").stdout).changed, [".gmstack/contracts/project_api.mjs"]);
});

test("an explicit Go formatting step uses stdin only and checks the same formatted files for drift", t => {
  const { cwd, ok, run, bad } = lab(t);
  // The test suite itself needs only Node. Exercise the formatter protocol with a local stand-in.
  const src = "package main\nfunc check(e func(bool,string)){e(true,red())}";
  const input = { ...service(src, "go"), testApi: 'package main\nfunc red() string {return "yes"}' };
  const fixture = join(cwd, "gofmt");
  writeFileSync(fixture, "#!/bin/sh\ntest \"$#\" -eq 0 || exit 2\necho '// formatted'\ncat\n", { mode: 0o755 });
  const before = process.env.PATH;
  process.env.PATH = cwd + ":" + before;
  t.after(() => { process.env.PATH = before; });
  const name = ".gmstack/contracts/apply.duplicateDelivery.go";
  assert.equal(ok(input).files[name], src + "\n");
  const plan = ok(input, "--gofmt", "--out", "ready");
  assert.equal(plan.files[name], "// formatted\n" + src + "\n");
  assert.match(plan.files[plan.design.testApi], /^\/\/ formatted/);
  assert.deepEqual(ok(input, "--gofmt", "--check", "ready"), { missing: [], changed: [] });
  assert.equal(run(service("code"), "--gofmt").status, 2);
  writeFileSync(fixture, "#!/bin/sh\necho 'invalid source' >&2\nexit 2\n");
  const failure = run(input, "--gofmt", "--out", "invalid");
  assert.equal(failure.status, 2);
  assert.match(failure.stderr, /invalid source/);
  assert.ok(!existsSync(join(cwd, "invalid")));
  bad(service("x".repeat(1024 * 1024)), /1 MiB/);
});

test("Python contracts cannot import the installed namesake in place of a missing local package", t => {
  const { cwd, ok, bad } = lab(t);
  const input = service("def check(expect):\n    expect(True, 'ok')", "python");
  input.source = "src/calendar";
  const [first] = input.decisions;
  first.name = "calendar";
  first.custom = { type: "check", ...first.checks.duplicateDelivery };
  delete first.checks;
  const plan = ok(input, "--out", "local");
  assert.ok(!Object.hasOwn(plan.files, ".gmstack/contracts/calendar.py"));
  assert.match(plan.design.decisions[0].rules[0].file, /calendar\.py$/);
  // Even a successful installed tool must not run if the project is absent.
  writeFileSync(join(cwd, "python"), "#!/bin/sh\ntouch invoked\necho 'gmstack contract complete'\n", { mode: 0o755 });
  const r = spawnSync("sh", ["scripts/architecture.sh"], {
    cwd: join(cwd, "local"), encoding: "utf8", env: { ...process.env, PATH: cwd + ":" + process.env.PATH },
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Missing local package: src\/calendar/);
  assert.ok(!existsSync(join(cwd, "local/invoked")));
  bad({ ...input, testApi: "import project_api", source: "src/project_api" }, /project_api/);
});

test("default test discovery needs a passing case and preserves native failures", t => {
  const { cwd, ok } = lab(t);
  const go = ok(spec, "--out", "go");
  const js = ok(service("function check(e){ e(true, 'example'); }"), "--out", "js");
  const invoke = (dir, args, env = {}) => {
    const config = { ...process.env, ...env };
    delete config.NODE_TEST_CONTEXT;
    return spawnSync(args[0], args.slice(1), { cwd: join(cwd, dir), env: config, timeout: 10000, encoding: "utf8" });
  };
  const empty = invoke("js", js.commands.test);
  assert.equal(empty.status, 1, empty.stdout + empty.stderr);
  assert.match(empty.stderr, /No passing tests/);
  const suite = join(cwd, "js", "sample.test.mjs");
  writeFileSync(suite, "import test from 'node:test'; test('discovery', {skip: true}, () => {});");
  assert.equal(invoke("js", js.commands.test).status, 1);
  writeFileSync(suite, "import test from 'node:test'; test('first', () => {});");
  assert.equal(invoke("js", js.commands.test).status, 0);
  writeFileSync(suite, "import test from 'node:test'; test('first', () => {}); test('second', () => { throw Error('fault'); });");
  const failed = invoke("js", js.commands.test);
  assert.notEqual(failed.status, 0);
  assert.match(failed.stdout + failed.stderr, /fault/);
  const stub = join(cwd, "js", "go");
  writeFileSync(stub, "#!/bin/sh\nprintf '%s\\n' \"$SAMPLE\"\nexit \"$RESULT\"\n", { mode: 0o755 });
  const run = (sample, code = 0) => invoke("go", go.commands.test,
    { PATH: join(cwd, "js") + ":" + process.env.PATH, SAMPLE: sample, RESULT: String(code) });
  assert.deepEqual(go.commands.test, ["sh", ".gmstack/require-tests.sh", "go", "test", "-json", "./..."]);
  assert.ok(go.files["scripts/verify.sh"].includes(".gmstack/require-tests.sh"));
  const overrides = ok({ ...spec, commands: { test: ["tools/check", "test"] } });
  assert.deepEqual(overrides.commands.test, ["tools/check", "test"]);
  assert.ok(!overrides.files[".gmstack/require-tests.sh"]);
  assert.equal(run("? example [no test files]").status, 1);
  assert.equal(run("--- SKIP: TestOne (0.01s)").status, 1);
  const passed = '{"Action":"pass","Package":"example","Test":"TestOne","Elapsed":0}';
  assert.equal(run(passed + '\n{"Action":"pass","Package":"example"}').status, 0);
  assert.equal(run('{"Action":"pass","Package":"example"}').status, 1);
  const message = JSON.stringify({ Action: "output", Test: "TestOne", Output: "--- PASS: TestOne (0.01s)\n" + passed });
  assert.equal(run(message + '\n{"Action":"skip","Test":"TestOne"}').status, 1);
  assert.equal(run(passed, 7).status, 7);
  assert.equal(run("--- PASS: TestOne (0.01s)\nFAIL", 7).status, 7);
});

test("published entry points and example JSON work before a repository exists", t => {
  const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
  const { ok } = lab(t);
  const guide = read("skills/init/SKILL.md").split("## Step 2")[0];
  assert.match(guide, /design\.md.*--design/);
  assert.match(guide, /bindings\.md/);
  assert.match(read("skills/gm/playbooks/init.md").split("3. Run")[0], /--design/);
  const minimal = read("README.md").match(/--design <<'JSON'\n([^]*?)\nJSON/)[1];
  assert.equal(ok(JSON.parse(minimal)).rules[0].id, "lookup-cqrs");
  const example = name => ok(JSON.parse(read("skills/init/references/" + name + ".md").match(/~~~json\n([^]*?)\n~~~/)[1]));
  const plan = example("design");
  assert.deepEqual(plan.selection.matches.map(m => m.template), ["strategy", "domain-isolation", "layers"]);
  assert.ok(plan.files[".gmstack/contracts/fees.strategyInjection.mjs"]);
  const shared = example("bindings");
  assert.equal(shared.design.testApi, ".gmstack/contracts/project_api.py");
  assert.equal(shared.policies[0].id, "sign");
});

test("a skipped Node test logging a positive count cannot substitute for the final TAP summary", t => {
  const { cwd, ok } = lab(t);
  const plan = ok(service("function check(e){e(true, 'ok')}"), "--out", "root");
  const dir = join(cwd, "root");
  writeFileSync(join(dir, "noise.test.mjs"), "import test from 'node:test'; console.log('pass 1'); test('inactive',{skip:true},()=>{});");
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const [exe, ...args] = plan.commands.test;
  const result = spawnSync(exe, args, { cwd: dir, env, encoding: "utf8" });
  assert.match(result.stdout, /# pass 1[^]*# pass 0/);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /No passing tests/);
});

test("program output without a newline is legal and a late async failure is visible", t => {
  const { cwd, ok } = lab(t);
  function exercise(name, code) {
    ok(service(code), "--out", name);
    return spawnSync("sh", ["scripts/architecture.sh"], { cwd: join(cwd, name), encoding: "utf8", timeout: 5000 });
  }
  const value = exercise("unframed", "function check(e) { process.stdout.write('value'); e(true,'ok'); }");
  assert.equal(value.status, 0, value.stderr);
  assert.match(value.stdout, /value\ngmstack contract complete/);
  const late = exercise("late", "function check(e) { e(true,'early'); setTimeout(() => e(false,'late failure'),10); }");
  assert.equal(late.status, 1, late.stderr);
  assert.match(late.stderr, /late failure/);
  const waited = exercise("waited", "async function check(e) { await new Promise(r=>setTimeout(r,10)); e(true,'done'); }");
  assert.equal(waited.status, 0, waited.stderr);
});

test("a generated Python check lists its own interpreter even with tool-specific test and build overrides", t => {
  const { ok } = lab(t);
  const data = service("def check(e):\n    e(True, 'ok')", "python");
  data.commands = { test: ["pytest"], build: ["uv", "build"] };
  const plan = ok(data);
  for (const name of ["python", "pytest", "uv"]) assert.ok(plan.tools.includes(name), name);
});

test("completion is separate from shutdown output and failures scheduled at beforeExit still count", t => {
  const { cwd, ok } = lab(t);
  function exercise(name, code) {
    ok(service(code), "--out", name);
    return spawnSync("sh", ["scripts/architecture.sh"], { cwd: join(cwd, name), encoding: "utf8", timeout: 5000 });
  }
  const cleanup = exercise("cleanup",
    "function check(e) { e(true,'ok'); process.once('beforeExit', () => process.once('exit', () => console.log('clean shutdown'))); }");
  assert.equal(cleanup.status, 0, cleanup.stderr);
  assert.match(cleanup.stdout, /clean shutdown/);
  const late = exercise("shutdown",
    "function check(e) { e(true,'ok'); process.once('beforeExit', () => setImmediate(() => e(false, 'last assertion'))); }");
  assert.equal(late.status, 1, late.stderr);
  assert.match(late.stderr, /last assertion/);
  const spoof = exercise("text",
    "function check(e) { console.log('progress\\ngmstack contract complete'); process.exit(0); }");
  assert.equal(spoof.status, 1);
  assert.match(spoof.stderr, /Missing contract completion/);
});

test("a shared log retains complete Go event lines before the no-tests diagnostic", t => {
  const { cwd, ok } = lab(t);
  ok(spec, "--out", "root");
  const lines = Array.from({ length: 120 }, (_, i) => JSON.stringify({ Action: "skip", Package: "sample/" + i }));
  writeFileSync(join(cwd, "go"), "#!/bin/sh\nprintf '%s\\n' \"$EVENTS\"\n", { mode: 0o755 });
  const dir = join(cwd, "root");
  const result = spawnSync("sh", ["-c", "sh .gmstack/require-tests.sh go test -json ./... >>events 2>&1"], {
    cwd: dir, encoding: "utf8", env: { ...process.env, PATH: cwd + ":" + process.env.PATH, EVENTS: lines.join("\n") },
  });
  assert.equal(result.status, 1);
  const log = readFileSync(join(dir, "events"), "utf8").split("\n").filter(Boolean);
  assert.match(log.pop(), /^No passing tests/);
  assert.deepEqual(log, lines);
});
