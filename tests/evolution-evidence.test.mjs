import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../skills/init/scripts/blueprint.mjs", import.meta.url));
const check = ["node", "--check", "index.mjs"];
const input = {
  tier: "S", stack: "javascript", requirements: { price: "Double the input.", same: "Keep the sign." },
  commands: { format: check, lint: check, typecheck: check, test: ["node", "--test", "example.test.mjs"], "secret-scan": check },
  decisions: [{ name: "amount", covers: ["price", "same"], why: "Preserve credits.",
    custom: { type: "check", allow: "Double.", reject: "Return zero.",
      code: "import {times} from '../../index.mjs';\nfunction check(expect) {expect(times(-3) === -6, 'signed double');}" } }],
};

function fixture(t, next = input, old = input) {
  const cwd = mkdtempSync(join(tmpdir(), "gm log-"));
  const tree = join(cwd, "tree");
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const cliRun = (spec, ...args) => spawnSync(process.execPath, [cli, "--design", ...args], {
    input: JSON.stringify(spec), cwd, encoding: "utf8", timeout: 15000,
  });
  function preview(spec, ...args) {
    const r = cliRun(spec, ...args);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  }
  const plan = preview(next, "--out", tree);
  writeFileSync(join(cwd, "old.json"), JSON.stringify(preview(old)));
  writeFileSync(join(tree, "example.test.mjs"), "import test from 'node:test'; test('exports', async () => {await import('./index.mjs')});");
  function verify(source, status) {
    writeFileSync(join(tree, "index.mjs"), source);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync("sh", ["scripts/verify.sh"], { cwd: tree, env, encoding: "utf8", timeout: 15000 });
    assert.equal(r.status, status, r.stdout + r.stderr);
    const path = r.stdout.match(/^Log: (.+)$/m)[1];
    const log = readFileSync(join(tree, path), "utf8");
    assert.match(log, /exports/);
    assert.doesNotMatch(log, /recursively/i);
    return log;
  }
  function assess(text, status) {
    writeFileSync(join(cwd, "log"), text);
    const r = cliRun(next, "--evolve", "old.json", "--check", tree, "--log", "log");
    assert.equal(r.status, status, r.stderr + r.stdout);
    if (status === 2) {
      assert.equal(r.stdout, "");
      return r.stderr;
    }
    return JSON.parse(r.stdout);
  }
  return { cwd, cliRun, tree, plan, verify, assess };
}

test("real verification maps a previous assertion to its promises and separates other failures and recovery", t => {
  const { verify, assess } = fixture(t);
  const clean = verify("export const times = n => n + n;", 0);
  const initial = assess(clean, 0);
  assert.deepEqual(initial.evidence.failedStages, []);
  assert.deepEqual(initial.evidence.failures, []);
  assert.match(initial.evidence.logSha256, /^[0-9a-f]{64}$/);
  const failed = verify("export const times = () => 0;", 1);
  const report = assess(failed, 1);
  assert.equal(report.needsAttention, true);
  assert.deepEqual(report.evidence.failedStages, ["arch"]);
  assert.equal(report.evidence.failures.length, 1);
  const [fault] = report.evidence.failures;
  assert.equal(fault.kind, "assertion");
  assert.equal(fault.diagnostic, "amount");
  assert.match(failed.split("\n")[fault.line - 1], /Contract failed: signed double/);
  const message = failed.replace("signed double", "amount failed");
  assert.equal(assess(message, 1).evidence.failures[0].kind, "assertion");
  assert.deepEqual(fault.rules, [{ id: "amount", decision: "amount", covers: ["price", "same"], relation: "retained" }]);
  assert.ok(!JSON.stringify(report).includes("signed double"));
  const broken = assess(verify("export const times = n => { throw Error('missing setup'); };", 1), 1);
  assert.equal(broken.evidence.failures[0].kind, "execution");
  const syntax = assess(verify("export const times = ;", 1), 1);
  assert.deepEqual(syntax.evidence.failedStages, ["format", "lint", "typecheck", "test", "arch", "secret-scan"]);
  assert.equal(syntax.evidence.failures[0].kind, "execution");
  const restored = assess(verify("export const times = n => 2 * n;", 0), 0);
  assert.deepEqual(restored.evidence.failures, []);
  assert.equal(restored.current, initial.current);
});

