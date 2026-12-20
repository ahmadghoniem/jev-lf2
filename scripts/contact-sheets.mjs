import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { arg, has } from '../src/cli.mjs';

const dir = resolve(process.argv[2] ?? '');
const FPS_SHEET = Number(arg('fps', 2));
const PER_SHEET = 16;
const STRIP_MAX = Number(arg('strips', 12));
const LAG_FRAMES = Number(arg('lag', 2));
const FONT = 'C\\:/Windows/Fonts/arial.ttf';

const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
if (!manifest.video || !existsSync(join(dir, 'game.mkv'))) { console.error(`${dir}: no game.mkv`); process.exit(1); }
const rows = readFileSync(join(dir, 'ticks.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const start = Date.parse(manifest.startedAt);
const videoSec = (row) => (start + row.t - manifest.video.startMs) / 1000 + LAG_FRAMES / manifest.video.fps;
const byTick = new Map(rows.map((r) => [r.tick, r]));
const out = join(dir, 'sheets');
if (existsSync(out)) rmSync(out, { recursive: true });
mkdirSync(out, { recursive: true });
const tmp = join(out, 'tmp');
mkdirSync(tmp);

function ff(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
}

function grab(row, file, label, width) {
  const text = label.replace(/[:\\']/g, ' ');
  ff(['-ss', videoSec(row).toFixed(3), '-i', join(dir, 'game.mkv'), '-frames:v', '1',
    '-vf', `scale=${width}:-2,drawtext=fontfile='${FONT}':text='${text}':x=6:y=6:fontsize=${Math.round(width / 22)}:fontcolor=yellow:box=1:boxcolor=black@0.7`,
    file]);
  return existsSync(file) ? file : null;
}

function tile(files, cols, file) {
  const inputs = files.flatMap((f) => ['-i', f]);
  const rowsN = Math.ceil(files.length / cols);
  if (files.length === 1) { ff(['-i', files[0], '-frames:v', '1', file]); return rowsN; }
  const layout = files.map((_, i) => `${(i % cols) ? Array.from({ length: i % cols }, (_, k) => `w${k}`).join('+') : '0'}_${Math.floor(i / cols) ? Array.from({ length: Math.floor(i / cols) }, (_, k) => `h${k * cols}`).join('+') : '0'}`).join('|');
  ff([...inputs, '-filter_complex', `${files.map((_, i) => `[${i}:v]`).join('')}xstack=inputs=${files.length}:layout=${layout}:fill=black`, '-frames:v', '1', file]);
  return rowsN;
}

const live = rows.filter((r) => r.me);
const step = Math.max(1, Math.round(30 / FPS_SHEET));
const picks = live.filter((r, i) => i % step === 0);
const sheets = [];
for (let s = 0; s * PER_SHEET < picks.length; s++) {
  const chunk = picks.slice(s * PER_SHEET, (s + 1) * PER_SHEET);
  const files = chunk.map((r, i) => grab(r, join(tmp, `s${s}-${i}.png`), `tick ${r.tick} (${(r.tick / 30).toFixed(1)} s)`, 320)).filter(Boolean);
  if (!files.length) continue;
  const name = `sheet-${String(s + 1).padStart(2, '0')}-t${chunk[0].tick}-${chunk.at(-1).tick}.jpg`;
  tile(files, 4, join(out, name));
  sheets.push(name);
}

const strips = [];
const auditFile = join(dir, 'audit.json');
if (existsSync(auditFile)) {
  const audit = JSON.parse(readFileSync(auditFile, 'utf8'));
  const seen = new Map();
  const moments = audit.moments.filter((m) => {
    const key = `${m.kind}|${m.cause ?? ''}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    return has('all') || seen.get(key) <= 2;
  }).slice(0, STRIP_MAX);
  for (const [n, m] of moments.entries()) {
    const mid = m.center ?? (m.kind === 'misses' ? m.lo : Math.round((m.lo + m.hi) / 2));
    const ticks = [-3, -2, -1, 0, 1, 2, 3].map((d) => mid + d).filter((t) => byTick.get(t)?.me);
    if (!ticks.length) continue;
    const files = ticks.map((t, i) => grab(byTick.get(t), join(tmp, `m${n}-${i}.png`), `tick ${t}`, 640)).filter(Boolean);
    if (!files.length) continue;
    const name = `strip-${String(n + 1).padStart(2, '0')}-${m.kind}-t${ticks[0]}-${ticks.at(-1)}.jpg`;
    tile(files, 4, join(out, name));
    strips.push({ name, kind: m.kind, cause: m.cause ?? null, lo: m.lo, hi: m.hi, center: mid });
  }
}
rmSync(tmp, { recursive: true });
writeFileSync(join(out, 'index.md'), [
  `# ${manifest.id}: ${manifest.character} v ${manifest.vs} (${manifest.difficulty})`, '',
  `Overview sheets: ${FPS_SHEET} frames per second of game, 16 per sheet, tick burned on each tile; video lag of ${LAG_FRAMES} frames corrected.`,
  ...sheets.map((s) => `- ${s}`), '',
  'Strips: 7 frames at full rate (tick -3..+3) around the audit\'s flagged moments (at most 2 per kind and cause).',
  ...strips.map((s) => `- ${s.name}: ${s.kind}${s.cause ? ` (${s.cause})` : ''}, ticks ${s.lo}-${s.hi}`), '',
].join('\n'));
console.log(`${manifest.id}: ${sheets.length} sheets, ${strips.length} strips -> ${out}`);
