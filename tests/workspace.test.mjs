import "./git-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, symlinkSync, appendFileSync, existsSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { render } from "../skills/init/scripts/verify-template.mjs";
import { candidateId } from "../skills/gm/scripts/candidate.mjs";
import { verificationScript } from "../skills/init/scripts/project.mjs";
import { reportProblem } from "../skills/verify/scripts/report.mjs";
import { dependencyOrder } from "../skills/verify/scripts/workspace-plan.mjs";

const script = fileURLToPath(new URL("../skills/verify/scripts/workspace.mjs", import.meta.url));
const api = "packages/api", lib = "packages/lib", app = "apps/web", other = "apps/other";
const config = { version: 1, packages: [
  { path: app, dependsOn: [api] }, { path: api, dependsOn: [lib] },
  { path: lib, dependsOn: [] }, { path: other, dependsOn: [] },
] };

function fixture(t) {
  const temp = mkdtempSync(join(tmpdir(), "gm workspace-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const cwd = join(temp, "work");
  const file = path => join(cwd, path);
  const put = (path, text) => {
    mkdirSync(dirname(file(path)), { recursive: true });
    writeFileSync(file(path), text);
  };
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const calls = join(temp, "calls");
  writeFileSync(join(temp, "gitleaks"), '#!/bin/sh\necho "scan $1" >> "$CALLS"\n[ ! -f fail-scan ]\n', { mode: 0o700 });
  const env = { ...process.env, PATH: temp + ":" + process.env.PATH, CALLS: calls };
  put(".gmstack/workspace.json", JSON.stringify(config));
  const entry = (path, custom) => put(path + "/scripts/verify.sh", render({
    tier: "S", format: ["true"], lint: ["true"], typecheck: ["true"], build: null,
    test: ["sh", "-c", 'echo "$PWD" >> "$CALLS"; test ! -e fail'],
    arch: ["true"], "secret-scan": custom ?? ["gmstack_scan"],
  }));
  for (const path of [".", lib, api, app, other]) {
    entry(path);
    put(path + "/index.js", "export default 1;");
  }
  git("init", "-q");
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.test", "commit", "-qm", "initial");
  const run = (...args) => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: "utf8" });
    return { ...r, data: r.stdout && JSON.parse(r.stdout) };
  };
  return { cwd, env, put, file, entry, git, run, calls: () => existsSync(calls) ? readFileSync(calls, "utf8") : "" };
}

test("incremental verification selects transitive consumers and always runs root last", t => {
  const { put, git, run, calls } = fixture(t);
  put(lib + "/index.js", "changed");
  git("add", lib);
  put(lib + "/index.js", "export default 1;");
  const plan = run("plan", "--since", "HEAD");
  assert.equal(plan.status, 0, plan.stderr);
  assert.deepEqual(plan.data.selected, [lib, api, app, "."]);
  assert.equal(calls(), "");
  const r = run("run", "--since", "HEAD");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.equal(r.data.mode, "incremental");
  assert.deepEqual(r.data.results.map(item => item.path), [lib, api, app, "."]);
  assert.equal(calls().match(/scan dir/g)?.length, 1);
  assert.equal(run("check").status, 1, "incremental cannot be reused as full");
  assert.equal(run("check", "--since", "HEAD").status, 0);
  put("shared.conf", "shared");
  assert.equal(run("plan", "--since", "HEAD").data.selected.length, 5);
});

test("a full run validates logs, candidate, profile and latest attempt across sessions", t => {
  const { run, put, file, calls } = fixture(t);
  const full = run("run", "--profile", "toolset-v1");
  assert.equal(full.status, 0, full.stderr + full.stdout);
  const log = file(full.data.results[0].log);
  const body = readFileSync(log, "utf8");
  assert.match(body, /PENDING/);
  assert.ok(reportProblem("gmstack-verify/v1 tier=S build=skip arch=run", body));
  const original = calls();
  assert.equal(run("check", "--profile", "toolset-v2").status, 1);
  const reused = run("run", "--reuse", "--profile", "toolset-v1");
  assert.equal(reused.status, 0, reused.stderr);
  assert.equal(reused.data.reused, true);
  assert.equal(calls(), original);
  appendFileSync(log, "edited");
  assert.equal(run("check", "--profile", "toolset-v1").status, 1);
  writeFileSync(log, body);
  put(api + "/index.js", "changed");
  assert.equal(run("check", "--profile", "toolset-v1").status, 1);
  put(api + "/index.js", "export default 1;");
  put(api + "/fail", "1");
  const failed = run("run", "--profile", "toolset-v1");
  assert.equal(failed.status, 1);
  assert.equal(failed.data.results.length, 5);
  rmSync(file(api + "/fail"));
  assert.equal(run("check", "--profile", "toolset-v1").status, 1);
  assert.equal(run("run", "--reuse").status, 2);
});

test("custom scanners run separately and a root failure blocks every deferred result", t => {
  const { run, put, entry, calls } = fixture(t);
  entry(other, ["sh", "-c", 'echo custom >> "$CALLS"']);
  put("fail-scan", "1");
  const r = run("run");
  assert.equal(r.status, 1);
  assert.match(calls(), /custom/);
  assert.equal(r.data.results.find(row => row.path === other).deferred, false);
  assert.equal(r.data.results.at(-1).exit, 1);
  assert.equal(r.data.ok, false);
});

test("invalid paths, cycles, unknown revisions and symlinked packages fail before execution", t => {
  const { run, put, file, calls } = fixture(t);
  assert.equal(run("run", "--since", "missing-revision").status, 2);
  symlinkSync("lib", file("packages/alias"));
  for (const packages of [
    [{ path: "../outside", dependsOn: [] }], [{ path: "packages/alias", dependsOn: [] }],
    [{ path: lib, dependsOn: ["unknown"] }], [{ path: lib, dependsOn: [lib] }],
    [{ path: api, dependsOn: [lib] }, { path: lib, dependsOn: [api] }],
    [{ path: api, dependsOn: [] }, { path: api, dependsOn: [] }],
  ]) {
    put(".gmstack/workspace.json", JSON.stringify({ version: 1, packages }));
    assert.equal(run("run").status, 2);
  }
  assert.equal(calls(), "");
});

test("workspace reuse rejects edited commands, duplicated logs and an interrupted latest attempt", t => {
  const { run, put, file, calls } = fixture(t);
  const first = run("run", "--profile", "ci-42");
  assert.equal(first.status, 0, first.stderr);
  const record = first.data.record;
  const previous = calls();
  put(record, JSON.stringify({ ...first.data, "private-unexpected-field": true }));
  const unknown = run("check", "--profile", "ci-42");
  assert.equal(unknown.status, 1);
  assert.match(unknown.data.problem, /Unexpected fields/);
  assert.doesNotMatch(unknown.stdout + unknown.stderr, /private-unexpected-field/);
  const edited = structuredClone(first.data);
  edited.results[0].command = ["echo", "ignored"];
  put(record, JSON.stringify(edited));
  assert.equal(run("check", "--profile", "ci-42").status, 1);
  const duplicate = structuredClone(first.data);
  Object.assign(duplicate.results[1], { log: duplicate.results[0].log, digest: duplicate.results[0].digest });
  put(record, JSON.stringify(duplicate));
  assert.equal(run("check", "--profile", "ci-42").status, 1);
  put(record, JSON.stringify(first.data));
  assert.equal(run("check", "--profile", "ci-42").status, 0);
  rmSync(file(first.data.results[0].log));
  assert.equal(run("check", "--profile", "ci-42").status, 1);
  put(".gmstack/reports/workspace-latest.json", JSON.stringify({
    record: ".gmstack/reports/workspace-00000000-0000-4000-8000-000000000000.json",
  }));
  assert.equal(run("check", "--profile", "ci-42").status, 1);
  assert.equal(calls(), previous);
});

