// Only for disposable test repositories. A parent hook can export its own
// index or worktree. Personal ignore rules and templates also affect git init.
import { devNull } from "node:os";

export function isolateFixtureGit(env) {
  for (const name of Object.keys(env)) if (name.startsWith("GIT_")) delete env[name];
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_ATTR_NOSYSTEM = "1";
  env.GIT_CONFIG_GLOBAL = devNull;
  const settings = [
    ["core.excludesFile", devNull], ["core.attributesFile", devNull],
    // A detached maintenance job can outlive a temporary worktree.
    ["maintenance.auto", "false"], ["gc.auto", "0"],
  ];
  env.GIT_CONFIG_COUNT = String(settings.length);
  for (const [index, [name, value]] of settings.entries()) {
    env["GIT_CONFIG_KEY_" + index] = name;
    env["GIT_CONFIG_VALUE_" + index] = value;
  }
  return env;
}
