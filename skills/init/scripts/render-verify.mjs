#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { render } from "./verify-template.mjs";

try {
  process.stdout.write(render(JSON.parse(readFileSync(0, "utf8"))));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
