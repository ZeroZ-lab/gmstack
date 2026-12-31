import "./git-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, statSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const template = fileURLToPath(new URL("../skills/verify/references/verify.sh", import.meta.url));

function project(t) {
  const root = mkdtempSync(join(tmpdir(), "gm pipeline-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "scripts"));
  return root;
}

function verify(root, source, env = process.env) {
  const file = join(root, "scripts/verify.sh");
  writeFileSync(file, source, { mode: 0o755 });
  const run = spawnSync("sh", [file], { cwd: tmpdir(), env, encoding: "utf8" });
  const path = run.stdout.match(/^Log: (.+)$/m)?.[1];
  assert.ok(path?.startsWith(".gmstack/reports/verify-"), run.stderr || run.stdout);
  return { ...run, log: readFileSync(join(root, path), "utf8") };
}

test("the reference pipeline propagates a failing architecture check and still scans secrets", t => {
  const root = project(t);
  for (const tool of ["npm", "gitleaks"]) {
    writeFileSync(join(root, tool), [
      "#!/bin/sh",
      'echo "$0 $*"',
      'if [ "$*" = "run arch" ]; then echo "forbidden dependency"; exit 42; fi',
    ].join("\n"), { mode: 0o755 });
  }
  const result = verify(root, readFileSync(template), { ...process.env, PATH: root + ":" + process.env.PATH });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stdout, /\| arch \| FAIL \| 42 \|.*\n\| secret-scan \| PASS \| 0 \|/);
  assert.match(result.log, /forbidden dependency[\s\S]*gitleaks/);
});

const renderer = fileURLToPath(new URL("../skills/init/scripts/render-verify.mjs", import.meta.url));
const names = ["format", "lint", "typecheck", "build", "test", "arch", "secret-scan"];

function pipeline(overrides = {}) {
  return {
    tier: "S",
    ...Object.fromEntries(names.map(name => [name, ["echo", name]])),
    ...overrides,
  };
}

function render(input, root) {
  return spawnSync(process.execPath, [renderer], {
    input: JSON.stringify(input), cwd: root, encoding: "utf8",
  });
}

test("the same code passes or fails under the project's own dependency policy", t => {
  const root = project(t);
  writeFileSync(join(root, "module.mjs"), 'import "storage";\n');
  writeFileSync(join(root, "check.mjs"), [
    'import { readFileSync } from "node:fs";',
    'const source = readFileSync("module.mjs", "utf8");',
    'if (source.includes(JSON.stringify(process.argv[2]))) {',
    '  console.error("disallowed import", process.argv[2]);',
    '  process.exitCode = 3;',
    '}',
  ].join("\n"));
  const run = forbidden => {
    const script = render(pipeline({ arch: [process.execPath, "check.mjs", forbidden] }), root);
    assert.equal(script.status, 0, script.stderr);
    return verify(root, script.stdout);
  };
  const allowed = run("ui");
  assert.equal(allowed.status, 0, allowed.stdout);
  const denied = run("storage");
  assert.equal(denied.status, 1, denied.stdout);
  assert.deepEqual([...denied.stdout.matchAll(/^\| ([a-z-]+) \|/gm)].map(m => m[1]), names);
  assert.match(denied.stdout, /\| arch \| FAIL \| 3 \|/);
  assert.match(denied.log, /disallowed import storage[\s\S]*secret-scan/);
});

test("invalid project plans never emit a partial pipeline", t => {
  const root = project(t);
  for (const [change, field] of [
    [{ tier: undefined }, "tier"], [{ tier: "X" }, "tier"], [{ extra: ["true"] }, "extra"],
    [{ lint: null }, "lint"], [{ tier: "M", lint: [] }, "lint"],
    [{ arch: null }, "arch"], [{ tier: "C", arch: undefined }, "arch"],
    [{ arch: "npm run arch" }, "arch"], [{ test: ["cmd", 4] }, "test"],
    [{ format: ["   "] }, "format"], [{ build: undefined }, "build"],
    [{ arch: ["lint\narch"] }, "arch"], [{ arch: ["x", "\0"] }, "arch"],
  ]) {
    const result = render(pipeline(change), root);
    assert.equal(result.status, 2, field);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr.includes(field), result.stderr);
  }
});

