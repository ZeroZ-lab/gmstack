// Only apply to untracked paths. Tracked edits always belong to the delivery.
const directories = [".gmstack/tasks/", ".gmstack/trail/", ".gmstack/reports/", ".gm/trail/", "reports/"];

export function isLocalOutput(path) {
  return directories.some(dir => path.startsWith(dir));
}
