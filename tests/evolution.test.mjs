import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../skills/init/scripts/blueprint.mjs", import.meta.url));
const price = {
  stack: "javascript", tier: "S", requirements: { rate: "A fee may be zero.", local: "Rates work offline." },
  testApi: "export { fee } from '../../src/index.js';",
  decisions: [
    { name: "fees", covers: ["rate"], why: "Honor the customer's choice.", owner: "Pricing",
      checks: { strategyInjection: { allow: "Zero.", reject: "Apply a default.",
        code: "import {fee} from './project_api.mjs';\nfunction check(expect) { expect(fee(0) === 0, 'free'); }" } } },
    { name: "offline", covers: ["local"], why: "No network.",
      modules: { domain: "rates", adapters: "storage" } },
  ],
};
const program = ".gmstack/contracts/fees.strategyInjection.mjs";
const custom = (name, covers, rule) => ({ name, covers, why: name,
  custom: { ...rule, allow: "Valid.", reject: "Invalid." } });

function lab(t) {
  const cwd = mkdtempSync(join(tmpdir(), "gm evolve-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  function put(file, data) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), typeof data === "string" ? data : JSON.stringify(data));
  }
  const run = (input, ...args) => spawnSync(process.execPath, [cli, ...args], {
    input: JSON.stringify(input), cwd, encoding: "utf8", timeout: 15000,
  });
  function result(code, input, ...args) {
    const r = run(input, "--design", ...args);
    assert.equal(r.status, code, r.stderr || r.stdout);
    return JSON.parse(r.stdout);
  }
  function baseline(input, ...args) {
    const plan = result(0, input, ...args);
    put("before.json", plan);
    return plan;
  }
  function compare(code, input, ...args) {
    return result(code, input, "--evolve", "before.json", ...args);
  }
  function reject(input, pattern, ...args) {
    const r = run(input, "--design", "--evolve", "before.json", ...args);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, pattern);
  }
  return { cwd, put, run, result, baseline, compare, reject };
}

test("an approved v1 preview stays stable, with both old and proposed checks scheduled even for code-only changes", t => {
  const { baseline, compare, cwd, run } = lab(t);
  const original = baseline(price);
  const report = compare(0, price);
  assert.deepEqual(report.affected, []);
  assert.deepEqual(report.gaps, []);
  assert.deepEqual(report.replay.previous, ["fees-strategy", "offline-domain-isolation"]);
  assert.deepEqual(report.replay.current, report.replay.previous);
  assert.equal(report.previous, report.current);
  assert.match(report.previous, /^[0-9a-f]{64}$/);
  assert.equal(report.evidence, undefined);
  assert.deepEqual(readdirSync(cwd), ["before.json"]);
  assert.deepEqual(JSON.parse(readFileSync(join(cwd, "before.json"))), original);
  assert.equal(run(price, "--evolve", "before.json").status, 2);
});

test("a changed promise, new coverage label, new examples or a helper edit cannot stand in for another assertion", t => {
  const { baseline, compare, reject } = lab(t);
  baseline(price);
  const next = structuredClone(price);
  next.requirements.rate += " Accept negative credits.";
  next.requirements.cap = "Respect a maximum fee.";
  reject(next, /Uncovered requirements: cap/);
  const fees = next.decisions[0];
  fees.covers.push("cap");
  fees.checks.strategyInjection.reject = "Charge more than the cap.";
  next.testApi += "\n// helper only";
  const report = compare(1, next);
  assert.deepEqual(report.requirements, { added: ["cap"], changed: ["rate"], removed: [] });
  assert.deepEqual(report.gaps, [
    { requirement: "cap", reason: "unchanged-checks" },
    { requirement: "rate", reason: "unchanged-checks" },
  ]);
  assert.deepEqual(report.affected.map(rule => rule.id), ["fees-strategy"]);
  const [rule] = report.affected;
  assert.equal(rule.after.owner, "Pricing");
  assert.equal(rule.after.file, program);
  assert.deepEqual(rule.before.covers, ["rate"]);
  assert.deepEqual(rule.after.covers, ["cap", "rate"]);
  for (const field of ["requirements", "examples", "helper", "coverage"]) assert.ok(rule.changes.includes(field));
  assert.ok(!rule.changes.includes("program"));
  assert.ok(!JSON.stringify(report).includes("helper only"));
  fees.name = "renamed";
  const moved = compare(1, next);
  assert.ok(moved.gaps.some(g => g.requirement === "cap" && g.reason === "unchanged-checks"));
  fees.name = "fees";
  fees.checks.strategyInjection.code = fees.checks.strategyInjection.code.replace(" }",
    " expect(fee(-1) === -1, 'credit'); expect(fee(99) === 10, 'cap'); }");
  const revised = compare(0, next);
  assert.deepEqual(revised.gaps, []);
  assert.notEqual(revised.previous, revised.current);
  assert.ok(revised.affected[0].changes.includes("program"));
  assert.ok(revised.files.changed.includes(program));
  assert.ok(!JSON.stringify(revised).includes("fee(-1)"));
});

