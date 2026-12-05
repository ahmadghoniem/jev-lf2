"""python -I make-confidence-25.py: confidence-25.html, how sure loop-head was of each pick in the 25 laptop games of
12-05, grouped by kind of move (the owner, 12-05: "i want to see how confidence looks like in real games")."""
import json, html, statistics as st
from collections import defaultdict, Counter

H = "C:/LF2-Remastered/jev-harness/runs"
OUT = "C:/LF2-Remastered/neon-plan/research/confidence-25.html"
runs = [json.loads(l) for l in open(f"{H}/paired-t5-loop.jsonl", encoding="utf-8")]
runs = [r for r in runs if r.get("run")]

GROUPS = [
    ("Shots (shoot)", lambda a: a == "shoot"),
    ("Specials", lambda a: a.startswith("special_")),
    ("Basic attacks", lambda a: a in {"punch", "punch_held", "dash_attack", "run_attack", "rush_attack", "jump_attack",
                                      "super_punch"}),
    ("Combo follow-ups (then_…)", lambda a: a.startswith("then_")),
    ("Waiting", lambda a: a == "wait"),
    ("Defence and backing off", lambda a: a in {"defend", "roll_away", "jump_back", "jump_up", "jump_over", "run_out",
                                                "land_dash_away"}),
    ("Closing in", lambda a: a in {"close_distance", "close_in", "run_in", "land_dash_toward"}),
    ("While knocked down (stay_down / flip_up)", lambda a: a in {"stay_down", "flip_up"}),
]
BUCKETS = [(0, .3, "under 30%"), (.3, .5, "30–50%"), (.5, .7, "50–70%"), (.7, .9, "70–90%"), (.9, 1.01, "90% or more")]


def group_of(a):
    return next((g for g, f in GROUPS if f(a)), "Other")


picks = defaultdict(list)
moves = defaultdict(list)
examples = defaultdict(list)
for r in runs:
    for l in open(f"{H}/{r['run']}/judgements.jsonl", encoding="utf-8"):
        j = json.loads(l)
        a = (j.get("answers") or {}).get("action") or {}
        if not a.get("choice") or a.get("confidence") is None:
            continue
        g = group_of(a["choice"])
        picks[g].append(a["confidence"])
        moves[a["choice"]].append(a["confidence"])
        pr = sorted((a.get("probabilities") or {}).items(), key=lambda kv: -kv[1])[:3]
        me = (j.get("state") or {}).get("me") or {}
        th = ((j.get("state") or {}).get("threats") or [{}])[0]
        examples[g].append({"c": a["confidence"], "who": f"{r['fighter']} v {r['vs']}", "tick": j.get("tick"),
                            "top": pr, "enemy": f"{th.get('doing', '?')}, {th.get('distance', '?')} away",
                            "me": me.get("stance", "?")})

allc = [c for v in picks.values() for c in v]
order = [g for g, _ in GROUPS if g in picks] + (["Other"] if "Other" in picks else [])


def pct(x):
    return f"{x * 100:.0f}%"


def bar(cs):
    n = len(cs)
    cnt = [sum(lo <= c < hi for c in cs) for lo, hi, _ in BUCKETS]
    cells = "".join(f'<span class="b b{i}" style="width:{100 * k / n:.2f}%" title="{BUCKETS[i][2]}: {k} picks ({100 * k / n:.0f}%)">'
                    f'{f"{100 * k / n:.0f}%" if k / n >= .07 else ""}</span>' for i, k in enumerate(cnt))
    return f'<div class="bar">{cells}</div>'


