import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { design } from "../skills/init/scripts/design.mjs";
import { evolve } from "../skills/init/scripts/evolution.mjs";
import { scenario, scenarios } from "../evals/evolution/cases.mjs";
import { verify } from "../evals/evolution/check.mjs";

test("four recorded paired trials preserve the approved inputs, counterexamples and all 32 pipeline outcomes", () => {
  verify();
});

for (const id of Object.keys(scenarios)) {
  test(id + ": the draft needs a new check, the proposed design keeps prior obligations and distinguishes the new fault", t => {
    const trial = scenario(id);
    const dir = mkdtempSync(join(tmpdir(), "gm-evolution-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const preview = join(dir, "approved.json");
    const old = design(trial.approved);
    writeFileSync(preview, JSON.stringify(old));
    const draft = evolve(design(trial.draft), { evolve: preview });
    assert.ok(draft.needsAttention);
    assert.ok(draft.gaps.some(g => g.reason === "unchanged-checks" && g.requirement === trial.requirement));
    const candidate = design(trial.proposed);
    const report = evolve(candidate, { evolve: preview });
    assert.deepEqual(report.requirements[trial.added ? "added" : "changed"], [trial.requirement]);
    assert.ok(!report.gaps.some(g => g.requirement === trial.requirement));
    assert.ok(report.replay.current.includes(trial.rule));
    for (const name of report.replay.previous) assert.ok(report.replay.current.includes(name));
    const rule = report.affected.find(r => r.id === trial.rule);
    assert.ok(rule.after.covers.includes(trial.requirement));
    assert.ok(rule.changes.includes(id === "ts" ? "program" : "added"));
    if (id === "go") assert.equal(rule.after.boundary.to, "queues/circularbuffer");
    else assert.ok(candidate.files[rule.after.file].includes(trial.message));
    for (const d of old.design.decisions) {
      for (const r of d.rules) {
        if (r.file && r.id !== trial.rule) assert.equal(candidate.files[r.file], old.files[r.file], r.id);
      }
    }
  });
}