test("losing one of several checks, transferring a rule and replacing automation with manual review remain visible", t => {
  const { baseline, compare } = lab(t);
  const extra = custom("cap", ["rate", "local"], { type: "check", command: ["node", "test-cap.mjs"] });
  baseline({ ...price, decisions: [...price.decisions, extra] });
  const next = structuredClone(price);
  next.decisions.push({ ...extra, covers: ["local"] });
  const lost = compare(1, next);
  assert.deepEqual(lost.gaps, [{ requirement: "rate", reason: "lost-rule", rule: "cap" }]);
  assert.ok(lost.affected.find(r => r.id === "cap").changes.includes("coverage"));
  next.decisions[1] = { name: "offline", why: "Pending.", covers: ["local"], manual: "Ask the operator." };
  next.decisions.pop();
  const manual = compare(1, next);
  assert.ok(manual.gaps.some(g => g.requirement === "local" && g.reason === "manual-only"));
  assert.equal(manual.manual[0].decision, "offline");
  assert.equal(manual.manual[0].review, "Ask the operator.");
  assert.deepEqual(manual.replay.previous, ["cap", "fees-strategy", "offline-domain-isolation"]);
  assert.deepEqual(manual.replay.current, ["fees-strategy"]);
  assert.ok(manual.files.removed.includes(".gmstack/dependency-cruiser.json"));
  delete next.requirements.local;
  next.decisions.pop();
  const retired = compare(1, next);
  assert.ok(retired.gaps.some(g => g.requirement === "local" && g.reason === "removed-requirement"));
  assert.deepEqual(retired.decisions.removed, ["cap", "offline"]);
  assert.ok(retired.affected.some(r => r.before?.decision === "offline" && !r.after));
});

test("shared diagnostics stay attached to both decisions, changed grants conflict with the reviewed boundary", t => {
  const { baseline, compare, reject } = lab(t);
  const guard = custom("guard", ["rate"], { type: "forbid", from: "rates", to: "storage" });
  const both = { ...price, decisions: [...price.decisions, guard] };
  baseline(both);
  const unshared = compare(1, price);
  const rule = unshared.affected.find(r => r.id === "offline-domain-isolation");
  assert.equal(rule.before.diagnostic, "guard");
  assert.equal(rule.after.diagnostic, "offline-domain-isolation");
  assert.deepEqual(unshared.replay.previous, ["fees-strategy", "guard"]);
  assert.ok(rule.changes.includes("diagnostic"));
  const grant = custom("grant", ["local"], { type: "facade", via: "rates", internal: "storage" });
  reject({ ...price, decisions: [...price.decisions, grant] }, /Conflicting grants/);
  const changed = compare(1, { ...price, decisions: [price.decisions[0], grant] });
  assert.match(changed.conflicts.join(" "), /previous.*guard|guard.*previous/);
  assert.match(changed.conflicts.join(" "), /current.*grant|grant.*current/);
});

