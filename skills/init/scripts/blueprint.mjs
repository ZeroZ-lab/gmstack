#!/usr/bin/env node
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { blueprint, suggest } from "./project.mjs";
import { inspect } from "./inspect.mjs";
import { catalog } from "./library.mjs";
import { design } from "./design.mjs";

const usage = "usage: node blueprint.mjs [--library team.json] [--catalog | [--root package] --suggest | [--design [--gofmt] | --root package] [--out fresh-directory | --check directory]] < input.json";

function compare(files, directory) {
  const repo = inspect(directory);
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
    const parent = relative(realpathSync(root), realpathSync(dirname(out)));
    if (parent !== ".." && !parent.startsWith(".." + sep)) throw new Error("Place preview outside the project");
  }
  mkdirSync(out, { mode: 0o700 });
  for (const [name, text] of Object.entries(files)) {
    const file = join(out, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, { flag: "wx", mode: name.endsWith(".sh") ? 0o755 : 0o644 });
  }
}

try {
  const { values } = parseArgs({ options: {
    gofmt: { type: "boolean" },
    catalog: { type: "boolean" }, library: { type: "string" }, suggest: { type: "boolean" }, design: { type: "boolean" },
    root: { type: "string" }, out: { type: "string" }, check: { type: "string" }, help: { type: "boolean" },
  } });
  if (values.help) console.log(usage);
  else if (values.gofmt && !values.design) throw new Error(usage);
  else if (values.design && (values.root !== undefined || values.suggest)) throw new Error(usage);
  else if (values.catalog) {
    if (Object.keys(values).some(key => !["catalog", "library"].includes(key))) throw new Error(usage);
    console.log(JSON.stringify(catalog(values.library), null, 2));
  } else if (values.suggest) {
    if (values.out !== undefined || values.check !== undefined) throw new Error(usage);
    const data = process.stdin.isTTY ? "" : readFileSync(0, "utf8").trim();
    console.log(JSON.stringify(suggest(JSON.parse(data || "{}"), values.root, values.library), null, 2));
  } else {
    if (values.out !== undefined && values.check !== undefined) throw new Error(usage);
    const input = JSON.parse(readFileSync(0, "utf8"));
    const plan = values.design ? design(input, values.library, values.gofmt) : blueprint(input, values.root, values.library);
    if (values.out !== undefined) preview(plan.files, values.out, values.root);
    const result = values.check === undefined ? plan : compare(plan.files, values.check);
    console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
