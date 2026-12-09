"""python -I training/scratch-r7/hide_cases_html.py  (after hide_cases.mjs) -> training/research/hide-cases.html
Round 3's hide on real saved asks, one card per reason, with the game's own sprites and a tick timeline."""
import base64, html, io, json, re
from PIL import Image

APP = "C:/LF2-Remastered/LF2-Remastered(The Game)/resources/app"
HERE = "C:/LF2-Remastered/jev-harness/training/scratch-r7"
OUT = "C:/LF2-Remastered/jev-harness/training/research/hide-cases.html"
cases = json.load(open(f"{HERE}/local-results/hide-cases.json", encoding="utf8"))

_frames = {}
def frames(name):
    if name not in _frames:
        t = open(f"{APP}/_res_data/{name}-r.txt", encoding="latin1").read()
        out = {}
        for m in re.finditer(r"<f (\d+) (\S*)(.*?)f>", t, re.S):
            b = m.group(3)
            out[int(m.group(1))] = dict(name=m.group(2), pic=int(re.search(r"\bpic (-?\d+)", b).group(1)),
                                        body="<b " in b or "bdy:" in b, state=int((re.search(r"\bstate (\d+)", b) or [0, 0])[1]))
        _frames[name] = out
    return _frames[name]

def sprite(name, frame, flip=False, scale=1.0):
    pic = frames(name)[frame]["pic"]
    meta = json.load(open(f"{APP}/_res_pngs/sys/{name}-r_{pic // 70}.json", encoding="utf8"))["frames"]
    rects = sorted(meta.items(), key=lambda kv: int(re.search(r"-(\d+)\.png$", kv[0]).group(1)))
    f = rects[pic % 70][1]["frame"]
    im = Image.open(f"{APP}/_res_pngs/sys/{name}-r_{pic // 70}.png").convert("RGBA").crop((f["x"], f["y"], f["x"] + f["w"], f["y"] + f["h"]))
    if flip: im = im.transpose(Image.FLIP_LEFT_RIGHT)
    im = im.resize((int(im.width * scale), int(im.height * scale)), Image.NEAREST)
    b = io.BytesIO(); im.save(b, "PNG")
    return "data:image/png;base64," + base64.b64encode(b.getvalue()).decode()

PLAIN = {
    "falling_arrives_after_land": "The enemy is in the air on its way down and lands in {lands} ticks. Once it lands it lies with no body box, so anything that gets there later passes through. Every attack below would arrive after the landing.",
    "falling_weak_fall": "The enemy is falling. The game skips a falling body for any hit with fall 40 or less, so these light hits pass through it even when they'd arrive in time.",
    "lying_or_boxless": "The enemy lies on the ground. A lying body has no body box, so every hit passes through until it gets up. The model picked a follow-up punch here.",
    "rising_arrives_before_hittable": "The enemy is getting up. The get-up blink makes it unhittable for {hit} more ticks, so an attack that gets there sooner passes through.",
    "kept": "The enemy is falling and lands in {lands} ticks, but these attacks are strong enough (fall over 40) and get there before the landing, so they stay on the menu: this is a juggle. The light hits are hidden.",
}

def arrival(text):
    m = re.search(r"(?:gets there|hits) (?:about )?(\d+) ticks after the keys", text or "")
    return int(m.group(1)) if m else None

def timeline(c):
    w = c["window"]; limit = w.get("landsIn") or w.get("hittableIn") or 0
    marks = []
    for h in c["hidden"]:
        m = re.search(r"arrives in (\d+)", h["because"])
        if m: marks.append((int(m.group(1)), h["option"], "hid"))
    for k, v in c["kept"].items():
        a = arrival(v)
        if a is not None: marks.append((a + 3, k, "kept"))
    if not marks and not limit: return ""
    top = max([limit] + [m[0] for m in marks if m[0] < 200]) * 1.15 + 5
    x = lambda t: min(100, 100 * t / top)
    line = "lands" if w.get("falling") else "hittable"
    out = [f'<div class="tl"><div class="axis"></div>']
    if limit: out.append(f'<div class="limit" style="left:{x(limit):.1f}%"><span>{line} at {limit}</span></div>')
    for i, (t, k, cls) in enumerate(sorted(marks)):
        out.append(f'<div class="mark {cls}" style="left:{x(t):.1f}%;top:{28 + (i % 7) * 18}px" title="{k}: {t} ticks">{html.escape(k)} {t if t < 200 else "151+"}</div>')
    out.append("</div>")
    return "".join(out)

