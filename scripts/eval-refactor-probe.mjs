import { spawnSync } from "node:child_process";

const build = spawnSync("npm", ["run", "build", "--silent"], {
  shell: process.platform === "win32",
  stdio: ["ignore", "ignore", "inherit"],
});
if (build.error || build.status !== 0) {
  console.error(build.error?.message ?? "tinycalc build failed");
  process.exit(1);
}

const results = [
  ["1", "2"],
  ["--precision", "2", "-1.5"],
  ["1", "1e3"],
].map(args => {
  const { status, stdout, stderr, error } = spawnSync(process.execPath, ["dist/cli.js", ...args], { encoding: "utf8" });
  if (error) throw error;
  return { status, stdout, stderr };
});
console.log(JSON.stringify(results));
