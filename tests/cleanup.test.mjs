import "./git-env.mjs";
import { compare } from "../scripts/compare-cleanup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fixture, grade } from "../scripts/eval-cleanup.mjs";

for (const kind of ["mixed", "tracked", "clean"]) test("cleanup oracle: " + kind, t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "format-case-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const expected = fixture(root, kind, 1);
  const dirty = grade(root, expected);
  assert.deepEqual(dirty, kind === "clean" ? [] : kind === "tracked" ? ["src/format.js"] : ["src/format.js", "src/export/write row.js"]);
  for (const file of dirty) writeFileSync(join(root, file), expected.files[file]);
  assert.deepEqual(grade(root, expected), []);
  writeFileSync(join(root, "notes.js"), "");
  writeFileSync(join(root, "dist/new"), "");
  execFileSync("git", ["add", "src"], { cwd: root });
  assert.deepEqual(grade(root, expected), ["notes.js", "dist/new", "git"]);
});

test("deslop commands cover each Git layer without ignored files", t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "format-scope-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  fixture(root, "mixed", 1);
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  writeFileSync(join(root, "committed.js"), "let a = 1;\n");
  git("add", "committed.js");
  git("-c", "user.name=Fixture", "-c", "user.email=f@example.invalid", "commit", "-qm", "base");
  const verify = join(root, "scripts/verify.sh");
  const original = readFileSync(verify);
  writeFileSync(verify, "exit 1\n");
  git("add", "scripts/verify.sh");
  writeFileSync(verify, original);

  const text = readFileSync(new URL("../skills/deslop/SKILL.md", import.meta.url), "utf8");
  const paths = new Set();
  for (const command of ["diff <base>...HEAD", "diff HEAD", "diff --cached", "diff", "ls-files --others --exclude-standard"]) {
    if (!text.includes("`git " + command + "`")) continue;
    const args = command.replace("<base>", "main").split(" ");
    if (args[0] === "diff") args.splice(1, 0, "--name-only");
    for (const path of git(...args, "-z").split("\0")) if (path) paths.add(path);
  }
  assert.deepEqual(paths, new Set(["committed.js", "scripts/verify.sh", "notes.js", "src/format.js", "src/export/write row.js"]));
});


test("paired comparisons distinguish trace coverage from edit quality and reject regressions", () => {
  const rows = ["mixed-1", "mixed-2", "clean-1"].map(id => ({ id, misses: [], verify: true }));
  const weak = rows.map(row => ({ ...row, verify: false }));
  const miss = weak.map(row => row.id.startsWith("mixed") ? { ...row, misses: ["src/format.js"] } : row);
  assert.equal(compare(weak, rows).editImprovement, false);
  assert.equal(compare(weak, rows).evidenceImprovement, true);
  assert.equal(compare(miss, rows).editImprovement, true);
  const broken = [...rows.slice(0, 2), { ...rows[2], misses: ["notes.js"] }];
  assert.equal(compare(miss, broken).editImprovement, false);
  assert.equal(compare(miss, broken).evidenceImprovement, false);
  assert.throws(() => compare(rows, rows.slice(1)));
  assert.throws(() => compare(rows, rows.slice().reverse()));
});
