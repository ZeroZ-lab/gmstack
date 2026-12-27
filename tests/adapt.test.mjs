import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { design } from "../skills/init/scripts/design.mjs";

const cli = fileURLToPath(new URL("../skills/init/scripts/blueprint.mjs", import.meta.url));
function lab(t) {
  const cwd = mkdtempSync(join(tmpdir(), "gm adapt-"));
  const root = join(cwd, "pkg");
  mkdirSync(root);
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  function put(file, data = "") {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof data === "string" ? data : JSON.stringify(data));
  }
  function run(input, ...args) {
    return spawnSync(process.execPath, [cli, "--design", "--root", root, ...args], {
      cwd, encoding: "utf8", input: JSON.stringify(input), timeout: 15000,
    });
  }
  function ok(input, ...args) {
    const r = run(input, ...args);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  }
  function bad(input, match, ...args) {
    const r = run(input, ...args, "--out", "rejected");
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, match);
    assert.ok(!existsSync(join(cwd, "rejected")));
  }
  return { cwd, root, put, run, ok, bad };
}

const lookup = {
  stack: "go", tier: "S", requirements: { portable: "Reads ship without writes." },
  decisions: [{ name: "reads", why: "Keep the read-only distribution small.", covers: ["portable"],
    modules: { queries: "lookup", commands: "edit" } }],
};

const js = {
  stack: "javascript", tier: "S", source: "src", tooling: { test: "jest" },
  requirements: { sign: "Keep the sign of a negative value.", policy: "Review rounding." },
  testApi: "export {convert as scale} from '../../src/index.js';",
  decisions: [
    { name: "scale", why: "Preserve credit.", covers: ["sign"], custom: {
      type: "check", allow: "Preserve sign.", reject: "Lose sign.",
      code: "import {scale} from './project_api.mjs';\nfunction check(expect) { expect(scale(-8) < 0, 'lost sign'); }",
    } },
    { name: "policy", why: "Currency-specific.", covers: ["policy"], manual: "Confirm rounding with accounting." },
  ],
};

test("bind a design to a single-file package without running code or rewriting the behavioral check", t => {
  const { cwd, root, put, ok, run, bad } = lab(t);
  put("package.json", {
    type: "module", exports: "./index.js", engines: { node: ">=20" }, packageManager: "pnpm@9.1.0",
    scripts: { lint: "touch should-not-run", test: "node --test", arch: "touch did-run", verify: "sh scripts/verify.sh" },
  });
  put("index.js", "throw Error('must not load');");
  put(".nvmrc", "22\n");
  put("scripts/verify.sh", "keep me");
  put(".gmstack/contracts/project_api.mjs", "keep this too");
  const draft = ok(js, "--suggest");
  assert.equal(draft.files, undefined);
  assert.equal(draft.bindings.source, "index.js");
  assert.deepEqual(draft.unresolved, []);
  assert.equal(draft.entry, "../../index.js");
  assert.equal(draft.runtime["engines.node"], ">=20");
  assert.equal(draft.runtime[".nvmrc"], "22");
  assert.deepEqual(readdirSync(cwd), ["pkg"]);
  const helper = "export {doScale as scale} from '{{entry}}';";
  put("../binding.json", { testApi: helper });
  const args = ["--bind", "binding.json"];
  const plan = ok(js, ...args, "--out", "preview");
  assert.equal(plan.files[".gmstack/design.json"], design(js).files[".gmstack/design.json"]);
  const check = plan.design.decisions[0].rules[0].file;
  assert.equal(plan.files[check], design(js).files[check]);
  assert.equal(plan.files[plan.design.testApi], "export {doScale as scale} from '../../index.js';\n");
  assert.deepEqual(plan.commands.lint, ["pnpm", "run", "lint"]);
  assert.deepEqual(plan.commands.test, ["pnpm", "run", "test"]);
  assert.match(plan.files["scripts/dependency-graph.sh"], /pnpm run arch/);
  assert.ok(plan.conflicts.includes("scripts/verify.sh"));
  assert.ok(plan.conflicts.includes(plan.design.testApi));
  assert.ok(plan.review.some(m => m.includes("rounding")));
  assert.equal(readFileSync(join(root, "scripts/verify.sh"), "utf8"), "keep me");
  for (const dir of [root, cwd]) for (const f of ["did-run", "should-not-run"]) assert.ok(!existsSync(join(dir, f)));
  assert.deepEqual(ok(js, ...args, "--check", "preview"), { changed: [], missing: [] });
  put(".nvmrc", "24\n");
  const drift = run(js, ...args, "--check", "preview");
  assert.equal(drift.status, 1);
  assert.deepEqual(JSON.parse(drift.stdout).changed, [".gmstack/bindings.json"]);
  assert.equal(run(js, "--out", "pkg/subdirectory").status, 2);
  assert.ok(!existsSync(join(root, "subdirectory")));
  bad(js, /symlink|regular/, "--bind", "pkg");
});

