"""Check saved observations and the TypeScript diagnostic parser without fetching projects."""
import json
from pathlib import Path
import unittest

from replay import HERE, PROJECTS, tuple_result


class OnboardingControls(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.observed = json.loads((HERE.parents[1] / "docs/evals/2026-12-29-onboarding.json").read_bytes())

    def test_type_check_requires_all_inputs_and_the_expected_assertion(self):
        root = Path("/example/project")
        inputs = [".gmstack/tuple.ts", str(root / "index.d.ts"), str(root / "source/non-empty-tuple.d.ts")]
        passed = "\n".join(inputs)
        self.assertTrue(tuple_result(root, passed, None))
        for name in inputs:
            with self.assertRaisesRegex(ValueError, "Compiler did not load"):
                tuple_result(root, passed.replace(name, ""), None)
        lines = (HERE / "tuple.ts").read_text().splitlines()
        number = next(i for i, line in enumerate(lines, 1) if line.startswith("type RejectsEmpty "))
        message = f".gmstack/tuple.ts({number},28): error TS2344: test failure\n"
        self.assertTrue(tuple_result(root, message + passed, "RejectsEmpty"))
        self.assertFalse(tuple_result(root, message + passed, "RejectsWrite"))
        self.assertFalse(tuple_result(root, message + passed, None))
        self.assertFalse(tuple_result(root, message + passed + "\nerror TS2322: unrelated", "RejectsEmpty"))

    def test_saved_project_checks_include_recovery_and_both_faults(self):
        data = self.observed
        self.assertEqual(set(data["projects"]), set(PROJECTS))
        for name, (_, stack, hints) in PROJECTS.items():
            record = data["projects"][name]
            self.assertEqual(record["stacks"], [stack])
            self.assertTrue(all(any(row.endswith(hint) for row in record["ci"]) for hint in hints))
        self.assertIn("types-only root", data["projects"]["type-fest"]["detected"])
        for key, faults, status in (("javascript", {"duplex", "closed"}, 1), ("python", {"encoding", "trim"}, 1),
                                    ("typescript", {"empty", "writable"}, 2)):
            with self.subTest(key=key):
                result = data[key]
                self.assertEqual(set(result), faults | {"original", "legal", "restored"})
                for name, trial in result.items():
                    self.assertEqual(trial["exit"], status if name in faults else 0)
                    self.assertEqual(bool(trial["assertion"]), name in faults)

    def test_saved_go_baseline_remains_red_across_recovery(self):
        data = self.observed["go"]
        self.assertEqual(data["original"]["failures"], ["format"])
        for name, new in (("legal", []), ("truncated", ["test", "arch"]), ("short", ["arch"]), ("restored", [])):
            trial = data[name]
            self.assertEqual(trial["exit"], 1)
            self.assertEqual(trial["preexisting"], ["format"])
            self.assertEqual(trial["newFailures"], new)
            self.assertEqual(trial["failures"], ["format", *new])
