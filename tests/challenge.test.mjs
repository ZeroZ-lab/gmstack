import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../skills/verify/scripts/challenge.mjs", import.meta.url));
const source = "export const twice = n => n * 2;\n";
const code = "import {twice} from '../../src/api.mjs';\nfunction check(expect) { expect(twice(7) === 14, 'must double'); }";
const rule = (name, behavior) => ({ name, covers: ["price"], why: "Honor the price.",
  custom: { type: "check", allow: "Double.", reject: "No effect.", ...behavior } });
const spec = { tier: "S", stack: "javascript", requirements: { price: "Double the price." },
  decisions: [rule("amount", { code })] };
const control = {
  rule: "amount", file: "src/api.mjs", match: "n * 2", allow: "n + n", operator: "increment", expect: "must double",
};

function lab(t) {
  const cwd = mkdtempSync(join(tmpdir(), "gm test rules-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const pkg = join(cwd, "pkg"), temp = join(cwd, "temporary");
  mkdirSync(join(pkg, "src"), { recursive: true });
  mkdirSync(temp);
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ scripts: {
    arch: "touch forbidden", test: "touch forbidden", lint: "touch forbidden",
  } }));
  writeFileSync(join(pkg, control.file), source);
  const run = (design, args, extra = {}) => spawnSync(process.execPath, [cli, ...args], {
    input: JSON.stringify(design), cwd, encoding: "utf8", timeout: 20000,
    env: { ...process.env, TMPDIR: temp, ...extra },
  });
  function cases(probes, files = [control.file]) {
    writeFileSync(join(cwd, "cases.json"), JSON.stringify({ version: 1, files, probes }));
    return ["--root", "pkg", "--cases", "cases.json"];
  }
  function ok(design, args, status = 0, env) {
    const r = run(design, args, env);
    assert.equal(r.status, status, r.error?.message ?? r.stderr + r.stdout);
    assert.equal(r.stderr, "");
    assert.deepEqual(readdirSync(temp), []);
    return JSON.parse(r.stdout);
  }
  function bad(design, args, pattern, extra) {
    const r = run(design, args, extra);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, pattern);
    assert.deepEqual(readdirSync(temp), []);
  }
  return { cwd, pkg, temp, cases, run, ok, bad };
}

test("planning reads the original design and cases, groups exact duplicates and never executes a command or a test", t => {
  const { cwd, pkg, cases, ok } = lab(t);
  const marker = join(cwd, "executed");
  const program = "import {writeFileSync} from 'node:fs'; writeFileSync(" + JSON.stringify(marker) + ",'x');\n" + code;
  const command = ["node", "-e", "require('fs').writeFileSync(" + JSON.stringify(marker) + ",'x')"];
  const input = { ...spec, decisions: [rule("amount", { code: program }), rule("copy", { code: program }),
    rule("native", { command }), rule("native-copy", { command }),
    { name: "policy", why: "Needs an owner.", covers: ["price"], manual: "Review with finance." }] };
  const args = cases([control]);
  const report = ok(input, args);
  assert.equal(report.mode, "plan");
  assert.deepEqual(report.duplicates, [
    { kind: "program", ids: ["amount", "copy"] }, { kind: "command", ids: ["native", "native-copy"] },
  ]);
  assert.equal(report.manual[0].decision, "policy");
  assert.deepEqual(report.unprobed.map(r => r.id).sort(), ["copy", "native", "native-copy"]);
  assert.deepEqual(report.checks[0].rules, [{ id: "amount", decision: "amount", covers: ["price"] }]);
  assert.equal(report.checks[0].program, ".gmstack/contracts/amount.mjs");
  assert.equal(report.trials[0].strategy, "increment");
  assert.equal(report.trials[0].line, 1);
  assert.equal(report.trials[0].outcome, "planned");
  assert.equal(report.trials[0].stages, undefined);
  assert.deepEqual(ok(input, args), report);
  assert.ok(!JSON.stringify(report).includes("writeFileSync"));
  assert.ok(!JSON.stringify(report).includes("must double"));
  assert.equal(existsSync(marker), false);
  assert.deepEqual(readdirSync(pkg), ["package.json", "src"]);
  const external = ok({ ...spec, decisions: [rule("only", { command })] }, ["--root", "pkg", "--run"], 1);
  assert.equal(external.unprobed[0].reason, "external-command");
  assert.deepEqual(external.trials, []);
  assert.equal(existsSync(marker), false);
});

