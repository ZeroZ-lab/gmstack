#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cases, edges } from "./cases.mjs";
import { controls, preview, signals, studyDigest } from "./study.mjs";

const [, , option, path] = process.argv;
if (option && (!["--input", "--live"].includes(option) || !path)) {
  throw new Error("usage: node check.mjs [--input results.json | --live RUN]");
}
const saved = new URL("../../docs/evals/2026-12-27-architecture.json", import.meta.url);
const data = JSON.parse(readFileSync(option === "--live" ? join(path, "results.json") : path ?? saved, "utf8"));
assert.equal(data.study, studyDigest(), "study changed, replay the projects");
assert.deepEqual(Object.keys(data.results).sort(), Object.keys(cases).sort());

function verify(name, spec, plan, key, probe, result) {
  const label = name + "/" + key;
  const { rules } = plan.summary;
  const { changed, exit, lines } = result;
  if (option === "--live") {
    const log = readFileSync(join(path, name, key + ".log"), "utf8");
    assert.equal(log.split("\n", 1)[0], JSON.stringify({ label, changed }), label + " wrong intervention log");
    assert.deepEqual(lines, signals(name, spec, log), label + " stale diagnostics");
  }
  assert.deepEqual(changed, probe.replace ? [probe.replace[0]] : Object.keys(probe.append ?? {}).sort(), label + " changed files");
  assert.equal(exit, probe.reject.length ? 1 : 0, label + " exit");
  const graph = [], commands = new Map();
  let section = graph;
  for (const line of lines) {
    if (line.startsWith("Policy ")) {
      const id = line.slice("Policy ".length);
      assert.ok(!commands.has(id), label + " duplicate " + id);
      section = [];
      commands.set(id, section);
    } else section.push(line);
  }
  const policies = rules.filter(rule => Object.hasOwn(spec.pass, rule));
  assert.deepEqual([...commands.keys()], policies.map(rule => name + "-" + rule), label + " commands");
  for (const rule of policies) {
    const id = name + "-" + rule;
    const expected = probe.reject.includes(rule) ? [...probe.failures[rule], id + " failed"] : [spec.pass[rule]];
    assert.deepEqual(commands.get(id), expected, label + " result for " + id);
  }

  const graphRules = rules.filter(rule => !Object.hasOwn(spec.pass, rule));
  const broken = graphRules.filter(rule => probe.reject.includes(rule));
  const paths = edges[name]?.[key] ?? [];
  const diagnostic = label + " dependency evidence";
  if (spec.stack === "python") {
    const config = plan.files[".gmstack/architecture.ini"];
    const titles = [...config.matchAll(/^name = (.+)$/gm)].map(match => match[1]);
    assert.deepEqual(titles.map(title => title.split(" ", 1)[0]), graphRules.map(rule => name + "-" + rule), diagnostic);
    const states = titles.map((title, i) => title + (broken.includes(graphRules[i]) ? " BROKEN" : " KEPT"));
    const summary = "Contracts: " + (states.length - broken.length) + " kept, " + broken.length + " broken.";
    const normalized = graph.map(line => line.replace(/^- /, "").replace(/ \(l\.\d+\)$/, ""));
    assert.deepEqual(normalized.sort(), [...states, summary, ...paths].sort(), diagnostic);
    return;
  }
  const expected = broken.map((rule, i) => name + "-" + rule + " " + paths[i]);
  if (spec.stack === "go") {
    if (graphRules.length && !broken.length) {
      const packages = spec.packages + (key === "legal" ? 1 : 0);
      expected.push("Architecture: " + packages + " packages, " + graphRules.length + " rules");
    }
  } else {
    const added = changed.filter(file => !spec.layout.includes(file.slice(spec.source.length + 1)));
    expected.push("Architecture: " + (spec.modulesAtPin + added.length) + " modules, " + broken.length + " errors");
  }
  assert.deepEqual(graph.sort(), expected.sort(), diagnostic);
}

let rejected = 0, passed = 0;
for (const [name, spec] of Object.entries(cases)) {
  const { results, ...summary } = data.results[name];
  const plan = preview(name, spec);
  assert.deepEqual(summary, plan.summary, name + " preview or revision changed");
  const expected = controls(spec);
  assert.deepEqual(Object.keys(results).sort(), Object.keys(expected).sort(), name + " controls");
  for (const [key, probe] of Object.entries(expected)) {
    verify(name, spec, plan, key, probe, results[key]);
    if (probe.reject.length) rejected++;
    else passed++;
  }
  console.log(name, "matched", summary.rules.join(", "));
}
const specs = Object.values(cases);
console.log(specs.length + " projects, " + new Set(specs.map(c => c.stack)).size + " languages, " +
  passed + " passing controls, " + rejected + " expected rejections");
