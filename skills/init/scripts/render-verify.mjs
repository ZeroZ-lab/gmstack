#!/usr/bin/env node
import { readJson } from "../../gm/scripts/json-input.mjs";
import { render } from "./verify-template.mjs";

try {
  process.stdout.write(render(readJson(0, "verification commands")));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
