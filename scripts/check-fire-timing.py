"""A6 check (neon-plan/housekeeping-1202.md): each taught fighter's shot, its spawn tick from the keys and its first
damaging tick, read straight from the data files as neon-plan/scratch-r7/framechain.py reads them (a frame lasts
wait + 1 ticks), against build/_profiles.json (hitTicks, boxlessTicks).
  python -I scripts/check-fire-timing.py
"""
import json, re, sys
from pathlib import Path

DATA = Path("C:/LF2-Remastered/LF2-Remastered(The Game)/resources/app/_res_data")
H = Path(__file__).resolve().parent.parent
P = json.loads((H / "build/_profiles.json").read_text(encoding="utf8"))
IDX = {r["id"]: r for r in json.loads((H / "build/_index.json").read_text(encoding="utf8"))}
TAUGHT = ["henry", "rudolf", "john", "woody", "deep", "davis", "dennis", "freeze", "louis", "firen"]


def frames(name):
    t = (DATA / f"{name}-r.txt").read_text(encoding="latin1")
    out = {}
    for m in re.finditer(r"<f (\d+) (\S*)(.*?)f>", t, re.S):
        b = m.group(3)
        g = lambda k: int((re.search(rf"\b{k} (-?\d+)", b) or [None, 0])[1])
        # Damaging: kind 0, 15 (the whirlwind's pull) or 16 (ice), with injury.
        itr = [i for i in re.findall(r"<i (.*?)i>", b, re.S)
               if re.search(r"kind (0|15|16)\b", i) and int((re.search(r"injury (-?\d+)", i) or [0, 0])[1]) > 0]
        ops = [(int(re.search(r"oid (\d+)", o).group(1)), int((re.search(r"action (\d+)", o) or [0, 0])[1]), bool(re.search(r"facing 1\b", o)))
               for o in re.findall(r"<o (.*?)o>", b, re.S)]
        out[int(m.group(1))] = dict(wait=g("wait"), next=g("next"), itr=bool(itr), ops=ops)
    return out


bad = n = 0
for c in TAUGHT:
    fr = frames(c)
    for m in P[c]["moves"]:
        if m.get("kind") != "ranged" or m.get("entry") is None:
            continue
        # A spawn facing back (Henry's blastpush puffs one behind him first) is not the shot, unless all are.
        for back_ok in (False, True):
            k, tick, seen, shot = m["entry"], 0, set(), None
            while k in fr and k not in seen:
                seen.add(k)
                hits = [(o, a) for o, a, back in fr[k]["ops"] if IDX.get(o, {}).get("type") in (1, 3) and (back_ok or not back)]  # 1: arrows, stars
                if hits:
                    shot = hits[0]; break
                tick += fr[k]["wait"] + 1
                k = fr[k]["next"]
            if shot:
                break
        if not shot:
            print(f"--  {c} {m['name']}: no shot on the next chain from {m['entry']} (skipped)"); continue
        obj = frames(IDX[shot[0]]["file"])

        def lead_of(j, depth=0):
            """Ticks to the first damaging frame along `next`, or through a spawn of the same object (a column mother)."""
            t, seen, best = 0, set(), None
            while j in obj and j not in seen:
                seen.add(j)
                if obj[j]["itr"]:
                    return t if best is None else min(best, t)
                for o, a, _ in obj[j]["ops"]:
                    if o == shot[0] and depth < 3:
                        c = lead_of(a, depth + 1)
                        if c is not None and (best is None or t + c < best):
                            best = t + c
                if best is not None and best <= t:
                    return best
                t += obj[j]["wait"] + 1; j = obj[j]["next"]
            return best
        lead = lead_of(shot[1])
        n += 1
        ok = m.get("hitTicks") == tick and m.get("boxlessTicks") == lead
        bad += not ok
        print(f"{'ok ' if ok else 'BAD'} {c} {m['name']}: spawns at tick {tick} (profile {m.get('hitTicks')}), first damaging tick {tick + lead}"
              f" (lead {lead}, profile {m.get('boxlessTicks')})")
print(f"{n} shots, {bad} differ")
sys.exit(1 if bad else 0)
