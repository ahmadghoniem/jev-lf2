"""python -I train/test_price_sweep.py: the price graph's questions and its stop rule, on the saved curves of both real models."""
import json, sys
from pathlib import Path

R = Path(__file__).resolve().parent
sys.path.insert(0, str(R))
import price_sweep as P

fails = 0


def check(name, ok, detail=""):
    global fails
    fails += not ok
    print(("ok   " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))


row = lambda i, move, **me: {"run": f"g{i}", "state": {"me": {"mp": "10 of 500", "hp": "400 of 500", "stance": "standing", **me}},
                             "questions": {"action": {"options": {move: "", "wait": ""}}}}
rows = [row(i, "special_heal_self") for i in range(9)] + [row(0, "special_transform", name="Louis"), row(1, "special_transform", name="Louis", stance="blocking"),
                                                               row(2, "special_transform", name="Rudolf"), row(9, "special_heal_self", hp="500 of 500")]
q = P.questions(rows)
heal = [x for x in q if x[0] == "special_heal_self"]
check("six games per move, every value", len(heal) == P.BOARDS * len(P.VALUES))
check("only the tested number changes", heal[3][2]["me"] == {"mp": "75 of 500", "hp": "400 of 500", "stance": "standing"}
      and rows[0]["state"]["me"]["mp"] == "10 of 500")
check("HP moves change the HP and never ask 0; only free stances", [x[2]["me"]["hp"] for x in q if x[0] == "special_transform"][:2]
      == ["25 of 500", "50 of 500"] and len([x for x in q if x[0] == "special_transform"]) == len(P.VALUES) - 1)

saved = R.parents[1] / "scratch" / "gaps-1227"
at = lambda f, mv: {v: p for v, p in json.loads((saved / f).read_text(encoding="utf8"))[mv] if v % 25 == 0}
if (saved / "digits-t8b.json").exists():
    old = {"special_heal_self": P.wrong("special_heal_self", at("digits-t8b.json", "special_heal_self")),
           "special_explosion": P.wrong("special_explosion", at("digits-t8b.json", "special_explosion")),
           "special_super_arrow": P.wrong("special_super_arrow", at("digits-t8.json", "special_super_arrow"))}
    new = {mv: P.wrong(mv, at("digits-t9.json", mv)) for mv in old}
    check("the December 12 model passes", not any(old.values()), str(old))
    check("the December 19 model would have stopped", P.stop(P.STOP_STEP, new) and not P.stop(P.STOP_STEP + 40, new), str(new))
    check("an early step has no jump", P.wrong("special_heal_self", at("digits-t8e40.json", "special_heal_self")) == "no jump at the limit")
flat = {v: 0.3 if 0 < v < 150 else 0.01 for v in P.VALUES if v}
check("the transform is read the other way round", P.wrong("special_transform", flat) is None)
sys.exit(1 if fails else 0)
