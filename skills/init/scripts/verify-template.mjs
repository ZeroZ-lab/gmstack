import { readFileSync } from "node:fs";
import { steps } from "../../verify/scripts/report.mjs";

const template = new URL("../../verify/references/verify.sh", import.meta.url);

function quote(arg) {
  return "'" + arg.replaceAll("'", "'\\''") + "'";
}

// Reject explicit loops at preview time. Indirect calls through package scripts
// also need a runtime check, scoped to the entry and the physical package root.
const entry = /(?:^|[\s/"';&|])scripts\/(?:verify|architecture|dependency-graph|gmstack-setup)\.sh(?:$|[\s"';&|])/;
const shell = /(?:^|\/)(?:sh|bash|zsh|dash)$/;

export function rejectRecursiveScript(text, name) {
  for (const part of text.split(/[;&|\n]/)) {
    if (!entry.test(part)) continue;
    const [program, flag] = part.trim().split(/\s+/);
    if (/(?:^|\/)shellcheck$/.test(program) || (shell.test(program) && flag === "-n")) continue;
    throw new Error("Possible recursive verification in " + name);
  }
}

export function rejectRecursion(args, name) {
  if (!Array.isArray(args) || !args.every(arg => typeof arg === "string")) return;
  const [program] = args;
  if (entry.test(program) || shell.test(program) || program === "env") {
    rejectRecursiveScript(args.join(" "), name);
  }
}

export function guard(entry) {
  const variable = "GMSTACK_" + entry + "_ROOT";
  return [
    'root=$(pwd -P) || exit 2',
    'if [ "${' + variable + ':-}" = "$root" ]; then',
    "  echo 'Recursive " + entry + " invocation' >&2",
    "  exit 2",
    "fi",
    'export ' + variable + '="$root"',
    "",
  ].join("\n");
}

export function command(args, name) {
  if (!Array.isArray(args) || !args.length ||
      args.some(arg => typeof arg !== "string" || /[\0\r\n]/.test(arg)) || !args[0].trim()) {
    throw new Error(name + " requires a command array");
  }
  return args.map(quote).join(" ");
}

export function render(spec, localNodeTools = false) {
  if (!["M", "S", "C"].includes(spec?.tier)) throw new Error("Expected tier M, S or C");
  for (const key of Object.keys(spec)) {
    if (key !== "tier" && !steps.includes(key)) throw new Error("Unknown step: " + key);
  }
  const mode = key => spec[key] === null ? "skip" : "run";
  const policy = `gmstack-verify/v1 tier=${spec.tier} build=${mode("build")} arch=${mode("arch")}`;
  let source = readFileSync(template, "utf8").replaceAll("\r\n", "\n")
    .replace(/^policy='gmstack-verify\/v1 .*'$/m, "policy=" + quote(policy));
  if (!source.startsWith("#!/bin/sh\npolicy=" + quote(policy) + "\n")) throw new Error("Missing verification policy");
  // Custom scanners keep their exact command and do not need the built-in scanner.
  if (spec["secret-scan"]?.[0] !== "gmstack_scan") {
    source = source.replace(/^if [^\n]*"--workspace-package".*?^else\n(run_step secret-scan gmstack_scan)\nfi$/ms, "$1");
    source = source.replace(/^gmstack_scan\(\) \([\s\S]*?^\)\n\n/m, "");
  }
  const seen = [];
  const script = source.replace(/^run_step +(\S+) .+$/gm, (_, name) => {
    seen.push(name);
    const args = spec[name];
    if (args === null && name === "build") return "skip_step build 'no build'";
    if (args === null && name === "arch" && spec.tier === "M") return "skip_step arch 'not enabled'";
    return "run_step " + name + " " + command(args, name);
  });
  if (seen.join(" ") !== steps.join(" ")) throw new Error("Unexpected verification template steps");
  return localNodeTools ? script.replace("\nrun_step format ", '\nexport PATH="$PWD/node_modules/.bin:$PATH"\nrun_step format ') : script;
}
