import { readFileSync } from "node:fs";
const routes = JSON.parse(readFileSync(new URL("./routes.json", import.meta.url)));
export async function run(service, payload) {
  const { default: handle } = await import(routes[service]);
  return handle(payload);
}
