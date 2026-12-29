import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanPackage } from "../scripts/package-scan.mjs";

const manifest = { RuleID: "gmstack-manifest", File: "package.json" };
const skill = { RuleID: "gmstack-skill", File: "skills/gm/SKILL.md" };

function fixture(t) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "gmstack package scan ")));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const plugin = join(temp, "node_modules/dsh-gmstack");
  mkdirSync(plugin, { recursive: true });
  const receipt = join(temp, "calls");
  writeFileSync(join(temp, "gitleaks"), [
    "#!/bin/sh",
    'printf "%s\\n" "$PWD" "$@" > "$RECEIPT"',
    'printf "%s\\n" "$OUTPUT"',
    'echo "PRIVATE diagnostic" >&2',
    'exit "$STATUS"', "",
  ].join("\n"), { mode: 0o700 });
  const scan = (output, status = 10) => scanPackage(plugin, temp, {
    PATH: temp, RECEIPT: receipt, OUTPUT: typeof output === "string" ? output : JSON.stringify(output),
    STATUS: String(status),
  });
  return { scan, plugin, temp, receipt };
}

test("the installed scan starts inside the package and extends the default rules", t => {
  const { scan, plugin, temp, receipt } = fixture(t);
  scan([skill, manifest]);
  const [cwd, command, ...args] = readFileSync(receipt, "utf8").trimEnd().split("\n");
  assert.equal(cwd, plugin);
  assert.equal(command, "dir");
  assert.equal(args.at(-1), ".");
  assert.ok(args.includes("--redact") && args.includes("--ignore-gitleaks-allow"));
  assert.equal(args[args.indexOf("--gitleaks-ignore-path") + 1], temp);
  const rules = readFileSync(args[args.indexOf("--config") + 1], "utf8");
  assert.match(rules, /\[extend\]\s+useDefault\s*=\s*true/);
  assert.deepEqual(readdirSync(plugin), []);
});

test("an empty scan or missing, duplicate or misplaced coverage controls cannot pass", t => {
  const { scan } = fixture(t);
  assert.throws(() => scan([], 0), /Gitleaks/);
  for (const rows of [[], [manifest], [skill, skill], [manifest, { ...skill, File: "SKILL.md" }]]) {
    assert.throws(() => scan(rows), /Gitleaks/);
  }
});

test("real findings and invalid Gitleaks output fail without exposing report text", t => {
  const { scan } = fixture(t);
  const extra = { RuleID: "other", File: "PRIVATE", Secret: "PRIVATE" };
  for (const output of [[manifest, skill, extra], [manifest, extra], "PRIVATE", {}, null]) {
    assert.throws(() => scan(output), error => {
      assert.match(error.message, /Gitleaks/);
      assert.doesNotMatch(error.message, /PRIVATE/);
      return true;
    });
  }
});

test("a scanner error cannot be mistaken for the expected control findings", t => {
  const { scan, plugin, temp } = fixture(t);
  for (const status of [0, 1, 2, 127]) assert.throws(() => scan([manifest, skill], status), /Gitleaks/);
  assert.throws(() => scanPackage(plugin, temp, { PATH: plugin }), /Gitleaks/);
});
