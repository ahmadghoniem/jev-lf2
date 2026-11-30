// Builds landing-roll.html: what the block does on the landing crouch of a plain jump (no flip before it). On the
// crouch (frame 215) Defend is a roll, so the swing block and the block against a thrown weapon roll there instead.
// Frames and sprites from the game; two moments replayed from the logs; numbers from jev-harness/scratch:
//   node scratch/jump-landing-rolls.mjs > scratch/jump-landing-rolls.json
//   node scratch/swing-block-baseline.mjs [thrown]
//   node research/make-landing-roll.mjs
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'C:/LF2-Remastered';
const GAME = `${ROOT}/LF2-Remastered(The Game)/resources/app`;
const RUNS = `${ROOT}/jev-harness/runs`;
const OUT = `${ROOT}/neon-plan/research/landing-roll.html`;
const REL = path.relative(path.dirname(OUT), `${GAME}/_res_pngs`).split(path.sep).join('/');

const frames = (name) => JSON.parse(fs.readFileSync(`${ROOT}/jev-harness/build/${name}.json`, 'utf8')).frames;

/** Sprite rect of a pic: the sheet from the data's file() ranges, the rect from the sheet's json. */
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

const davis = frames('davis'), firen = frames('firen');
const sd = spriteOf('davis'), sf = spriteOf('firen');

function cell(F, sprite, id, { press, note, link, ticks } = {}) {
  const f = F[id];
  return { id, name: f.name, ticks: ticks ?? f.wait + 1, sprite: sprite(f.pic), mp: 0, links: link ? [link] : [],
           press: press ?? null, note: note ?? null };
}

/** Logged ticks of one moment, both fighters, with a caption that holds until the next one. */
function replay(run, from, to, captions, keys = {}) {
  const rows = fs.readFileSync(`${RUNS}/${run}/ticks.jsonl`, 'utf8').split('\n').filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((o) => o?.me && o.tick >= from && o.tick <= to);
  let cap = '';
  return rows.map((o) => {
    const t = o.threats[0];
    cap = captions[o.tick] ?? cap;
    const me = { frame: o.me.frame, x: o.me.x, z: o.me.z, left: o.me.facing === 'left', hp: o.me.hp,
                 sprite: sd(davis[o.me.frame]?.pic), cx: davis[o.me.frame]?.centerx ?? 44, name: davis[o.me.frame]?.name };
    const en = t && { frame: t.frame, x: o.me.x + t.dx, z: o.me.z + t.dz, left: t.facing === 'left', hp: t.hp,
                      sprite: sf(firen[t.frame]?.pic), cx: firen[t.frame]?.centerx ?? 44, name: firen[t.frame]?.name };
    return { tick: o.tick, me, en, cap, key: keys[o.tick] ?? null };
  });
}

// The flip and the plain jump land on the same crouch (215); only the flip's landing is the model's (lf2-s7).
const compare = [
  { label: 'After a flip: the model is asked mid-air, and picks a crouch move or anything on the normal menu', frames: [
    cell(davis, sd, 182, { ticks: 4, note: 'knocked down' }), cell(davis, sd, 100, { press: 'J (flip)' }), cell(davis, sd, 101, { ticks: 6, note: 'asked here' }),
    cell(davis, sd, 215, { link: 'model', note: 'model\'s answer' }), cell(davis, sd, 102, { note: 'e.g. land_roll' }), cell(davis, sd, 103), cell(davis, sd, 104), cell(davis, sd, 219), cell(davis, sd, 0, { ticks: 6 }),
  ] },
  { label: 'After a plain jump (jump back, jump attack): no question; if a hit is coming, the block presses Defend and rolls', frames: [
    cell(davis, sd, 210, { ticks: 2, note: 'jump_back' }), cell(davis, sd, 211, { ticks: 2 }), cell(davis, sd, 212, { ticks: 10, note: 'not asked' }),
    cell(davis, sd, 215, { link: 'reflex', press: 'D (block)' }), cell(davis, sd, 102, { note: 'rolls the way he faces' }), cell(davis, sd, 103), cell(davis, sd, 104), cell(davis, sd, 219), cell(davis, sd, 0, { ticks: 6 }),
  ] },
];
// Where the plain jumps came from (scratch/plain-jump-sources.mjs): 4,153 plain jumps, 1,686 runs.
const sources = { total: 4153, rows: [
  { what: 'jump_back', n: 2574 },
  { what: 'specials that leave the ground (Henry\'s teleport 192, …)', n: 452 },
  { what: 'reflexes, mostly the keep-away jump (removed 11-27)', n: 378 },
  { what: 'jump_attack', n: 275 },
  { what: 'dash, run and rush attacks', n: 187 },
  { what: 'other answers under way (close_distance, punch, …)', n: 287 },
] };

