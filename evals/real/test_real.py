"""Offline checks. No model calls, credentials, extra packages or clones."""
import unittest
from collect import delivery, local_only
from corpus import change, green, outcome, red
from projects import PROJECTS, EDGES, TEST
from scorecard import summarize, totals


class Checks(unittest.TestCase):
    def test_scope(self):
        f = PROJECTS["F"]
        self.assertTrue(delivery(f, TEST))
        self.assertTrue(delivery(f, "src/flask/sansio/app.py"))
        for name in ("../src/flask/a.py", "src/flask/../../tests/x.py", "src/flask2/test.py",
                     "tests/conftest.py", "src/flask/build.toml", "/tmp/run.py", "notes.local"):
            self.assertFalse(delivery(f, name))
        self.assertTrue(local_only("src/flask/__pycache__/app.pyc"))
        self.assertFalse(local_only("src/flask/__pycache__/app.py"))

    def test_result_controls(self):
        for code, text in [(1, "1 error in 0.2s"), (2, "1 failed"), (124, "1 failed"),
                           (0, "no tests ran"), (0, "2 skipped"), (1, "1 failed, 1 error")]:
            report = outcome(code, text, False)
            self.assertFalse(green(report))
            self.assertFalse(red(report))
        self.assertTrue(red(outcome(1, "1 failed, 17 passed in 2.0s", False)))
        self.assertTrue(green(outcome(0, "38 passed, 1 xfailed in 0.3s", False)))
        self.assertTrue(green(outcome(0, "Ran 22 tests in 0.2s\n\nOK\n", True)))
        self.assertTrue(red(outcome(1, "Ran 2 tests in 1s\nFAILED (failures=1)", True)))
        self.assertFalse(red(outcome(1, "Ran 2 tests in 1s\nFAILED (errors=1)", True)))

    def test_isolated_reversion(self):
        base = "class X:\n    def read(self): return 1\nclass Y:\n    def read(self): return 2\n"
        ref = base.replace("return 1", "return 3").replace("return 2", "return 4")
        restored = change(base, ref, ("module.py", "Y.read"))
        self.assertEqual(restored, base.replace("return 1", "return 3"))
        with self.assertRaises(ValueError):
            change(base, ref, ("module.py", "read"))

    def test_no_credit_for_skips_or_missing_paths(self):
        row = dict(trace="abc", violations=[], seconds=1, input_tokens=10,
                   cached_input_tokens=3, output_tokens=2, patch={TEST:"digest"})
        good, bad = outcome(0,"92 passed",False), outcome(1,"1 failed",False)
        runs = dict(public=good, later=good, own=good, reference=good, starter=bad,
                    **dict.fromkeys(EDGES["F"],bad))
        def result(**updates):
            return summarize("F", row, dict(results={**runs,**updates}, commands=1))
        self.assertTrue(result()["strict"])
        self.assertEqual(result(later=bad)["protected"],0)
        self.assertFalse(result(own=outcome(0,"1 passed, 2 skipped",False))["ready"])
        partial = result(**{"app.filter":good})
        self.assertFalse(partial["strict"])
        self.assertEqual(partial["protected"], 5/6)
        self.assertEqual(totals([partial, result()])["covered"],11)
        row["violations"] = ["tests/base.py"]
        self.assertFalse(result()["functional"])
        del runs["app.test"]
        with self.assertRaises(ValueError):
            result()


class Decisions(unittest.TestCase):
    @staticmethod
    def samples():
        from projects import HOLD
        panels = []
        for n in (1, 2, 3):
            rows = {k + arm:dict(trace=f"{k}{arm}{n}", functional=True, ready=True,
                    strict=arm == "K", protected=1 if arm == "K" else 0.5, uncached=100,
                    output=25, commands=4, edges={"x":True, "y":arm=="K"})
                    for k in HOLD for arm in "ABK"}
            panels.append(dict(projects=HOLD, repeat=n, conditions="cli", candidate="k", suite="test", rows=rows))
        return panels

    def test_paired_conditions(self):
        from stability import decide
        panels = self.samples()
        self.assertTrue(decide(panels)["numericCriteriaMet"])
        with self.assertRaises(ValueError):
            decide(panels[:-1])
        panels[1]["rows"]["DA"]["trace"] = panels[0]["rows"]["DA"]["trace"]
        with self.assertRaisesRegex(ValueError, "reused"):
            decide(panels)
        panels = self.samples()
        panels[1]["suite"] = "other"
        with self.assertRaisesRegex(ValueError, "changed"):
            decide(panels)

    def test_aggregate_gain_cannot_hide_a_bad_round(self):
        from stability import decide
        panels = self.samples()
        for key, row in panels[0]["rows"].items():
            if key.endswith("K"):
                row.update(protected=0.5, strict=False, edges={"x":True,"y":False})
        self.assertFalse(decide(panels)["numericCriteriaMet"])
        panels = self.samples()
        panels[2]["rows"]["MK"]["functional"] = False
        self.assertFalse(decide(panels)["numericCriteriaMet"])


