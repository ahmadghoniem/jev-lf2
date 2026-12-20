import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, copyFileSync, readdirSync, renameSync, mkdtempSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { arg, has } from '../src/cli.mjs';
import { gameContext } from '../src/capture/game-context.mjs';
import { loadReview, auditReview, selectClips, framePlan, poseName } from '../src/capture/review-audit.mjs';

const dir = process.argv[2];
if (!dir || !existsSync(join(dir, 'manifest.json'))) {
  console.error('usage: node scripts/review-clips.mjs runs/<id> [--audit | --cut-only | --agy] [--all] [--only n] [--max n] [--before 12] [--after 12] [--delete-video]');
  process.exit(1);
}
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const data = loadReview(dir);
const { manifest, ticks, judgements, byTick, byAsk, arrivals, active } = data;
const audit = auditReview(data);
const opts = { all: has('all'), before: Number(arg('before', 12)), after: Number(arg('after', 12)), max: Number(arg('max', Infinity)), whole: has('whole') };
const only = arg('only', null);
const previousIndex = join(dir, 'clips', 'clips.json');
const recut = only != null && existsSync(previousIndex);
const clips = recut ? JSON.parse(readFileSync(previousIndex, 'utf8')) : selectClips(data, audit, opts);
const cutting = clips.filter((c) => only == null || c.n === Number(only));
const plans = new Map(cutting.map((c) => [c.n, framePlan(data, c)]));
const covered = new Set(cutting.flatMap((c) => ticks.filter((t) => t.tick >= c.lo && t.tick <= c.hi).map((t) => t.tick)));
const before = [...plans.values()].reduce((s, p) => s + p.before, 0);
const after = [...plans.values()].reduce((s, p) => s + p.frames.length, 0);
const protectedCount = [...plans.values()].reduce((s, p) => s + p.protected, 0);
const summary = { loggedTicks: ticks.length, coveredTicks: covered.size, framesBefore: before, framesAfter: after, protectedFrames: protectedCount, clips: cutting.map(({ n, lo, hi }) => ({ n, lo, hi })) };
const coverage = `${covered.size}/${ticks.length} ticks (${(100 * covered.size / ticks.length).toFixed(1)}%)`;
const frameSummary = `${before} -> ${after} frames (${before ? (100 * (1 - after / before)).toFixed(1) : '0'}% fewer; ${protectedCount} protected by +/-4 ticks)`;
const json = (x) => JSON.stringify(x);
const at = (n) => `tick ${n} (${(n / (manifest.hz ?? 30)).toFixed(1)} s)`;
const range = (m) => `${m.lo}-${m.hi} (${((m.hi - m.lo + 1) / (manifest.hz ?? 30)).toFixed(1)} s)`;
writeFileSync(join(dir, 'audit.json'), JSON.stringify({ ...audit, selection: summary }, null, 2));
writeFileSync(join(dir, 'audit.md'), [
  `# ${manifest.id} – ${manifest.character} v ${manifest.vs} (${manifest.difficulty})`, '',
  `Validity ${json(audit.valid)}. Selected coverage ${coverage}. ${frameSummary}.`, '',
  'Starts are observed move entries, grips, landings or attack start receipts. Key executions count distinct executions with keys held, including movement. Hits count damaging receipts, including blocked chip, linked to a start by the fighter frame or the observed projectile appearance and matching spawn data. Projectile links are inferred and recorded with candidates and the original cast ID. Zero hits means no linked receipt. Review candidates require visual confirmation.', '',
  '| offered action | offers | picks | starts | key executions | hits | short_mp | new_answer |', '|---|---:|---:|---:|---:|---:|---:|---:|',
  ...audit.usage.map((u) => `| ${u.action} | ${u.offers} | ${u.picks} | ${u.starts} | ${u.keyExecutions} | ${u.hits} | ${u.short_mp} | ${u.new_answer} |`), '',
  '## Flagged moments', '', ...Object.entries(audit.counts).map(([k, n]) => `- ${k}: ${n}`), '',
  ...audit.moments.map((m) => `- ${range(m)} ${m.kind} (${m.cause})`), '', `Receipt hits by move: ${json(audit.receiptHitsByMove)}. Unassigned receipts: ${audit.unassignedHits.length}.`, '', 'Full evidence, object lifetimes and selection are in audit.json.', '',
].join('\n'));
console.log(`${manifest.id}: ${coverage}; ${frameSummary}`);
console.log('Validity:', json(audit.valid));
console.log('Flagged:', json(audit.counts));
if (has('audit')) process.exit(0);
if (!manifest.video || !existsSync(resolve(dir, manifest.video.file))) {
  console.error(`${dir} has no recorded video; audit written.`);
  process.exit(1);
}

