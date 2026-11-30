// Builds parked-links.html: the three key links council lf2-s7 parked, shown with the game's own sprites and frame
// timings. The sprites are read from the game folder at view time (relative path), nothing is copied.
//   node research/make-parked-links.mjs
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'C:/LF2-Remastered';
const GAME = `${ROOT}/LF2-Remastered(The Game)/resources/app`;
const OUT = `${ROOT}/neon-plan/research/parked-links.html`;
const REL = path.relative(path.dirname(OUT), `${GAME}/_res_pngs`).split(path.sep).join('/');

const frames = (name) => JSON.parse(fs.readFileSync(`${ROOT}/jev-harness/build/${name}.json`, 'utf8')).frames;

/** Sprite rect of a frame's pic: the sheet from the data's file() ranges, the rect from the sheet's json. */
function spriteOf(name) {
  const txt = fs.readFileSync(`${GAME}/_res_data/${name}-r.txt`, 'utf8');
  const sheets = [...txt.matchAll(/file\((\d+)-(\d+)\)\s+sys\/(\S+)/g)].map((m) => ({ from: +m[1], to: +m[2], sheet: m[3] }));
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
    return f ? { url: `${REL}/sys/${s.sheet}.png`, x: f.x, y: f.y, w: f.w, h: f.h, sw: r.w, sh: r.h } : null;
  };
}

/** Frames along `next` from `start`, until the move ends or `max` frames. */
function chain(F, start, max = 14, stop = []) {
  const out = [];
  for (let id = start, n = 0; F[id] && n < max; n++) {
    if (stop.includes(id) && n > 0) break;
    out.push(id);
    const next = F[id].next;
    if (next === 999 || next <= 0) break;
    id = Math.abs(next);
  }
  return out;
}

function row(name, F, sprite, ids, { press = {}, note = {} } = {}) {
  return ids.map((id) => {
    const f = F[id];
    return { id, name: f.name, ticks: f.wait + 1, sprite: sprite(f.pic), mp: f.mp ?? 0,
             links: Object.entries(f.transitions ?? {}).filter(([, to]) => to !== 999 && to !== 0).map(([k, to]) => `${k}→${Math.abs(to)}`),
             press: press[id] ?? null, note: note[id] ?? null };
  });
}

const davis = frames('davis'), rudolf = frames('rudolf'), dennis = frames('dennis');
const sd = spriteOf('davis'), sr = spriteOf('rudolf'), sn = spriteOf('dennis');