test("read-only role suggestions reuse discovery but only the design can select rules", t => {
  const { put, ok, bad } = lab(t);
  put("go.mod", "module example.org/orders\n\ngo 1.23.0\ntoolchain go1.24.1\n");
  for (const name of ["app/query", "app/command", "domain", "adapters"]) put(name + "/file.go", "package x");
  const draft = ok(lookup, "--suggest");
  assert.deepEqual(draft.bindings.modules, { reads: { queries: "app/query", commands: "app/command" } });
  assert.equal(draft.entry, "example.org/orders");
  assert.equal(draft.runtime.go, "1.23.0");
  assert.equal(draft.runtime.toolchain, "go1.24.1");
  const plan = ok(lookup);
  assert.deepEqual(plan.rules, [{ from: "app/query", to: "app/command", type: "forbid", id: "reads-cqrs" }]);
  assert.deepEqual(plan.commands.test, ["sh", ".gmstack/require-tests.sh", "go", "test", "-json", "./..."]);
  assert.equal(plan.files[".gmstack/design.json"], design(lookup).files[".gmstack/design.json"]);
  put("queries/file.go");
  const gap = ok(lookup, "--suggest").unresolved[0];
  assert.equal(gap.scope, "reads");
  assert.equal(gap.role, "queries");
  assert.deepEqual(gap.candidates.sort(), ["app/query", "queries"]);
  bad(lookup, /reads.*queries/);
  put("../choices.json", draft.bindings);
  assert.deepEqual(ok(lookup, "--bind", "choices.json").rules, plan.rules);
  put("../choices.json", { modules: { reads: { queries: "gone" } } });
  bad(lookup, /gone/, "--bind", "choices.json");
});

test("Python binds the source before rendering PYTHONPATH, local guard and API helper", t => {
  const { put, ok, bad } = lab(t);
  put("pyproject.toml", '[project]\nrequires-python = ">=3.10"\n[tool.pyright]\n');
  put("src/units/__init__.py", "raise ValueError('not executed')");
  put(".importlinter", "");
  const input = { ...js, stack: "python", source: "oldpkg", tooling: { typecheck: "mypy" },
    testApi: "from {{entry}} import convert as scale",
    decisions: [{ ...js.decisions[0], custom: { ...js.decisions[0].custom,
      code: "from project_api import scale\n\ndef check(expect):\n    expect(scale(-8) < 0, 'lost sign')" } }, js.decisions[1]] };
  const plan = ok(input);
  assert.equal(plan.project.source, "src/units");
  assert.deepEqual(plan.commands.typecheck, ["pyright", "src/units"]);
  assert.equal(plan.commands.build, null);
  assert.equal(plan.files[plan.design.testApi], "from units import convert as scale\n");
  assert.match(plan.files[".gmstack/contracts/run.sh"], /src\/units\/__init__\.py/);
  assert.match(plan.files["scripts/architecture.sh"], /PYTHONPATH=src/);
  assert.match(plan.files["scripts/dependency-graph.sh"], /--config .importlinter/);
  assert.equal(plan.adaptation.runtime["requires-python"], ">=3.10");
  put("other/__init__.py");
  const gap = ok(input, "--suggest").unresolved[0];
  assert.deepEqual(gap.candidates.sort(), ["other", "src/units"]);
  bad(input, /source/);
  put("../binding.json", { source: "src/units" });
  assert.equal(ok(input, "--bind", "binding.json").project.source, "src/units");
});