const out = join(dir, 'clips');
mkdirSync(out, { recursive: true });
const earlier = readdirSync(out).filter((f) => f !== 'earlier');
if (only == null && earlier.length) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const to = join(out, 'earlier', stamp);
  mkdirSync(to, { recursive: true });
  for (const f of earlier) renameSync(join(out, f), join(to, f));
  const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  writeFileSync(join(to, 'why.txt'), `${arg('why', 'recut')}\nreplaced ${stamp} by a cut at commit ${commit}\n`);
}
const forms = [...new Set(ticks.flatMap((t) => [t.form, ...(t.threats ?? []).map((f) => f.name)]).filter(Boolean))];
const context = gameContext({ repo: REPO, us: manifest.character, foe: manifest.vs, manifest, forms });
writeFileSync(join(out, 'context.md'), context);
const startMs = Date.parse(manifest.startedAt);
const videoSec = (t) => ((t.observedAtMs ?? startMs + t.t) - manifest.video.startMs) / 1000;
const keys = Object.fromEntries(Object.entries(manifest.keys ?? {}).map(([name, code]) => [code, name]));
const keyText = (t) => (t.keys ?? []).map((k) => keys[k] ?? k).join('+') || '-';
const pose = (t, f, name) => `${name} HP ${f.hp} MP ${f.mp ?? '?'} guard ${f.guard ?? '?'} y ${f.y ?? (f.dy != null && t.me?.y != null ? f.dy + t.me.y : '?')} | ${f.frame} ${f.doing} ${poseName(name, f) ?? ''} ${f.facing}`;
function band(t, mapping) {
  const head = `${at(t.tick)}${mapping.collapsed ? ` | ticks ${mapping.collapsed.join('-')} collapsed` : ''}`;
  if (!t.me) return [head, 'No fighter observation in log', '', '', ''];
  const j = byAsk.get(t.askedAt);
  const f = t.threats?.[0];
  return [head + ` | active ask ${t.askedAt ?? '-'}${j ? ` (${j.action}, first active ${active.get(j.tick)})` : ''}`,
    t.lockedReason ? `${t.phase ?? 'fight'}: ${t.lockedReason} | ${keyText(t)} | ${t.action ?? '-'} (${t.source ?? '-'})` : t.dying || t.me.hp <= 0 ? 'KO: no active order logged' : `${keyText(t)} | ${t.action ?? '-'} (${t.source ?? '-'}) ${t.reflexKind ?? ''} ${t.did ?? ''} ${t.idle ?? ''}${t.deferred ? ` | deferred ${t.deferred}` : ''}`,
    pose(t, t.me, t.form),
    f ? `${pose(t, f, f.name)} dx ${f.dx} dz ${f.dz}` : 'No foe logged',
    [...(t.energy ?? []), ...(t.items ?? []), ...(t.walls ?? [])].map((e) => `${e.name} #${e.slot}${e.objectId ? ` (${e.objectId})` : ""} ${e.side ?? '?'} dx ${e.dx} dz ${e.dz}${e.hostile ? ' hostile' : ''}`).join('; ') || 'No objects logged',
  ].map((line) => line.length > 110 ? `${line.slice(0, 107)}...` : line);
}

