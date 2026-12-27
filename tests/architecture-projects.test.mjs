import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const checker = fileURLToPath(new URL("../evals/architecture/check.mjs", import.meta.url));
const saved = new URL("../docs/evals/2026-12-27-architecture.json", import.meta.url);
const run = (...args) => spawnSync(process.execPath, [checker, ...args], { encoding: "utf8", timeout: 15000 });

test("the offline study pins native outputs and verifies specific behavior and graph failures in four languages", () => {
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  for (const name of ["workouts", "cosmic", "ky", "chalk", "click", "chi"]) {
    assert.ok(result.stdout.includes(name + " matched"), result.stdout);
  }
  assert.match(result.stdout, /6 projects, 4 languages/);
});
function recorded(t) {
  const root = mkdtempSync(join(tmpdir(), "architecture-study-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const file = join(root, "record.json");
  const check = change => {
    const report = JSON.parse(readFileSync(saved, "utf8"));
    change(report);
    writeFileSync(file, JSON.stringify(report));
    return run("--input", file);
  };
  assert.equal(check(() => {}).status, 0);
  return check;
}

test("stale, incomplete or contradictory observations cannot stand in for the named violations", t => {
  const check = recorded(t);
  for (const change of [
    r => { r.study = "other"; },
    r => { delete r.results.ky.results.indirect; },
    r => { r.results.ky.revision = "new"; },
    r => { r.results.chalk.digest = ""; },
    r => { r.results.click.results.through.exit = 1; },
    r => { r.results.workouts.results.partial.lines = ["command not found", "workouts-aggregate-invariant failed"]; },
    r => { r.results.cosmic.results.payload.lines.push("1 passed"); },
    r => { r.results.ky.results.bypass.lines.push("ky-unexpected src/other.ts -> src/index.ts"); },
    r => { r.results.chi.results.decorator.lines = ["Policy chi-decorator", "chi-decorator failed"]; },
  ]) {
    assert.notEqual(check(change).status, 0, String(change));
  }
});

test("each intervention requires its own edge, changed files and command-specific assertion", t => {
  const check = recorded(t);
  for (const change of [
    r => { const c = r.cosmic.results.rollback; c.lines = c.lines.filter(line => line !== "1 passed"); },
    r => { const c = r.workouts.results.transition; c.lines = c.lines.filter(line => !line.startsWith("--- FAIL: TestHour_")); },
    r => { const c = r.chalk.results.shared; c.lines = c.lines.filter(line => line !== "1 test failed").map(line => line.replace("✖", "✔")); },
    r => { r.cosmic.results.indirect = r.cosmic.results.direct; },
    r => { r.click.results.helper.lines = r.click.results.bypass.lines; },
    r => { r.ky.results.helper.lines = r.ky.results.bypass.lines; },
    r => { const c = r.ky.results.helper; c.lines = c.lines.map(line => line.includes(" -> ") ? "ky-facade whatever -> placeholder" : line); },
    r => { r.workouts.results.indirect = r.workouts.results.direct; },
    r => { r.chalk.results.indirect = r.chalk.results.direct; },
  ]) {
    const result = check(report => change(report.results));
    assert.equal(result.status, 1, String(change));
    assert.match(result.stderr, /AssertionError/);
  }
});
test("the real allocation case distinguishes a leaked transaction and a missed subscriber", () => {
  const { cosmic } = JSON.parse(readFileSync(saved, "utf8")).results;
  assert.ok(cosmic.rules.includes("unit-of-work"));
  assert.ok(cosmic.rules.includes("observer"));
  const { original, rollback, subscriber } = cosmic.results;
  assert.equal(original.exit, 0);
  assert.ok(original.lines.includes("3 passed"));
  assert.ok(original.lines.includes("delivered to registered observers only"));
  for (const [probe, rule] of [[rollback, "unit-of-work"], [subscriber, "observer"]]) {
    assert.equal(probe.exit, 1);
    assert.deepEqual(probe.lines.filter(line => line.endsWith(" failed")), ["cosmic-" + rule + " failed"]);
  }
});
test("dependency evidence rejects unrelated diagnostics, duplicate summaries and mismatched module counts", t => {
  const check = recorded(t);
  for (const change of [
    r => { r.chalk.results.indirect.lines = r.chalk.results.direct.lines; },
    r => { r.ky.results.indirect.lines = r.ky.results.direct.lines; },
    r => { r.workouts.results.direct.lines.unshift("Architecture: 8 packages, 3 rules"); },
    r => { r.workouts.results.original.lines.unshift("Missing Go package for workouts-cqrs app/query app/command"); },
    r => { r.cosmic.results.original.lines.unshift("cosmic-event-publication failed"); },
    r => { r.chalk.results.original.lines.unshift("Architecture: 14 modules, 0 errors"); },
    r => { r.ky.results.legal.lines.unshift("Architecture: 19 modules, 3 errors"); },
    r => { r.click.results.factory.lines.push("click-factory failed"); },
  ]) {
    const result = check(report => change(report.results));
    assert.equal(result.status, 1, String(change));
    assert.match(result.stderr, /AssertionError/);
  }
});
test("Python diagnostics retain the exact contract direction and approved importer", t => {
  const check = recorded(t);
  for (const change of [
    r => { r.cosmic.results.direct.lines[0] = "cosmic-domain-isolation adapters must not depend on domain BROKEN"; },
    r => { r.click.results.original.lines[0] = "click-facade access _textwrap via testing KEPT"; },
  ]) {
    const result = check(report => change(report.results));
    assert.equal(result.status, 1, String(change));
    assert.match(result.stderr, /dependency evidence/);
  }
});
test("the state transition requires the scheduled-hour rejection and actual nil result from the failing test", t => {
  const check = recorded(t);
  for (const diagnostic of ["expected: ", "actual : "]) {
    const result = check(r => {
      const probe = r.results.workouts.results.transition;
      probe.lines = probe.lines.filter(line => !line.startsWith(diagnostic));
    });
    assert.equal(result.status, 1, diagnostic);
    assert.match(result.stderr, /result for workouts-state/);
  }
});
