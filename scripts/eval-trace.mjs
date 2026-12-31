import { createHash } from "node:crypto";

// Keep request order even when concurrent calls finish in reverse order.
// Failed attempts matter for negative controls, but cannot prove completed work.
export function parseTrace(out) {
  const pending = new Map();
  const calls = [];
  let said = "";
  let order = 0;
  for (const line of out.split("\n")) {
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (!Array.isArray(msg?.message?.content)) continue;
    const parent = msg.parent_tool_use_id ?? null;
    for (const event of msg.message.content) {
      if (event.type === "text" && msg.type === "assistant" && !parent) said += event.text + "\n";
      if (event.type === "tool_use") {
        const call = { started: ++order, name: event.name, input: event.input ?? {}, parent };
        calls.push(call);
        if (event.id) pending.set(event.id, call);
      }
      if (event.type !== "tool_result") continue;
      const call = pending.get(event.tool_use_id);
      if (!call || call.parent !== parent) continue;
      pending.delete(event.tool_use_id);
      if (!call.input.run_in_background) {
        call.ended = ++order;
        if (event.is_error) call.failure = event;
        else call.result = event;
      }
    }
  }
  return { calls, said };
}

export function skillName(name, input) {
  if (name === "Skill" && typeof input.skill === "string") return input.skill.replace(/^gmstack:/, "");
  if (name === "Read" && typeof input.file_path === "string") {
    return input.file_path.match(/(?:^|\/)skills\/([a-z-]+)\/SKILL\.md$/)?.[1];
  }
}

// Check the returned text, not the installed version of a historical workflow.
// A new workflow may reuse a delivery block. A marker alone never earns
// another read (the earlier successful read already counts).
function taggedStart(text, name, seen) {
  const sections = text.trimEnd().split(/\n\n(?=# Delivery checks\n|## Adaptive execution\n|(?:Delivery checks|Adaptive execution) = seen #)/);
  const workflow = sections[0];
  if (!workflow.startsWith("# Playbook: " + name + "\n") || !/^1\. \S/m.test(workflow)) return false;
  const delivery = workflow.includes("../references/delivery.md#shared-delivery");
  if (delivery ? sections.length < 2 || sections.length > 3 : sections.length !== 1) return false;
  const headings = ["# Playbook: " + name, "# Delivery checks", "## Adaptive execution"];
  return sections.every((section, i) => {
    const marker = section.match(/^(.+) = seen #([a-f0-9]{32})$/);
    if (marker) return i > 0 && marker[1] === headings[i].replace(/^#+ /, "") && seen.has(marker[2]);
    const tagged = section.match(/^([\s\S]+)\n\nContext #([a-f0-9]{32})$/);
    return tagged && tagged[1].startsWith(headings[i] + "\n") && !seen.has(tagged[2]) &&
      createHash("sha256").update(tagged[1]).digest("hex").slice(0, 32) === tagged[2];
  });
}

// Score only the documented standalone command, never a shell pipeline or echoed example.
export function resolvedPlaybook(command, content) {
  if (/[;&|<>()\r\n`]/.test(command)) return;
  const words = command.trim().match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
  if (words.some(w => /["']/.test(w) && !/^(?:"[^"]*"|'[^']*')$/.test(w))) return;
  const [node, script, ...args] = words.map(arg => arg.replace(/^(["'])(.*)\1$/, "$2"));
  if (!/(?:^|\/)node$/.test(node) || !/(?:^|\/)check-playbooks\.mjs$/.test(script)) return;
  let tagged = false;
  const seen = new Set();
  while (args[0] === "--context-ids" || args[0] === "--seen-context") {
    tagged = true;
    if (args.shift() === "--seen-context") {
      const id = args.shift();
      if (!/^[a-f0-9]{32}$/.test(id)) return;
      seen.add(id);
    }
  }
  const root = args.indexOf("--root");
  if (args.length === 4 && (root === 0 || root === 2) && args[root + 1] && !/^--(?:context-ids|seen-context)$/.test(args[root + 1])) {
    args.splice(root, 2);
  }
  const [mode, name] = args;
  if (args.length !== 2 || !["--show", "--start", "--local"].includes(mode) || !/^[a-z0-9-]+$/.test(name)) return;
  if ((mode === "--local" && root >= 0) || (tagged && mode !== "--start")) return;
  const text = Array.isArray(content) ? content.map(b => b?.text).join("\n") : content;
  if (typeof text !== "string") return;
  if (tagged) return taggedStart(text.replaceAll("\r\n", "\n"), name, seen) ? { name, mode } : undefined;
  const header = text.split("\n").find(line => !line.startsWith("note: ") && line.trim());
  if (header === `# Playbook: ${name}` || (mode === "--show" && (header === `<!-- .gmstack/playbooks/${name}.md -->` ||
      header === `<!-- .gm/playbooks/${name}.md -->` ||
      header === `<!-- ~/.config/gmstack/playbooks/${name}.md -->`))) return { name, mode };
}