function askEvidence(j) {
  const firstActive = active.get(j.tick) ?? null;
  const observedBy = j.arrivalTick ?? ticks.find((t) => t.t >= j.t)?.tick ?? null;
  const drops = ticks.flatMap((t) => (t.drops ?? []).filter((d) => d.askedAt === j.tick).map((d) => ({ tick: t.tick, ...d })));
  const { arena, ...rest } = j;
  const dispositionEvents = ticks.flatMap((t) => (t.answerEvents ?? []).filter((e) => e.askedAt === j.tick));
  return { ...rest, dispositionEvents, firstActiveTick: firstActive, completionObservedByTick: observedBy, drops, form: arena?.me?.name, arenaTickState: arena };
}

function evidence(clip, rows) {
  const asks = new Set(rows.flatMap((t) => [t.askedAt, ...(arrivals.get(t.tick) ?? []), ...(t.drops ?? []).map((d) => d.askedAt), ...(t.answerEvents ?? []).map((e) => e.askedAt), ...(t.attackEvents ?? []).map((e) => e.judgementTick)]).filter((n) => n != null));
  const first = judgements.findLast((j) => j.tick < clip.lo);
  if (first) asks.add(first.tick);
  const js = judgements.filter((j) => asks.has(j.tick) || j.tick >= clip.lo && j.tick <= clip.hi).map(askEvidence);
  const logRows = rows.map((t) => ({ ...t, ...(t.me && { me: { ...t.me, name: t.form, move: poseName(t.form, t.me) }, threats: (t.threats ?? []).map((f) => ({ ...f, y: f.y ?? (f.dy != null && t.me.y != null ? t.me.y + f.dy : null), move: poseName(f.name, f) })) }),
    ...(arrivals.has(t.tick) && { completedJudgementsByTimestamp: arrivals.get(t.tick) }) }));
  return ['One JSON row per logged tick. Positions, heights, keys and all receipts are retained. Missing tick numbers are missing observations. askedAt is the ask tick of the active answer; firstActiveTick is its first observed application. Completion timestamps order answers even if they never take control; completionObservedByTick is a timestamp bound, not a measured application tick. Hit tick is the engine counter, the surrounding row tick is the review tick.', '', 'TICKS', ...logRows.map(json), '', 'JUDGEMENTS (including in-force asks from before the clip)', ...js.map(json)].join('\n');
}