test("protect user-owned pointers and detect in-run writes even for otherwise passing scripts", t => {
  const { run, put, file, calls, entry } = fixture(t);
  const pointer = ".gmstack/reports/workspace-latest.json";
  put(pointer, "local user file");
  assert.equal(run("run").status, 2);
  assert.equal(readFileSync(file(pointer), "utf8"), "local user file");
  assert.equal(calls(), "");
  rmSync(file(pointer));
  entry(app, ["sh", "-c", "echo changed > index.js"]);
  const unstable = run("run");
  assert.equal(unstable.status, 1);
  assert.match(unstable.data.problem, /candidate/);
});

test("package metadata adds local consumers and manifest changes trigger a full selection", t => {
  const { run, put, git } = fixture(t);
  put(lib + "/package.json", JSON.stringify({ name: "@demo/lib" }));
  put(other + "/package.json", JSON.stringify({ name: "other", dependencies: { "@demo/lib": "workspace:*" } }));
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.test", "commit", "-qm", "deps");
  put(lib + "/untracked.js", "new");
  const changed = run("plan", "--since", "HEAD");
  assert.equal(changed.status, 0, changed.stderr);
  assert.ok(changed.data.selected.includes(other));
  put(other + "/package.json", "{}");
  assert.equal(run("plan", "--since", "HEAD").data.reason, "dependency metadata changed");
});

test("a delivery report must match the latest full workspace run and all package logs", t => {
  const checker = join(dirname(script), "check-report.mjs");
  const { cwd, env, run, put, file } = fixture(t);
  const output = ".gmstack/reports/observed.json";
  function check(text, status) {
    put(output, text);
    const result = spawnSync(process.execPath, [checker, output], { cwd, env, encoding: "utf8" });
    assert.equal(result.status, status, result.stdout + result.stderr);
  }
  const full = run("run", "--profile", "ci-v1");
  check(full.stdout, 0);
  check(readFileSync(file(full.data.results.at(-1).log)), 1);
  check(run("check", "--profile", "ci-v1").stdout, 1);
  check(run("run", "--profile", "ci-v1", "--reuse").stdout, 0);
  check(JSON.stringify({ ...full.data, results: full.data.results.slice(1) }), 1);
  check(run("run", "--since", "HEAD").stdout, 1);
  check(full.stdout, 1);
  const next = run("run");
  check(next.stdout, 0);
  rmSync(file(next.data.results[0].log));
  check(next.stdout, 1);
});

test("feature run and reuse respect all workspace packages, the requested profile and log integrity", t => {
  const { cwd, env, file } = fixture(t);
  const cli = fileURLToPath(new URL("../skills/gm/scripts/flow.mjs", import.meta.url));
  env.GMSTACK_VERIFY_PROFILE = "ci-v1";
  function flow(status, ...args) {
    const result = spawnSync(process.execPath, [cli, "feature", ...args], { cwd, env, encoding: "utf8" });
    assert.equal(result.status, status, result.stdout + result.stderr);
    return result.stdout ? JSON.parse(result.stdout) : result.stderr;
  }
  flow(0, "start", "demo", "--author", "me", "--ac", "ui:probe:homepage", "--profile", "ci-v1");
  const run = (status, revision, ...command) => flow(status, "run", "demo", "verify", "--request", "try" + revision,
    "--revision", String(revision), "--", ...command);
  assert.match(run(1, 0, "sh", "scripts/verify.sh").evidence.reportProblem, /workspace/);
  const command = [process.execPath, script, "run"];
  assert.match(run(1, 1, ...command, "--since", "HEAD").evidence.reportProblem, /full workspace/);
  assert.match(run(1, 2, ...command).evidence.reportProblem, /profile/);
  command.push("--profile", "ci-v1");
  const { evidence } = run(0, 3, ...command);
  const reuse = ["reuse", "demo", "--request", "try3", "--", ...command];
  flow(0, ...reuse);
  const { results } = JSON.parse(readFileSync(evidence.log, "utf8"));
  appendFileSync(file(results[0].log), "drift");
  flow(1, ...reuse);
  assert.ok(flow(1, "check", "demo").blockers.some(b => b.code === "verify_failed"));
});

test("ignored workspace declarations, broken policies and tier drift are rejected before running tools", t => {
  const { run, put, file, git, calls } = fixture(t);
  put(lib + "/CHECKLIST.md", "- Tier: M\n");
  assert.match(run("run").stderr, /tier differs/);
  put(lib + "/CHECKLIST.md", "- Tier: S\n");
  const path = lib + "/scripts/verify.sh";
  const source = readFileSync(file(path), "utf8");
  put(path, source.replace("arch=run", "arch=skip"));
  assert.match(run("run").stderr, /disabled/);
  put(path, source);
  git("rm", "-q", "--cached", ".gmstack/workspace.json");
  put(".gitignore", ".gmstack/\n");
  assert.match(run("run").stderr, /ignored workspace input/);
  assert.equal(calls(), "");
});

test("editing the built-in scanner disables sharing even when the function name matches", t => {
  const { run, put, file, calls } = fixture(t);
  const path = lib + "/scripts/verify.sh";
  put(path, readFileSync(file(path), "utf8").replace("gmstack_scan() (", 'gmstack_scan() (\n  echo specialized >> "$CALLS"'));
  const result = run("run");
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.equal(result.data.results[0].deferred, false);
  assert.match(calls(), /specialized/);
  assert.equal(calls().match(/scan dir/g).length, 2);
});

test("copied worktrees cannot inherit workspace results from the original location", t => {
  const { run, cwd } = fixture(t);
  const result = run("run", "--profile", "ci");
  assert.equal(result.status, 0, result.stderr);
  const other = cwd + "-copy";
  cpSync(cwd, other, { recursive: true });
  const check = run("check", "--root", other, "--profile", "ci");
  assert.equal(check.status, 1);
  assert.match(check.data.problem, /worktree/);
});

test("workspace planning uses a bounded number of Git processes and handles scoped and Unicode paths", t => {
  const { cwd, env, run, put, entry } = fixture(t);
  const paths = ["modules/@example/应用 A", ...Array.from({ length: 32 }, (_, i) => "modules/lib-" + i)];
  for (const path of paths) entry(path);
  put(".gmstack/workspace.json", JSON.stringify({ version: 1, packages: paths.map(path => ({ path, dependsOn: [] })) }));
  const bin = dirname(cwd);
  env.GIT_CALLS = join(bin, "git-calls");
  env.ORIGINAL_PATH = process.env.PATH;
  writeFileSync(join(bin, "git"), '#!/bin/sh\necho call >>"$GIT_CALLS"\nPATH="$ORIGINAL_PATH" exec git "$@"\n', { mode: 0o755 });
  const plan = run("plan");
  assert.equal(plan.status, 0, plan.stderr);
  assert.deepEqual(plan.data.selected, [...paths, "."]);
  assert.ok(readFileSync(env.GIT_CALLS, "utf8").trim().split("\n").length <= 4);
});

test("workspace planning refuses overlapping, nested or malformed packages even before selection", t => {
  const { put, run, calls } = fixture(t);
  for (const pair of [["packages", lib], [lib, "packages"]]) {
    put(".gmstack/workspace.json", JSON.stringify({ version: 1, packages: pair.map(path => ({ path, dependsOn: [] })) }));
    assert.match(run("plan").stderr, /Overlapping/);
  }
  put(".gmstack/workspace.json", JSON.stringify(config));
  put(lib + "/go.sum", "dependency metadata");
  assert.equal(run("plan", "--since", "HEAD").data.reason, "dependency metadata changed");
  put(other + "/package.json", '{"dependencies":["invalid"]}');
  assert.match(run("run", "--since", "HEAD").stderr, /Invalid dependencies/);
  put(other + "/package.json", "{}");
  put(other + "/.git", "gitdir: elsewhere");
  assert.match(run("run", "--since", "HEAD").stderr, /same worktree/);
  assert.equal(calls(), "");
});

test("package-specific scan configuration outside the built-in function stays effective", t => {
  const { run, put, file, cwd } = fixture(t);
  const path = app + "/scripts/verify.sh";
  const override = "export GITLEAKS_CONFIG=config.local.toml";
  put(path, readFileSync(file(path), "utf8").replace("set -u", "set -u\n" + override));
  writeFileSync(join(dirname(cwd), "gitleaks"), '#!/bin/sh\n[ "$GITLEAKS_CONFIG" != config.local.toml ]\n');
  const result = run("run");
  assert.equal(result.status, 1, result.stderr);
  const affected = result.data.results.find(item => item.path === app);
  assert.equal(affected.deferred, false);
  assert.match(affected.problem, /secret-scan/);
  assert.equal(result.data.results.at(-1).exit, 0);
});

