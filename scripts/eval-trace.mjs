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

// Score only the documented standalone command, never a shell pipeline or echoed example.
export function resolvedPlaybook(command, content) {
  if (/[;&|<>()\n`]/.test(command)) return;
  const args = command.trim().match(/"[^"]*"|'[^']*'|[^\s"']+/g)?.map(arg => arg.replace(/^(["'])(.*)\1$/, "$2"));
  if (!args || !/(?:^|\/)node$/.test(args[0]) || !/(?:^|\/)check-playbooks\.mjs$/.test(args[1])) return;
  const root = args.indexOf("--root");
  if (args.length === 6 && (root === 2 || root === 4)) args.splice(root, 2);
  const name = args[3];
  if (args.length !== 4 || !["--show", "--start", "--local"].includes(args[2]) || !/^[a-z0-9-]+$/.test(name)) return;
  if (args[2] === "--local" && root >= 0) return;
  const text = Array.isArray(content) ? content.map(b => b.text).join("\n") : content;
  if (typeof text !== "string") return;
  const header = text.split("\n").find(line => !line.startsWith("note: ") && line.trim());
  if (header === `# Playbook: ${name}` || (args[2] === "--show" && (header === `<!-- .gmstack/playbooks/${name}.md -->` ||
      header === `<!-- .gm/playbooks/${name}.md -->` ||
      header === `<!-- ~/.config/gmstack/playbooks/${name}.md -->`))) return { name, mode: args[2] };
}