test("the binding cannot add obligations, change a test or select a different scope", t => {
  const { put, root, cwd, bad, run } = lab(t);
  put("package.json", { scripts: { test: "node --test" } });
  put("src/index.js");
  for (const [change, reason] of [
    [{ decisions: [] }, /decisions/], [{ requirements: {} }, /requirements/],
    [{ tier: "M" }, /tier/], [{ code: "ok" }, /code/], [{ modules: { scale: { from: "src" } } }, /scale|from/],
    [{ modules: { ghost: {} } }, /ghost/], [{ source: "../other" }, /relative/],
    [{ source: "missing" }, /missing/i], [{ testApi: "" }, /testApi/],
    [{ commands: { arch: ["true"] } }, /arch|commands/],
    [{ commands: { test: ["true"] } }, /test|commands/],
    [{ commands: { build: null } }, /build|commands/],
  ]) {
    put("../binding.json", change);
    bad(js, reason, "--bind", "binding.json");
  }
  symlinkSync("binding.json", join(cwd, "link"));
  bad(js, /regular|symlink/, "--bind", "link");
  symlinkSync("src", join(root, "elsewhere"));
  put("../binding.json", { source: "elsewhere" });
  bad(js, /symlink/, "--bind", "binding.json");
  assert.equal(run(js, "--suggest", "--out", "none").status, 2);
  assert.equal(run(js, "--suggest", "--check", "none").status, 2);
  assert.equal(run(js, "--suggest", "--gofmt").status, 2);
  put("package.json", { scripts: { lint: "eslint --fix src" } });
  bad(js, /rewriting/);
});

test("a resolved TypeScript binding detects changes to selected scripts and keeps the original tests executable", t => {
  const { root, put, run, ok, bad } = lab(t);
  const pkg = {
    name: "units", type: "module", exports: { ".": { types: "./build/index.d.ts", import: "./build/index.js" } },
    scripts: { test: "node --test", pretest: "prepare-local", build: "tsc", publish: "publish-data" },
  };
  put("package.json", pkg);
  put("source/index.ts", "export const convert = (n: number) => n;");
  put("tsconfig.json", "{}");
  put(".github/workflows/check.yml", "untrusted content");
  const input = { ...js, stack: "typescript", testApi: "export {convert as scale} from '{{entry}}';" };
  const draft = ok(input, "--suggest");
  assert.deepEqual(draft.commands.test, ["npm", "run", "test"]);
  assert.ok(draft.review.some(line => line.includes("build/index.js")));
  assert.ok(draft.projectFiles.includes(".github/workflows"));
  const plan = ok(input);
  assert.equal(plan.project.source, "source");
  assert.equal(plan.files[plan.design.testApi], "export {convert as scale} from '../../build/index.js';\n");
  assert.ok(!plan.files[".gmstack/bindings.json"].includes("prepare-local"));
  for (const [file, text] of Object.entries(plan.files)) put(file, text);
  const check = () => run(input, "--check", root);
  const arch = () => spawnSync("sh", ["scripts/architecture.sh"], { cwd: root, encoding: "utf8" });
  assert.equal(check().status, 0);
  assert.notEqual(arch().status, 0, "the missing build cannot satisfy a test");
  put("build/index.js", "export const convert = n => n * 2;");
  assert.equal(arch().status, 0);
  put("build/index.js", "export const convert = n => Math.abs(n);");
  const failure = arch();
  assert.equal(failure.status, 1);
  assert.match(failure.stderr, /Contract failed: lost sign/);
  put("build/index.js", "export const convert = n => n;");
  assert.equal(arch().status, 0);
  pkg.scripts.publish = "unrelated";
  put("package.json", pkg);
  assert.equal(check().status, 0);
  pkg.scripts.pretest = "different-hook";
  put("package.json", pkg);
  const result = check();
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).changed, [".gmstack/bindings.json"]);
  pkg.scripts.pretest = "sh scripts/verify.sh";
  put("package.json", pkg);
  put("../map", { commands: { test: ["npm", "run", "test"] } });
  bad(input, /recursive/i, "--bind", "map");
});

