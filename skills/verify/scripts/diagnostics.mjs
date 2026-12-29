import { detailedReport } from "./detailed-report.mjs";
import { projectPolicy, steps } from "./report.mjs";
import { projectReportProblem } from "./project-report.mjs";

function dependency(plan, rule, line) {
  const { id, type, from, to } = rule;
  const { stack, source } = plan.project;
  if (stack === "python") {
    const title = type === "facade" ? "access " + to + " via " + from : from + " must not depend on " + to;
    return line === id + " " + title + " BROKEN";
  }
  const edge = line.slice(id.length + 1).split(" -> ");
  if (edge.length !== 2 || !line.startsWith(id + " ")) return false;
  const go = stack === "go";
  const root = go ? plan.facts?.module : source;
  function matches(path, scope) {
    if (!root) return false;
    if (go && scope === ".") return path === root;
    const prefix = root + "/" + scope;
    return path === prefix || path.startsWith(prefix + "/");
  }
  const origin = matches(edge[0], from);
  return matches(edge[1], to) && (type === "facade" ? !origin && !matches(edge[0], to) : origin);
}

// When a native Node arch script precedes check-imports, only its final
// partial line can run into the first generated row. Count backwards from
// the checker's summary so native output cannot supply an earlier edge.
function separateNodeGraph(plan, graph) {
  const script = plan.files["scripts/dependency-graph.sh"] ?? plan.files["scripts/architecture.sh"];
  if (!plan.files["scripts/check-imports.mjs"] || !/^(?:npm|pnpm|yarn|bun) run arch$/m.test(script)) return;
  const last = graph.findLastIndex(Boolean);
  const summary = graph[last]?.match(/Architecture: [1-9]\d* modules, (\d+) errors$/);
  if (!summary || Number(summary[1]) > last) {
    graph.fill("");
    return;
  }
  const first = last - Number(summary[1]);
  graph.fill("", 0, first);
  graph[last] = summary[0];
  if (first === last) return;

  const line = graph[first];
  if (plan.rules.some(rule => dependency(plan, rule, line)) || line.startsWith("resolve-imports ")) return;
  const matches = [];
  for (const rule of plan.rules) {
    const at = line.lastIndexOf(rule.id + " ");
    if (at >= 0 && dependency(plan, rule, line.slice(at))) matches.push(line.slice(at));
  }
  const unresolved = line.match(/resolve-imports .+ -> .+$/);
  if (unresolved) matches.push(unresolved[0]);
  // Overlapping IDs can have the same suffix. Leave ambiguous rows unattributed.
  graph[first] = matches.length === 1 ? matches[0] : "";
}

function graphComplete(plan, lines) {
  if (!plan.rules.length) return true;
  if (plan.project.stack === "python") return plan.rules.every(rule =>
    lines.some(line => line.startsWith(rule.id + " ") && line.endsWith(" KEPT")));
  if (plan.project.stack === "go") return lines.some(line =>
    /^Architecture: [1-9]\d* packages, /.test(line) && line.endsWith(", " + plan.rules.length + " rules"));
  return lines.some(line => /^Architecture: [1-9]\d* modules, 0 errors$/.test(line));
}

function assertionLine(stack, body) {
  if (stack === "python" && body.some(line => line.includes("in _run_contract"))) {
    return body.findIndex(line => line.startsWith("AssertionError: Contract failed: "));
  }
  const receipt = stack === "go" ? "exit status 1" : "Contract assertion failed";
  if (!body.some(line => line.endsWith(receipt))) return -1;
  // Application progress can share the first assertion's output line.
  const marker = ["javascript", "typescript"].includes(stack) ? "Error: Contract failed: " : "Contract failed: ";
  return body.findIndex(line => line.includes(marker));
}

function graphProblems(stack, graph, start) {
  const problems = [];
  for (const [i, line] of graph.entries()) {
    let kind;
    if (stack === "go" && line.startsWith("Incomplete Go graph: ")) kind = "incomplete-graph";
    if (stack === "go" && line.startsWith("Missing Go package for ")) kind = "missing-package";
    if (stack === "python" && /^Missing (?:local package|module): /.test(line)) kind = "missing-module";
    if (["javascript", "typescript"].includes(stack) && /^resolve-imports .+ -> /.test(line)) kind = "unresolved-import";
    if (kind) problems.push({ kind, line: start + i + 1 });
  }
  return problems;
}