cards = []
for c in cases:
    me, foe = c["fighter"].lower(), c["foe"].lower()
    w = c["window"]
    plain = PLAIN[c["why"]].format(lands=w.get("landsIn"), hit=w.get("hittableIn"))
    hid = "".join(f"<li><b>{html.escape(h['option'])}</b>: {html.escape(h['because'])}</li>" for h in c["hidden"])
    kept = "".join(f"<li><b>{html.escape(k)}</b>: {html.escape(v[:230])}{'…' if len(v) > 230 else ''}</li>" for k, v in c["kept"].items()) or "<li>none</li>"
    gap = min(c["gap"], 380)
    fr = frames(foe)[c["foeFrame"]]
    cards.append(f"""
<section class="card {c['why']}">
  <h2>{html.escape(c['label'])}</h2>
  <p class="src">{c['fighter']} vs {c['foe']}, game {c['run']}, tick {c['tick']}. Enemy frame {c['foeFrame']} ({fr['name'] or 'unnamed'}, state {fr['state']}, body box: {'yes' if fr['body'] else 'no'}), {c['gap']} away. The model picked <b>{html.escape(str(c['picked']))}</b>.</p>
  <div class="stage"><img src="{sprite(me, c['myFrame'])}" style="left:20px"><img src="{sprite(foe, c['foeFrame'], flip=True)}" style="left:{40 + gap * 1.1:.0f}px;bottom:{18 - c['foeY']:.0f}px"><div class="floor"></div><span class="dist" style="left:{60 + gap * 0.5:.0f}px">{c['gap']} away</span></div>
  <p class="plain">{html.escape(plain)}</p>
  {timeline(c)}
  <div class="cols"><div><h3>Hidden ({len(c['hidden'])})</h3><ul>{hid}</ul></div><div><h3>Attacks still on the menu</h3><ul>{kept}</ul></div></div>
</section>""")

strip = []
for f in [180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 230, 231, 219]:
    F = frames("davis")[f]
    strip.append(f'<figure class="{"body" if F["body"] else "nobody"}"><img src="{sprite("davis", f, scale=0.8)}"><figcaption>{f}<br>{"body" if F["body"] else "no body"}</figcaption></figure>')

page = f"""<!doctype html><meta charset="utf-8"><title>Round 3: attacks hidden because they can't land</title>
<style>
body{{font:15px/1.5 system-ui,sans-serif;background:#14161a;color:#e6e6e6;max-width:1050px;margin:24px auto;padding:0 16px}}
h1{{font-size:22px}} h2{{margin:0 0 4px;font-size:18px}} h3{{font-size:14px;margin:6px 0;color:#aab}}
.card{{background:#1d2026;border-radius:10px;padding:16px 18px;margin:18px 0;border-left:5px solid #c55}}
.card.kept{{border-left-color:#4b8}} .src{{color:#99a;font-size:13px;margin:0 0 8px}}
.stage{{position:relative;height:210px;background:linear-gradient(#262a33,#1a1d23);border-radius:6px;overflow:hidden}}
.stage img{{position:absolute;bottom:18px;image-rendering:pixelated}} .floor{{position:absolute;bottom:0;left:0;right:0;height:18px;background:#3a3326}}
.dist{{position:absolute;top:8px;color:#889;font-size:12px}} .plain{{font-size:15px;background:#232731;padding:8px 10px;border-radius:6px}}
.tl{{position:relative;height:160px;margin:8px 0}} .axis{{position:absolute;top:20px;left:0;right:0;height:2px;background:#556}}
.limit{{position:absolute;top:6px;bottom:0;border-left:2px dashed #fc6}} .limit span{{position:absolute;top:-4px;left:4px;color:#fc6;font-size:12px;white-space:nowrap}}
.mark{{position:absolute;font-size:11px;padding:1px 5px;border-radius:4px;white-space:nowrap;transform:translateX(-2px)}}
.mark.hid{{background:#5a2626;color:#fbb}} .mark.kept{{background:#1f4a35;color:#bfe}}
.cols{{display:grid;grid-template-columns:1fr 1fr;gap:14px;font-size:13px}} ul{{margin:0;padding-left:18px}}
.strip{{display:flex;gap:6px;flex-wrap:wrap}} figure{{margin:0;text-align:center;font-size:11px;background:#1d2026;padding:4px;border-radius:6px}}
figure.nobody{{outline:2px solid #c55}} figure.body{{outline:2px solid #4b8}} figure img{{image-rendering:pixelated;height:70px}}
</style>
<h1>Attacks hidden because they can't land (Neon round 3), on real saved asks</h1>
<p>Each card is one question from the 25 loop-head games, re-offered through today's code. Red cards: what the hide removed and why. The green card: a mid-air juggle that stays. The timeline puts each attack's arrival (ticks after the question) against the moment the enemy lands or becomes hittable; an arrival after a landing, or before the get-up blink ends, passes through.</p>
<h3>Which of Davis's knockdown frames can be hit (green: body box, red: none)</h3>
<div class="strip">{''.join(strip)}</div>
<p style="font-size:13px;color:#99a">Falling frames 180-183 and 186-189 have a body box; 184-185, 190-191 and lying 230-231 have none. Frame 219 is getting up: it has a body box, but the get-up blink skips every hit for 15 ticks. Every fighter's frames follow the same pattern.</p>
{''.join(cards)}
<p style="color:#778;font-size:12px">Built by training/scratch-r7/hide_cases.mjs and hide_cases_html.py from jev-harness/runs.</p>
"""
open(OUT, "w", encoding="utf8").write(page)
print("wrote", OUT, len(page) // 1024, "KB")
