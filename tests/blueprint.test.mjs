import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../skills/init/scripts/blueprint.mjs", import.meta.url));

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "gm-brief-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (input, ...args) => spawnSync(process.execPath, [cli, ...args], {
    cwd, encoding: "utf8", input: JSON.stringify(input),
  });
  const preview = (input, ...args) => {
    const result = run(input, ...args);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  return { cwd, run, preview };
}

test("a service brief becomes a reviewable pipeline before a checkout exists", t => {
  const { cwd, preview } = fixture(t);
  const input = { stack: "typescript", tier: "S", kind: "service" };
  const plan = preview(input);
  assert.deepEqual(plan, preview(input));
  assert.deepEqual(readdirSync(cwd), []);
  assert.equal(plan.project.source, "src");
  assert.deepEqual(plan.rules.map(r => [r.from, r.to]), [["core", "api"], ["core", "adapters"]]);
  assert.match(plan.files["scripts/verify.sh"], /gmstack-verify\/v1 tier=S build=run arch=run/);
  assert.deepEqual(plan.commands["secret-scan"], ["gmstack_scan"]);
  assert.ok(plan.tools.includes("git") && plan.tools.includes("gitleaks"));
  assert.match(plan.files["scripts/verify.sh"], /gitleaks git --staged/);
  assert.deepEqual(plan.commands.typecheck, ["tsc", "--noEmit"]);
  assert.equal(plan.commands.arch[0], "sh");
  assert.ok(plan.review.length > 0);
});
test("project roles change the protected modules without hardcoding an application layout", t => {
  const { run, preview } = fixture(t);
  const base = { stack: "javascript", tier: "M", kind: "cli", source: "packages/client" };
  const cliPlan = preview({ ...base, roles: { core: "engine", entry: "commands" } });
  assert.deepEqual(cliPlan.rules, [{ from: "engine", to: "commands" }]);
  const library = preview({ ...base, kind: "library" });
  assert.deepEqual(library.rules, [{ from: "core", to: "index.js" }]);
  const custom = preview({ ...base, kind: "custom", forbid: [{ from: "transport", to: "ui" }] });
  assert.deepEqual(custom.rules, [{ from: "transport", to: "ui" }]);
  for (const input of [
    { unknown: true }, { kind: "custom" }, { tier: "P" }, { kind: "website" },
    { stack: "other" }, { roles: { typo: "db" } }, { roles: { entry: "" } },
    { source: "a;whoami" }, { source: "../other" }, { source: "a/.git/hooks" },
    { roles: { core: "engine", entry: "engine/cli" } }, { roles: { entry: "a\nb" } },
    { forbid: [{ from: "domain", to: "ui" }] }, { roles: { core: "../db" } },
    { commands: { arch: ["true"] } }, { commands: { tier: "C" } },
  ]) {
    const result = run({ ...base, ...input }, "--out", "preview");
    assert.equal(result.status, 2, JSON.stringify(input));
    assert.equal(result.stdout, "");
  }
});
test("read-only inspection reuses package commands and writes only into a separate fresh preview", t => {
  const { cwd, run, preview } = fixture(t);
  const root = join(cwd, "upstream");
  mkdirSync(join(root, "source/core"), { recursive: true });
  mkdirSync(join(root, "scripts"));
  writeFileSync(join(root, "scripts/verify.sh"), "keep");
  writeFileSync(join(root, "source/core/part.js"), "export default true");
  writeFileSync(join(root, "source/index.js"), "");
  writeFileSync(join(root, "source/index.d.ts"), "");
  writeFileSync(join(root, "package.json"), JSON.stringify({
    packageManager: "pnpm@10.4.0",
    scripts: { lint: "touch STAMP", arch: "node check.js", test: "test-runner", "format:check": "style", build: "compile" },
  }));
  const input = { tier: "C", kind: "library" };
  const plan = preview(input, "--root", root, "--out", "preview");
  assert.equal(plan.project.stack, "javascript");
  assert.equal(plan.project.source, "source");
  assert.deepEqual(plan.commands.lint, ["pnpm", "run", "lint"]);
  assert.deepEqual(plan.commands.build, ["pnpm", "run", "build"]);
  assert.deepEqual(plan.commands.format, ["pnpm", "run", "format:check"]);
  assert.match(plan.files["scripts/architecture.sh"], /pnpm run arch/);
  assert.ok(plan.conflicts.includes("scripts/verify.sh"));
  assert.equal(readFileSync(join(root, "scripts/verify.sh"), "utf8"), "keep");
  assert.equal(existsSync(join(root, "STAMP")), false);
  for (const [name, contents] of Object.entries(plan.files)) {
    assert.equal(readFileSync(join(cwd, "preview", name), "utf8"), contents);
  }
  for (const out of ["preview", root, join(root, "new")]) {
    assert.equal(run(input, "--root", root, "--out", out).status, 2);
  }
  assert.equal(existsSync(join(root, "new")), false);
});
test("Python CLI and Go library require no hand-written verification commands", t => {
  const { preview } = fixture(t);
  const py = preview({ tier: "S", kind: "cli", stack: "python", source: "src/shop" });
  assert.deepEqual(py.rules, [{ from: "core", to: "cli" }]);
  assert.match(py.files[".gmstack/architecture.ini"], /source_modules = shop.core\nforbidden_modules = shop.cli/);
  assert.match(py.files["scripts/architecture.sh"], /PYTHONPATH=src/);
  assert.ok(py.commands.lint.includes("--no-fix"));
  assert.ok(py.commands.test.includes("pytest"));
  const go = preview({ stack: "go", tier: "M", kind: "library" });
  assert.deepEqual(go.rules, [{ from: "internal/core", to: "." }]);
  assert.deepEqual(go.commands.test, ["go", "test", "./..."]);
  assert.match(go.files["scripts/architecture.sh"], /go list/);
  assert.doesNotMatch(go.files["scripts/architecture.sh"], /node |python /);
});
test("inspection resolves Python src packages, Go modules and explicitly selected mixed roots", t => {
  const { cwd, preview, run } = fixture(t);
  const py = { kind: "cli", tier: "S" };
  mkdirSync(join(cwd, "src/shop"), { recursive: true });
  for (const name of ["__init__", "cli", "core"]) writeFileSync(join(cwd, "src/shop", name + ".py"), "");
  writeFileSync(join(cwd, "pyproject.toml"), "[project]\nname='shop'\n[tool.mypy]\nstrict=true\nfiles = ['src/shop']");
  const plan = preview(py, "--root", cwd);
  assert.equal(plan.project.source, "src/shop");
  assert.equal(plan.project.stack, "python");
  assert.deepEqual(plan.commands.typecheck, ["mypy"]);
  mkdirSync(join(cwd, "src/second"));
  writeFileSync(join(cwd, "src/second/__init__.py"), "");
  assert.match(run(py, "--root", cwd).stderr, /source/);
  writeFileSync(join(cwd, "go.mod"), "module example.org/store\n\ngo 1.22\n");
  mkdirSync(join(cwd, "internal/core"), { recursive: true });
  writeFileSync(join(cwd, "store.go"), "package store");
  writeFileSync(join(cwd, "internal/core/core.go"), "package core");
  assert.match(run(py, "--root", cwd).stderr, /stack/);
  const go = preview({ tier: "S", kind: "library", stack: "go" }, "--root", cwd);
  assert.equal(go.facts.module, "example.org/store");
  assert.equal(go.project.source, ".");
  assert.match(run({ ...py, stack: "python", source: "src/shop", roles: { entry: "missing" } }, "--root", cwd).stderr, /missing/);
  assert.match(run({ ...py, stack: "typescript" }, "--root", cwd).stderr, /stack/);
  symlinkSync(join(cwd, "pyproject.toml"), join(cwd, "package.json"));
  assert.match(run(py, "--root", cwd).stderr, /symlink/);
});
test("the preview includes a CI handoff, tool requirements and shell-free command selection", t => {
  const { preview, run } = fixture(t);
  const brief = { stack: "typescript", kind: "service", tier: "C" };
  const plan = preview(brief);
  assert.deepEqual(plan.ci.command, ["sh", "scripts/verify.sh"]);
  assert.ok(plan.tools.includes("dependency-cruiser"));
  assert.ok(plan.tools.includes("tsc"));
  assert.equal(plan.files[".github/workflows/gmstack.yml"], undefined);
  const ci = { host: "github", setup: ["sh", "scripts/install-tools.sh", "a b"] };
  const draft = preview({ ...brief, ci });
  const yaml = draft.files[".github/workflows/gmstack.yml"];
  assert.match(yaml, /permissions:\n  contents: read/);
  assert.match(yaml, /persist-credentials: false/);
  assert.match(yaml, /run: sh scripts\/gmstack-setup.sh[\s\S]*run: sh scripts\/verify.sh/);
  assert.match(yaml, /if: always\(\)[\s\S]*\.gmstack\/reports\/verify-.*\.log/);
  assert.doesNotMatch(yaml, /continue-on-error|pull_request_target|install-tools/);
  assert.equal(yaml.match(/uses: actions\/[\w-]+@[a-f0-9]{40}\b/g)?.length, 2);
  assert.match(draft.files["scripts/gmstack-setup.sh"], /'a b'/);
  for (const bad of [{host:"github"}, {host:"gitlab", setup:["true"]}, {host:"github", setup:["a\nb"]}]) {
    assert.equal(run({ ...brief, ci: bad }).status, 2);
  }
});
test("project facts drive role proposals and JS checks work without a pre-existing tsconfig", t => {
  const { cwd, run, preview } = fixture(t);
  const empty = preview({ stack: "javascript", tier: "S", kind: "service" });
  assert.ok(empty.commands.typecheck.includes(".gmstack/check-js.json"));
  assert.deepEqual(JSON.parse(empty.files[".gmstack/check-js.json"]).include, ["../src"]);
  mkdirSync(join(cwd, "src/domain"), { recursive: true });
  mkdirSync(join(cwd, "src/http"));
  mkdirSync(join(cwd, "src/infrastructure"));
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ scripts: { start: "app" } }));
  const plan = preview({ tier: "S", kind: "service" }, "--root", cwd);
  assert.deepEqual(plan.rules, [
    { from: "domain", to: "http" }, { from: "domain", to: "infrastructure" },
  ]);
  assert.ok(plan.review.some(line => /domain/.test(line)));
  mkdirSync(join(cwd, "src/core"));
  assert.match(run({ tier: "S", kind: "service" }, "--root", cwd).stderr, /roles.core/);
  assert.match(run({ tier: "S", kind: "service", stack: "node" }, "--root", cwd).stderr, /stack/);
  writeFileSync(join(cwd, "jsconfig.json"), "{}");
  const existing = preview({ tier: "S", kind: "service", roles: { core: "domain" } }, "--root", cwd);
  assert.ok(existing.commands.typecheck.includes("jsconfig.json"));
  assert.equal(existing.files[".gmstack/check-js.json"], undefined);
});
test("planned tooling selects a package manager, test runner and type checker before any files exist", t => {
  const { cwd, preview, run } = fixture(t);
  const brief = { stack: "typescript", kind: "service", tier: "S" };
  const tooling = { manager: "pnpm", scripts: ["format:check", "typecheck", "arch", "build"], test: "jest" };
  const plan = preview({ ...brief, tooling });
  assert.deepEqual(plan.commands.typecheck, ["pnpm", "run", "typecheck"]);
  assert.deepEqual(plan.commands.test, ["jest"]);
  assert.match(plan.files["scripts/architecture.sh"], /pnpm run arch/);
  const python = preview({ stack: "python", source: "src/store", tier: "S", kind: "cli",
    tooling: { typecheck: "pyright", test: "unittest" }, commands: { build: null } });
  assert.deepEqual(python.commands.typecheck, ["pyright", "src/store"]);
  assert.ok(python.commands.test.includes("unittest"));
  assert.equal(python.commands.build, null);
  assert.equal(run({ ...brief, tooling: {manager: "npm;false"} }).status, 2);
  assert.equal(run({ ...brief, tooling: {scripts: ["test"], test: "jest"} }).status, 2);
  assert.equal(run({ ...brief, tooling: {test: "pytest"} }).status, 2);
  assert.equal(run({ ...brief, tooling }, "--root", cwd).status, 2);
  assert.deepEqual(readdirSync(cwd), []);
});
test("a declared toolchain produces the same files as inspection before the source exists", t => {
  const { cwd, preview, run } = fixture(t);
  const plan = { tier: "S", stack: "typescript", kind: "library" };
  const tooling = { format: "editorconfig", lint: "xo", typecheck: "tsc", scripts: ["build", "test"] };
  const before = preview({ ...plan, tooling });
  assert.deepEqual(readdirSync(cwd), []);
  mkdirSync(join(cwd, "src/core"), { recursive: true });
  writeFileSync(join(cwd, "src/core/main.ts"), "export const ok = true");
  writeFileSync(join(cwd, "src/index.ts"), "");
  writeFileSync(join(cwd, "tsconfig.json"), "{}");
  writeFileSync(join(cwd, ".editorconfig"), "root=true");
  writeFileSync(join(cwd, "package.json"), JSON.stringify({
    scripts: { build: "tsc", test: "vitest" }, devDependencies: { xo: "1", typescript: "5" },
  }));
  const after = preview({ tier: "S", kind: "library" }, "--root", cwd);
  assert.deepEqual(before.files, after.files);
  assert.equal(run({ ...plan, tooling: { ...tooling, lint: "fake" } }).status, 2);
  assert.equal(run({ ...plan, tooling: { ...tooling, typecheck: "tsd" } }).status, 2);
});
test("a reviewed brief can detect later policy drift without running or overwriting project code", t => {
  const { cwd, run, preview } = fixture(t);
  const input = { kind: "custom", stack: "python", tier: "S", source: "src/shop", policies: [
    { id: "inventory", type: "facade", via: "stock/api", internal: "stock/impl",
      why: "Only inventory may reserve units", owner: "inventory-team" },
    { id: "quantity", type: "check", command: ["check-units", "orders"] },
  ] };
  const plan = preview(input, "--out", "draft");
  assert.ok(plan.tools.includes("check-units"));
  const compare = () => run(input, "--check", "draft");
  assert.equal(compare().status, 0);
  const entry = join(cwd, "draft/scripts/architecture.sh");
  writeFileSync(entry, "touch STAMP\n");
  rmSync(join(cwd, "draft/.gmstack/architecture.ini"));
  const mismatch = compare();
  assert.equal(mismatch.status, 1);
  assert.deepEqual(JSON.parse(mismatch.stdout), {
    missing: [".gmstack/architecture.ini"], changed: ["scripts/architecture.sh"],
  });
  assert.equal(readFileSync(entry, "utf8"), "touch STAMP\n");
  assert.equal(existsSync(join(cwd, "STAMP")), false);
  assert.equal(run(input, "--check", "draft", "--out", "out").status, 2);
  assert.equal(existsSync(join(cwd, "out")), false);
  symlinkSync(entry, join(cwd, "draft/.gmstack/architecture.ini"));
  assert.match(compare().stderr, /symlink/);
});
test("the inspected entry language and local binaries win over declaration files and global tools", t => {
  const { cwd, preview, run } = fixture(t);
  mkdirSync(join(cwd, "src/core"), { recursive: true });
  writeFileSync(join(cwd, "src/index.js"), "export {}");
  writeFileSync(join(cwd, "src/index.d.ts"), "export {}");
  writeFileSync(join(cwd, "tsconfig.json"), '{"compilerOptions":{"checkJs":true}}');
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ devDependencies: { eslint: "9", prettier: "3" } }));
  const brief = { tier: "M", kind: "library" };
  const js = preview(brief, "--root", cwd);
  assert.equal(js.project.stack, "javascript");
  assert.ok(js.commands.typecheck.includes("tsconfig.json"));
  assert.match(js.files["scripts/verify.sh"], /node_modules\/\.bin:\$PATH/);
  writeFileSync(join(cwd, "src/index.ts"), "export {}");
  assert.match(run(brief, "--root", cwd).stderr, /stack/);
  assert.equal(preview({ ...brief, stack: "typescript" }, "--root", cwd).project.stack, "typescript");
  writeFileSync(join(cwd, "bun.lock"), "");
  writeFileSync(join(cwd, "yarn.lock"), "");
  assert.match(run({ ...brief, stack: "javascript" }, "--root", cwd).stderr, /conflicting package manager/);
});
test("onboarding retains Python import contracts alongside new dependency checks", t => {
  const { cwd, preview } = fixture(t);
  mkdirSync(join(cwd, "src/shop"), { recursive: true });
  for (const name of ["core", "cli", "__init__"]) writeFileSync(join(cwd, "src/shop", name + ".py"), "");
  writeFileSync(join(cwd, "pyproject.toml"), "[project]\nname='shop'\n");
  writeFileSync(join(cwd, ".importlinter"), "[importlinter]\nroot_package = shop\n");
  const plan = preview({ tier: "S", kind: "cli" }, "--root", cwd);
  assert.match(plan.files["scripts/architecture.sh"], /--config .importlinter[\s\S]*--config .gmstack\/architecture.ini/);
  assert.equal(plan.files[".importlinter"], undefined);
  assert.ok(plan.review.some(line => line.includes(".importlinter")));
});
test("ambiguous tools and recursive verification scripts are reported before adoption", t => {
  const { cwd, run, preview } = fixture(t);
  mkdirSync(join(cwd, "src/core"), { recursive: true });
  writeFileSync(join(cwd, "src/index.js"), "");
  const brief = { tier: "S", kind: "library" };
  for (const script of ["sh ./scripts/architecture.sh", "sh scripts/verify.sh"]) {
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ scripts: { arch: script } }));
    assert.match(run(brief, "--root", cwd).stderr, /recursive/);
  }
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ scripts: { test: "node check.mjs", lint: "eslint --fix ." } }));
  assert.match(run(brief, "--root", cwd).stderr, /lint/);
  const plan = preview({ ...brief, commands: { lint: ["eslint", "src"] } }, "--root", cwd);
  assert.deepEqual(plan.commands.lint, ["eslint", "src"]);
  assert.deepEqual(plan.commands.test, ["npm", "run", "test"]);
  assert.equal(run({ ...brief, stack: "typescript", tooling: { scripts: ["lint"], lint: "xo" } }).status, 2);
});
test("the init playbook previews project rules before the skeleton and includes a runnable example", t => {
  const { preview } = fixture(t);
  const read = path => readFileSync(new URL("../skills/" + path, import.meta.url), "utf8");
  const flow = read("gm/playbooks/init.md");
  assert.match(flow, /2\. Run the .*blueprint\.mjs[\s\S]*3\. Run the .*skeleton/);
  const skill = read("init/SKILL.md");
  assert.ok(skill.indexOf("references/blueprint.md") >= 0);
  assert.ok(skill.indexOf("references/blueprint.md") < skill.indexOf("## Step 2"));
  const guide = read("init/references/blueprint.md");
  const examples = [guide.match(/<<'JSON'\n([\s\S]*?)\nJSON/)[1], guide.match(/~~~json\n([\s\S]*?)\n~~~/)[1]];
  const [service, domain] = examples.map(text => preview(JSON.parse(text)));
  assert.deepEqual(service.rules[0], { from: "domain", to: "http" });
  assert.match(domain.files["scripts/architecture.sh"], /reserve-atomically/);
});
test("existing formatter and test dependencies take precedence over generic defaults", t => {
  const { cwd, preview, run } = fixture(t);
  mkdirSync(join(cwd, "lib/core"), { recursive: true });
  writeFileSync(join(cwd, "lib/index.mjs"), "export {}");
  writeFileSync(join(cwd, ".editorconfig"), "root=true");
  const brief = { tier: "S", kind: "library" };
  const manifest = (deps, scripts = {}) =>
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ devDependencies: deps, scripts }));
  manifest({ prettier: "3", vitest: "3" });
  const plan = preview(brief, "--root", cwd);
  assert.deepEqual(plan.commands.format, ["prettier", "--check", "lib"]);
  assert.deepEqual(plan.commands.test, ["vitest", "run"]);
  manifest({ jest: "29" });
  assert.deepEqual(preview(brief, "--root", cwd).commands.test, ["jest"]);
  manifest({ jest: "29", vitest: "3" });
  assert.match(run(brief, "--root", cwd).stderr, /commands.test/);
  assert.deepEqual(preview({ ...brief, commands: { test: ["custom"] } }, "--root", cwd).commands.test, ["custom"]);
  manifest({ jest: "29", vitest: "3" }, { test: "npm run all-checks" });
  assert.deepEqual(preview(brief, "--root", cwd).commands.test, ["npm", "run", "test"]);
});
test("explicit commands cannot recursively invoke generated entry points", t => {
  const { run, cwd } = fixture(t);
  const base = { kind: "service", tier: "S", stack: "javascript" };
  for (const changes of [
    { policies: [{ type: "check", id: "loop", command: ["sh", "scripts/verify.sh"] }] },
    { policies: [{ type: "check", id: "loop", command: ["./scripts/architecture.sh"] }] },
    { commands: { test: ["sh", "-c", "echo starting && sh ./scripts/verify.sh"] } },
    { ci: { host: "github", setup: ["sh", "scripts/gmstack-setup.sh"] } },
  ]) {
    const result = run({ ...base, ...changes }, "--out", "preview");
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /recursive/);
    assert.equal(existsSync(join(cwd, "preview")), false);
  }
});
test("the replay binds its observations to the cases, factory probe and driver", t => {
  const { cwd } = fixture(t);
  const dir = fileURLToPath(new URL("../evals/blueprint/", import.meta.url));
  const names = ["cases.mjs", "replay.mjs", "check_factory.py"];
  for (const name of names) writeFileSync(join(cwd, name), readFileSync(join(dir, name)));
  const digest = () => {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e",
      "import {studyDigest} from './cases.mjs'; console.log(studyDigest());"], { cwd, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout.trim(), /^[a-f0-9]{64}$/);
    return result.stdout.trim();
  };
  const original = digest();
  for (const name of names) {
    const file = join(cwd, name);
    const bytes = readFileSync(file);
    writeFileSync(file, "\n", { flag: "a" });
    assert.notEqual(digest(), original, name);
    writeFileSync(file, bytes);
    assert.equal(digest(), original);
  }
});
test("a policy may lint the entry without executing it", t => {
  const { preview } = fixture(t);
  for (const command of [["shellcheck", "scripts/verify.sh"], ["sh", "-n", "./scripts/architecture.sh"]]) {
    const plan = preview({ tier: "S", kind: "custom", stack: "go",
      policies: [{ id: "check-shell", type: "check", command }] });
    assert.deepEqual(plan.policies[0].command, command);
  }
});
test("existing package scripts can inspect generated files but cannot call them recursively", t => {
  const { cwd, preview, run } = fixture(t);
  mkdirSync(join(cwd, "src/core"), { recursive: true });
  writeFileSync(join(cwd, "src/index.js"), "export {}");
  const brief = { tier: "S", kind: "library" };
  const setLint = lint => writeFileSync(join(cwd, "package.json"), JSON.stringify({ scripts: { lint } }));
  for (const lint of ["shellcheck scripts/verify.sh", "sh -n ./scripts/architecture.sh",
    "shellcheck scripts/verify.sh && sh -n scripts/dependency-graph.sh"]) {
    setLint(lint);
    assert.deepEqual(preview(brief, "--root", cwd).commands.lint, ["npm", "run", "lint"]);
  }
  for (const lint of ["sh -n scripts/verify.sh && sh scripts/verify.sh",
    "shellcheck scripts/architecture.sh; ./scripts/architecture.sh", "bash scripts/verify.sh"]) {
    setLint(lint);
    assert.match(run(brief, "--root", cwd).stderr, /recursive/);
  }
});