const sections = [
  {
    title: 'Davis: a special out of the roll',
    blurb: 'The ground roll (frames 102–107) takes D ↑ A on every frame. Pressed during the roll, Davis goes straight into his singlong instead of finishing it. Most of the roll can\'t be hit.',
    rows: [
      { label: 'The roll on its own', frames: row('davis', davis, sd, chain(davis, 102)) },
      { label: 'D ↑ A during the roll', frames: [...row('davis', davis, sd, [102, 103], { press: { 103: 'D ↑ A' } }), ...row('davis', davis, sd, chain(davis, 300, 10))] },
    ],
  },
  {
    title: 'Rudolf: the jump sword from the middle of a flip',
    blurb: 'Every fighter rows through the air after a flip. Only Rudolf\'s flip frames 108–109 take a key: D → J starts his jump sword in the air, before he lands.',
    rows: [
      { label: 'Flip and land', frames: row('rudolf', rudolf, sr, [108, 109, 215]) },
      { label: 'D → J mid-flip', frames: [...row('rudolf', rudolf, sr, [108], { press: { 108: 'D → J' } }), ...row('rudolf', rudolf, sr, chain(rudolf, 274, 10))] },
    ],
  },
  {
    title: 'Dennis: the ball chain that loops back',
    blurb: 'Attack in each window fires the next round. The last round\'s frame 262 goes on to 235, the first round\'s start. The game charges a frame\'s MP when a key brings you there, not when its "next" does, so the loop looks like a free round (px.js reading, not yet seen in a game).',
    rows: [
      { label: 'Three rounds, then the loop', frames: [
        ...row('dennis', dennis, sn, chain(dennis, 235, 6), { note: { 235: 'pays 40' } }),
        ...row('dennis', dennis, sn, [241], { press: { 241: 'A' } }),
        ...row('dennis', dennis, sn, chain(dennis, 242, 4), { note: { 242: 'pays 40' } }),
        ...row('dennis', dennis, sn, [246], { press: { 246: 'A' } }),
        ...row('dennis', dennis, sn, [251, 254, 257, 261], { note: { 251: 'pays 70' }, press: { 261: 'A' } }),
        ...row('dennis', dennis, sn, [262]),
        ...row('dennis', dennis, sn, [235], { note: { 235: 'free?' } }),
      ] },
    ],
  },
];

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Parked key links</title>
<style>
  :root { --ink:#1d1d1f; --muted:#6b6b70; --line:#e3e3e8; --link:#e8590c; --press:#c92a2a; --mp:#1971c2; --bg:#fafafa; }
  body { font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); max-width: 1100px; margin: 28px auto; padding: 0 20px; }
  h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 18px; margin: 34px 0 4px; }
  .blurb { color: var(--muted); margin: 0 0 12px; max-width: 760px; }
  .row { display: grid; grid-template-columns: 170px 1fr; gap: 16px; align-items: center; margin: 10px 0 18px; }
  .stage { width: 170px; height: 170px; border-radius: 12px; background: var(--bg); border: 1px solid var(--line); position: relative; overflow: hidden; }
  .stage .spr { position: absolute; inset: 0; background-repeat: no-repeat; }
  .stage .cap { position: absolute; left: 8px; bottom: 6px; font-size: 12px; color: var(--muted); }
  .stage .key { position: absolute; right: 8px; top: 6px; font-weight: 700; color: var(--press); font-size: 14px; }
  .label { font-weight: 600; margin-bottom: 6px; }
  .strip { display: flex; gap: 4px; flex-wrap: wrap; }
  .t { width: 66px; border-radius: 8px; border: 1px solid var(--line); background: #fff; padding: 3px; font-size: 11px; text-align: center; cursor: pointer; }
  .t .spr { width: 60px; height: 60px; background-repeat: no-repeat; margin: 0 auto; }
  .t.on { outline: 2px solid var(--ink); }
  .t.link { border-color: var(--link); background: #fff4eb; }
  .t .press { color: var(--press); font-weight: 700; } .t .mp { color: var(--mp); font-weight: 600; }
  .bar { height: 4px; background: var(--line); border-radius: 2px; margin-top: 3px; }
  .legend { font-size: 13px; color: var(--muted); margin: 6px 0 0; } .legend b { font-weight: 600; }
</style></head><body>
<h1>The three parked key links</h1>
<p class="legend">The game's own sprites and frame timings, played at a third of game speed. <b style="color:var(--link)">Orange</b> frames take a key;
<b style="color:var(--press)">red</b> is the key pressed; <b style="color:var(--mp)">blue</b> is MP paid. Click a frame to stop on it.</p>
<div id="app"></div>
<script>
const DATA = ${JSON.stringify(sections)};
const SCALE = { big: 160, small: 60 };
function spr(el, s, size) {
  if (!s) return;
  const k = size / Math.max(s.w, s.h);
  el.style.backgroundImage = 'url("' + s.url + '")';
  el.style.backgroundSize = (s.sw * k) + 'px ' + (s.sh * k) + 'px';
  el.style.backgroundPosition = (-s.x * k + (size - s.w * k) / 2) + 'px ' + (-s.y * k + (size - s.h * k) / 2) + 'px';
}
const app = document.getElementById('app');
for (const sec of DATA) {
  const h = document.createElement('h2'); h.textContent = sec.title; app.appendChild(h);
  const p = document.createElement('p'); p.className = 'blurb'; p.textContent = sec.blurb; app.appendChild(p);
  for (const r of sec.rows) {
    const row = document.createElement('div'); row.className = 'row';
    const stage = document.createElement('div'); stage.className = 'stage';
    stage.innerHTML = '<div class="spr"></div><div class="cap"></div><div class="key"></div>';
    const right = document.createElement('div');
    right.innerHTML = '<div class="label"></div><div class="strip"></div>';
    right.querySelector('.label').textContent = r.label;
    const strip = right.querySelector('.strip');
    const cells = r.frames.map((f, i) => {
      const c = document.createElement('div');
      c.className = 't' + (f.links.length ? ' link' : '');
      c.innerHTML = '<div class="spr"></div><div>' + f.id + ' · ' + f.ticks + 't</div>'
        + (f.press ? '<div class="press">' + f.press + '</div>' : '')
        + (f.mp > 0 ? '<div class="mp">MP ' + (f.mp % 1000) + '</div>' : f.mp < 0 ? '<div class="mp">MP ' + (-f.mp % 1000) + ' as it plays</div>' : '')
        + (f.note ? '<div class="mp">' + f.note + '</div>' : '')
        + '<div class="bar" style="width:' + Math.min(100, f.ticks * 12) + '%"></div>';
      spr(c.querySelector('.spr'), f.sprite, SCALE.small);
      c.onclick = () => { paused = !paused || at !== i; at = i; show(); };
      strip.appendChild(c);
      return c;
    });
    row.appendChild(stage); row.appendChild(right); app.appendChild(row);
    let at = 0, left = r.frames[0].ticks, paused = false;
    const show = () => {
      const f = r.frames[at];
      spr(stage.querySelector('.spr'), f.sprite, SCALE.big);
      stage.querySelector('.cap').textContent = f.name + ' · frame ' + f.id;
      stage.querySelector('.key').textContent = f.press ?? '';
      cells.forEach((c, j) => c.classList.toggle('on', j === at));
    };
    show();
    setInterval(() => {
      if (paused) return;
      if (--left > 0) return;
      at = (at + 1) % r.frames.length; left = r.frames[at].ticks + (at === 0 ? 6 : 0); show();
    }, 100);
  }
}
</script></body></html>`;
fs.writeFileSync(OUT, html);
console.log('wrote', OUT, 'sprites from', REL);
