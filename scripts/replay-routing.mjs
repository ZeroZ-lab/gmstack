// Replay Codex exec --json traces produced with the one-cat-per-file routing protocol.
// The original case directories must still exist for absolute lookup paths.
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { scoreRouting } from "./routing-score.mjs";

const { cases } = JSON.parse(readFileSync(new URL("../evals/routing.json", import.meta.url), "utf8"));
const { values, positionals } = parseArgs({ allowPositionals: true, options: { only: { type: "string" } } });
const ids = values.only?.split(",");
if (positionals.length !== 1 || ids?.some(id => !cases.some(c => c.id === id))) {
  console.error("usage: replay-routing.mjs <session-directory> [--only id,id] (use known case IDs)");
  process.exit(2);
}
const dir = realpathSync(positionals[0]);
for (const c of cases.filter(c => !ids || ids.includes(c.id))) {
  const events = readFileSync(join(dir, c.id + ".jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  const prompt = readFileSync(join(dir, c.id + ".prompt"), "utf8");
  if (!prompt.trimEnd().endsWith("Request: " + c.prompt) || events.at(-1)?.type !== "turn.completed")
    throw Error("missing completion or mismatched request: " + c.id);
  const trace = [];
  const add = (type, block) => trace.push(JSON.stringify({ type, message: { content: [block] } }));
  for (const { type, item } of events) {
    if (type === "item.completed" && item?.type === "agent_message")
      add("assistant", { type: "text", text: item.text });
    if (item?.type !== "command_execution") continue;
    if (type === "item.started") {
      const command = item.command.replace(/^\/bin\/\w+ -lc '([^']*)'$/s, "$1");
      const file = /^cat\s+([\w.\/-]+)$/.exec(command)?.[1];
      add("assistant", { type: "tool_use", id: item.id, name: file ? "Read" : "Bash",
        input: file ? { file_path: file } : { command } });
    } else if (type === "item.completed") {
      add("user", { type: "tool_result", tool_use_id: item.id, is_error: item.exit_code !== 0, content: item.aggregated_output });
    }
  }
  const result = scoreRouting(trace.join("\n"), join(dir, c.id), c.expect);
  if (!result.pass) process.exitCode = 1;
  console.log(JSON.stringify({ id: c.id, ...result }));
}
