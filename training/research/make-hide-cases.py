"""python -I neon-plan/research/make-hide-cases.py -> neon-plan/research/hide-cases.html
Step 2 of rebuilding hide-cases.html (step 1: make-hide-cases.mjs, run from jev-harness/).

Turns hide-cases-timeline.json into a self-contained animated page: per case, a stage
that draws both fighters (and any flying balls) at their real saved positions frame by
frame, with a play/pause/step/scrub timeline. The panel shows only what applies at the
current tick: the ask at that tick (if any), its menu, and what the downed-enemy hide
removed and why. No full hidden list up front.

Vertical convention (ticks.jsonl carries only foe-relative dy = foe.y - me.y, up is
negative): me.y = 0 while me is grounded, else foe is assumed grounded (foe.y = 0) and
me.y = -dy. Both-airborne ticks are rare in these windows; the assumption is logged.
"""
import base64, html, io, json, re

from PIL import Image

ROOT = "C:/LF2-Remastered"
APP = f"{ROOT}/LF2-Remastered(The Game)/resources/app"
HERE = f"{ROOT}/neon-plan/research"
OUT = f"{HERE}/hide-cases.html"
DATA = f"{HERE}/hide-cases-timeline.json"
PRE, POST = 20, 60

AIRBORNE_ME = {"in_the_air"}

PLAIN = {
    "falling_arrives_after_land": "While the enemy falls, an attack that would arrive after it lands is hidden: there is no body to hit by then.",
    "falling_weak_fall": "While the enemy falls, hits with fall 40 or less are hidden: the game skips a falling body for light hits.",
    "lying_or_boxless": "While the enemy lies knocked down it has no body box, so every attack is hidden until it gets up.",
    "rising_arrives_before_hittable": "While the enemy rises, the get-up blink leaves it unhittable for a few more ticks; an attack that gets there sooner is hidden.",
    "kept": "Strong hits (fall over 40) that arrive before the landing stay on the menu: a juggle. Scrub to the focal tick to see which ones.",
}

_frames = {}
def frames(name):
    name = name.lower()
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

cases = json.load(open(DATA, encoding="utf8"))
both_air = 0
sprites, js_cases = {}, []
for c in cases:
    me_name, foe_name = c["fighter"], None
    xs = []
    ticks = []
    for t in c["ticks"]:
        foe_name = foe_name or t["foe"]["name"]
        me_x = t["me"]["x"]
        foe_x = me_x + t["foe"]["dx"]
        if t["me"]["doing"] in AIRBORNE_ME and t["foe"]["dy"] != 0:
            me_y, foe_y = -t["foe"]["dy"], 0
            if t["foe"]["doing"] == "falling": both_air += 1
        else:
            me_y, foe_y = 0, t["foe"]["dy"]
        balls = []
        for b in t["balls"]:
            balls.append({"name": b["name"], "x": me_x + b["dx"], "y": me_y + b["dy"], "side": b["side"]})
        xs += [me_x, foe_x] + [b["x"] for b in balls]
        ticks.append({"t": t["t"], "me": {**t["me"], "x": me_x, "y": me_y},
                      "foe": {**t["foe"], "x": foe_x, "y": foe_y}, "balls": balls,
                      "ask": t["t"] in c["asks"] or str(t["t"]) in c["asks"]})
    x0, x1 = min(xs), max(xs)
    if x1 == x0: x1 = x0 + 1
    for t in ticks:
        for side in ("me", "foe"):
            t[side]["left"] = round(4 + 92 * (t[side]["x"] - x0) / (x1 - x0), 2)
            t[side]["up"] = -t[side]["y"]
        for b in t["balls"]:
            b["left"] = round(4 + 92 * (b["x"] - x0) / (x1 - x0), 2)
            b["up"] = -b["y"]
    foe_name = foe_name or c["foe"]
    for t in ticks:
        for who, nm in (("me", me_name), ("foe", foe_name)):
            key = f"{nm}:{t[who]['frame']}"
            if key not in sprites:
                try: sprites[key] = sprite(nm.lower(), t[who]["frame"])
                except KeyError: print("missing sprite", key)
    asks = {str(k): v for k, v in c["asks"].items()}
    js_cases.append({"label": c["label"], "why": c["why"], "plain": PLAIN[c["why"]],
                     "run": c["run"], "tick": c["tick"], "fighter": me_name, "foe": foe_name,
                     "picked": c["picked"], "ticks": ticks, "asks": asks})
