import {writeSync as gmstackWrite} from "node:fs";

async function runContract() {
  let count = 0;
  await check((ok, message) => {
    count++;
    if (ok !== true) {
      // A late failure invalidates an earlier receipt, even at shutdown.
      gmstackWrite(3, "!");
      gmstackWrite(2, "Error: Contract failed: " + String(message || "expectation failed") + "\n");
    }
  });
  if (!count) throw new Error("No assertions");
  gmstackWrite(3, "ok");
}

await runContract();