test("standard guarded entries can share scans until a package shadows the scanner", t => {
  const { run, put, file, cwd } = fixture(t);
  const script = verificationScript({ stack: "javascript", tier: "M" }, {
    format: ["true"], lint: ["true"], typecheck: ["true"], build: null,
    test: ["printf", "%s", "it's a test"], arch: null, "secret-scan": ["gmstack_scan"],
  });
  put(lib + "/scripts/verify.sh", script);
  const first = run("run");
  assert.equal(first.status, 0, first.stderr + first.stdout);
  assert.equal(first.data.results[0].deferred, true);
  mkdirSync(file(lib + "/node_modules/.bin"), { recursive: true });
  writeFileSync(join(cwd, lib, "node_modules/.bin/gitleaks"), "#!/bin/sh\nexit 42\n", { mode: 0o755 });
  const override = run("run");
  assert.equal(override.status, 1, override.stderr);
  assert.equal(override.data.results[0].deferred, false);
  assert.match(override.data.results[0].problem, /secret-scan/);
});

test("parallel verification overlaps independent packages, waits for dependencies and scans root last", t => {
  const { cwd, run, env, file, put, calls } = fixture(t);
  const probe = join(dirname(cwd), "overlap.mjs");
  // A handshake proves concurrency without relying on performance thresholds.
  writeFileSync(probe, [
    'import { appendFileSync, readFileSync } from "node:fs";',
    'const path = process.argv[2], file = process.env.CALLS;',
    'appendFileSync(file, "start " + path + "\\n");',
    'const peers = ' + JSON.stringify([lib, other]) + ';',
    'if (peers.includes(path)) {',
    '  const stop = Date.now() + 10000;',
    '  while (!peers.every(name => readFileSync(file, "utf8").includes("start " + name + "\\n"))) {',
    '    if (Date.now() > stop) process.exit(4);',
    '    await new Promise(resolve => setTimeout(resolve, 10));',
    '  }',
    '}',
    'appendFileSync(file, "done " + path + "\\n");',
  ].join("\n"));
  const extra = ["one", "two", "three"];
  put(".gmstack/workspace.json", JSON.stringify({
    version: 1, packages: [...config.packages, ...extra.map(path => ({ path, dependsOn: [] }))],
  }));
  const order = [lib, api, app, other, ...extra, "."];
  for (const path of order) {
    put(path + "/scripts/verify.sh", render({
      tier: "S", format: ["true"], lint: ["true"], typecheck: ["true"], build: null,
      test: ["node", probe, path], arch: ["true"], "secret-scan": ["gmstack_scan"],
    }));
  }
  const args = ["--profile", "workers", "--jobs", "2"];
  const full = run("run", ...args);
  assert.equal(full.status, 0, full.stderr + full.stdout);
  assert.equal(full.data.jobs, 2);
  assert.deepEqual(full.data.results.map(row => row.path), order);
  const events = calls().trim().split("\n");
  let active = 0, peak = 0;
  for (const event of events) {
    if (event.startsWith("start ")) peak = Math.max(peak, ++active);
    if (event.startsWith("done ")) active--;
  }
  assert.equal(active, 0);
  assert.equal(peak, 2);
  for (const [before, after] of [[lib, api], [api, app], ...order.slice(0, -1).map(name => [name, "."])]) {
    assert.ok(events.indexOf("done " + before) < events.indexOf("start " + after), events.join(", "));
  }
  assert.equal(events.filter(event => event === "scan dir").length, 1);
  const recorded = calls();
  assert.equal(run("check", ...args).status, 0);
  const serial = run("check", "--profile", "workers");
  assert.equal(serial.status, 1);
  assert.match(serial.data.problem, /inputs: jobs/);
  assert.equal(run("run", ...args, "--reuse").data.reused, true);
  assert.equal(calls(), recorded);
  const report = file(".gmstack/reports/result.json");
  for (const [data, status] of [[full.data, 0], [{ ...full.data, jobs: 3 }, 1], [{ ...full.data, jobs: "2" }, 1]]) {
    writeFileSync(report, JSON.stringify(data));
    const check = spawnSync(process.execPath, [join(dirname(script), "check-report.mjs"), report], { cwd, env, encoding: "utf8" });
    assert.equal(check.status, status, check.stderr);
  }
});

test("parallel attempts retain failed packages, selected consumers, evidence order and exit status", t => {
  const { run, put, calls } = fixture(t);
  for (const value of ["0", "-1", "2.5", "1e2", "", "9007199254740992"]) {
    assert.equal(run("run", "--jobs=" + value).status, 2, value);
  }
  assert.equal(calls(), "");
  put(api + "/fail", "deliberate");
  const args = ["--since", "HEAD", "--jobs", "3"];
  const plan = run("plan", ...args);
  assert.equal(plan.status, 0, plan.stderr);
  assert.deepEqual(plan.data.selected, [api, app, "."]);
  assert.equal(plan.data.jobs, 3);
  const failed = run("run", ...args);
  assert.equal(failed.status, 1, failed.stderr);
  assert.deepEqual(failed.data.results.map(row => [row.path, row.exit]), [[api, 1], [app, 3], [".", 0]]);
  assert.match(failed.data.results[0].problem, /test/);
  assert.equal(run("check", ...args).status, 1);
  assert.equal(calls().match(/scan dir/g).length, 1);
});

test("serial runs retain the previous shape and a different worker limit forces a fresh run", t => {
  const { run, calls } = fixture(t);
  const args = ["--profile", "local"];
  const first = run("run", ...args, "--jobs", "1");
  assert.equal(first.status, 0, first.stderr);
  assert.ok(!Object.hasOwn(first.data, "jobs"));
  assert.equal(run("run", ...args, "--reuse").data.reused, true);
  const prior = calls();
  assert.match(run("check", ...args, "--jobs", "2").data.problem, /inputs: jobs/);
  const next = run("run", ...args, "--jobs", "2", "--reuse");
  assert.equal(next.status, 0, next.stderr);
  assert.equal(next.data.reused, undefined);
  assert.notEqual(prior, calls());
  assert.equal(next.data.jobs, 2);
});

test("large workspace records have a separate limit and must still refer to regular files", t => {
  const { run, put, file } = fixture(t);
  const { data } = run("run");
  const original = JSON.stringify(data);
  put(data.record, original.padEnd(1024 * 1024 + 50));
  assert.equal(run("check").status, 0);
  put(data.record, original.padEnd(16 * 1024 * 1024 + 1));
  assert.match(run("check").data.problem, /exceeds 16 MiB/);
  put(data.record + ".saved", original);
  rmSync(file(data.record));
  symlinkSync(file(data.record + ".saved"), file(data.record));
  assert.match(run("check").data.problem, /symlink/);
});

test("local aliases and relative workspace imports include their consumers in incremental checks", t => {
  const { run, put, git } = fixture(t);
  put(".gmstack/workspace.json", JSON.stringify({ version: 1, packages: [
    { path: app, dependsOn: [] }, { path: api, dependsOn: [] },
    { path: lib, dependsOn: [] }, { path: other, dependsOn: [] },
  ] }));
  put(lib + "/package.json", JSON.stringify({ name: "@demo/lib" }));
  put(api + "/package.json", JSON.stringify({ name: "api", devDependencies: { alias: "workspace:@demo/lib@^" } }));
  put(app + "/package.json", JSON.stringify({ name: "app", optionalDependencies: { renamed: "workspace:../../packages/api" } }));
  const save = () => {
    git("add", ".");
    git("-c", "user.name=Fixture", "-c", "user.email=test@example.test", "commit", "-qm", "declarations");
    put(lib + "/index.js", "export default 2;");
  };
  for (const spec of ["file:../../packages/lib/", "link:../../packages/lib", "portal:../../packages/lib", "workspace:@demo/lib@*"]) {
    put(other + "/package.json", JSON.stringify({ name: "other", peerDependencies: { "other-name": spec } }));
    save();
    const plan = run("plan", "--since", "HEAD", "--jobs", "3");
    assert.equal(plan.status, 0, plan.stderr);
    assert.deepEqual(plan.data.selected, [lib, api, app, other, "."]);
    assert.deepEqual(plan.data.dependencies[other], [lib]);
    assert.equal(plan.data.reason, "changed packages and consumers");
    put(lib + "/index.js", "export default 1;");
  }
});

