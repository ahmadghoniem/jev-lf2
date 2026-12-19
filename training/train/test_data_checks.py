"""CPU-only regression fixtures for selection and pre-upload checks."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TRAIN = Path(__file__).resolve().parent
sys.path.insert(0, str(TRAIN))
from select_flips import KEEP, PENDING_REDESIGN, cap_blocks, teaches_block


def pair(family, i, move="punch"):
    def board(hp):
        return {"state": {"me": {"name": "Deep", "hp": f"{hp} of 500"}},
                "instructions": "Pick", "options": {"punch": "hit", "wait": "", "defend": "block"}}
    return {"family": family, "id": str(i), "run": f"game{i % 4}", "bad_side": "A",
            "ruled_out": [move], "A": board(100), "B": board(200),
            "verification": "frame_simulator"}


def write_rows(path, rows):
    path.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf8")


def invoke(script, root):
    return subprocess.run([sys.executable, "-I", str(script), str(root)],
                          capture_output=True, text=True)


class SelectionTests(unittest.TestCase):
    def test_effective_menu(self):
        r = pair("unknown", 1)
        self.assertFalse(teaches_block(r))
        r["shared_options"] = ["punch", "defend"]
        self.assertTrue(teaches_block(r))
        r["ruled_out"] = ["defend"]
        self.assertTrue(teaches_block(r))

    def test_final_fraction_and_game_balance(self):
        rows = [pair("mixed", i) for i in range(46)]
        rows += [pair("block", i, "defend") for i in range(46, 66)]
        kept, dropped, report = cap_blocks(rows, ["mixed", "block"])
        self.assertEqual((len(kept), len(dropped)), (50, 16))
        self.assertEqual(report["after"]["percent"], 8)
        self.assertEqual(len({r["run"] for r in kept if teaches_block(r)}), 4)
        reverse = cap_blocks(rows[::-1], ["mixed", "block"])[0]
        self.assertEqual(kept, reverse[::-1])

    def test_fresh_build_and_impossible_cap(self):
        self.assertNotIn("loop_stop_lying", KEEP)
        self.assertIn("loop_stop_lying", PENDING_REDESIGN)
        # Each family rules out its own move, so the 15% one-option cap has nothing to trim here.
        rows = [pair(f, i, "defend" if f in ("our_guard_broken", "unblockable_incoming")
                     else "punch" if f == "our_piercing_vs_breaker" else f"move_{i}")
                for i, f in enumerate([*KEEP, "loop_stop_lying"])]
        piercing = next(r for r in rows if r["family"] == "our_piercing_vs_breaker")
        piercing["evidence"] = {
            "A": {"meet": {"punch": {"meet_ours": "goes_on", "meet_theirs": "stops"}}},
            "B": {"meet": {"punch": {"meet_ours": "stops", "meet_theirs": "goes_on"}}}}
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            for split in ("train", "dev"):
                write_rows(root / f"flips-{split}-all.jsonl", rows)
            result = invoke(TRAIN / "select_flips.py", root)
            self.assertEqual(result.returncode, 0, result.stderr + result.stdout[:500])
            for split in ("train", "dev"):
                report = json.loads((root / "flip-families.json").read_text(encoding="utf8"))
                self.assertEqual(set(report[split]), set(KEEP))
                self.assertEqual(report[split + "_retired"], {"loop_stop_lying": 1})
            write_rows(root / "flips-dev-all.jsonl", [pair("our_guard_broken", 1, "defend")])
            result = invoke(TRAIN / "select_flips.py", root)
            self.assertEqual(result.returncode, 1)
            self.assertIn("rule 8 requires 1", result.stdout)
            self.assertIn("no pairs in one split", result.stdout)
            self.assertIn("our_guard_broken", (root / "flips-dev-all.jsonl").read_text())


class BundleTests(unittest.TestCase):
    def test_bad_bundle_reports_independent_failures(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            (root / "split.json").write_text("{}")
            (root / "facts").mkdir()
            # 3/4 longest successes against 1/2 chance, exactly the failure
            # boundary. All overlap scores tie, including on the wrong answer.
            facts = [{"id": str(i), "kind": "example", "split": "test", "state": "",
                      "questions": {"fact": {"instructions": "pick", "options": {"a": None, "long": None},
                                             "target": {"long" if i else "a": 1}}}} for i in range(4)]
            write_rows(root / "facts/test.jsonl", facts)
            rows = [pair("our_guard_broken", i, "defend" if i < 3 else "punch") for i in range(20)]
            rows[0]["B"]["options"]["defend"] = "a clue"
            rows[1]["B"]["options"]["wait"] = "another clue"
            rows[1]["B"]["options"]["defend"] = "a clue"
            for side in ("A", "B"):
                rows[2][side]["options"]["special_heal_other"] = ""
            write_rows(root / "flips-train-all.jsonl", rows)
            result = invoke(TRAIN.parent / "scripts/check-data.py", root)
            self.assertEqual(result.returncode, 1)
            for message in ("block share over 8%", "ally-only move", "option raised over 15%: punch",
                            "WARNING only ruled-out option text differs", "longest shortcut", "cheapest ranged"):
                self.assertIn(message, result.stdout, result.stderr)
            self.assertNotIn("word overlap shortcut", result.stdout)
            self.assertNotIn("option raised over 15%: defend", result.stdout)


if __name__ == "__main__":
    unittest.main()
