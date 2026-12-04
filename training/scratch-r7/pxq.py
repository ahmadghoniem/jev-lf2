"""python -I pxq.py "<exact text>" [--n K] [-C 300]
python -I pxq.py @<offset> [-C 300]
python -I pxq.py --doc <doc>"""
import sys

PX = r"C:/LF2-Remastered/LF2-Remastered(The Game)/resources/app/px.js"
args = sys.argv[1:]
ctx, n = 300, 5
if "-C" in args:
    i = args.index("-C"); ctx = int(args[i + 1]); del args[i:i + 2]
if "--n" in args:
    i = args.index("--n"); n = int(args[i + 1]); del args[i:i + 2]
s = open(PX, "rb").read().decode("latin1")
if args[0] == "--doc":
    import re
    bad = 0
    for q in re.findall(r"`([^`]+)`", open(args[1], encoding="utf8").read()):
        if re.match(r"(python|node|framechain|pxq|hold_timer|block_|rg |git )", q): continue
        if not re.search(r"[tea]\.Je\[|this\.|we\(e,|ZLbB\(|IgUc\(|==|&&|\|\||\)\{", q): continue
        if "<" in q and ">" in q and "this." not in q and ".Je[" not in q: continue
        k = s.count(q.replace("\\|", "|"))
        bad += k != 1
        print(f"{'ok ' if k == 1 else 'BAD'} {k} {q[:100]}")
    print(f"{bad} not found exactly once")
    sys.exit(1 if bad else 0)
q = args[0]
if q.startswith("@"):
    at = int(q[1:]); hits = [at]
else:
    hits, k = [], s.find(q)
    while k >= 0 and len(hits) < 1000:
        hits.append(k); k = s.find(q, k + 1)
    print(f"{len(hits)} match(es) for {q!r}")
for at in hits[:n]:
    print(f"--- @{at}")
    print(s[max(0, at - ctx):at + len(q) + ctx] if not q.startswith("@") else s[max(0, at - ctx):at + ctx])