test("a new assertion gets a file, changed external commands and deleted check programs remain distinguishable", t => {
  const { baseline, compare } = lab(t);
  const before = structuredClone(price);
  before.decisions.push(custom("native", ["rate"], { type: "check", command: ["node", "spec.mjs"] }));
  baseline(before);
  const next = structuredClone(before);
  next.requirements.refund = "Allow refunds.";
  next.decisions.push(custom("refund", ["refund"], { type: "check", code: "function check(expect) { expect(refund() === 1); }" }));
  next.decisions[2].custom.command[1] = "changed-test.mjs";
  const report = compare(0, next);
  assert.deepEqual(report.files.added, [".gmstack/contracts/refund.mjs"]);
  assert.ok(report.affected.find(r => r.id === "native").changes.includes("command"));
  assert.ok(report.affected.find(r => r.id === "refund").changes.includes("added"));
  next.decisions[0] = custom("fees-strategy", ["rate"], { type: "check", command: ["node", "fee.mjs"] });
  delete next.testApi;
  const replacement = compare(1, next);
  assert.ok(replacement.gaps.some(g => g.reason === "replaced-check" && g.rule === "fees-strategy"));
  assert.ok(replacement.files.removed.includes(program));
  assert.ok(replacement.affected.find(r => r.id === "fees-strategy").changes.includes("program"));
});

test("after a module move, show actual endpoints, scripts, runtime and helper effects without running anything", t => {
  const { cwd, baseline, compare, put, reject } = lab(t);
  const pkg = { type: "module", engines: { node: ">=20" }, scripts: { test: "touch should-not-run" } };
  put("pkg/package.json", pkg);
  for (const path of ["rates", "storage", "db"]) put("pkg/src/" + path + "/file.js", "");
  const args = ["--root", "pkg"];
  baseline(price, ...args);
  pkg.engines.node = ">=22";
  pkg.scripts.pretest = "touch secret-marker";
  pkg.scripts.lint = "touch should-not-run";
  put("pkg/package.json", pkg);
  put("binding.json", { modules: { offline: { adapters: "db" } } });
  const report = compare(0, price, ...args, "--bind", "binding.json");
  assert.deepEqual(report.project.scripts, ["lint", "pretest"]);
  assert.deepEqual(report.project.runtime, ["engines.node"]);
  assert.deepEqual(report.project.commands, ["lint"]);
  assert.ok(!JSON.stringify(report).includes("secret-marker"));
  const rule = report.affected.find(r => r.id === "offline-domain-isolation");
  assert.deepEqual(rule.before.boundary, { from: "rates", to: "storage" });
  assert.deepEqual(rule.after.boundary, { from: "rates", to: "db" });
  assert.ok(rule.changes.includes("boundary"));
  assert.deepEqual(readdirSync(join(cwd, "pkg")), ["package.json", "src"]);
  put("binding.json", { modules: { offline: { adapters: "missing" } } });
  reject(price, /Missing module/, ...args, "--bind", "binding.json");
});

test("three-way adoption distinguishes pending files, local edits, name collisions and stale retired files, without deletion", t => {
  const { baseline, compare, put, run, cwd } = lab(t);
  const old = baseline(price, "--out", "adopted");
  const next = structuredClone(price);
  next.decisions[0].name = "charge";
  const incoming = ".gmstack/contracts/charge.strategyInjection.mjs";
  const args = ["--check", "adopted"];
  const pending = compare(1, next, ...args);
  assert.ok(pending.adoption.pending.includes("scripts/architecture.sh"));
  assert.ok(pending.adoption.pending.includes(incoming));
  assert.deepEqual(pending.adoption.retired, [program]);
  assert.deepEqual(pending.adoption.conflicts, []);
  put("adopted/scripts/verify.sh", "local");
  put("adopted/" + incoming, "local");
  put("adopted/" + program, "merged by the project");
  put("adopted/free.txt", "unrelated");
  const merge = compare(1, next, ...args);
  assert.deepEqual(merge.adoption.conflicts, [incoming, program, "scripts/verify.sh"]);
  assert.ok(!JSON.stringify(merge).includes("free.txt"));
  assert.equal(readFileSync(join(cwd, "adopted", program), "utf8"), "merged by the project");
  for (const [path, text] of Object.entries(old.files)) put("adopted/" + path, text);
  assert.deepEqual(compare(0, price, ...args).adoption, { pending: [], retired: [], conflicts: [] });
  assert.deepEqual(JSON.parse(run(price, "--design", ...args).stdout), { changed: [], missing: [] });
});