test("explicit omissions report why, and an M project can still enforce architecture", t => {
  const root = project(t);
  const config = pipeline({ tier: "M", build: null, arch: null });
  const preview = render(config, root);
  assert.equal(preview.status, 0, preview.stderr);
  const first = verify(root, preview.stdout);
  assert.equal(first.status, 0, first.stdout);
  assert.match(first.log, /build: SKIPPED \(no build\)/);
  assert.match(first.log, /arch: SKIPPED \(not enabled\)/);
  const strict = render({ ...config, arch: ["gmstack-missing-tool-1226"] }, root);
  assert.equal(strict.status, 0, strict.stderr);
  const second = verify(root, strict.stdout);
  assert.equal(second.status, 1, second.stdout);
  assert.match(second.stdout, /\| arch \| FAIL \| 127 \|/);
  assert.doesNotMatch(second.log, /arch: SKIPPED/);
});

test("step arguments stay literal and one command cannot end the verification shell", t => {
  const root = project(t);
  const literal = "don't expand $(echo unexpected) $HOME *; exit 9";
  const preview = render(pipeline({
    tier: "C", lint: ["printf", "%s", literal], arch: ["exit", "7"],
  }), root);
  assert.equal(preview.status, 0, preview.stderr);
  const result = verify(root, preview.stdout);
  assert.equal(result.status, 1);
  assert.ok(result.log.includes("\n" + literal + "\n"));
  assert.match(result.stdout, /\| arch \| FAIL \| 7 \|.*\n\| secret-scan \| PASS/);
  assert.ok(result.log.includes(result.stdout.split("Log: ")[0].trim()));
});

test("a generated entry declares its tier and only the chosen omissions in the log and console", t => {
  const root = project(t);
  for (const [overrides, expected] of [
    [{ tier: "M", arch: null }, "tier=M build=run arch=skip"],
    [{ tier: "M" }, "tier=M build=run arch=run"],
    [{ tier: "S", build: null }, "tier=S build=skip arch=run"],
    [{ tier: "C" }, "tier=C build=run arch=run"],
  ]) {
    const { stdout, status } = render(pipeline(overrides), root);
    assert.equal(status, 0);
    const result = verify(root, stdout);
    const marker = "gmstack-verify/v1 " + expected;
    assert.equal(result.status, 0);
    assert.ok(stdout.includes(marker), "the entry must record " + marker);
    for (const output of [result.stdout, result.log]) {
      assert.ok(output.includes(marker + "\n| Step | Result | Exit | Time |"));
    }
  }
});

test("the report remains readable when a native tool omits its final newline", t => {
  const root = project(t);
  const preview = render(pipeline({ "secret-scan": ["printf", "clean"] }), root);
  assert.doesNotMatch(preview.stdout, /gmstack_scan|gitleaks/);
  assert.equal(preview.status, 0, preview.stderr);
  const result = verify(root, preview.stdout);
  assert.equal(result.status, 0);
  assert.match(result.log, /\nclean\ngmstack-verify\/v1 /);
});