test("a missing custom boundary requires named bindings and cannot be turned into a check", t => {
  const { put, bad, ok } = lab(t);
  put("go.mod", "module example.org/team");
  put("jobs/fetch/f.go");
  put("jobs/mutate/m.go");
  const input = {
    ...lookup, decisions: [{ name: "offline", covers: ["portable"], why: "Portable reader.",
      custom: { type: "forbid", from: "reads", to: "writes", allow: "Read.", reject: "Mutate." } }],
  };
  const draft = ok(input, "--suggest");
  assert.deepEqual(draft.unresolved.map(m => m.role), ["from", "to"]);
  bad(input, /offline.from.*offline.to/);
  const actual = { from: "jobs/fetch", to: "jobs/mutate" };
  put("../mapping", { modules: { offline: actual } });
  const plan = ok(input, "--bind", "mapping");
  assert.deepEqual(plan.rules[0], { id: "offline", type: "forbid", ...actual });
  assert.deepEqual(plan.design.decisions[0].rules[0], { id: "offline", ...input.decisions[0].custom, ...actual });
  put("../mapping", { modules: { offline: { ...actual, type: "check" } } });
  bad(input, /type/, "--bind", "mapping");
  put("../mapping", { modules: { offline: { ...actual, to: "jobs" } } });
  bad(input, /Overlapping/, "--bind", "mapping");
});

test("automatic choices cannot silently merge separately named modules across decisions", t => {
  const { put, bad, ok } = lab(t);
  put("go.mod", "module example.org/finance");
  put("app/query/q.go");
  put("app/command/c.go");
  const second = { ...lookup.decisions[0], name: "other", modules: { queries: "lookup", commands: "billing" } };
  const input = { ...lookup, decisions: [...lookup.decisions, second] };
  const draft = ok(input, "--suggest");
  assert.deepEqual(draft.unresolved.map(m => m.scope), ["reads", "other"]);
  assert.equal(draft.bindings.modules.reads.commands, undefined);
  bad(input, /reads.commands.*other.commands/);
  const pin = { commands: "app/command" };
  put("../map", { modules: { reads: pin, other: pin } });
  const explicit = ok(input, "--bind", "map");
  assert.equal(explicit.rules.length, 1);
  assert.equal(explicit.design.decisions.length, 2);
  put("contexts/shop/accounts/file.go");
  const nested = { ...second, modules: { queries: "contexts/shop/missing", commands: "contexts/shop/accounts" } };
  const scoped = ok({ ...lookup, decisions: [nested] }, "--suggest");
  assert.equal(scoped.unresolved[0].role, "queries");
});

