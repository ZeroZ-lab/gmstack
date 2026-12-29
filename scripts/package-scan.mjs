import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const config = fileURLToPath(new URL("./package-scan.toml", import.meta.url));

export function scanPackage(plugin, temp, env) {
  // Both a tarball and an absolute path containing node_modules can be
  // excluded by default. Start inside the installation and scan ".".
  const scan = spawnSync("gitleaks", [
    "dir", "--config", config, "--gitleaks-ignore-path", temp, "--ignore-gitleaks-allow",
    "--no-banner", "--no-color", "--redact", "--report-format", "json", "--report-path", "-",
    "--exit-code", "10", ".",
  ], { cwd: plugin, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  // Use a distinct finding exit code. Never print scanner output or
  // include untrusted report fragments in parser errors.
  if (scan.error || scan.status !== 10) {
    if (scan.status === 0) throw Error("Gitleaks missed the installed package controls");
    throw Error("Gitleaks could not scan the installed package");
  }
  let findings;
  try { findings = JSON.parse(scan.stdout); }
  catch { throw Error("Invalid Gitleaks package report"); }
  const expected = new Map([["gmstack-manifest", "package.json"], ["gmstack-skill", "skills/gm/SKILL.md"]]);
  if (!Array.isArray(findings)) throw Error("Invalid Gitleaks package report");
  for (const item of findings) {
    if (!expected.has(item?.RuleID) || expected.get(item.RuleID) !== item.File) {
      throw Error("Unexpected Gitleaks finding in installed files. Review an unpacked copy with redaction enabled.");
    }
    expected.delete(item.RuleID);
  }
  if (expected.size) throw Error("Gitleaks missed the installed package controls");
}