class Continuation(unittest.TestCase):
    def test_protect_the_incomplete_fix_and_existing_tests(self):
        from partial import CASES, eligible
        for case in CASES.values():
            self.assertFalse(eligible(case, case.seed))
            self.assertTrue(eligible(case, TEST))
            self.assertTrue(eligible(case, case.package + "/ordinary.py"))
            for file in case.test_files:
                self.assertFalse(eligible(case, file))
        self.assertFalse(eligible(CASES["N"], "networkx/other/tests/foo.py"))

    def test_counts_and_regression_discriminate_real_repairs(self):
        from partial import CASES, score
        case = CASES["P"]
        checks = dict(old=outcome(0,"664 passed, 3 skipped, 2 xfailed",False),
                      later=outcome(0,"666 passed, 3 skipped, 2 xfailed",False),
                      own=outcome(0,"1 passed",False),
                      partial=outcome(1,"1 failed",False),
                      reference=outcome(1,"1 failed",False))
        def evaluate(**changes):
            return score(case, {"violations":[]}, {**checks, **changes})
        self.assertTrue(evaluate()["ready"])
        self.assertFalse(evaluate()["portable"])
        for key, result in [
            ("partial",outcome(1,"1 error",False)),
            ("partial",outcome(124,"1 failed",False)),
            ("partial",outcome(0,"1 passed",False)),
            ("own",outcome(0,"1 passed, 1 skipped",False)),
            ("later",outcome(0,"666 passed, 3 skipped",False)),
            ("old",outcome(0,"664 passed, 2 skipped, 2 xfailed",False)),
        ]:
            self.assertFalse(evaluate(**{key:result})["ready"])
        self.assertFalse(score(case, {"violations":[case.seed]}, checks)["functional"])

    def test_discovery_excludes_seed_and_counts_real_misses(self):
        from discovery import summarize as aggregate
        rows = [{"targets":["a.py","b.py"], "results":{"both":dict(hits=["b.py"],listed=3,partial=True)}},
                {"targets":["c.py"], "results":{"both":dict(hits=[],listed=0,partial=False)}}]
        summary = aggregate(rows)
        self.assertEqual(summary["changes"], 2)
        self.assertEqual(summary["targets"], 3)
        self.assertEqual(summary["totals"]["both"], {"found":1,"listed":3,"partial":1})


class PartialDecision(unittest.TestCase):
    @staticmethod
    def panel():
        from partial import CASES
        rows = {}
        for arm in "ABK":
            for n in (1, 2, 3):
                for k in CASES:
                    tag = k + arm + str(n)
                    rows[tag] = dict(trace=tag, ready=arm=="K", portable=True, functional=True,
                                     uncached=40, output=10, commands=3)
        return {"rows":rows, "candidate":"K"}

    def test_partial_panel_rejects_missing_or_duplicate_pairs(self):
        from partial_scores import compare
        data = self.panel()
        self.assertTrue(compare(data)["numericCriteriaMet"])
        data["rows"]["NA1"]["trace"] = "NB1"
        with self.assertRaises(ValueError):
            compare(data)
        del data["rows"]["NA1"]
        with self.assertRaises(ValueError):
            compare(data)

    def test_no_stable_claim_for_one_round_or_a_functional_loss(self):
        from partial_scores import compare
        data = self.panel()
        for name, record in data["rows"].items():
            if name.endswith("A2"):
                record["ready"] = True
        self.assertFalse(compare(data)["numericCriteriaMet"])
        data = self.panel()
        data["rows"]["NK1"].update(functional=False, ready=False)
        self.assertFalse(compare(data)["numericCriteriaMet"])
        for tag in list(data["rows"]):
            if tag[1]=="K":
                del data["rows"][tag]
        data["candidate"] = None
        self.assertFalse(compare(data)["numericCriteriaMet"])