test("project hints explain native tooling gaps and reviewed commands only fill open slots", t => {
  const { put, ok, bad } = lab(t);
  put("pyproject.toml", '[project]\nname = "shipping"\n');
  put("src/shipping/__init__.py");
  put(".pre-commit-config.yaml", "untrusted");
  put(".flake8", "untrusted");
  put(".python-version", "3.12.9\n");
  const input = { stack: "python", tier: "S", requirements: js.requirements,
    testApi: "from {{entry}} import main as run",
    commands: { test: ["python", "-m", "unittest"] },
    decisions: [{ ...js.decisions[0], custom: { ...js.decisions[0].custom,
      code: "from project_api import run\n\ndef check(expect):\n    expect(run(-8) < 0, 'lost sign')" } }, js.decisions[1]],
  };
  const draft = ok(input, "--suggest");
  assert.ok(draft.projectFiles.includes(".pre-commit-config.yaml"));
  assert.ok(draft.projectFiles.includes(".flake8"));
  assert.equal(draft.runtime[".python-version"], "3.12.9");
  put("../map", { commands: { test: ["other"] } });
  bad(input, /design command/, "--bind", "map");
  const format = ["black", "--check", "src/shipping"];
  put("../map", { commands: { format } });
  const plan = ok(input, "--bind", "map");
  assert.deepEqual(plan.commands.format, format);
  assert.deepEqual(plan.commands.test, input.commands.test);
  put("../map", { commands: { format: ["sh", "scripts/verify.sh"] } });
  bad(input, /recursive/i, "--bind", "map");
});

test("unsafe or ambiguous entries cannot be injected into helper source", t => {
  const { put, ok, bad } = lab(t);
  put("src/index.js");
  const data = { ...js, testApi: "export {convert as scale} from '{{entry}}';" };
  for (const exports of ["./../outside.js", "./evil';run().js", { node: "./one.js", default: "./two.js" }, ["./first.js"]]) {
    put("package.json", { exports });
    const draft = ok(data, "--suggest");
    assert.equal(draft.entry, null);
    assert.equal(draft.unresolved[0].role, "testApi");
    bad(data, /testApi/);
  }
  put("../explicit", { testApi: js.testApi });
  assert.equal(ok(data, "--bind", "explicit").files[".gmstack/contracts/project_api.mjs"], js.testApi + "\n");
});

test("binding the default runner still requires a real passing test and never enables rewriting tools", t => {
  const { put, ok, bad } = lab(t);
  put("go.mod", "module example.org/cart");
  put("lookup/q.go", "package lookup");
  put("edit/e.go", "package edit");
  put("../map", { commands: { test: ["go", "test", "./..."] } });
  const go = ok(lookup, "--bind", "map");
  assert.deepEqual(go.commands.test, ["sh", ".gmstack/require-tests.sh", "go", "test", "-json", "./..."]);
  assert.ok(go.conflicts.length === 0);
  put("package.json", {});
  put("src/index.js");
  put("../map", { commands: { test: ["node", "--test"] } });
  const node = ok(js, "--bind", "map");
  assert.deepEqual(node.commands.test, ["sh", ".gmstack/require-tests.sh", "node", "--test", "--test-reporter=tap"]);
  for (const args of [["prettier", "--write", "src"], ["eslint", "src", "--fix"], ["gofmt", "-w", "."]]) {
    put("../map", { commands: { format: args } });
    bad(js, /read-only/, "--bind", "map");
    bad({ ...js, commands: { format: args } }, /read-only/);
  }
});

test("team aliases, custom facades, explicit pins and unresolved helpers retain the original scope", t => {
  const { put, ok, run, bad } = lab(t);
  put("go.mod", "module example.org/ledger");
  put("readside/q.go", "package readside");
  put("edits/w.go", "package edits");
  put("../team.json", { version: 1, aliases: { queries: ["readside"], commands: ["edits"] } });
  const args = ["--library", "team.json"];
  const plan = ok(lookup, ...args);
  assert.deepEqual(plan.rules, [{ id: "reads-cqrs", type: "forbid", from: "readside", to: "edits" }]);
  const named = { ...lookup, decisions: [{ name: "shelf", covers: ["portable"], why: "Require a public path.",
    custom: { type: "facade", via: "reader", internal: "engine", allow: "Read.", reject: "Direct import." } }] };
  put("../pin", { modules: { shelf: { via: "readside", internal: "edits" } } });
  const facade = ok(named, "--bind", "pin");
  assert.deepEqual(facade.rules, [{ id: "shelf", type: "facade", from: "readside", to: "edits" }]);
  put("../pin", { testApi: "package main" });
  bad(lookup, /testApi/, "--bind", "pin", ...args);
  put("../pin", { source: "." });
  assert.equal(run(lookup, "--bind", "pin", ...args, "--check", "pkg").status, 1);
  put("../pin", { modules: { reads: { commands: "../escape" } } });
  bad(lookup, /relative module/, "--bind", "pin");
});