test("uncertain local dependencies expand the scope and alias cycles fail before launch", t => {
  const { run, put, file, git, calls } = fixture(t);
  put(lib + "/package.json", JSON.stringify({ name: "library", dependencies: { dep: "workspace:unknown@*" } }));
  put(app + "/package.json", JSON.stringify({ name: "app" }));
  put(other + "/package.json", JSON.stringify({ name: "other", dependencies: { external: "link:../../external" } }));
  symlinkSync("missing", file("external"));
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.test", "commit", "-qm", "deps");
  put(other + "/new.js", "new");
  const plan = run("plan", "--since", "HEAD");
  assert.equal(plan.status, 0, plan.stderr);
  assert.equal(plan.data.mode, "incremental");
  assert.equal(plan.data.reason, "unresolved local dependency");
  assert.deepEqual(plan.data.selected, [lib, api, app, other, "."]);
  put(lib + "/package.json", JSON.stringify({ name: "library", dependencies: { dep: "workspace:app@*" } }));
  assert.match(run("run", "--jobs", "2").stderr, /cycle/);
  put(lib + "/package.json", JSON.stringify({ name: "library", peerDependencies: { bad: {} } }));
  assert.match(run("plan").stderr, /Invalid peerDependencies/);
  assert.equal(calls(), "");
});

test("deep workspace graphs preserve declaration order and diagnose late cycles without recursion", () => {
  const paths = Array.from({ length: 20000 }, (_, i) => "packages/p" + i);
  const deps = new Map(paths.map((path, i) => [path, i ? [paths[i - 1]] : []]).reverse());
  deps.set("consumer", [paths[10], paths[0]]);
  assert.deepEqual([...dependencyOrder(deps).keys()], [...paths, "consumer"]);
  deps.set(paths[0], [paths[5]]);
  assert.throws(() => dependencyOrder(deps), /Workspace cycle at packages\/p5/);
});

test("incremental planning includes executable changes hidden by local Git settings",
  { skip: process.platform === "win32" }, t => {
    const { git, file, put, run } = fixture(t);
    git("config", "core.filemode", "false");
    put(other + "/index.js", "changed");
    chmodSync(file(lib + "/index.js"), 0o755);
    const result = run("plan", "--since", "HEAD");
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.data.selected, [lib, api, app, other, "."]);
    assert.equal(git("config", "core.filemode"), "false");
  });

test("ignored dependency files invalidate reuse even when the tracked candidate is unchanged", t => {
  const { file, put, run, calls } = fixture(t);
  put(".git/info/exclude", "go.mod\n");
  put(lib + "/go.mod", "module example.test/lib\n");
  const script = lib + "/scripts/verify.sh";
  const text = readFileSync(file(script), "utf8").replace("test ! -e fail", "grep -q example.test/lib go.mod");
  assert.match(text, /grep -q/);
  put(script, text);
  const args = ["--profile", "toolset-v1"];
  const first = run("run", ...args);
  assert.equal(first.status, 0, first.stderr + first.stdout);
  assert.equal(run("run", ...args, "--reuse").data.reused, true);
  const before = calls();
  put(lib + "/go.mod", "module private-change\n");
  const checked = run("check", ...args);
  assert.equal(calls(), before);
  const retry = run("run", ...args, "--reuse");
  assert.notEqual(calls(), before);
  const fresh = run("run", ...args);
  assert.equal(fresh.status, 1, fresh.stdout);
  assert.equal(checked.status, 1, "changed ignored manifest must invalidate the old report");
  assert.match(checked.data.problem, /localInputs/);
  assert.equal(retry.status, 1, "the command must observe the same failure as a fresh run");
  assert.ok(!retry.data.reused);
  assert.deepEqual(retry.data.results.map(r => r.exit), fresh.data.results.map(r => r.exit));
  assert.doesNotMatch(retry.stdout + retry.stderr, /private-change/);
});

test("incremental checks expand for ignored metadata, preserving visible changes and profile identity", t => {
  const { run, put, file, git, calls } = fixture(t);
  put(".git/info/exclude", "pyproject.toml\nrequirements*.txt\npnpm-lock.yaml\ngo.work\nPipfile.lock\n.gitleaks.toml\n");
  put(other + "/index.js", "local");
  const baseline = run("plan", "--since", "HEAD");
  assert.deepEqual(baseline.data.selected, [other, "."]);
  assert.equal(baseline.data.localInputs, undefined);
  const names = ["go.work", ".gitleaks.toml", lib + "/pyproject.toml", app + "/requirements-dev.txt",
    api + "/Pipfile.lock", app + "/pnpm-lock.yaml"];
  for (const name of names) put(name, name.includes("lock") ? "x".repeat(1200000) : "ignored input");
  const full = run("plan", "--since", "HEAD");
  assert.equal(full.status, 0, full.stderr);
  assert.deepEqual(full.data.selected, [lib, api, app, other, "."]);
  assert.match(full.data.reason, /ignored/);
  assert.deepEqual(full.data.localInputs.paths, [...names].sort());
  assert.match(full.data.localInputs.digest, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(full.stdout, /ignored input/);
  put("go.work", "changed");
  assert.notEqual(run("plan").data.localInputs.digest, full.data.localInputs.digest);
  git("add", "-f", "--", ...names);
  const tracked = run("plan", "--since", "HEAD");
  assert.equal(tracked.data.localInputs, undefined);
  assert.equal(tracked.data.reason, "dependency metadata changed");
  assert.equal(calls(), "");
  for (const path of names) assert.ok(existsSync(file(path)));
});

test("local dependency inputs reject linked files before starting a workspace command", t => {
  const { run, put, file, calls } = fixture(t);
  put(".git/info/exclude", "go.work\n");
  symlinkSync("index.js", file("go.work"));
  const result = run("run");
  assert.equal(result.status, 2);
  assert.match(result.stderr, /go\.work/);
  assert.equal(calls(), "");
});

test("delivery rejects added, changed or removed local inputs, including changes during a run", t => {
  const { cwd, env, run, put, file } = fixture(t);
  put(".git/info/exclude", "go.work\n.gitleaksignore\n");
  const checker = join(dirname(script), "check-report.mjs");
  const output = ".gmstack/reports/observed.json";
  const check = status => {
    const result = spawnSync(process.execPath, [checker, output], { cwd, env, encoding: "utf8" });
    assert.equal(result.status, status, result.stdout + result.stderr);
  };
  put(output, run("run").stdout);
  check(0);
  put(".gitleaksignore", "fixture\n");
  check(1);
  put(output, run("run").stdout);
  check(0);
  put(".gitleaksignore", "changed\n");
  check(1);
  rmSync(file(".gitleaksignore"));
  check(1);
  assert.match(run("check").data.problem, /localInputs/);
  const entry = "scripts/verify.sh";
  put(entry, readFileSync(file(entry), "utf8").replace("test ! -e fail", "echo changed > go.work"));
  const updated = run("run");
  assert.equal(updated.status, 1, updated.stdout);
  assert.ok(updated.data.results.every(item => !item.problem));
  assert.match(updated.data.problem, /localInputs/);
});

test("discovery creates a reviewable draft without a config and never invokes package commands", t => {
  const { git, file, entry, put, run, calls } = fixture(t);
  rmSync(file(".gmstack/workspace.json"));
  put(lib + "/package.json", JSON.stringify({ name: "@example/lib" }));
  put(api + "/package.json", JSON.stringify({ name: "api", dependencies: { lib: "workspace:@example/lib@*" } }));
  put(app + "/package.json", JSON.stringify({ dependencies: { api: "file:../../packages/api" } }));
  put(other + "/go.mod", "module example.test/other");
  entry("tools/示例 A");
  put("fixtures/manifest/package.json", '{"name":"fixture"}');
  put("manual/pyproject.toml", "[project]\n");
  put("manual/scripts/verify.sh", 'echo "unexpected" >> "$CALLS"\n');
  put("reports/archived/scripts/verify.sh", "old script");
  put(".git/info/exclude", "/ignored/\n");
  entry("ignored");
  const before = git("status", "--porcelain=v1", "-uall");
  assert.match(run("plan").stderr, /workspace\.mjs discover/);
  const preview = run("discover");
  assert.equal(preview.status, 0, preview.stderr + preview.stdout);
  assert.equal(preview.data.mode, "discovery");
  assert.equal(preview.data.configured, false);
  assert.equal(preview.data.ok, undefined);
  assert.deepEqual(preview.data.added, [other, app, api, lib, "tools/示例 A"]);
  assert.deepEqual(preview.data.unmapped, ["fixtures/manifest"]);
  assert.deepEqual(preview.data.custom, ["manual"]);
  assert.deepEqual(preview.data.draft, { version: 1,
    packages: preview.data.added.map(path => ({ path, dependsOn: [] })) });
  assert.deepEqual(preview.data.dependencies[api], [lib]);
  assert.deepEqual(preview.data.dependencies[app], [api]);
  assert.equal(calls(), "");
  assert.equal(git("status", "--porcelain=v1", "-uall"), before);
  assert.equal(existsSync(file(".gmstack/workspace.json")), false);
  assert.equal(existsSync(file(".gmstack/reports")), false);
  put(".gmstack/workspace.json", JSON.stringify(preview.data.draft));
  const plan = run("plan");
  assert.equal(plan.status, 0, plan.stderr);
  assert.deepEqual(plan.data.dependencies, preview.data.dependencies);
  assert.deepEqual(run("discover").data.added, []);
});

test("discovery keeps existing order, explicit edges and local inputs when adding a package", t => {
  const { cwd, put, file, git, run, entry, calls } = fixture(t);
  const existing = readFileSync(file(".gmstack/workspace.json"), "utf8");
  entry("more/new");
  put("more/new/package.json", '{"dependencies":{"x":"workspace:unknown@*"}}');
  git("add", "more");
  put(".git/info/exclude", "go.work\n");
  put("go.work", "local setting");
  const r = run("discover", "--root", cwd);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.data.configured, true);
  assert.deepEqual(r.data.draft.packages, [...config.packages, { path: "more/new", dependsOn: [] }]);
  assert.deepEqual(r.data.dependencies[app], [api]);
  assert.equal(r.data.unresolved, true);
  assert.deepEqual(r.data.localInputs.paths, ["go.work"]);
  assert.equal(readFileSync(file(".gmstack/workspace.json"), "utf8"), existing);
  assert.equal(calls(), "");
  for (const args of [["--since", "HEAD"], ["--jobs", "1"], ["--profile", "ci"], ["--reuse"]]) {
    assert.equal(run("discover", ...args).status, 2);
  }
});