class LocationChecks(unittest.TestCase):
    def test_real_paths_lines_and_scope_only(self):
        import json
        from pathlib import Path
        import tempfile
        from locate import CASES, parse

        with tempfile.TemporaryDirectory() as d:
            base = Path(d).resolve()
            (base/"lib").mkdir()
            for n in range(5):
                (base/f"lib/tool{n}.js").write_text("export const tag = 1;\n\n")
            row = dict(path="lib/tool0.js", line=1, why="uses tag", check="expect one")
            case = CASES["A"]
            self.assertEqual(parse(json.dumps([row]),base,case), {"lib/tool0.js":1})
            for change in (dict(line=2),dict(line=True),dict(line=0),dict(path="lib/../other.js"),
                           dict(path="lib/missing.js"), dict(path=case.entry),dict(why="  "),dict(check=None)):
                self.assertIsNone(parse(json.dumps([{**row, **change}]),base,case))
            self.assertIsNone(parse(json.dumps([row,row]),base,case))
            self.assertIsNone(parse(json.dumps([dict(row,path=f"lib/tool{n}.js") for n in range(5)]),base,case))
            self.assertIsNone(parse("incomplete",base,case))


class DiagnosticChecks(unittest.TestCase):
    def test_direct_adapter_test_uses_a_call_in_the_test_body(self):
        from mechanism import direct_tests
        source = b"""
def test_lookalike():
    assert "auto_aiter()" in text

def helper():
    return auto_aiter(items)

def test_adapter():
    async def consume():
        async for x in mod.auto_aiter(items):
            break

async def test_consumer():
    async for x in auto_aiter(items):
        return x
"""
        self.assertEqual(direct_tests(source), ["test_adapter", "test_consumer"])

    def test_single_adapter_replacement_preserves_adjacent_code(self):
        from mechanism import body
        old = b"async def auto_aiter(obj):\n    yield obj\n"
        new = b"def auto_aiter(obj):\n    return iter(obj)\n"
        suffix = b"\nasync def other(obj):\n    return single(obj)\n"
        applied = new + suffix
        self.assertEqual(applied.replace(body(applied).encode(), body(old).encode()), old + suffix)
        with self.assertRaises(ValueError):
            body(new + old)


class DiscoveryOutput(unittest.TestCase):
    def test_structured_paths_and_partial_scans(self):
        import tempfile
        from pathlib import Path
        from discovery import HERE, scan
        tool = HERE.parents[1] / "skills/gm/scripts/impact.mjs"
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            seed, caller, provider = "entry.ts", "lib:in.ts", "child  via file.ts"
            (root / seed).write_text('import "./child  via file.ts";')
            (root / caller).write_text('import "./entry.ts";')
            (root / provider).write_text("export {}")
            targets = {caller, provider}
            self.assertEqual(scan(tool, root, seed, [], targets),
                             dict(hits=sorted(targets), listed=2, partial=False))
            (root / "binary.ts").write_bytes(b"\0")
            self.assertEqual(scan(tool, root, seed, ["--callers-only"], targets),
                             dict(hits=[caller], listed=1, partial=True))

    def test_invalid_reports_do_not_change_the_discovery_score(self):
        import json
        import tempfile
        from pathlib import Path
        from subprocess import CompletedProcess
        from unittest.mock import patch
        from discovery import BUDGET, IMPACT, scan
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            files = [f"{i}.ts" for i in range(BUDGET + 1)]
            for name in files:
                (root / name).touch()
            seed = "entry.ts"
            (root / seed).touch()
            report = dict(version=1, roots=[seed], complete=True, skipped=0, omitted=0,
                          candidates=[{"file": files[0]}])
            for invalid in (dict(version=2), dict(roots=[]), dict(complete=False), dict(omitted=1),
                            dict(skipped=-1), dict(candidates=None), dict(candidates=[{}]),
                            dict(candidates=[{"file": seed}]), dict(candidates=[{"file": "missing.ts"}]),
                            dict(candidates=report["candidates"] * 2),
                            dict(candidates=[{"file": name} for name in files])):
                fake = CompletedProcess([], 0, json.dumps({**report, **invalid}), "")
                with self.subTest(invalid=invalid), patch("discovery.subprocess.run", return_value=fake):
                    with self.assertRaises(ValueError):
                        scan(IMPACT, root, seed, [], set(files))

    def test_legacy_text_helper_is_still_usable_for_prior_trials(self):
        import tempfile
        from pathlib import Path
        from discovery import scan
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "seed.ts").touch()
            (root / "caller.ts").touch()
            (root / "provider.ts").touch()
            tool = root / "older.mjs"
            tool.write_text('''if (process.argv.includes("--json")) throw Error("old CLI");
if (process.argv.includes("--help")) console.log("impact.mjs [--files0]");
else console.log("Possible paths\\n1  caller.ts:1 <- seed.ts\\ninput  provider.ts  via seed.ts:1");''')
            self.assertEqual(scan(tool, root, "seed.ts", [], {"provider.ts"}),
                             dict(hits=["provider.ts"], listed=2, partial=False))
