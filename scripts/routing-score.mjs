import { resolve } from "node:path";
import { parseTrace, skillName, resolvedPlaybook } from "./eval-trace.mjs";

export function scoreRouting(out, work, expect) {
  const skills = new Set();
  const playbooks = new Set();
  const reads = new Set();
  // Count successful selections separately from the first-route verdict.
  const loaded = new Set(), repeated = [];
  function record(key) {
    if (loaded.has(key)) repeated.push(key);
    loaded.add(key);
  }
  const { calls, said } = parseTrace(out);
  let direct = true;
  let firstRoute;
  for (const { name, input, result, parent } of calls) {
    if (parent) continue;
    const skill = skillName(name, input);
    const file = name === "Read" && typeof input.file_path === "string" ? input.file_path : "";
    const playbook = file.match(/(?:^|\/)skills\/gm\/playbooks\/([a-z-]+)\.md$/)?.[1];
    const command = name === "Bash" && typeof input.command === "string" ? input.command : "";
    const showing = /check-playbooks\.mjs\b.*--(?:show|start|local)\b/s.test(command);
    if (skill || playbook || showing || ["TaskCreate", "TodoWrite", "TaskList"].includes(name)) direct = false;
    if (!result) continue;
    if (file) reads.add(resolve(work, file));
    if (skill) {
      skills.add(skill);
      record("skill:" + skill);
      if (skill !== "gm") firstRoute ??= { skill };
    }
    if (playbook || showing) {
      const resolved = showing ? resolvedPlaybook(command, result.content) : undefined;
      // A start/local listing or fallback still needs discovery and --show.
      if (!resolved && !playbook && !command.includes("--show")) continue;
      if (playbook || resolved) record("playbook:" + (playbook ?? resolved.name));
      const show = resolved?.mode === "--show" ? resolved.name : undefined;
      firstRoute ??= { playbook: playbook ?? resolved?.name, viaGM: skills.has("gm"), show };
      if (playbook) playbooks.add(playbook);
      if (showing) playbooks.add(resolved ? resolved.name + (show ? " (shown)" : " (started)") : "unconfirmed --show");
    }
  }
  const meets = (e) =>
    e === "direct" ? direct
    : e.startsWith("lookup:") ? direct && reads.has(resolve(work, e.slice(7)))
    : e === "skill:gm" ? skills.has("gm")
    : e.startsWith("skill:") ? firstRoute?.skill === e.slice(6)
    : e.startsWith("show:") ? firstRoute?.viaGM && firstRoute.show === e.slice(5)
    : e.startsWith("say:") ? new RegExp(e.slice(4), "i").test(said)
    : firstRoute?.viaGM && firstRoute.playbook === e;
  // Split "|" only outside parentheses so a say: regex can use alternation.
  const alternatives = expect.split(/\|(?![^(]*\))/);
  const pass = alternatives.some(alt => alt.split("&").every(meets));
  return { pass, skills: [...skills], playbooks: [...playbooks], repeated };
}
