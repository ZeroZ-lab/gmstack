// Use the resolver's scope, shadowing and frontmatter rules for session hints.
// Full diagnostics are still reported by check-playbooks at task selection.
import { check } from "../skills/gm/scripts/check-playbooks.mjs";

const { playbooks, problems } = check(process.argv[2]);
for (const { name, bases, when, shadowed } of playbooks) {
  if (shadowed) continue;
  const kind = bases.length ? "extends " + bases.join(", ") : "standalone";
  console.log("- " + name + " (" + kind + "): " + when);
}
if (problems.length) console.log("Run check-playbooks.mjs to inspect workflow errors before selection.");
