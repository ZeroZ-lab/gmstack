import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { bind } from "./bind.mjs";
import { projects, submission } from "./projects.mjs";
import { lazyExports, probes, testedShipping } from "./probes.mjs";
import { workspace } from "./run.mjs";

const [, , inputs, output, only] = process.argv;
if (!inputs || !output || (only && !Object.hasOwn(projects, only) && !["A2", "E2"].includes(only))) {
  throw new Error("usage: replay.mjs INPUTS OUT [A|B|C|D|E|F|G|H|A2|E2]");
}

function change(root, edits, test) {
  const saved = new Map();
  try {
    for (const [path, apply] of Object.entries(edits)) {
      const file = join(root, path);
      const original = existsSync(file) ? readFileSync(file, "utf8") : null;
      const contents = apply(original);
      assert.notEqual(contents, original, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, contents, { flag: original === null ? "wx" : "w" });
      saved.set(file, original);
      assert.equal(readFileSync(file, "utf8"), contents);
    }
    return test();
  } finally {
    for (const [file, original] of saved) {
      if (original === null) unlinkSync(file);
      else writeFileSync(file, original);
    }
  }
}

function replay(id) {
  const target = id[0];
  const dir = resolve(output, id);
  mkdirSync(dir, { mode: 0o700 });
  const raw = workspace(id, join(dir, "raw"), inputs, submission(id), id === "G");
  const result = { raw: target === "E" ? { arch: raw.architecture("first", []).exit } : raw.pipeline("first") };
  const { root, pipeline, architecture, run } = workspace(id, join(dir, "bound"), inputs, bind(id), ["A2", "E2", "G"].includes(id));
  result.bound = target === "E" ? { domain: run("domain", ["go", "test", "-count=1", "./domain/hour"]).exit } : pipeline("original");
  const trials = result.trials = {};
  function record(label, edits = {}) {
    const changed = Object.keys(edits).sort();
    if (id === "H") assert.equal(run(label + "-compile", ["go", "build", "./..."]).exit, 0, label);
    const { exit } = architecture(label, changed);
    console.log(id, label, exit);
    trials[label] = { changed, exit };
    writeFileSync(join(dir, "progress.json"), JSON.stringify(result, null, 2) + "\n");
  }
  function exercise() {
    record("baseline");
    for (const [label, edits] of Object.entries(probes[target])) {
      change(root, edits, () => record(label, edits));
    }
    record("restored");
  }
  if (id === "B") {
    record("eager");
    change(root, lazyExports, () => {
      result.variant = pipeline("lazy-exports");
      exercise();
    });
    record("eager-again");
  } else exercise();
  if (id === "H") {
    change(root, testedShipping, () => {
      result.variant = pipeline("tested");
      result.fault = change(root, probes.H.indirect, () => pipeline("fault-indirect"));
      result.recovery = pipeline("recovery");
    });
  }
  const fault = { A: "expiry", C: "payload", D: "index", F: "payload", G: "corrupt" }[target];
  if (fault) {
    result.fault = change(root, probes[target][fault], () => pipeline("fault-" + fault));
    result.recovery = pipeline("recovery");
  }
  writeFileSync(join(dir, "results.json"), JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
}

for (const id of only ? [only] : Object.keys(projects)) replay(id);
