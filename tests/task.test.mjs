import "./git-env.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { closeSync, openSync, existsSync, renameSync, symlinkSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, chmodSync } from "node:fs";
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
      cwd, input: JSON.stringify(input), encoding: "utf8", maxBuffer: 4 * 1024 * 1024,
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

// SessionStart may exit without reading stdin, especially when routing is
// disabled. A file gives it the event without racing a write to a closed pipe.
function sessionStart(cwd, source, routing = "on") {
  const hook = fileURLToPath(new URL("../hooks/session-start.sh", import.meta.url));
  const event = join(cwd, "..", "session.json");
  writeFileSync(event, JSON.stringify({ source }));
  const stdin = openSync(event, "r");
  try {
    return execFileSync("sh", [hook], {
      cwd, encoding: "utf8", stdio: [stdin, "pipe", "pipe"],
      env: { ...process.env, GMSTACK_ROUTING: routing, CLAUDE_PROJECT_DIR: cwd, XDG_CONFIG_HOME: cwd },
    });
  } finally {
    closeSync(stdin);
  }
}

test("compact restores bounded task data, respects routing off and drops archived goals", t => {
  const { cli, cwd, write } = fixture(t);
  const compact = routing => sessionStart(cwd, "compact", routing);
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

test("DSH preserves literal task text on session resume", async t => {
  const { routingContext } = await import("../dsh/index.js");
  const { cli, cwd } = fixture(t);
  const goal = "Review gmstack:plan, `gmstack:gm` and gmstack: tags";
  cli(["start", "calc"], { ...plan, goal });
  const text = await routingContext(cwd, {
    env: { ...process.env, GMSTACK_ROUTING: "on", XDG_CONFIG_HOME: cwd },
  });
  assert.match(text, /invoke `gm`/);
  assert.ok(text.includes(JSON.stringify(goal)));
});

test("a legacy handoff is discoverable without injecting repository note contents", t => {
  const { cwd, write } = fixture(t);
  mkdirSync(join(cwd, ".gm", "trail"), { recursive: true });
  write(".gm/trail/manual.md", "do not inject this note");
  const result = sessionStart(cwd, "resume");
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

test("a declared success marker is required even when a wrapper exits zero", t => {
  const { cli } = fixture(t);
  const guarded = { ...plan, steps: [{ ...plan.steps[0], expect: '"replay":"passed"' }, plan.steps[1]] };
  for (const expect of [null, 1, "", "  "]) {
    cli(["start", "calc"], { ...plan, steps: [{ ...plan.steps[0], expect }] }, 2);
  }
  cli(["start", "calc"], guarded);
  const run = (rev, code, status = 0) =>
    cli(["run", "calc", String(rev), "json", "--", process.execPath, "-e", code], undefined, status);
  const failed = run(0, 'console.log(JSON.stringify({ replay: "failed" }))', 1);
  assert.equal(failed.evidence.json.exitCode, 0);
  const blocked = cli(["check"]);
  assert.equal(blocked.pendingReasons.json, "missing output");
  assert.deepEqual(blocked.pending, ["json", "precise"]);
  cli(["run", "calc", "1", "precise", "--", process.execPath, "-v"], undefined, 1);
  cli(["close", "calc", "1"], undefined, 1);
  run(1, 'console.log(JSON.stringify({ replay: "passed" })); process.exit(1)', 1);
  assert.equal(cli(["check"]).pendingReasons.json, "command failed");
  const ok = run(2, 'console.log(JSON.stringify({ replay: "passed" }))');
  assert.deepEqual(ok.pending, ["precise"]);
  writeFileSync(ok.evidence.json.log, "changed");
  assert.equal(cli(["check"]).pendingReasons.json, "invalid log");
});

test("check explains downstream invalidation and prioritizes the first stale criterion", t => {
  const { cli, write } = fixture(t);
  cli(["start", "calc"], { ...plan, steps: [...plan.steps,
    { id: "client", acceptance: "legacy client", dependsOn: ["precise"] },
    { id: "independent", acceptance: "independent" }] });
  const run = (id, rev) => cli(["run", "calc", String(rev), id, "--", process.execPath, "-v"]);
  ["json", "precise", "client", "independent"].forEach(run);
  run("json", 4);
  const next = cli(["check"]);
  assert.deepEqual(next.pending, ["precise", "client"]);
  assert.deepEqual(next.pendingReasons, { precise: "dependency: json", client: "dependency: precise" });
  run("precise", 5);
  run("client", 6);
  write("src/sum", "drift");
  const stale = cli(["check"]);
  assert.equal(stale.next, "integer sum");
  assert.equal(stale.pendingReasons.json, "snapshot changed");
  assert.deepEqual(stale.changed, ["src/sum"]);
  cli(["save", "calc", "7"], { next: "check user draft" });
  assert.equal(cli(["check"]).next, "check user draft");
});

test("reconcile pins exact external user edits without expanding scope or granting evidence", t => {
  const { cli, write, cwd, git } = fixture(t);
  write("draft", "before");
  cli(["start", "calc"], plan);
  const run = (id, rev) => cli(["run", "calc", String(rev), id, "--", process.execPath, "-v"]);
  run("json", 0);
  run("precise", 1);
  write("user", "deployment change");
  write("draft", "owner update");
  const pending = cli(["check"], undefined, 1);
  const approval = { fingerprint: pending.fingerprint, paths: ["draft", "user"], reason: "Owner identified both changes" };
  const accept = (message, code) => cli(["reconcile", "calc", "2"], message, code);
  for (const paths of [["draft"], ["draft", "user", "src"], ["draft", "draft"], ["*"]]) {
    accept({ ...approval, paths }, 1);
  }
  accept({ ...approval, reason: "" }, 2);
  accept({ ...approval, scope: ["user"] }, 2);
  write("src/sum", "concurrent");
  accept(approval, 1);
  write("src/sum", "original");
  const before = git("status", "--porcelain");
  const updated = accept(approval, 0);
  assert.equal(updated.revision, 3);
  assert.deepEqual(updated.plan, plan);
  assert.deepEqual(updated.evidence, {});
  assert.equal(git("status", "--porcelain"), before);
  assert.equal(readFileSync(join(cwd, "draft"), "utf8"), "owner update");
  accept(approval, 1);
  const current = cli(["check"]);
  assert.deepEqual(current.outside, []);
  assert.deepEqual(current.pending, ["json", "precise"]);
  assert.equal(current.next, "integer sum");
  cli(["close", "calc", "3"], undefined, 1);
  run("json", 3);
  run("precise", 4);
  write("user", "changed again");
  assert.deepEqual(cli(["check"], undefined, 1).outside, ["user"]);
  cli(["close", "calc", "5"], undefined, 1);
  write("user", "deployment change");
  cli(["close", "calc", "5"]);
});

test("reconcile accepts more than 1 MiB of reviewed paths with literal Git metacharacters", t => {
  const { cli, cwd, git, write } = fixture(t);
  const parent = Array(3).fill("p".repeat(180)).join("/");
  mkdirSync(join(cwd, parent), { recursive: true });
  const paths = Array.from({ length: 1600 }, (_, i) => parent + "/" + "f".repeat(128) + i);
  paths.push("\uFEFFname", "tab\tand\nline", ":(glob)special*");
  assert.ok(paths.join("\0").length > 1024 * 1024);
  for (const path of paths) write(path, "original");
  git("add", ".");
  git("-c", "user.name=test", "-c", "user.email=test@example.org", "commit", "-qm", "bulk");
  cli(["start", "calc"], plan);
  for (const path of paths) write(path, "reviewed edit");
  const { fingerprint, outside } = cli(["check"], undefined, 1);
  assert.deepEqual(new Set(outside), new Set(paths));
  const approved = cli(["reconcile", "calc", "0"], { fingerprint, paths, reason: "Reviewed all edits" });
  assert.equal(approved.external.length, paths.length);
  assert.deepEqual(cli(["check"]).outside, []);
  write(paths[0], "another change");
  assert.deepEqual(cli(["check"], undefined, 1).outside, [paths[0]]);
});

test("reconcile cannot clear a blocker, approve deletions, staged edits or branch drift", t => {
  const { cli, write, git, cwd } = fixture(t);
  cli(["start", "calc"], plan);
  cli(["save", "calc", "0"], { next: "look up data", blocker: "need contract" });
  const branch = git("branch", "--show-current");
  const attempt = (exit = 1) => {
    const { fingerprint, outside } = cli(["check"], undefined, 1);
    return cli(["reconcile", "calc", "1"], { fingerprint, paths: outside, reason: "Owner update" }, exit);
  };
  rmSync(join(cwd, "user"));
  attempt();
  symlinkSync("src/sum", join(cwd, "user"));
  attempt();
  rmSync(join(cwd, "user"));
  write("user", "unstaged");
  git("checkout", "-qb", "new-branch");
  attempt();
  git("checkout", "-q", branch);
  git("add", "user");
  attempt();
  git("restore", "--staged", "user");
  assert.equal(attempt(0).blocker, "need contract");
  cli(["run", "calc", "2", "json", "--", process.execPath, "-v"], undefined, 1);
});

test("reconciliation cannot adopt new untracked content or a moved HEAD", t => {
  const { cli, write, git } = fixture(t);
  cli(["start", "calc"], plan);
  const blocked = () => {
    const { fingerprint, outside } = cli(["check"], undefined, 1);
    cli(["reconcile", "calc", "0"], { paths: outside, fingerprint, reason: "User listed files" }, 1);
    assert.equal(cli(["check"], undefined, 1).revision, 0);
  };
  write("unplanned", "new");
  blocked();
  git("add", "unplanned");
  git("-c", "user.name=test", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "unrelated");
  blocked();
});

test("a manual note cannot be replaced by the checkpoint directory", t => {
  const { cwd, cli, write } = fixture(t);
  mkdirSync(join(cwd, ".gmstack"));
  write(".gmstack/tasks", "unrelated manual notes");
  for (const args of [["check"], ["start", "calc"]]) {
    const error = cli(args, plan, 2);
    assert.match(error.message, /reserved.*reports/i);
    assert.equal(readFileSync(join(cwd, ".gmstack/tasks"), "utf8"), "unrelated manual notes");
  }
});

test("a renamed revision cannot conceal a gap in a checkpoint journal", t => {
  const { cwd, cli } = fixture(t);
  cli(["start", "calc"], plan);
  cli(["save", "calc", "0"], { next: "check probe" });
  const dir = join(cwd, ".gmstack/tasks");
  renameSync(join(dir, "0000000001.json"), join(dir, "0000000003.json"));
  assert.match(cli(["check"], undefined, 2).message, /invalid checkpoint history/);
});

test("hidden tracked paths cannot start, advance or close an unverified task", t => {
  const { cli, git, write } = fixture(t);
  const one = { ...plan, steps: plan.steps.slice(0, 1) };
  git("update-index", "--assume-unchanged", "user");
  assert.match(cli(["start", "calc"], one, 2).message, /assume-unchanged/);
  assert.equal(cli(["check"]).status, "inactive");
  git("update-index", "--no-assume-unchanged", "user");
  cli(["start", "calc"], one);
  cli(["run", "calc", "0", "json", "--", process.execPath, "-e", ""]);
  for (const flag of ["assume-unchanged", "skip-worktree"]) {
    git("update-index", "--" + flag, "user");
    write("user", "outside edit");
    assert.match(cli(["check"], undefined, 2).message, /skip-worktree/);
    cli(["close", "calc", "1"], undefined, 2);
    assert.match(git("ls-files", "-v", "user"), /^[a-zS] /);
    git("update-index", "--no-" + flag, "user");
    const changed = cli(["check"], undefined, 1);
    assert.equal(changed.revision, 1);
    assert.deepEqual(changed.outside, ["user"]);
    assert.deepEqual(changed.pending, ["json"]);
    write("user", "original");
  }
  assert.equal(cli(["close", "calc", "1"]).status, "closed");
});

test("task scope and reconciliation see executable changes even with core.filemode off",
  { skip: process.platform === "win32" }, t => {
    const { cwd, git, cli } = fixture(t);
    git("config", "core.filemode", "false");
    cli(["start", "calc"], plan);
    chmodSync(join(cwd, "user"), 0o755);
    const state = cli(["check"], undefined, 1);
    assert.deepEqual(state.outside, ["user"]);
    cli(["reconcile", "calc", "0"], { paths: state.outside, fingerprint: state.fingerprint, reason: "Reviewed" }, 1);
    assert.equal(git("config", "core.filemode"), "false");
  });

test("checkpoint and candidate reads do not invoke the configured Git file monitor",
  { skip: process.platform === "win32" }, t => {
    const { cwd, git, cli } = fixture(t);
    const monitor = join(cwd, ".git", "monitor");
    writeFileSync(monitor, '#!/bin/sh\n: > "$0.log"\nexit 1\n', { mode: 0o700 });
    git("config", "core.fsmonitor", monitor);
    cli(["start", "calc"], plan);
    cli(["check"]);
    execFileSync(process.execPath, [script, "context"], { cwd });
    const candidate = fileURLToPath(new URL("../skills/gm/scripts/candidate.mjs", import.meta.url));
    execFileSync(process.execPath, [candidate], { cwd });
    assert.equal(existsSync(monitor + ".log"), false);
    assert.equal(git("config", "core.fsmonitor"), monitor);
  });
