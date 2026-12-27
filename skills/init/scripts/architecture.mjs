import { readFileSync } from "node:fs";
import { guard } from "./verify-template.mjs";

const shell = '#!/bin/sh\nset -eu\ncd "$(dirname "$0")/.."\n';

function nodeRules({ stack, source }, rules) {
  const pattern = path => "^" + (source + "/" + path).replaceAll(".", "\\.") + "(?:/|$)";
  const forbidden = rules.map(({ from, to, id, type }, i) => {
    const rule = { name: id ?? "boundary-" + (i + 1), severity: "error" };
    if (type === "facade") return {
      ...rule, from: { pathNot: [pattern(from), pattern(to)] }, to: { path: pattern(to) },
    };
    return { ...rule, from: { path: pattern(from) }, to: { path: pattern(to), reachable: true } };
  });
  forbidden.push({ name: "resolve-imports", severity: "error", from: {}, to: { couldNotResolve: true } });
  const options = {
    doNotFollow: { path: "node_modules" },
    enhancedResolveOptions: { exportsFields: ["exports"], conditionNames: ["node", "import", "default"] },
  };
  if (stack === "typescript") options.tsConfig = { fileName: "tsconfig.json" };
  return {
    ".gmstack/dependency-cruiser.json": JSON.stringify({ forbidden, options }, null, 2) + "\n",
    "scripts/check-imports.mjs": readFileSync(new URL("templates/check-imports.mjs", import.meta.url), "utf8"),
    "scripts/architecture.sh": shell + 'export PATH="$PWD/node_modules/.bin:$PATH"\nexec node scripts/check-imports.mjs ' + source + "\n",
  };
}

function pythonRules({ source }, rules, configs) {
  const parts = source.split("/");
  const pkg = parts.pop();
  const qualified = path => pkg + "." + path.replaceAll("/", ".");
  // Import Linter may otherwise find an installed namesake outside the project.
  const checks = [`test -f ${source}/__init__.py || { echo 'Missing local package: ${source}' >&2; exit 1; }`];
  const lint = "env PYTHONPATH=" + (parts.join("/") || ".") + " lint-imports --no-cache --config ";
  for (const file of configs) checks.push(lint + file);
  if (!rules.length) return { "scripts/architecture.sh": shell + checks.join("\n") + "\n" };
  for (const name of new Set(rules.flatMap(rule => [rule.from, rule.to]))) {
    const path = source + "/" + name;
    checks.push(`test -f ${path}.py || test -f ${path}/__init__.py || { echo 'Missing module: ${path}' >&2; exit 1; }`);
  }
  const config = ["[importlinter]", "root_package = " + pkg];
  rules.forEach(({ from, to, id, type }, i) => {
    const name = id ?? "boundary-" + (i + 1);
    config.push("", "[importlinter:contract:" + name + "]");
    if (type === "facade") config.push(
      "name = " + name + " access " + to + " via " + from,
      "type = protected", "protected_modules = " + qualified(to), "allowed_importers = " + qualified(from),
    );
    else config.push(
      "name = " + name + " " + from + " must not depend on " + to,
      "type = forbidden", "source_modules = " + qualified(from), "forbidden_modules = " + qualified(to),
    );
  });
  return {
    ".gmstack/architecture.ini": config.join("\n") + "\n",
    "scripts/architecture.sh": shell + checks.join("\n") + "\nexec " + lint + ".gmstack/architecture.ini\n",
  };
}

function goRules(rules) {
  const lines = ["n = " + rules.length];
  rules.forEach(({ from, to, id, type }, i) => {
    const n = i + 1;
    lines.push(`source[${n}] = "${from}"; target[${n}] = "${to}"; label[${n}] = "${id ?? "boundary-" + n}"`);
    if (type === "facade") lines.push(`facade[${n}] = 1`);
  });
  const template = readFileSync(new URL("templates/architecture-go.sh", import.meta.url), "utf8");
  return { "scripts/architecture.sh": template.replace("# RULES", lines.join("\n  ")) };
}

function graph(project, rules, facts) {
  if (project.stack === "python") {
    const configs = facts?.importConfigs ?? [];
    return rules.length || configs.length ? pythonRules(project, rules, configs) : {};
  }
  if (project.stack === "go") return rules.length ? goRules(rules) : {};
  const files = rules.length ? nodeRules(project, rules) : {};
  if (facts?.scripts.includes("arch")) {
    files["scripts/architecture.sh"] = (files["scripts/architecture.sh"] ?? shell).replace(shell, shell + facts.manager + " run arch\n");
  }
  return files;
}

export function architecture(project, rules, facts, checks) {
  const files = graph(project, rules, facts);
  if (!checks.length) {
    files["scripts/architecture.sh"] = files["scripts/architecture.sh"].replace(shell, shell + guard("ARCH"));
    return files;
  }
  const lines = [shell + guard("ARCH"), "status=0"];
  if (files["scripts/architecture.sh"]) {
    files["scripts/dependency-graph.sh"] = files["scripts/architecture.sh"];
    lines.push("sh scripts/dependency-graph.sh || status=$?");
  }
  for (const check of checks) {
    lines.push("echo 'Policy " + check.id + "'",
      "( " + check.command + " ) || { code=$?; echo '" + check.id + " failed' >&2; if [ \"$status\" = 0 ]; then status=$code; fi; }");
  }
  files["scripts/architecture.sh"] = lines.join("\n") + "\nexit \"$status\"\n";
  return files;
}
