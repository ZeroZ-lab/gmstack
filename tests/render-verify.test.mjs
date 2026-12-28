import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
