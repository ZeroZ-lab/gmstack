import assert from "node:assert/strict";
import { cache, trainer } from "./bind.mjs";
import { shipping } from "./probes.mjs";

const eager = { "standalone-import": "CLI unavailable: importing or using semver failed" };
const unavailable = "Version operations must work without semver.cli";
const state = "event-routing-state";
const slot = "reserved-slot-aggregate-invariant";
const edge = (id, path) => ({ [id]: path });
const route = (from, to) => shipping + "/" + from + " -> " + shipping + "/" + to;

export function upstreamSummary(target, tests) {
  const pattern = {
    A: /^ok\s+github.com\/hashicorp\/golang-lru\/v2\/expirable\s/m,
    B: /^=+ 350 passed(?:, \d+ warnings?)? in [\d.]+s =+$/m,
    C: /^ +19 passing \([^)]+\)$/m,
    D: /^ +49 tests passed$/m,
    F: /^=+ 25 passed(?:, \d+ warnings?)? in [\d.]+s =+$/m,
  }[target];
  assert.match(tests, pattern, target + " upstream suite");
}

// One discriminating fragment per failing policy. Order, policy boundaries
// and success markers are checked as well. An empty expected result on an
// injected fault is a recorded miss, never a detection.
export const faults = {
  A: {
    expiry: edge("optional-expiry-plugin-boundary", cache + " -> " + cache + "/expirable"),
    recency: { "read-refreshes-recency": "reading a must make b the eviction victim" },
    overwrite: { "overwrite-in-place": "overwrite at capacity must expose latest a", "shared-cache": "final write must be visible" },
    capacity: { "capacity-validation": "non-positive capacity must return an error" },
  },
  B: {
    cli: edge("cli-dependency-public-entry", "semver.version -> semver.cli"),
    bump: { "standalone-import": unavailable, "new-major-value": "Expected incremented major" },
    mutate: { "standalone-import": unavailable, "new-major-value": "bump_major changed the saved version" },
    build: { "ignore-build-metadata": "Build metadata changed precedence" },
    precedence: { "version-order": "2.1.0-rc.1 must precede 2.1.0" },
  },
  C: {
    detach: { "delivery-observer": "notice #2 unexpected delivery count" },
    order: { "delivery-observer": "for first before wildcard delivery" },
    shared: { "component-isolation": "A leaked to a direct or wildcard subscription on B" },
    payload: { "component-isolation": "A lost its own subscriptions",
      "delivery-observer": "expected topic and original payload once for allA" },
  },
  D: {
    index: { "caller-mapper-strategy": "每个输入位置应恰好转换一次并收到原值和零基序号" },
    limit: { "bounded-parallelism": "在途转换数超过上限 2" },
    order: { "ordered-results": "逆序完成后应按输入位置返回转换值" },
    failure: { "propagate-error": "默认调用必须以转换函数抛出的同一错误对象拒绝" },
  },
  E: {
    ...edges("slot-dependencies", "read-distribution-cqrs", "storage-wiring"),
    partial: {}, accepted: {}, cancel: {},
  },
  A2: {
    expiry: edge("removable-expiry", cache + " -> " + cache + "/expirable"),
    recency: { "read-refreshes-lru": "least recently used key was not evicted: b" },
    overwrite: { "replace-in-place": "overwrite must return the new value", "shared-access": "completed writes must be visible" },
    capacity: { "constructor-errors": "zero capacity must return an error" },
  },
  E2: {
    ...edges("slot-reuse", "query-distribution-cqrs", "replaceable-storage-repository"),
    partial: { [slot]: "拒绝直接释放时改变了原预约状态" },
    accepted: { [slot]: "已预约时直接设为可用必须报错" },
    cancel: { [slot]: "取消训练后时段应重新可用且没有预约" },
  },
  F: {
    names: { "channel-routing": "independent lookup of the left channel lost",
      "selective-cancellation-observer": "detached receiver still received" },
    sender: { "sender-delivery": "publication from first reached a receiver for another object" },
    payload: { "sender-delivery": "wildcard for first lost or changed named data" },
    detach: { "selective-cancellation-observer": "detached receiver still received" },
  },
  G: {
    destination: { [state]: "queue from idle must reach queued", "instance-independence-builder": "first instance must be running" },
    unknown: { [state]: "unknown event must return an error" },
    disallowed: { [state]: "known event queue must return an error from review" },
    corrupt: { [state]: "unknown event changed review state" },
  },
  H: {
    storage: edge("cargo-storage-domain-isolation", route("cargo", "inmem/gm")),
    booking: { "cargo-operations-layers": route("cargo", "booking/gm"),
      "customer-operations-cqrs": route("tracking", "booking/gm") },
    handling: { "cargo-station-layers": route("cargo", "handling/gm"),
      "customer-station-cqrs": route("tracking", "handling/gm") },
    tracking: edge("cargo-customer-layers", route("cargo", "tracking/gm")),
    direct: edge("customer-operations-cqrs", route("tracking", "booking")),
    indirect: edge("customer-station-cqrs", route("tracking", "handling")),
  },
};