test("discovery distinguishes missing onboarding steps from invalid or unsafe inputs", t => {
  const { cwd, file, entry, put, run, calls } = fixture(t);
  rmSync(file(".gmstack/workspace.json"));
  for (const { path } of config.packages) rmSync(file(path + "/scripts/verify.sh"));
  put(other + "/go.mod", "module example.org/test");
  const empty = run("discover");
  assert.equal(empty.status, 1, empty.stderr);
  assert.deepEqual(empty.data.unmapped, [other]);
  assert.equal(empty.data.draft, null);
  assert.match(empty.data.problem, /package/i);
  entry(app);
  rmSync(file("scripts/verify.sh"));
  const missing = run("discover");
  assert.equal(missing.status, 1, missing.stderr);
  assert.match(missing.data.problem, /root.*verify\.sh/i);
  entry(".");
  symlinkSync(file("scripts/verify.sh"), file(lib + "/scripts/verify.sh"));
  const linked = run("discover");
  assert.equal(linked.status, 2);
  assert.match(linked.stderr, /symlink/i);
  assert.equal(linked.stdout, "");
  rmSync(file(lib + "/scripts/verify.sh"));
  entry(app + "/nested");
  assert.match(run("discover").stderr, /Overlapping/);
  rmSync(file(app + "/nested"), { recursive: true });
  put(".gmstack/workspace.json", '{"version":1,"packages":[],"private":"must-not-echo"}');
  const malformed = run("discover");
  assert.equal(malformed.status, 2);
  assert.equal(malformed.stdout, "");
  assert.doesNotMatch(malformed.stderr, /must-not-echo/);
  assert.equal(run("discover", "--root", join(cwd, app)).status, 2);
  assert.equal(calls(), "");
});

test("discovery surfaces unsupported names and ignored or tracked workspace storage", t => {
  const { entry, run, git, put, file, calls } = fixture(t);
  entry(".private/sample");
  const preview = run("discover");
  assert.equal(preview.status, 0, preview.stderr);
  assert.deepEqual(preview.data.unsupported, [".private/sample"]);
  assert.deepEqual(preview.data.draft, config);
  git("rm", "-q", ".gmstack/workspace.json");
  put(".gitignore", "/.gmstack/\n");
  const ignored = run("discover");
  assert.equal(ignored.status, 1, ignored.stderr);
  assert.match(ignored.data.problem, /ignored.*workspace\.json/i);
  assert.equal(existsSync(file(".gmstack/workspace.json")), false);
  put(".gitignore", "");
  put(".gmstack/reports/workspace-latest.json", "{}");
  git("add", ".gmstack/reports/workspace-latest.json");
  const tracked = run("discover");
  assert.equal(tracked.status, 2);
  assert.match(tracked.stderr, /untracked/);
  assert.equal(calls(), "");
});

test("discovery validates generated policies, graph boundaries and cycles before returning a draft", t => {
  const { run, put, entry, file, calls } = fixture(t);
  entry("new");
  put("new/package.json", '{"name":"unit","dependencies":{"client":"workspace:app@*"}}');
  put(app + "/package.json", '{"name":"app","dependencies":{"unit":"workspace:*"}}');
  assert.match(run("discover").stderr, /Workspace cycle/);
  put("new/package.json", '{"name":"unit"}');
  const path = "new/scripts/verify.sh";
  put(path, readFileSync(file(path), "utf8").replace("gmstack-verify/v1", "gmstack-verify/v99"));
  const invalid = run("discover");
  assert.equal(invalid.status, 2);
  assert.match(invalid.stderr, /Invalid verification policy/);
  assert.equal(invalid.stdout, "");
  entry("new");
  put("new/.git", "gitdir: outside\n");
  assert.match(run("discover").stderr, /same worktree/);
  assert.equal(calls(), "");
});

function goWorkspace(t) {
  const fixtureData = fixture(t);
  const { put, git, cwd, env } = fixtureData;
  const draft = { version: 1, packages: [
    { path: app, dependsOn: [api] }, { path: api, dependsOn: [] },
    { path: lib, dependsOn: [] }, { path: other, dependsOn: [] },
  ] };
  put(".gmstack/workspace.json", JSON.stringify(draft));
  put(lib + "/go.mod", 'module "example.test/lib"\r\n\r\ngo 1.21\r\n');
  const manifest = [
    "module example.test/api", "go 1.21", "// replace example.test/lib => ../fake",
    "require (", "  example.test/lib v0.2.0 // indirect", "  example.test/remote v1.2.3", ")",
    "replace example.test/remote => example.test/elsewhere v1.0.0", "",
  ].join("\n");
  put(api + "/go.mod", manifest);
  const bin = join(cwd, "../tools");
  mkdirSync(bin);
  writeFileSync(join(bin, "go"), '#!/bin/sh\necho go >> "$CALLS"\nexit 9\n', { mode: 0o700 });
  env.PATH = bin + ":" + env.PATH;
  function baseline() {
    git("add", ".");
    git("-c", "user.name=Fixture", "-c", "user.email=test@example.test", "commit", "-qm", "modules");
    put(lib + "/value.go", "package lib\nconst Value = 42\n");
  }
  return { ...fixtureData, draft, baseline, manifest };
}