test("do not label new obligations, revised programs or opaque commands as a retained assertion", t => {
  const next = structuredClone(input);
  next.requirements.zero = "Double zero.";
  next.decisions[0].custom.code = next.decisions[0].custom.code.replace("-3", "-4").replace("-6", "-8");
  next.decisions.push({ name: "zero", why: "Avoid fallback.", covers: ["zero"], custom: {
    type: "check", allow: "Zero.", reject: "One.", code: "import {times} from '../../index.mjs';\nfunction check(expect) {expect(times(0) === 0, 'zero');}",
  } }, { name: "external", why: "Existing suite.", covers: ["price"], custom: {
    type: "check", allow: "Valid.", reject: "Invalid.", command: ["node", "missing-suite.mjs"],
  } });
  const { verify, assess } = fixture(t, next);
  const report = assess(verify("export const times = () => 1;", 1), 1);
  assert.deepEqual(report.evidence.failures.map(f => [f.kind, f.diagnostic, f.rules[0].relation]), [
    ["assertion", "amount", "changed"], ["assertion", "zero", "added"], ["command", "external", "added"],
  ]);
});

test("logs must match the exact adoption, commands, policy, ordered stages, policy IDs and receipts", t => {
  const { verify, assess, tree, cliRun } = fixture(t);
  const text = verify("export const times = n => n * 2;", 0);
  assert.match(cliRun(input, "--log", "log").stderr, /usage/);
  assert.match(cliRun(input, "--evolve", "old.json", "--log", "log").stderr, /usage/);
  for (const invalid of [
    text + text, text.slice(text.indexOf("gmstack-verify/")), text.replace("tier=S", "tier=M"),
    text.replace("===== lint: node", "===== lint: other"), text.replace("===== test:", "===== build:"),
    text.replace("Policy amount", "Policy fee"), text.replace("Policy amount", "Policy amount\nPolicy amount"),
    text.replace("gmstack contract complete", ""), text.replace("gmstack contract complete", "amount failed"),
    text.replace("| arch | PASS | 0", "| arch | FAIL | 0"), text.replace("| arch | PASS | 0", "| arch | PASS | 1"),
    text.replace("| test | PASS", "| arch | PASS"), text + "more\n",
  ]) assert.match(assess(invalid, 2), /log|report|command|stage|policy|receipt|arch/i);
  const injected = text.replace("===== lint:", "Policy amount\nError: Contract failed: fake\namount failed\n===== lint:");
  assert.deepEqual(assess(injected, 0).evidence.failures, []);
  writeFileSync(join(tree, ".gmstack/contracts/amount.mjs"), "local edit");
  assert.match(assess(text, 2), /drift|adopted|match/);
});

function graphLog(plan, graph, failed = true) {
  // Use a deterministic tool transcript here. The live study exercises real dependency tools.
  const policy = plan.files["scripts/verify.sh"].split("'")[1];
  const rows = [], sections = [];
  for (const step of ["format", "lint", "typecheck", "build", "test", "arch", "secret-scan"]) {
    const args = plan.commands[step];
    sections.push("===== " + step + ": " + (args ? args.join(" ") : "SKIPPED (no build)"));
    rows.push("| " + step + " | " + (args ? (step === "arch" && failed ? "FAIL | 1" : "PASS | 0") + " | 0s" : "SKIPPED | - | -") + " |");
    if (step === "arch") sections.push(...graph);
  }
  return [...sections, policy, "| Step | Result | Exit | Time |", "|---|---|---|---|", ...rows, ""].join("\n");
}

test("a shared graph diagnostic maps to all its decisions, and a tool error does not count as an edge", t => {
  const next = structuredClone(input);
  next.decisions.push({ name: "offline", why: "Keep core separate.", covers: ["price"],
    modules: { domain: "core", adapters: "db" } },
    { name: "db-free", why: "No storage.", covers: ["same"],
      custom: { type: "forbid", from: "core", to: "db", allow: "Memory.", reject: "Driver." } });
  const { assess, plan } = fixture(t, next, next);
  const log = graphLog(plan, ["db-free src/core/api.js -> src/db/connect.js", "Architecture: 4 modules, 1 errors",
    "Policy amount", "gmstack contract complete"]);
  const report = assess(log, 1);
  assert.equal(report.evidence.failures[0].kind, "dependency");
  assert.deepEqual(report.evidence.failures[0].rules.map(r => r.id), ["db-free", "offline-domain-isolation"]);
  const mixed = assess(log.replace("Architecture: 4 modules, 1 errors",
    "resolve-imports src/db/connect.js -> missing\nArchitecture: 4 modules, 2 errors"), 1).evidence;
  assert.equal(mixed.failures[0].kind, "dependency");
  assert.equal(mixed.unattributedArch, true);
  assert.equal(mixed.graphProblems[0].kind, "unresolved-import");
  const problem = assess(log.replace(/db-free src.*\nArchitecture: .*/, "depcruise missing"), 1);
  assert.deepEqual(problem.evidence.failures, []);
  assert.equal(problem.evidence.unattributedArch, true);
});

