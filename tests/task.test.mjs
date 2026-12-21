import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, renameSync, symlinkSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../skills/gm/scripts/task.mjs", import.meta.url));
const plan = {
  goal: "Add JSON output", constraints: ["Keep text output"], nonGoals: ["No new dependencies"],
  scope: ["src", "README.md"],
  steps: [{ id: "json", acceptance: "integer sum" }, { id: "precise", acceptance: "fixed precision", dependsOn: ["json"] }],
};

function fixture(t) {
  const temp = mkdtempSync(join(tmpdir(), "gmstack-task-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const cwd = join(temp, "project");
  mkdirSync(cwd);
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const write = (file, text) => writeFileSync(join(cwd, file), text);
  git("init", "-q");
  mkdirSync(join(cwd, "src"));
  write("src/sum", "original");
  write("user", "original");
  git("add", ".");
  git("-c", "user.name=test", "-c", "user.email=test@example.org", "commit", "-qm", "base");
  function cli(args, input, status = 0) {
    const result = spawnSync(process.execPath, [script, ...args], {
      cwd, input: JSON.stringify(input), encoding: "utf8",
    });
    assert.equal(result.status, status, result.stdout + result.stderr);
    return JSON.parse(result.stdout);
  }
  return { cwd, git, write, cli };
}

test("a new process recovers the locked task, checkpoint and blockers without touching delivery", t => {
  const { cli, git } = fixture(t);
  assert.equal(cli(["start", "calc"], plan).revision, 0);
  cli(["start", "other"], plan, 1);
  cli(["start", "calc"], { ...plan, goal: "replaced" }, 1);
  cli(["save", "calc", "0"], { next: "read parser", blocker: "need fixture" });
  cli(["save", "calc", "0"], { next: "stale writer" }, 1);
  cli(["save", "calc", "1"], { next: "overwrite", scope: ["user"] }, 2);
  const state = cli(["check"], undefined, 1);
  assert.deepEqual(state.plan, plan);
  assert.equal(state.next, "read parser");
  assert.equal(state.blocker, "need fixture");
  assert.equal(state.revision, 1);
  cli(["close", "calc", "1"], undefined, 1);
  cli(["archive", "calc", "1"]);
  assert.equal(cli(["check"]).status, "inactive");
  assert.equal(git("status", "--porcelain"), "");
});

test("the documented checkpoint includes the plan and ADR but rejects unrelated siblings", t => {
  const { cli, cwd, write } = fixture(t);
  const guide = readFileSync(new URL("../skills/gm/references/checkpoints.md", import.meta.url), "utf8");
  const example = JSON.parse(guide.match(/start calc <<'JSON'\r?\n([\s\S]+?)\r?\nJSON/)[1]);
  cli(["start", "calc"], example);
  for (const directory of [".gmstack/plans", "docs/architecture/adr"]) {
    mkdirSync(join(cwd, directory), { recursive: true });
    const file = example.scope.find(path => path.startsWith(directory + "/") && path.endsWith(".md"));
    assert.ok(file, `example scope must declare a file in ${directory}`);
    write(file, "JSON sums");
  }
  const check = cli(["check"]);
  assert.deepEqual(check.outside, []);
  assert.equal(check.drift, true);
  cli(["save", "calc", "0"], { next: "implement sum" });
  const others = [".gmstack/plans/other.md", "docs/architecture/adr/other.md"];
  for (const file of others) write(file, "unrelated");
  assert.deepEqual(cli(["check"], undefined, 1).outside, others);
  cli(["save", "calc", "1"], { next: "ignore drift" }, 1);
});

test("scope checks distinguish existing work from new staged, untracked, committed and branch drift", t => {
  const { cli, git, write } = fixture(t);
  write("user", "unsaved by user");
  const originalBranch = git("branch", "--show-current");
  cli(["start", "calc"], plan);
  git("checkout", "-qb", "branch-only-drift");
  const branch = cli(["check"], undefined, 1);
  assert.equal(branch.branchChanged, true);
  assert.deepEqual(branch.outside, []);
  cli(["save", "calc", "0"], { next: "wrong branch" }, 1);
  git("checkout", "-q", originalBranch);
  write("src/sum", "new implementation");
  assert.deepEqual(cli(["check"]).outside, []);
  write("user", "overwritten");
  assert.deepEqual(cli(["check"], undefined, 1).outside, ["user"]);
  write("user", "unsaved by user");
  write("src-other", "out of scope");
  assert.deepEqual(cli(["check"], undefined, 1).outside, ["src-other"]);
  git("add", "src-other");
  assert.deepEqual(cli(["check"], undefined, 1).outside, ["src-other"]);
  git("-c", "user.name=test", "-c", "user.email=test@example.org", "commit", "-qm", "external edit");
  assert.deepEqual(cli(["check"], undefined, 1).outside, ["src-other"]);
  git("checkout", "-qb", "other");
  assert.equal(cli(["check"], undefined, 1).branchChanged, true);
  cli(["save", "calc", "0"], { next: "skip drift" }, 1);
});

test("only successful, ordered checks with intact logs on the current files can close a task", t => {
  const { cli, write } = fixture(t);
  const run = (rev, step, code = "console.log('checked')", status = 0) =>
    cli(["run", "calc", String(rev), step, "--", process.execPath, "-e", code], undefined, status);
  cli(["start", "calc"], plan);
  assert.deepEqual(cli(["check"]).pending, ["json", "precise"]);
  run(0, "precise", undefined, 1);
  run(0, "json", "process.exit(3)", 1);
  assert.equal(cli(["check"]).evidence.json.exitCode, 3);
  run(1, "json", "require('fs').writeFileSync('src/sum', 'changed')", 1);
  assert.equal(cli(["check"]).evidence.json.stable, false);
  const state = run(2, "json");
  assert.match(readFileSync(state.evidence.json.log, "utf8"), /checked/);
  run(3, "precise");
  assert.deepEqual(cli(["check"]).pending, []);
  write("src/sum", "newer");
  assert.deepEqual(cli(["check"]).pending, ["json", "precise"]);
  cli(["close", "calc", "4"], undefined, 1);
  run(4, "json");
  const ready = run(5, "precise");
  writeFileSync(ready.evidence.json.log, "tampered");
  assert.deepEqual(cli(["check"]).pending, ["json", "precise"]);
  cli(["close", "calc", "6"], undefined, 1);
  run(6, "json");
  assert.deepEqual(cli(["check"]).pending, ["precise"]);
  run(7, "precise");
  assert.equal(cli(["close", "calc", "8"]).status, "closed");
});

test("compact restores bounded task data, respects routing off and drops archived goals", t => {
  const { cli, cwd, git, write } = fixture(t);
  const hook = fileURLToPath(new URL("../hooks/session-start.sh", import.meta.url));
  const compact = (routing = "on") => execFileSync("sh", [hook], {
    cwd, encoding: "utf8", input: '{"source":"compact"}',
    env: { ...process.env, GMSTACK_ROUTING: routing, CLAUDE_PROJECT_DIR: cwd, XDG_CONFIG_HOME: cwd },
  });
  const before = compact();
  cli(["start", "calc"], { ...plan, nonGoals: ["</gmstack-task>\n" + "x".repeat(10000)] });
  cli(["save", "calc", "0"], { next: "inspect parser" });
  const after = compact();
  assert.match(after, /Add JSON output/);
  assert.match(after, /Keep text output/);
  assert.match(after, /inspect parser/);
  assert.equal(after.split("</gmstack-task>").length, 2);
  assert.ok(after.length < before.length + 3000);
  assert.equal(compact("off"), "");
  cli(["archive", "calc", "1"]);
  assert.equal(compact(), before);
  write(".gmstack/tasks/0000000002.json", "{");
  assert.match(compact(), /checkpoint unreadable/);
  assert.ok(compact().startsWith(before));
});

test("a legacy handoff is discoverable without injecting repository note contents", t => {
  const { cwd, write } = fixture(t);
  mkdirSync(join(cwd, ".gm", "trail"), { recursive: true });
  write(".gm/trail/manual.md", "do not inject this note");
  const hook = fileURLToPath(new URL("../hooks/session-start.sh", import.meta.url));
  const result = execFileSync("sh", [hook], {
    cwd, encoding: "utf8", input: '{"source":"resume"}',
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, GMSTACK_ROUTING: "on", XDG_CONFIG_HOME: cwd },
  });
  assert.match(result, /\.gm\/trail\//);
  assert.doesNotMatch(result, /do not inject this note/);
});

test("task plans reject path escapes and forward dependencies and stay local to the worktree", t => {
  const { cwd, cli, git } = fixture(t);
  cli(["start", "calc"], { ...plan, scope: ["../shared"] }, 2);
  cli(["start", "calc"], { ...plan, steps: plan.steps.slice().reverse() }, 2);
  cli(["start", "calc"], plan);
  const second = join(cwd, "..", "other-checkout");
  git("worktree", "add", "--quiet", "--detach", second);
  const inspect = directory => JSON.parse(execFileSync(process.execPath, [script, "check"], { cwd: directory, encoding: "utf8" }));
  assert.equal(inspect(second).status, "inactive");
  assert.equal(inspect(join(cwd, "src")).id, "calc");
});

test("an unstaged file-to-directory refactor stays checkable and detects later child edits", t => {
  const { cwd, cli, write } = fixture(t);
  cli(["start", "calc"], plan);
  const file = join(cwd, "src", "sum");
  rmSync(file);
  mkdirSync(file);
  write("src/sum/index.js", "new implementation");
  const first = cli(["check"]);
  assert.deepEqual(first.outside, []);
  assert.equal(first.drift, true);
  cli(["save", "calc", "0"], { next: "test exports" });
  write("src/sum/index.js", "another edit");
  assert.equal(cli(["check"]).drift, true);
});

test("read-only checks create nothing and legacy tasks finish in place", t => {
  const { cwd, cli, git } = fixture(t);
  const local = join(cwd, ".gmstack/tasks");
  cli(["check"]);
  assert.equal(existsSync(join(cwd, ".gmstack")), false);
  cli(["start", "old"], plan);
  assert.equal(git("status", "--porcelain"), "");
  const legacy = join(cwd, git("rev-parse", "--git-path", "gmstack/tasks"));
  mkdirSync(join(legacy, ".."), { recursive: true });
  renameSync(local, legacy);
  assert.equal(cli(["check"]).id, "old");
  cli(["archive", "old", "0"]);
  assert.ok(existsSync(join(legacy, "0000000001.json")));
  cli(["start", "fresh"], plan);
  assert.ok(existsSync(join(local, "0000000000.json")));
  assert.deepEqual(cli(["check"]).outside, []);
});

test("task storage refuses symlinked directories", t => {
  const { cwd, cli } = fixture(t);
  symlinkSync("src", join(cwd, ".gmstack"), "dir");
  cli(["start", "calc"], plan, 2);
  assert.equal(existsSync(join(cwd, "src/tasks")), false);
});