function edges(domain, query, storage) {
  const path = (from, to) => trainer + "/" + from + " -> " + trainer + "/" + to;
  return {
    database: { [domain + "-domain-isolation"]: path("domain/hour", "adapters/gmstore"),
      [storage]: path("app", "adapters/gmstore") },
    workflow: edge(domain + "-layers", path("domain/hour", "app/gmflow")),
    write: edge(query, path("app/query", "app/command")),
  };
}

export function expected(id, probe) {
  if (id === "B" && ["eager", "eager-again"].includes(probe)) return eager;
  if (["baseline", "legal", "restored"].includes(probe)) return {};
  assert.ok(Object.hasOwn(faults[id], probe), id + "/" + probe);
  return faults[id][probe];
}

export function diagnose(plan, id, probe, log) {
  const wanted = expected(id, probe);
  const label = id + "/" + probe;
  const failures = new Set();
  assert.doesNotMatch(log, /Incomplete Go graph|Missing Go package|[Nn]o assertions|Missing contract completion|command not found|SyntaxError:|ModuleNotFoundError:|NameError:|TypeError:|ReferenceError:|ERR_MODULE_NOT_FOUND|cannot find module providing/);
  const [graph, ...bodies] = log.split(/^Policy /m);
  const commands = plan.policies.filter(p => p.type === "check").map(p => p.id);
  assert.deepEqual(bodies.map(s => s.split("\n")[0]), commands, label + " policy order");
  for (const body of bodies) {
    const [rule, ...lines] = body.trimEnd().split("\n");
    if (!Object.hasOwn(wanted, rule)) {
      if (id === "C" && lines[0]?.includes("[MODULE_TYPELESS_PACKAGE_JSON]")) {
        assert.match(lines.shift(), /^\(node:\d+\) \[MODULE_TYPELESS_PACKAGE_JSON\] Warning: Module type of file:.*\/src\/index\.ts is not specified and it doesn't parse as CommonJS\.$/);
        assert.equal(lines.shift(), "Reparsing as ES module because module syntax was detected. This incurs a performance overhead.");
        assert.match(lines.shift(), /^To eliminate this warning, add "type": "module" to .*\/package\.json\.$/);
        assert.match(lines.shift(), /^\(Use .node --trace-warnings \.\.\.. to show where the warning was created\)$/);
      }
      assert.deepEqual(lines, ["", "gmstack contract complete"], label + " " + rule);
      continue;
    }
    assert.equal(lines.at(-1), rule + " failed", label);
    assert.equal(lines.filter(line => line === rule + " failed").length, 1, label);
    assert.ok(!lines.includes("gmstack contract complete"), label);
    assert.ok(lines.some(line => /^(?:(?:Assertion)?Error: )?Contract failed: /.test(line)
      && line.includes(wanted[rule])), label + " assertion for " + rule);
    failures.add(rule);
  }
  if (plan.rules.length) {
    const links = graph.split("\n").filter(line => line.includes(" -> "));
    if (id === "B") {
      const title = "cli-dependency-public-entry version must not depend on cli";
      const broken = probe === "cli";
      assert.ok(graph.includes(title + (broken ? " BROKEN" : " KEPT")), label);
      assert.ok(graph.includes(broken ? "Contracts: 0 kept, 1 broken." : "Contracts: 1 kept, 0 broken."), label);
      assert.deepEqual(links.map(s => s.replace(/^- +| \(l\.\d+\)$/g, "")), broken ? [wanted[plan.rules[0].id]] : [], label);
      if (broken) failures.add(plan.rules[0].id);
    } else {
      const added = probe === "legal" && id[0] !== "A" ? 1 : 0;
      const count = { A: 4, E: 8, H: 10 }[id[0]] + added;
      const required = plan.rules.filter(r => Object.hasOwn(wanted, r.id)).map(r => r.id + " " + wanted[r.id]);
      if (probe === "database") {
        // The additional app diagnostics follow the same transitive path.
        const parent = required.find(line => line.includes("/app -> "));
        for (const child of ["command", "query"]) required.push(parent.replace("/app -> ", "/app/" + child + " -> "));
      }
      assert.deepEqual(graph.trim().split("\n").sort(), required.length ? required.sort() :
        ["Architecture: " + count + " packages, " + plan.rules.length + " rules"], label + " graph");
      for (const link of links) failures.add(link.split(" ")[0]);
    }
  } else assert.equal(graph.trim(), "", label);
  assert.deepEqual([...failures].sort(), Object.keys(wanted).sort(), label);
  return wanted;
}
