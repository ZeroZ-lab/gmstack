// Stateless hints for instructions already visible in this conversation.
// Consume only a leading prefix, keeping positional paths and workflow names intact.
import { createHash } from "node:crypto";

export function contextBlocks(args) {
  const seen = new Set();
  let enabled = false;
  while (["--context-ids", "--seen-context"].includes(args[0])) {
    enabled = true;
    if (args.shift() === "--seen-context") {
      const id = args.shift();
      if (!/^[0-9a-f]{32}$/.test(id ?? "")) throw Error("--seen-context requires a 32-character context ID");
      seen.add(id);
    }
  }
  return text => {
    if (!enabled) return text;
    const id = createHash("sha256").update(text).digest("hex").slice(0, 32);
    const heading = text.match(/^#+ (.+)$/m)?.[1] ?? "instructions";
    return seen.has(id) ? heading + " = seen #" + id : text + "\n\nContext #" + id;
  };
}
