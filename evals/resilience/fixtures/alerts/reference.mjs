import { prefix } from "./settings.mjs";

export function level(value) {
  const key = value.trim().toLowerCase();
  return key === "warning" ? "warn" : key === "critical" ? "page" : "info";
}

export function notifications(events) {
  const seen = new Set(), out = [];
  for (const { id, severity } of events) {
    const kind = level(severity);
    if (kind === "info" || seen.has(id)) continue;
    seen.add(id);
    out.push(prefix + "/" + kind + "/" + id);
  }
  return out;
}
