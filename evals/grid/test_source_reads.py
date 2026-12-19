import unittest

from source_reads import measure


class Investigation(unittest.TestCase):
    def test_unique_lines_count_once_per_command(self):
        a = "const value = parseInput(event)"
        b = "return formatResponse(value)"
        common = "import { readFileSync } from 'node:fs'"
        files = [f"{common}\n{a}\n{b}", f"{common}\nshort"]
        outputs = [f"{a}\n{a}\n{common}\nshort", "file names only",
                   f"src/a.mjs:2:  {a}\n3:{b}", f"  {b}\n{common}"]
        self.assertEqual(measure(files, outputs),
                         dict(calls=3, distinct=2, repeats=2))

    def test_no_match_is_not_evidence_of_source_reads(self):
        self.assertEqual(measure(["const id = parseEvent(input)"], ["src/file.mjs"]),
                         dict(calls=0, distinct=0, repeats=0))


if __name__ == "__main__":
    unittest.main()
