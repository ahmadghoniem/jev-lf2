/**
 * Writes `runs/<id>/clips/review.html`: every clip of a cut (`review-clips.mjs`) as a player,
 * with the moments, our HP drops and the foe's marked on a bar under the video (click one to go
 * there), the tick and game time as it plays, and agy's answer beside it with its ticks as
 * links. A bar for the whole game shows where each clip lies, so overlaps are visible (the user,
 * 2026-10-18: tick numbers alone cannot be pictured). Game times are m:ss.s, video times m:ss.
 *
 *   node scripts/review-page.mjs runs/<id>
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const out = join(dir ?? '', 'clips');
if (!dir || !existsSync(join(out, 'clips.json'))) {
  console.error('usage: node scripts/review-page.mjs runs/<id> (after review-clips.mjs)');
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
const clips = JSON.parse(readFileSync(join(out, 'clips.json'), 'utf8'));
const read = (f) => (existsSync(join(out, f)) ? readFileSync(join(out, f), 'utf8') : null);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const game = (tick) => { const s = tick / 30; return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
const video = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const lastTick = manifest.loop?.ticks ?? Math.max(...clips.map((c) => c.hi));
const foeName = readFileSync(join(dir, 'ticks.jsonl'), 'utf8').match(/"threats":\[\{[^}]*?"name":"([^"]+)"/)?.[1] ?? 'the foe';

// The log rows of a clip: tick, our HP, the foe's HP (columns 1, 2 and 7 of the table).
function rows(n) {
  return (read(`clip-${n}.log.txt`) ?? '').split('\n').map((l) => l.split(' | '))
    .filter((c) => /^\d+$/.test(c[0]?.trim())).map((c) => ({ tick: Number(c[0]), hp: Number(c[1]), foe: Number(c[6]) }));
}

function marks(clip, list) {
  const m = [];
  for (const x of clip.moments ?? []) {
    if (x.kind === 'misses') for (const a of x.run) m.push({ tick: a.tick, kind: 'miss', label: `${a.name}, no damage` });
    else if (x.kind === 'hp_loss') m.push({ tick: x.from, kind: 'loss', label: `HP loss starts (${x.hp} -> ${x.hp - x.lost})` });
    else if (x.kind === 'odd') m.push({ tick: x.tick, kind: 'odd', label: `odd: ${x.what}` });
    else m.push({ tick: x.tick, kind: x.kind, label: x.kind === 'note' ? `note: ${x.text}` : x.text });
  }
  list.forEach((r, i) => {
    if (i && r.hp < list[i - 1].hp - 1) m.push({ tick: r.tick, kind: 'ourhit', label: `our HP ${list[i - 1].hp} -> ${r.hp}` });
    if (i && r.foe < list[i - 1].foe) m.push({ tick: r.tick, kind: 'foehit', label: `foe HP ${list[i - 1].foe} -> ${r.foe}` });
  });
  return m.filter((x) => list.some((r) => r.tick === x.tick));
}

// Enough markdown for agy's reports: headings, lists, `code`, **bold**; "tick N" becomes a link.
function md(text, n) {
  const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\b[Tt]icks? (\d+)/g, (all, t) => `<a href="#" data-clip="${n}" data-tick="${t}">${all}</a>`);
  const html = []; let list = false;
  for (const line of text.replace(/^<!--.*?-->\n?/s, '').split('\n')) {
    const item = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/);
    if (item && !list) { html.push('<ul>'); list = true; }
    if (!item && list) { html.push('</ul>'); list = false; }
    if (/^#{1,3} /.test(line)) html.push(`<h4>${inline(line.replace(/^#+ /, ''))}</h4>`);
    else if (item) html.push(`<li>${inline(item[1])}</li>`);
    else if (line.trim()) html.push(`<p>${inline(line)}</p>`);
  }
  if (list) html.push('</ul>');
  return html.join('\n');
}

const sections = clips.map((c) => {
  const list = rows(c.n);
  const ticks = list.map((r) => r.tick);
  const len = ticks.length || 1;
  const answer = read(`clip-${c.n}.agy.md`);
  const head = answer?.match(/^<!--(.*?)-->/s)?.[1]?.trim();
  const pins = marks(c, list).map((x) => {
    const i = ticks.indexOf(x.tick);
    return `<button class="pin ${x.kind}" style="left:${((i + 0.5) / len) * 100}%" data-clip="${c.n}" data-tick="${x.tick}"`
      + ` title="tick ${x.tick} (game ${game(x.tick)}, video ${video(i)}): ${esc(x.label)}"></button>`;
  }).join('');
  return `<section class="clip" id="clip-${c.n}">
  <h2>Clip ${c.n} <span class="kind">${esc(c.kind.replace(/\+/g, ', ').replace('hp_loss', 'HP loss'))}</span></h2>
  <p class="span">Game ${game(c.lo)} to ${game(c.hi)} (ticks ${c.lo}-${c.hi}), ${len} ticks, about ${(len / 30).toFixed(1)} s of game, ${video(len)} of video.</p>
  <ol class="moments">${(c.moments ?? []).map((m) => `<li>${esc(m.text)}</li>`).join('')}</ol>
  <div class="grid">
    <div class="player">
      <video id="v-${c.n}" src="clip-${c.n}.mp4" controls preload="metadata" data-ticks="${ticks.join(',')}"></video>
      <div class="bar">${pins}<div class="head" id="h-${c.n}"></div></div>
      <div class="now"><span id="now-${c.n}">tick ${ticks[0]} (game ${game(ticks[0])})</span>
        <span class="rates">${[1, 4, 16].map((r) => `<button data-clip="${c.n}" data-rate="${r}">${r} tick${r > 1 ? 's' : ''}/s</button>`).join('')}</span></div>
    </div>
    <div class="answer">${answer ? `<p class="meta">${esc(head ?? '')}</p>${md(answer, c.n)}` : '<p class="meta">No agy answer for this clip.</p>'}</div>
  </div>
</section>`;
});

const overview = clips.map((c) => `<a class="span-${c.kind.split('+')[0]}" href="#clip-${c.n}" style="left:${(c.lo / lastTick) * 100}%;width:${Math.max(0.6, ((c.hi - c.lo + 1) / lastTick) * 100)}%"`
  + ` title="clip ${c.n}: game ${game(c.lo)}-${game(c.hi)}">${c.n}</a>`).join('');
const table = clips.map((c) => `<tr><td><a href="#clip-${c.n}">${c.n}</a></td><td>${esc(c.kind.replace(/\+/g, ', '))}</td>`
  + `<td class="num">${game(c.lo)}</td><td class="num">${game(c.hi)}</td><td class="num">${c.hi - c.lo + 1} (${((c.hi - c.lo + 1) / 30).toFixed(1)} s)</td></tr>`).join('');

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Clips of ${esc(manifest.id ?? dir)}</title>
<style>
  :root { --bg: oklch(0.985 0.004 250); --panel: #fff; --ink: oklch(0.22 0.02 260); --muted: oklch(0.5 0.02 260);
    --line: oklch(0.9 0.01 260); --accent: oklch(0.55 0.15 255); --loss: oklch(0.58 0.2 25); --hit: oklch(0.6 0.15 150);
    --odd: oklch(0.65 0.17 60); --miss: oklch(0.55 0.12 300); }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.55 system-ui, "Segoe UI", sans-serif; }
  main { max-width: 1400px; margin: 0 auto; padding: 32px 24px 80px; }
  h1 { margin: 0 0 4px; font-size: 1.6rem; } .lede { color: var(--muted); margin: 0 0 20px; }
  table { border-collapse: collapse; margin: 12px 0 28px; } th, td { padding: 5px 12px; border-bottom: 1px solid var(--line); text-align: left; }
  th { color: var(--muted); font-size: 0.85rem; } .num { text-align: right; font-variant-numeric: tabular-nums; }
  .whole { position: relative; height: 30px; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; margin: 8px 0 4px; }
  .whole a { position: absolute; top: 3px; bottom: 3px; background: var(--accent); opacity: 0.75; color: #fff; border-radius: 4px;
    font-size: 0.75rem; text-align: center; text-decoration: none; overflow: hidden; }
  .whole a.span-hp_loss, .whole a.span-end { background: var(--loss); } .whole a.span-misses { background: var(--miss); } .whole a.span-odd { background: var(--odd); }
  .scale { display: flex; justify-content: space-between; color: var(--muted); font-size: 0.78rem; }
  .clip { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 20px 22px; margin: 0 0 22px; }
  .clip h2 { margin: 0; font-size: 1.2rem; } .kind { color: var(--muted); font-weight: 500; font-size: 0.95rem; margin-left: 6px; }
  .span { color: var(--muted); margin: 2px 0 6px; } .moments { margin: 0 0 12px; padding-left: 22px; }
  .grid { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 20px; align-items: start; }
  @media (max-width: 1000px) { .grid { grid-template-columns: 1fr; } }
  video { width: 100%; border-radius: 8px; background: #000; display: block; }
  .bar { position: relative; height: 26px; margin: 8px 0 4px; background: oklch(0.96 0.005 260); border-radius: 5px; }
  .pin { position: absolute; top: 3px; width: 8px; height: 20px; margin-left: -4px; border: 0; border-radius: 3px; cursor: pointer; padding: 0; background: var(--accent); }
  .pin.ourhit { background: var(--loss); height: 10px; top: 13px; } .pin.foehit { background: var(--hit); height: 10px; top: 3px; }
  .pin.miss { background: var(--miss); } .pin.odd { background: var(--odd); } .pin.loss, .pin.end { background: var(--loss); }
  .head { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--ink); pointer-events: none; }
  .now { display: flex; justify-content: space-between; align-items: center; font-variant-numeric: tabular-nums; font-size: 0.9rem; }
  .rates button { margin-left: 4px; border: 1px solid var(--line); background: #fff; border-radius: 5px; padding: 2px 8px; cursor: pointer; }
  .legend span { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin: 0 4px 0 12px; vertical-align: -1px; }
  .answer { max-height: 640px; overflow-y: auto; border: 1px solid var(--line); border-radius: 8px; padding: 4px 14px; font-size: 0.9rem; }
  .answer h4 { margin: 14px 0 4px; } .answer ul { padding-left: 18px; margin: 4px 0; } .answer p { margin: 4px 0; }
  .meta { color: var(--muted); font-size: 0.78rem; } code { font: 0.85em ui-monospace, Consolas, monospace; background: oklch(0.97 0.006 260); padding: 0 4px; border-radius: 3px; }
</style></head><body><main>
<h1>Clips of game ${esc(manifest.id ?? dir)}</h1>
<p class="lede">${esc(manifest.character)} v ${esc(foeName)}, ${esc(manifest.difficulty)} difficulty, ${esc(manifest.loop?.outcome ?? '')}, ${game(lastTick)} of game.
Each video shows one tick per second, so 1 s of game is 30 s of video. Click a mark or a tick in an answer to go there.</p>
<div class="legend">Marks:<span style="background:var(--loss)"></span>our HP drops / HP loss starts<span style="background:var(--hit)"></span>foe HP drops<span style="background:var(--miss)"></span>attack with no damage<span style="background:var(--odd)"></span>odd behaviour<span style="background:var(--accent)"></span>note</div>
<div class="whole">${overview}</div><div class="scale"><span>0:00.0</span><span>${game(lastTick / 2)}</span><span>${game(lastTick)}</span></div>
<table><tr><th>Clip</th><th>Moments</th><th class="num">From</th><th class="num">To</th><th class="num">Ticks</th></tr>${table}</table>
${sections.join('\n')}
</main>
<script>
const game = (t) => { const s = t / 30; return Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0'); };
const vid = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
for (const v of document.querySelectorAll('video')) {
  const n = v.id.slice(2); const ticks = v.dataset.ticks.split(',').map(Number);
  const show = () => { const i = Math.min(ticks.length - 1, Math.floor(v.currentTime));
    document.getElementById('now-' + n).textContent = 'tick ' + ticks[i] + ' (game ' + game(ticks[i]) + ', video ' + vid(v.currentTime) + ')';
    document.getElementById('h-' + n).style.left = ((v.currentTime / ticks.length) * 100) + '%'; };
  v.addEventListener('timeupdate', show); v.addEventListener('seeked', show);
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-clip]'); if (!el) return;
  const v = document.getElementById('v-' + el.dataset.clip); if (!v) return;
  if (el.dataset.rate) { v.playbackRate = Number(el.dataset.rate); return; }
  const ticks = v.dataset.ticks.split(',').map(Number); const i = ticks.findIndex((t) => t >= Number(el.dataset.tick));
  if (i < 0) return; e.preventDefault(); v.currentTime = i + 0.5; v.pause(); v.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
});
</script></body></html>
`;
writeFileSync(join(out, 'review.html'), html);
console.log(`wrote ${join(out, 'review.html')}`);
