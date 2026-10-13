/**
 * Cuts review clips from a recorded game (`play.mjs --video`) and, with `--agy`, has agy watch
 * each one against the log for the same ticks.
 *
 *   node scripts/review-clips.mjs runs/<id>                 # clips and contact sheets only
 *   node scripts/review-clips.mjs runs/<id> --agy           # and agy's review of each
 *   node scripts/review-clips.mjs runs/<id> --agy --only 2  # agy on clip 2 only
 *
 * Moments, in this order until `--max` (6): the user's notes, the end of the game, the biggest
 * HP losses (60+ within 2 s), and runs of 3+ plain punches that hit nothing within 3 s. Each clip
 * is `--before` (75) ticks before the moment to `--after` (45) after.
 *
 * A clip has one frame per tick, each shown for 1 s: agy samples a video at 1 frame a second
 * (a 30 fps test clip showed it frames 14, 44, 74, ...), so at game speed it would see one tick
 * in 30. A band above the picture carries the log for that tick. Files go to
 * `runs/<id>/clips/`: `clip-<n>.mp4`, `clip-<n>.log.txt` (the log slice), `clip-<n>-sheet-<k>.jpg`
 * (every 3rd tick, 3x3, for reading frames as images), and with `--agy` `clip-<n>.agy.md`.
 * The agy agent is `src/capture/agy-video.md`, copied to agy's agents folder when it differs.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, copyFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { arg, has, readJsonl } from '../src/cli.mjs';

const dir = process.argv[2];
if (!dir || !existsSync(join(dir, 'manifest.json'))) {
  console.error('usage: node scripts/review-clips.mjs runs/<id> [--agy] [--only n] [--max 6] [--before 75] [--after 45] [--model id]');
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
if (!manifest.video) { console.error(`${dir} has no video (play with --video)`); process.exit(1); }
const MAX = Number(arg('max', 6));
const BEFORE = Number(arg('before', 75));
const AFTER = Number(arg('after', 45));
const MODEL = arg('model', 'gemini-3.8-flash-medium');
const ONLY = arg('only', null);

// After our fighter is out the log keeps ticking without it (`dead` rows); clips show those too.
const all = readJsonl(join(dir, 'ticks.jsonl'));
const ticks = all.filter((t) => t.me);
const judgements = readJsonl(join(dir, 'judgements.jsonl'));
const notes = readJsonl(join(dir, 'notes.jsonl'));
const byTick = new Map(ticks.map((t) => [t.tick, t]));
const startedMs = Date.parse(manifest.startedAt);
const videoSec = (t) => (startedMs + t.t - manifest.video.startMs) / 1000;
const us = manifest.character;
const keyNames = Object.fromEntries(Object.entries(manifest.keys
  ?? { up: 'KeyI', down: 'Comma', left: 'KeyJ', right: 'KeyL', attack: 'KeyK', jump: 'Space', defend: 'Period' })
  .map(([name, code]) => [code, name]));
const foeOf = (t) => t.threats?.[0];
const sec = (tick) => (tick / 30).toFixed(1);

// --- moments
const moments = [];
for (const n of notes) moments.push({ tick: n.tick, kind: 'note', text: n.text });
const last = ticks.at(-1);
moments.push({ tick: last.tick, kind: 'end',
  text: `${manifest.loop?.outcome ?? 'unknown'}; the log has our fighter until tick ${last.tick}` });

const losses = [];
for (let i = 0; i < ticks.length; i++) {
  const a = ticks[i];
  const b = ticks.find((t) => t.tick >= a.tick + 60) ?? last;
  const lost = a.me.hp - b.me.hp;
  if (lost >= 60 && (i === 0 || ticks[i - 1].me.hp === a.me.hp)) losses.push({ tick: a.tick, lost });
}
losses.sort((x, y) => y.lost - x.lost);
for (const l of losses) moments.push({ tick: l.tick + 15, kind: 'hp_loss', text: `lost ${l.lost} HP in 60 ticks from tick ${l.tick}` });

// A plain punch starts on frame 60 or 65 (the same for every fighter); it hit if the foe's HP
// dropped within 12 ticks.
const punches = [];
for (let i = 1; i < ticks.length; i++) {
  const t = ticks[i];
  if ((t.me.frame === 60 || t.me.frame === 65) && ticks[i - 1].me.frame !== t.me.frame) {
    const foe = foeOf(t);
    const later = ticks.find((u) => u.tick >= t.tick + 12);
    const after = later && foe ? later.threats?.find((x) => x.slot === foe.slot) : null;
    punches.push({ tick: t.tick, hit: !!(foe && after && after.hp < foe.hp), dx: foe?.dx, dz: foe?.dz });
  }
}
const missed = punches.filter((p) => !p.hit);
for (let i = 0; i + 2 < missed.length; i++) {
  if (missed[i + 2].tick - missed[i].tick <= 90) {
    const run = missed.slice(i, i + 3);
    moments.push({ tick: run[0].tick + 20, kind: 'misses',
      text: `plain punches that hit nothing at ticks ${run.map((p) => `${p.tick} (dx ${p.dx}, dz ${p.dz})`).join(', ')}` });
    i += 2;
  }
}

// One clip per stretch of game: a moment whose window overlaps an earlier clip's is dropped.
const clips = [];
for (const m of moments) {
  if (clips.length >= MAX) break;
  const lo = Math.max(ticks[0].tick, m.tick - BEFORE);
  const hi = Math.min(all.at(-1).tick, m.tick + AFTER);
  if (clips.some((c) => lo <= c.hi && hi >= c.lo)) continue;
  if (videoSec(byTick.get(lo) ?? ticks.find((t) => t.tick >= lo)) < 0) continue;
  clips.push({ ...m, lo, hi, n: clips.length + 1 });
}

const out = join(dir, 'clips');
mkdirSync(out, { recursive: true });

// --- the band and the log slice
const pad = (s, n) => String(s).padEnd(n);
const keyText = (keys) => (keys ?? []).map((k) => keyNames[k] ?? k).join('+') || '-';
// The move a frame belongs to, from the fighter's move list: a move is the block of frames from
// its entry frame on. Frames 20-29 are the swings of a held weapon, the same for every fighter.
const profiles = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'build', '_profiles.json'), 'utf8'));
function moveOf(name, frame) {
  if (frame >= 20 && frame <= 29) return 'weapon swing';
  const moves = profiles[name?.[0].toLowerCase() + name?.slice(1)]?.moves ?? [];
  const m = moves.filter((x) => x.name && x.entry <= frame && frame < x.entry + 20)
    .sort((a, b) => b.entry - a.entry)[0];
  // Reach only for the plain moves: a special's reach includes the distance it travels.
  return m && frame >= 60 ? (m.category === 'basic' && m.kind === 'melee' && m.reach ? `${m.name}, reach ${m.reach}` : m.name) : null;
}
const pose = (f, name) => `${f.frame} ${f.doing}${moveOf(name, f.frame) ? ` (${moveOf(name, f.frame)})` : ''}`
  + (f.holding ? ` holding ${f.holding}` : '');
function band(t, clip) {
  if (!t.me) return [`tick ${t.tick} (${sec(t.tick)} s)   clip ${clip.n}: ${clip.kind}`, `US ${us} out of the game: the log has no fighters from here`, ''];
  const foe = foeOf(t);
  const me = t.me;
  return [
    `tick ${t.tick} (${sec(t.tick)} s)   clip ${clip.n}: ${clip.kind}`,
    `US ${us}  HP ${me.hp} MP ${me.mp}  frame ${pose(me, us)}  facing ${me.facing}  `
      + `answer ${t.action} (${t.source})${t.reflex ? `  reflex: ${t.reflex}` : ''}  keys ${keyText(t.keys)}`,
    foe ? `FOE ${foe.name}  HP ${foe.hp}  frame ${pose(foe, foe.name)}  facing ${foe.facing}  dx ${foe.dx} dz ${foe.dz} (foe minus us)`
      : 'FOE none in play',
  ];
}
const assTime = (s) => {
  const h = Math.floor(s / 3600); const m = Math.floor(s / 60) % 60; const x = (s % 60).toFixed(2).padStart(5, '0');
  return `${h}:${String(m).padStart(2, '0')}:${x}`;
};
const assEscape = (s) => s.replace(/[{}\\]/g, '');

function logSlice(clip) {
  const rows = all.filter((t) => t.tick >= clip.lo && t.tick <= clip.hi);
  const lines = ['tick | US hp | mp | frame doing (move) | answer (source) reflex | keys | FOE hp | frame doing (move) | dx | dz'];
  for (const t of rows) {
    if (!t.me) { lines.push(`${pad(t.tick, 5)} | our fighter out of the game, no fighters logged`); continue; }
    const foe = foeOf(t);
    lines.push([t.tick, t.me.hp, t.me.mp, pose(t.me, us), `${t.action} (${t.source})${t.reflex ? ` ${t.reflex}` : ''}`,
      keyText(t.keys), ...(foe ? [foe.hp, pose(foe, foe.name), foe.dx, foe.dz] : ['-', '-', '-', '-'])].join(' | '));
  }
  const asks = judgements.filter((j) => j.tick >= clip.lo && j.tick <= clip.hi).map((j) => {
    const probs = Object.entries(j.answers?.action?.probabilities ?? {}).sort((a, b) => b[1] - a[1])
      .slice(0, 3).map(([k, p]) => `${k} ${Math.round(p * 100)}%`).join(', ');
    return `asked at tick ${j.tick}: answer ${j.action ?? `none (${j.miss ?? j.error ?? '?'})`}${probs ? ` (${probs})` : ''}`;
  });
  const near = notes.filter((n) => n.tick >= clip.lo && n.tick <= clip.hi).map((n) => `note at tick ${n.tick}: "${n.text}"`);
  return [...lines, '', 'Model asks in this clip (an answer takes effect a few ticks after its ask):', ...(asks.length ? asks : ['none']),
    ...(near.length ? ['', ...near] : [])].join('\n');
}

const ff = (args, cwd) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}: ${r.stderr}`);
};

for (const clip of clips) {
  if (ONLY && clip.n !== Number(ONLY)) continue;
  const rows = all.filter((t) => t.tick >= clip.lo && t.tick <= clip.hi);
  const from = videoSec(rows[0]) - 0.2;
  const to = videoSec(rows.at(-1)) + 0.2;
  const tmp = join(out, `tmp-${clip.n}`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp);
  // Every captured frame in the stretch; frame k is at `from + k / fps` in the video.
  ff(['-ss', from.toFixed(3), '-i', resolve(dir, manifest.video.file), '-t', (to - from).toFixed(3),
    '-vf', `fps=${manifest.video.fps}`, '-q:v', '3', join(tmp, 'f%05d.jpg')]);
  const list = []; const ass = [];
  rows.forEach((t, i) => {
    const k = Math.max(1, Math.round((videoSec(t) - from) * manifest.video.fps) + 1);
    const f = `f${String(k).padStart(5, '0')}.jpg`;
    list.push(`file '${existsSync(join(tmp, f)) ? f : list.at(-1)?.match(/'(.+)'/)[1]}'`, 'duration 1');
    ass.push(`Dialogue: 0,${assTime(i)},${assTime(i + 1)},B,${band(t, clip).map(assEscape).join('\\N')}`);
  });
  list.push(list.at(-2));   // the concat demuxer drops the last frame's duration otherwise
  writeFileSync(join(tmp, 'list.txt'), `${list.join('\n')}\n`);
  writeFileSync(join(tmp, 'band.ass'), ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1280', 'PlayResY: 794', '',
    '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV',
    'Style: B,Consolas,21,&H00FFFFFF,&H00000000,&H00000000,0,0,1,0,0,7,8,8,6', '',
    '[Events]', 'Format: Layer, Start, End, Style, Text', ...ass].join('\n'));
  const mp4 = `clip-${clip.n}.mp4`;
  ff(['-f', 'concat', '-i', 'list.txt', '-vf', 'pad=1280:794:0:90,subtitles=band.ass', '-r', '1',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', join('..', mp4)], tmp);
  ff(['-i', mp4, '-vf', "select='not(mod(n\\,3))',scale=640:-2,tile=3x3", '-fps_mode', 'passthrough', '-q:v', '3', '-y',
    `clip-${clip.n}-sheet-%d.jpg`], out);
  rmSync(tmp, { recursive: true, force: true });
  writeFileSync(join(out, `clip-${clip.n}.log.txt`), logSlice(clip));
  console.log(`clip ${clip.n}: ${clip.kind} at tick ${clip.tick} (ticks ${clip.lo}-${clip.hi}) ${clip.text}`);

  if (has('agy')) {
    const t0 = Date.now();
    const answer = await askAgy(clip, mp4);
    writeFileSync(join(out, `clip-${clip.n}.agy.md`), answer);
    console.log(`  agy answered in ${Math.round((Date.now() - t0) / 1000)} s -> ${join(out, `clip-${clip.n}.agy.md`)}`);
  }
}
writeFileSync(join(out, 'clips.json'), JSON.stringify(clips, null, 2));

// --- agy
function question(clip) {
  switch (clip.kind) {
    case 'note': return `The person watching paused here and wrote: "${clip.text}". What happened on screen that the note is about, and why?`;
    case 'end': return `The game ended (${clip.text}). What happened in the last exchange, and what finished ${us} off?`;
    case 'hp_loss': return `${us} ${clip.text}. What hit ${us}, from where, and what was ${us} doing when each hit landed?`;
    case 'misses': return `${us} threw ${clip.text}. For each punch, why did it miss: too far in x, off the foe's line in depth, the foe moving away, the foe not hittable, or something else?`;
    default: return 'What happens in this clip?';
  }
}

function installAgent() {
  const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'capture', 'agy-video.md');
  const dest = join(homedir(), '.gemini', 'config', 'agents', 'agy-video.md');
  if (!existsSync(dest) || readFileSync(dest, 'utf8') !== readFileSync(src, 'utf8')) copyFileSync(src, dest);
}

async function askAgy(clip, mp4) {
  installAgent();
  const clipPath = resolve(out, mp4).replace(/\\/g, '/');
  const text = [
    `# Task`, question(clip), '',
    `# Clip`, `${clipPath}: ticks ${clip.lo}-${clip.hi} of ${us} v ${foeOf(byTick.get(clip.tick) ?? rows0(clip))?.name ?? 'the foe'}, `
      + `${manifest.difficulty} difficulty, ${clip.hi - clip.lo + 1} frames.`, '',
    `# Log for these ticks`, '```', readFileSync(join(out, `clip-${clip.n}.log.txt`), 'utf8'), '```',
  ].join('\n');
  const args = ['--output-format', 'stream-json', '--input-format', 'stream-json', '--disable-slash-commands',
    '--add-dir', resolve(out), '--print-timeout', '600s', '--model', MODEL, '--agent', 'agy-video',
    '--dangerously-skip-permissions'];
  return new Promise((done) => {
    const child = spawn('agy', args, { cwd: resolve(out), stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', () => {});
    child.stdin.end(`${JSON.stringify({ event: 'user', message: { content: text } })}\n`);
    child.on('exit', () => {
      const result = stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => { try { return JSON.parse(l); } catch { return null; } })
        .find((e) => e?.event === 'result')?.result;
      const init = stdout.match(/"event":"init".*?"conversation_id":"([^"]+)"/);
      done(`<!-- agy ${MODEL}, conversation ${result?.conversation_id ?? init?.[1] ?? '?'}, ${result?.num_turns ?? '?'} turns, `
        + `${result?.usage?.input_tokens ?? '?'} input tokens, ${result?.status ?? 'no result'} -->\n${result?.response ?? stdout.slice(-2000)}`);
    });
  });
}

function rows0(clip) { return ticks.find((t) => t.tick >= clip.tick); }
