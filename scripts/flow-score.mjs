import { isReviewCall, reviewVerdict } from "./eval-delivery.mjs";

export function evidence(out) {
  const ev = { skills: [], reads: [], writes: [], bash: [], agents: 0, reviews: 0, tools: [] };
  const pending = new Map();
  for (const line of out.split("\n")) {
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (!Array.isArray(msg?.message?.content)) continue;
    const parent = msg.parent_tool_use_id ?? null;
    for (const event of msg.message.content) {
      if (event.type === "tool_use" && event.id) {
        pending.set(event.id, { call: event, parent });
        continue;
      }
      if (event.type !== "tool_result") continue;
      const request = pending.get(event.tool_use_id);
      if (!request || request.parent !== parent) continue;
      pending.delete(event.tool_use_id);
      if (event.is_error) continue;
      const block = request.call;
      const input = block.input ?? {};
      if (input.run_in_background) continue;
      ev.tools.push(block.name);
      if (block.name === "Skill" && typeof input.skill === "string") ev.skills.push(input.skill.replace(/^gmstack:/, ""));
      if (block.name === "Read" && typeof input.file_path === "string") {
        ev.reads.push(input.file_path);
        const m = input.file_path.match(/skills\/([a-z-]+)\/SKILL\.md$/);
        if (m) ev.skills.push(m[1]);
      }
      if (["Write", "Edit", "NotebookEdit"].includes(block.name) && typeof (input.file_path ?? input.notebook_path) === "string") ev.writes.push(input.file_path ?? input.notebook_path);
      if (block.name === "Bash" && typeof input.command === "string") ev.bash.push(input.command);
      if (block.name === "Agent" || block.name === "Task") ev.agents++;
      if (!request.parent && isReviewCall(block.name, input) && reviewVerdict(event.content)) ev.reviews++;
    }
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
