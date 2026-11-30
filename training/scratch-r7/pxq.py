"""Print px.js around a search string or a byte offset, so an engine claim can be checked without trusting offsets.

  python -I pxq.py "<exact text>" [--n K] [-C 300]    every match (up to K), with byte offset and context
  python -I pxq.py @906497 [-C 300]                   context around a byte offset
  python -I pxq.py --doc ../clashes/engine-proofs.md  every px.js quote in a doc: found exactly once, or not

px.js is one minified bundle; it is read as latin1, so offsets are byte offsets (the same as `node -e` with latin1).
"""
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
        # a code quote: engine names or JS operators, not a shell command or a data word
        if re.match(r"(python|node|framechain|pxq|hold_timer|block_|rg |git )", q): continue
        if not re.search(r"[tea]\.Je\[|this\.|we\(e,|ZLbB\(|IgUc\(|==|&&|\|\||\)\{", q): continue
        if "<" in q and ">" in q and "this." not in q and ".Je[" not in q: continue  # a paraphrase with <placeholders>
        k = s.count(q.replace("\\|", "|"))  # markdown tables escape | as \|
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
