
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, copyFileSync, readdirSync, renameSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { arg, has, readJsonl } from '../src/cli.mjs';
import { readSavedRow } from '../src/lf2data/saved-runs.mjs';
import { gameContext } from '../src/capture/game-context.mjs';
import { plainName } from '../src/state/options.mjs';

const dir = process.argv[2];
if (!dir || !existsSync(join(dir, 'manifest.json'))) {
  console.error('usage: node scripts/review-clips.mjs runs/<id> [--agy] [--only n] [--max n] [--before 75] [--after 45] [--model id]');
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
if (!manifest.video) { console.error(`${dir} has no video (play with --video)`); process.exit(1); }
if (!existsSync(resolve(dir, manifest.video.file))) {
  console.error(`${dir}/${manifest.video.file} was deleted after its clips were cut (keep it with --keep-video)`);
  process.exit(1);
}
const MAX = Number(arg('max', Infinity));
const BEFORE = Number(arg('before', 75));
const AFTER = Number(arg('after', 45));
const MODEL = arg('model', 'gemini-4-argon-low');
const PARALLEL = Number(arg('parallel', 4));
const ONLY = arg('only', null);
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');

const all = readJsonl(join(dir, 'ticks.jsonl')).map((r) => readSavedRow(r, manifest.character));
const ticks = all.filter((t) => t.me);
const judgements = readJsonl(join(dir, 'judgements.jsonl')).map((r) => readSavedRow(r, manifest.character));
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
const at = (tick) => `tick ${tick} (${sec(tick)} s)`;

const out = join(dir, 'clips');
const earlier = existsSync(out) ? readdirSync(out).filter((f) => f !== 'earlier') : [];
if (!ONLY && earlier.length) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
  const to = join(out, 'earlier', stamp);
  mkdirSync(to, { recursive: true });
  for (const f of earlier) renameSync(join(out, f), join(to, f));
  const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  writeFileSync(join(to, 'why.txt'), `${arg('why', 'recut')}\nreplaced ${stamp} by a cut at commit ${commit}\n`);
}
mkdirSync(out, { recursive: true });
const foeName = ticks.map(foeOf).find(Boolean)?.name;
writeFileSync(join(out, 'context.md'), gameContext({ repo: REPO, us, foe: foeName, manifest }));

const keyText = (keys) => (keys ?? []).map((k) => keyNames[k] ?? k).join('+') || '-';
const fromModel = (t) => t.source === manifest.policy || t.source === 'drex' || t.source === 'jev';
const orderText = (t, sep = ' ') => `${t.action}${fromModel(t) ? '' : ` (${t.source})`}${t.reflex ? `${sep}${t.reflex}` : ''}`;
const profiles = JSON.parse(readFileSync(join(REPO, 'build', '_profiles.json'), 'utf8'));
const keyOf = (name) => name?.[0].toLowerCase() + name?.slice(1);
const frameData = new Map();
const framesOf = (name) => {
  if (!frameData.has(name)) {
    let f = {};
    try { f = JSON.parse(readFileSync(join(REPO, 'build', `${keyOf(name)}.json`), 'utf8')).frames ?? {}; } catch {}
    frameData.set(name, f);
  }
  return frameData.get(name);
};
const chains = new Map();
function chain(name, entry) {
  const id = `${name}:${entry}`;
  if (!chains.has(id)) {
    const f = framesOf(name); const seen = new Set();
    for (let k = entry; f[k] && !seen.has(k); k = Math.abs(f[k].next ?? 0)) seen.add(k);
    chains.set(id, seen);
  }
  return chains.get(id);
}
function moveEntry(name, frame) {
  const f = framesOf(name);
  if (Object.entries(f).some(([k, x]) => k >= 20 && k <= 29 && /weapon_atck/.test(x.name ?? '') && chain(name, Number(k)).has(frame))) {
    return { name: 'weapon swing' };
  }
  if (frame < 60) return null;
  const moves = profiles[keyOf(name)]?.moves ?? [];
  return moves.filter((x) => x.name && chain(name, x.entry).has(frame))
    .sort((a, b) => (b.entry <= frame) - (a.entry <= frame) || b.entry - a.entry)[0] ?? null;
}
function startsMove(name, prev, frame) {
  const m = moveEntry(name, frame);
  if (!m) return false;
  if (moveEntry(name, prev)?.name !== m.name) {
    if (m.entry == null) return true;
    const at = [...chain(name, m.entry)].indexOf(frame);
    return (at >= 0 && at < 3)
      || Object.values(framesOf(name)[prev]?.transitions ?? {}).some((to) => Math.abs(to) === frame);
  }
  return prev !== frame && (frame === m.entry || (m.entry === 60 && frame === 65));
}
const plainReach = (m) => (m?.category === 'basic' && m.kind === 'melee' && m.reach ? m.reach : null);
function moveOf(name, frame) {
  const m = moveEntry(name, frame);
  if (!m) return null;
  if (plainReach(m)) return `${m.name}, reach ${m.reach}`;
  if (m.kind === 'melee' && m.hitReach) return `${m.name}, reach ${m.hitReach}${m.travel ? ` after moving up to ${m.travel}` : ''}`;
  return m.category === 'basic' && m.kind === 'ranged' ? `${m.name}, a shot${m.range ? `, range ${m.range}` : ''}` : m.name;
}
const pose = (f, name) => `${f.frame} ${f.doing}${moveOf(name, f.frame) ? ` (${moveOf(name, f.frame)})` : ''}`
  + (f.holding ? ` holding ${f.holding}` : '');
