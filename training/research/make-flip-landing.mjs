// Builds flip-landing.html: the dash toward and the dash away from the landing crouch (frame 215) for the ten taught
// fighters, played from their own data (dash_height, dash_distance, gravity 1.7), and every key that links out of
// the flip, the crouch or the dash for each of them. Sprites are read from the game folder at view time.
//   node research/make-flip-landing.mjs
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'C:/LF2-Remastered';
const GAME = `${ROOT}/LF2-Remastered(The Game)/resources/app`;
const OUT = `${ROOT}/neon-plan/research/flip-landing.html`;
const REL = path.relative(path.dirname(OUT), `${GAME}/_res_pngs`).split(path.sep).join('/');
const GRAVITY = 1.7;
const TEN = ['davis', 'woody', 'dennis', 'freeze', 'firen', 'louis', 'rudolf', 'henry', 'deep', 'john'];

function spriteOf(name) {
  const txt = fs.readFileSync(`${GAME}/_res_data/${name}-r.txt`, 'utf8');
  const sheets = [...txt.matchAll(/file\((\d+)-(\d+)\)\s+sys\/(\S+)\s+w\s+(\d+)/g)].map((m) => ({ from: +m[1], to: +m[2], sheet: m[3], cell: +m[4] }));
  const rects = {};
  for (const s of sheets) {
    const j = JSON.parse(fs.readFileSync(`${GAME}/_res_pngs/sys/${s.sheet}.json`, 'utf8'));
    const png = fs.readFileSync(`${GAME}/_res_pngs/sys/${s.sheet}.png`);
    rects[s.sheet] = { frames: j.frames, w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
  }
  return (pic) => {
    const s = sheets.find((x) => pic >= x.from && pic <= x.to);
    if (!s) return null;
    const r = rects[s.sheet];
    const key = Object.keys(r.frames).find((k) => k.endsWith(`${s.sheet}-${pic}.png`));
    const f = key && r.frames[key].frame;
    return f ? { url: `${REL}/sys/${s.sheet}.png`, x: f.x, y: f.y, w: f.w, h: f.h, sw: r.w, sh: r.h, cell: s.cell } : null;
  };
}

const keyName = (k) => k.replace('F', 'D → ').replace('U', 'D ↑ ').replace('D', 'D ↓ ').replace(/^D ↓ → /, 'D → ')
  .replace(/a$/, 'A').replace(/j$/, 'J');
const pretty = (k) => ({ Fj: 'D → J', Fa: 'D → A', Uj: 'D ↑ J', Ua: 'D ↑ A', Dj: 'D ↓ J', Da: 'D ↓ A', a: 'A', j: 'J' }[k] ?? keyName(k));

const fighters = TEN.map((n) => {
  const data = JSON.parse(fs.readFileSync(`${ROOT}/jev-harness/build/${n}.json`, 'utf8'));
  const F = data.frames, h = data.header, sp = spriteOf(n);
  const up = Math.abs(h.dash_height), air = Math.round((2 * up) / GRAVITY);
  const pic = (id) => sp(F[id]?.pic);
  // Keys that start something from the flip's rowing frames, the crouch, and the two dashes, from the data.
  const links = [];
  for (const [where, ids] of [['mid-flip', [100, 101, 108, 109]], ['on the crouch', [215]], ['in the dash toward', [213, 216]], ['in the dash away', [214, 217]], ['on the crouch after a roll or dash (219)', [219]]]) {
    const seen = new Set();
    for (const id of ids) for (const [k, to] of Object.entries(F[id]?.transitions ?? {})) {
      const t = Math.abs(to); if (!F[t] || seen.has(k + t)) continue; seen.add(k + t);
      links.push({ where, key: pretty(k), to: t, name: F[t].name, mp: F[t].mp > 0 ? F[t].mp % 1000 : F[t].mp < 0 ? -F[t].mp % 1000 : 0, sprite: pic(t) });
    }
  }
  return {
    name: data.name ?? n, file: n, up, dist: h.dash_distance, air,
    peak: Math.round((up * up) / (2 * GRAVITY)), reach: Math.round(h.dash_distance * air),
    cx: { 215: F[215].centerx, 213: F[213].centerx, 214: F[214].centerx, 216: F[216].centerx, 217: F[217].centerx, 0: F[0].centerx, 102: F[102].centerx },
    sprites: { 215: pic(215), 213: pic(213), 214: pic(214), 216: pic(216), 217: pic(217), 0: pic(0), 90: pic(90) },
    links,
  };
});

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Out of the flip: dash toward, dash away, and the links</title>
<style>
  :root { --ink:#1d1d1f; --muted:#6b6b70; --line:#e3e3e8; --link:#e8590c; --press:#c92a2a; --mp:#1971c2; }
  body { font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); max-width: 1100px; margin: 28px auto; padding: 0 20px; }
  h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 18px; margin: 30px 0 4px; }
  .blurb { color: var(--muted); margin: 0 0 12px; max-width: 800px; }
  .picker button { font: inherit; margin: 0 4px 6px 0; padding: 4px 10px; border: 1px solid var(--line); border-radius: 8px; background: #fff; cursor: pointer; }
  .picker button.on { border-color: var(--ink); font-weight: 600; }
  .arena { position: relative; width: 1000px; height: 250px; border-radius: 12px; overflow: hidden; border: 1px solid var(--line);
           background: linear-gradient(#f4f6fb 0 70%, #e9e4d8 70% 100%); margin-bottom: 6px; }
  .f { position: absolute; background-repeat: no-repeat; }
  .tag { position: absolute; font-size: 12px; font-weight: 600; transform: translateX(-50%); white-space: nowrap; }
  .trail { position: absolute; inset: 0; }
  .cap { font-size: 15px; min-height: 24px; } .fine { font-size: 13px; color: var(--muted); }
  table { border-collapse: collapse; margin-top: 8px; } td, th { border-bottom: 1px solid var(--line); padding: 6px 10px; text-align: left; vertical-align: middle; font-size: 14px; }
  th { font-weight: 600; color: var(--muted); font-size: 13px; }
  .thumb { width: 44px; height: 44px; display: inline-block; background-repeat: no-repeat; vertical-align: middle; }
  .lk { display: inline-flex; align-items: center; gap: 4px; margin: 2px 10px 2px 0; padding: 2px 8px 2px 2px; border: 1px solid var(--link); background: #fff4eb; border-radius: 8px; font-size: 13px; }
  .lk b { color: var(--press); }
</style></head><body>
<h1>Out of the flip: dash toward, dash away, and what links from them</h1>
<p class="blurb">After a flip every fighter lands on the same crouch (frame 215). There, Jump with a direction is a dash: a low, long jump.
Toward the way you face is the dash toward (frame 213); away is the dash away (214), which keeps you facing the enemy.
Each fighter's own dash height and length, from the data, at a third of game speed. Pick a fighter.</p>
<div class="picker" id="picker"></div>
<div class="arena" id="arena"><svg class="trail" id="trail" width="1000" height="260"></svg></div>
<div class="arena" id="arena2"><svg class="trail" id="trail2" width="1000" height="260"></svg></div>
<div class="cap" id="cap"></div>
<p class="fine">The enemy stands 90 in front. Fighters don't block each other in LF2, so a dash toward from closer than its length lands behind the enemy.
The dasher keeps its body box in the air, so it can be hit on the way. The height and length are worked out from <code>dash_height</code>, <code>dash_distance</code> and gravity 1.7; no game has measured them.</p>

<h2>The game's own links, missing from this page until 12-01</h2>
<p class="blurb">Council lf2-s8 read the game code (px.js) for every key the engine itself handles on these frames, beyond the fighters' files.
The first version of this page listed only the roll and the dash attack. These were <b style="color:var(--press)">missing</b>:</p>
<table>
<tr><th></th><th>Where</th><th>What the game does</th><th>px.js</th></tr>
<tr><td><span class="lk"><b>missing</b></span></td><td>On the crouch (215)</td><td>Jump with no direction still dashes, the way you were already moving: landing only divides your sideways speed by 3, it doesn't stop it. Only with no speed left and no direction held does Jump do nothing.</td><td>@873461, landing @864078</td></tr>
<tr><td><span class="lk"><b>missing</b></span></td><td>On the crouch (215)</td><td>Up or Down steers you along the lanes at your dash_distancez, so a dash from the crouch can go diagonally.</td><td>@873764</td></tr>
<tr><td><span class="lk"><b>missing</b></span></td><td>In either dash (213, 214, 216, 217)</td><td>Left or Right turns you round in the air. Facing the way you travel makes it a dash toward; facing back makes it a dash away. So a dash away can turn into a dash toward, and then Attack gives the dash attack.</td><td>@874190-874475</td></tr>
<tr><td><span class="lk"><b>missing</b></span></td><td>In the dash toward, holding a weapon</td><td>Attack swings a light weapon (frame 40) instead of the dash attack; with a heavy weapon and a direction held it throws it (frame 52).</td><td>@874675-874795</td></tr>
<tr><td><span class="lk"><b>missing</b></span></td><td>Woody, on the crouch after a roll or dash (219)</td><td>D → J goes into fly crash there too, from his own file. The game adds nothing on 219 itself.</td><td>woody frame 219</td></tr>
</table>
<p class="fine">Also from the same reading: the flip's rowing frames get no key from the game, only Rudolf's own D → J; Attack on the crouch does nothing; no special is built into the game, each comes from a fighter's file.
One catch for Woody: Defend on the crouch rolls at once, so his D → J there only works if the Defend was pressed in the air before landing.
Attack in the dash toward works held, not only freshly pressed. Bare Attack in the dash away does nothing except for Henry (his frame 81).</p>

<h2>All ten: the dash, and every key that links out of the flip, the crouch or a dash</h2>
<p class="blurb">For every fighter, the game's own links are in the table above: Defend on the crouch rolls, Jump dashes, Up or Down steers, and in a dash Left or Right turns you and Attack while facing the way you travel is the dash attack.
The orange links below are the extras a fighter's own file adds.</p>
<div id="table"></div>

<script>
const FIGHTERS = ${JSON.stringify(fighters)};
const W = 1000, GROUND = 220, K = 1.6; // screen px per game px
function spr(el, s, size) {
  if (!s) { el.style.backgroundImage = ''; return; }
  const k = size / Math.max(s.w, s.h);
  el.style.backgroundImage = 'url("' + s.url + '")';
  el.style.backgroundSize = (s.sw * k) + 'px ' + (s.sh * k) + 'px';
  el.style.backgroundPosition = (-s.x * k + (size - s.w * k) / 2) + 'px ' + (-s.y * k + (size - s.h * k) / 2) + 'px';
}
const arena = document.getElementById('arena'), arena2 = document.getElementById('arena2'), cap = document.getElementById('cap');
const trail = document.getElementById('trail'), trail2 = document.getElementById('trail2');
const mk = (cls, a = arena) => { const d = document.createElement('div'); d.className = cls; a.appendChild(d); return d; };
const enemyEl = mk('f'), eTag = mk('tag'), towardEl = mk('f'), tTag = mk('tag');
const enemy2El = mk('f', arena2), e2Tag = mk('tag', arena2), awayEl = mk('f', arena2), aTag = mk('tag', arena2);
tTag.style.color = '#1864ab'; aTag.style.color = '#2b8a3e'; eTag.style.color = e2Tag.style.color = '#c2255c';
let f = FIGHTERS[0], tick = 0;
const enemy = () => FIGHTERS.find((x) => x.file === (f.file === 'firen' ? 'davis' : 'firen'));
function place(el, tag, s, cx, gx, gy, left, label) {
  const size = 90 * K;
  spr(el, s, size);
  el.style.width = el.style.height = size + 'px';
  el.style.left = (left ? gx - (90 - cx) * K : gx - cx * K) + 'px';
  el.style.top = (GROUND - gy * K - size * 0.88) + 'px';
  el.style.transform = left ? 'scaleX(-1)' : '';
  tag.style.left = gx + 'px'; tag.style.top = (GROUND - gy * K - size * 0.88 - 14) + 'px'; tag.textContent = label;
}
// One run: 3 ticks of crouch, the dash in the air, 3 ticks of landing, then standing.
function at(t, dir) {
  const air = f.air;
  if (t < 3) return { x: 0, y: 0, frame: 215 };
  const a = t - 3;
  if (a <= air) return { x: dir * f.dist * a, y: Math.max(0, f.up * a - 0.85 * a * a), frame: dir > 0 ? 213 : 214 };
  if (a <= air + 3) return { x: dir * f.dist * air, y: 0, frame: dir > 0 ? 216 : 217 };
  return { x: dir * f.dist * air, y: 0, frame: 0 };
}
function drawTrail(x0, dir, color) {
  let d = '';
  for (let a = 0; a <= f.air; a++) d += (a ? 'L' : 'M') + (x0 + dir * f.dist * a * K) + ' ' + (GROUND - Math.max(0, f.up * a - 0.85 * a * a) * K - 40);
  return '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-dasharray="5 4"/>';
}
function frame() {
  const T = 3 + f.air + 3 + 10;
  const t = tick % T;
  const xT = 200, xA = 700;
  const tw = at(t, 1), aw = at(t, -1), e = enemy();
  place(enemyEl, eTag, e.sprites[0], e.cx[0], xT + 90 * K, 0, true, e.name + ' (enemy)');
  place(enemy2El, e2Tag, e.sprites[0], e.cx[0], xA + 90 * K, 0, true, e.name + ' (enemy)');
  place(towardEl, tTag, f.sprites[tw.frame], f.cx[tw.frame], xT + tw.x * K, tw.y, false, f.name + ' · dash toward · frame ' + tw.frame);
  // The dash away keeps facing the enemy (right) while it moves left.
  place(awayEl, aTag, f.sprites[aw.frame], f.cx[aw.frame], xA + aw.x * K, aw.y, false, f.name + ' · dash away · frame ' + aw.frame);
  trail.innerHTML = drawTrail(xT, 1, '#1864ab');
  trail2.innerHTML = drawTrail(xA, -1, '#2b8a3e');
  cap.textContent = f.name + ': up to about ' + f.peak + ' high, about ' + f.reach + ' long, ' + f.air + ' ticks in the air (dash_height ' + (-f.up) + ', dash_distance ' + f.dist + ').';
  tick++;
}
const picker = document.getElementById('picker');
for (const x of FIGHTERS) {
  const b = document.createElement('button'); b.textContent = x.name;
  b.onclick = () => { f = x; tick = 0; picker.querySelectorAll('button').forEach((y) => y.classList.toggle('on', y === b)); };
  if (x === f) b.classList.add('on');
  picker.appendChild(b);
}
setInterval(frame, 100); frame();
// The table.
const rows = FIGHTERS.map((x) => {
  const links = x.links.length ? x.links.map((l) => '<span class="lk"><span class="thumb" data-s=\\'' + JSON.stringify(l.sprite) + '\\'></span><span>' + l.where + ': <b>' + l.key + '</b> → ' + l.name.replace(/_/g, ' ') + ' (' + l.to + ')' + (l.mp ? ', MP ' + l.mp : '') + '</span></span>').join('') : '<span class="fine">none beyond the roll and the dash attack</span>';
  return '<tr><td><span class="thumb" data-s=\\'' + JSON.stringify(x.sprites[213]) + '\\'></span> ' + x.name + '</td><td>' + x.peak + '</td><td>' + x.reach + '</td><td>' + x.air + '</td><td>' + links + '</td></tr>';
});
document.getElementById('table').innerHTML = '<table><tr><th>Fighter</th><th>Dash height</th><th>Dash length</th><th>Ticks in the air</th><th>Extra links (from the fighter\\'s file)</th></tr>' + rows.join('') + '</table>';
document.querySelectorAll('.thumb').forEach((el) => spr(el, JSON.parse(el.dataset.s), 44));
</script></body></html>`;
fs.writeFileSync(OUT, html);
console.log('wrote', OUT);
console.log(fighters.map((x) => `${x.name}: peak ${x.peak}, length ${x.reach}, air ${x.air}, links ${x.links.map((l) => `${l.where} ${l.key}->${l.name}`).join('; ') || '-'}`).join('\n'));