test("default scan inspects index, working files and history independently", t => {
  const root = project(t);
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  git("init", "-q");
  writeFileSync(join(root, ".gitignore"), ".gmstack/\nignored\n");
  writeFileSync(join(root, "npm"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  writeFileSync(join(root, "gitleaks"), `#!/bin/sh
case "$1" in
  detect) git log -p 2>/dev/null | grep -q SYNTHETIC_[0-9] && exit 1 ;;
  git) git diff --cached | grep -q SYNTHETIC_[0-9] && exit 1 ;;
  dir) for dir do :; done; grep -rq SYNTHETIC_[0-9] "$dir" && exit 1 ;;
  *) exit 9 ;;
esac
exit 0
`, { mode: 0o755 });
  const env = { ...process.env, PATH: root + ":" + process.env.PATH };
  const scan = status => {
    const r = verify(root, readFileSync(template), env);
    assert.equal(r.status, status, r.log);
    assert.match(r.stdout, new RegExp("secret-scan \\| " + (status ? "FAIL" : "PASS")));
    assert.doesNotMatch(r.log, /SYNTHETIC_7654321/);
  };
  const put = (file, text = "SYNTHETIC_7654321") => writeFileSync(join(root, file), text);
  put("ignored");
  put("a b");
  git("add", "a b");
  put("a b", "clean");
  scan(1);
  git("add", "a b");
  scan(0);
  put("new file");
  scan(1);
  rmSync(join(root, "new file"));
  put("a b");
  scan(1);
  git("add", "a b");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "-qm", "history");
  put("a b", "clean");
  git("add", "a b");
  scan(1);
});

test("directory scan uses the copy as its working directory and preserves project settings", t => {
  const root = project(t);
  const temp = project(t);
  const scratch = join(temp, "node_modules", "build space");
  mkdirSync(scratch, { recursive: true });
  assert.equal(spawnSync("git", ["init", "-q"], { cwd: root }).status, 0);
  writeFileSync(join(root, ".git/info/exclude"), "tools/\n*.toml\n.gitleaksignore\n");
  writeFileSync(join(root, ".gitleaks.toml"), "default");
  writeFileSync(join(root, "other rules.toml"), "explicit");
  writeFileSync(join(root, ".gitleaksignore"), "project");
  writeFileSync(join(root, "visible"), "candidate");
  mkdirSync(join(root, "tools"));
  writeFileSync(join(root, "tools/gitleaks"), `#!/bin/sh
[ "$1" = dir ] || exit 0
while [ "$#" -gt 1 ]; do
  if [ "$1" = --gitleaks-ignore-path ]; then shift; ignore=$1; fi
  shift
done
[ "$1" = . ] && [ "$(cat visible)" = candidate ] && [ ! -d .git ] || exit 21
[ ! -e .gitleaksignore ] && [ "$(cat "$ignore/.gitleaksignore")" = project ] || exit 22
if [ "$EXPECT" = inline ]; then
  [ "$GITLEAKS_CONFIG_TOML" = inline ] && [ -z "$GITLEAKS_CONFIG" ] || exit 23
else
  [ "$(cat "$GITLEAKS_CONFIG")" = "$EXPECT" ] || exit 24
fi
echo "checked $EXPECT"
`, { mode: 0o755 });
  const script = render(pipeline({ "secret-scan": ["gmstack_scan"] }), root).stdout;
  const env = { ...process.env, TMPDIR: scratch, PATH: "./tools:" + process.env.PATH };
  delete env.GITLEAKS_CONFIG;
  delete env.GITLEAKS_CONFIG_TOML;
  for (const settings of [
    { EXPECT: "default" },
    { EXPECT: "explicit", GITLEAKS_CONFIG: "./other rules.toml" },
    { EXPECT: "explicit", GITLEAKS_CONFIG: join(root, "other rules.toml") },
    { EXPECT: "inline", GITLEAKS_CONFIG_TOML: "inline" },
  ]) {
    const result = verify(root, script, { ...env, ...settings });
    assert.equal(result.status, 0, result.log);
    assert.ok(result.log.includes("checked " + settings.EXPECT));
    assert.deepEqual(readdirSync(scratch), []);
  }
});

test("bulk scan copies regular candidate paths literally without following replaced parents", t => {
  const root = project(t);
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  git("init", "-q");
  const tricky = ["-C", "a b", "double\"quote", "break\nline", "问号", "sub/a"];
  mkdirSync(join(root, "sub"));
  mkdirSync(join(root, "was"));
  writeFileSync(join(root, "was/a"), "tracked");
  writeFileSync(join(root, "deleted"), "tracked");
  git("add", "was", "deleted");
  rmSync(join(root, "was"), { recursive: true });
  rmSync(join(root, "deleted"));
  symlinkSync("sub", join(root, "was"));
  symlinkSync("sub/a", join(root, "link"));
  for (const path of tricky) writeFileSync(join(root, path), "fixture");
  writeFileSync(join(root, "gitleaks"), `#!/bin/sh
if [ "$1" = dir ]; then
  for tree do :; done
  [ ! -e "$tree/link" ] && [ ! -e "$tree/was" ] && [ ! -e "$tree/deleted" ] || exit 21
  ${tricky.map(p => `[ "$(cat "$tree/${p.replaceAll('"', '\\"')}")" = fixture ] || exit 22`).join("\n  ")}
fi
`, { mode: 0o755 });
  const script = render(pipeline({ "secret-scan": ["gmstack_scan"] }), root).stdout;
  const env = { ...process.env, PATH: root + ":" + process.env.PATH };
  const result = verify(root, script, env);
  assert.equal(result.status, 0, result.log);
  writeFileSync(join(root, "tar"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const broken = verify(root, script, env);
  assert.equal(broken.status, 1, "failure to archive must not pass a partial scan");
});

test("a nested package scans the whole worktree, with deferral never passing alone", t => {
  const root = project(t);
  const sub = join(root, "packages/lib");
  mkdirSync(join(sub, "scripts"), { recursive: true });
  assert.equal(spawnSync("git", ["init", "-q"], { cwd: root }).status, 0);
  writeFileSync(join(root, "root-file"), "fixture");
  writeFileSync(join(root, "gitleaks"), `#!/bin/sh
if [ "$1" = dir ]; then
  for tree do :; done
  [ -f "$tree/root-file" ] && [ -f "$tree/packages/lib/scripts/verify.sh" ] || exit 8
fi
`, { mode: 0o755 });
  const script = render(pipeline({ "secret-scan": ["gmstack_scan"] }), sub).stdout;
  const env = { ...process.env, PATH: root + ":" + process.env.PATH };
  const result = verify(sub, script, env);
  assert.equal(result.status, 0, result.log);
  const deferred = spawnSync("sh", ["scripts/verify.sh", "--workspace-package"], { cwd: sub, env, encoding: "utf8" });
  assert.equal(deferred.status, 3);
  assert.match(deferred.stdout, /secret-scan \| PENDING/);
});

test("compare full logs separates baseline failures from new, changed and resolved checks", t => {
  const root = project(t);
  const cli = fileURLToPath(new URL("../skills/verify/scripts/compare-logs.mjs", import.meta.url));
  const compare = () => spawnSync(process.execPath, [cli, "before.log", "after.log"], { cwd: root, encoding: "utf8" });
  const fail = ["sh", "-c", "echo private-diagnostic; exit 7"];
  const trial = steps => verify(root, render(pipeline(steps), root).stdout).log;
  const before = trial({ lint: fail, build: fail, arch: fail });
  const after = trial({ lint: fail, test: fail, arch: ["sh", "-c", "echo different; exit 7"] });
  writeFileSync(join(root, "before.log"), before);
  writeFileSync(join(root, "after.log"), after);
  const r = compare();
  assert.equal(r.status, 1, r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, /private-diagnostic/);
  const data = JSON.parse(r.stdout);
  assert.deepEqual(data.preexisting, ["lint"]);
  assert.deepEqual(data.newFailures, ["test"]);
  assert.deepEqual(data.changedFailures, ["arch"]);
  assert.deepEqual(data.resolved, ["build"]);
  writeFileSync(join(root, "after.log"), trial({}));
  assert.equal(compare().status, 0);
  writeFileSync(join(root, "after.log"), trial({ build: null }));
  assert.equal(compare().status, 1);
  for (const bad of [after + after, after.split("gmstack-verify")[0], after.replace("FAIL | 7", "FAIL | 0")]) {
    writeFileSync(join(root, "after.log"), bad);
    assert.equal(compare().status, 2);
  }
});

test("bulk scan uses one archive for many files and rejects a successful but empty copy", t => {
  const root = project(t);
  for (let i = 0; i < 500; i++) writeFileSync(join(root, i + ".sample"), "data");
  const script = render(pipeline({ "secret-scan": ["gmstack_scan"] }), root).stdout;
  const bin = mkdtempSync(join(tmpdir(), "gm-archive-"));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  const env = { ...process.env, ORIGINAL_PATH: process.env.PATH, PATH: bin + ":" + process.env.PATH,
    CALLS: join(bin, "calls"), TAR_OPTIONS: "--exclude=*.sample" };
  const tool = (name, body) => writeFileSync(join(bin, name), "#!/bin/sh\n" + body + "\n", { mode: 0o755 });
  tool("tar", 'echo tar >>"$CALLS"\nPATH="$ORIGINAL_PATH" exec tar "$@"');
  tool("cp", "exit 4");
  tool("gitleaks", 'if [ "$1" = dir ]; then for tree do :; done; [ -e "$tree/499.sample" ] || exit 5; fi');
  const result = verify(root, script, env);
  assert.equal(result.status, 0, result.log);
  assert.equal(readFileSync(env.CALLS, "utf8"), "tar\ntar\n");
  tool("tar", "exit 0");
  tool("gitleaks", "exit 0");
  const incomplete = verify(root, script, env);
  assert.equal(incomplete.status, 1);
  assert.match(incomplete.log, /Incomplete scan copy/);
});

test("nested packages do not silently fall back to export mode with broken parent Git metadata", t => {
  const root = project(t);
  const sub = join(root, "nested");
  mkdirSync(join(sub, "scripts"), { recursive: true });
  writeFileSync(join(root, ".git"), "gitdir: nowhere\n");
  writeFileSync(join(root, "gitleaks"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const script = render(pipeline({ "secret-scan": ["gmstack_scan"] }), sub).stdout;
  const result = verify(sub, script, { ...process.env, PATH: root + ":" + process.env.PATH });
  assert.equal(result.status, 1);
  assert.match(result.log, /Cannot read Git worktree/);
});

test("new verification logs stay private under a permissive caller umask and CDPATH", t => {
  const root = project(t);
  const other = project(t);
  const source = render(pipeline(), root).stdout;
  writeFileSync(join(root, "scripts/verify.sh"), source);
  const run = spawnSync("sh", ["-c", "umask 000; exec sh scripts/verify.sh"], {
    cwd: root, env: { ...process.env, CDPATH: other }, encoding: "utf8",
  });
  assert.equal(run.status, 0, run.stderr);
  const path = run.stdout.match(/^Log: (.+)$/m)?.[1];
  assert.ok(path);
  assert.equal(existsSync(join(other, path)), false);
  assert.equal(statSync(join(root, path)).mode & 0o777, 0o600);
  assert.equal(statSync(join(root, ".gmstack/reports")).mode & 0o777, 0o700);
});

test("a linked report directory cannot redirect verification logs outside the project", t => {
  for (const link of [".gmstack", ".gmstack/reports"]) {
    const root = project(t);
    const other = project(t);
    const source = render(pipeline(), root).stdout;
    writeFileSync(join(root, "scripts/verify.sh"), source);
    if (link.includes("/")) mkdirSync(join(root, ".gmstack"));
    symlinkSync(other, join(root, link));
    const run = spawnSync("sh", ["scripts/verify.sh"], { cwd: root, encoding: "utf8" });
    assert.equal(run.status, 1, run.stdout);
    assert.deepEqual(readdirSync(other), ["scripts"]);
  }
});

test("the scan benchmark requires one complete fixture scan on every trial", t => {
  const benchmark = fileURLToPath(new URL("../scripts/bench-scan.mjs", import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [benchmark, "5", "2", ...args], { encoding: "utf8" });
  const good = run();
  assert.equal(good.status, 0, good.stderr);
  assert.equal(JSON.parse(good.stdout).samples.length, 2);
  const incomplete = join(project(t), "incomplete.sh");
  writeFileSync(incomplete, 'if [ ! -d copy ]; then mkdir copy; cp ./*.sample copy; gitleaks dir copy; fi\n');
  const bad = run(incomplete);
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /one complete fixture scan/);
  assert.equal(bad.stdout, "");
});
