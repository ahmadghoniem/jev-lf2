import fs from 'node:fs';
import path from 'node:path';

// The two automatic blocks, with the game's own sprites (the owner, 12-05: "what is a swing up to 6 frames ahead?
// give me an example"). Frame timings from jev-harness/build; the reflex rules from jev-harness/src/executor/reflex.mjs.
const ROOT = 'C:/LF2-Remastered';
const GAME = `${ROOT}/LF2-Remastered(The Game)/resources/app`;
const OUT = `${ROOT}/jev-harness/training/research/reflex-blocks.html`;
const REL = path.relative(path.dirname(OUT), `${GAME}/_res_pngs`).split(path.sep).join('/');
const build = (n) => JSON.parse(fs.readFileSync(`${ROOT}/jev-harness/build/${n}.json`, 'utf8')).frames;

function spriteOf(name) {
  const txt = fs.readFileSync(`${GAME}/_res_data/${name}-r.txt`, 'utf8');
  const sheets = [...txt.matchAll(/file\((\d+)-(\d+)\)\s+sys\/(\S+)\s+w\s+(\d+)\s+h\s+(\d+)/g)].map((m) => ({ from: +m[1], to: +m[2], sheet: m[3], w: +m[4], h: +m[5] }));
  const rects = {};
  for (const s of sheets) {
    const j = JSON.parse(fs.readFileSync(`${GAME}/_res_pngs/sys/${s.sheet}.json`, 'utf8'));
    const png = fs.readFileSync(`${GAME}/_res_pngs/sys/${s.sheet}.png`);
    rects[s.sheet] = { frames: j.frames, w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
  }
  return (pic) => {
    const s = sheets.find((x) => pic >= x.from && pic <= x.to);
    const r = rects[s.sheet];
    const key = Object.keys(r.frames).find((k) => k.endsWith(`${s.sheet}-${pic}.png`));
    const f = r.frames[key].frame;
    return { url: `${REL}/sys/${s.sheet}.png`, x: f.x, y: f.y, w: f.w, h: f.h, sw: r.w, sh: r.h };
  };
}

// Scene A: Dennis's super punch (frames 70-73) at Davis, 60 px apart. Each frame lasts wait + 1 ticks.
const dennis = build('dennis'), davis = build('davis'), henry = build('henry'), ball = build('davis_ball');
const sDennis = spriteOf('dennis'), sDavis = spriteOf('davis'), sHenry = spriteOf('henry'), sBall = spriteOf('davis_ball');
const chain = [];
let t = 0;
for (let id = 70; id <= 73; id++) { chain.push({ id, from: t, to: t + dennis[id].wait + 1, pic: sDennis(dennis[id].pic), hits: dennis[id].itr?.some((i) => i.kind === 0) }); t += dennis[id].wait + 1; }
const hitAt = chain.find((c) => c.hits).from;
const swing = { chain, hitAt, blockFrom: Math.max(0, hitAt - 6), stand: sDennis(dennis[0].pic), davisStand: sDavis(davis[0].pic), davisBlock: sDavis(davis[110].pic) };

// Scene B: Davis's energy ball at Henry from 400 px; its speed per tick from the ball's frames (dvx 4 -> 13).
const speeds = Object.values(ball).filter((f) => f.name === 'flying').map((f) => f.dvx);
const path_ = []; let x = 0, k = 0;
while (x < 400) { const v = speeds[Math.min(k, speeds.length - 1)]; path_.push({ tick: k, x: Math.round(x), pic: sBall(ball[k % 4]?.pic ?? 0) }); x += v; k++; }
const arrive = path_.length;
const thrown = { path: path_, arrive, blockFrom: Math.max(0, arrive - 6), henryStand: sHenry(henry[0].pic), henryBlock: sHenry(henry[110].pic), davisStand: sDavis(davis[0].pic) };

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>The two automatic blocks</title>
<style>
  :root { --ink:#1d1d1f; --muted:#6b6b70; --line:#e3e3e8; --hit:#c92a2a; --block:#2f9e44; }
  body { font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); max-width: 1000px; margin: 28px auto; padding: 0 20px; }
  h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 18px; margin: 28px 0 4px; }
  .blurb { color: var(--muted); max-width: 820px; }
  .arena { position: relative; width: 960px; height: 260px; border-radius: 12px; overflow: hidden; border: 1px solid var(--line);
           background: linear-gradient(#f4f6fb 0 80%, #e9e4d8 80% 100%); }
  .f { position: absolute; background-repeat: no-repeat; image-rendering: pixelated; }
  .bar { position: relative; height: 34px; margin: 6px 0 2px; }
  .cell { position: absolute; top: 0; height: 22px; border: 1px solid var(--line); box-sizing: border-box; font-size: 11px; text-align: center; line-height: 20px; }
  .cell.blk { background: #e6fcf5; border-color: var(--block); } .cell.hit { background: #fff0f0; border-color: var(--hit); font-weight: 700; }
  .cell.now { outline: 2px solid var(--ink); }
  .cap { min-height: 24px; font-size: 15px; } .fine { font-size: 13px; color: var(--muted); }
  button { font: inherit; padding: 3px 10px; border: 1px solid var(--line); border-radius: 8px; background: #fff; cursor: pointer; }
  table { border-collapse: collapse; margin-top: 10px; } td, th { border-bottom: 1px solid var(--line); padding: 6px 10px; text-align: left; font-size: 14px; vertical-align: top; }
  th { color: var(--muted); font-weight: 600; }
</style></head><body>
<h1>The two automatic blocks: a swing, and something flying</h1>
<p class="blurb">The game runs 30 ticks a second. The model's answer takes about 4 ticks (120 ms), so for a hit that lands sooner
the harness presses Defend itself. Both blocks use the same 6-tick limit; what differs is <b>what is coming</b> and <b>how the
harness knows when it lands</b>. Sprites and timings are the game's own, played at a fifth of game speed.</p>

<h2>1. A swing: Dennis's super punch at Davis</h2>
<div class="arena" id="a"></div>
<div class="bar" id="abar"></div>
<div class="cap" id="acap"></div>
<button onclick="play('a')">Replay</button>
<p class="fine">A swing is a hit from the enemy's own body or a weapon in hand: a punch, a kick, a sword. The harness reads the
enemy's current animation frame and looks ahead in the game data: Dennis's super punch has ${chain.length} frames and its hit
box appears ${hitAt} ticks after he starts. If that hit is 6 ticks away or less and Davis is inside its reach, the harness
blocks. A plain punch (2 to 4 ticks) is inside the 6 ticks from its first frame, so the model never has time to see it.</p>

<h2>2. Something flying: Davis's energy ball at Henry</h2>
<div class="arena" id="b"></div>
<div class="bar" id="bbar"></div>
<div class="cap" id="bcap"></div>
<button onclick="play('b')">Replay</button>
<p class="fine">A thrown weapon or energy ball is its own object on the screen. The harness sees it from the moment it appears
and works out when it arrives from its distance and speed (this ball speeds up from 4 to 13 pixels a tick). It does
nothing while the ball is far away: that is the model's time to choose (jump, dodge, hit it back, or block). Only when the
ball is 6 ticks away does the harness block, unless the model already answered after the ball appeared.</p>

<table>
<tr><th></th><th>Swing (block_swing)</th><th>Flying (block_thrown)</th></tr>
<tr><td>What</td><td>The enemy's punch, kick or weapon swing</td><td>A thrown weapon or energy ball</td></tr>
<tr><td>How the harness knows when it lands</td><td>The enemy's animation frames in the game data</td><td>The object's distance and speed</td></tr>
<tr><td>When it blocks</td><td>Hit 6 ticks away or less, and we're in reach</td><td>Arrival 6 ticks away or less</td></tr>
<tr><td>It doesn't block when</td><td>The guard is broken, it has blocked 10 ticks in a row (then rests 8), or the hit can't be blocked</td><td>The ball can't be blocked, the guard is broken, or a dodge across the lane is better</td></tr>
<tr><td>The model takes over when</td><td colspan="2">Its answer was asked after the swing started or the ball appeared, and is still fresh (under 250 ms). Then it saw the danger and its choice wins.</td></tr>
</table>

<script>
const S = ${JSON.stringify({ swing, thrown })};
const TICK = 33 * 5;
function put(el, sp, x, flip, lift = 0) {
  el.style.width = sp.w + 'px'; el.style.height = sp.h + 'px'; el.style.left = x + 'px'; el.style.top = (230 - lift - sp.h) + 'px';
  el.style.backgroundImage = 'url("' + encodeURI(sp.url) + '")'; el.style.backgroundPosition = -sp.x + 'px ' + -sp.y + 'px';
  el.style.transform = flip ? 'scaleX(-1)' : '';
}
function bar(id, n, blockFrom, hitAt, now) {
  const b = document.getElementById(id); b.innerHTML = '';
  const w = Math.min(60, 940 / n);
  for (let i = 0; i < n; i++) {
    const c = document.createElement('div');
    c.className = 'cell' + (i === hitAt ? ' hit' : i >= blockFrom && i < hitAt ? ' blk' : '') + (i === now ? ' now' : '');
    c.style.left = i * w + 'px'; c.style.width = w + 'px'; c.textContent = i === hitAt ? 'hit' : i;
    b.appendChild(c);
  }
}
let timers = {};
function play(which) {
  clearInterval(timers[which]);
  const arena = document.getElementById(which); arena.innerHTML = '';
  const a = document.createElement('div'), b = document.createElement('div'), o = document.createElement('div');
  a.className = b.className = o.className = 'f'; arena.append(a, b, o);
  let tick = -3;
  timers[which] = setInterval(() => {
    if (which === 'a') {
      const sw = S.swing, n = sw.hitAt + 3;
      const fr = sw.chain.find((c) => tick >= c.from && tick < c.to) ?? (tick < 0 ? null : sw.chain.at(-1));
      put(a, fr ? fr.pic : sw.stand, 360, false);
      const blocking = tick >= sw.blockFrom;
      put(b, blocking ? sw.davisBlock : sw.davisStand, 450, true);
      bar('abar', n, sw.blockFrom, sw.hitAt, tick);
      document.getElementById('acap').innerHTML = tick < 0 ? 'Dennis stands 60 px from Davis.'
        : tick < sw.blockFrom ? 'Tick ' + tick + ': Dennis starts the super punch.'
        : tick < sw.hitAt ? 'Tick ' + tick + ': the hit is ' + (sw.hitAt - tick) + ' ticks away: <b style="color:#2f9e44">the harness blocks</b>.'
        : 'Tick ' + tick + ': the punch lands on the block.';
      if (++tick > n + 4) clearInterval(timers[which]);
    } else {
      const th = S.thrown, n = th.arrive + 1;
      put(a, th.davisStand, 40, false);
      const p = th.path[Math.max(0, Math.min(tick, th.path.length - 1))];
      if (tick >= 0 && tick < th.arrive) { put(o, p.pic, 110 + p.x, false, 30); o.style.display = ''; } else o.style.display = 'none';
      const blocking = tick >= th.blockFrom;
      put(b, blocking ? th.henryBlock : th.henryStand, 540, true);
      bar('bbar', n, th.blockFrom, th.arrive, tick);
      document.getElementById('bcap').innerHTML = tick < 0 ? 'Davis faces Henry from 400 px.'
        : tick < th.blockFrom ? 'Tick ' + tick + ': the ball is ' + (th.arrive - tick) + ' ticks out. The harness waits; this is the model\\'s time to choose.'
        : tick < th.arrive ? 'Tick ' + tick + ': the ball is ' + (th.arrive - tick) + ' ticks out: <b style="color:#2f9e44">the harness blocks</b>.'
        : 'Tick ' + tick + ': the ball hits the block.';
      if (++tick > n + 4) clearInterval(timers[which]);
    }
  }, TICK);
}
play('a'); play('b');
</script></body></html>`;
fs.writeFileSync(OUT, html);
console.log(`wrote ${OUT}: swing hit at tick ${hitAt}, block from ${swing.blockFrom}; ball arrives at tick ${arrive}, block from ${thrown.blockFrom}`);
