"""Print an object's frames from a start frame along `next`: state, hit box (itr kind/effect), body box, spawns.

  python -I framechain.py henry_arrow2 30        the frames a super arrow plays once sent to frame 30
  python -I framechain.py freeze_column 100      the column mother Freeze's Down_punch spawns
  python -I framechain.py henry_wind 0 --all     every frame, not just the chain

Data: _res_data/<name>-r.txt in the game folder. `next` 999 loops to 0 for an object; 1000 removes it.
"""
import re, sys

DATA = r"C:/LF2-Remastered/LF2-Remastered(The Game)/resources/app/_res_data"
name, start = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 0
t = open(f"{DATA}/{name}-r.txt", encoding="latin1").read()
frames = {}
for m in re.finditer(r"<f (\d+) (\S*)(.*?)f>", t, re.S):
    b = m.group(3)
    g = lambda k: (re.search(rf"\b{k} (-?\d+)", b) or [None, None])[1]
    itr = [f"kind {re.search(r'kind (\d+)', i).group(1)}" + (f" effect {e.group(1)}" if (e := re.search(r'effect (\d+)', i)) else "")
           for i in re.findall(r"<i (.*?)i>", b, re.S)]
    ops = [f"spawns {re.search(r'oid (\d+)', o.group(0)).group(1)} at action {(re.search(r'action (\d+)', o.group(0)) or [0, 0])[1]}"
           + (" facing back" if re.search(r"facing 1\b", o.group(0)) else "") for o in re.finditer(r"<o .*?o>", b, re.S)]
    frames[int(m.group(1))] = dict(label=m.group(2), state=g("state"), wait=g("wait"), next=g("next"), itr=itr,
                                   bdy="<b " in b, ops=ops)
def show(n):
    f = frames[n]
    print(f"  {n:4d} {f['label']:<14} state {str(f['state']):<5} wait {str(f['wait']):<4} next {str(f['next']):<5} "
          f"hit [{'; '.join(f['itr']) or '-'}] body {'yes' if f['bdy'] else 'no '} {', '.join(f['ops'])}")
print(name)
if "--all" in sys.argv:
    for n in sorted(frames): show(n)
else:
    n, seen = start, set()
    while n in frames and n not in seen:
        seen.add(n); show(n); n = int(frames[n]["next"] or 1000)
    print(f"  -> {n}" + (" (removed)" if n == 1000 else " (loops to 0)" if n == 999 else ""))
