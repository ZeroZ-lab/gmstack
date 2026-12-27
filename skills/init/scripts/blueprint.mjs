#!/usr/bin/env node
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { blueprint, inspectPackage, suggest } from "./project.mjs";
import { catalog } from "./library.mjs";
import { design } from "./design.mjs";
import { adapt } from "./adapt.mjs";
import { evolve } from "./evolution.mjs";

const usage = `usage: node blueprint.mjs [--library team.json] MODE < input.json
  --catalog
  [--root package] [--suggest | --out fresh-directory | --check directory]
  --design [--gofmt] [--out fresh-directory | --check directory]
  --design --root package [--bind file.json] [--suggest | [--gofmt] [--out fresh-directory | --check directory]]
  --design --evolve approved-plan.json [--root package [--bind file.json]] [--gofmt]
    [--changed relative-path ...] [--check directory [--log verify.log]]`;

function compare(files, directory) {
  const repo = inspectPackage(directory);
  const missing = [], changed = [];
  for (const [file, expected] of Object.entries(files)) {
    if (!repo.has(file)) missing.push(file);
    else if (repo.read(file) !== expected) changed.push(file);
  }
  if (missing.length || changed.length) process.exitCode = 1;
  return { missing, changed };
}

function preview(files, destination, root) {
  const out = resolve(destination);
  if (root !== undefined) {
    // Case aliases and symlinked parents can name the same physical directory.
    const project = statSync(root, { bigint: true });
    let parent = realpathSync.native(dirname(out));
    for (;;) {
      const dir = statSync(parent, { bigint: true });
      if (dir.dev === project.dev && dir.ino === project.ino) throw new Error("Place preview outside the project");
      if (dirname(parent) === parent) break;
      parent = dirname(parent);
    }
  }
  mkdirSync(out, { mode: 0o700 });
  for (const [name, text] of Object.entries(files)) {
    const file = join(out, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, { flag: "wx", mode: name.endsWith(".sh") ? 0o755 : 0o644 });
  }
}

let comparisonInput;
try {
  const { values } = parseArgs({ options: {
    evolve: { type: "string" }, log: { type: "string" }, changed: { type: "string", multiple: true },
    gofmt: { type: "boolean" }, bind: { type: "string" },
    catalog: { type: "boolean" }, library: { type: "string" }, suggest: { type: "boolean" }, design: { type: "boolean" },
    root: { type: "string" }, out: { type: "string" }, check: { type: "string" }, help: { type: "boolean" },
  } });
  if (values.help) console.log(usage);
  else if (values.changed && values.evolve === undefined) throw new Error(usage);
  else if (values.log !== undefined && (values.evolve === undefined || values.check === undefined)) throw new Error(usage);
  else if (values.evolve !== undefined && (!values.design || values.suggest || values.out !== undefined)) throw new Error(usage);
  else if (values.gofmt && (!values.design || values.suggest)) throw new Error(usage);
  else if (values.bind !== undefined && (!values.design || values.root === undefined)) throw new Error(usage);
  else if (values.design && values.suggest && values.root === undefined) throw new Error(usage);
  else if (values.catalog) {
    if (Object.keys(values).some(key => !["catalog", "library"].includes(key))) throw new Error(usage);
    console.log(JSON.stringify(catalog(values.library), null, 2));
  } else if (values.suggest) {
    if (values.out !== undefined || values.check !== undefined) throw new Error(usage);
    const data = process.stdin.isTTY ? "" : readFileSync(0, "utf8").trim();
    const input = JSON.parse(data || "{}");
    console.log(JSON.stringify(values.design ? adapt(input, values) : suggest(input, values.root, values.library), null, 2));
  } else {
    if (values.out !== undefined && values.check !== undefined) throw new Error(usage);
    if (values.evolve !== undefined) comparisonInput = "proposed design";
    const input = JSON.parse(readFileSync(0, "utf8"));
    if (comparisonInput) comparisonInput = "project metadata, binding or team library";
    const gofmt = comparisonInput && values.gofmt ? { redact: true } : values.gofmt;
    const plan = !values.design ? blueprint(input, values.root, values.library)
      : values.root === undefined ? design(input, values.library, gofmt) : adapt(input, { ...values, gofmt });
    if (values.out !== undefined) preview(plan.files, values.out, values.root);
    if (comparisonInput) comparisonInput = "approved preview or embedded record";
    const result = values.evolve !== undefined ? evolve(plan, values)
      : values.check === undefined ? plan : compare(plan.files, values.check);
    if (values.evolve !== undefined && result.needsAttention) process.exitCode = 1;
    console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  // JSON.parse can quote command arguments or test source on malformed input.
  if (comparisonInput && error instanceof SyntaxError) {
    const location = error.message.match(/ at position \d+(?: \(line \d+ column \d+\))?$/)?.[0] ?? "";
    console.error("Invalid JSON in " + comparisonInput + location);
  } else console.error(error.message);
  process.exitCode = 2;
}
