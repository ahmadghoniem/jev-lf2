"""Moves whose hit changes with time (the owner, 11-27: "moves that go weaker by time or range or blast radius").
For every spawned object (balls, winds, flames, columns, chasers: _res_data/*-r.txt other than fighters and weapons),
each chain from a labelled start frame is followed along `next` (stopping at a repeat, 999 or 1000), and the ticks
since the start are counted (a frame shows wait + 1 ticks, engine-proofs T5). It prints each stretch with the same hit:
class (state 3000 normal, 3005 ball-breaker, 3006 piercing), injury, fall (over 60 knocks down, over 40 dizzies, less
staggers) and bdefend. Only chains whose hit changes are printed; a distance is the ticks times dvx.
  python -I neon-plan/scratch-r7/weakening.py [name ...]
"""
import re, sys, glob, os
DATA = r"C:/LF2-Remastered/LF2-Remastered(The Game)/resources/app/_res_data"
FIGHTERS = {"bandit","bat","davis","deep","dennis","firen","firzen","freeze","henry","hunter","jack","jan","john",
            "julian","justin","knight","louis","louisEX","mark","monk","rudolf","sorcerer","woody","criminal"}
names = sys.argv[1:] or sorted(os.path.basename(p)[:-6] for p in glob.glob(f"{DATA}/*-r.txt"))
for name in names:
    if name in FIGHTERS or name.startswith(("weapon", "broken", "etc", "_")):
        continue
    t = open(f"{DATA}/{name}-r.txt", encoding="latin1").read()
    F = {}
    for m in re.finditer(r"<f (\d+) (\S*)(.*?)f>", t, re.S):
        b = m.group(3)
        g = lambda k, s=b: (re.search(rf"\b{k} (-?\d+)", s) or [None, None])[1]
        hit = next((i for i in re.findall(r"<i (.*?)i>", b, re.S) if g("kind", i) == "0"), None)
        F[int(m.group(1))] = dict(label=m.group(2), state=g("state"), wait=int(g("wait") or 0), next=int(g("next") or 0),
                                  dvx=g("dvx"), hit=hit and (g("injury", hit), g("fall", hit), g("bdefend", hit), g("effect", hit)))
    out = []
    for s, f in sorted(F.items()):
        if f["label"] in ("-", "") or not f["hit"]:
            continue
        n, tick, seen, spans = s, 0, set(), []
        while n in F and n not in seen:
            seen.add(n); fr = F[n]
            key = (fr["state"], fr["hit"])
            if spans and spans[-1][2] == key:
                spans[-1][1] = tick + fr["wait"]
            else:
                spans.append([tick, tick + fr["wait"], key, fr["dvx"]])
            tick += fr["wait"] + 1
            n = fr["next"]
            if n in (999, 1000, 0):
                break
        hits = [sp for sp in spans if sp[2][1]]
        if len({sp[2] for sp in hits}) > 1:
            out.append((s, f["label"], spans))
    if out:
        print(name)
        for s, label, spans in out:
            print(f"  from frame {s} ({label}):")
            for a, b, (state, h), dvx in spans:
                what = f"injury {h[0]} fall {h[1]} bdefend {h[2]}" + (f" effect {h[3]}" if h[3] else "") if h else "no hit"
                print(f"    ticks {a}-{b}: state {state}, dvx {dvx}, {what}")