function digest(clip, rows) {
  const lines = [`# ${manifest.id} clip ${clip.n}`, `${at(clip.lo)} to ${at(clip.hi)}, ${manifest.difficulty}. Visual review candidates (log evidence, not diagnoses).`, '', '## Flagged moments',
    ...clip.moments.map((m) => `- ${range(m)} ${m.kind} (${m.cause}) ${json(m.evidence)}`), '', '## Hit receipts and HP changes'];
  const named = new Map();
  for (const t of rows) {
    const prev = byTick.get(t.tick - 1);
    for (const h of t.objectHits ?? []) lines.push(`- ${at(t.tick)}: object impact ${json(h)}`);
    for (const effect of t.selfEffects ?? []) lines.push(`- ${at(t.tick)}: self effect ${json(effect)}`);
    for (const h of t.hits ?? []) {
      lines.push(`- ${at(t.tick)}: ${h.source ?? 'unknown'} slot ${h.hitter} owner ${h.owner ?? '?'} -> victim ${h.victim}, ${h.move}, HP ${h.hp}, blocked ${h.blocked}${h.blockedBy ? ` (${h.blockedBy})` : ''}, guard broken ${h.guardBroken}, cast execution ${h.cast ?? '?'}, cast start ${h.castStartTick ?? '?'}, engine tick ${h.tick}`);
      named.set(t.tick, 'hit receipt');
    }
    for (const f of [t.me, ...(t.threats ?? [])].filter(Boolean)) {
      const p = prev?.me?.slot === f.slot ? prev.me : prev?.threats?.find((p) => p.slot === f.slot);
      if (p && f.hp < p.hp) lines.push(`- ${at(t.tick)}: slot ${f.slot} HP ${p.hp} -> ${f.hp}${t.hits?.some((h) => h.victim === f.slot) ? '' : '; no matching receipt on this row'}`);
    }
  }
  lines.push('', '## Move attempts, starts and outcomes');
  for (const s of audit.starts.filter((s) => s.tick >= clip.lo && s.tick <= clip.hi)) lines.push(`- ${at(s.tick)}: ${json(s)}`);
  for (const a of audit.attempts.filter((a) => a.tick <= clip.hi && (a.events.at(-1)?.tick ?? a.tick) >= clip.lo)) lines.push(`- attempt ${json(a)}`);
  lines.push('', '## Objects (including stationary items and fields)');
  const objects = new Map();
  for (const t of rows) for (const o of [...(t.energy ?? []), ...(t.items ?? []), ...(t.walls ?? [])]) {
    const k = o.objectId ?? `${o.slot}/${o.name}/${o.side}/${o.owner ?? '?'}/${t.cast?.[o.slot] ?? '?'}`;
    const s = objects.get(k) ?? { first: t.tick, initial: o, cast: t.cast?.[o.slot] };
    s.last = t.tick; s.final = o;
    if (!s.closest || Math.abs(o.dx) < Math.abs(s.closest.dx)) s.closest = { tick: t.tick, dx: o.dx, dz: o.dz };
    objects.set(k, s);
  }
  lines.push(...[...objects.values()].map((o) => `- ${json(o)}`));
  lines.push('', '## Answer and execution changes');
  for (const t of rows) {
    const p = byTick.get(t.tick - 1);
    if (t.askedAt !== p?.askedAt || t.deferred !== p?.deferred || arrivals.has(t.tick) || t.drops?.length || t.answerEvents?.length || t.askSuppressed !== p?.askSuppressed || t.activeMove !== p?.activeMove || t.exec?.id !== p?.exec?.id || t.did !== p?.did || t.idle !== p?.idle || t.reflexKind !== p?.reflexKind || t.reflexEndReason || t.opposingKeys || t.released?.length) {
      lines.push(`- ${at(t.tick)} ${json({ action: t.action, source: t.source, askedAt: t.askedAt, completed: arrivals.get(t.tick), deferred: t.deferred, drops: t.drops, idle: t.idle, did: t.did, keys: t.keys, released: t.released, opposingKeys: t.opposingKeys, exec: t.exec, reflex: t.reflex, reflexEndReason: t.reflexEndReason, blockWait: t.blockWait, activeMove: t.activeMove, moveTriggeredBy: t.moveTriggeredBy, askSuppressed: t.askSuppressed, menuWindow: t.menuWindow, answerEvents: t.answerEvents })}`);
    }
  }
  const flagged = clip.moments.flatMap((m) => [[m.center ?? m.lo, m.kind], [m.hi, m.kind]]);
  const crop = [...new Map([...flagged, ...named].filter(([k]) => k >= clip.lo && k <= clip.hi && byTick.get(k)?.me))].slice(0, 4).sort((a, b) => a[0] - b[0]);
  return { text: lines.join('\n'), crop };
}

