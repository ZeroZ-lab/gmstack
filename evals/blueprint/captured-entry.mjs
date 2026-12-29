import { verificationScript } from "../../skills/init/scripts/project.mjs";

// Restore the logging preamble and scanner from the time of capture for
// digest comparison only. These historical scripts are never executed.
const logging = [
  "mkdir -p .gmstack/reports || exit 1",
  "ts=$(date -u +%Y%m%dT%H%M%SZ)",
  'log=".gmstack/reports/verify-$ts-$$.log"',
  '(set -C; : >"$log") || exit 1',
  "",
].join("\n");

export function capturedEntry(project, commands) {
  return verificationScript(project, commands)
    .replace("\nunset CDPATH\n", "\n")
    .replace(/^reports=\.gmstack\/reports\n[\s\S]*?(?=^summary="")/m, () => logging);
}
