"""Find pre-wind-up answers that took a swing reflex's keys in the 25 saved games."""
import json
import re
from collections import Counter
from pathlib import Path

RUNS = Path(__file__).resolve().parents[2] / "jev-harness" / "runs"


def rows(path):
    with path.open(encoding="utf-8-sig") as source:
        return [json.loads(line) for line in source if line.strip()]


def main():
    games = [row["run"] for row in rows(RUNS / "paired-t5-loop.jsonl")
             if row.get("run") and row.get("status") == 0]
    counts = Counter()
    for game in games:
        ticks = rows(RUNS / game / "ticks.jsonl")
        answers = rows(RUNS / game / "judgements.jsonl")
        for index, tick in enumerate(ticks):
            if index == 0 or index + 1 >= len(ticks):
                continue
            if tick.get("reflexKind") != "block_swing" or tick.get("source") != "student":
                continue
            match = re.search(r"slot (\d+)", tick.get("reflex") or "")
            if not match:
                counts["missing threat slot"] += 1
                continue
            slot = int(match.group(1))

            def swinging(sample):
                return any(foe.get("slot") == slot and foe.get("doing") in ("winding_up_attack", "attacking")
                           for foe in sample.get("threats", []))

            start = index
            while start and swinging(ticks[start - 1]):
                start -= 1
            candidates = [answer for answer in answers
                          if ticks[index - 1]["t"] <= answer["t"] <= tick["t"]
                          and answer.get("action") == tick.get("action") and not answer.get("superseded")]
            if len(candidates) != 1 or candidates[0]["tick"] >= ticks[start]["tick"]:
                counts["ambiguous or not earlier"] += 1
                continue
            following = ticks[index + 1].get("me", {})
            before = tick.get("me", {})
            lost = before.get("hp", 0) - following.get("hp", 0)
            blocked = following.get("frame") == 111 and following.get("guard", 0) > before.get("guard", 0)
            outcome = "blocked chip" if lost > 0 and blocked else "HP loss" if lost > 0 else "no next-sample loss"
            counts[outcome] += 1
            print(f"{game}/{tick['tick']} ask={candidates[0]['tick']} onset={ticks[start]['tick']} "
                  f"action={tick['action']} keys={tick.get('pressed', [])} hp_loss={max(0, lost)} {outcome}")
    print(f"games={len(games)} {dict(counts)}")


if __name__ == "__main__":
    main()
