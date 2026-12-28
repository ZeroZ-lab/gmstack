import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

export function options(suite) {
  const flow = suite === "flow";
  const string = { type: "string" };
  const { cases } = JSON.parse(readFileSync(new URL("../evals/" + suite + ".json", import.meta.url), "utf8"));
  try {
    const { values } = parseArgs({ options: {
      fixture: string, model: string, only: string, concurrency: string, "max-turns": string,
      unsandboxed: { type: "boolean" }, ...(flow && { repeat: string, "timeout-min": string }),
    } });
    function positive(key, fallback) {
      if (values[key] === undefined) return fallback;
      const n = Number(values[key]);
      if (!Number.isSafeInteger(n) || n <= 0) throw Error("--" + key + " requires a positive integer");
      return n;
    }
    const ids = values.only?.split(",");
    if (ids?.some(id => !cases.some(c => c.id === id))) throw Error("--only contains an unknown or empty case ID");
    const chosen = cases.filter(c => !ids || ids.includes(c.id));
    if (!chosen.length) throw Error("no cases selected");
    if (!values.fixture && (flow || chosen.some(c => c.fixture === "project"))) throw Error("--fixture <path> is required");
    const timeoutMs = Number(values["timeout-min"] ?? 30) * 60000;
    if (!(timeoutMs >= 1 && timeoutMs <= 2147483647)) throw Error("--timeout-min is outside the timer range");
    return {
      chosen, fixture: values.fixture && resolve(values.fixture), model: values.model ?? "sonnet",
      concurrency: positive("concurrency", flow ? 2 : 3), maxTurns: String(positive("max-turns", flow ? 150 : 10)),
      unsandboxed: values.unsandboxed ?? false, repeat: positive("repeat", 1), timeoutMs,
    };
  } catch (error) {
    console.error("eval-" + suite + ": " + error.message);
    process.exit(2);
  }
}

// Reserve an index before awaiting so results stay in suite order.
export async function runCases(selected, concurrency, runCase) {
  let next = 0;
  const results = [];
  await Promise.all(Array.from({ length: Math.min(concurrency, selected.length) }, async () => {
    while (next < selected.length) {
      const i = next++;
      const result = await runCase(selected[i]);
      results[i] = result;
      console.error(result.incomplete ? "INCOMPLETE " + result.id + ": " + result.incomplete
        : (result.pass ? "PASS " : "FAIL ") + result.id);
    }
  }));
  return results;
}

// A transcript can contain multiple turns. Only the last result establishes completion.
export function runClaude(args, cwd, { env, timeoutMs } = {}) {
  return new Promise(resolve => {
    const child = spawn("claude", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", failure;
    const timer = timeoutMs && setTimeout(() => { failure = "timeout"; child.kill("SIGTERM"); }, timeoutMs);
    child.on("error", error => { failure = error.message; });
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8");
      stream.on("data", chunk => { out += chunk; });
    }
    child.on("close", (exit, signal) => {
      clearTimeout(timer);
      let result;
      for (const line of out.split("\n")) {
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (msg?.type === "result") result = msg;
      }
      const text = String(result?.result ?? "");
      const stop = result?.subtype ?? "no result";
      const incomplete = failure || (!result ? "no result (killed or crashed)"
        : /hit your .*limit|usage limit|rate limit/i.test(text) ? text.trim().split("\n")[0]
        : result.is_error && stop !== "error_max_turns" ? (stop + ": " + text).slice(0, 160)
        : exit !== 0 ? "claude exited " + (signal ?? exit) : null);
      resolve({ out, exit, stop, incomplete });
    });
  });
}
