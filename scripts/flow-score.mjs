import { parseTrace, skillName } from "./eval-trace.mjs";
import { isReviewCall, reviewVerdict } from "./eval-delivery.mjs";

export function evidence(out) {
  const ev = { skills: [], reads: [], writes: [], bash: [], agents: 0, reviews: 0, tools: [] };
  for (const { name, input, parent, result } of parseTrace(out).calls) {
    if (!result) continue;
    ev.tools.push(name);
    const skill = skillName(name, input);
    if (skill) ev.skills.push(skill);
    if (name === "Read" && typeof input.file_path === "string") ev.reads.push(input.file_path);
    if (["Write", "Edit", "NotebookEdit"].includes(name) && typeof (input.file_path ?? input.notebook_path) === "string") ev.writes.push(input.file_path ?? input.notebook_path);
    if (name === "Bash" && typeof input.command === "string") ev.bash.push(input.command);
    if (name === "Agent" || name === "Task") ev.agents++;
    if (!parent && isReviewCall(name, input) && reviewVerdict(result.content)) ev.reviews++;
  }
  return ev;
}

// How many times a marker was seen. "!<marker>" inverts it: 1 when the marker was never seen.
function count(m, ev, changed) {
  if (m.startsWith("!")) return count(m.slice(1), ev, changed) ? 0 : 1;
  if (m === "final-delivery") return Number(ev.finalDelivery);
  if (m === "agent") return ev.agents;
  if (m === "review-verdict") return ev.reviews;
  const [kind, ...rest] = m.split(":");
  const arg = rest.join(":");
  if (kind === "skill") return ev.skills.filter((s) => s === arg).length;
  if (kind === "tool") return ev.tools.filter((t) => t === arg).length;
  const re = new RegExp(arg);
  if (kind === "read") return ev.reads.filter((p) => re.test(p)).length;
  if (kind === "wrote") return ev.writes.filter((p) => re.test(p)).length;
  if (kind === "bash") return ev.bash.filter((c) => re.test(c)).length;
  if (kind === "changed") return [...changed].filter((f) => re.test(f)).length;
  throw new Error(`unknown marker "${m}"`);
}
// A step passes when any of its markers was seen at least `min` times (default 1).
export const stepPasses = (s, ev, changed) => s.any.some((m) => count(m, ev, changed) >= (s.min ?? 1));
