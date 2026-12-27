// Post-reveal bindings. Keep changes to the model's predictions reviewable.
// The original documents are read again on each call and are never modified.
import assert from "node:assert/strict";
import { submission } from "./projects.mjs";

export const cache = "github.com/hashicorp/golang-lru/v2";
export const trainer = "github.com/ThreeDotsLabs/wild-workouts-go-ddd-example/internal/trainer";

function cacheAPI(code) {
  return code.replaceAll("example.com/cache", cache).replaceAll(".Put(", ".Add(")
    .replace('"sync/atomic"\n\t', "")
    .replace('"' + cache + '/ttl"', 'ttl "' + cache + '/expirable"')
    .replace(/var seconds atomic.Int64[^]*?ttl.New\[string, int\]\(2, 10\*time.Second, now\)/,
      "c, err := ttl.NewLRU[string, int](2, nil, 10*time.Second), error(nil)")
    .replace("seconds.Store(6)", "time.Sleep(6 * time.Second)")
    .replace("seconds.Store(10)", "time.Sleep(4 * time.Second)")
    .replace("seconds.Store(17)", "time.Sleep(7 * time.Second)");
}

function slotAPI(code) {
  return code.replace('"example.com/coachschedule/slots"', '"time"\n\tslots "' + trainer + '/domain/hour"')
    .replace("s := slots.NewAvailable()", [
      "f := slots.MustNewFactory(slots.FactoryConfig{MaxWeeksInTheFutureToSet: 2, MaxUtcHour: 23})",
      "s, err := f.NewAvailableHour(time.Now().UTC().Truncate(time.Hour).Add(24 * time.Hour))",
      "if err != nil { panic(err) }",
    ].join("\n\t"))
    .replace("v := s.Snapshot()", "v := s.Availability()")
    .replace("v.Status == slots.Available", "s.IsAvailable()")
    .replace("v.Status == slots.Booked", "s.HasTrainingScheduled()")
    .replace("s.Schedule, s.SetAvailable, s.Cancel", "s.ScheduleTraining, s.MakeAvailable, s.CancelTraining");
}

function bindPrograms(input, translate) {
  for (const d of input.decisions) {
    for (const c of [d.custom, ...Object.values(d.checks ?? {})]) {
      if (!c?.code) continue;
      const assertions = code => code.split("\n").filter(line => /^\s*expect\(/.test(line));
      const original = c.code;
      c.code = translate(original);
      assert.deepEqual(assertions(c.code), assertions(original).map(translate));
    }
  }
}

export function bind(id) {
  const input = submission(id);
  const named = name => input.decisions.find(d => d.name === name);
  switch (id) {
    case "A":
      named("optional-expiry").modules.plugins = "expirable";
      bindPrograms(input, cacheAPI);
      break;
    case "A2":
      named("removable-expiry").custom.to = "expirable";
      bindPrograms(input, code => code.replaceAll("example.com/cache", cache).replaceAll(".Put(", ".Add("));
      break;
    case "B":
      input.source = "src/semver";
      named("cli-dependency").modules.core = "version";
      bindPrograms(input, code => code.replaceAll("versionkit", "semver").replaceAll(".compare_precedence(", ".compare("));
      break;
    case "C":
      bindPrograms(input, code => code.replace("{ createEmitter }", "createEmitter"));
      input.tooling = { manager: "npm", scripts: ["lint", "test"] };
      // This package imports its own distribution types from its tests.
      input.commands = {
        typecheck: ["sh", "-ec", "npm run bundle && npm run typecheck"],
        build: ["npm", "run", "build"],
      };
      break;
    case "D":
      bindPrograms(input, code => code.replace("{ mapAsync } from '../../src/index.js'", "mapAsync from '../../index.js'"));
      input.source = "index.js";
      input.tooling = { manager: "npm", format: "editorconfig", lint: "xo", typecheck: "tsd", scripts: ["test"] };
      break;
    case "E":
      named("slot-dependencies").modules.domain = "domain/hour";
      named("storage-ports").modules.outboundPorts = "domain/hour";
      named("read-distribution").modules = { queries: "app/query", commands: "app/command" };
      // The actual Hour does not store a training ID. Do not fake it in a
      // shim or count an adapted test as a successful first prediction.
      for (const name of ["booking-cycle", "reject-direct-release"]) {
        const d = named(name);
        delete d.checks;
        d.manual = "Unbound. Hour exposes availability but no training ID.";
      }
      break;
    case "E2":
      named("slot-reuse").modules = { domain: "domain/hour", application: "app", adapters: "adapters" };
      named("replaceable-storage").modules.repositoryPort = "app";
      named("query-distribution").modules = { queries: "app/query", commands: "app/command" };
      bindPrograms(input, slotAPI);
      break;
    case "F":
      input.source = "src/blinker";
      input.testApi = input.testApi.replace("from notices import channel", "from blinker import signal");
      break;
    case "G":
      input.testApi = input.testApi
        .replace('import fsm "example.com/fsm"', 'import (\n"context"\n"github.com/looplab/fsm"\n)')
        .replaceAll("fsm.Transition", "fsm.EventDesc")
        .replace("Event: e.event, From: e.from, To: e.to", "Name: e.event, Src: e.from, Dst: e.to")
        .replace("fsm.New(initial, rules)", "fsm.NewFSM(initial, rules, nil)")
        .replace("state: m.State, trigger: m.Trigger",
          "state: m.Current, trigger: func(event string) error { return m.Event(context.Background(), event) }");
      break;
    case "H": {
      const paths = { operations: "booking", station: "handling", customer: "tracking",
        cargo: "cargo", ports: "cargo", storage: "inmem" };
      for (const d of input.decisions) {
        for (const [role, path] of Object.entries(d.modules ?? {})) {
          assert.ok(Object.hasOwn(paths, path));
          d.modules[role] = "shipping/" + paths[path];
        }
      }
      break;
    }
    default: throw new Error("Unknown case " + id);
  }
  return input;
}
