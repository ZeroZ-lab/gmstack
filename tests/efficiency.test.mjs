import "./git-env.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const gm = fileURLToPath(new URL("../skills/gm/", import.meta.url));
const program = join(gm, "scripts/check-playbooks.mjs");
const read = path => readFileSync(join(gm, path), "utf8").trim();
const names = ["feature", "bug-fix", "refactor"];

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "gm local "));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const env = { ...process.env, HOME: cwd, XDG_CONFIG_HOME: join(cwd, ".config"),
    GMSTACK_ADAPTIVE: "0", GMSTACK_PILOT: "0" };
  const git = (...args) => {
    const r = spawnSync("git", args, { cwd, env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  git("init", "-q");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "-qm", "initial", "--allow-empty");
  const run = (args, overrides) => spawnSync(process.execPath, [program, ...args],
    { cwd, env: { ...env, ...overrides }, encoding: "utf8" });
  return { cwd, run, git };
}

test("local delivery keeps the entire selected workflow, delivery checks and non-negotiables", t => {
  const { git, run, cwd } = fixture(t);
  writeFileSync(join(cwd, "notes.local"), "unrelated\n");
  const before = git("status", "--short", "--ignored");
  const execution = read("SKILL.md").split("## Execution")[1].split("## Non-negotiables")[0].trim();
  const rules = read("SKILL.md").split("## Non-negotiables")[1].split("## Default loop")[0].trim();
  for (const name of names) {
    const local = run(["--local", name]);
    assert.equal(local.status, 0, local.stderr);
    assert.ok(local.stdout.includes(read("playbooks/" + name + ".md")), name);
    assert.ok(local.stdout.includes(read("references/delivery.md")));
    assert.ok(local.stdout.includes(execution));
    assert.ok(local.stdout.includes(rules));
    assert.match(local.stdout, /## Local delivery/);
    const advice = [...local.stdout.matchAll(/^### (feature|bug-fix|refactor)$/gm)];
    assert.deepEqual(advice.map(match => match[1]), [name]);
    if (name === "refactor") assert.match(local.stdout, /temporary files[^\n]+data URLs/);
    const probe = local.stdout.split("\n").find(text => text.startsWith("Node negative control (argv) "));
    if (name === "refactor") {
      assert.deepEqual(JSON.parse(probe.slice("Node negative control (argv) ".length)),
        ["node", join(gm, "scripts/probe.mjs")]);
    } else assert.equal(probe, undefined);
    assert.match(local.stdout, /checkpoints/i);
    assert.match(local.stdout, /negative control/i);
    assert.match(local.stdout, /skipped/i);
    assert.match(local.stdout, /check-report\.mjs/);
    assert.match(local.stdout, /shared contract/);
    assert.equal(local.stdout.match(/^# Playbook:/gm).length, 1);
    assert.equal(local.stdout.match(/^# Delivery checks/gm).length, 1);
    assert.doesNotMatch(local.stdout, /## Default loop|## Chat-only proposals/);
  }
  assert.equal(git("status", "--short", "--ignored"), before);
});

test("local delivery declines pilots, adaptive mode, managed projects and active or broken checkpoints", t => {
  const { run, cwd } = fixture(t);
  function full(env) {
    const r = run(["--local", "feature"], env);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /full.*gm\/SKILL\.md/i);
    assert.doesNotMatch(r.stdout, /## Local delivery|# Playbook:/);
  }
  full({ GMSTACK_PILOT: "1" });
  full({ GMSTACK_ADAPTIVE: "1" });
  const tasks = join(cwd, ".gmstack/tasks");
  mkdirSync(tasks, { recursive: true });
  const file = join(tasks, "0000000000.json");
  writeFileSync(file, "broken");
  full();
  writeFileSync(file, JSON.stringify({ status: "active", version: 1, revision: 0, id: "abc",
    plan: { goal: "prior", constraints: [], nonGoals: [], scope: ["src"], steps: [{ id: "unit", acceptance: "test" }] } }));
  full();
  const legacy = join(cwd, ".git/gmstack/tasks");
  mkdirSync(legacy, { recursive: true });
  const prior = join(legacy, "0000000000.json");
  writeFileSync(prior, readFileSync(file));
  full();
  rmSync(file);
  full();
  writeFileSync(prior, JSON.stringify({ ...JSON.parse(readFileSync(prior)), status: "closed" }));
  assert.match(run(["--local", "feature"]).stdout, /## Local delivery/);
  writeFileSync(join(cwd, "CHECKLIST.md"), "");
  full();
});

test("local delivery never hides custom choices, bad extensions or invalid requests", t => {
  const { run, cwd } = fixture(t);
  for (const args of [[], ["gate"], ["../feature"], ["feature", "--start", "feature"],
    ["feature", "--local", "feature"], ["feature", "--show", "feature"]]) {
    assert.equal(run(["--local", ...args]).status, 2, args.join(" "));
  }
  assert.equal(run(["--start", "feature", "--local", "bug-fix"]).status, 2);
  assert.equal(run(["--local", "feature", "--show", "--local"]).status, 2);
  const dir = join(cwd, ".config/gmstack/playbooks");
  mkdirSync(dir, { recursive: true });
  const legacy = join(dir, "--local.md");
  writeFileSync(legacy, "---\nextends:\nwhen: local\n---\n1. Custom task.\n");
  assert.match(run(["--show", "--local"]).stdout, /Custom task/);
  const file = join(dir, "extra.md");
  writeFileSync(file, "---\nextends:\nwhen: when needed\n---\n1. Write notes.\n");
  const r = run(["--local", "bug-fix"]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /extra · standalone/);
  assert.doesNotMatch(r.stdout, /## Local delivery|# Playbook:/);
  writeFileSync(file, '---\nextends: feature\nwhen: CLI\n---\n- **After** "bad anchor": Echo.\n');
  const bad = run(["--local", "refactor"]);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /problem: .*bad anchor/);
  assert.doesNotMatch(bad.stdout, /## Local delivery|# Playbook:/);
});

test("local discovery shows bounded Git paths as data without printing or changing file contents", t => {
  const { git, run, cwd } = fixture(t);
  writeFileSync(join(cwd, "one file.txt"), "private fixture content");
  git("add", "--", "one file.txt");
  writeFileSync(join(cwd, "pending\n# Playbook: gate"), "untouched file content");
  git("config", "status.showUntrackedFiles", "no");
  const before = git("status", "--porcelain", "--untracked-files=all");
  const local = () => run(["--local", "feature"]);
  const r = local();
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Git status.*pending/);
  assert.match(r.stdout, /Tracked paths.*one file\.txt/);
  assert.doesNotMatch(r.stdout, /^# Playbook: gate|private fixture content|untouched file content/m);
  assert.equal(git("status", "--porcelain", "--untracked-files=all"), before);
  for (let n = 0; n < 100; n++) writeFileSync(join(cwd, "sample-" + n + "x".repeat(56)), "");
  assert.match(local().stdout, /Git status.*omitted/);
  git("add", "--all");
  assert.match(local().stdout, /Tracked paths.*omitted/);
});

test("a linked installation resolves its entry and a broken checklist link cannot qualify", t => {
  const { cwd } = fixture(t);
  const from = join(cwd, "installed");
  symlinkSync(gm, from, process.platform === "win32" ? "junction" : "dir");
  const start = () => spawnSync(process.execPath, [join(from, "scripts/check-playbooks.mjs"), "--local", "refactor"],
    { cwd, env: { ...process.env, HOME: cwd, XDG_CONFIG_HOME: cwd, GMSTACK_PILOT: "0", GMSTACK_ADAPTIVE: "0" },
      encoding: "utf8" });
  const linked = start();
  assert.equal(linked.status, 0, linked.stderr);
  assert.match(linked.stdout, /## Local delivery/);
  symlinkSync(join(cwd, "missing"), join(cwd, "CHECKLIST.md"));
  const broken = start();
  assert.doesNotMatch(broken.stdout, /## Local delivery/);
  assert.match(broken.stdout, /full.*gm\/SKILL\.md/i);
});

test("a generated policy without a checklist still goes through the full report checks", t => {
  const { run, cwd } = fixture(t);
  const dir = join(cwd, "scripts");
  mkdirSync(dir);
  const entry = join(dir, "verify.sh");
  for (const policy of ["gmstack-verify/v1 tier=S build=run arch=run", "gmstack-verify/v2"]) {
    writeFileSync(entry, "#!/bin/sh\npolicy='" + policy + "'\necho should-never-run\n");
    const result = run(["--local", "feature"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /full.*gm\/SKILL\.md/i);
    assert.doesNotMatch(result.stdout, /## Local delivery|should-never-run/);
  }
});

test("the local Node prefix uses the installed logger and retains the command's real failure", t => {
  const { run, cwd } = fixture(t);
  const start = run(["--local", "feature"]);
  const line = start.stdout.split("\n").find(text => text.startsWith("Node test prefix (argv) "));
  assert.ok(line);
  const prefix = JSON.parse(line.slice("Node test prefix (argv) ".length));
  assert.deepEqual(prefix, ["node", join(gm, "../verify/scripts/test-output.mjs"), "--"]);
  const result = spawnSync(prefix[0], [...prefix.slice(1), process.execPath, "-e",
    "console.error('missing stage'); process.exitCode = 19"], {
    cwd, encoding: "utf8", env: { ...process.env, TMPDIR: cwd, TMP: cwd, TEMP: cwd },
  });
  assert.equal(result.status, 19);
  const { log, exit } = JSON.parse(result.stderr);
  assert.equal(exit, 19);
  assert.match(result.stdout, /missing stage/);
  assert.equal(readFileSync(log, "utf8"), result.stdout);
});

test("shell routing distinguishes new behavior, existing defects and unchanged behavior before local entry", () => {
  const routing = read("../../hooks/routing.md");
  const start = routing.split("\n").find(line => line.includes("--local NAME"));
  assert.ok(start);
  assert.match(start, /feature for new behavior/);
  assert.match(start, /bug-fix for an existing defect/);
  assert.match(start, /refactor for unchanged behavior/);
  assert.match(start, /full gm\/SKILL\.md/);
});

test("an incomplete local method cannot produce a partial workflow", t => {
  const { cwd } = fixture(t);
  const dir = join(cwd, "plugin copy", "gm");
  cpSync(gm, dir, { recursive: true });
  const original = read("references/local.md");
  for (const broken of [
    original.replace("### feature", "### unrelated"),
    original + "\n### feature\n\nDuplicate\n",
    original.replace(/### feature[\s\S]+?### bug-fix/, "### feature\n\n### bug-fix"),
  ]) {
    writeFileSync(join(dir, "references/local.md"), broken);
    const result = spawnSync(process.execPath, [join(dir, "scripts/check-playbooks.mjs"), "--local", "feature"],
      { cwd, encoding: "utf8", env: { ...process.env, HOME: cwd, XDG_CONFIG_HOME: cwd, GMSTACK_PILOT: "0", GMSTACK_ADAPTIVE: "0" } });
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /Incomplete instructions/);
  }
});

function exerciseProbe(t) {
  const { cwd } = fixture(t);
  const folder = join(cwd, "project");
  const temp = join(cwd, "scratch");
  mkdirSync(folder);
  mkdirSync(temp);
  const save = (file, text) => writeFileSync(join(folder, file), text);
  const sample = "export const sum = (a, b) => a + b;";
  save("sum.mjs", sample);
  save("numbers.json", "[2,3]");
  save("case.mjs", `
    import test from "node:test";
    import assert from "node:assert/strict";
    import { readFileSync } from "node:fs";
    import { sum } from "./sum.mjs";
    const [a,b] = JSON.parse(readFileSync("./numbers.json"));
    test("adds two values", () => assert.equal(sum(a,b), 5));
    test("keeps zero", () => assert.equal(sum(0,0), 0));
  `);
  const run = (...args) => {
    const result = spawnSync(process.execPath, [join(gm, "scripts/probe.mjs"), ...args], {
      cwd: folder, encoding: "utf8", env: { ...process.env, HOME: cwd, TMPDIR: temp, TEMP: temp, TMP: temp },
    });
    assert.deepEqual(readdirSync(temp), []);
    assert.equal(readFileSync(join(folder, "sum.mjs"), "utf8"), sample);
    return result;
  };
  return { run, save, folder, args: ["case.mjs", "sum.mjs", "a + b", "a - b"] };
}

test("a probe runs one original and independent variants, preserving errors and surviving cases", t => {
  const { run, args } = exerciseProbe(t);
  const r = run(...args, "a + b", "b + a", "a + b", "a + b + 1", "--", "numbers.json");
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout.match(/^original exit 0/gm)?.length, 1);
  assert.match(r.stdout, /variant 1 exit 1[\s\S]*ERR_ASSERTION/);
  assert.match(r.stdout, /variant 2 exit 0.*survived/);
  assert.match(r.stdout, /variant 3 exit 1[\s\S]*keeps zero/);
  assert.equal(run(...args.slice(0, 3), "b + a", "--", "numbers.json").status, 0);
});

test("invalid or ineffective controls cannot run a candidate", t => {
  const { run, args, save, folder } = exerciseProbe(t);
  symlinkSync(join(folder, "sum.mjs"), join(folder, "link.mjs"));
  for (const call of [
    [], [...args, "partial"], [...args, "--", "../other.mjs"], [...args, "--", "case.mjs"],
    ["case.mjs", "link.mjs", "a + b", "0"], [...args, "a", "noop"],
    [...args, "missing", "0"], [...args, "a + b", "a + b"],
  ]) {
    const result = run(...call);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
  }
  const missing = run(...args);
  assert.equal(missing.status, 2);
  assert.doesNotMatch(missing.stdout, /variant 1/);
  save("case.mjs", "");
  assert.equal(run(...args).status, 2);
  save("case.mjs", "import test from 'node:test'; test.skip('ignored', () => {});");
  assert.equal(run(...args).status, 2);
});

test("setup and permission failures stay distinct from failing assertions", t => {
  const { run, args } = exerciseProbe(t);
  for (const invalid of ["syntax !", "process.exit(1)", "process.getBuiltinModule('fs').readFileSync('../outside')"]) {
    const r = run(...args.slice(0, 3), invalid, "--", "numbers.json");
    assert.equal(r.status, 2);
    assert.match(r.stdout, /original exit 0/);
  }
});

test("a probe cannot write to the project or start with skipped or changing cases", t => {
  const { run, save, folder, args } = exerciseProbe(t);
  const path = join(folder, "sentinel");
  save("sentinel", "unchanged");
  save("case.mjs", `
    import { writeFileSync } from "node:fs";
    import test from "node:test";
    import { sum } from "./sum.mjs";
    test("writes", () => writeFileSync(${JSON.stringify(path)}, "changed"));
  `);
  const r = run(...args);
  assert.equal(r.status, 2);
  assert.match(r.stdout, /ERR_ACCESS_DENIED/);
  assert.equal(readFileSync(path, "utf8"), "unchanged");
  save("case.mjs", `
    import test from "node:test";
    import { sum } from "./sum.mjs";
    test("case " + sum(1,2), () => {});
  `);
  const changed = run(...args);
  assert.equal(changed.status, 2);
  assert.match(changed.stderr, /Test list changed/);
});

test("a blocked variant stays blocked without discarding results for independent edits", t => {
  const { run, args, save } = exerciseProbe(t);
  const mixed = run(...args.slice(0, 3), "syntax !", "a + b", "a - b", "--", "numbers.json");
  assert.equal(mixed.status, 2);
  assert.match(mixed.stderr, /variant 1/);
  assert.match(mixed.stdout, /variant 2 exit 1[\s\S]*ERR_ASSERTION/);
  save("case.mjs", `
    import test from "node:test";
    import { sum } from "./sum.mjs";
    if (sum(2,3) !== 5) process.exit(0);
    test("addition", () => {});
  `);
  const early = run(...args);
  assert.equal(early.status, 2);
  assert.doesNotMatch(early.stdout, /variant 1 exit 0.*survived/);
});

for (const hook of ["beforeEach", "afterEach"]) {
  test(`a failing assertion in ${hook} is a blocked control`, t => {
    const { run, args, save } = exerciseProbe(t);
    save("case.mjs", `
      import { test, ${hook} } from "node:test";
      import assert from "node:assert/strict";
      import { sum } from "./sum.mjs";
      ${hook}(() => assert.equal(sum(2,3), 5));
      test("check", () => {});
    `);
    const r = run(...args);
    assert.match(r.stdout, /failureType: 'hookFailed'/);
    assert.match(r.stdout, /ERR_ASSERTION/);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /variant 1 blocked/);
  });
}

test("an error code alone cannot stand in for a test assertion", t => {
  const { run, args, save } = exerciseProbe(t);
  save("case.mjs", `
    import test from "node:test";
    import { sum } from "./sum.mjs";
    test("custom failure", () => {
      if (sum(2,3) !== 5) throw Object.assign(new Error("setup failure"), {code:"ERR_ASSERTION"});
    });
  `);
  const r = run(...args);
  assert.match(r.stdout, /setup failure/);
  assert.equal(r.status, 2);
});

test("an uncaught error after a failing test blocks the control and remains visible", t => {
  const { run, args, save } = exerciseProbe(t);
  save("case.mjs", `
    import test from "node:test";
    import assert from "node:assert/strict";
    import { sum } from "./sum.mjs";
    test("late exception", () => {
      if (sum(2,3) !== 5) setTimeout(() => { throw Error("late error"); }, 10);
      assert.equal(sum(2,3),5);
    });
  `);
  const r = run(...args);
  assert.match(r.stdout, /ERR_ASSERTION/);
  assert.match(r.stdout + r.stderr, /late error/);
  assert.equal(r.status, 2);
});

test("a test context hook is not a test-body assertion", t => {
  const { run, args, save } = exerciseProbe(t);
  save("case.mjs", `
    import test from "node:test";
    import assert from "node:assert/strict";
    import { sum } from "./sum.mjs";
    test("setup", t => { t.before(() => assert.equal(sum(2,3), 5)); });
  `);
  const r = run(...args);
  assert.match(r.stdout + r.stderr, /ERR_ASSERTION/);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /variant 1 blocked/);
});

test("a fatal teardown on stderr invalidates otherwise valid TAP", t => {
  const { run, args, save } = exerciseProbe(t);
  save("case.mjs", `
    import test from "node:test";
    import assert from "node:assert/strict";
    import { sum } from "./sum.mjs";
    process.on("exit", () => { if (sum(2,3) !== 5) throw Error("teardown failure"); });
    test("addition", () => assert.equal(sum(2,3), 5));
  `);
  const r = run(...args);
  assert.match(r.stderr, /teardown failure/);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /variant 1 blocked/);
});

test("shell hosts keep standard discovery unless the user explicitly requests local delivery", () => {
  const route = read("../../hooks/routing.md").split("\n").find(line => line.includes("--local NAME"));
  assert.match(route, /^Only when the user explicitly requests local delivery/);
  const entry = read("SKILL.md");
  assert.match(entry, /At repo root run .*check-playbooks\.mjs.* once\. Add `--start <name>`/);
  assert.match(entry, /Only when the user explicitly requests local delivery.*--local NAME/);
});

test("truncating a deep setup stack cannot make it a test assertion", t => {
  const { run, args, save } = exerciseProbe(t);
  save("case.mjs", `
    import test from "node:test";
    import assert from "node:assert/strict";
    import { sum } from "./sum.mjs";
    test("deep setup", t => {
      function setup(n) { return n ? setup(n - 1) : assert.equal(sum(2, 3), 5); }
      t.before(() => setup(16));
    });
  `);
  const r = run(...args);
  assert.match(r.stdout, /ERR_ASSERTION/);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /variant 1 blocked/);
});

test("asynchronous test-body assertions with runner evidence still qualify", t => {
  const { run, args, save } = exerciseProbe(t);
  save("case.mjs", `
    import test from "node:test";
    import assert from "node:assert/strict";
    import { sum } from "./sum.mjs";
    test("addition", async () => assert.equal(await sum(2, 3), 5));
  `);
  const r = run(...args);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /variant 1 exit 1[\s\S]*ERR_ASSERTION/);
});

test("the refactor probe can load without the project generator or architecture catalog", t => {
  const { args, folder } = exerciseProbe(t);
  const bundle = join(folder, "skills");
  for (const file of ["gm/scripts/probe.mjs", "init/scripts/files.mjs", "init/scripts/inspect.mjs",
    "init/scripts/verify-template.mjs", "verify/scripts/report.mjs"]) {
    cpSync(join(gm, "..", file), join(bundle, file));
  }
  const result = spawnSync(process.execPath, [join(bundle, "gm/scripts/probe.mjs"), ...args, "--", "numbers.json"],
    { cwd: folder, encoding: "utf8" });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /original exit 0[\s\S]*variant 1 exit 1[\s\S]*ERR_ASSERTION/);
});
