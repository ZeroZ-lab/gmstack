// Synthetic control. Separate from the five real repository measurements.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const skills = process.env.GMSTACK_SKILLS || fileURLToPath(new URL("../../skills", import.meta.url));
const input = readFileSync(new URL("inventory.json", import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), "gm-stock-"));
const run = (cmd, args) => spawnSync(cmd, args, {
  input, cwd, encoding: "utf8", env: { ...process.env, GOWORK: "off", GOPROXY: "off" }, timeout: 90_000,
});
function write(path, text) {
  mkdirSync(join(cwd, dirname(path)), { recursive: true });
  writeFileSync(join(cwd, path), text);
}
function probe(label, expected, diagnostic) {
  const result = run("sh", ["scripts/architecture.sh"]);
  const log = result.stdout + result.stderr;
  assert.equal(result.status, expected, log);
  assert.match(log, diagnostic);
  console.log(label, "exit", result.status, log.match(diagnostic)[0]);
}
try {
  const cli = join(skills, "init/scripts/blueprint.mjs");
  const draft = run(process.execPath, [cli]);
  assert.equal(draft.status, 0, draft.stderr);
  for (const [path, text] of Object.entries(JSON.parse(draft.stdout).files)) write(path, text);
  write("go.mod", "module example.org/shop\n\ngo 1.20\n");
  const model = 'package model\nfunc Reserve(n *int, q int) bool {\n' +
    ' if q <= 0 || q > *n { return false }\n *n -= q\n return true\n}\n';
  write("inventory/model/stock.go", model);
  write("inventory/api/stock.go", 'package api\nimport "example.org/shop/inventory/model"\n' +
    'func Reserve(n *int, q int) bool { return model.Reserve(n, q) }\n');
  const order = 'package orders\nimport "example.org/shop/inventory/api"\n' +
    'func Submit(n *int, q int) bool { return api.Reserve(n, q) }\n';
  write("orders/submit.go", order);
  write("contracts/reserve_test.go", 'package contracts\nimport ("testing"; "example.org/shop/inventory/api")\n' +
    'func TestReserve(t *testing.T) {\n n := 3\n' +
    ' if !api.Reserve(&n, 2) || n != 1 { t.Fatal("valid reservation failed") }\n' +
    ' if api.Reserve(&n, 2) || n != 1 { t.Fatal("overdraw changed inventory") }\n' +
    ' if !api.Reserve(&n, 1) || n != 0 { t.Fatal("exact reservation failed") }\n}\n');
  probe("public API", 0, /ok\s+example.org\/shop\/contracts/);
  write("orders/submit.go", order.replace("inventory/api", "inventory/model").replace("api.Reserve", "model.Reserve"));
  const ordinary = run("go", ["test", "./..."]);
  assert.equal(ordinary.status, 0, ordinary.stderr);
  probe("direct access even though tests pass", 1, /stock-api .*orders -> .*inventory\/model/);
  write("orders/submit.go", order);
  write("inventory/model/stock.go", model.replace("return false", "*n -= q; return false"));
  probe("behavioral invariant with unchanged imports", 1, /overdraw changed inventory/);
  write("inventory/model/stock.go", model);
  probe("restored", 0, /ok\s+example.org\/shop\/contracts/);
  const drift = run(process.execPath, [cli, "--check", cwd]);
  assert.equal(drift.status, 0, drift.stderr + drift.stdout);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