def ex_rows(g):
    xs = sorted(examples[g], key=lambda e: e["c"])
    pick = xs[:2] + xs[len(xs) // 2:len(xs) // 2 + 1] + xs[-2:] if len(xs) > 5 else xs
    out = []
    for e in pick:
        top = ", ".join(f"<b>{html.escape(k)}</b> {pct(v)}" if i == 0 else f"{html.escape(k)} {pct(v)}" for i, (k, v) in enumerate(e["top"]))
        out.append(f"<tr><td>{pct(e['c'])}</td><td>{html.escape(e['who'])}, tick {e['tick']}</td>"
                   f"<td>enemy {html.escape(str(e['enemy']))}</td><td>{top}</td></tr>")
    return "".join(out)


rows = []
for g in order:
    cs = picks[g]
    top = Counter({m: len(v) for m, v in moves.items() if group_of(m) == g}).most_common(4)
    tops = ", ".join(f"{html.escape(m)} {k} (median {pct(st.median(moves[m]))})" for m, k in top)
    rows.append(f"""<section><h3>{html.escape(g)} <span class="n">{len(cs):,} picks, {pct(len(cs) / len(allc))} of all;
median {pct(st.median(cs))}</span></h3>{bar(cs)}<p class="fine">Most picked: {tops}</p>
<details><summary>Example picks, least to most sure</summary><table><tr><th>Sure</th><th>Game</th><th>Enemy</th>
<th>Top three moves the model weighed</th></tr>{ex_rows(g)}</table></details></section>""")

legend = "".join(f'<span class="lg"><span class="sw b{i}"></span>{t}</span>' for i, (_, _, t) in enumerate(BUCKETS))
page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>How sure loop-head was, by kind of move</title>
<style>
 :root {{ --ink:#1d1d1f; --muted:#6b6b70; --line:#e3e3e8; }}
 body {{ font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); max-width: 980px; margin: 28px auto; padding: 0 20px; }}
 h1 {{ font-size: 22px; margin: 0 0 4px; }} h3 {{ font-size: 16px; margin: 22px 0 4px; }} .n {{ color: var(--muted); font-weight: 400; font-size: 14px; }}
 .blurb, .fine {{ color: var(--muted); }} .fine {{ font-size: 13px; margin: 4px 0; }}
 .bar {{ display: flex; height: 26px; border-radius: 6px; overflow: hidden; border: 1px solid var(--line); }}
 .b {{ display: block; height: 100%; font-size: 12px; line-height: 26px; text-align: center; color: #fff; }}
 .b0 {{ background: #c92a2a; }} .b1 {{ background: #e8590c; }} .b2 {{ background: #f59f00; color: #1d1d1f; }} .b3 {{ background: #74b816; }} .b4 {{ background: #2b8a3e; }}
 .lg {{ margin-right: 14px; font-size: 13px; }} .sw {{ display: inline-block; width: 12px; height: 12px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }}
 table {{ border-collapse: collapse; margin: 6px 0; }} td, th {{ border-bottom: 1px solid var(--line); padding: 4px 8px; font-size: 13px; text-align: left; }}
 th {{ color: var(--muted); font-weight: 600; }} summary {{ cursor: pointer; font-size: 13px; color: var(--muted); }}
</style></head><body>
<h1>How sure loop-head was of its picks, by kind of move</h1>
<p class="blurb">All {len(allc):,} answers loop-head (step 100) gave in the 25 laptop games of 12-05. "Sure" is the share
of the model's weight its top move got: 90% means it put nearly everything on that move, 30% means it was split
between several. Median over every pick: {pct(st.median(allc))}. On its own training examples it was about 97% sure.</p>
<p>{legend}</p>
<h3>All picks <span class="n">{len(allc):,}; median {pct(st.median(allc))}</span></h3>{bar(allc)}
{''.join(rows)}
<p class="fine">Built by <code>neon-plan/research/make-confidence-25.py</code> from each game's <code>judgements.jsonl</code>
(the runs in <code>jev-harness/runs/paired-t5-loop.jsonl</code>).</p>
</body></html>"""
open(OUT, "w", encoding="utf-8").write(page)
print(OUT, len(allc), "picks;", {g: (len(picks[g]), round(st.median(picks[g]), 2)) for g in order})