const ff = (args, cwd) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}: ${r.stderr ?? r.error}`);
};
const assTime = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.00`;
const size = manifest.video.size ?? { w: 1280, h: 704 };
const pic = manifest.video.picture ?? { x: 28, y: 50, w: 1222, h: 616 };
const BAND = 118;
const jobs = [];
for (const clip of cutting) {
  const rows = ticks.filter((t) => t.tick >= clip.lo && t.tick <= clip.hi);
  const plan = plans.get(clip.n);
  const from = Math.max(0, videoSec(rows[0]) - 0.2);
  const to = Math.max(from + 0.1, videoSec(rows.at(-1)) + 0.2);
  const tmp = mkdtempSync(join(out, `tmp-${clip.n}-`));
  const base = `clip-${clip.n}`;
  const mp4 = `${base}.mp4`;
  const { text, crop } = digest(clip, rows);
  try {
    ff(['-ss', from.toFixed(3), '-i', resolve(dir, manifest.video.file), '-t', (to - from).toFixed(3), '-vf', `fps=${manifest.video.fps}`, '-q:v', '3', join(tmp, 'f%05d.jpg')]);
    const files = readdirSync(tmp).filter((f) => /^f\d+\.jpg$/.test(f));
    if (!files.length) throw new Error(`No video frames extracted for ${base}`);
    const sourceFrame = (tick) => Math.round((videoSec(byTick.get(tick)) - from) * manifest.video.fps) + 1;
    const fileAt = (tick) => `f${String(sourceFrame(tick)).padStart(5, '0')}.jpg`;
    const crops = [], list = [], ass = [];
    for (const mapping of plan.frames) {
      const file = fileAt(mapping.tick);
      const missing = sourceFrame(mapping.tick) < 1 || !existsSync(join(tmp, file));
      mapping.sourceTimeSec = videoSec(byTick.get(mapping.tick));
      mapping.sourceFrame = Math.round(mapping.sourceTimeSec * manifest.video.fps);
      if (missing) {
        mapping.missingPicture = true;
        const blank = 'missing.jpg';
        if (!existsSync(join(tmp, blank))) ff(['-f', 'lavfi', '-i', `color=black:s=${size.w}x${size.h}`, '-frames:v', '1', '-y', join(tmp, blank)]);
        list.push(`file '${blank}'`, 'duration 1');
      } else list.push(`file '${file}'`, 'duration 1');
      const lines = band(byTick.get(mapping.tick), mapping);
      if (missing) lines[0] += ' | PICTURE MISSING';
      ass.push(`Dialogue: 0,${assTime(mapping.videoSec)},${assTime(mapping.videoSec + 1)},B,${lines.map((s) => s.replace(/[{}\\]/g, '')).join('\\N')}`);
    }
    list.push(list.at(-2));
    writeFileSync(join(tmp, 'list.txt'), `${list.join('\n')}\n`);
    writeFileSync(join(tmp, 'band.ass'), ['[Script Info]', 'ScriptType: v4.00+', 'WrapStyle: 2', `PlayResX: ${size.w}`, `PlayResY: ${size.h + BAND}`, '',
      '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV',
      'Style: B,Consolas,20,&H00FFFFFF,&H00000000,&H00000000,0,0,1,0,0,7,8,8,6', '', '[Events]', 'Format: Layer, Start, End, Style, Text', ...ass].join('\n'));
    ff(['-f', 'concat', '-i', 'list.txt', '-vf', `pad=${size.w}:${size.h + BAND}:0:${BAND},subtitles=band.ass,scale=960:-2`, '-r', '1', '-frames:v', String(plan.frames.length), '-c:v', 'libx264', '-crf', '30', '-tune', 'stillimage', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-y', join('..', mp4)], tmp);
    for (const f of readdirSync(out)) if (f.startsWith(`${base}-t`) && f.endsWith('.jpg')) rmSync(join(out, f));
    for (const [tick, why] of crop) {
      const file = fileAt(tick);
      if (!existsSync(join(tmp, file))) continue;
      const name = `${base}-t${tick}.jpg`;
      ff(['-i', join(tmp, file), '-vf', `crop=${pic.w}:${pic.h}:${pic.x}:${pic.y}`, '-q:v', '3', '-y', join(out, name)]);
      crops.push(`${resolve(out, name)} – ${at(tick)}, ${why}`);
    }
    writeFileSync(join(out, `${base}.frames.json`), JSON.stringify({ run: manifest.id, clip: clip.n, ...plan, alignment: 'Nominal capture time from tick write timestamp and video startMs; observation and display may differ. Missing pictures marked, never substituted.' }, null, 2));
    const log = evidence(clip, rows);
    const digestText = `${text}\n\n## Band-free crops\n${crops.join('\n') || 'none'}\n`;
    writeFileSync(join(out, `${base}.log.txt`), log);
    writeFileSync(join(out, `${base}.digest.txt`), digestText);
    const prompt = [`# Review ${manifest.id}, clip ${clip.n}`, `Watch ${resolve(out, mp4)} first, independently of the log and digest. Report observed odd behaviour, then read the evidence below.`,
      `Frame map: ${resolve(out, `${base}.frames.json`)}. ${plan.frames.length} pictures, one per video second, exact tick in band and map. Collapsed spans contain first, middle and last samples.`, '',
      readFileSync(join(REPO, 'src/capture/agy-video.md'), 'utf8').split('---').slice(2).join('---').trim(), '',
      `# Digest and crop inventory\n${digestText}`, '', `# Tick and judgement evidence\nOpen ${resolve(out, `${base}.log.txt`)} after the visual pass. It contains every tick row, full judgement descriptions, dispositions and arena snapshots. Use the raw run logs if more surrounding context is needed.`, '', context].join('\n');
    writeFileSync(join(out, `${base}.agy-prompt.md`), prompt);
    jobs.push({ clip, mp4, prompt });
    console.log(`clip ${clip.n}: ${clip.lo}-${clip.hi}, ${plan.before} -> ${plan.frames.length} frames; ${[...new Set(clip.moments.map((m) => m.kind))].join(', ')}`);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
if (!recut) writeFileSync(join(out, 'clips.json'), JSON.stringify(cutting, null, 2));
if (!recut || !existsSync(join(dir, 'review-job.md'))) writeFileSync(join(dir, 'review-job.md'), [
  `# Review job – ${manifest.id}`, '', `${manifest.character} v ${manifest.vs}, ${manifest.difficulty}. ${coverage}. ${frameSummary}.`, '',
  `- Original recording: ${resolve(dir, manifest.video.file)}`, `- Audit: ${resolve(dir, 'audit.json')} and ${resolve(dir, 'audit.md')}`, `- Game context: ${resolve(out, 'context.md')}`, `- Full logs: ${resolve(dir, 'ticks.jsonl')} and ${resolve(dir, 'judgements.jsonl')}`, '',
  'Neon: assign this complete game to one Helium-high worker. Ask for a visual pass on the original recording and clips before reading the audit or prompt evidence. Review all clips; return structured findings, then verify logging gaps and harness bugs against the original log. Reassign if the worker cannot watch the video or returns no findings without evidence of review.', '',
  ...jobs.map(({ clip, mp4 }) => `- Ticks ${range(clip)}: ${resolve(out, mp4)} | prompt ${resolve(out, `clip-${clip.n}.agy-prompt.md`)} | map ${resolve(out, `clip-${clip.n}.frames.json`)}`), '',
].join('\n'));

if (has('agy') && !has('cut-only')) {
  const dest = join(homedir(), '.gemini', 'config', 'agents', 'agy-video.md');
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(join(REPO, 'src/capture/agy-video.md'), dest);
  const model = arg('model', 'gemini-helium-high');
  const run = ({ clip, prompt }) => new Promise((done, reject) => {
    const child = spawn('agy', ['--output-format', 'stream-json', '--input-format', 'stream-json', '--disable-slash-commands', '--add-dir', resolve(out), '--print-timeout', `${arg('timeout', '600')}s`, '--model', model, '--agent', 'agy-video', '--dangerously-skip-permissions'], { cwd: resolve(out), stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.stdin.end(`${json({ event: 'user', message: { content: prompt } })}\n`);
    child.on('close', (code) => {
      const result = stdout.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }).find((e) => e.event === 'result')?.result;
      if (code || !result?.response || result.usage?.input_tokens === 0) return reject(new Error(`clip ${clip.n}: review failed: ${stderr || result?.status || code}`));
      writeFileSync(join(out, `clip-${clip.n}.agy.md`), result.response); done();
    });
  });
  const queue = jobs.slice();
  await Promise.all(Array.from({ length: Math.min(Number(arg('parallel', 4)), queue.length) }, async () => { while (queue.length) await run(queue.shift()); }));
}
if (has('delete-video') && !only && opts.max === Infinity && cutting.length) {
  rmSync(resolve(dir, manifest.video.file));
  console.log(`Deleted ${manifest.video.file} after explicit --delete-video.`);
} else if (has('delete-video')) console.log('Video retained: --delete-video requires a complete cut.');
console.log(`${manifest.id}: ${coverage}; ${frameSummary}`);