print("both-airborne ticks (foe drawn grounded):", both_air)

strip = []
for f in [180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 230, 231, 219]:
    F = frames("davis")[f]
    strip.append(f'<figure class="{"body" if F["body"] else "nobody"}"><img src="{sprite("davis", f, scale=0.8)}"><figcaption>{f}<br>{"body" if F["body"] else "no body"}</figcaption></figure>')

blob = json.dumps({"cases": js_cases, "sprites": sprites}, separators=(",", ":")).replace("</", "<\\/")
page = f"""<!doctype html><meta charset="utf-8"><title>Hide cases: tick-by-tick timeline</title>
<style>
body{{font:15px/1.5 system-ui,sans-serif;background:#14161a;color:#e6e6e6;max-width:1050px;margin:24px auto;padding:0 16px}}
h1{{font-size:22px}} h2{{margin:0 0 4px;font-size:18px}} h3{{font-size:14px;margin:14px 0 6px;color:#aab}}
.src{{color:#99a;font-size:13px;margin:0 0 8px}} .plain{{font-size:15px;background:#232731;padding:8px 10px;border-radius:6px}}
.picker{{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}} .picker button{{background:#2a3040;color:#dde;border:1px solid #445;border-radius:6px;padding:6px 10px;font-size:13px;cursor:pointer}}
.picker button.on{{background:#3d5a3d;border-color:#4b8}} .picker button.focal{{border-style:double}}
.stage{{position:relative;height:300px;background:linear-gradient(#262a33,#1a1d23);border-radius:6px;overflow:hidden}}
.stage img.fighter{{position:absolute;bottom:18px;transform:translateX(-50%);image-rendering:pixelated;height:96px}}
.stage img.fighter.flip{{transform:translateX(-50%) scaleX(-1)}}
.tag{{position:absolute;transform:translate(-50%,0);font-size:11px;background:#000a;padding:1px 6px;border-radius:4px;white-space:nowrap}}
.ball{{position:absolute;width:9px;height:9px;border-radius:50%;transform:translate(-50%,50%);border:1px solid #000}}
.ball.ours{{background:#5c5}} .ball.foe{{background:#c55}} .ball.none{{background:#999}}
.floor{{position:absolute;bottom:0;left:0;right:0;height:18px;background:#3a3326}}
.ctrl{{display:flex;gap:8px;align-items:center;margin:10px 0;flex-wrap:wrap}}
.ctrl button{{background:#2a3040;color:#dde;border:1px solid #445;border-radius:6px;padding:4px 12px;font-size:14px;cursor:pointer}}
.ctrl input[type=range]{{flex:1;min-width:200px}} .tickread{{font-variant-numeric:tabular-nums;font-size:14px;min-width:230px}}
.marks{{position:relative;height:22px;margin:0 0 4px}} .marks a{{position:absolute;top:0;width:8px;height:8px;border-radius:50%;background:#567;transform:translateX(-50%)}}
.marks a.ask{{background:#fc6}} .marks a.focal{{background:#f66;width:11px;height:11px;top:-1px}}
.panel{{background:#1d2026;border-radius:6px;padding:12px 14px;font-size:13px;min-height:120px}}
.panel .picked{{background:#1f4a35;border-radius:4px;padding:1px 8px}} .panel .noask{{color:#889}}
.panel ul{{margin:4px 0 8px;padding-left:18px}} .panel li.hid{{color:#fbb}} .panel li .opt{{font-weight:bold}}
.panel details{{color:#99a}} .panel summary{{cursor:pointer}}
.strip{{display:flex;gap:6px;flex-wrap:wrap}} figure{{margin:0;text-align:center;font-size:11px;background:#1d2026;padding:4px;border-radius:6px}}
figure.nobody{{outline:2px solid #c55}} figure.body{{outline:2px solid #4b8}} figure img{{image-rendering:pixelated;height:70px}}
</style>
<h1>Downed-enemy hide, tick by tick</h1>
<p>Each case is one saved question from the 25 loop-head games, re-offered through today's code, with the fighters drawn
from the saved ticks {PRE} before to {POST} after the question. Scrub the timeline: the stage and the panel follow it.
The panel shows only what applies at the current tick &mdash; the ask at that tick (if any), its menu, and what the hide
removed and why. Enemy heights use the saved relative dy (up is negative); when our fighter is airborne the enemy is drawn grounded.</p>
<h3>Which of Davis's knockdown frames can be hit (green: body box, red: none)</h3>
<div class="strip">{''.join(strip)}</div>
<p style="font-size:13px;color:#99a">Falling frames 180-183 and 186-189 have a body box; 184-185, 190-191 and lying 230-231 have none. Frame 219 is getting up: it has a body box, but the get-up blink skips every hit for 15 ticks. Every fighter's frames follow the same pattern.</p>
<div class="picker" id="picker"></div>
<h2 id="title"></h2>
<p class="src" id="src"></p>
<p class="plain" id="plain"></p>
<div class="stage" id="stage"><div class="floor"></div></div>
<div class="ctrl">
<button id="play">&#9654; play</button><button id="back">&larr; tick</button><button id="fwd">tick &rarr;</button>
<input type="range" id="scrub" min="0" value="0" step="1"><span class="tickread" id="tickread"></span>
</div>
<div class="marks" id="marks"></div>
<div class="panel" id="panel"></div>
<p style="color:#778;font-size:12px">Built by neon-plan/research/make-hide-cases.mjs (motion + re-offered asks from jev-harness/runs) and make-hide-cases.py (sprites + this page). Hide reasons come from hitBarFor in jev-harness/src/state/options.mjs; the lying-only scope of targetDown from jev-harness/src/executor/policies.mjs.</p>
<script type="application/json" id="data">{blob}</script>
<script>
const {{cases: CASES, sprites: SPR}} = JSON.parse(document.getElementById('data').textContent);
let ci = 0, ti = 0, timer = null;
const $ = (id) => document.getElementById(id);
const picker = $('picker'), stage = $('stage'), panel = $('panel'), scrub = $('scrub'), tickread = $('tickread'), marks = $('marks'), playBtn = $('play');
CASES.forEach((c, i) => {{
  const b = document.createElement('button');
  b.textContent = (i + 1) + '. ' + c.label;
  b.onclick = () => selectCase(i);
  picker.appendChild(b);
}});
function selectCase(i) {{
  ci = i; stop();
  const c = CASES[ci];
  ti = Math.max(0, c.ticks.findIndex((t) => t.t === c.tick));
  [...picker.children].forEach((b, j) => b.classList.toggle('on', j === ci));
  $('title').textContent = c.label;
  $('src').textContent = `${{c.fighter}} vs ${{c.foe}}, game ${{c.run}}; focal question at tick ${{c.tick}} (picked ${{c.picked}}). ${{c.ticks.length}} ticks, ${{Object.keys(c.asks).length}} questions.`;
  $('plain').textContent = c.plain;
  scrub.max = c.ticks.length - 1;
  marks.innerHTML = '';
  c.ticks.forEach((t, j) => {{
    if (!t.ask) return;
    const a = document.createElement('a');
    a.style.left = (100 * j / (c.ticks.length - 1)) + '%';
    if (t.t === c.tick) a.classList.add('focal');
    else a.classList.add('ask');
    a.title = 'tick ' + t.t + (t.t === c.tick ? ' (focal question)' : ' (question)');
    a.href = '#';
    a.onclick = (e) => {{ e.preventDefault(); ti = j; render(); }};
    marks.appendChild(a);
  }});
  render();
}}
function esc(s) {{ return String(s).replace(/[&<>"]/g, (m) => ({{'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}}[m])); }}
function render() {{
  const c = CASES[ci], t = c.ticks[ti];
  scrub.value = ti;
  const ask = c.asks[t.t];
  tickread.textContent = 'tick ' + t.t + (t.t === c.tick ? ' (focal)' : '') + (ask ? ' · asked: ' + ask.action : ' · no question');
  stage.querySelectorAll('.fighter,.tag,.ball').forEach((e) => e.remove());
  for (const side of ['me', 'foe']) {{
    const f = t[side], name = side === 'me' ? c.fighter : f.name;
    const img = document.createElement('img');
    img.className = 'fighter' + (f.facing === 'left' ? ' flip' : '');
    img.src = SPR[name + ':' + f.frame] || '';
    img.alt = name + ' frame ' + f.frame;
    img.title = name + ' frame ' + f.frame + ' (' + f.doing + ')';
    img.style.left = f.left + '%';
    img.style.bottom = (18 + f.up) + 'px';
    stage.appendChild(img);
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = name + ' · ' + f.doing + ' · ' + f.frame;
    tag.style.left = f.left + '%';
    tag.style.bottom = (18 + f.up + 100) + 'px';
    stage.appendChild(tag);
  }}
  for (const b of t.balls) {{
    const d = document.createElement('span');
    d.className = 'ball ' + (b.side === 'ours' ? 'ours' : b.side === 'foe' ? 'foe' : 'none');
    d.title = b.name;
    d.style.left = b.left + '%';
    d.style.bottom = (18 + b.up) + 'px';
    stage.appendChild(d);
  }}
  const gap = Math.abs(t.foe.x - t.me.x);
  let h = `<div>tick ${{t.t}}: ${{esc(c.fighter)}} (${{esc(t.me.doing)}}, frame ${{t.me.frame}}) vs ${{esc(t.foe.name)}} (${{esc(t.foe.doing)}}, frame ${{t.foe.frame}}), ${{gap}} apart.</div>`;
  if (!ask) {{
    h += '<p class="noask">No question this tick &mdash; the game is animating between asks. Step or scrub to a gold dot for a question.</p>';
  }} else {{
    const w = ask.window || {{}};
    const line = w.lying ? 'lying (no body box)' : w.falling ? `falling, lands in ${{w.landsIn}}` : w.rising ? `rising, hittable in ${{w.hittableIn}}` : 'standing';
    h += `<div>Enemy: ${{esc(line)}}. Model picked <span class="picked">${{esc(ask.action)}}</span>${{ask.menu[ask.action] === undefined ? ' (not on today\\u2019s menu)' : ''}}</div>`;
    const hidden = ask.hidden.map((x) => `<li class="hid"><span class="opt">${{esc(x.option)}}</span>: ${{esc(x.because)}}</li>`).join('');
    h += `<h3>Hidden by the downed-enemy hide (${{ask.hidden.length}})</h3><ul>${{hidden || '<li>none</li>'}}</ul>`;
    const menu = Object.entries(ask.menu).map(([k, v]) => `<li><span class="opt">${{esc(k)}}</span>: ${{esc(v)}}</li>`).join('');
    h += `<h3>On the menu (${{Object.keys(ask.menu).length}})</h3><ul>${{menu}}</ul>`;
    const atk = Object.keys(ask.kept);
    h += `<div>Attacks still offered: ${{atk.length ? atk.map(esc).join(', ') : 'none &mdash; every attack is hidden or has no plan from here'}}.</div>`;
    if (ask.other.length) {{
      const o = ask.other.map((x) => `<li><span class="opt">${{esc(x.option)}}</span> [${{esc(x.rule)}}]: ${{esc(x.because)}}</li>`).join('');
      h += `<details><summary>Not offered for other reasons (${{ask.other.length}})</summary><ul>${{o}}</ul></details>`;
    }}
  }}
  panel.innerHTML = h;
}}
function step(d) {{ const c = CASES[ci]; ti = Math.min(c.ticks.length - 1, Math.max(0, ti + d)); render(); }}
function stop() {{ if (timer) {{ clearInterval(timer); timer = null; playBtn.innerHTML = '&#9654; play'; }} }}
$('back').onclick = () => {{ stop(); step(-1); }};
$('fwd').onclick = () => {{ stop(); step(1); }};
scrub.oninput = () => {{ stop(); ti = +scrub.value; render(); }};
playBtn.onclick = () => {{
  if (timer) return stop();
  playBtn.innerHTML = '&#10074;&#10074; pause';
  timer = setInterval(() => {{
    const c = CASES[ci];
    if (ti >= c.ticks.length - 1) return stop();
    ti++; render();
  }}, 240);
}};
document.addEventListener('keydown', (e) => {{
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
  if (e.key === 'ArrowLeft') {{ stop(); step(-1); }}
  if (e.key === 'ArrowRight') {{ stop(); step(1); }}
  if (e.key === ' ') {{ e.preventDefault(); playBtn.onclick(); }}
}});
selectCase(0);
</script>
"""
open(OUT, "w", encoding="utf8").write(page)
print("wrote", OUT, len(page) // 1024, "KB,", len(sprites), "sprites,", sum(len(c["ticks"]) for c in js_cases), "ticks")
