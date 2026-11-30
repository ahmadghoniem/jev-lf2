# Builds dodge-up-down.html: Davis's dodge_up / dodge_down, drawn from the game's own sprite sheet.
#   python C:/LF2-Remastered/neon-plan/make-dodge-html.py
import base64, io
from PIL import Image

GAME = 'C:/LF2-Remastered/LF2-Remastered(The Game)/resources/app'
OUT = 'C:/LF2-Remastered/neon-plan/dodge-up-down.html'
sheet = Image.open(f'{GAME}/_res_pngs/sys/davis-r_0.png')

def pic(n):
    x, y = (n % 10) * 270, (n // 10) * 270
    buf = io.BytesIO()
    sheet.crop((x, y, x + 269, y + 269)).save(buf, 'PNG')
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()

# Frame id -> picture, from davis-r.txt: 0 standing (pic 0), 5-8 walking (pics 4-7).
pics = {0: pic(0), 5: pic(4), 6: pic(5), 7: pic(6), 8: pic(7)}
js_pics = ',\n'.join(f'  {k}: "{v}"' for k, v in pics.items())

html = r'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>dodge_up / dodge_down (Davis)</title>
<style>
  body { font: 15px/1.5 system-ui, sans-serif; background: #16181d; color: #e6e6e6; margin: 24px auto; max-width: 1100px; padding: 0 16px; }
  h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 17px; margin: 28px 0 8px; }
  p, li { color: #c8c8c8; } code { background: #262a33; padding: 1px 5px; border-radius: 4px; }
  .row { display: flex; gap: 20px; flex-wrap: wrap; }
  .panel { background: #1f232b; border: 1px solid #333a46; border-radius: 10px; padding: 12px; }
  .panel h3 { margin: 0 0 6px; font-size: 16px; }
  canvas { background: #2a3040; border-radius: 6px; display: block; }
  .controls { margin: 14px 0; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  button { background: #2f3644; color: #e6e6e6; border: 1px solid #46506a; border-radius: 6px; padding: 5px 12px; cursor: pointer; }
  button.on { background: #4a6fd0; border-color: #6b8ce6; }
  .strip { display: flex; gap: 8px; flex-wrap: wrap; }
  .cell { background: #2a3040; border-radius: 6px; text-align: center; padding: 4px 4px 6px; font-size: 13px; }
  .cell img { width: 120px; height: 120px; image-rendering: pixelated; display: block; }
  .muted { color: #8a93a6; font-size: 13px; }
</style></head><body>
<h1><code>dodge_up</code> and <code>dodge_down</code>, shown with Davis</h1>
<p>Each one is just <b>holding the Up or Down key</b>. The fighter walks along the depth of the stage (up or down the screen) without turning: he keeps facing the way he faced. It uses the ordinary walking frames, so it is not a special move and costs no MP. Today only the reflexes press these keys: the <b>lane dodge</b> (a star, ball or thrown weapon is coming along our line) and the <b>fire step</b> (we're standing in Firen's ground fire). They have never been options on the model's menu.</p>

<div class="controls">
  <button id="play" class="on">Pause</button>
  <span class="muted">Speed:</span>
  <button data-speed="1" class="on">real time</button><button data-speed="0.5">half</button><button data-speed="0.2">1/5</button>
  <span class="muted">Facing:</span>
  <button data-face="1" class="on">right</button><button data-face="-1">left</button>
  <button id="step">Step 1 tick</button>
</div>

<div class="row">
  <div class="panel"><h3><code>dodge_up</code> (hold Up)</h3><canvas id="up" width="500" height="440"></canvas></div>
  <div class="panel"><h3><code>dodge_down</code> (hold Down)</h3><canvas id="down" width="500" height="440"></canvas></div>
</div>
<p class="muted">Each clip loops: 15 ticks standing, then the key held for 8 ticks, then 15 ticks standing at the new spot. The dashed line is the line he started on (where the shot was coming); the shaded band is the 16 units either side of it where a hit can still land. The reflex steps until he is 20 units off the line: at 2.5 units a tick that is 8 ticks, about a quarter of a second. The red ball shows what the dodge is for: it travels along the old line (its shadow is on the dashed line) and arrives just after he has left it. As in the game, height and depth share the screen's up-down direction, so the ball can look as if it crosses his body; the shadows show it is on a different line.</p>

<h2>The walk cycle it plays (frame by frame)</h2>
<p>While the key is held the game loops these frames, 3 ticks each: 5, 6, 7, 8, 7, 6, then again. A full cycle is 18 ticks, so an 8-tick dodge shows only the first three frames or so.</p>
<div class="strip" id="strip"></div>

<h2>The numbers (from Davis's data file and the game code)</h2>
<ul>
  <li>Speed up or down the stage: <code>walking_speedz 2.5</code> units a tick (75 a second at 30 ticks a second).</li>
  <li>Frame change every <code>walking_frame_rate 3</code> ticks; order 5, 6, 7, 8, 7, 6 (<code>px.js</code> walk logic).</li>
  <li>Pressing Left or Right at the same time turns it into a diagonal walk and slows the sideways part (sideways speed divided by 1.4); these two options hold only Up or Down.</li>
  <li>Lane dodge: steps until the line is 20 units away (<code>LANE_CLEAR</code> in <code>reflex.mjs</code>), at most 100. Fire step: 16 units (<code>FIRE_STEP</code>).</li>
  <li>Every fighter has the same move; only the speed differs a little per fighter.</li>
</ul>

<script>
const PICS = {
__PICS__
};
const imgs = {}; for (const k in PICS) { imgs[k] = new Image(); imgs[k].src = PICS[k]; }
const CYCLE = [5, 6, 7, 8, 7, 6], RATE = 3, SPEEDZ = 2.5, HIT_Z = 16, CLEAR = 20;
const STAND = 15, HOLD = 8, LOOP = STAND + HOLD + STAND;
const SCALE = 2.4;          // screen pixels per game unit
const CELL = 90, CX = 44, CY = 84;   // cell size and the foot point inside it, in game units

const strip = document.getElementById('strip');
CYCLE.forEach((f, i) => { const d = document.createElement('div'); d.className = 'cell';
  d.innerHTML = `<img src="${PICS[f]}"><div>frame ${f}</div><div class="muted">ticks ${i * RATE}-${i * RATE + RATE - 1}</div>`; strip.appendChild(d); });

let speed = 1, face = 1, playing = true, tick = 0, acc = 0, last = performance.now();
const fixed = new URLSearchParams(location.search).get('tick');   // ?tick=20 opens paused on that tick
if (fixed != null) { tick = +fixed; playing = false; }
function state(t, dir) {
  const k = t % LOOP;
  if (k < STAND) return { frame: 0, dz: 0, held: false };
  if (k < STAND + HOLD) { const w = k - STAND; return { frame: CYCLE[Math.floor(w / RATE) % 6], dz: dir * SPEEDZ * (w + 1), held: true }; }
  return { frame: 0, dz: dir * SPEEDZ * HOLD, held: false };
}
function draw(id, dir) {
  const c = document.getElementById(id), g = c.getContext('2d'), W = c.width, H = c.height;
  const lineY = dir > 0 ? 310 : 250;   // start line placed so the whole move stays in view
  g.clearRect(0, 0, W, H);
  // the old line, its hit band, and the cleared distance
  g.fillStyle = 'rgba(230,80,80,0.12)'; g.fillRect(0, lineY - HIT_Z * SCALE, W, 2 * HIT_Z * SCALE);
  g.setLineDash([8, 6]); g.strokeStyle = '#e07070'; g.beginPath(); g.moveTo(0, lineY); g.lineTo(W, lineY); g.stroke();
  g.strokeStyle = '#6fb37a'; const cy = lineY - dir * CLEAR * SCALE; g.beginPath(); g.moveTo(0, cy); g.lineTo(W, cy); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#9aa3b5'; g.font = '12px system-ui';
  g.fillText('line he started on', 8, lineY + (dir > 0 ? 16 : -6));
  g.fillStyle = '#6fb37a'; g.fillText('20 off the line: clear', 8, cy + (dir > 0 ? -6 : 16));
  const s = state(tick, dir);
  const footX = W / 2 - 20, footY = lineY - s.dz * SCALE;
  // shadow, then the sprite (cells are drawn at the game's own size times SCALE)
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(footX, footY, 22, 6, 0, 0, Math.PI * 2); g.fill();
  const im = imgs[s.frame], size = CELL * SCALE;
  g.save(); g.translate(footX, footY); if (face < 0) g.scale(-1, 1);
  if (im.complete) g.drawImage(im, -CX * SCALE, -CY * SCALE, size, size);
  g.restore();
  // a ball coming along the old line from the side he faces, arriving just after he leaves it
  const k = tick % LOOP, arrive = STAND + 10, bx = footX + face * (arrive - k) * 14;
  if (k <= arrive + 6) { g.fillStyle = 'rgba(0,0,0,0.45)'; g.beginPath(); g.ellipse(bx, lineY, 12, 4, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ff6a4d'; g.beginPath(); g.arc(bx, lineY - 40 * SCALE, 10, 0, Math.PI * 2); g.fill(); }
  // labels
  g.fillStyle = '#e6e6e6'; g.font = '14px system-ui';
  g.fillText(`tick ${k}   frame ${s.frame}${s.frame ? ' (walking)' : ' (standing)'}`, 10, 22);
  g.fillText(`moved ${(Math.abs(s.dz)).toFixed(1)} units ${dir > 0 ? 'up' : 'down'}`, 10, 42);
  g.fillStyle = s.held ? '#ffd34d' : '#5c6578'; g.font = 'bold 16px system-ui';
  g.fillText(s.held ? `${dir > 0 ? 'UP' : 'DOWN'} held` : 'no key', W - 120, 22);
}
function render() { draw('up', 1); draw('down', -1); }
function loop(now) {
  if (playing) { acc += (now - last) * speed; while (acc >= 1000 / 30) { acc -= 1000 / 30; tick++; } }
  last = now; render(); requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
if (!playing) { const p = document.getElementById('play'); p.textContent = 'Play'; p.classList.remove('on'); }
document.getElementById('play').onclick = (e) => { playing = !playing; e.target.textContent = playing ? 'Pause' : 'Play'; e.target.classList.toggle('on', playing); };
document.getElementById('step').onclick = () => { playing = false; tick++; const p = document.getElementById('play'); p.textContent = 'Play'; p.classList.remove('on'); };
document.querySelectorAll('[data-speed]').forEach((b) => b.onclick = () => { speed = +b.dataset.speed;
  document.querySelectorAll('[data-speed]').forEach((x) => x.classList.toggle('on', x === b)); });
document.querySelectorAll('[data-face]').forEach((b) => b.onclick = () => { face = +b.dataset.face;
  document.querySelectorAll('[data-face]').forEach((x) => x.classList.toggle('on', x === b)); });
</script>
</body></html>
'''
open(OUT, 'w', encoding='utf-8').write(html.replace('__PICS__', js_pics))
print('wrote', OUT)
