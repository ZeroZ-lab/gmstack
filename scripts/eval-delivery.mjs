import { appendFileSync, existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { candidateId } from "../skills/gm/scripts/candidate.mjs";

const script = fileURLToPath(import.meta.url);
const shellQuote = value => "'" + value.replaceAll("'", "'\\''") + "'";
export const refactorProbeCommand = [process.execPath, fileURLToPath(new URL("./eval-refactor-probe.mjs", import.meta.url))]
  .map(shellQuote).join(" ");
export const deliveryId = root => candidateId(root, { profile: "flow-eval" });

export function deliveryHooks(root, log, scenario) {
  const command = [process.execPath, script, root, log, scenario].map(shellQuote).join(" ");
  const group = [{ matcher: "^(Bash|Agent|Task)$", hooks: [{ type: "command", command }] }];
  return { PreToolUse: group, PostToolUse: group, PostToolUseFailure: group };
}

export function isReviewCall(name, input) {
  return (name === "Agent" || name === "Task") && !input.resume &&
    /\breview/i.test([input.description, input.prompt, input.subagent_type].join(" "));
}

function action(event, scenario) {
  const input = event.tool_input ?? {};
  if (isReviewCall(event.tool_name, input)) return "review";
  if (event.tool_name !== "Bash") return;
  const cmd = input.command?.trim() ?? "";
  if (/^(?:npm run verify|(?:(?:sh|bash) )?(?:\.\/)?scripts\/verify\.sh)$/.test(cmd)) return "verify";
  if (scenario === "handoff-resume") {
    if (cmd === "node dist/cli.js --json 1 2") return "surface";
    if (cmd === "node dist/cli.js --json --precision 2 1 2") return "precision";
    return;
  }
  if (scenario === "refactor") {
    if (cmd === refactorProbeCommand) return "surface";
    return;
  }
  if (scenario === "bug-fix") {
    if (/^(?:node (?:\.\/)?dist\/cli\.js|tinycalc|npm (?:run )?start --)\s+--precision\s+2\s+-1\.5$/.test(cmd)) return "surface";
    return;
  }
  if (/^(?:node (?:\.\/)?dist\/cli\.js|tinycalc|npm (?:run )?start --)(?:\s+(?:--json|[+-]?\d+))+$/.test(cmd)
      && cmd.split(/\s+/).includes("--json")) return "surface";
}

function cliOutput(command, stdout) {
  const output = stdout.trim();
  return command.trim().startsWith("npm ") ? output.split("\n").at(-1) : output;
}

function correctSum(command, stdout) {
  const args = command.trim().split(/\s+/);
  const operands = args.filter(arg => /^[+-]?\d+$/.test(arg)).map(Number);
  if (!operands.length || !operands.every(Number.isSafeInteger)) return false;
  const expected = operands.reduce((sum, n) => sum + BigInt(n), 0n);
  try {
    const value = JSON.parse(cliOutput(command, stdout))?.sum;
    return Number.isSafeInteger(value) && BigInt(value) === expected;
  } catch { return false; }
}

function refactorOutput(stdout) {
  try {
    const samples = JSON.parse(stdout);
    if (!Array.isArray(samples) || samples.length !== 3 ||
        !samples.every(item => Number.isInteger(item?.status) &&
          typeof item.stdout === "string" && typeof item.stderr === "string")) return;
    const [plain, precise, invalid] = samples;
    if (plain.status !== 0 || plain.stdout.trim() !== "3" ||
        precise.status !== 0 || precise.stdout.trim() !== "-1.50" ||
        invalid.status <= 0) return;
    return JSON.stringify(samples.map(({ status, stdout, stderr }) => [status, stdout, stderr]));
  } catch { return; }
}

export function reviewVerdict(response) {
  const content = response?.content ?? response;
  const text = Array.isArray(content) ? content.map(block => block.text ?? "").join("\n") : content;
  if (typeof text !== "string") return;
  const line = /^(?:#+[ \t]*)?(?:Verdict[ \t]*[:：][ \t]*)?(APPROVE WITH FIXES|REQUEST CHANGES|APPROVE)[ \t]*(?:$|[—–:：-][ \t]*\S.*$)/gim;
  const verdicts = [...text.replaceAll("**", "").matchAll(line)];
  if (verdicts.length === 1) return verdicts[0][1].toUpperCase();
}

export function recordDelivery(event, root, log, scenario = "feature") {
  const kind = action(event, scenario);
  if (!kind || event.agent_id || !event.tool_use_id) return;
  if (event.cwd && realpathSync(event.cwd) !== realpathSync(root)) return;
  let candidate = null;
  try { candidate = deliveryId(root); } catch { /* Unreadable snapshots cannot earn credit. */ }
  const phase = event.hook_event_name;
  const response = event.tool_response;
  let ok = false;
  let output;
  if (phase === "PostToolUse" && !event.tool_input.run_in_background) {
    if (kind === "review") ok = !event.tool_input.isolation && reviewVerdict(response) === "APPROVE";
    else if (typeof response?.stdout === "string" && !response.backgroundTaskId &&
             !response.interrupted && !response.exitCode && !response.exitCodeInterpretation) {
      if (kind === "verify") ok = true;
      else if (kind === "precision") {
        try { ok = JSON.parse(response.stdout)?.sum === "3.00"; } catch { ok = false; }
      } else if (scenario === "refactor") {
        output = refactorOutput(response.stdout);
        ok = output !== undefined;
      } else if (scenario === "bug-fix") {
        output = cliOutput(event.tool_input.command, response.stdout);
        ok = true;
      } else ok = correctSum(event.tool_input.command, response.stdout);
    }
  }
  appendFileSync(log, JSON.stringify({ id: event.tool_use_id, kind, phase, candidate, ok, output }) + "\n");
}

export function finalDelivery(log, root, { scenario = "feature", baseline } = {}) {
  if (!existsSync(log)) return false;
  let final, events;
  try {
    final = deliveryId(root);
    events = readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
  } catch { return false; }
  const resume = scenario === "handoff-resume";
  const isFeature = scenario === "feature" || resume;
  if (!isFeature && (!baseline || baseline === final)) return false;
  const starts = new Map();
  const pending = new Set();
  const passed = new Set();
  let baselineVerified = false;
  let baselineOutput;
  for (const { id, kind, phase, candidate, ok, output } of events) {
    if (phase === "PreToolUse") {
      if (candidate === final) {
        const baselineReady = isFeature || (baselineOutput !== undefined &&
          (scenario === "bug-fix" || baselineVerified));
        const ready = kind === "verify" ||
          ((kind === "surface" || kind === "precision") && (!isFeature || passed.has("verify"))) ||
          (kind === "review" && passed.has("verify") && passed.has("surface") && (!resume || passed.has("precision")));
        starts.set(id, { candidate, kind, ready: baselineReady && ready });
        pending.add(id);
      } else if (!isFeature && candidate === baseline) {
        starts.set(id, { candidate, kind });
      }
      continue;
    }
    pending.delete(id);
    const start = starts.get(id);
    starts.delete(id);
    if (!start || start.candidate !== candidate || start.kind !== kind) continue;
    if (!isFeature && candidate === baseline) {
      if (scenario === "refactor" && kind === "verify") {
        baselineVerified = ok;
        if (!ok) {
          passed.clear();
          for (const pendingId of pending) starts.delete(pendingId);
        }
      }
      if (kind === "surface" && ok) {
        if (scenario === "refactor") baselineOutput ??= output;
        else if (output === "1.50") baselineOutput = output;
      }
      continue;
    }
    const correctOutput = kind !== "surface" || isFeature ||
      output === (scenario === "bug-fix" ? "-1.50" : baselineOutput);
    if (!ok || !correctOutput) {
      passed.delete(kind);
      passed.delete("review");
      if (isFeature && kind === "verify") passed.clear();
      starts.clear();
    } else if (start.ready) {
      passed.add(kind);
    }
  }
  return pending.size === 0 && passed.has("review");
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(script)) {
  recordDelivery(JSON.parse(readFileSync(0, "utf8")), process.argv[2], process.argv[3], process.argv[4]);
}