test("an old policy name or a receipt alongside a failure cannot be credited to a new contract", t => {
  const { verify, assess } = fixture(t);
  const faulty = verify("export const times = () => 0;", 1);
  for (const invalid of [
    faulty.replace("amount failed", "other failed"),
    faulty.replace("amount failed", "amount failed\namount failed"),
    faulty.replace("amount failed", "gmstack contract complete\namount failed"),
    faulty.replace("amount failed", "amount failed\nextra output"),
  ]) assert.match(assess(invalid, 2), /policy|receipt|arch|log/i);
});

test("a pre-creation Go design resolves its adopted module, and missing packages do not count as a violation", t => {
  const spec = {
    tier: "S", stack: "go", requirements: { offline: "Use the API to access storage." },
    decisions: [{ name: "access", covers: ["offline"], why: "No direct imports from application code.",
      custom: { type: "facade", via: "api", internal: "db", allow: "Through the API.", reject: "Direct." } }],
  };
  const { tree, plan, assess } = fixture(t, spec, spec);
  writeFileSync(join(tree, "go.mod"), "module example.org/shop\n");
  const log = graphLog(plan, ["access example.org/shop/core -> example.org/shop/db"]);
  assert.equal(assess(log, 1).evidence.failures[0]?.kind, "dependency");
  const partial = log.replace("access example.org", "Incomplete Go graph: example.org/shop/core\naccess example.org");
  const mixed = assess(partial, 1).evidence;
  assert.equal(mixed.failures[0].kind, "dependency");
  assert.equal(mixed.unattributedArch, true);
  assert.equal(mixed.graphProblems[0].kind, "incomplete-graph");
  assert.match(partial.split("\n")[mixed.graphProblems[0].line - 1], /Incomplete Go graph/);
  for (const replacement of ["Missing Go package for access api db", "access example.org/shop/api -> example.org/shop/db",
    "access example.org/shop/core -> example.org/shop/dbtest"]) {
    const evidence = assess(log.replace(/^access .*$/m, replacement), 1).evidence;
    assert.deepEqual(evidence.failures, []);
    assert.equal(evidence.unattributedArch, true);
  }
});

test("a partial line from an external command or the application preserves the following failure signal", t => {
  const spec = structuredClone(input);
  const external = { name: "native", covers: ["price"], why: "Existing check.",
    custom: { type: "check", allow: "Value.", reject: "Incorrect.", command: ["node", "-e", "process.stdout.write('done')"] } };
  spec.decisions.unshift(external);
  const { verify, assess } = fixture(t, spec, spec);
  const source = "export const times = n => { process.stdout.write('progress… '); return n; };";
  const log = verify(source, 1);
  assert.match(log, /donePolicy amount/);
  assert.match(log, /progress… Error: Contract failed: /);
  const report = assess(log, 1);
  assert.equal(report.evidence.failures[0].kind, "assertion");
  assert.match(log.split("\n")[report.evidence.failures[0].line - 1], /progress… Error/);
  assert.deepEqual(assess(verify(source.replace("return n;", "return 2*n;"), 0), 0).evidence.failures, []);

  const fail = structuredClone(spec);
  fail.decisions[0].custom.command[2] = "process.stdout.write('progress'); process.exitCode = 1";
  const second = fixture(t, fail, fail);
  const commandLog = second.verify("export const times = n => 2*n;", 1);
  assert.match(commandLog, /progressnative failed/);
  const command = second.assess(commandLog, 1).evidence;
  assert.deepEqual(command.failures.map(f => [f.kind, f.diagnostic]), [["command", "native"]]);
});