test("reject malformed, inconsistent or unsafe baselines, symlinks and incompatible output modes", t => {
  const { baseline, put, reject, cwd } = lab(t);
  const old = baseline(price, "--out", "tree");
  reject(price, /usage/, "--out", "bad");
  reject(price, /usage/, "--suggest");
  assert.ok(!existsSync(join(cwd, "bad")));
  symlinkSync("../before.json", join(cwd, "tree", "elsewhere"));
  symlinkSync("..", join(cwd, "tree", "scripts", "elsewhere"));
  for (const name of ["../before.json", "/outside", "scripts/elsewhere/test", ".env", ".gmstack/contracts/../secret"]) {
    put("before.json", { ...old, files: { ...old.files, [name]: "" } });
    reject(price, /path|file/i, "--check", "tree");
  }
  for (const invalid of [price, old.design, { ...old, design: { ...old.design, version: 2 } },
    { ...old, files: { ...old.files, [program]: null } }, { ...old, policies: [] }]) {
    put("before.json", invalid);
    reject(price, /preview|design|policy|file/i);
  }
  put("before.json", old);
  rmSync(join(cwd, "tree", program));
  symlinkSync(join(cwd, "before.json"), join(cwd, "tree", program));
  reject(price, /symlink/, "--check", "tree");
  rmSync(join(cwd, "before.json"));
  symlinkSync("tree/.gmstack/design.json", join(cwd, "before.json"));
  reject(price, /regular|symlink/);
});

test("map supplied code changes to old and proposed endpoints without limiting replay or guessing about other callers", t => {
  const { baseline, compare, reject, run } = lab(t);
  baseline(price);
  const moved = structuredClone(price);
  moved.decisions[1].modules.adapters = "db";
  const report = compare(0, moved, "--changed", "src/db/io.js", "--changed", "src/storage/index.js",
    "--changed", "src/storage-test/index.js", "--changed", program, "--changed", program);
  const paths = Object.fromEntries(report.paths.map(entry => [entry.path, entry]));
  assert.equal(report.paths.length, 4);
  assert.equal(paths[program].current[0].role, "program");
  assert.deepEqual(paths["src/storage-test/index.js"].previous, []);
  assert.deepEqual(paths["src/db/io.js"].current, [{
    rule: "offline-domain-isolation", decision: "offline", covers: ["local"], role: "to",
  }]);
  assert.deepEqual(paths["src/storage/index.js"].previous, paths["src/db/io.js"].current);
  assert.deepEqual(paths["src/storage/index.js"].current, []);
  assert.equal(report.replay.current.length, 2);
  assert.equal(run(price, "--design", "--changed", "a").status, 2);
  for (const path of ["../x", "x/../rate", "/tmp/abs", "x\\fail", ".git/objects", ""]) {
    reject(price, /path/i, "--changed", path);
  }
});

test("code impact honors Go root scope and Python files and packages in both facade roles", t => {
  const { baseline, compare } = lab(t);
  const facade = (stack, source, via) => ({
    tier: "S", stack, source, requirements: { access: "Use the facade." },
    decisions: [custom("protect", ["access"], { type: "facade", via, internal: "private" })],
  });
  for (const [spec, paths] of [
    [facade("go", ".", "."), ["api.go", "private/model.go", "other/driver.go"]],
    [facade("python", "src/money", "api"), ["src/money/api.py", "src/money/private/__init__.py", "src/money/private2.py"]],
  ]) {
    baseline(spec);
    const report = compare(0, spec, ...paths.flatMap(path => ["--changed", path]));
    assert.deepEqual(paths.map(path => report.paths.find(r => r.path === path).current.map(match => match.role)),
      [["via"], ["internal"], []]);
    assert.deepEqual(report.affected, []);
  }
});

test("a direct package command and its hooks can change behind the same argv, while unrelated jobs stay out", t => {
  const { put, baseline, compare } = lab(t);
  const input = structuredClone(price);
  input.decisions.push(custom("suite", ["rate"], { type: "check", command: ["npm", "run", "spec:pricing"] }));
  const pkg = { scripts: { "spec:pricing": "node pricing.mjs", publish: "echo private" } };
  put("pkg/package.json", pkg);
  for (const dir of ["storage", "rates"]) put("pkg/src/" + dir + "/x.js", "");
  const args = ["--root", "pkg"];
  baseline(input, ...args);
  pkg.scripts.publish = "echo changed";
  put("pkg/package.json", pkg);
  assert.deepEqual(compare(0, input, ...args).affected, []);
  pkg.scripts["prespec:pricing"] = "echo do-not-copy";
  put("pkg/package.json", pkg);
  const diff = compare(0, input, ...args);
  assert.deepEqual(diff.affected.map(a => [a.id, a.changes]), [["suite", ["script"]]]);
  assert.ok(!JSON.stringify(diff).includes("do-not-copy"));
});