const strips = [
  { label: 'A plain jump: up, down, the landing crouch, standing', frames: [
    cell(davis, sd, 210, { ticks: 2 }), cell(davis, sd, 211, { ticks: 2 }), cell(davis, sd, 212, { ticks: 10, note: 'till he lands' }),
    cell(davis, sd, 215, { link: 'D→roll', note: 'D rolls, J dashes' }), cell(davis, sd, 0, { ticks: 6 }),
  ] },
  { label: 'A swing comes as he lands: the block presses Defend on the crouch, and gets a roll', frames: [
    cell(davis, sd, 210, { ticks: 2 }), cell(davis, sd, 211, { ticks: 2 }), cell(davis, sd, 212, { ticks: 10 }),
    cell(davis, sd, 215, { link: 'D→roll', press: 'D (block)' }),
    ...[102, 103, 104, 105].map((id) => cell(davis, sd, id, { note: id === 102 ? 'can\'t be hit' : null })),
    cell(davis, sd, 219), cell(davis, sd, 0, { ticks: 6 }),
  ] },
  { label: 'What the block meant: Defend while standing', frames: [
    cell(davis, sd, 0, { ticks: 4 }), cell(davis, sd, 110, { press: 'D (block)' }), cell(davis, sd, 0, { ticks: 6 }),
  ] },
];

const replays = [
  { title: 'Rolled under the punch', sub: 'Davis against Firen, a student game (run 2026-11-18T22-56-19, ticks 244–266)',
    ticks: replay('2026-11-18T22-56-19', 244, 266, {
      244: 'Firen\'s punch staggers Davis.',
      248: 'Davis is in the air for a tick.',
      249: 'He lands on the crouch with Firen\'s next punch already coming. The swing block presses Defend…',
      250: '…and on the crouch, Defend is a roll. Davis rolls forward, under the punch.',
      254: 'Firen turns round to follow him.',
      261: 'The roll ends 81 past Firen. Nothing hit him.',
      264: 'He stands with his back to Firen.',
    }, { 249: 'D' }) },
  { title: 'At the stage edge, the roll can only go toward the attack', sub: 'Davis against Firen, a student game (run 2026-11-07T19-28-23, ticks 620–648)',
    ticks: replay('2026-11-07T19-28-23', 620, 648, {
      620: 'The model chose jump_back. Davis jumps back toward the left edge while Firen starts his fire run.',
      632: 'Davis reaches the edge.',
      633: 'He lands on the crouch, the fire run 147 away. The swing block presses Defend: a roll, and the only way it goes is forward, into the fire.',
      635: 'The model\'s answer (jump hit) takes over from the roll and carries him on.',
      639: 'The fire run reaches him: burned for 44.',
    }, { 633: 'D' }) },
];