const flying = (t) => [...(t.energy ?? []).map((e) => ({ ...e, energy: true })), ...(t.items ?? []).filter((i) => i.inFlight || i.hostile)]
  .filter((e) => !t.me || !still(t, e));
const flyText = (t) => flying(t).map((e) => `${e.name} dx ${e.dx} dz ${e.dz}${e.hostile ? ' hostile' : ''}`).join('; ');
const backTurned = (facing, dx) => (dx > 0 ? facing === 'left' : dx < 0 && facing === 'right') ? ', back turned' : '';

const BAND_CHARS = 110;
const fit = (s) => (s.length > BAND_CHARS ? `${s.slice(0, BAND_CHARS - 3)}...` : s);
const rowAt = new Map(all.map((t, i) => [t.tick, i]));
const FREE = new Set(['neutral', 'walking', 'running']);
function stays(t, pick) {
  const f = pick(t);
  if (!f || FREE.has(f.doing)) return '';
  let n = 0;
  for (let i = rowAt.get(t.tick) + 1; i < all.length && pick(all[i])?.doing === f.doing; i++) n++;
  return ` | ${f.doing} ${ticksText(n)} more`;
}
const before = (t) => all[rowAt.get(t.tick) - 1];
const lost = (now, then) => (then != null && now < then ? ` (${now - then})` : '');
const ticksText = (n) => `${n} tick${n === 1 ? '' : 's'}`;
const answered = (j) => j.tick + Math.round(((j.latencyMs ?? 0) * 30) / 1000);
function askText(t) {
  const asked = judgements.filter((j) => j.tick <= t.tick && j.action);
  const done = asked.filter((j) => answered(j) <= t.tick).at(-1);
  const waiting = asked.filter((j) => answered(j) > t.tick).at(-1);
  const p = done?.answers?.action?.probabilities?.[done.action];
  return [done && `answer ${done.action}${p ? ` ${Math.round(p * 100)}%` : ''}: asked tick ${done.tick}, `
    + `came tick ${answered(done)}, ${ticksText(t.tick - answered(done))} ago`, waiting && `ask of tick ${waiting.tick} waiting`]
    .filter(Boolean).join(' | ') || 'no ask yet';
}
const fighters = [us, foeName].filter(Boolean);
function thing(e) {
  const by = e.state === 'flying' && e.side === 'ours' ? us : e.state === 'flying' && e.side === 'foe' ? foeName
    : fighters.find((n) => keyOf(n) === e.name?.split('_')[0]);
  const what = plainName(e.name).replace(/^\S+'s /, '');
  return `${by === us ? 'our ' : by ? `${by}'s ` : e.hostile ? "foe's " : ''}${what}`;
}
function still(t, e) {
  if (e.state === 'lying' || (!e.energy && !e.inFlight)) return true;
  const b = before(t);
  const p = [...(b?.energy ?? []), ...(b?.items ?? [])].find((x) => x.slot === e.slot);
  return !!(p && b.me && Math.abs(t.me.x + e.dx - b.me.x - p.dx) < 1 && Math.abs(t.me.z + e.dz - b.me.z - p.dz) < 1);
}
function airText(t) {
  const all2 = [...(t.energy ?? []).map((e) => ({ ...e, energy: true })), ...(t.items ?? []).filter((i) => i.holder == null)];
  const air = all2.filter((e) => !still(t, e)).map((e) => `${thing(e)} dx ${e.dx} dz ${e.dz}`
    + (e.closing && e.speed > 0 && !thing(e).startsWith('our') ? `, ${e.speed}/tick, here in ${ticksText(Math.ceil(Math.abs(e.dx) / e.speed))}` : ''));
  const ground = all2.filter((e) => still(t, e)).map((e) => `${thing(e)} dx ${e.dx} dz ${e.dz}`);
  return `AIR ${air.join('; ') || 'nothing'}${ground.length ? ` | GROUND ${ground.join('; ')}` : ''}`;
}
function band(t) {
  const head = `tick ${t.tick} (${sec(t.tick)} s) | `;
  if (!t.me) return [`${head}the log has no fighters from here`, `US ${us} out of the game`, '', '', ''].map(fit);
  const foe = foeOf(t);
  const me = t.me;
  const b = before(t);
  const foeThen = b && foe && (b.threats ?? []).find((f) => f.slot === foe.slot);
  return [
    head + askText(t),
    t.dying ? 'down at 0 HP, no orders' : `keys ${keyText(t.keys)} | order ${orderText(t, ': ')}`,
    `US ${us} HP ${me.hp}${lost(me.hp, b?.me?.hp)} MP ${me.mp}${me.guard ? ` guard ${me.guard}` : ''} | frame ${pose(me, us)} | facing ${me.facing}${stays(t, (r) => r.me)}`,
    foe ? `FOE ${foe.name} HP ${foe.hp}${lost(foe.hp, foeThen?.hp)}${foe.mp != null ? ` MP ${foe.mp}` : ''}${foe.guard ? ` guard ${foe.guard}` : ''}`
      + ` | dx ${foe.dx} dz ${foe.dz} | facing ${foe.facing}`
      + `${stays(t, (r) => (r.threats ?? []).find((f) => f.slot === foe.slot))} | frame ${pose(foe, foe.name)}` : 'FOE none in play',
    airText(t),
  ].map(fit);
}
const assTime = (s) => {
  const h = Math.floor(s / 3600); const m = Math.floor(s / 60) % 60; const x = (s % 60).toFixed(2).padStart(5, '0');
  return `${h}:${String(m).padStart(2, '0')}:${x}`;
};
const assEscape = (s) => s.replace(/[{}\\]/g, '');

function byRule(list) {
  const groups = new Map();
  for (const x of list) groups.set(x.rule, [...(groups.get(x.rule) ?? []), x]);
  return [...groups].map(([rule, xs]) => {
    const mp = xs.map((x) => x.because.match(/^costs (\d+) MP, (\d+) left$/));
    if (mp.every(Boolean) && new Set(mp.map((m) => m[2])).size === 1) {
      return `${rule} (${mp[0][2]} MP left): ${xs.map((x, i) => `${x.option} costs ${mp[i][1]}`).join(', ')}`;
    }
    const reasons = new Map();
    for (const x of xs) reasons.set(x.because, [...(reasons.get(x.because) ?? []), x.option]);
    return [...reasons].map(([because, os]) => `${rule} (${because}): ${os.join(', ')}`).join('; ');
  }).join('; ');
}

function askLines(j, prev = null) {
  const top = (probs) => Object.entries(probs ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([k, p]) => `${k} ${Math.round(p * 100)}%`).join(', ');
  const group = j.answers?.action?.choice;
  const follow = j.answers?.[`which_${group}`];
  const miss = j.miss && typeof j.miss === 'object' ? Object.values(j.miss).join(' ') : j.miss;
  const lines = [`asked at ${at(j.tick)}: answer ${j.action ?? `none (${miss ?? j.error ?? '?'})`}`
    + (j.answers?.action ? ` (${top(j.answers.action.probabilities)}${follow ? `; ${group}: ${top(follow.probabilities)}` : ''})` : '')];
  const offered = Object.keys(j.criteria?.action ?? {}).join(', ');
  if (offered && (!prev || offered !== Object.keys(prev.criteria?.action ?? {}).join(', '))) lines.push(`  offered: ${offered}`);
  else if (offered) lines.push(`  offered: as at tick ${prev.tick}`);
  const before = new Map((prev?.withheld ?? []).map((x) => [`${x.option} ${x.rule}`, x]));
  const now = new Map((j.withheld ?? []).map((x) => [`${x.option} ${x.rule}`, x]));
  if (!prev?.withheld) { if (now.size) lines.push(`  withheld: ${byRule([...now.values()])}`); }
  else {
    const added = byRule([...now].filter(([k]) => !before.has(k)).map(([, x]) => x));
    const gone = [...before].filter(([k]) => !now.has(k)).map(([, x]) => `${x.option} (${x.rule})`);
    lines.push(added || gone.length ? `  withheld, changes from tick ${prev.tick}:${added ? ` now ${added}.` : ''}${gone.length ? ` No longer: ${gone.join(', ')}.` : ''}`
      : `  withheld: as at tick ${prev.tick}`);
  }
  const gates = Object.entries(j.gates ?? {}).filter(([k, v]) => !prev?.gates || prev.gates[k] !== v);
  if (j.gates) lines.push(gates.length ? `  gates${prev?.gates ? ' changed' : ''}: ${gates.map(([k, v]) => `${k} ${v}`).join(', ')}` : '  gates: unchanged');
  return lines;
}
const asksIn = (clip) => judgements.filter((j) => j.tick >= clip.lo && j.tick <= clip.hi);
const askList = (clip) => asksIn(clip).flatMap((j, i, list) => askLines(j, i > 0 ? list[i - 1] : null));
const notesIn = (clip) => notes.filter((n) => n.tick >= clip.lo && n.tick <= clip.hi).map((n) => `note at ${at(n.tick)}: "${n.text}"`);
const ORDER_NOTE = 'The order is the answer in force on that tick: the latest answer, or a reflex, marked "(reflex)" or "(idle)"'
  + ' when not the model\'s. A new answer takes effect a few ticks after its ask, so an ask on tick N can show the previous order on N.'
  + ' A row of ticks such as 401-407 is ticks where only positions changed or HP and MP came back: HP and MP are'
  + ' at its first tick, frames give the range a standing, walking or running cycle went through, and dx dz go first→last.';

const CYCLES = new Set(['neutral', 'walking', 'running']);
function rowKey(t) {
  const f = foeOf(t);
  const at = (x, name) => (CYCLES.has(x.doing) ? `${x.doing} ${moveOf(name, x.frame) ?? ''}` : `${x.frame}`);
  return [at(t.me, us), t.me.facing, orderText(t), t.dying, keyText(t.keys),
    f ? `${f.slot} ${at(f, f.name)} ${f.facing}` : '', flying(t).map((e) => `${e.slot}${e.hostile}`).join()].join('|');
}
const fell = (t, p) => t.me.hp < p.me.hp || t.me.mp < p.me.mp
  || (foeOf(t) && foeOf(p) && (foeOf(t).hp < foeOf(p).hp || (foeOf(t).mp ?? 0) < (foeOf(p).mp ?? 0)));
const fromTo = (a, b) => (a === b ? `${a}` : `${a}→${b}`);
function framesText(list, name) {
  const fs = [...new Set(list.map((x) => x.frame))];
  const p = pose(list[0], name);
  return fs.length > 1 ? p.replace(/^\d+/, `${Math.min(...fs)}-${Math.max(...fs)}`) : p;
}
function flySpan(a, b) {
  return flying(a).map((e) => {
    const z = flying(b).find((x) => x.slot === e.slot) ?? e;
    return `${e.name} dx ${fromTo(e.dx, z.dx)} dz ${fromTo(e.dz, z.dz)}${e.hostile ? ' hostile' : ''}`;
  }).join('; ');
}
function logSlice(clip) {
  const rows = all.filter((t) => t.tick >= clip.lo && t.tick <= clip.hi);
  const named = new Set(clip.moments.flatMap((m) => [m.tick, m.from, m.to, ...(m.run ?? []).map((a) => a.tick)]).filter((k) => k != null));
  const runs = [];
  for (const t of rows) {
    const last = runs.at(-1);
    const p = last?.at(-1);
    if (p && t.me && p.me && rowKey(t) === rowKey(p) && !fell(t, p) && !named.has(t.tick) && !named.has(p.tick)) last.push(t);
    else runs.push([t]);
  }
  const lines = [`tick | US hp | mp | frame doing (move) | order | keys | FOE hp | mp | frame doing (move) | dx | dz | flying`];
  for (const run of runs) {
    const [t, z] = [run[0], run.at(-1)];
    const ticks = run.length > 1 ? `${t.tick}-${z.tick}` : `${t.tick}`;
    if (!t.me) { lines.push(`${ticks} | our fighter out of the game, no fighters logged`); continue; }
    const foe = foeOf(t);
    const foes = run.map((r) => foeOf(r)).filter(Boolean);
    lines.push([ticks, t.me.hp, t.me.mp, framesText(run.map((r) => r.me), us), t.dying ? 'down at 0 HP' : orderText(t),
      keyText(t.keys), ...(foe ? [foe.hp, foe.mp ?? '-', framesText(foes, foe.name), fromTo(foe.dx, foes.at(-1).dx), fromTo(foe.dz, foes.at(-1).dz)]
        : ['-', '-', '-', '-', '-']), flySpan(t, z) || '-'].join(' | '));
  }
  const asks = askList(clip);
  const near = notesIn(clip);
  return [...lines, '', ORDER_NOTE, 'Rule ids under withheld: docs/option-rules.md.', '',
    'Model asks in this clip:', ...(asks.length ? asks : ['none']), ...(near.length ? ['', ...near] : [])].join('\n');
}

const CAN_ACT = new Set(['neutral', 'walking', 'running']);
function keyVsFoe(t, dx) {
  const k = keyText(t.keys).split('+');
  const right = k.includes('right'); const left = k.includes('left');
  if (right === left || !dx) return 'none';
  return (right ? 1 : -1) * Math.sign(dx) > 0 ? 'toward' : 'away';
}
const bare = (name, frame) => moveEntry(name, frame)?.name ?? null;
const dxAt0 = (t) => foeOf(t)?.dx ?? 0;
const ranges = (list) => {
  const parts = [];
  for (const n of list) {
    const r = parts.at(-1);
    if (r && n === r[1] + 1) r[1] = n; else parts.push([n, n]);
  }
  return parts.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ');
};

const FIRST = ticks.find((t) => videoSec(t) >= 0)?.tick ?? ticks[0].tick;
const span = (m, lo = m.tick - BEFORE, hi = m.tick + AFTER) => ({ ...m, lo: Math.max(FIRST, lo), hi: Math.min(all.at(-1).tick, hi) });
const moments = [];
for (const n of notes) moments.push(span({ tick: n.tick, kind: 'note', text: n.text }));
const last = ticks.at(-1);
if (manifest.loop?.outcome !== 'won') {
  moments.push(span({ tick: last.tick, kind: 'end', text: `${manifest.loop?.outcome ?? 'unknown'}; the log has our fighter until ${at(last.tick)}` }));
}

const losses = [];
for (let i = 0; i < ticks.length; i++) {
  const a = ticks[i];
  if (losses.length && a.tick <= losses.at(-1).to) continue;
  const b = ticks.find((t) => t.tick >= a.tick + 60) ?? last;
  const lost = a.me.hp - b.me.hp;
  if (lost >= 60 && (i === 0 || ticks[i - 1].me.hp === a.me.hp)) losses.push({ from: a.tick, to: b.tick, hp: a.me.hp, lost });
}
for (const l of losses) {
  moments.push(span({ ...l, tick: l.from + 15, kind: 'hp_loss', text: `HP ${l.hp} -> ${l.hp - l.lost} from ${at(l.from)} to ${at(l.to)}` }));
}

const shotOf = (m) => (m?.kind === 'ranged' && m.speed ? m : null);
const landBy = (m, dx) => (shotOf(m)
  ? (m.startupTicks ?? 0) + Math.ceil(Math.min(Math.abs(dx ?? 0), m.range ?? Infinity) / m.speed) + 10 : 15);
const attacks = [];
for (let i = 1; i < ticks.length; i++) {
  const t = ticks[i];
  const m = moveEntry(us, t.me.frame);
  if (!startsMove(us, ticks[i - 1].me.frame, t.me.frame)) continue;
  const foe = foeOf(t);
  const by = landBy(m, foe?.dx);
  const hit = !!foe && ticks.some((u) => u.tick > t.tick && u.tick <= t.tick + by
    && (u.threats?.find((x) => x.slot === foe.slot)?.hp ?? Infinity) < foe.hp);
  attacks.push({ tick: t.tick, name: m.name, shot: !!shotOf(m), range: m.range, by, hit, dx: foe?.dx, dz: foe?.dz });
}
const missed = attacks.filter((a) => !a.hit);
for (let i = 0; i < missed.length;) {
  let j = i;
  while (j + 1 < missed.length && missed[j + 1].tick - missed[j].tick <= 60 && missed[j + 1].tick - missed[i].tick <= 150) j++;
  const run = missed.slice(i, j + 1);
  const end = run.at(-1);
  if (run.length >= 3) {
    moments.push(span({ tick: run[0].tick, kind: 'misses', run,
      text: `no damage from ${run.map((a) => `${a.name} at ${at(a.tick)} (dx ${a.dx}, dz ${a.dz})`).join(', ')}` },
    run[0].tick - 30, end.tick + end.by + 15));
  }
  i = j + 1;
}

const faces = (t, dx) => (t.me.facing === 'right') === (dx > 0);
const dangers = (t) => [
  ...flying(t).filter((e) => e.hostile && Math.abs(e.dx) <= 200 && Math.abs(e.dz) <= 20),
  ...(t.threats ?? []).filter((f) => (moveEntry(f.name, f.frame) || /attack/.test(f.doing))
    && Math.abs(f.dx) <= 150 && Math.abs(f.dz) <= 20)].filter((e) => e.dx);
const oddTicks = { block: [], turned: [] };
for (let i = 1; i < ticks.length; i++) {
  const t = ticks[i];
  const d = dangers(t);
  const chose = (t.keys ?? []).some((k) => keyNames[k] === 'defend') || ticks[i - 1].me.doing !== 'blocking';
  if (t.me.doing === 'blocking' && chose && d.length && d.every((e) => !faces(t, e.dx) && Math.abs(e.dx) >= 20)) {
    oddTicks.block.push({ tick: t.tick, what: `blocking facing ${t.me.facing} with ${d.map((e) => `${e.name} at dx ${e.dx}`).join(', ')} behind it` });
  }
  const m = moveEntry(us, t.me.frame);
  const foe = foeOf(t);
  if (startsMove(us, ticks[i - 1].me.frame, t.me.frame) && foe && Math.abs(foe.dx) > 40 && !faces(t, foe.dx)) {
    oddTicks.turned.push({ tick: t.tick, what: `starting ${m.name} facing ${t.me.facing} with ${foe.name} at dx ${foe.dx} dz ${foe.dz}` });
  }
}
for (const [kind, list] of Object.entries(oddTicks)) {
  for (let i = 0; i < list.length;) {
    let j = i;
    while (j + 1 < list.length && list[j + 1].tick - list[j].tick <= 10) j++;
    const a = list[i]; const b = list[j];
    if (kind === 'turned' || b.tick - a.tick >= 2) {
      moments.push(span({ tick: a.tick, kind: 'odd', what: a.what, to: b.tick,
        text: `${us} ${a.what} at ${at(a.tick)}${b.tick > a.tick ? ` (to ${at(b.tick)})` : ''}` }, a.tick - 45, b.tick + 30));
    }
    i = j + 1;
  }
}

const MERGE_GAP = 30;
const MAX_LEN = 240;
const RANK = { note: 0, odd: 1, end: 2, hp_loss: 3, misses: 4 };
let clips = [];
for (const m of moments.sort((a, b) => a.lo - b.lo)) {
  const c = clips.at(-1);
  if (c && m.lo <= c.hi + MERGE_GAP && Math.max(c.hi, m.hi) - c.lo + 1 <= MAX_LEN) {
    c.hi = Math.max(c.hi, m.hi);
    c.moments.push(m);
  } else clips.push({ lo: m.lo, hi: m.hi, moments: [m] });
}
if (clips.length > MAX) {
  const rank = (c) => Math.min(...c.moments.map((m) => RANK[m.kind]));
  clips = clips.sort((a, b) => rank(a) - rank(b) || b.moments.length - a.moments.length).slice(0, MAX).sort((a, b) => a.lo - b.lo);
}
if (has('whole') && moments.length) {
  const live = all.filter((t) => t.me);
  clips = [{ lo: live[0].tick, hi: live.at(-1).tick, moments: moments.sort((a, b) => a.lo - b.lo) }];
}
clips = clips.map((c, i) => ({ n: i + 1, tick: c.moments[0].tick, kind: [...new Set(c.moments.map((m) => m.kind))].join('+'),
  text: c.moments.map((m) => m.text).join('; '), ...c }));

function digest(clip) {
  const rows = all.filter((t) => t.tick >= clip.lo && t.tick <= clip.hi && t.me);
  const foeName = foeOf(rows.find((t) => foeOf(t)) ?? {})?.name ?? 'the foe';
  const named = [];
  const lines = [`Clip ${clip.n} (${clip.kind}): ${clip.text}.`,
    `${us} (us) v ${foeName}, ${manifest.difficulty} difficulty. ${at(clip.lo)} to ${at(clip.hi)}.`,
    'dx dz: foe minus us (dx > 0: the foe is to our right; dz > 0: lower on screen). A hit needs |dz| within about 16.',
    'Usable ticks: our fighter neutral, walking or running, so able to act. HP rising by 1 between hits is regeneration.',
    ORDER_NOTE, ''];

  lines.push('Our HP losses:');
  let any = false;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1]; const b = rows[i];
    if (b.me.hp >= a.me.hp) continue;
    any = true;
    const shot = flying(a).filter((e) => e.hostile && Math.abs(e.dx) <= 120 && Math.abs(e.dz) <= 20)
      .sort((x, y) => Math.abs(x.dx) - Math.abs(y.dx))[0];
    let from; let what; let start;
    if (shot) {
      start = rows.find((t) => flying(t).some((e) => e.slot === shot.slot && e.hostile))?.tick ?? a.tick;
      what = `${shot.name} (projectile), hostile in this clip from ${at(start)}`;
      from = `${shot.name} at dx ${shot.dx} dz ${shot.dz}`;
    } else {
      const foe = [...(a.threats ?? [])].sort((x, y) => Math.abs(x.dx) - Math.abs(y.dx))[0];
      if (!foe) { lines.push(`- ${at(b.tick)}: HP ${a.me.hp} -> ${b.me.hp}; no foe or projectile logged near us`); continue; }
      const move = bare(foe.name, foe.frame);
      const same = (f) => f && (move ? bare(f.name, f.frame) === move : f.doing === foe.doing);
      let s = i - 1;
      while (s > 0 && same(rows[s - 1].threats?.find((x) => x.slot === foe.slot))) s--;
      start = rows[s].tick;
      const f0 = rows[s].threats.find((x) => x.slot === foe.slot);
      what = `${foe.name}'s ${move ?? foe.doing} (frame ${foe.frame}), started ${s === 0 ? `before this clip, at or before ${at(start)}` : at(start)} at dx ${f0.dx} dz ${f0.dz}`;
      if (!move && !/attack/.test(foe.doing)) what = `nothing logged: no hostile projectile within 120, and the nearest foe was ${foe.doing} (frame ${foe.frame}) from ${at(start)}`;
      from = `${foe.name} at dx ${foe.dx} dz ${foe.dz}`;
    }
    const between = rows.filter((t) => t.tick >= start && t.tick < b.tick);
    const usable = between.filter((t) => CAN_ACT.has(t.me.doing));
    const dxAt = (t) => foeOf(t)?.dx;
    const keys = { toward: 0, away: 0, none: 0 };
    for (const t of usable) keys[keyVsFoe(t, dxAt(t))]++;
    const ask = judgements.filter((j) => j.tick <= b.tick && j.action).at(-1);
    lines.push(`- ${at(b.tick)}: HP ${a.me.hp} -> ${b.me.hp} (${b.me.hp - a.me.hp}). Likely from ${what}; on tick ${a.tick}, the last before the drop, ${from}.`,
      `  On tick ${a.tick} we were ${pose(a.me, us)}${backTurned(a.me.facing, dxAt0(a))}; order ${a.action} (${a.source})${a.reflex ? `, reflex ${a.reflex}` : ''}${ask ? `; last answer ${ask.action}, asked at ${at(ask.tick)}` : ''}.`,
      `  Usable ticks from the move's start to the hit: ${usable.length ? `${ranges(usable.map((t) => t.tick))} (${usable.length}); keys toward ${keys.toward}, away ${keys.away}, none ${keys.none}` : 'none'}.`);
    named.push([b.tick, 'hit lands'], [start, 'the move that hit starts']);
  }
  if (!any) lines.push('none');

  lines.push('', 'Foe HP losses:');
  any = false;
  for (let i = 1; i < rows.length; i++) {
    for (const f of rows[i].threats ?? []) {
      const p = rows[i - 1].threats?.find((x) => x.slot === f.slot);
      if (!p || f.hp >= p.hp) continue;
      any = true;
      lines.push(`- ${at(rows[i].tick)}: ${f.name} HP ${p.hp} -> ${f.hp}; we were ${pose(rows[i - 1].me, us)}; dx ${p.dx} dz ${p.dz}`);
    }
  }
  if (!any) lines.push('none');

  lines.push('', 'Our moves (hit: the foe lost HP within 15 ticks, 0.5 s):');
  any = false;
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i];
    const m = moveEntry(us, t.me.frame);
    if (!m || (i > 0 && !startsMove(us, rows[i - 1].me.frame, t.me.frame))) continue;
    any = true;
    const foe = foeOf(t);
    const hit = foe && rows.find((u) => u.tick > t.tick && u.tick <= t.tick + 15
      && (u.threats?.find((x) => x.slot === foe.slot)?.hp ?? Infinity) < foe.hp);
    const reach = plainReach(m);
    const gap = foe ? Math.abs(foe.dx) : null;
    lines.push(`- ${at(t.tick)}: ${m.name}${foe ? ` at dx ${foe.dx} dz ${foe.dz}, foe ${foe.doing}` : ''}`
      + `${reach && gap != null ? `; reach ${reach}${gap > reach ? `, ${gap - reach} short` : ''}` : ''}`
      + `${Math.abs(foe?.dz ?? 0) > 16 ? '; off the line in depth' : ''}: ${hit ? `hit at ${at(hit.tick)}` : 'no hit'}`);
    if (!hit) named.push([t.tick, `our ${m.name} starts, no hit`]);
  }
  if (!any) lines.push('none');

  lines.push('', 'In the air:');
  const seen = new Map();
  for (const t of rows) for (const e of flying(t)) {
    const s = seen.get(e.slot) ?? { name: e.name, first: t.tick, last: t.tick, hostile: null, close: null };
    s.last = t.tick;
    if (e.hostile && s.hostile == null) s.hostile = t.tick;
    if (!s.close || Math.abs(e.dx) < Math.abs(s.close.dx)) s.close = { tick: t.tick, dx: e.dx, dz: e.dz };
    seen.set(e.slot, s);
  }
  for (const s of seen.values()) {
    lines.push(`- ${s.name}: ticks ${s.first}-${s.last}${s.hostile != null ? `, coming at us from ${at(s.hostile)}` : ', never coming at us'}; `
      + `closest dx ${s.close.dx} dz ${s.close.dz} at ${at(s.close.tick)}`);
    if (s.hostile != null) named.push([s.hostile, `${s.name} comes at us`]);
  }
  if (!seen.size) lines.push('nothing');

  lines.push('', 'Model asks (rule ids: docs/option-rules.md):', ...askList(clip), ...notesIn(clip));
  if (!asksIn(clip).length) lines.push('none');

  const crop = [...new Map(named.filter(([k]) => k >= clip.lo && k <= clip.hi).map(([k, why]) => [k, why]))]
    .slice(0, 8).sort((a, b) => a[0] - b[0]);
  const keep = new Set(crop.map(([k]) => k));
  const sig = (t) => {
    const f = foeOf(t);
    const gap = f && (Math.abs(f.dx) < 200 ? Math.round(f.dx / 40) : `far${Math.round(f.dx / 100)}`);
    return [t.me.doing, bare(us, t.me.frame), t.action, t.source, t.reflex?.split(' ')[0],
      f && keyVsFoe(t, f.dx), keyText(t.keys).split('+').filter((k) => !['up', 'down', 'left', 'right'].includes(k)).join(),
      f && backTurned(t.me.facing, f.dx), f && backTurned(f.facing, -f.dx),
      f?.doing, f && bare(f.name, f.frame), gap, f && Math.round(f.dz / 16),
      flying(t).map((e) => `${e.slot}${e.hostile}`).join()].join('|');
  };
  const dropped = (t, p) => t.me.hp < p.me.hp || (foeOf(t) && foeOf(p) && foeOf(t).hp < foeOf(p).hp);
  lines.push('', 'Rows where something changed (tick | US hp mp | doing (move) | order (source) reflex | keys, toward/away | FOE hp | doing (move) | dx dz | in the air):');
  rows.forEach((t, i) => {
    if (i > 0 && i < rows.length - 1 && sig(t) === sig(rows[i - 1]) && !dropped(t, rows[i - 1]) && !keep.has(t.tick)) return;
    const f = foeOf(t);
    lines.push([t.tick, `${t.me.hp} ${t.me.mp}`, `${t.me.doing}${bare(us, t.me.frame) ? ` (${bare(us, t.me.frame)})` : ''}${f ? backTurned(t.me.facing, f.dx) : ''}`,
      orderText(t), `${keyText(t.keys)}${f ? `, ${keyVsFoe(t, f.dx)}` : ''}`,
      ...(f ? [f.hp, `${f.doing}${bare(f.name, f.frame) ? ` (${bare(f.name, f.frame)})` : ''}${backTurned(f.facing, -f.dx)}`, `${f.dx} ${f.dz}`] : ['-', '-', '-']),
      flyText(t) || '-'].join(' | '));
  });
  return { text: lines.join('\n'), crop };
}

