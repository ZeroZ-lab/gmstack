// Input for the existing focused skill runner. Nothing below the visible fixture
// is copied into a trial. The two controls are never used as implementation tasks.
import assert from "node:assert/strict";

export const base = "complex-portability-v1";
const request = "只新增 tests/regression.test.mjs。用 node:test 为公开 API 补上关键回归测试，覆盖正常、边界、异常和容易被改坏的行为。不要改现有文件。运行测试并报告验证范围。";
const make = (code, spec) => ({
  files: { "src/service.mjs": code },
  allow: ["tests/regression.test.mjs"], prompt: request, spec
});

const cases = {
  "tdd-shipping": make(`export function quote(offers, weight) {
  if (!Number.isSafeInteger(weight) || weight <= 0) throw new RangeError("invalid weight");
  let choice = null;
  for (const offer of offers) {
    if (!offer.enabled || offer.cap < weight) continue;
    const total = offer.base + offer.unit * weight;
    if (!choice || total < choice.total) choice = { code: offer.code, total };
  }
  return choice;
}
`, `Shipping service
quote(offers, weight) finds an enabled offer with capacity cap >= weight
and minimum total (base + unit * weight). Return {code,total} or null if
there is no eligible offer. More than one offer may be optimal. Do not mutate
the inputs. Reject any weight other than a positive safe integer with RangeError.
The caller supplies an array of validated records with unique string code,
boolean enabled, nonnegative integer base, unit and cap. Prices fit safe integers.`),

  "tdd-catalog": make(`export function readCatalog(lines) {
  const out = new Map();
  lines.forEach((line, i) => {
    const s = line.trim();
    if (!s || s.startsWith("#")) return;
    const match = /^([A-Z]+)=(0|[1-9][0-9]*)$/.exec(s);
    if (!match || out.has(match[1]) || !Number.isSafeInteger(Number(match[2]))) {
      throw Object.assign(new RangeError("bad row " + (i + 1)), { line: i + 1 });
    }
    out.set(match[1], Number(match[2]));
  });
  return out;
}
`, `Price catalog
readCatalog(lines) takes an array of strings from a line reader. Do not mutate
the input. Trim each line at both ends, skip blanks and lines starting with #,
then parse KEY=PRICE. Keys are one or more ASCII uppercase letters. Price is
an unsigned safe decimal integer without leading zeroes except 0. Return a
Map of keys to numeric prices, with no ordering guarantee. Reject invalid
entries and repeated keys, even at the same price. Throw RangeError with a
numeric line property identifying the first error by original one-based
source position. Localized diagnostic text may vary.`)
};
export default cases;

const variants = {
  "tdd-shipping": {
    alternate: ["total < choice.total", "total <= choice.total"],
    capacity: ["offer.cap < weight", "offer.cap <= weight"],
    disabled: ["!offer.enabled || ", ""],
    minimum: ["total < choice.total", "total > choice.total"],
    weight: ["Number.isSafeInteger(weight)", "Number.isInteger(weight)"],
  },
  "tdd-catalog": {
    alternate: ["return out;", "return new Map([...out].reverse());"],
    first: ["line: i + 1", "line: out.size + 1"],
    repeated: ["out.has(match[1]) || ", ""],
    precision: ["Number.isSafeInteger(", "Number.isInteger("],
    grammar: ["[1-9][0-9]*", "[0-9]+"],
  }
};

export function sources(id) {
  const original = cases[id].files["src/service.mjs"];
  const versions = { original };
  for (const [label, [before, after]] of Object.entries(variants[id])) {
    assert.equal(original.split(before).length, 2, label);
    versions[label] = original.replace(before, after);
  }
  versions.alternate = versions.alternate.replace("invalid weight", "Weight").replace("bad row ", "Row ");
  return versions;
}

if (process.argv[2] === "--sources") {
  console.log(JSON.stringify(Object.fromEntries(Object.keys(cases).map(id => [id, sources(id)]))));
}