// Numbers: 1,686 runs, 2026-09 to 2026-11 (scratch/jump-landing-rolls.mjs, scratch/swing-block-baseline.mjs).
const stats = {
  landings: 3376, swing: 94, thrown: 61, recent: 14,
  hitInRoll: 5,
  swingPast: 62, swingNear: 34,
  after: [
    { what: 'Swing block, standing', n: 2333, hurt: 1858, lost: 91686 },
    { what: 'Swing block on the landing (a roll)', n: 84, hurt: 46, lost: 2128 },
    { what: 'Block against a weapon or ball, standing', n: 2332, hurt: 1776, lost: 55058 },
    { what: 'Same block on the landing (a roll)', n: 56, hurt: 36, lost: 1492 },
  ],
};

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>The block on a jump's landing</title>
<style>
  :root { --ink:#1d1d1f; --muted:#6b6b70; --line:#e3e3e8; --link:#e8590c; --press:#c92a2a; --mp:#1971c2; --bg:#fafafa; --ok:#2b8a3e; }
  body { font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); max-width: 1100px; margin: 28px auto; padding: 0 20px; }
  h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 18px; margin: 34px 0 4px; } h3 { font-size: 15px; margin: 18px 0 2px; }
  .blurb { color: var(--muted); margin: 0 0 12px; max-width: 760px; }
  .row { display: grid; grid-template-columns: 170px 1fr; gap: 16px; align-items: center; margin: 10px 0 18px; }
  .stage { width: 170px; height: 170px; border-radius: 12px; background: var(--bg); border: 1px solid var(--line); position: relative; overflow: hidden; }
  .stage .spr { position: absolute; inset: 0; background-repeat: no-repeat; }
  .stage .cap { position: absolute; left: 8px; bottom: 6px; font-size: 12px; color: var(--muted); }
  .stage .key { position: absolute; right: 8px; top: 6px; font-weight: 700; color: var(--press); font-size: 14px; }
  .label { font-weight: 600; margin-bottom: 6px; }
  .strip { display: flex; gap: 4px; flex-wrap: wrap; }
  .t { width: 70px; border-radius: 8px; border: 1px solid var(--line); background: #fff; padding: 3px; font-size: 11px; text-align: center; cursor: pointer; }
  .t .spr { width: 60px; height: 60px; background-repeat: no-repeat; margin: 0 auto; }
  .t.on { outline: 2px solid var(--ink); }
  .t.link { border-color: var(--link); background: #fff4eb; }
  .t .press { color: var(--press); font-weight: 700; } .t .note { color: var(--mp); font-weight: 600; }
  .bar { height: 4px; background: var(--line); border-radius: 2px; margin-top: 3px; }
  .legend { font-size: 13px; color: var(--muted); margin: 6px 0 0; } .legend b { font-weight: 600; }
  .arena { position: relative; width: 760px; height: 230px; border-radius: 12px; overflow: hidden; border: 1px solid var(--line);
           background: linear-gradient(#f4f6fb 0 62%, #e9e4d8 62% 100%); }
  .arena .f { position: absolute; background-repeat: no-repeat; transform-origin: 50% 50%; }
  .arena .tag { position: absolute; font-size: 11px; font-weight: 600; white-space: nowrap; transform: translateX(-50%); }
  .arena .edge { position: absolute; top: 0; bottom: 0; width: 6px; background: repeating-linear-gradient(45deg,#adb5bd 0 6px,#dee2e6 6px 12px); }
  .arena .key { position: absolute; right: 12px; top: 10px; font-weight: 700; color: var(--press); font-size: 18px; }
  .arena .tick { position: absolute; left: 12px; top: 10px; font-size: 12px; color: var(--muted); }
  .caption { width: 760px; min-height: 44px; margin: 8px 0 4px; font-size: 15px; }
  .ctl { font-size: 13px; color: var(--muted); } .ctl button { font: inherit; margin-right: 6px; }
  .hp { position: absolute; top: 30px; font-size: 12px; }
  .stat { display: grid; grid-template-columns: 300px 1fr 150px; gap: 10px; align-items: center; margin: 6px 0; max-width: 900px; }
  .stat .track { height: 16px; background: #f1f3f5; border-radius: 4px; position: relative; }
  .stat .fill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 4px; }
  .stat .num { font-variant-numeric: tabular-nums; font-size: 13px; color: var(--muted); }
  .fine { font-size: 13px; color: var(--muted); max-width: 820px; }
</style></head><body>
<h1>The block on the landing of a plain jump</h1>
<p class="blurb">Davis's frames and sprites, played at a third of game speed. On the landing crouch (frame 215), Defend doesn't block: it rolls.
The block that fires when a swing or a thrown weapon is about to hit presses Defend, so on that crouch it rolls instead, without checking where the roll will end.
After a flip this is already off (the landing is the model's choice); after a plain jump it isn't.</p>
<p class="legend"><b style="color:var(--link)">Orange</b> frames take a key; <b style="color:var(--press)">red</b> is the key pressed. Click a frame to stop on it.</p>

<h2>The flip and the plain jump land on the same crouch</h2>
<p class="blurb">Frame 215 is the crouch after any jump. Since 11-30 the model chooses what happens there after a flip: it is asked
mid-air, with the normal menu plus the crouch's own moves. A plain jump never got that: nobody asks, and the block reflex can still press Defend there.</p>
<div id="compare"></div>
<div id="sources"></div>

<h2>The frames</h2>
<div id="strips"></div>

<h2>Two moments from the logs</h2>
<p class="blurb">Positions and frames as logged, one tick at a time. Davis's label is blue, Firen's red.</p>
<div id="replays"></div>

<h2>How often, and how it went</h2>
<p class="blurb">1,686 runs from September to November: ${stats.landings.toLocaleString('en')} landings from a plain jump.</p>
<div id="stats"></div>
<p class="fine">The last four bars compare situations that weren't matched: a block standing is often a block under steady pressure, so this isn't a controlled test. "In the 45 ticks after" counts any HP lost in the 1.5 seconds after the block starts.</p>

<script>
const STRIPS = ${JSON.stringify(strips)};
const COMPARE = ${JSON.stringify(compare)};
const SOURCES = ${JSON.stringify(sources)};
const REPLAYS = ${JSON.stringify(replays)};
const STATS = ${JSON.stringify(stats)};
function spr(el, s, size) {
  if (!s) return;
  const k = size / Math.max(s.w, s.h);
  el.style.backgroundImage = 'url("' + s.url + '")';
  el.style.backgroundSize = (s.sw * k) + 'px ' + (s.sh * k) + 'px';
  el.style.backgroundPosition = (-s.x * k + (size - s.w * k) / 2) + 'px ' + (-s.y * k + (size - s.h * k) / 2) + 'px';
}
// Frame strips, as on parked-links.html.
function renderStrips(list, sroot) {
for (const r of list) {
  const row = document.createElement('div'); row.className = 'row';
  const stage = document.createElement('div'); stage.className = 'stage';
  stage.innerHTML = '<div class="spr"></div><div class="cap"></div><div class="key"></div>';
  const right = document.createElement('div');
  right.innerHTML = '<div class="label"></div><div class="strip"></div>';
  right.querySelector('.label').textContent = r.label;
  const strip = right.querySelector('.strip');
  let at = 0, left = r.frames[0].ticks, paused = false;
  const cells = r.frames.map((f, i) => {
    const c = document.createElement('div');
    c.className = 't' + (f.links.length ? ' link' : '');
    c.innerHTML = '<div class="spr"></div><div>' + f.id + ' · ' + f.name + '</div><div>' + f.ticks + 't</div>'
      + (f.press ? '<div class="press">' + f.press + '</div>' : '')
      + (f.note ? '<div class="note">' + f.note + '</div>' : '')
      + '<div class="bar" style="width:' + Math.min(100, f.ticks * 10) + '%"></div>';
    spr(c.querySelector('.spr'), f.sprite, 60);
    c.onclick = () => { paused = !paused || at !== i; at = i; show(); };
    strip.appendChild(c);
    return c;
  });
  const show = () => {
    const f = r.frames[at];
    spr(stage.querySelector('.spr'), f.sprite, 160);
    stage.querySelector('.cap').textContent = f.name + ' · frame ' + f.id;
    stage.querySelector('.key').textContent = f.press ?? '';
    cells.forEach((c, j) => c.classList.toggle('on', j === at));
  };
  row.appendChild(stage); row.appendChild(right); sroot.appendChild(row);
  show();
  setInterval(() => {
    if (paused || --left > 0) return;
    at = (at + 1) % r.frames.length; left = r.frames[at].ticks + (at === 0 ? 6 : 0); show();
  }, 100);
}
}
renderStrips(COMPARE, document.getElementById('compare'));
renderStrips(STRIPS, document.getElementById('strips'));
// Replays: both fighters placed by their logged x and z.
const rroot = document.getElementById('replays');
const W = 760, H = 230, GROUND = 200;
for (const rp of REPLAYS) {
  const h = document.createElement('h3'); h.textContent = rp.title; rroot.appendChild(h);
  const s = document.createElement('div'); s.className = 'fine'; s.textContent = rp.sub; rroot.appendChild(s);
  const xs = rp.ticks.flatMap((t) => [t.me.x, t.en?.x]).filter((x) => x != null);
  const lo = Math.min(...xs) - 90, hi = Math.max(...xs) + 90;
  const span = Math.max(hi - lo, 380), x0 = (lo + hi) / 2 - span / 2;
  const k = W / span;
  const zs = rp.ticks.flatMap((t) => [t.me.z, t.en?.z]).filter((z) => z != null);
  const zMid = (Math.min(...zs) + Math.max(...zs)) / 2;
  const arena = document.createElement('div'); arena.className = 'arena';
  arena.innerHTML = '<div class="tick"></div><div class="key"></div>'
    + (x0 < 0 ? '<div class="edge" style="left:' + (-x0 * k - 6) + 'px"></div>' : '');
  const mk = (cls) => { const d = document.createElement('div'); d.className = cls; arena.appendChild(d); return d; };
  const enEl = mk('f'), meEl = mk('f'), enTag = mk('tag'), meTag = mk('tag');
  meTag.style.color = '#1864ab'; enTag.style.color = '#c2255c';
  const cap = document.createElement('div'); cap.className = 'caption';
  const ctl = document.createElement('div'); ctl.className = 'ctl';
  ctl.innerHTML = '<button>⏸ pause</button><button>◀ tick</button><button>tick ▶</button><span></span>';
  rroot.appendChild(arena); rroot.appendChild(cap); rroot.appendChild(ctl);
  const place = (el, tag, f, label, lift) => {
    if (!f || !f.sprite) { el.style.display = 'none'; tag.style.display = 'none'; return; }
    el.style.display = tag.style.display = '';
    const sc = f.sprite.cell ? f.sprite.w / f.sprite.cell : 1;   // sheet px per game px
    const size = (f.sprite.w / sc) * k;                             // the cell, in screen px
    const sx = (f.x - x0) * k, base = GROUND + (f.z - zMid) * 0.5;
    el.style.width = el.style.height = size + 'px';
    spr(el, f.sprite, size);
    el.style.left = (f.left ? sx - (90 - f.cx) * k : sx - f.cx * k) + 'px';
    el.style.top = (base - size * 0.9) + 'px';
    el.style.transform = f.left ? 'scaleX(-1)' : '';
    el.style.zIndex = Math.round(f.z);
    tag.style.left = sx + 'px'; tag.style.top = (base - size * 0.9 - 16 - lift) + 'px';
    tag.textContent = label + ' · ' + f.name + ' ' + f.frame;
  };
  let at = 0, paused = false;
  const show = () => {
    const t = rp.ticks[at];
    place(meEl, meTag, t.me, 'Davis', 0); place(enEl, enTag, t.en, 'Firen', t.en && Math.abs(t.en.x - t.me.x) < 140 ? 16 : 0);
    arena.querySelector('.tick').textContent = 'tick ' + t.tick + ' · Davis HP ' + t.me.hp;
    arena.querySelector('.key').textContent = t.key ? t.key + ' pressed (the block)' : '';
    cap.textContent = t.cap;
    ctl.querySelector('span').textContent = (at + 1) + ' / ' + rp.ticks.length;
  };
  const [pause, back, fwd] = ctl.querySelectorAll('button');
  pause.onclick = () => { paused = !paused; pause.textContent = paused ? '▶ play' : '⏸ pause'; };
  back.onclick = () => { paused = true; pause.textContent = '▶ play'; at = (at - 1 + rp.ticks.length) % rp.ticks.length; show(); };
  fwd.onclick = () => { paused = true; pause.textContent = '▶ play'; at = (at + 1) % rp.ticks.length; show(); };
  show();
  let hold = 0;
  setInterval(() => {
    if (paused) return;
    if (hold > 0) { hold--; return; }
    at = (at + 1) % rp.ticks.length;
    hold = rp.ticks[at].cap !== rp.ticks[(at - 1 + rp.ticks.length) % rp.ticks.length].cap ? 8 : (at === 0 ? 10 : 0);
    show();
  }, 110);
}
// Numbers as bars.
let st = document.getElementById('sources');
const bar = (label, part, of, color, num) => {
  const d = document.createElement('div'); d.className = 'stat';
  d.innerHTML = '<div></div><div class="track"><div class="fill"></div></div><div class="num"></div>';
  d.children[0].textContent = label;
  d.querySelector('.fill').style.width = (100 * part / of) + '%';
  d.querySelector('.fill').style.background = color;
  d.querySelector('.num').textContent = num;
  st.appendChild(d);
};
const head = (t) => { const h = document.createElement('h3'); h.textContent = t; st.appendChild(h); };
const pct = (a, b) => Math.round(100 * a / b) + '%';
head('Where the ' + SOURCES.total.toLocaleString('en') + ' plain jumps came from');
for (const s of SOURCES.rows) bar(s.what, s.n, SOURCES.total, 'var(--mp)', s.n.toLocaleString('en') + ' (' + pct(s.n, SOURCES.total) + ')');
st = document.getElementById('stats');
const rolls = STATS.swing + STATS.thrown;
head('A block rolled on the landing');
bar('Swing block', STATS.swing, STATS.landings, 'var(--link)', STATS.swing + ' of ' + STATS.landings.toLocaleString('en') + ' landings');
bar('Block against a weapon or ball', STATS.thrown, STATS.landings, 'var(--link)', STATS.thrown + ' of ' + STATS.landings.toLocaleString('en'));
bar('Since 2026-11-20', STATS.recent, rolls, '#adb5bd', STATS.recent + ' of those ' + rolls);
head('The roll itself');
bar('Hit while rolling', STATS.hitInRoll, rolls, 'var(--press)', STATS.hitInRoll + ' of ' + rolls);
bar('Swing block: ended past the enemy', STATS.swingPast, STATS.swing, 'var(--mp)', STATS.swingPast + ' of ' + STATS.swing);
bar('Swing block: ended within 60 of it', STATS.swingNear, STATS.swing, 'var(--mp)', STATS.swingNear + ' of ' + STATS.swing);
head('Hit in the 45 ticks after the block started');
for (const a of STATS.after) bar(a.what, a.hurt, a.n, a.what.includes('roll') ? 'var(--ok)' : '#868e96',
  pct(a.hurt, a.n) + ' of ' + a.n.toLocaleString('en') + ', ' + Math.round(a.lost / a.n) + ' HP each');
</script></body></html>`;
fs.writeFileSync(OUT, html);
console.log('wrote', OUT, 'sprites from', REL);