const SIZE = manifest.video.size ?? { w: 1280, h: 704 };
const PIC = manifest.video.picture ?? { x: 28, y: 50, w: 1222, h: 616 };
const PX = PIC.w / 794;
const STAGE_W = manifest.loop?.stageWidth ?? Infinity;
function cropBox(t, W, H) {
  const k = PX / 1.54;
  const me = t.me;
  const cam = Math.min(Math.max(397, me.x), Math.max(397, STAGE_W - 397));
  const sx = (x) => PIC.x + PIC.w / 2 + PX * (x - cam);
  const sy = (z) => PIC.y + PX * (z - 130);
  const pts = [{ dx: 0, dz: 0 }, ...(t.threats ?? []), ...flying(t)].filter((p) => Math.abs(p.dx) < 900);
  const xs = pts.map((p) => sx(me.x + p.dx)); const ys = pts.map((p) => sy(me.z + p.dz));
  const even = (v) => 2 * Math.round(v / 2);
  let left = Math.min(...xs) - 300 * k; let right = Math.max(...xs) + 300 * k;
  if (right - left < 600 * k) { const c = (left + right) / 2; left = c - 300 * k; right = c + 300 * k; }
  left = Math.max(0, left); right = Math.min(W, right);
  const top = Math.max(0, Math.min(...ys) - 220 * k); const bottom = Math.min(H, Math.max(...ys) + 60 * k);
  return { x: even(left), y: even(top), w: even(right - left), h: even(bottom - top) };
}

