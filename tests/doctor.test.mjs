import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../skills/init/scripts/doctor.mjs", import.meta.url));
const blueprint = fileURLToPath(new URL("../skills/init/scripts/blueprint.mjs", import.meta.url));

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "gm-doctor-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const put = (name, data, mode = 0o600) => {
    mkdirSync(dirname(join(cwd, name)), { recursive: true });
    writeFileSync(join(cwd, name), data, { mode });
  };
  const run = (input, ...args) => spawnSync(process.execPath, [script, "--json", ...args],
    { cwd, input: JSON.stringify(input), encoding: "utf8" });
  return { cwd, put, run };
}

test("doctor diagnoses nested projects, CI and missing tools without running package code", t => {
  const { cwd, put, run } = fixture(t);
  mkdirSync(join(cwd, ".git"));
  put("pkg/package.json", JSON.stringify({ engines: { node: ">=20" }, scripts: {
    lint: "touch should-not-run", test: "node --test" }, devDependencies: { prettier: "3" } }));
  put("pkg/.nvmrc", "99.0.0\n");
  put("pkg/src/domain/a.js", "");
  put("pkg/src/index.js", "");
  put("pkg/node_modules/.bin/prettier", "#!/bin/sh\ntouch should-not-run\n", 0o700);
  put("pkg/node_modules/prettier/package.json", '{"version":"3.1.2"}');
  put("pkg/.github/workflows/test.yml", "jobs:\n  test:\n    strategy:\n      matrix:\n        node: [20, 22]\n");
  const plan = { project: { stack: "javascript" }, tools: ["prettier", "gm-missing-tool-42"],
    commands: { test: ["npm", "run", "missing"] } };
  const result = run(plan, "--root", "pkg", "--plan", "-");
  assert.equal(result.status, 1, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.scope, "nested");
  assert.equal(data.runtime[".nvmrc"], "99.0.0");
  assert.equal(data.runtime["engines.node"], ">=20");
  assert.ok(data.ci.some(row => row.includes("[20, 22]")));
  assert.equal(data.tools.find(item => item.name === "prettier").version, "3.1.2");
  assert.ok(data.problems.some(p => p.includes("gm-missing-tool-42")));
  assert.ok(data.problems.some(p => p.includes("npm run missing")));
  assert.ok(data.problems.some(p => p.includes(".nvmrc")));
  assert.ok(!JSON.stringify(data).includes("should-not-run"));
  assert.equal(spawnSync("test", ["!", "-e", "pkg/should-not-run"], { cwd }).status, 0);
  const preview = spawnSync(process.execPath, [blueprint, "--root", "pkg"], {
    cwd, input: JSON.stringify({ tier: "M", kind: "library" }), encoding: "utf8",
  });
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(JSON.parse(preview.stdout).review.join(" "), /Git root/);
});

test("doctor discovers Python and Go pins and refuses unsafe metadata", t => {
  const { cwd, put, run } = fixture(t);
  put("pyproject.toml", '[project]\nrequires-python = ">=3.10"\n[tool.black]\n');
  put(".python-version", "3.12.3\n");
  put("go.mod", "module example.org/demo\n\ngo 1.21\ntoolchain go1.22.3\n");
  const result = run(null);
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.runtime.toolchain, "go1.22.3");
  assert.equal(data.runtime["requires-python"], ">=3.10");
  assert.ok(data.detected.includes("black"));
  symlinkSync("go.mod", join(cwd, ".go-version"));
  assert.equal(run(null).status, 2);
});

test("doctor rejects malformed plans, reports tier conflicts and does not leak source text", t => {
  const { put, run } = fixture(t);
  put("package.json", "{}");
  put("CHECKLIST.md", "- Tier: C\n");
  put("scripts/verify.sh", "policy='gmstack-verify/v1 tier=M build=skip arch=skip'\n");
  assert.equal(run(null).status, 1);
  assert.match(run(null).stdout, /tier/i);
  assert.equal(run({ tools: ["../bad"] }, "--plan", "-").status, 2);
  put("package.json", "confidential-source-text");
  const invalid = run(null);
  assert.equal(invalid.status, 2);
  assert.doesNotMatch(invalid.stdout + invalid.stderr, /confidential/);
});