test("only combined design and package inspection accepts a binding, suggestions cannot perform writes", t => {
  const { cwd, put } = lab(t);
  put("package.json", {});
  put("src/index.js");
  put("../map", {});
  for (const args of [[], ["--design"], ["--root", "pkg"], ["--suggest", "--root", "pkg"], ["--catalog"]]) {
    const result = spawnSync(process.execPath, [cli, ...args, "--bind", "map"], { cwd, input: JSON.stringify(js), encoding: "utf8" });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /usage:/);
  }
});

test("an approved npm test shorthand is preserved and a different package runner cannot shadow it", t => {
  const { put, ok, bad } = lab(t);
  put("package.json", { scripts: { test: "node --test" } });
  put("src/index.js");
  const commands = { test: ["npm", "test"] };
  assert.deepEqual(ok({ ...js, commands }).commands.test, commands.test);
  bad({ ...js, commands: { test: ["node", "--test"] } }, /package script: test/);
  put("package.json", { scripts: { test: "node --test", posttest: "sh scripts/verify.sh" } });
  bad({ ...js, commands }, /recursive/i);
});

test("output must be outside the package even through directory aliases and nested parents", t => {
  const { cwd, root, put, run } = lab(t);
  put("package.json", {});
  put("src/index.js");
  symlinkSync(root, join(cwd, "alias"), "dir");
  const aliases = ["pkg", "alias"];
  // APFS and other case-insensitive volumes may preserve the spelling of a lookup.
  if (existsSync(join(cwd, "PKG"))) aliases.push("PKG");
  const attempts = [];
  for (const parent of aliases) for (const sub of ["", "src"]) {
    const name = "candidate-" + attempts.length;
    const result = run(js, "--out", join(parent, sub, name));
    attempts.push({ parent, sub, exit: result.status, created: existsSync(join(root, sub, name)) });
  }
  assert.deepEqual(attempts.filter(item => item.exit !== 2 || item.created), []);
  assert.equal(run(js, "--out", "pkg-neighbor").status, 0);
});

test("directly selected custom package scripts and hooks are protected even without conventional names", t => {
  const { put, run, ok, bad } = lab(t);
  const scripts = {
    "test:unit": "node --test", "pretest:unit": "prepare", "posttest:unit": "stop",
    format: "prettier --check src", "lint:strict": "eslint src", "policy:fees": "node check-fees.mjs", unrelated: "one",
  };
  const input = { ...js, commands: { lint: ["npm", "run-script", "lint:strict"] },
    decisions: [...js.decisions, { name: "fees", covers: ["sign"], why: "Verify local fees.", custom: {
      type: "check", allow: "Positive.", reject: "Unexpected negative.", command: ["npm", "run", "policy:fees"],
    } }] };
  put("package.json", { scripts });
  put("src/index.js");
  put("../map", { commands: { test: ["npm", "run", "test:unit"], format: ["npm", "run", "format"] } });
  const args = ["--bind", "map"];
  const plan = ok(input, ...args, "--out", "adopted");
  assert.deepEqual(Object.keys(plan.adaptation.scriptDigests).sort(), Object.keys(scripts).filter(s => s !== "unrelated").sort());
  scripts.unrelated = "two";
  put("package.json", { scripts });
  assert.deepEqual(ok(input, ...args, "--check", "adopted"), { missing: [], changed: [] });
  for (const key of ["test:unit", "pretest:unit", "posttest:unit", "policy:fees", "lint:strict"]) {
    put("package.json", { scripts: { ...scripts, [key]: "echo disabled" } });
    const r = run(input, ...args, "--check", "adopted");
    assert.equal(r.status, 1, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).changed, [".gmstack/bindings.json"]);
  }
  for (const [key, command] of [["format", "prettier --write src"], ["preformat", "prettier --write src"],
    ["lint:strict", "eslint . --fix"], ["posttest:unit", "sh scripts/verify.sh"], ["policy:fees", "sh scripts/architecture.sh"]]) {
    put("package.json", { scripts: { ...scripts, [key]: command } });
    bad(input, /read-only|recursive/i, ...args);
    assert.equal(run(input, ...args, "--suggest").status, 2);
  }
  delete scripts["test:unit"];
  put("package.json", { scripts });
  bad(input, /test:unit/, ...args);
});

