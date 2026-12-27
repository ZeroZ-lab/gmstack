import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { blueprint, suggest } from "../../skills/init/scripts/project.mjs";
import { cases } from "./cases.mjs";

export const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

export function studyDigest() {
  const files = ["cases.mjs", "replay.mjs", "study.mjs", "check.mjs", "../blueprint/cases.mjs",
    "../../skills/init/scripts/inspect.mjs", "../../skills/init/scripts/discovery.mjs",
    ...Object.values(cases).flatMap(c => Object.values(c.fixtures ?? {}))];
  return createHash("sha256").update(JSON.stringify(files.map(file => [file, read(file)]))).digest("hex");
}

// Compare only the architecture stage. The local toolchain can change other stages.
export function preview(name, spec, root) {
  const { stack, source, layout, modules, checks } = spec;
  const input = root ? {} : { stack, source, layout };
  const detected = suggest(input, root).matches.map(match => match.template);
  assert.deepEqual(detected, spec.detected, name + " layout alone");
  const proposal = suggest({ ...input, tier: "S", architecture: [{ name, modules, checks }] }, root);
  assert.deepEqual(proposal.unresolved, [], name + " unresolved roles");
  const plan = blueprint(proposal.brief, root);
  assert.deepEqual(plan.conflicts, []);
  assert.equal(plan.project.stack, stack);
  assert.equal(plan.project.source, source);
  const { "scripts/verify.sh": verify, ".gmstack/check-js.json": js, ...files } = plan.files;
  const rules = plan.selection.matches.map(match => match.template);
  const rejected = new Set(Object.values(spec.probes).flatMap(p => p.reject));
  assert.deepEqual(new Set(rules), rejected, name + " needs a negative control per selected rule");
  const digest = createHash("sha256").update(JSON.stringify(files)).digest("hex");
  return { files, summary: { repo: spec.repo, revision: spec.revision, stack, source, detected, rules, digest } };
}

export function controls(spec) {
  return { original: { reject: [] }, ...spec.probes, restored: { reject: [] } };
}

// Raw logs stay in the disposable directory. Keep diagnostics without absolute paths or timings.
export function signals(name, spec, log) {
  const failures = Object.values(spec.probes).flatMap(p => Object.values(p.failures ?? {}).flat());
  const markers = new Set([...Object.values(spec.pass), ...failures]);
  return log.split(/\r?\n/).map(line => line.trim().replace(/\s+/g, " ")
    .replace(/^gm_\w+_test\.go:\d+: /, "").replace(/ \(\d+\.\d+s\)$| in \d+\.\d+s$/, ""))
    .filter(line => /^(?:Policy |Architecture: |Incomplete Go graph|Missing Go package|resolve-imports |--- FAIL: |Contracts: )/.test(line) ||
      (line.startsWith(name + "-") && / (?:BROKEN|KEPT|failed)$| -> /.test(line)) ||
      /^(?:- )?(?:click|allocation)\.\w+.* -> /.test(line) || markers.has(line));
}
