import { catalog } from "../../skills/init/scripts/library.mjs";
import { scenario } from "../evolution/cases.mjs";
import { controls } from "./cases.mjs";

export const stacks = ["javascript", "typescript", "python", "go"];
export const variants = ["original", "constant", "empty", "coupled"];

export function matrix(stack) {
  const graph = catalog().rules.filter(r => r.type !== "check");
  return {
    stack, tier: "S", ...(stack === "python" ? { source: "src/component" } : {}),
    requirements: { isolated: "Keep each reviewed boundary." },
    decisions: graph.map(({ id, requires: [a, b] }, i) => ({
      name: "trial-" + i, covers: ["isolated"], why: "Exercise a single rule.", use: [id],
      modules: { [a]: "context" + i + "/source", [b]: "context" + i + "/target" },
    })),
  };
}

// Construct separate deliberately defective tests in memory. Never edit the
// original program or its public helper. All variants see the same mutations.
function badProgram(id, variant, probe) {
  const file = JSON.stringify(probe.file), needle = JSON.stringify(probe.match);
  const empty = variant === "empty", coupled = variant === "coupled";
  if (id === "go") {
    const imports = coupled ? 'import (\n "os"\n "bytes"\n)\n' : "";
    const action = coupled ? 'data,err:=os.ReadFile(' + file + '); if err!=nil { panic(err) }; expect(bytes.Contains(data,[]byte(' +
      needle + ')),"pinned syntax")' : empty ? "" : 'expect(true,"constant")';
    return "package main\n" + imports + "func check(expect func(bool,string)) { " + action + " }";
  }
  if (id === "py") {
    const action = coupled ? 'expect(' + needle + ' in Path(' + file + ').read_text(), "pinned syntax")'
      : empty ? "pass" : 'expect(True, "constant")';
    return (coupled ? "from pathlib import Path\n" : "") + "def check(expect):\n    " + action;
  }
  const action = coupled ? 'expect(readFileSync(' + file + ', "utf8").includes(' + needle + '), "pinned syntax");'
    : empty ? "" : 'expect(true, "constant");';
  return (coupled ? 'import {readFileSync} from "node:fs";\n' : "") + "function check(expect) { " + action + " }";
}

export function sample(id, variant) {
  const design = scenario(id).proposed;
  if (variant === "original") return design;
  for (const d of design.decisions) {
    const check = d.custom?.type === "check" ? d.custom : d.checks?.strategyInjection;
    if (!check) continue;
    const name = d.custom ? d.name : d.name + "-strategy";
    check.code = badProgram(id, variant, controls[id].probes.find(p => p.rule === name));
  }
  return design;
}