test("symlink followed by .. must never inspect one directory and protect another", t => {
  const { cwd, root, put } = lab(t);
  put("package.json", {});
  put("src/index.js");
  mkdirSync(join(cwd, "alt/child"), { recursive: true });
  symlinkSync("../alt/child", join(root, "links"), "dir");
  const args = ["--design", "--root", "pkg/links/.."];
  const invoke = (...flags) => spawnSync(process.execPath, [cli, ...flags], {
    cwd, encoding: "utf8", input: JSON.stringify(js), timeout: 15000,
  });
  const attempt = invoke(...args, "--out", "pkg/preview");
  assert.equal(attempt.status, 2, attempt.stderr);
  assert.ok(!existsSync(join(root, "preview")));
  assert.equal(invoke(...args, "--suggest").status, 2);
  assert.equal(invoke("--design", "--check", "pkg/links/..").status, 2);
  assert.equal(invoke("--design", "--root", "pkg/src/..", "--out", "ordinary").status, 0);
});

test("manager options with values cannot hide a selected script or its pre and post hooks", t => {
  const { put, ok, run, bad } = lab(t);
  put("src/index.js");
  const scripts = { "test:unit": "node --test", "pretest:unit": "prepare", "posttest:unit": "check" };
  const args = ["--bind", "map"];
  put("package.json", { scripts });
  for (const cmd of [
    ["npm", "--loglevel", "silent", "run", "test:unit"],
    ["npm", "run", "--loglevel", "silent", "test:unit"],
    ["env", "CI=true", "npm", "run", "--silent", "test:unit", "--", "file.mjs"],
    ["npm", "run-script", "--loglevel=error", "test:unit"],
  ]) {
    put("../map", { commands: { test: cmd } });
    assert.deepEqual(Object.keys(ok(js, ...args, "--suggest").scriptDigests).sort(), Object.keys(scripts).sort());
  }
  put("../map", { commands: { test: ["npm", "--loglevel", "silent", "run", "test:unit"] } });
  ok(js, ...args, "--out", "draft");
  scripts["posttest:unit"] = "echo changed";
  put("package.json", { scripts });
  assert.equal(run(js, ...args, "--check", "draft").status, 1);
  scripts["test:unit"] = "sh scripts/verify.sh";
  put("package.json", { scripts });
  bad(js, /recursive/, ...args);
});

test("Prettier's short write option is rejected in direct commands, scripts and hooks", t => {
  const { put, bad } = lab(t);
  put("src/index.js");
  put("package.json", {});
  const args = ["--bind", "map"];
  for (const formatter of ["prettier", "./node_modules/.bin/prettier"]) {
    put("../map", { commands: { format: [formatter, "-w", "src"] } });
    bad(js, /read-only/, ...args);
  }
  put("../map", { commands: { format: ["npm", "run", "format"] } });
  for (const key of ["preformat", "format", "postformat"]) {
    put("package.json", { scripts: { format: "prettier --check src", [key]: "prettier -w src" } });
    bad(js, /read-only/, ...args);
  }
});

