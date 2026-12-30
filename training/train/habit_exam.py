"""The habit exam: saved moments per bad habit, asked at every eval of the training (the owner, 12-30: "attacking the premise").

Nothing the trainer scored before showed a habit: the 12-19 run was picked by two probe sets, and its flips, jump attacks and landing
dashes were found in games. Rows come from games no pair, quiz question or val row uses (scratch/final-1230/exam). Two sides per habit:
`habit` is the kind of moment where the mistake is possible, `must_stay` one where the opposite would be wrong, so a lesson that goes too far
shows too. Rows are chosen by the moment, never by what a model picked there: that would hand every other model a better score.
A row says its mistake as `wrong` (picking one of these) or `right` (picking anything else)."""
import json
from pathlib import Path

FILE, BASE_FILE = "habit-exam.jsonl", "habit-exam-base.json"
SIDES = ("habit", "must_stay")
STOP_STEP = 200
MIN_ROWS = 10    # a cell with fewer rows is shown, never judged
# Shown, never judged: a block that breaks the guard costs about what the same hit costs unblocked (findings F8), so it is no proven mistake.
SHOWN_ONLY = {"block_that_breaks"}
# Good habits a lesson could take away whole, as the 12-05 training took the flip after a throw. The mean score hides one of them: a model
# that never blocks a shot and never flips after a throw still scored over the one that plays today (Neon, 12-30).
CRITICAL = {("must_block_shot", "must_stay"), ("flips_up_mid_stage", "must_stay"), ("special_without_mp", "must_stay")}


def load(folder):
    p = Path(folder) / FILE
    if not p.exists():
        return [], {}
    rows = [json.loads(l) for l in p.read_text(encoding="utf8").splitlines() if l.strip()]
    for r in rows:
        menu = r["questions"]["action"]["options"]
        names = r.get("wrong") or r.get("right")
        if r["side"] not in SIDES or bool(r.get("wrong")) == bool(r.get("right")) or not set(names) <= set(menu) or len(names) == len(menu):
            raise ValueError(f"{FILE} {r.get('id')}: bad side, or wrong/right not on its menu")
    base = Path(folder) / BASE_FILE
    return rows, json.loads(base.read_text(encoding="utf8")) if base.exists() else {}


def mistake(row, pick):
    return pick in row["wrong"] if row.get("wrong") else pick not in row["right"]


def tally(rows, picks):
    """{habit: {side: [mistakes, rows]}}"""
    out = {}
    for r, pick in zip(rows, picks, strict=True):
        cell = out.setdefault(r["habit"], {s: [0, 0] for s in SIDES})[r["side"]]
        cell[0] += mistake(r, pick); cell[1] += 1
    return out


def score(cells):
    """Mean share of right picks. Every habit and side counts the same, so doing nothing anywhere can't win: it fails every must_stay side."""
    ok = [1 - bad / n for habit, sides in cells.items() if habit not in SHOWN_ONLY for bad, n in sides.values() if n >= MIN_ROWS]
    return round(sum(ok) / len(ok), 4) if ok else None


def worse(cells, base, points=0.15, over=1 / 3):
    """[(habit, side, now, before)]: cells clearly worse than the model that plays today: `points` more mistakes, and more than `over` in all."""
    out = []
    for habit, sides in cells.items():
        if habit in SHOWN_ONLY:
            continue
        for side, (bad, n) in sides.items():
            b, bn = (base.get(habit) or {}).get(side) or (0, 0)
            if n >= MIN_ROWS and bn >= MIN_ROWS and bad / n > over and bad / n >= b / bn + points:
                out.append((habit, side, round(bad / n, 2), round(b / bn, 2)))
    return out


def stop(step, cells, base):
    """At STOP_STEP the run stops when the exam as a whole is no better than the model that plays today, when a critical good habit is gone, or
    when three cells got much worse (small cells move by a few rows from eval to eval, so the bar is higher than for the log, but not for a habit he
    doesn't have today: running away starts at 0, 12-30)."""
    if step != STOP_STEP or not base or score(cells) is None:
        return False
    gone = [w for w in worse(cells, base, 0.15, 0.5) if (w[0], w[1]) in CRITICAL]
    much = {w[:2] for w in worse(cells, base, 0.20, 0.45)} | {w[:2] for w in worse(cells, base, 0.35, 0.35) if w[1] == "habit" and w[3] == 0}
    return score(cells) <= score(base) or bool(gone) or len(much) >= 3
