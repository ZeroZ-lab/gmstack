import { parseTrace, skillName, resolvedPlaybook } from "./eval-trace.mjs";
import { isReviewCall, reviewVerdict } from "./eval-delivery.mjs";

// The plan-then-build fixture uses foreground Write/Edit calls. This only
// establishes the order of observable events. Review the plan text separately.
function planBeforeSource(calls) {
  let routed, loaded, saved;
  for (const { name, input, result, parent, started, ended } of calls) {
    if (!result) continue;
    const skill = !parent && skillName(name, input);
    if (skill === "gm") routed ??= ended;
    if (skill === "plan") {
      if (!routed || routed >= started) return;
      loaded ??= ended;
    }
    if (name !== "Write" && name !== "Edit") continue;
    const file = input.file_path;
    if (typeof file !== "string") continue;
    if (/(?:^|\/)(?:src|tests?)\/.*\.ts$/.test(file)) {
      return saved && saved.ended < started ? saved.path : undefined;
    }
    const path = file.match(/(?:^|\/)(\.gmstack\/plans\/[^/]+\.md)$/)?.[1];
    const text = input.content ?? input.new_string;
    if (path && !parent && loaded < started && typeof text === "string" && text.trim()) {
      saved ??= { path, ended };
    }
  }
}

// Narrow trace diagnostic for tinycalc. Never infer TDD from reading the skill.
// Only foreground, non-overlapping edits and test commands are attributable.
function observedCycle(calls) {
  let spec, red, implementation;
  for (const call of calls) {
    const { parent, name, input, started, ended, result, failure } = call;
    if (parent || !ended) continue;
    if (result && ["Write", "Edit"].includes(name)) {
      const file = input.file_path ?? "";
      if (/\.test\.ts$/.test(file)) {
        if (implementation) return false;
        spec = ended;
        red = undefined;
      } else if (/(?:^|\/)src\/.*\.ts$/.test(file)) {
        if (!red || started <= red.ended) return false;
        implementation = ended;
      }
      continue;
    }
    if (name !== "Bash" || !spec || started <= spec) continue;
    const cmd = input.command?.trim();
    if (!/^(?:npm (?:run )?test|node --test|(?:npx )?vitest run)(?: [\w./=-]+)*$/.test(cmd)) continue;
    const content = (failure ?? result).content;
    const text = Array.isArray(content) ? content.map(b => b.text).join("\n") : String(content);
    if (failure && !implementation && /AssertionError|ERR_ASSERTION|Expected:|Expected values/.test(text)) {
      red = { cmd, ended };
    } else if (result && implementation && started > implementation && red.cmd === cmd &&
        /\b[1-9]\d* passed\b|# pass [1-9]\d*\b|ℹ pass [1-9]\d*\b/.test(text)) return true;
  }
  return false;
}

export function evidence(out) {
  const ev = { playbooks: [], shown: [], skills: [], reads: [], writes: [], bash: [], agents: 0, reviews: 0, tools: [] };
  const { calls, said } = parseTrace(out);
  ev.said = said;
  ev.planBeforeSource = planBeforeSource(calls);
  ev.redGreen = observedCycle(calls);
  for (const { name, input, parent, result } of calls) {
    if (!result) continue;
    ev.tools.push(name);
    const skill = skillName(name, input);
    if (skill) ev.skills.push(skill);
    if (name === "Read" && typeof input.file_path === "string") ev.reads.push(input.file_path);
    if (["Write", "Edit", "NotebookEdit"].includes(name) && typeof (input.file_path ?? input.notebook_path) === "string") ev.writes.push(input.file_path ?? input.notebook_path);
    if (name === "Bash" && typeof input.command === "string") {
      ev.bash.push(input.command);
      const book = !parent && resolvedPlaybook(input.command, result.content);
      if (book) {
        ev.playbooks.push(book.name);
        if (book.mode === "--show") ev.shown.push(book.name);
      }
    }
    if (name === "Agent" || name === "Task") ev.agents++;
    if (!parent && isReviewCall(name, input) && reviewVerdict(result.content)) ev.reviews++;
  }
  return ev;
}

// How many times a marker was seen. "!<marker>" inverts it: 1 when the marker was never seen.
function count(m, ev, changed) {
  if (m.startsWith("!")) return count(m.slice(1), ev, changed) ? 0 : 1;
  if (m === "final-delivery") return Number(ev.finalDelivery);
  if (m === "plan-before-source") return Number(Boolean(ev.planBeforeSource && changed?.has(ev.planBeforeSource)));
  if (m === "agent") return ev.agents;
  if (m === "review-verdict") return ev.reviews;
  const [kind, ...rest] = m.split(":");
  const arg = rest.join(":");
  if (kind === "playbook" || kind === "show") return (kind === "show" ? ev.shown : ev.playbooks).filter(p => p === arg).length;
  if (kind === "skill") return ev.skills.filter((s) => s === arg).length;
  if (kind === "tool") return ev.tools.filter((t) => t === arg).length;
  const re = new RegExp(arg);
  if (kind === "said") return Number(re.test(ev.said));
  if (kind === "read") return ev.reads.filter((p) => re.test(p)).length;
  if (kind === "wrote") return ev.writes.filter((p) => re.test(p)).length;
  if (kind === "bash") return ev.bash.filter((c) => re.test(c)).length;
  if (kind === "changed") return [...changed].filter((f) => re.test(f)).length;
  throw new Error(`unknown marker "${m}"`);
}
// A step passes when any of its markers was seen at least `min` times (default 1).
export const stepPasses = (s, ev, changed) => s.any.some(m => {
  if (changed == null && /^!?changed:/.test(m)) return false;
  return count(m, ev, changed) >= (s.min ?? 1);
});