test("only an approved literal source site may change, all controls validate before execution", t => {
  const { cwd, pkg, cases, bad } = lab(t);
  symlinkSync("api.mjs", join(pkg, "src/link.mjs"));
  symlinkSync("src", join(pkg, "alias"));
  for (const [fields, pattern] of [
    [{ rule: "other" }, /rule|program/i], [{ file: "../escape.mjs" }, /path|file/i],
    [{ file: "src/other.mjs" }, /file|listed/i], [{ match: "" }, /match|site/i],
    [{ match: "absent marker" }, /unique|once/i], [{ match: "n" }, /unique|once/i],
    [{ allow: control.match }, /different|distinct/i], [{ expect: "" }, /expect|signal/i],
    [{ operator: "invalid" }, /operator/i], [{ replace: "false" }, /replace|operator/i],
    [{ operator: undefined, replace: control.allow }, /different|distinct/i],
    [{ code: "replacement" }, /field/i], [{ command: ["touch", "forbidden"] }, /field/i],
  ]) bad(spec, [...cases([control, { ...control, ...fields }]), "--run"], pattern);
  for (const file of ["src/link.mjs", "alias/api.mjs", ".env", "..", ".git/config", ".gmstack/contracts/amount.mjs", "dir/config.json"]) {
    bad(spec, cases([control], [control.file, file]), /path|file|symlink/i);
  }
  bad(spec, cases([control], [control.file, control.file]), /duplicate|distinct/i);
  bad(spec, ["--cases", "cases.json"], /root|usage/);
  bad(spec, ["--bind", "binding.json"], /root|usage/);
  bad(spec, ["--timeout", "3000"], /timeout|usage/);
  bad(spec, [...cases([control]), "--run"], /temporary|outside/i, { TMPDIR: pkg });
  writeFileSync(join(cwd, "cases.json"), "echo DO_NOT_PRINT");
  const r = spawnSync(process.execPath, [cli, "--root", pkg, "--cases", join(cwd, "cases.json")],
    { input: JSON.stringify(spec), cwd, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.doesNotMatch(r.stdout + r.stderr, /DO_NOT|echo/);
  assert.equal(readFileSync(join(pkg, control.file), "utf8"), source);
});

test("a real check catches generated and explicit counterexamples while the original implementation and controls stay intact", t => {
  const { pkg, cases, ok } = lab(t);
  const explicit = { ...control, operator: undefined, replace: "0" };
  const args = [...cases([control, explicit]), "--run"];
  const plan = ok(spec, args.slice(0, -1));
  const report = ok(spec, args);
  assert.equal(report.mode, "run");
  assert.equal(report.needsAttention, false);
  assert.deepEqual(report.trials.map(r => r.strategy), ["increment", "replace"]);
  for (const [i, trial] of report.trials.entries()) {
    assert.equal(trial.outcome, "detected");
    assert.equal(trial.fingerprint, plan.trials[i].fingerprint);
    assert.match(trial.fingerprint, /^[0-9a-f]{64}$/);
    for (const role of ["baseline", "alternative", "recovery"]) {
      assert.equal(trial.stages[role].signal, "pass");
      assert.equal(trial.stages[role].exit, 0);
    }
    assert.equal(trial.stages.violation.signal, "assertion");
    assert.equal(trial.stages.violation.exit, 1);
    assert.deepEqual(trial.stages.violation.assertions, { total: 1, failed: 1, completed: true, firstFailureMatched: true });
    assert.deepEqual(trial.stages.alternative.assertions, { total: 1, failed: 0, completed: true });
    assert.equal(trial.stages.baseline.inputSha256, trial.stages.recovery.inputSha256);
    assert.notEqual(trial.stages.violation.inputSha256, trial.stages.baseline.inputSha256);
    assert.match(trial.stages.violation.outputSha256, /^[0-9a-f]{64}$/);
  }
  assert.notEqual(report.trials[0].fingerprint, report.trials[1].fingerprint);
  assert.deepEqual(readdirSync(pkg), ["package.json", "src"]);
  assert.equal(readFileSync(join(pkg, control.file), "utf8"), source);
  assert.ok(!JSON.stringify(report).includes("must double"));
});

test("distinguish a surviving fault, no assertions, implementation coupling, a wrong failure and invalid variants", t => {
  const { cases, ok } = lab(t);
  const probe = (body, patch = {}) => {
    const input = { ...spec, decisions: [rule("amount", { code: body })] };
    const report = ok(input, [...cases([{ ...control, ...patch }]), "--run"], 1);
    assert.equal(report.needsAttention, true);
    return report.trials[0];
  };
  assert.equal(probe(code.replace("twice(7) === 14", "true")).outcome, "survived");
  assert.equal(probe("function check(expect) {}").outcome, "empty");
  const coupled = code.replace("expect(twice", "expect(twice.toString().includes('*'), 'requires star'); expect(twice");
  assert.equal(probe(coupled).outcome, "rejected-alternative");
  assert.equal(probe(code, { expect: "different failure" }).outcome, "wrong-assertion");
  const crash = probe(code, { operator: undefined, replace: "missingName" });
  assert.equal(crash.outcome, "blocked");
  assert.equal(crash.stages.violation.signal, "execution");
  assert.equal(probe(code, { allow: "missing()" }).outcome, "blocked");
  const empty = probe("function check(expect){process.exit(0)}");
  assert.equal(empty.outcome, "blocked");
  const spoof = probe("function check(expect){console.error('Error: Contract failed: must double'); throw Error('unexpected');}");
  assert.equal(spoof.outcome, "blocked");
});

test("missing probes and duplicated tests stay visible even after a successful challenge", t => {
  const { cases, ok } = lab(t);
  const report = ok({ ...spec, decisions: [rule("amount", { code }), rule("other", { code })] },
    [...cases([control]), "--run"], 1);
  assert.equal(report.trials[0].outcome, "detected");
  assert.deepEqual(report.unprobed, [{ id: "other", reason: "missing-probe" }]);
  assert.deepEqual(report.duplicates, [{ kind: "program", ids: ["amount", "other"] }]);
  assert.equal(report.needsAttention, true);
});

test("a hanging control times out without changing the package or leaving scratch files", t => {
  const { pkg, cases, ok } = lab(t);
  const input = { ...spec, decisions: [rule("amount", { code: "function check(expect){while(true){}}" })] };
  const report = ok(input, [...cases([control]), "--run", "--timeout", "350"], 1);
  assert.equal(report.trials[0].outcome, "blocked");
  assert.equal(report.trials[0].stages.baseline.signal, "timeout");
  assert.equal(readFileSync(join(pkg, control.file), "utf8"), source);
});

test("interrupting an active challenge stops its process group and removes the stage", async t => {
  const { cwd, cases, temp } = lab(t);
  const marker = join(cwd, "started");
  const body = "import {writeFileSync} from 'node:fs'; async function check(expect) {" +
    "writeFileSync(" + JSON.stringify(marker) + ", 'ready');" +
    "await new Promise(r => setTimeout(r, 4000)); expect(true, 'ok'); }";
  const child = spawn(process.execPath, [cli, ...cases([control]), "--run"], {
    cwd, env: { ...process.env, TMPDIR: temp }, timeout: 15000,
  });
  const finished = once(child, "close");
  let stderr = "";
  child.stderr.on("data", part => { stderr += part; });
  child.stdin.end(JSON.stringify({ ...spec, decisions: [rule("amount", { code: body })] }));
  for (let n = 0; n < 250 && !existsSync(marker); n++) await new Promise(r => setTimeout(r, 25));
  child.kill("SIGTERM");
  const [exit] = await finished;
  assert.ok(existsSync(marker), stderr);
  assert.equal(exit, 2);
  assert.match(stderr, /interrupt/i);
  assert.deepEqual(readdirSync(temp), []);
});

test("a matching line of application output cannot turn a different assertion or an exception into a detection", t => {
  const { ok, cases } = lab(t);
  const check = body => ({ ...spec, decisions: [rule("amount", { code: "import {twice} from '../../src/api.mjs';\n" +
    "function check(expect){ console.error('Error: Contract failed: must double'); " + body + " }" })] });
  const args = [...cases([control]), "--run"];
  const wrong = ok(check("expect(twice(7) === 14, 'different result');"), args, 1);
  assert.equal(wrong.trials[0].outcome, "wrong-assertion");
  assert.equal(wrong.trials[0].stages.violation.assertions.firstFailureMatched, false);
  const crash = ok(check("if(twice(7) !== 14){console.error('Contract assertion failed'); throw Error('setup');} expect(true,'ok');"), args, 1);
  assert.equal(crash.trials[0].outcome, "blocked");
});

test("a check that rewrites the temporary implementation cannot certify the planned inputs", t => {
  const { cases, pkg, ok } = lab(t);
  const body = "import {writeFileSync} from 'node:fs';\nwriteFileSync('src/api.mjs', 'changed');\n" + code;
  const report = ok({ ...spec, decisions: [rule("amount", { code: body })] }, [...cases([control]), "--run"], 1);
  assert.equal(report.trials[0].outcome, "blocked");
  assert.equal(report.trials[0].stages.baseline.signal, "fixture-changed");
  assert.equal(readFileSync(join(pkg, control.file), "utf8"), source);
});

test("an empty check must return normally and a matching assertion before an abrupt exit cannot earn detection", t => {
  const { cases, ok } = lab(t);
  const probe = body => ok({ ...spec, decisions: [rule("amount", { code: body })] },
    [...cases([control]), "--run"], 1).trials[0];
  const crash = probe("function check(){ console.log('No assertions'); throw Error('setup'); }");
  assert.equal(crash.outcome, "blocked");
  assert.equal(crash.stages.baseline.assertions.completed, false);
  const empty = probe("function check(){ process.stdout.write('starting '); }");
  assert.equal(empty.outcome, "empty");
  assert.deepEqual(empty.stages.baseline.assertions, { total: 0, failed: 0, completed: true });
  const early = probe(code.replace(" }", " if(twice(7) !== 14) process.exit(1); }"));
  assert.equal(early.outcome, "blocked");
  assert.deepEqual(early.stages.violation.assertions, { total: 1, failed: 1, completed: false, firstFailureMatched: true });
});

test("repeated controls cannot inflate results, excessive output cannot earn a pass", t => {
  const { ok, cases, bad } = lab(t);
  bad(spec, cases([control, { ...control }]), /duplicate|distinct/i);
  const noisy = { ...spec, decisions: [rule("amount", {
    code: "function check(expect){console.log('a'.repeat(1100000));expect(true,'ok');}",
  })] };
  const report = ok(noisy, [...cases([control]), "--run"], 1);
  assert.equal(report.trials[0].stages.baseline.signal, "output-limit");
  assert.equal(report.trials[0].outcome, "blocked");
});
