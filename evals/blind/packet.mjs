import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const requests = JSON.parse(read("requests.json"));
const holdout = { ...JSON.parse(read("holdout.json")), ...JSON.parse(read("service.json")) };

export function packet(id) {
  const followup = ["A2", "E2"].includes(id);
  const fresh = Object.hasOwn(holdout, id);
  if (!(followup || fresh || Object.hasOwn(requests, id))) throw new Error("Unknown anonymous request");
  const reference = path => read("../../skills/init/references/" + path);
  const parts = [
    "下面是项目创建之前唯一的需求和技术栈。请用随附的 gmstack 建项指南，自主分析，设计适用的架构规则和工程流水线。输出一份可直接输入 blueprint.mjs --design 的 JSON 对象。可逆的选择先自行决定并写入假设。不要输出解释或 Markdown。",
    fresh ? holdout[id] : requests[id[0]],
    reference("design.md"),
    reference("library.json"),
    reference("blueprint.md"),
  ];
  if (fresh || followup) {
    parts.push(read("../../skills/init/SKILL.md").match(/^Before turning an assumption.*$/m)[0] + "\n");
  }
  if (fresh) parts.push(reference("bindings.md"));
  return parts.join("\n\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(packet(process.argv[2]));
}