test("Go replace selects consumers, retains manual edges and never invokes the toolchain", t => {
  const { run, put, baseline, manifest, draft, calls } = goWorkspace(t);
  put(api + "/go.mod", manifest + [
    "replace (", '  example.test/lib v0.2.0 => "../lib" // local module',
    "  example.test/unused => ../../apps/other", ")", "",
  ].join("\n"));
  baseline();
  const preview = run("discover");
  assert.equal(preview.status, 0, preview.stderr);
  assert.deepEqual(preview.data.draft, draft);
  assert.equal(preview.data.unresolved, false);
  assert.deepEqual(preview.data.dependencies[api], [lib]);
  const plan = run("plan", "--since", "HEAD", "--jobs", "3");
  assert.deepEqual(plan.data.dependencies, preview.data.dependencies);
  assert.deepEqual(plan.data.selected, [lib, api, app, "."]);
  assert.equal(calls(), "");
  const actual = run("run", "--since", "HEAD", "--jobs", "3");
  assert.equal(actual.status, 0, actual.stderr + actual.stdout);
  assert.deepEqual(actual.data.results.map(row => row.path), [lib, api, app, "."]);
  assert.doesNotMatch(calls(), /^go$/m);
});

test("the nearest Go workspace resolves use and replacement paths from the go.work directory", t => {
  const { run, put, baseline, calls } = goWorkspace(t);
  put("go.work", "go 1.21\nuse (\n  ./packages/api\n  ./packages/lib\n)\n");
  baseline();
  const byName = run("plan", "--since", "HEAD");
  assert.deepEqual(byName.data.selected, [lib, api, app, "."]);
  assert.deepEqual(byName.data.dependencies[api], [lib]);
  put("packages/go.work", 'go 1.21\nuse "./api"\nreplace example.test/lib => ./lib\n');
  put("go.work", "go 1.21\nuse ./packages/api\nreplace example.test/lib => ./apps/other\n");
  baseline();
  put(lib + "/value.go", "package lib\nconst Value = 43\n");
  const replaced = run("plan", "--since", "HEAD");
  assert.deepEqual(replaced.data.selected, [lib, api, app, "."]);
  assert.deepEqual(run("discover").data.dependencies[api], [lib]);
  assert.equal(calls(), "");
});

test("unresolved Go references expand incremental plans without reading replacement directories", t => {
  const { run, put, baseline, manifest, file, calls } = goWorkspace(t);
  symlinkSync("does-not-exist", file("external"));
  put(api + "/go.mod", manifest + "replace example.test/lib => ../../external\n");
  baseline();
  const plan = run("plan", "--since", "HEAD");
  assert.equal(plan.status, 0, plan.stderr);
  assert.equal(plan.data.reason, "unresolved local dependency");
  assert.equal(plan.data.selected.length, 5);
  for (const bad of ["replace (\n", "replace example.test/lib => /outside/private",
    "replace example.test/lib => ../../../other", "replace example.test/lib =>"]) {
    put(api + "/go.mod", manifest + bad + "\n");
    const preview = run("discover");
    assert.equal(preview.data.unresolved, true);
    assert.doesNotMatch(preview.stdout + preview.stderr, /outside|private/);
  }
  assert.equal(calls(), "");
});

test("Go inference keeps external versions separate and rejects cycles before launching checks", t => {
  const { run, put, baseline, manifest, calls } = goWorkspace(t);
  baseline();
  const external = run("plan", "--since", "HEAD");
  assert.deepEqual(external.data.selected, [lib, "."]);
  put(api + "/go.mod", manifest + "replace example.test/lib => ../lib\n");
  put(lib + "/go.mod", "module example.test/lib\nrequire example.test/api v0.1.0\nreplace example.test/api => ../api\n");
  for (const cmd of ["discover", "run"]) {
    const result = run(cmd);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /cycle/);
  }
  assert.equal(calls(), "");
});

test("a Go workspace member's local replacement applies to the other listed consumers", t => {
  const { run, put, calls } = goWorkspace(t);
  for (const [dir, target] of [[other, "../../packages/lib"], [".", "./packages/lib"]]) {
    put(dir + "/go.mod", "module example.test/base\nreplace example.test/lib => " + target + "\n");
    put("go.work", "go 1.21\nuse (\n  ./packages/api\n  ./" + dir + "\n)\n");
    const preview = run("discover");
    assert.equal(preview.status, 0, preview.stderr);
    assert.equal(preview.data.unresolved, false);
    assert.deepEqual(preview.data.dependencies[api], [lib]);
  }
  put("go.work", "go 1.21\nuse ./apps/other\n");
  assert.deepEqual(run("discover").data.dependencies[api], []);
  put("go.work", "go 1.21\nuse ./unmapped\n");
  assert.equal(run("discover").data.unresolved, true);
  assert.equal(calls(), "");
});

test("invalid or oversized Go declarations never silently narrow the selection", t => {
  const { run, put, baseline, calls } = goWorkspace(t);
  put(api + "/go.mod", "module example.test/api\n" + " ".repeat(1024 * 1024));
  baseline();
  const plan = run("plan", "--since", "HEAD");
  assert.equal(plan.status, 0, plan.stderr);
  assert.equal(plan.data.reason, "unresolved local dependency");
  assert.equal(plan.data.selected.length, 5);
  put(api + "/go.mod", "module unknown\nmodule duplicate\n");
  assert.equal(run("discover").data.unresolved, true);
  put(api + "/go.mod", "module example.test/api\n");
  put("go.work", "go 1.21\nuse (\n");
  assert.equal(run("discover").data.unresolved, true);
  assert.equal(calls(), "");
});

test("ignored go.work files above a package invalidate evidence and expand the selection", t => {
  const { run, put, file, baseline } = goWorkspace(t);
  put(".git/info/exclude", "packages/go.work\npackages/go.work.sum\n");
  baseline();
  const options = ["--profile", "go-env"];
  assert.equal(run("run", ...options).status, 0);
  put("packages/go.work", "go 1.21\nuse ./lib\n// private-setting\n");
  put("packages/go.work.sum", "private-sum");
  const incremental = run("plan", "--since", "HEAD");
  assert.equal(incremental.data.reason, "ignored verification inputs");
  assert.equal(incremental.data.selected.length, 5);
  assert.deepEqual(incremental.data.localInputs.paths, ["packages/go.work", "packages/go.work.sum"]);
  assert.doesNotMatch(incremental.stdout, /private-setting|private-sum/);
  assert.equal(run("check", ...options).status, 1);
  assert.equal(run("run", ...options).status, 0);
  put("packages/go.work.sum", "new sum");
  assert.equal(run("check", ...options).status, 1);
  rmSync(file("packages/go.work"));
  symlinkSync("go.work.sum", file("packages/go.work"));
  assert.match(run("discover").stderr, /regular workspace input/);
});

function implicitGoWorkspace(t) {
  const data = goWorkspace(t);
  data.put(api + "/go.mod", "module example.test/api\ngo 1.21\n");
  data.put("go.work", "go 1.21\nuse (\n ./packages/api\n ./packages/lib\n)\n");
  return data;
}