export function diagnostics(plan, directory, file) {
  // Each earlier stage contributes one header. Count its diagnostic lines
  // without retaining unrelated build/test output, even for split lines.
  const arch = steps.indexOf("arch") + 1;
  let offset = arch, body = "";
  function observe(stage, text, first) {
    if (stage < arch) {
      if (first) offset++;
      for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) offset++;
    } else if (stage === arch) {
      if (first) body += "\n";
      body += text;
      if (body.length > 64 * 1024 * 1024) throw Error("Expected arch output up to 64 MiB");
    }
  }
  const report = detailedReport(file, { observe });
  if (report.policy !== projectPolicy(directory)) throw Error("Verification log differs from the adopted policy");
  const failedStages = [];
  for (const name of steps) {
    const command = plan.commands[name]?.join(" ") ?? (name === "build" ? "SKIPPED (no build)" : null);
    const expected = Buffer.from("===== " + name + ": " + command).toString("latin1");
    if (!command || report.rows[name].header !== expected) throw Error("Wrong log command: " + name);
    if (report.rows[name].status === "FAIL") failedStages.push(name);
  }
  if (!failedStages.length) {
    const issue = projectReportProblem(directory, report.policy, report.table);
    if (issue) throw Error(issue);
  }
  const lines = body ? Buffer.from(body.slice(1), "latin1").toString("utf8").split("\n") : [];
  const findings = architectureFindings(plan, lines, 0, lines.length, failedStages.includes("arch"));
  for (const row of [...findings.failures, ...(findings.graphProblems ?? [])]) row.line += offset;
  return { logSha256: report.hash, failedStages, ...findings };
}

// The same stage can be observed within a complete verification report or
// by the rule challenge runner in a disposable project.
export function architectureFindings(plan, lines, start, end, failed) {
  const failures = [];
  const headers = [];
  const checks = plan.policies.filter(p => p.type === "check");
  const programs = new Set(plan.design.decisions.flatMap(d => d.rules.filter(r => r.file).map(r => r.id)));
  for (let i = start; i < end; i++) {
    // The v1 shell does not insert a newline after an external command.
    // Permit a joined marker only at the expected boundary, in order.
    const previous = checks[headers.length - 1];
    const next = checks[headers.length];
    const partial = previous ? !programs.has(previous.id) : Boolean(plan.files["scripts/dependency-graph.sh"]);
    const expected = next && "Policy " + next.id;
    if (expected && (lines[i] === expected || (partial && lines[i].endsWith(expected)))) headers.push(i);
    else if (lines[i].startsWith("Policy ")) throw new Error("Unexpected policy in arch log");
  }
  if (headers.length !== checks.length) throw new Error("Wrong number of policy markers in arch log");
  const graph = lines.slice(start, headers[0] ?? end);
  separateNodeGraph(plan, graph);
  for (const rule of plan.rules) {
    const row = graph.findIndex(line => dependency(plan, rule, line));
    if (row >= 0) failures.push({ diagnostic: rule.id, kind: "dependency", line: start + row + 1 });
  }
  const problems = graphProblems(plan.project.stack, graph, start);
  const incomplete = problems.length > 0 || (!graphComplete(plan, graph) && !failures.length);
  for (const [i, { id }] of checks.entries()) {
    const begin = headers[i] + 1;
    const body = lines.slice(begin, headers[i + 1] ?? end);
    const marker = id + " failed";
    let error = body.indexOf(marker);
    if (error < 0 && failed) {
      // Only the final line can be a failure joined to partial stdout.
      // An earlier assertion message can itself end in "<id> failed".
      const last = body.findLastIndex(Boolean);
      if (body[last]?.endsWith(marker)) error = last;
    }
    const receipts = body.filter(line => line === "gmstack contract complete").length;
    if (error < 0) {
      if (programs.has(id) && receipts !== 1) {
        throw new Error("Missing or duplicate receipt in arch log: " + id);
      }
      continue;
    }
    if (body.slice(error + 1).some(Boolean) || (programs.has(id) && receipts)) {
      throw new Error("Conflicting policy output in arch log: " + id);
    }
    const assertion = programs.has(id) ? assertionLine(plan.project.stack, body.slice(0, error)) : -1;
    const kind = assertion >= 0 ? "assertion" : programs.has(id) ? "execution" : "command";
    failures.push({ diagnostic: id, kind, line: begin + (assertion >= 0 ? assertion : error) + 1 });
  }
  if (!failed && (failures.length || incomplete)) throw new Error("Arch result contradicts its log");
  return {
    failures,
    ...(problems.length ? { graphProblems: problems } : {}),
    unattributedArch: failed && (incomplete || !failures.length),
  };
}
