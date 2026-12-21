// DeepSeek Harness bundle entry for gmstack.
//
// The Claude Code plugin reads skills straight from skills/ and adds routing
// guidance through hooks/session-start.sh. DSH has neither a .claude-plugin
// marketplace nor that hook protocol, so this Host plugin provides the same
// two pieces: a skill provider for the SKILL.md files, and a per-agent context
// message built by running the existing SessionStart script at agent creation.

import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const name = "gmstack";
export const inject = ["skills"];

export const SKILLS_DIR = fileURLToPath(new URL("../skills/", import.meta.url));
const ROUTING_SCRIPT = fileURLToPath(new URL("../hooks/session-start.sh", import.meta.url));
const ROUTING_TIMEOUT_MS = 10000;
// DSH's standard bundled-skill rank. The skills are registered in the global
// layer, so a project or user skill with the same name still takes priority.
const SKILL_RANK = 600;

/**
 * Parse the YAML frontmatter and body of one gmstack SKILL.md file. gmstack
 * descriptions are single-line scalars, optionally wrapped in single or double
 * quotes. Returns undefined when the required name or description is absent.
 */
export function parseSkillFile(raw) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw);
  if (!match) return undefined;

  const fields = new Map();
  for (const line of match[1].split(/\r?\n/)) {
    const entry = /^([A-Za-z0-9_-]+):[ \t]*(.*?)[ \t]*$/u.exec(line);
    if (!entry) continue;
    let value = entry[2];
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    fields.set(entry[1], value);
  }

  const skillName = fields.get("name");
  const description = fields.get("description");
  if (!skillName || !description) return undefined;

  const whenToUse = fields.get("whenToUse");
  return {
    name: skillName,
    description,
    ...(whenToUse ? { whenToUse } : {}),
    content: raw.slice(match[0].length).trim(),
  };
}

/** Claude Code names spaced skills as gmstack:<name>; DSH names them <name>. */
export function dshText(text) {
  return text.replaceAll("gmstack:", "");
}

/**
 * Read the skills directory as DSH skill candidates. Only direct
 * <name>/SKILL.md children are read, matching gmstack's skills/ layout.
 */
export async function listSkills(skillsDir = SKILLS_DIR) {
  const entries = await readdir(skillsDir, { withFileTypes: true });
  const candidates = [];

  for (const entry of entries) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const directory = join(skillsDir, entry.name);
    let raw;
    try {
      raw = await readFile(join(directory, "SKILL.md"), "utf8");
    } catch {
      continue;
    }
    const skill = parseSkillFile(raw);
    if (!skill || skill.name !== entry.name) continue;

    candidates.push({
      name: skill.name,
      description: skill.description,
      ...(skill.whenToUse ? { whenToUse: skill.whenToUse } : {}),
      invocation: { modelInvocable: true, userInvocable: true },
      provider: "gmstack",
      source: "bundled",
      rank: SKILL_RANK,
      resourceBase: { kind: "directory", path: directory.split(sep).join("/") },
      path: join(directory, "SKILL.md"),
      locator: join(directory, "SKILL.md"),
    });
  }

  candidates.sort((left, right) => left.name.localeCompare(right.name));
  return candidates;
}

/** Build the DSH skill provider that serves the repository's skills. */
export function createSkillProvider(skillsDir = SKILLS_DIR) {
  return {
    name: "gmstack",

    async list(options) {
      options?.signal?.throwIfAborted?.();
      const candidates = await listSkills(skillsDir);
      return { candidates, complete: true };
    },

    async get(candidate, options) {
      let raw;
      try {
        raw = await readFile(candidate.locator ?? join(skillsDir, candidate.name, "SKILL.md"), {
          encoding: "utf8",
          signal: options?.signal,
        });
      } catch (error) {
        if (options?.signal?.aborted) throw error;
        return undefined;
      }

      const skill = parseSkillFile(raw);
      if (!skill || skill.name !== candidate.name) return undefined;

      const { rank: _rank, locator: _locator, ...summary } = candidate;
      return {
        ...summary,
        description: skill.description,
        ...(skill.whenToUse ? { whenToUse: skill.whenToUse } : {}),
        content: dshText(skill.content),
      };
    },
  };
}

/**
 * Run the existing Claude Code SessionStart script for a working directory.
 * Its stdout is the routing context. An absent shell, a timeout, a signal
 * abort, or any script error yields an empty string rather than blocking the
 * session. Windows has no /bin/sh, so routing is skipped there.
 */
export function routingContext(cwd, options = {}) {
  if (process.platform === "win32") return Promise.resolve("");

  const { env = process.env, timeoutMs = ROUTING_TIMEOUT_MS, signal } = options;
  if (signal?.aborted) return Promise.resolve("");

  return new Promise((resolve) => {
    execFile(
      "/bin/sh",
      [ROUTING_SCRIPT],
      {
        cwd,
        env: { ...env, CLAUDE_PROJECT_DIR: cwd },
        timeout: timeoutMs,
        maxBuffer: 512 * 1024,
        signal,
      },
      (error, stdout) => {
        if (error) {
          resolve("");
          return;
        }
        const text = stdout.trim();
        resolve(text ? dshText(text) : "");
      },
    );
  });
}

/** Create the durable user message that carries routing context to a step. */
export function createRoutingMessage(text) {
  return {
    id: randomUUID(),
    role: "user",
    content: [{ type: "text", text }],
    source: { kind: "gmstack-routing", form: "instructions" },
  };
}

/** Inject the SessionStart routing context for one new or resumed agent. */
async function announceRouting(ctx, agent, signal) {
  if (signal?.aborted) return;
  const cwd = agent.session?.header?.cwd ?? ctx.get?.("workingDirectory")?.get(agent.session);
  if (!cwd) return;

  const text = await routingContext(cwd, { signal });
  if (!text || signal?.aborted) return;
  agent.inject(createRoutingMessage(text));
}

/**
 * Cordis Host plugin entry. Registering the provider in the global layer makes
 * the skills visible to every agent preset; agent/created fires for startup,
 * resume, clear and compact, the sources gmstack's Claude Code hook matches.
 */
export function apply(ctx) {
  ctx.skills.registerProvider(() => createSkillProvider());

  ctx.on("agent/created", async ({ agent, signal }) => {
    try {
      await announceRouting(ctx, agent, signal);
    } catch (error) {
      ctx.logger?.warn?.(`gmstack: session-start routing failed: ${String(error)}`);
    }
  });
}