test("Go format checks reject write flags and fmt with a working directory", t => {
  const { ok, put, bad, root } = lab(t);
  put("go.mod", "module example.org/account");
  put("lookup/q.go", "package lookup\nfunc read( ){}\n");
  put("edit/e.go", "package edit\n");
  for (const format of [
    ["gofmt", "--w", "lookup/q.go"], ["gofmt", "--w=true", "lookup/q.go"],
    ["go", "-C", ".", "fmt", "./lookup"], ["/opt/go/bin/go", "-C=.", "fmt", "./lookup"],
    ["env", "GOWORK=off", "go", "-C", ".", "fmt", "./lookup"],
  ]) {
    put("../map", { commands: { format } });
    bad(lookup, /read-only/, "--bind", "map");
  }
  const format = ["gofmt", "-l", "lookup/q.go"];
  put("../map", { commands: { format } });
  const wrapped = ok(lookup, "--bind", "map").commands.format;
  assert.deepEqual(wrapped.slice(0, 2), ["sh", "-ec"]);
  assert.deepEqual(wrapped.slice(3), ["check-gofmt", ...format]);
  assert.equal(readFileSync(join(root, "lookup/q.go"), "utf8"), "package lookup\nfunc read( ){}\n");
});

test("Python formatters invoked as modules keep the same read-only checks as executables", t => {
  const { put, ok, bad } = lab(t);
  put("pyproject.toml", "[project]\n");
  put("src/local/__init__.py");
  const input = {
    tier: "S", stack: "python", requirements: { read: "Preserve behavior." },
    decisions: [{ name: "read", covers: ["read"], why: "Compatibility.",
      custom: { type: "check", allow: "Original result.", reject: "Changed result.", command: ["pytest", "tests/test_read.py"] } }],
  };
  for (const format of [
    ["python", "-m", "black", "src"], ["python3", "-m", "ruff", "format", "src"],
    ["env", "MODE=dev", "/usr/bin/python3.12", "-B", "-m", "black", "src"],
  ]) {
    put("../bindings", { commands: { format } });
    bad(input, /read-only/, "--bind", "bindings");
    const safe = [...format, "--check"];
    put("../bindings", { commands: { format: safe } });
    assert.deepEqual(ok(input, "--bind", "bindings").commands.format, safe);
  }
});

test("adapted gofmt listings must fail for nonempty output even on a zero native exit", t => {
  const { put, ok, root, cwd } = lab(t);
  put("go.mod", "module example.org/shop");
  put("lookup/q.go", "package lookup");
  put("edit/e.go", "package edit");
  writeFileSync(join(cwd, "gofmt"), '#!/bin/sh\nprintf "%s" "$LIST"\nexit "$CODE"\n', { mode: 0o755 });
  for (const flag of ["-l", "--l", "-d"]) {
    const format = ["gofmt", flag, "lookup/q.go"];
    put("../binding.json", { commands: { format } });
    const plan = ok(lookup, "--bind", "binding.json");
    const [tool, ...args] = plan.commands.format;
    const invoke = (list, code = 0) => spawnSync(tool, args, {
      cwd: root, encoding: "utf8", env: { ...process.env, PATH: cwd + ":" + process.env.PATH, LIST: list, CODE: String(code) },
    });
    assert.equal(invoke("").status, 0);
    const dirty = invoke("lookup/q.go\n");
    assert.equal(dirty.status, 1);
    assert.match(dirty.stdout, /lookup\/q.go/);
    assert.equal(invoke("", 7).status, 7);
    assert.equal(invoke("partial output", 8).status, 8);
  }
});