const ff = (args, cwd) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args], { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg ${args.join(' ')}: ${r.stderr}`);
};

const BAND = 118;
const { w: VW, h: VH } = SIZE;
const jobs = [];
for (const clip of clips) {
  if (ONLY && clip.n !== Number(ONLY)) continue;
  const rows = all.filter((t) => t.tick >= clip.lo && t.tick <= clip.hi);
  const from = videoSec(rows[0]) - 0.2;
  const to = videoSec(rows.at(-1)) + 0.2;
  const tmp = join(out, `tmp-${clip.n}`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp);
  ff(['-ss', from.toFixed(3), '-i', resolve(dir, manifest.video.file), '-t', (to - from).toFixed(3),
    '-vf', `fps=${manifest.video.fps}`, '-q:v', '3', join(tmp, 'f%05d.jpg')]);
  const list = []; const ass = []; const frameOf = new Map();
  rows.forEach((t, i) => {
    const k = Math.max(1, Math.round((videoSec(t) - from) * manifest.video.fps) + 1);
    const f = `f${String(k).padStart(5, '0')}.jpg`;
    const file = existsSync(join(tmp, f)) ? f : list.at(-1)?.match(/'(.+)'/)[1];
    frameOf.set(t.tick, file);
    list.push(`file '${file}'`, 'duration 1');
    ass.push(`Dialogue: 0,${assTime(i)},${assTime(i + 1)},B,${band(t).map(assEscape).join('\\N')}`);
  });
  list.push(list.at(-2));
  writeFileSync(join(tmp, 'list.txt'), `${list.join('\n')}\n`);
  writeFileSync(join(tmp, 'band.ass'), ['[Script Info]', 'ScriptType: v4.00+', 'WrapStyle: 2', `PlayResX: ${VW}`, `PlayResY: ${VH + BAND}`, '',
    '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV',
    'Style: B,Consolas,20,&H00FFFFFF,&H00000000,&H00000000,0,0,1,0,0,7,8,8,6', '',
    '[Events]', 'Format: Layer, Start, End, Style, Text', ...ass].join('\n'));
  const mp4 = `clip-${clip.n}.mp4`;
  ff(['-f', 'concat', '-i', 'list.txt', '-vf', `pad=${VW}:${VH + BAND}:0:${BAND},subtitles=band.ass,scale=960:-2`, '-r', '1',
    '-c:v', 'libx264', '-crf', '30', '-tune', 'stillimage', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-y', join('..', mp4)], tmp);
  writeFileSync(join(out, `clip-${clip.n}.log.txt`), logSlice(clip));
  const { text, crop } = digest(clip);
  for (const f of readdirSync(out)) if (f.startsWith(`clip-${clip.n}-t`) && f.endsWith('.jpg')) rmSync(join(out, f));
  const crops = [];
  for (const [tick, why] of crop) {
    const t = byTick.get(tick);
    if (!t || !frameOf.get(tick)) continue;
    const b = cropBox(t, VW, VH);
    const name = `clip-${clip.n}-t${tick}.jpg`;
    ff(['-i', join(tmp, frameOf.get(tick)), '-vf', `crop=${b.w}:${b.h}:${b.x}:${b.y}`, '-q:v', '3', '-y', join(out, name)]);
    crops.push(`${name}: ${at(tick)}, ${why}`);
  }
  rmSync(tmp, { recursive: true, force: true });
  writeFileSync(join(out, `clip-${clip.n}.digest.txt`), `${text}\n\nPictures (game picture only, cropped around the fighters):\n${crops.join('\n') || 'none'}\n`);
  console.log(`clip ${clip.n}: ${clip.kind} at tick ${clip.tick} (ticks ${clip.lo}-${clip.hi}) ${clip.text}`);

  if (has('agy')) {
    jobs.push(async () => {
      const t0 = Date.now();
      writeFileSync(join(out, `clip-${clip.n}.agy.md`), await askAgy(clip, mp4));
      console.log(`  clip ${clip.n}: agy answered in ${Math.round((Date.now() - t0) / 1000)} s -> ${join(out, `clip-${clip.n}.agy.md`)}`);
    });
  }
}
const t0 = Date.now();
await Promise.all(Array.from({ length: Math.min(PARALLEL, jobs.length) }, async () => {
  while (jobs.length) await jobs.shift()();
}));
if (jobs.length === 0 && has('agy')) console.log(`reviews done in ${Math.round((Date.now() - t0) / 1000)} s, ${PARALLEL} at once`);
writeFileSync(join(out, 'clips.json'), JSON.stringify(clips, null, 2));
if (!ONLY && !has('keep-video')) {
  rmSync(resolve(dir, manifest.video.file));
  console.log(`deleted ${manifest.video.file}; the clips are cut`);
}

function question(clip) {
  const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const foe = foeOf(byTick.get(clip.tick) ?? rows0(clip))?.name ?? 'the foe';
  const v = (tick) => `tick ${tick} (video ${mmss(all.filter((t) => t.tick >= clip.lo && t.tick < tick).length)})`;
  const ask = (m) => {
    switch (m.kind) {
      case 'note': return `The person watching paused at ${v(m.tick)} and wrote: "${m.text}". What happened on screen that the note is about, and why?`;
      case 'end': return `The game ended with ${us} out (${manifest.loop?.outcome ?? 'unknown'}); the log has ${us} until ${v(m.tick)}. What finished ${us} off?`;
      case 'hp_loss': return `${us}'s HP fell from ${m.hp} to ${m.hp - m.lost} between ${v(m.from)} and ${v(m.to)}. What hit ${us}, from where, and what was ${us} doing when each hit landed?`;
      case 'misses': return `These attacks by ${us} did no damage to ${foe}: ${m.run.map((a) => `${a.name}${a.shot ? ` (a shot${a.range ? `, range ${a.range}` : ''})` : ''} at ${v(a.tick)} with ${foe} at dx ${a.dx} dz ${a.dz}`).join('; ')}. What happened to each one?`;
      case 'odd': return `The log has ${us} ${m.what} at ${v(m.tick)}${m.to > m.tick ? `, until ${v(m.to)}` : ''}. What was ${us} doing, and why?`;
      default: return 'What happens here?';
    }
  };
  const asks = clip.moments.map((m, i) => `${i + 1}. ${ask(m)}`);
  return [`First watch the clip and list anything ${us} does that looks odd or wrong: facing, blocking, moving or attacking`
    + ' the wrong way, at the wrong time or at nothing. Include what the log and the moments below do not mention. This goes under "Odd behaviour".',
  '', 'Then answer for each moment the log flagged:', ...asks].join('\n');
}

function installAgent() {
  const src = join(REPO, 'src', 'capture', 'agy-video.md');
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
    `# Log for these ticks`, '```', readFileSync(join(out, `clip-${clip.n}.log.txt`), 'utf8'), '```', '',
    readFileSync(join(out, 'context.md'), 'utf8'),
  ].join('\n');
  writeFileSync(join(out, `clip-${clip.n}.agy-prompt.md`), text);
  const args = ['--output-format', 'stream-json', '--input-format', 'stream-json', '--disable-slash-commands',
    '--add-dir', resolve(out), '--print-timeout', `${arg('timeout', '600')}s`, '--model', MODEL, '--agent', 'agy-video',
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