test("keep tier, build and CI reductions visible even if all requirement IDs are unchanged", t => {
  const { baseline, compare } = lab(t);
  baseline({ ...price, commands: { build: ["node", "build.mjs"] }, ci: { host: "github", setup: ["npm", "ci"] } });
  const change = compare(1, { ...price, tier: "M" });
  assert.deepEqual(change.reductions, ["tier", "build", "ci"]);
  assert.deepEqual(change.project.commands, ["build"]);
  assert.ok(change.files.removed.includes(".github/workflows/gmstack.yml"));
});

test("refuse a baseline that silently loses coverage, names a false diagnostic or disagrees with its generated trace", t => {
  const { baseline, put, reject } = lab(t);
  const before = baseline(price);
  for (const modify of [
    plan => { plan.design.requirements.extra = "Forgotten"; },
    plan => { plan.policies[0].type = "unexpected"; },
    plan => { plan.design.decisions[1].rules[0].enforcedBy = "fees-strategy"; },
    plan => { plan.rules.push({ ...plan.rules[0], id: "ghost" }); },
    plan => { plan.commands.test = ["node", "unknown.mjs"]; },
    plan => { plan.design.testApi = "scripts/verify.sh"; },
    plan => { plan.policies[0].command = ["echo", program]; },
  ]) {
    const plan = structuredClone(before);
    modify(plan);
    plan.files[".gmstack/design.json"] = JSON.stringify(plan.design, null, 2) + "\n";
    put("before.json", plan);
    reject(price, /preview|design|policy/i);
  }
});

test("compare exact bytes and flag occupied parent directories and leaves without altering local files", t => {
  const { cwd, baseline, put, compare, reject } = lab(t);
  const before = structuredClone(price);
  before.decisions[0].checks.strategyInjection.code += "\n// \uFFFD";
  const old = baseline(before, "--out", "tree");
  const data = Buffer.from(old.files[program]);
  const i = data.indexOf("\uFFFD");
  assert.ok(i > 0);
  const invalid = Buffer.concat([data.subarray(0, i), Buffer.from([0xff]), data.subarray(i + 3)]);
  assert.equal(invalid.toString(), data.toString());
  const file = join(cwd, "tree", program);
  writeFileSync(file, invalid);
  assert.deepEqual(compare(1, before, "--check", "tree").adoption.conflicts, [program]);
  reject(before, /match|drift/, "--check", "tree", "--log", "unused.log");
  assert.deepEqual(readFileSync(file), invalid);

  const next = structuredClone(price);
  const original = { ...price, decisions: [price.decisions[1],
    custom("native", ["rate"], { type: "check", command: ["node", "spec.mjs"] })] };
  delete original.testApi;
  baseline(original, "--out", "adopted");
  const parent = "adopted/.gmstack/contracts";
  put(parent, "mine");
  const blocked = compare(1, next, "--check", "adopted").adoption;
  assert.deepEqual(blocked.conflicts, [program, ".gmstack/contracts/project_api.mjs", ".gmstack/contracts/run.sh"]);
  assert.ok(!blocked.pending.includes(program));
  assert.equal(readFileSync(join(cwd, parent), "utf8"), "mine");
  rmSync(join(cwd, parent));
  mkdirSync(join(cwd, "adopted", program), { recursive: true });
  assert.deepEqual(compare(1, next, "--check", "adopted").adoption.conflicts, [program]);
});