test("CI hints recognize multiline pins and include maps without printing unrelated workflow data", t => {
  const { put, run } = fixture(t);
  put(".github/workflows/test.yaml", [
    "matrix:", "  node-version:", "    - 23", "    - '18'", "  include:",
    "    - {name: mac, python: '3.12', os: macos-latest}", "    - {python: 'pypy-3.11'}",
    "  env:", "    - unrelated", "  go-version: [1.19, 1.20.x, 1.21]", "  run: echo private",
  ].join("\n"));
  const { ci } = JSON.parse(run(null).stdout);
  const hints = ci.join("\n");
  assert.match(hints, /node-version: 23/);
  assert.match(hints, /node-version: 18/);
  assert.match(hints, /python: 3.12/);
  assert.match(hints, /python: pypy-3.11/);
  assert.match(hints, /go-version: \[1.19, 1.20.x, 1.21\]/);
  assert.doesNotMatch(hints, /private|unrelated|macos/);
});

test("doctor verifies direct and local commands and reports conflicting tool hints", t => {
  const { run, put } = fixture(t);
  put("package.json", JSON.stringify({ engines: { node: ">=99" }, packageManager: "pnpm@9.0.0" }));
  put("package-lock.json", "{}");
  const plan = { tools: [], commands: { lint: ["./node_modules/.bin/absent"], test: ["npm", "run", "test:unit"] } };
  const r = run(plan, "--plan", "-");
  assert.equal(r.status, 1);
  const { problems } = JSON.parse(r.stdout);
  for (const text of ["engines.node", "absent", "test:unit", "package manager"]) assert.ok(problems.some(p => p.includes(text)), text);
});

test("nested discovery includes root CI and does not confuse Ruff rules with installed tools", t => {
  const { cwd, run, put } = fixture(t);
  mkdirSync(join(cwd, ".git"));
  put(".github/workflows/ci.yml", "python-version: '3.12'\n");
  put("pkg/pyproject.toml", [
    "[tool.ruff.lint]", 'select = ["B", "I"] # flake8-bugbear, isort',
    "[tool.ruff.lint.isort]", "force-single-line = true", "[tool.pytest.ini_options]",
  ].join("\n"));
  const r = run(null, "--root", "pkg");
  assert.equal(r.status, 0, r.stderr);
  const data = JSON.parse(r.stdout);
  assert.deepEqual(data.detected, ["pytest", "ruff"]);
  assert.ok(data.ci.includes("Git root .github/workflows/ci.yml python-version: 3.12"));
});

test("linked dependencies are located without reading package metadata through a symlink", t => {
  const { cwd, run, put } = fixture(t);
  put("package.json", "{}");
  put("node_modules/.bin/eslint", "#!/bin/sh\nexit 7\n", 0o700);
  put("actual/package.json", "invalid JSON which must not be opened");
  symlinkSync("../actual", join(cwd, "node_modules/eslint"));
  const plan = { tools: ["eslint"], commands: { lint: ["eslint", "."] } };
  const r = run(plan, "--plan", "-");
  assert.equal(r.status, 0, r.stderr);
  const data = JSON.parse(r.stdout);
  assert.match(data.tools[0].path, /bin\/eslint/);
  assert.equal(data.tools[0].version, undefined);
  assert.match(data.review.join(" "), /linked package/);
});

test("doctor checks env commands, direct tool paths and npm test without invoking them", t => {
  const { run, put } = fixture(t);
  put("package.json", "{}");
  const commands = { lint: ["env", "FLAG=true", "absent-tool-1234"], build: ["./tools/missing"], test: ["npm", "test"] };
  const r = run({ tools: [], commands }, "--plan", "-");
  assert.equal(r.status, 1, r.stderr);
  for (const term of ["absent-tool-1234", "./tools/missing", "npm run test"]) assert.ok(r.stdout.includes(term));
  for (const name of ["../outside", "dir/../outside", "unsafe\nname", ""]) {
    assert.equal(run({ tools: [], commands: { test: [name] } }, "--plan", "-").status, 2);
  }
});