test("native arch progress can share the first generated summary or violation, never a different edge", t => {
  const spec = {
    tier: "S", stack: "javascript", requirements: { local: "Stay offline." }, tooling: { scripts: ["arch"] },
    decisions: [{ name: "no-db", why: "Stay independent.", covers: ["local"],
      custom: { type: "forbid", from: "a.js", to: "b.js", allow: "Memory.", reject: "DB." } }],
  };
  const { plan, assess } = fixture(t, spec, spec);
  const edge = "no-db src/a.js -> src/b.js";
  const summary = "Architecture: 2 modules, 1 errors";
  const issue = "resolve-imports src/b.js -> missing";
  const clean = graphLog(plan, [edge, "progressArchitecture: 2 modules, 0 errors"], false);
  assert.deepEqual(assess(clean, 0).evidence.failures, []);
  const log = graphLog(plan, ["progress" + edge, summary]);
  const fault = assess(log, 1).evidence.failures[0];
  assert.equal(fault.diagnostic, "no-db");
  assert.equal(log.split("\n")[fault.line - 1], "progress" + edge);
  const unresolved = assess(graphLog(plan, ["progress" + issue, summary]), 1).evidence;
  assert.equal(unresolved.graphProblems[0].kind, "unresolved-import");
  assert.deepEqual(unresolved.failures, []);
  const mixed = assess(graphLog(plan, ["progress" + edge, issue, "Architecture: 3 modules, 2 errors"]), 1).evidence;
  assert.deepEqual(mixed.failures.map(f => f.diagnostic), ["no-db"]);
  assert.equal(mixed.unattributedArch, true);
  for (const wrong of ["progressno-db src/b.js -> src/a.js", "unknown src/a.js -> src/b.js", "no-db src/a.js -> src/b.js2"]) {
    const result = assess(graphLog(plan, [edge, wrong, summary]), 1).evidence;
    assert.deepEqual(result.failures, []);
    assert.equal(result.unattributedArch, true);
  }
});

test("an abrupt program exit after progress remains an execution failure with the real line number", t => {
  const { verify, assess } = fixture(t);
  const log = verify("export function times() { process.stdout.write('calculating'); process.exit(3); }", 1);
  assert.match(log, /calculatingamount failed/);
  const evidence = assess(log, 1).evidence;
  assert.deepEqual(evidence.failedStages, ["arch"]);
  assert.deepEqual(evidence.failures.map(f => [f.kind, f.diagnostic]), [["execution", "amount"]]);
  assert.equal(log.split("\n")[evidence.failures[0].line - 1], "calculatingamount failed");
  assert.match(assess(log.replace("calculatingamount", "gmstack contract complete\ncalculatingamount"), 2), /Conflicting/);
  assert.deepEqual(assess(verify("export function times(n){process.stdout.write('calculating');return 2*n;}", 0), 0).evidence.failures, []);
});

test("diagnosis preserves failures but cannot certify a passing log for another tier", t => {
  const { tree, verify, assess } = fixture(t);
  const clean = verify("export const times = n => n + n;", 0);
  writeFileSync(join(tree, "CHECKLIST.md"), "- Tier: C\n");
  assert.match(assess(clean, 2), /tier differs/);
  const failed = verify("export const times = () => 0;", 1);
  assert.deepEqual(assess(failed, 1).evidence.failedStages, ["arch"]);
});

test("large unrelated stage output preserves architecture findings, line numbers and the full digest", t => {
  const { cwd, tree, plan, cliRun } = fixture(t);
  const log = graphLog(plan, ["Policy amount", "Error: Contract failed: signed double",
    "Contract assertion failed", "amount failed"]).replaceAll("\n", "\r\n");
  const file = join(cwd, "large.log");
  const inspect = () => cliRun(input, "--evolve", "old.json", "--check", tree, "--log", "large.log");
  const insert = log.indexOf("===== arch:");
  const before = log.slice(0, insert);
  const after = "\r\n" + "test output\r\n".repeat(20000) + log.slice(insert);
  const mib = Buffer.alloc(1024 * 1024);
  writeFileSync(file, before);
  truncateSync(file, Buffer.byteLength(before) + 65 * mib.length);
  appendFileSync(file, after);
  const r = inspect();
  assert.equal(r.status, 1, r.stderr);
  const { evidence } = JSON.parse(r.stdout);
  assert.deepEqual(evidence.failedStages, ["arch"]);
  assert.equal(evidence.failures[0].kind, "assertion");
  const lines = (before + after).split(/\r?\n/);
  assert.equal(evidence.failures[0].line, lines.findIndex(line => line.startsWith("Error: Contract")) + 1);
  const hash = createHash("sha256").update(before);
  for (let i = 0; i < 65; i++) hash.update(mib);
  assert.equal(evidence.logSha256, hash.update(after).digest("hex"));
  // Retained architecture data still has an explicit, fail-closed limit.
  writeFileSync(file, log.slice(0, log.indexOf("Policy amount")));
  truncateSync(file, 66 * mib.length);
  appendFileSync(file, "\n" + log.slice(log.indexOf("Policy amount")));
  const tooLarge = inspect();
  assert.equal(tooLarge.status, 2);
  assert.match(tooLarge.stderr, /arch.*64 MiB/i);
});
