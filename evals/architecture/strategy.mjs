import assert from "node:assert/strict";

let calls = 0;
globalThis.fetch = async () => new Response("fallback");
const { default: ky } = await import("../source/index.ts");
const result = await ky("https://example.invalid/test", {
  retry: 0,
  fetch: async request => {
    calls++;
    return new Response("selected " + new URL(request.url).pathname);
  },
}).text();
assert.equal(result, "selected /test", "selected fetch was ignored");
assert.equal(calls, 1);
console.log("selected fetch called once");
