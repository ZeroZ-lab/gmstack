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
