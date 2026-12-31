// Stateless hints for instructions already visible in this conversation.
// Consume only a leading prefix, keeping positional paths and workflow names intact.
import { createHash } from "node:crypto";

export function contextBlocks(args, { omitSeenWithSource = false } = {}) {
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
  // After the prefix, only the feature helper can have source selectors.
  const omitSeen = omitSeenWithSource && args.length > 0;
  return text => {
    if (!enabled) return text;
    const id = createHash("sha256").update(text).digest("hex").slice(0, 32);
    if (!seen.has(id)) return text + "\n\nContext #" + id;
    if (omitSeen) return "";
    const heading = text.match(/^#+ (.+)$/m)?.[1] ?? "instructions";
    return heading + " = seen #" + id;
  };
}