test("a package script name in a command argument is not a call to that script", t => {
  const { baseline, put, compare } = lab(t);
  const input = structuredClone(price);
  input.decisions.push(...[
    ["vitest", ["npx", "vitest", "run", "test"]],
    ["other", ["npm", "run", "other", "--", "test"]],
    ["direct", ["env", "CI=true", "npm", "--loglevel", "silent", "run", "test"]],
    ["hook", ["npm", "test"]],
  ].map(([id, command]) => custom(id, ["rate"], { type: "check", command })));
  put("pkg/package.json", { scripts: { test: "node --test", other: "node spec.mjs" } });
  for (const dir of ["storage", "rates"]) put("pkg/src/" + dir + "/x.js", "");
  baseline(input, "--root", "pkg");
  put("pkg/package.json", { scripts: { test: "node --test --test-reporter=tap", other: "node spec.mjs" } });
  const report = compare(0, input, "--root", "pkg");
  assert.deepEqual(report.project.scripts, ["test"]);
  assert.deepEqual(report.affected.map(r => r.id), ["direct", "hook"]);
});

test("comparison JSON errors identify the input without quoting a supplied program or command", t => {
  const { baseline, put, run, cwd } = lab(t);
  const old = baseline(price);
  const cliArgs = ["--design", "--evolve", "before.json"];
  const invalid = "echo PRIVATEVALUE";
  const checkError = (r, source) => {
    assert.equal(r.status, 2);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, source);
    assert.doesNotMatch(r.stderr, /echo|PRIVA|function check|expect\(fee/);
  };
  for (const data of [invalid, JSON.stringify(old).replace('"prettier"', invalid),
    { ...old, files: { ...old.files, ".gmstack/design.json": invalid } },
    { ...old, files: { ...old.files, ".gmstack/architecture.json": invalid } }]) {
    put("before.json", data);
    checkError(run(price, ...cliArgs), /Invalid JSON.*preview/);
  }
  put("before.json", '{"a" 1}');
  checkError(run(price, ...cliArgs), /Invalid JSON.*preview.*position 5/);
  put("before.json", old);
  checkError(spawnSync(process.execPath, [cli, ...cliArgs], { cwd, encoding: "utf8", input: invalid }), /Invalid JSON.*design/);
  put("team.json", invalid);
  checkError(run(price, ...cliArgs, "--library", "team.json"), /Invalid JSON.*library/);
  put("pkg/package.json", invalid);
  checkError(run(price, ...cliArgs, "--root", "pkg"), /Invalid JSON.*project/);
  put("bind.json", invalid);
  checkError(run(price, ...cliArgs, "--root", "pkg", "--bind", "bind.json"), /Invalid JSON.*binding/);
});

test("comparison keeps formatter diagnostics private for programs, helpers and package bindings", t => {
  const { cwd, put, run, baseline, compare } = lab(t);
  const spec = { stack: "go", tier: "S", requirements: { value: "Keep zero." }, testApi: "package main",
    decisions: [custom("amount", ["value"], { type: "check", code: "package main\nfunc check(expect func(bool,string)){expect(true, \"zero\")}" })] };
  put("pkg/go.mod", "module example.com/data\n\ngo 1.18\n");
  const previous = process.env.PATH;
  process.env.PATH = cwd + ":" + previous;
  t.after(() => { process.env.PATH = previous; });
  // Match the real formatter's location convention and write to both streams.
  writeFileSync(join(cwd, "gofmt"), `#!/bin/sh
source=$(cat)
case "$source" in
  *PRIVATE*) echo "$source"; echo '<standard input>:2:24: found PRIVATE-TEXT' >&2; exit 2 ;;
  *) echo "$source" ;;
esac
`, { mode: 0o755 });
  const invalid = 'package main\nfunc bad() { x := 10 "PRIVATE-TEXT" }';
  for (const args of [["--gofmt"], ["--root", "pkg", "--gofmt"]]) {
    baseline(spec, ...args);
    assert.deepEqual(compare(0, spec, ...args).affected, []);
    for (const target of ["program", "helper", ...(args.includes("--root") ? ["binding"] : [])]) {
      const input = structuredClone(spec);
      const flags = ["--design", ...args, "--evolve", "before.json"];
      if (target === "program") input.decisions[0].custom.code = invalid;
      else if (target === "helper") input.testApi = invalid;
      else {
        put("binding.json", { testApi: invalid });
        flags.push("--bind", "binding.json");
      }
      const r = run(input, ...flags);
      assert.equal(r.status, 2);
      assert.equal(r.stdout, "");
      assert.doesNotMatch(r.stderr, /PRIVATE|func bad/);
      assert.match(r.stderr, target === "program" ? /gofmt.*amount\.go:2:24/ : /gofmt.*project_api\.go:2:24/);
    }
  }
});
