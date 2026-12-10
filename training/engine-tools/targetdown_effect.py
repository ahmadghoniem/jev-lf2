"""python -I targetdown_effect.py: what the targetDown filter hides in real games and what it saves (the owner, 12-05:
"if it ain't saving much we could remove it ... analyze this filter and it's effect into the recent 25 game")."""
import json, glob, collections, statistics as st, sys
H = "C:/LF2-Remastered/jev-harness/runs"
loop = {json.loads(l).get("run") for l in open(f"{H}/paired-t5-loop.jsonl", encoding="utf-8")} - {None}
def runs(sel):
    for d in sorted(glob.glob(f"{H}/2026-12-0*")):
        name = d.replace("\\", "/").rsplit("/", 1)[-1]
        if sel(name):
            f = f"{d}/judgements.jsonl"
            try: yield name, [json.loads(l) for l in open(f, encoding="utf-8")]
            except FileNotFoundError: pass
def report(label, sel):
    c = collections.Counter(); hidden = collections.Counter(); acts = collections.defaultdict(collections.Counter)
    tok_per_char, lat = [], []
    opt_len = collections.defaultdict(list); hid_chars = collections.defaultdict(list); reopen = collections.Counter()
    nruns = 0
    for name, J in runs(sel):
        nruns += 1
        for r in J:
            crit = (r.get("criteria") or {}).get("action") or {}
            for k, v in crit.items(): opt_len[k].append(len(v))
        for i, r in enumerate(J):
            g = r.get("gates") or {}
            if r.get("source") not in (None, "student") and not r.get("answers"): continue
            c["asks"] += 1
            crit = (r.get("criteria") or {}).get("action") or {}
            n_in = (r.get("usage") or {}).get("input_tokens")
            chars = len(json.dumps(r.get("state"))) + sum(len(v) + len(k) for k, v in crit.items())
            if n_in: tok_per_char.append(n_in / chars)
            if n_in and r.get("latencyMs"): lat.append((n_in, r["latencyMs"]))
            if not g.get("targetDown"): continue
            why = g.get("enemyDoing") or "?"
            c[why] += 1
            h = [w["option"] for w in r.get("withheld") or [] if w.get("rule") == "targetDown"]
            hidden[why] += len(h)
            hid_chars[why].append(sum(st.median(opt_len[o]) for o in h if opt_len[o]))
            acts[why][r.get("action")] += 1
            nxt = next((x for x in J[i + 1:i + 2]), None)
            if nxt and nxt["tick"] - r["tick"] <= 15:
                reopen[why, "open" if not (nxt.get("gates") or {}).get("targetDown") else "still"] += 1
    if not c["asks"]: return
    tpc = st.median(tok_per_char)
    lat.sort(); lo = [ms for n, ms in lat if n < st.median([n for n, _ in lat])]; hi = [ms for n, ms in lat if n >= st.median([n for n, _ in lat])]
    xs = [n for n, _ in lat]; ys = [ms for _, ms in lat]; mx, my = st.mean(xs), st.mean(ys)
    slope = sum((x - mx) * (y - my) for x, y in lat) / max(sum((x - mx) ** 2 for x in xs), 1)
    print(f"\n== {label}: {nruns} games, {c['asks']} asks; about {tpc:.2f} tokens per character; latency rises {slope * 1000:.1f} ms per 1,000 tokens")
    for why in ("knocked_down", "in_the_air"):
        n = c[why]
        if not n: continue
        toks = st.median(hid_chars[why]) * tpc
        print(f"  {why}: {n} asks ({n / c['asks']:.1%}); hides {hidden[why] / n:.1f} moves an ask, about {toks:.0f} tokens"
              f" (~{toks * slope:.0f} ms); next ask within 15 ticks: {reopen[why, 'open']} hittable again, {reopen[why, 'still']} not")
        print(f"    the model then chose: {acts[why].most_common(6)}")
report("the 25 loop-head games (12-05)", lambda n: n in loop)
report("every game since 12-01 (local student)", lambda n: n >= "2026-12-01")