test("Go source bytes are read once per workspace snapshot and rechecked independently", t => {
  const { cwd, env, put, git, baseline, run } = implicitGoWorkspace(t);
  put(api + "/use.go", '\ufeffpackage api\r\nimport _ "example.test/lib"\r\n');
  baseline();
  put(lib + "/value.go", "\ufeffpackage lib\r\nconst Value = 42\r\n");
  git("add", lib + "/value.go");
  put(lib + "/value.go", "\ufeffpackage lib\r\nconst Value = 43\r\n");
  put(api + "/pending_test.go", "package api_test\n");
  const probe = join(dirname(cwd), "observe.mjs"), counts = join(dirname(cwd), "reads.json");
  writeFileSync(probe, `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const { readFileSync, openSync } = fs;
    let sources = 0, extra = 0, inside = false, visits = 0;
    fs.readFileSync = function (path, ...args) {
      if (typeof path !== "string" || !path.endsWith(".go")) return readFileSync(path, ...args);
      sources++;
      inside = true;
      try {
        const bytes = readFileSync(path, ...args);
        if (process.env.REWRITE_GO && path.endsWith("/lib/value.go") && ++visits === 2) {
          fs.writeFileSync(path, bytes.toString().replace("43", "44"));
        }
        return bytes;
      }
      finally { inside = false; }
    };
    fs.openSync = function (path, ...args) {
      if (!inside && typeof path === "string" && path.endsWith(".go")) extra++;
      return openSync(path, ...args);
    };
    syncBuiltinESMExports();
    process.on("exit", () => fs.writeFileSync(process.env.COUNTS, JSON.stringify({ sources, extra })));
  `);
  const id = candidateId(cwd);
  const observe = (args, rewrite = "") => spawnSync(process.execPath,
    ["--import", pathToFileURL(probe).href, script, ...args, "--profile", "fixture"], {
      cwd, env: { ...env, COUNTS: counts, REWRITE_GO: rewrite }, encoding: "utf8",
    });
  for (const op of ["plan", "run", "check", "reuse"]) {
    const args = op === "reuse" ? ["run", "--reuse"] : [op];
    const result = observe(args);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const data = JSON.parse(result.stdout);
    assert.deepEqual(data.dependencies[api], [lib]);
    if (op !== "plan") assert.equal(data.candidate, id);
    if (op === "reuse") assert.equal(data.reused, true);
    assert.deepEqual(JSON.parse(readFileSync(counts)), { sources: op === "plan" ? 3 : 6, extra: 0 }, op);
  }
  const changed = observe(["check"], "during second snapshot");
  assert.equal(changed.status, 1, changed.stderr || changed.stdout);
  assert.match(JSON.parse(changed.stdout).problem, /Candidate changed during recheck/);
  assert.deepEqual(JSON.parse(readFileSync(counts)), { sources: 6, extra: 1 });
  put(lib + "/value.go", "package lib\nconst Value = 43\n");
  assert.equal(run("check", "--profile", "fixture").status, 1, "BOM and line endings affect the candidate");
});

test("Go workspace imports select a member and its consumers without a require directive", t => {
  const { run, put, baseline, calls, draft, cwd, env } = implicitGoWorkspace(t);
  put(api + "/client/use.go", 'package client\nimport (\n x "example.test/lib/inner"\n)\n');
  put(lib + "/inner/value.go", "package inner\n");
  baseline();
  const preview = run("discover");
  assert.equal(preview.status, 0, preview.stderr);
  assert.deepEqual(preview.data.draft, draft);
  assert.equal(preview.data.unresolved, false);
  assert.deepEqual(preview.data.dependencies[api], [lib]);
  const plan = spawnSync(process.execPath, [script, "plan", "--root", cwd, "--since", "HEAD", "--jobs", "2"],
    { cwd: dirname(cwd), encoding: "utf8", env });
  assert.equal(plan.status, 0, plan.stderr);
  const data = JSON.parse(plan.stdout);
  assert.deepEqual(data.selected, [lib, api, app, "."]);
  assert.deepEqual(data.dependencies, preview.data.dependencies);
  assert.equal(calls(), "");
});

for (const at of ["go.work", "member"]) {
  test("Go imports use a peer's requirement with a local replacement in " + at, t => {
    const { run, put, baseline, calls, draft, entry } = implicitGoWorkspace(t);
    entry("extra");
    draft.packages.push({ path: "extra", dependsOn: [] });
    put(".gmstack/workspace.json", JSON.stringify(draft));
    put("go.work", "go 1.21\nuse (\n ./packages/api\n ./apps/other\n)\n" +
      (at === "go.work" ? "replace example.test/lib => ./packages/lib\n" : ""));
    put(other + "/go.mod", "module example.test/host\nrequire example.test/lib v0.1.0\n" +
      (at === "member" ? "replace example.test/lib => ../../packages/lib\n" : ""));
    put(api + "/use_test.go", 'package api_test\nimport _ "example.test/lib/num"\n');
    put(lib + "/num/value.go", "package num\n");
    baseline();
    const preview = run("discover");
    assert.equal(preview.status, 0, preview.stderr);
    assert.deepEqual(preview.data.draft, draft);
    assert.equal(preview.data.unresolved, false);
    assert.deepEqual(preview.data.dependencies[api], [lib]);
    assert.deepEqual(preview.data.dependencies[other], [lib]);
    const plan = run("plan", "--since", "HEAD");
    assert.deepEqual(plan.data.selected, [lib, api, app, other, "."]);
    // Requiring every other main module must not suppress the source scan.
    put(api + "/go.mod", "module example.test/api\nrequire example.test/host v0.1.0\n");
    assert.deepEqual(run("discover").data.dependencies[api], [other, lib]);
    put(api + "/use_test.go", 'package api_test\nimport _ "example.test/library/num"\n');
    assert.deepEqual(run("discover").data.dependencies[api], [other]);
    assert.equal(calls(), "");
  });
}

test("Go imports only use local replacements enabled by the active workspace", t => {
  const { run, put, calls } = implicitGoWorkspace(t);
  put("go.work", "go 1.21\nuse (\n .\n ./packages/api\n)\nreplace example.test/lib => ./packages/lib\n");
  put("go.mod", "module example.test/host\n");
  put(other + "/go.mod", "module example.test/other\nrequire example.test/lib v0.1.0\n");
  put(api + "/client.go", 'package api\nimport _ "example.test/lib"\n');
  put(lib + "/value.go", 'package lib\nimport _ "example.test/api"\n');
  assert.deepEqual(run("discover").data.dependencies[api], []);
  put("go.mod", "module example.test/host\nrequire example.test/lib v0.1.0\n");
  const preview = run("discover");
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(preview.data.unresolved, false);
  assert.deepEqual(preview.data.dependencies[api], [lib]);
  assert.deepEqual(preview.data.dependencies[lib], [], "a replacement is not a workspace member");
  put("go.work", "go 1.21\nuse (\n .\n ./packages/api\n)\nreplace example.test/lib => ../outside\n");
  assert.equal(run("discover").data.unresolved, true);
  assert.equal(calls(), "");
});

test("Go workspace replacements override member rules and ambiguous versions widen checks", t => {
  const { run, put, baseline, calls } = implicitGoWorkspace(t);
  const work = "go 1.21\nuse (\n ./packages/api\n ./apps/other\n)\n";
  put(other + "/go.mod", "module example.test/host\nrequire example.test/lib v0.1.0\n" +
    "replace example.test/lib v0.1.0 => ../../apps/web\n");
  put(app + "/go.mod", "module example.test/lib\n");
  put(api + "/client.go", 'package api\nimport _ "example.test/lib"\n');
  put("go.work", work + "replace example.test/lib => ./packages/lib\n");
  const local = run("discover");
  assert.equal(local.data.unresolved, false);
  assert.deepEqual(local.data.dependencies[api], [lib]);
  assert.deepEqual(local.data.dependencies[other], [lib]);
  put("go.work", work + "replace example.test/lib => example.test/remote v0.1.0\n");
  const remote = run("discover");
  assert.deepEqual(remote.data.dependencies[api], []);
  assert.deepEqual(remote.data.dependencies[other], []);
  put("go.work", work + "replace example.test/lib v0.2.0 => ./packages/lib\n");
  baseline();
  assert.equal(run("plan", "--since", "HEAD").data.reason, "unresolved local dependency");
  assert.equal(calls(), "");
});

test("Go imports disambiguate overlapping members and required replacements by package directory", t => {
  const { run, put, calls } = overlappingGoModules(t);
  put("go.work", "go 1.21\nuse (\n ./packages/api\n ./apps/other\n)\nreplace example.test/lib => ./packages/lib\n");
  put(other + "/go.mod", "module example.test/lib/inner\nrequire example.test/lib v0.1.0\n");
  put(lib + "/inner/tool/value.go", "package tool\n");
  assert.deepEqual(run("discover").data.dependencies[api], [lib]);
  put(other + "/tool/value.go", "package tool\n");
  assert.equal(run("discover").data.unresolved, true);
  assert.equal(calls(), "");
});

