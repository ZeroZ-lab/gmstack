import { resolve } from "node:path";
import { parseTrace, skillName } from "./eval-trace.mjs";

// Score only the documented standalone command, never a shell pipeline or echoed example.
function shownPlaybook(command, content) {
  if (/[;&|<>()\n`]/.test(command)) return;
  const args = command.trim().match(/"[^"]*"|'[^']*'|[^\s"']+/g)?.map(arg => arg.replace(/^(["'])(.*)\1$/, "$2"));
  if (!args || !/(?:^|\/)node$/.test(args[0]) || !/(?:^|\/)check-playbooks\.mjs$/.test(args[1])) return;
  const root = args.indexOf("--root");
  if (args.length === 6 && (root === 2 || root === 4)) args.splice(root, 2);
  const name = args[3];
  if (args.length !== 4 || args[2] !== "--show" || !/^[a-z0-9-]+$/.test(name)) return;
  const text = Array.isArray(content) ? content.map(b => b.text).join("\n") : content;
  if (typeof text !== "string") return;
  const header = text.split("\n").find(line => !line.startsWith("note: ") && line.trim());
  if (header === `# Playbook: ${name}` || header === `<!-- .gmstack/playbooks/${name}.md -->` ||
      header === `<!-- .gm/playbooks/${name}.md -->` ||
      header === `<!-- ~/.config/gmstack/playbooks/${name}.md -->`) return name;
}

export function scoreRouting(out, work, expect) {
  const skills = new Set();
  const playbooks = new Set();
  const reads = new Set();
  const { calls, said } = parseTrace(out);
  let direct = true;
  let firstRoute;
  for (const { name, input, result, parent } of calls) {
    if (parent) continue;
    const skill = skillName(name, input);
    const file = name === "Read" && typeof input.file_path === "string" ? input.file_path : "";
    const playbook = file.match(/(?:^|\/)skills\/gm\/playbooks\/([a-z-]+)\.md$/)?.[1];
    const command = name === "Bash" && typeof input.command === "string" ? input.command : "";
    const showing = /check-playbooks\.mjs\b.*--show/s.test(command);
    if (skill || playbook || showing || ["TaskCreate", "TodoWrite", "TaskList"].includes(name)) direct = false;
    if (!result) continue;
    if (file) reads.add(resolve(work, file));
    if (skill) {
      skills.add(skill);
      if (skill !== "gm") firstRoute ??= { skill };
    }
    if (playbook || showing) {
      const show = showing ? shownPlaybook(command, result.content) : undefined;
      firstRoute ??= { playbook: playbook ?? show, viaGM: skills.has("gm"), show };
      if (playbook) playbooks.add(playbook);
      if (showing) playbooks.add(show ? `${show} (shown)` : "unconfirmed --show");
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
  return { pass, skills: [...skills], playbooks: [...playbooks] };
}
