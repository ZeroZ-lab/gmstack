import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const script = fileURLToPath(new URL("../skills/gm/scripts/source.mjs", import.meta.url));
const context = fileURLToPath(new URL("../skills/gm/scripts/feature-context.mjs", import.meta.url));
function fixture(t, text) {
  const cwd = mkdtempSync(join(tmpdir(), "source-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const put = (name, data) => writeFileSync(join(cwd, name), data);
  put("a.js", text);
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
  return { cwd, put, run };
}

test("whole identifiers, inclusive ranges and overlapping windows retain source order", t => {
  const { run } = fixture(t, "foobar\r\nfoo()\r\n中间\r\n$名()\r\nfoo2\r\n");
  const result = run("-s", "foo,$名", "-C", "0", "a.js", "a.js:3-4", "./a.js:2-3");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, "a.js:2-4\nfoo()\n中间\n$名()\n");
  assert.equal(run("-s", "foo", "-C", "1", "a.js").stdout, "a.js:1-3\nfoobar\nfoo()\n中间\n");
});

test("identical content preserves both locations and changed content reappears", t => {
  const { run, put } = fixture(t, "first\nreturn value;");
  put("copy file", "return value;");
  const result = run("--ids", "a.js:2-2", "copy file:1-1");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /copy file:1-1 = a\.js:2-2/);
  assert.equal(result.stdout.match(/return value;/g).length, 1);
  const id = result.stdout.match(/#([0-9a-f]{32})/)[1];
  assert.match(run("--seen", id, "a.js:2-2").stdout, /seen/);
  put("a.js", "first\nreturn next;");
  assert.match(run("--seen", id, "a.js:2-2").stdout, /return next;/);
});

test("missing symbols and byte limits never look complete", t => {
  const { run } = fixture(t, "foo\nbar\n" + "中".repeat(300));
  const partial = run("-s", "foo,missing", "-C", "0", "a.js");
  assert.equal(partial.status, 1);
  assert.match(partial.stderr, /missing/);
  assert.match(partial.stdout, /foo/);
  const limited = run("--max-bytes", "80", "a.js:1-1", "a.js:3-3");
  assert.equal(limited.status, 1);
  assert.ok(Buffer.byteLength(limited.stdout) <= 80);
  assert.match(limited.stdout, /foo/);
  assert.match(limited.stderr, /a\.js:3-3/);
});

test("unsafe paths, binary input and bad selectors fail without partial stdout", t => {
  const { cwd, run, put } = fixture(t, "hello");
  symlinkSync("a.js", join(cwd, "link"));
  symlinkSync(".", join(cwd, "dir"));
  put("bin", Buffer.from([0, 1]));
  for (const arg of ["../a.js:1-1", "/etc/hosts:1-1", "link:1-1", "dir/a.js:1-1", "bin:1-1",
    "a.js:0-1", "a.js:2-1", "a.js:1-2", "--bad", "a.js"]) {
    const result = run("a.js:1-1", arg);
    assert.equal(result.status, 2, arg);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr);
  }
});

test("feature instructions and source share one call and preserve follow-up IDs", t => {
  const { cwd, run, put } = fixture(t, "uniqueCaller();\n");
  const batch = (...args) => spawnSync(process.execPath, [context, ...args], { cwd, encoding: "utf8" });
  const args = ["--ids", "-s", "uniqueCaller", "a.js"];
  const result = batch(...args);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.endsWith(run(...args).stdout));
  for (const heading of ["Plan", "TDD", "Good tests"]) {
    assert.equal(result.stdout.split("\n# " + heading + "\n").length, 2);
  }
  const id = result.stdout.match(/a\.js:1-1 #([0-9a-f]{32})/)[1];
  const repeat = () => run("--seen", id, "a.js:1-1").stdout;
  assert.equal(repeat(), "a.js:1-1 = seen #" + id + "\n");
  put("a.js", "updatedCaller();\n");
  assert.match(repeat(), /updatedCaller/);
});

test("combined reads preserve incomplete and invalid source diagnostics", t => {
  const { cwd, run } = fixture(t, "present();\n");
  for (const args of [["-s", "present,absent", "a.js"], ["../outside:1-1"]]) {
    const expected = run(...args);
    const result = spawnSync(process.execPath, [context, ...args], { cwd, encoding: "utf8" });
    assert.equal(result.status, expected.status);
    assert.equal(result.stderr, expected.stderr);
    assert.ok(result.stdout.endsWith(expected.stdout));
  }
});

test("feature context suppresses only matching guides while refreshing source and diagnostics", t => {
  const { cwd, put } = fixture(t, "original();\n");
  const batch = (...args) => spawnSync(process.execPath, [context, ...args], { cwd, encoding: "utf8" });
  const first = batch("--context-ids", "a.js:1-1");
  assert.equal(first.status, 0, first.stderr);
  const ids = [...first.stdout.matchAll(/^Context #([0-9a-f]{32})$/gm)].map(match => match[1]);
  assert.equal(ids.length, 3);
  put("a.js", "updated();\n");
  const repeat = batch(...ids.flatMap(id => ["--seen-context", id]), "a.js:1-1");
  assert.equal(repeat.status, 0, repeat.stderr);
  assert.match(repeat.stdout, /updated\(\)/);
  assert.doesNotMatch(repeat.stdout, /^# (Plan|TDD|Good tests)$/m);
  assert.ok(repeat.stdout.length < first.stdout.length / 4);
  const partial = batch("--seen-context", ids[0], "-s", "unknown", "a.js");
  assert.equal(partial.status, 1);
  assert.match(partial.stdout, /# Good tests/);
  assert.match(partial.stderr, /unknown/);
  assert.equal(batch("--seen-context", "invalid").status, 2);
});
