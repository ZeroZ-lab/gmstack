import { cases as packages } from "../blueprint/cases.mjs";

// Project facts and test contracts for this experiment only.
function packageAt(id) {
  const { repo, revision, stack, source } = packages[id];
  return { repo, revision, stack, source };
}

function graph(append, ...reject) {
  return { append, reject };
}

function behavior(replace, failures) {
  return { replace, failures, reject: Object.keys(failures) };
}

function nodeProbes(id) {
  const { legal, direct, indirect, through, bypass, helper } = packages[id].probes;
  return {
    legal: graph(legal), direct: graph(direct, "public-entry"), indirect: graph(indirect, "public-entry"),
    through: graph(through), bypass: graph(bypass, "facade"), helper: graph(helper, "facade"),
  };
}

const click = packages.click.probes;
const trainer = "github.com/ThreeDotsLabs/wild-workouts-go-ddd-example/internal/trainer/";
const goImport = (pkg, target) => 'package ' + pkg + '\n\nimport _ "' + trainer + target + '"\n';
const query = "app/query/gm_probe.go";
const transition = "func (h *Hour) MakeAvailable() error {\n\tif h.HasTrainingScheduled() {\n\t\treturn ErrTrainingScheduled";
const domain = "src/allocation/domain/";
const model = domain + "model.py";
const pyImport = module => "def gm_probe():\n    import allocation." + module + "\n";
const pytest = ["env", "PYTHONPATH=src", "python", "-B", "-m", "pytest", "-q", "-p", "no:cacheprovider"];
const kyEntry = "source/core/gm-probe.ts -> source/index.ts";
const chalkEntry = "source/utilities.js -> source/index.js";
const readWrite = trainer + "app/query -> " + trainer + "app/command";
const eventHandler = "allocation.domain.events -> allocation.service_layer.handlers";

// Expected edges as reported by each analyzer. Go and dependency-cruiser show
// the endpoints of forbidden paths. Import Linter also shows intermediate hops.
export const edges = {
  cosmic: {
    direct: ["allocation.domain.model -> allocation.adapters.notifications"],
    indirect: ["allocation.domain.model -> allocation.gm_hop", "allocation.gm_hop -> allocation.adapters.notifications"],
    layers: ["allocation.domain.model -> allocation.service_layer.gm_case"],
    delivery: ["allocation.service_layer.handlers -> allocation.entrypoints.flask_app"],
    // This edge appears in all three broken contracts.
    events: [eventHandler, "allocation.service_layer.handlers -> allocation.adapters.notifications", eventHandler, eventHandler],
  },
  workouts: {
    direct: [readWrite], indirect: [readWrite],
    adapters: [trainer + "domain/hour -> " + trainer + "adapters/gmstore"],
    layers: [trainer + "domain/hour -> " + trainer + "app/gmcase"],
  },
  chalk: {
    direct: [chalkEntry], indirect: [chalkEntry],
    bypass: ["source/gm-user.js -> source/utilities.js"], helper: ["source/gm-bridge.js -> source/utilities.js"],
  },
  ky: {
    direct: [kyEntry], indirect: [kyEntry],
    bypass: ["source/gm-user.ts -> source/utils/delay.ts"], helper: ["source/gm-bridge.ts -> source/utils/delay.ts"],
  },
  click: {
    bypass: ["click.gm_user -> click._textwrap"], helper: ["click.gm_bridge -> click._textwrap"],
  },
};

