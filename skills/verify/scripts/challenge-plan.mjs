import { readJson } from "../../gm/scripts/json-input.mjs";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { adapt } from "../../init/scripts/adapt.mjs";
import { design } from "../../init/scripts/design.mjs";
import { keys } from "../../init/scripts/library.mjs";
import { inspectPackage, safePath } from "../../init/scripts/files.mjs";

const hash = data => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const text = value => typeof value === "string" && value.trim() && !value.includes("\0");

function inventory(plan) {
  const policies = new Map(plan.policies.map(p => [p.id, p]));
  const graph = new Map(plan.rules.map(r => [r.id, r]));
  const checks = new Map(), manual = [], groups = new Map();
  for (const decision of plan.design.decisions) {
    const link = { decision: decision.name, covers: decision.covers };
    if (decision.manual) manual.push(link);
    for (const rule of decision.rules) {
      const { id, enforcedBy = id, file } = rule;
      if (!checks.has(enforcedBy)) {
        const boundary = graph.get(enforcedBy);
        const kind = boundary ? "boundary" : file ? "program" : "command";
        const body = boundary ? [boundary.type, boundary.from, boundary.to]
          : file ? plan.files[file] : policies.get(id).command;
        const signature = hash([kind, body]);
        if (!groups.has(signature)) groups.set(signature, { kind, ids: [] });
        groups.get(signature).ids.push(enforcedBy);
        const check = { id: enforcedBy, kind, rules: [] };
        if (file) check.program = file;
        if (boundary) {
          const { type, from, to } = boundary;
          check.boundary = type === "facade" ? { via: from, internal: to } : { from, to };
        }
        checks.set(enforcedBy, check);
      }
      checks.get(enforcedBy).rules.push({ id, ...link });
    }
  }
  const duplicates = [...groups.values()].filter(g => g.ids.length > 1);
  for (const group of duplicates) group.ids.sort();
  return { checks: [...checks.values()], duplicates, manual };
}

function implementation(path, stack) {
  if (typeof path !== "string") return false;
  if (stack === "go") return path.endsWith(".go") && !path.endsWith("_test.go");
  if (stack === "python") return path.endsWith(".py");
  return /\.[cm]?[jt]s$/.test(path) && !/\.d\.[cm]?ts$/.test(path);
}

// Freeze all selected bytes before the first run. Only explicit source files
// and package metadata are copied. Never walk a whole checkout for fixtures.
function inputs(root, stack, files) {
  if (!Array.isArray(files) || !files.length || new Set(files).size !== files.length) {
    throw new Error("Supply distinct files for behavior probes");
  }
  const repo = inspectPackage(root);
  const data = new Map();
  let total = 0;
  for (const file of files) {
    safePath(file);
    const metadata = stack === "go" ? ["go.mod", "go.sum"] : stack === "python" ? [] : ["package.json"];
    if ((!metadata.includes(file) && !implementation(file, stack)) || file.split("/").includes("node_modules") ||
        !repo.file(file)) throw new Error("Expected a local implementation file or package manifest");
    const path = join(root, file);
    const size = lstatSync(path).size;
    total += size;
    if (size > 1024 * 1024 || total > 16 * 1024 * 1024) throw new Error("Probe files exceed size limit");
    data.set(file, new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(path)));
  }
  return data;
}

function change(probe, stack, files) {
  const { file, match, allow, operator, replace, expect } = probe;
  if (!implementation(file, stack) || !files.has(file)) throw new Error("Probe target must be a listed implementation file");
  const source = files.get(file);
  if (!text(match) || source.indexOf(match) < 0 || source.indexOf(match) !== source.lastIndexOf(match)) {
    throw new Error("Expected one unique literal mutation site");
  }
  if (!text(expect) || /[\r\n]/.test(expect)) throw new Error("Supply the expected single-line assertion message");
  if ((operator === undefined) === (replace === undefined)) throw new Error("Choose one operator or replace");
  let fault = replace;
  if (operator === "negate") fault = stack === "python" ? "(not (" + match + "))" : "!(" + match + ")";
  else if (operator === "increment" || operator === "decrement") {
    fault = "((" + match + ") " + (operator === "increment" ? "+" : "-") + " 1)";
  } else if (operator !== undefined) throw new Error("Unknown mutation operator");
  if (!text(allow) || typeof fault !== "string" || fault.includes("\0") ||
      new Set([match.trim(), allow.trim(), fault.trim()]).size !== 3) {
    throw new Error("Original, legal alternative and violation must be distinct");
  }
  return { ...probe, fault };
}

function behavior(spec, root, stack, checks) {
  if (spec === undefined) return { files: new Map(), probes: [] };
  const stat = lstatSync(spec);
  if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error("Expected a regular cases file up to 1 MiB");
  const data = readJson(spec, "challenge cases");
  keys(data, ["version", "files", "probes"], "cases");
  if (data.version !== 1 || !Array.isArray(data.probes) || !data.probes.length) {
    throw new Error("Expected version 1 and non-empty probes");
  }
  const files = inputs(root, stack, data.files);
  const seen = new Set();
  const probes = data.probes.map(probe => {
    keys(probe, ["rule", "file", "match", "allow", "operator", "replace", "expect"], "probe");
    if (!checks.some(c => c.id === probe.rule && c.kind === "program")) {
      throw new Error("Each probe must select a generated program rule");
    }
    const mutation = change(probe, stack, files);
    const key = hash([probe.rule, probe.file, probe.match, probe.allow, mutation.fault]);
    if (seen.has(key)) throw new Error("Duplicate behavior probe");
    seen.add(key);
    return mutation;
  });
  return { files, probes };
}

export function prepare(input, { root, bind, library, cases }) {
  const plan = root === undefined ? design(input, library) : adapt(input, { root, bind, library });
  const { stack, source } = plan.project;
  const { checks, manual, duplicates } = inventory(plan);
  const { files, probes } = behavior(cases, root, stack, checks);
  const unprobed = [], trials = [];
  const fingerprint = hash([plan.project, plan.files, [...files]]);
  for (const { id, kind } of checks) {
    if (kind === "boundary") {
      const rule = plan.rules.find(r => r.id === id);
      trials.push({ id, strategy: rule.type, fingerprint: hash([fingerprint, rule]), rule });
    } else {
      const controls = probes.filter(p => p.rule === id);
      if (!controls.length) unprobed.push({ id, reason: kind === "program" ? "missing-probe" : "external-command" });
      for (const probe of controls) {
        const source = files.get(probe.file);
        const line = source.slice(0, source.indexOf(probe.match)).split("\n").length;
        trials.push({ id, strategy: probe.operator ?? "replace", file: probe.file, line,
          fingerprint: hash([fingerprint, probe]), probe });
      }
    }
  }
  return { plan, files, trials, summary: { version: 1, stack, source, checks, manual, duplicates, unprobed } };
}