function overlappingGoModules(t) {
  const data = implicitGoWorkspace(t);
  data.put(other + "/go.mod", "module example.test/lib/inner\ngo 1.21\n");
  data.put("go.work", "go 1.21\nuse (\n ./packages/api\n ./packages/lib\n ./apps/other\n)\n");
  data.put(api + "/use.go", 'package api\nimport _ "example.test/lib/inner/tool"\n');
  return data;
}

test("Go imports with overlapping module paths follow the module containing the package", t => {
  const { run, put, file, calls, baseline, draft } = overlappingGoModules(t);
  put(lib + "/inner/tool/tool.go", "package tool\n");
  put(other + "/tool/doc.txt", "a directory alone cannot satisfy a Go import");
  baseline();
  const preview = run("discover");
  assert.equal(preview.status, 0, preview.stderr);
  assert.deepEqual(preview.data.draft, draft);
  assert.equal(preview.data.unresolved, false);
  assert.deepEqual(preview.data.dependencies[api], [lib]);
  assert.deepEqual(run("plan", "--since", "HEAD").data.selected, [lib, api, app, "."]);
  // Move the package without refreshing the index. The deleted file is
  // still cached and the new provider is untracked.
  rmSync(file(lib + "/inner/tool/tool.go"));
  put(other + "/tool/tool.go", "package tool\n");
  const moved = run("discover");
  assert.equal(moved.data.unresolved, false);
  assert.deepEqual(moved.data.dependencies[api], [other]);
  assert.equal(calls(), "");
});

test("a Go import can resolve through a shorter module path than the consumer itself", t => {
  const { run, put, baseline, calls } = implicitGoWorkspace(t);
  put(api + "/go.mod", "module example.test/lib/inner\ngo 1.21\n");
  put(api + "/use.go", 'package api\nimport _ "example.test/lib/inner/tool"\n');
  put(lib + "/inner/tool/tool.go", "package tool\n");
  baseline();
  const plan = run("plan", "--since", "HEAD", "--jobs", "3");
  assert.equal(plan.status, 0, plan.stderr);
  assert.deepEqual(plan.data.dependencies[api], [lib]);
  assert.deepEqual(plan.data.selected, [lib, api, app, "."]);
  assert.equal(calls(), "");
});

test("ambiguous or absent Go providers widen checks without guessing the longest prefix", t => {
  const { run, put, baseline, calls } = overlappingGoModules(t);
  baseline();
  const ambiguous = () => {
    const preview = run("discover");
    assert.equal(preview.status, 0, preview.stderr);
    assert.equal(preview.data.unresolved, true);
    assert.deepEqual(preview.data.dependencies[api], []);
    const plan = run("plan", "--since", "HEAD");
    assert.equal(plan.data.reason, "unresolved local dependency");
    assert.equal(plan.data.selected.length, 5);
  };
  ambiguous();
  put(lib + "/inner/tool/tool.go", "package tool\n");
  put(other + "/tool/only_test.go", "package tool\n");
  ambiguous();
  put(other + "/tool/tool.go", "package tool\n");
  ambiguous();
  assert.equal(calls(), "");
});

test("overlapping Go modules respect the root member and separate nested modules", t => {
  const { run, put, baseline, calls } = overlappingGoModules(t);
  put("go.mod", "module example.test\ngo 1.21\n");
  put("go.work", "go 1.21\nuse (\n .\n ./packages/api\n ./packages/lib\n ./apps/other\n)\n");
  put(other + "/tool/tool.go", "package tool\n");
  put(other + "/tool/go.mod", "module example.test/separate\ngo 1.21\n");
  put(lib + "/inner/tool/tool.go", "package tool\n");
  baseline();
  const plan = run("plan", "--since", "HEAD");
  assert.equal(plan.status, 0, plan.stderr);
  assert.deepEqual(plan.data.dependencies[api], [lib]);
  assert.deepEqual(plan.data.selected, [lib, api, app, "."]);
  put("lib/inner/tool/tool.go", "package tool\n");
  assert.equal(run("discover").data.unresolved, true);
  assert.equal(calls(), "");
});

test("Go workspace imports include untracked and test files but skip separate modules and non-package trees", t => {
  const { run, put, baseline, calls, file } = implicitGoWorkspace(t);
  const consumer = "package api_test\nimport _ `example.test/lib`\n";
  put(api + "/client.go", 'package api\n// import "example.test/lib"\nimport "example.test/library"\n');
  for (const folder of ["vendor", "testdata", ".cache", "_generated", "sub"]) put(api + "/" + folder + "/lib.go", consumer);
  put(api + "/sub/go.mod", "module example.test/sub\n");
  put(api + "/_local.go", consumer);
  put(".git/info/exclude", api + "/ignored.go\n");
  put(api + "/ignored.go", consumer);
  baseline();
  assert.deepEqual(run("discover").data.dependencies[api], []);
  assert.deepEqual(run("plan", "--since", "HEAD").data.selected, [lib, "."]);
  put(api + "/pending_test.go", consumer);
  assert.deepEqual(run("discover").data.dependencies[api], [lib]);
  baseline();
  put(lib + "/value.go", "package lib\nconst Value = 43\n");
  assert.deepEqual(run("plan", "--since", "HEAD").data.selected, [lib, api, app, "."]);
  rmSync(file(api + "/pending_test.go"));
  assert.deepEqual(run("discover").data.dependencies[api], []);
  assert.equal(calls(), "");
});

test("Go workspace source inference treats unreadable imports conservatively and respects module boundaries", t => {
  const { run, put, baseline, file, calls } = implicitGoWorkspace(t);
  put(api + "/use.go", "package api\nimport (\n");
  baseline();
  const plan = run("plan", "--since", "HEAD");
  assert.equal(plan.data.reason, "unresolved local dependency");
  assert.equal(plan.data.selected.length, 5);
  for (const code of [Buffer.from([0xff]), " ".repeat(2 * 1024 * 1024 + 1)]) {
    put(api + "/use.go", code);
    assert.equal(run("discover").data.unresolved, true);
  }
  rmSync(file(api + "/use.go"));
  symlinkSync("../lib/value.go", file(api + "/use.go"));
  assert.equal(run("discover").data.unresolved, true);
  put("go.work", "go 1.21\nuse ./packages/api\n");
  assert.equal(run("discover").data.unresolved, false);
  assert.equal(calls(), "");
});

test("workspace planning never rewrites invalid dependency names or verification scripts during decoding", t => {
  const { run, put, calls, file } = fixture(t);
  const corrupt = text => {
    const bytes = Buffer.from(text);
    bytes[bytes.indexOf("X")] = 0xff;
    return bytes;
  };
  put(api + "/package.json", corrupt('{"dependencies":{"liXb":"*"},"description":"PRIVATE"}'));
  for (const action of ["discover", "plan", "run"]) {
    const result = run(action);
    assert.equal(result.status, 2, action);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /UTF-8.*packages\/api\/package\.json/);
    assert.doesNotMatch(result.stderr, /PRIVATE/);
  }
  put(api + "/package.json", '{"description":"中文 �"}');
  assert.equal(run("plan").status, 0);
  const original = readFileSync(file("scripts/verify.sh"));
  put("scripts/verify.sh", Buffer.concat([original, corrupt("# PRIVATE X\n")]));
  const blocked = run("run");
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /UTF-8.*scripts\/verify\.sh/);
  assert.doesNotMatch(blocked.stderr, /PRIVATE/);
  assert.equal(calls(), "");
});

test("damaged Go metadata cannot silently drop a workspace consumer", t => {
  const { run, put, baseline, calls } = goWorkspace(t);
  const bad = Buffer.from("module example.test/api\nrequire example.test/liXb v0.1.0\n" +
    "replace example.test/lib => ../lib\n// PRIVATE\n");
  bad[bad.indexOf("X")] = 0xff;
  put(api + "/go.mod", bad);
  baseline();
  const plan = run("plan", "--since", "HEAD");
  assert.equal(plan.status, 0, plan.stderr);
  assert.equal(plan.data.reason, "unresolved local dependency");
  assert.equal(plan.data.selected.length, 5);
  assert.doesNotMatch(plan.stdout + plan.stderr, /PRIVATE/);
  assert.equal(calls(), "");
});