export const cases = {
  cosmic: {
    repo: "cosmicpython/code", revision: "14c84797ffa77255d53cf1a02fe6aafda2b68aeb",
    stack: "python", source: "src/allocation",
    layout: ["domain/events", "adapters", "service_layer/handlers", "entrypoints"],
    detected: ["domain-isolation", "domain-events", "layers", "delivery-boundary"],
    fixtures: { "scripts/observer.py": "observer.py" },
    checks: {
      eventPublication: [...pytest, "tests/unit/test_product.py::test_outputs_allocated_event"],
      commitBoundary: [...pytest, "tests/integration/test_uow.py::test_uow_can_retrieve_a_batch_and_allocate_to_it",
        "tests/integration/test_uow.py::test_rolls_back_uncommitted_work_by_default", "tests/integration/test_uow.py::test_rolls_back_on_error"],
      subscriptionDelivery: ["env", "PYTHONPATH=src:.", "python", "-B", "scripts/observer.py"],
    },
    pass: { "event-publication": "1 passed", "unit-of-work": "3 passed", observer: "delivered to registered observers only" },
    probes: {
      legal: graph({ "src/allocation/adapters/gm_probe.py": pyImport("domain.model") }),
      direct: graph({ [model]: pyImport("adapters.notifications") }, "domain-isolation"),
      indirect: graph({ [model]: pyImport("gm_hop"), "src/allocation/gm_hop.py": pyImport("adapters.notifications") }, "domain-isolation"),
      layers: graph({ [model]: pyImport("service_layer.gm_case"), "src/allocation/service_layer/gm_case.py": "pass\n" }, "layers"),
      delivery: graph({ "src/allocation/service_layer/handlers.py": pyImport("entrypoints.flask_app") }, "delivery-boundary"),
      events: graph({ [domain + "events.py"]: pyImport("service_layer.handlers") }, "domain-events", "layers", "domain-isolation"),
      payload: behavior([model, "qty=line.qty,", "qty=line.qty + 1,"], { "event-publication": ["E qty: 11 != 10", "1 failed"] }),
      rollback: behavior(["src/allocation/service_layer/unit_of_work.py", "self.rollback()", "self.commit()"],
        { "unit-of-work": ["assert rows == []", "assert rows == []", "2 failed, 1 passed"] }),
      subscriber: behavior(["src/allocation/service_layer/messagebus.py", "self.event_handlers[type(event)]:",
        "self.event_handlers[type(event)][:1]:"], { observer: ["AssertionError: delivery did not match registered observers"] }),
    },
  },
  workouts: {
    repo: "ThreeDotsLabs/wild-workouts-go-ddd-example", revision: "8ecfcdf05b1462c4757bd2dcac9086c78e9f7791",
    stack: "go", source: ".", subdir: "internal/trainer", packages: 8,
    layout: ["domain/hour", "app/command", "app/query", "adapters", "ports"],
    detected: ["domain-isolation", "layers", "cqrs"],
    fixtures: { "domain/hour/gm_atomic_test.go": "atomic_test.go" },
    checks: {
      atomicRejection: ["go", "test", "-count=1", "-v", "-run", "^TestAtomicRejection$", "./domain/hour"],
      legalTransitions: ["go", "test", "-count=1", "-v", "-run", "^TestHour_MakeAvailable_with_scheduled_training$", "./domain/hour"],
    },
    pass: { "aggregate-invariant": "--- PASS: TestAtomicRejection", state: "--- PASS: TestHour_MakeAvailable_with_scheduled_training" },
    probes: {
      legal: graph({ [query]: goImport("query", "app/commandextra"), "app/commandextra/gm.go": "package extra\n" }),
      direct: graph({ [query]: goImport("query", "app/command") }, "cqrs"),
      indirect: graph({ [query]: goImport("query", "gmhop"), "gmhop/hop.go": goImport("gmhop", "app/command") }, "cqrs"),
      adapters: graph({ "domain/hour/gm_probe.go": goImport("hour", "adapters/gmstore"),
        "adapters/gmstore/store.go": "package gmstore\n" }, "domain-isolation"),
      layers: graph({ "domain/hour/gm_probe.go": goImport("hour", "app/gmcase"),
        "app/gmcase/event.go": "package gmcase\n" }, "layers"),
      partial: behavior(["domain/hour/availability.go", transition, transition.replace("return", "h.availability = Available\n\t\treturn")],
        { "aggregate-invariant": ["rejected operation changed availability", "--- FAIL: TestAtomicRejection"] }),
      transition: behavior(["domain/hour/availability.go", transition, transition.replace("return ErrTrainingScheduled", "return nil")],
        { "aggregate-invariant": ["accepted a scheduled hour", "--- FAIL: TestAtomicRejection"],
          state: ["expected: *errors.fundamental(unable to modify hour, because scheduled training)",
            "actual : <nil>(<nil>)", "--- FAIL: TestHour_MakeAvailable_with_scheduled_training"] }),
    },
  },
  chalk: {
    ...packageAt("chalk"), modulesAtPin: 14, layout: ["index.js", "utilities.js"], detected: [],
    modules: { core: "utilities.js", facade: "index.js", subsystem: "utilities.js" },
    checks: { independentProducts: ["./node_modules/.bin/ava", "test/instance.js"] },
    pass: { builder: "2 tests passed" },
    probes: {
      ...nodeProbes("chalk"),
      shared: behavior(["source/index.js", "object.level = options.level === undefined ? colorLevel : options.level;", "object.level = 1;"],
        { builder: ["✖ create an isolated context where colors can be disabled (by level)", "1 test failed"] }),
    },
  },
  ky: {
    ...packageAt("ky"), modulesAtPin: 20, layout: ["index.ts", "core/Ky.ts", "utils/delay.ts"], detected: ["public-entry"],
    modules: { facade: "core/Ky.ts", subsystem: "utils/delay.ts" },
    fixtures: { "scripts/strategy.mjs": "strategy.mjs" },
    checks: { strategyInjection: ["node", "--import", "tsx", "scripts/strategy.mjs"] },
    pass: { strategy: "selected fetch called once" },
    probes: {
      ...nodeProbes("ky"),
      strategy: behavior(["source/core/Ky.ts", "fetch: options.fetch ?? globalThis.fetch.bind(globalThis),",
        "fetch: globalThis.fetch.bind(globalThis),"], { strategy: ["AssertionError [ERR_ASSERTION]: selected fetch was ignored"] }),
    },
  },
  click: {
    ...packageAt("click"), layout: ["core", "formatting", "_textwrap"], detected: [],
    modules: { facade: "formatting", subsystem: "_textwrap" },
    fixtures: { "scripts/check_factory.py": "../blueprint/check_factory.py" },
    checks: { productSelection: ["env", "PYTHONPATH=src", "python", "-B", "scripts/check_factory.py"] },
    pass: { factory: "factory preserved the supplied class, name and callback" },
    probes: {
      through: graph(click.through), bypass: graph(click.bypass, "facade"), helper: graph(click.helper, "facade"),
      factory: behavior(["src/click/decorators.py", "cmd = cls(", "cmd = Command("],
        { factory: ["AssertionError: factory discarded the supplied command class"] }),
    },
  },
  chi: {
    ...packageAt("chi"), layout: ["middleware"], detected: [],
    fixtures: { "gm_order_test.go": "order_test.go" },
    checks: { wrapperComposition: ["go", "test", "-count=1", "-v", "-run", "^TestWrapperOrder$", "."] },
    pass: { decorator: "--- PASS: TestWrapperOrder" },
    probes: {
      legal: { replace: ["chain.go", "i >= 0", "i > -1"], reject: [] },
      decorator: behavior(["chain.go", "len(middlewares) - 2", "len(middlewares) - 3"],
        { decorator: ['unexpected wrapper order or result: "<inner>value</inner>"', "--- FAIL: TestWrapperOrder"] }),
    },
  },
};
