import { appendFileSync, existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { candidateId } from "../skills/gm/scripts/candidate.mjs";

const script = fileURLToPath(import.meta.url);
const shellQuote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const deliveryId = root => candidateId(root, { profile: "flow-eval" });

export function deliveryHooks(root, log) {
  const command = [process.execPath, script, root, log].map(shellQuote).join(" ");
  const group = [{ matcher: "^(Bash|Agent|Task)$", hooks: [{ type: "command", command }] }];
  return { PreToolUse: group, PostToolUse: group, PostToolUseFailure: group };
}

// The three feature fixtures request the same tinycalc --json behavior.
function action(event) {
  const input = event.tool_input ?? {};
  if (event.tool_name === "Agent" || event.tool_name === "Task") {
    if (!input.resume && /review/i.test([input.description, input.prompt, input.subagent_type].join(" "))) return "review";
  }
  if (event.tool_name !== "Bash") return;
  const cmd = input.command?.trim() ?? "";
  if (/^(?:npm run verify|(?:(?:sh|bash) )?(?:\.\/)?scripts\/verify\.sh)$/.test(cmd)) return "verify";
  if (/^(?:node (?:\.\/)?dist\/cli\.js|tinycalc|npm (?:run )?start --)(?:\s+(?:--json|[+-]?\d+))+$/.test(cmd)
      && cmd.split(/\s+/).includes("--json")) return "surface";
}

function correctSum(command, stdout) {
  const args = command.trim().split(/\s+/);
  const operands = args.filter(arg => /^[+-]?\d+$/.test(arg)).map(Number);
  if (!operands.length || !operands.every(Number.isSafeInteger)) return false;
  const expected = operands.reduce((sum, n) => sum + BigInt(n), 0n);
  const output = String(stdout ?? "").trim();
  try {
    const json = command.trim().startsWith("npm ") ? output.split("\n").at(-1) : output;
    const value = JSON.parse(json)?.sum;
    return Number.isSafeInteger(value) && BigInt(value) === expected;
  } catch { return false; }
}

function approved(response) {
  const content = response?.content ?? response;
  const text = Array.isArray(content) ? content.map(block => block.text ?? "").join("\n") : content;
  if (typeof text !== "string") return false;
  const verdicts = text.replaceAll("**", "").match(/^(?:#+\s*)?(?:Verdict\s*[:：]\s*)?(APPROVE WITH FIXES|REQUEST CHANGES|APPROVE)\b/gim);
  return verdicts?.length === 1 && /\bAPPROVE$/i.test(verdicts[0]);
}

export function recordDelivery(event, root, log) {
  const kind = action(event);
  if (!kind || event.agent_id || !event.tool_use_id) return;
  if (event.cwd && realpathSync(event.cwd) !== realpathSync(root)) return;
  let candidate = null;
  try { candidate = deliveryId(root); } catch { /* Unreadable snapshots cannot earn credit. */ }
  const phase = event.hook_event_name;
  const response = event.tool_response;
  let ok = false;
  if (phase === "PostToolUse" && !event.tool_input.run_in_background) {
    if (kind === "review") ok = !event.tool_input.isolation && approved(response);
    else if (typeof response?.stdout === "string" && !response.backgroundTaskId &&
             !response.interrupted && !response.exitCode && !response.exitCodeInterpretation) {
      ok = kind === "verify" || correctSum(event.tool_input.command, response.stdout);
    }
  }
  appendFileSync(log, JSON.stringify({ id: event.tool_use_id, kind, phase, candidate, ok }) + "\n");
}

export function finalDelivery(log, root) {
  if (!existsSync(log)) return false;
  let final, events;
  try {
    final = deliveryId(root);
    events = readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
  } catch { return false; }
  const starts = new Map();
  const pending = new Set();
  const passed = new Set();
  const next = { verify: "surface", surface: "review" };
  for (const { id, kind, phase, candidate, ok } of events) {
    if (phase !== "PreToolUse") pending.delete(id);
    if (candidate !== final) continue;
    if (phase === "PreToolUse") {
      const ready = kind === "verify" || (kind === "surface" ? passed.has("verify") : passed.has("surface"));
      starts.set(id, ready);
      pending.add(id);
    } else {
      if (!ok) {
        for (let stage = kind; stage; stage = next[stage]) passed.delete(stage);
        starts.clear();
      } else if (starts.get(id)) {
        passed.add(kind);
      }
      starts.delete(id);
    }
  }
  return pending.size === 0 && passed.has("review");
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(script)) {
  recordDelivery(JSON.parse(readFileSync(0, "utf8")), process.argv[2], process.argv[3]);
}
