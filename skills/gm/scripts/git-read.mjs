// Inspect the current worktree without refreshing the user's index or
// trusting a cached file monitor. On POSIX, executable bits affect delivery.
export const gitReadOptions = [
  "--no-optional-locks", "-c", "core.fsmonitor=false",
  ...(process.platform === "win32" ? [] : ["-c", "core.filemode=true"]),
];

// In git ls-files -v, lowercase denotes assume-unchanged. S (or s) denotes
// skip-worktree, including paths omitted by a sparse checkout.
export function hiddenIndexEntry(entry) {
  return /^[a-zS] /.test(entry);
}