test("doctor separates declaration-only root exports from JavaScript packages with types", t => {
  const { put, run } = fixture(t);
  const types = "./index.d.ts";
  put("index.d.ts", "export type Value = number;\n");
  const inspect = exports => {
    put("package.json", JSON.stringify({ types, exports }));
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  for (const root of [{ types }, { ".": { types }, "./extra": "./extra.js" }, { ".": types }]) {
    const data = inspect(root);
    assert.deepEqual(data.stacks, ["typescript"]);
    assert.ok(data.detected.includes("types-only root"));
    assert.ok(data.review.some(hint => hint.includes("compile-time")));
  }
  for (const root of [undefined, { ".": { types, default: "./index.js" } }, { "./extra": { types } }]) {
    const data = inspect(root);
    assert.deepEqual(data.stacks, ["javascript"]);
    assert.ok(!data.detected.includes("types-only root"));
  }
});

test("an existing declaration-only package gets the same advice in its generated preview", t => {
  const { cwd, put } = fixture(t);
  put("package.json", JSON.stringify({ exports: { ".": { types: "./source/index.d.ts" } } }));
  put("source/index.d.ts", "export type Value = number;\n");
  const request = { kind: "custom", tier: "S", policies: [
    { id: "consumer", type: "check", command: ["tsc", "--noEmit", "test/consumer.ts"] },
  ] };
  const result = spawnSync(process.execPath, [blueprint, "--root", cwd], {
    cwd, input: JSON.stringify(request), encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  const plan = JSON.parse(result.stdout);
  assert.equal(plan.project.stack, "typescript");
  assert.ok(plan.review.some(note => note.includes("compile-time")));
  assert.ok(!Object.hasOwn(plan.files, ".gmstack/check-js.json"));
});

test("module checks do not hide direct tools, regardless of stage order", t => {
  const { put, run } = fixture(t);
  put("pyproject.toml", "[tool.pytest.ini_options]\n");
  const module = ["env", "MODE=safe", "python", "-m", "pytest"];
  for (const commands of [{ lint: ["pytest"], test: module }, { test: module, lint: ["pytest"] }]) {
    const r = run({ tools: ["pytest"], commands }, "--plan", "-");
    const data = JSON.parse(r.stdout);
    assert.ok(data.tools.some(tool => tool.name === "pytest"));
    assert.match(data.review.join(" "), /module availability for pytest/);
  }
  const only = run({ tools: ["pytest"], commands: { test: module } }, "--plan", "-");
  assert.ok(!JSON.parse(only.stdout).tools.some(tool => tool.name === "pytest"));
  const wrapped = run({ tools: ["pytest"], commands: { test: ["node", "helper.js", "python", "-m", "pytest"] } }, "--plan", "-");
  assert.ok(JSON.parse(wrapped.stdout).tools.some(tool => tool.name === "pytest"));
});

test("doctor resolves the actual command once and respects the preview stack's PATH", t => {
  const { put, run } = fixture(t);
  put("package.json", "{}");
  put("go.mod", "module example.org/demo\ngo 1.22\n");
  put("node_modules/.bin/tsc", "#!/bin/sh\nexit 7\n", 0o700);
  put("node_modules/typescript/package.json", '{"version":"5.8.0"}');
  put("node_modules/.bin/custom-fixture-974", "#!/bin/sh\nexit 9\n", 0o700);
  const plan = { project: { stack: "typescript" }, tools: ["typescript", "tsc"], commands: { typecheck: ["tsc", "--noEmit"] } };
  const result = run(plan, "--plan", "-");
  const tools = JSON.parse(result.stdout).tools;
  assert.equal(tools.length, 1);
  assert.equal(tools[0].version, "5.8.0");
  const goPlan = { project: { stack: "go" }, tools: [], commands: { lint: ["custom-fixture-974"] } };
  const go = run(goPlan, "--plan", "-");
  assert.equal(go.status, 1, go.stderr);
  assert.match(go.stdout, /Missing executable: custom-fixture-974/);
});

test("nested runtime checks use the closest pin and stop at a worktree boundary", t => {
  const { cwd, put, run } = fixture(t);
  mkdirSync(join(cwd, ".git"));
  put(".nvmrc", "98\n");
  put("apps/.nvmrc", "99\n");
  put("apps/api/package.json", "{}");
  put("apps/api/go.mod", "module example.org/demo\ngo 1.22\n");
  put("apps/api/pyproject.toml", "[project]\n");
  put(".go-version", "1.22.4\n");
  put(".python-version", "3.12.4\n");
  const inspect = () => run(null, "--root", "apps/api");
  const nested = inspect();
  assert.equal(nested.status, 1, nested.stderr);
  const data = JSON.parse(nested.stdout);
  assert.equal(data.runtime[".nvmrc"], "99");
  assert.equal(data.inherited[".nvmrc"], "apps/.nvmrc");
  assert.equal(data.runtime[".go-version"], "1.22.4");
  assert.equal(data.runtime[".python-version"], "3.12.4");
  assert.match(data.problems.join(" "), /apps\/\.nvmrc/);
  put("apps/api/.nvmrc", process.versions.node);
  assert.equal(inspect().status, 0);
  mkdirSync(join(cwd, "apps/.git"));
  assert.equal(JSON.parse(inspect().stdout).runtime[".go-version"], undefined);
  symlinkSync("../.python-version", join(cwd, "apps/.python-version"));
  assert.equal(inspect().status, 2);
});

test("doctor recognizes source entry types without conflating declarations or JavaScript type checks", t => {
  const { put, run } = fixture(t);
  put("package.json", "{}");
  put("source/index.mts", "export const one = 1;\n");
  const typed = JSON.parse(run().stdout);
  assert.deepEqual(typed.stacks, ["typescript"]);
  assert.match(typed.review.join(" "), /tsconfig/);
  put("source/index.cjs", "exports.one = 1;\n");
  const mixed = JSON.parse(run().stdout);
  assert.deepEqual(mixed.stacks, ["javascript", "typescript"]);
  assert.match(mixed.review.join(" "), /mixed entry/i);
  put("pkg/package.json", '{"types":"./src/index.d.ts"}');
  put("pkg/tsconfig.json", '{"allowJs":true}');
  put("pkg/src/index.js", "module.exports = 1;\n");
  put("pkg/src/index.d.ts", "declare const one: 1;\n");
  const checked = JSON.parse(run(null, "--root", "pkg").stdout);
  assert.deepEqual(checked.stacks, ["javascript"]);
});

test("doctor enforces the same UTF-8 byte budget for a preview file and a pipe", t => {
  const { cwd, put } = fixture(t);
  const source = '{"tools":[],"commands":{},"name":"界"}';
  const exact = Buffer.alloc(16 * 1024 * 1024, 32);
  exact.write(source);
  const tooLarge = Buffer.concat([exact, Buffer.from(" ")]);
  const invalid = Buffer.from(source);
  invalid[invalid.indexOf("界")] = 0xff;
  for (const [input, status] of [[exact, 0], [tooLarge, 2], [invalid, 2]]) {
    put("plan.json", input);
    for (const path of ["plan.json", "-"]) {
      const result = spawnSync(process.execPath, [script, "--json", "--plan", path],
        { cwd, encoding: "utf8", input: path === "-" ? input : undefined });
      assert.equal(result.status, status, result.stderr);
      if (status) {
        assert.equal(result.stdout, "");
        assert.match(result.stderr, input === tooLarge ? /16 MiB/ : /UTF-8/);
      } else assert.deepEqual(JSON.parse(result.stdout).problems, []);
    }
  }
});

test("doctor distinguishes invalid metadata bytes from a literal Unicode replacement character", t => {
  const { put, run } = fixture(t);
  const valid = JSON.stringify({ name: "lib", description: "中文 �" });
  put("package.json", valid);
  assert.equal(run(null).status, 0);
  for (const [name, value] of [
    ["package.json", '{"name":"lib","description":"PRIVATE X"}'],
    [".github/workflows/test.yml", "# PRIVATE X\njobs: {}\n"],
    [".nvmrc", "22.0.0 # PRIVATE X"],
  ]) {
    const bytes = Buffer.from(value);
    bytes[bytes.indexOf("X")] = 0xff;
    put(name, bytes);
    const result = run(null);
    assert.equal(result.status, 2, name);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /UTF-8/);
    assert.ok(result.stderr.includes(name));
    assert.doesNotMatch(result.stderr, /PRIVATE/);
    put(name, name === "package.json" ? valid : "");
  }
});
