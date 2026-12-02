/**
 * Before/after snapshot of what the student reads (housekeeping-1202.md P0.1; council lf2-s10 round 9). Every fix
 * renders the same pinned moments again and diffs, so a change outside the item it names shows up at once.
 *
 *   node scripts/snapshot-asks.mjs --pick              writes snapshots/moments.json: 300 val moments, pinned
 *   node scripts/snapshot-asks.mjs --out <file>        renders the pinned moments (student and teacher asks, the
 *                                                      enemy kit lines of all ten fighters) to <file> (JSONL)
 *   node scripts/snapshot-asks.mjs --diff <a> <b>      what changed, by field, with examples
 *
 * Moments come from val games only (neon-plan/data-r8-shown/val.jsonl), never the sealed holdout. --pick takes 30 per
 * fighter, greedily covering every offered option key (3 times), the states the council listed (block pose, broken
 * guard, holds, dizzy, falling, burning, ground fire, the enemy's fire run, fields, follow-up windows, landing,
 * two enemies) and gap bands, then even spacing. Our own state is read from the rendered ask (the logged arena has no
 * `doing` for us; muse's review 12-02, F2). Val games are 1v1 and have no LouisEX, so two-enemy arenas, LouisEX and
 * holds at each punch count need fixtures (P0.1b). Like export-r4.mjs, each moment starts with empty frame memory,
 * so a frame that live play read as `recovering` from the frame before (teleports) renders as the export renders it,
 * not as live play did (muse F1). The kit lines are one per index row (forms included), not one per fighter.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { arg, has } from '../src/cli.mjs';
import { offer, buildAsk } from '../src/executor/policies.mjs';
import { resetFrameMemory } from '../src/state/arena.mjs';
import { profileFor, index } from '../src/lf2data/tables.mjs';
import { enemyMoves } from '../src/state/enemykit.mjs';

const VAL = 'C:/LF2-Remastered/neon-plan/data-r8-shown/val.jsonl';
const MOMENTS = 'snapshots/moments.json';
const PER = 30;
const { markThrown } = await import('file:///C:/LF2-Remastered/neon-plan/history.mjs');

const judgements = new Map();
function arenaOf(run, tick) {
  if (!judgements.has(run)) {
    const m = new Map(); const f = `runs/${run}/judgements.jsonl`;
    if (existsSync(f)) for (const l of readFileSync(f, 'utf8').split('\n')) { if (!l) continue; try { const j = JSON.parse(l); if (j.tick != null) m.set(j.tick, j); } catch {} }
    judgements.set(run, m);
  }
  const j = judgements.get(run).get(tick);
  return j?.arena ? markThrown(run, structuredClone(j.arena), tick) : null;
}

function render(run, tick) {
  const a0 = arenaOf(run, tick);
  if (!a0?.me || !a0.threats?.[0]) return null;
  const profile = profileFor(a0.me.name); if (!profile) return null;
  resetFrameMemory();
  const a = { ...a0, nearest: a0.threats[0].gap ?? Infinity };
  const options = offer(a, profile);
  const student = buildAsk({ arena: a, options, profile, audience: 'student' });
  const teacher = buildAsk({ arena: a, options, profile, audience: 'teacher' });
  return { a0, options, student, teacher };
}

/** Buckets a moment covers, from its logged arena, the rendered student state and its menu. */
function features(a0, options, state) {
  const me = a0.me, e = a0.threats[0], f = [], sm = state?.me ?? {};
  if (me.frame === 110 || me.frame === 111) f.push('block_pose');
  if (me.frame >= 112 && me.frame <= 114) f.push('guard_broken');
  if (sm.stance) f.push(`me:${sm.stance}`);
  if (sm.punches_this_hold != null) f.push(`hold_punches:${sm.punches_this_hold}`);
  if (sm.thrown) f.push('me:thrown');
  if (sm.edge_behind != null && sm.edge_behind < 120) f.push('edge_behind_close');
  f.push(`facing:${sm.facing}`);
  if (e.doing) f.push(`enemy:${e.doing}`);
  if (e.name === 'Firen' && e.frame >= 255 && e.frame <= 261) f.push('enemy_fire_run');
  if ((a0.danger ?? []).some((d) => d.under_you)) f.push('ground_fire_under');
  if ((a0.walls ?? []).length) f.push('field_standing');
  if ((a0.energy ?? []).some((x) => x.side === 'foe')) f.push('incoming_energy');
  if ((a0.items ?? []).some((x) => x.inFlight)) f.push('weapon_in_flight');
  if (a0.threats.length > 1) f.push('two_enemies');
  if (me.holding) f.push('holding_weapon');
  if (me.name === 'LouisEX') f.push('louisex');
  for (const k of Object.keys(options)) if (/^(then_|land_)/.test(k)) f.push(k.split('_')[0]);
  const g = Math.abs(e.gap ?? e.dx ?? 999);
  f.push(`gap:${g < 60 ? 'touch' : g < 150 ? 'near' : g < 300 ? 'mid' : g < 500 ? 'far' : 'very_far'}`);
  return f;
}

if (has('pick')) {
  const rows = readFileSync(VAL, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const byFighter = new Map();
  for (const r of rows) {
    const [run, t] = r.id.split('/');
    const got = render(run, Number(t)); if (!got) continue;
    const name = got.a0.me.name;
    const item = { id: r.id, keys: Object.keys(got.options), feats: features(got.a0, got.options, got.student.state) };
    if (!byFighter.has(name)) byFighter.set(name, []);
    byFighter.get(name).push(item);
  }
  const picked = [], report = {};
  for (const [name, items] of [...byFighter].sort()) {
    const seenKey = new Map(), seenFeat = new Map(), chosen = new Set();
    const gain = (it) => it.keys.reduce((s, k) => s + ((seenKey.get(k) ?? 0) < 3 ? 1 : 0), 0)
      + it.feats.reduce((s, k) => s + ((seenFeat.get(k) ?? 0) < 3 ? 2 : 0), 0);
    while (chosen.size < Math.min(PER, items.length)) {
      let best = null, bestGain = 0;
      for (const it of items) if (!chosen.has(it.id)) { const g = gain(it); if (g > bestGain) { best = it; bestGain = g; } }
      if (!best) { // even spacing over what is left
        const left = items.filter((it) => !chosen.has(it.id));
        best = left[Math.floor(left.length / 2)];
      }
      chosen.add(best.id);
      for (const k of best.keys) seenKey.set(k, (seenKey.get(k) ?? 0) + 1);
      for (const k of best.feats) seenFeat.set(k, (seenFeat.get(k) ?? 0) + 1);
    }
    picked.push(...[...chosen].sort());
    report[name] = { moments: chosen.size, of: items.length, keys: seenKey.size,
      keysUnder3: [...new Set(items.flatMap((i) => i.keys))].filter((k) => (seenKey.get(k) ?? 0) < 3),
      feats: Object.fromEntries([...seenFeat].sort()) };
  }
  mkdirSync('snapshots', { recursive: true });
  writeFileSync(MOMENTS, JSON.stringify({ from: VAL, per: PER, ids: picked, coverage: report }, null, 1));
  console.log(`${picked.length} moments -> ${MOMENTS}`);
  for (const [n, r] of Object.entries(report)) console.log(`${n}: ${r.moments}/${r.of}, ${r.keys} keys${r.keysUnder3.length ? `, under 3: ${r.keysUnder3.join(' ')}` : ''}`);
} else if (arg('out')) {
  const { ids } = JSON.parse(readFileSync(MOMENTS, 'utf8'));
  const lines = [];
  for (const id of ids) {
    const [run, t] = id.split('/');
    const got = render(run, Number(t));
    lines.push(JSON.stringify(got ? { id, student: got.student, teacher: got.teacher } : { id, missing: true }));
  }
  // The enemy kit lines of every taught fighter (what the student reads about an enemy's moves).
  for (const r of index.filter((x) => x.type === 0)) {
    lines.push(JSON.stringify({ id: `kit/${r.character}`, kit: enemyMoves({ id: r.id, name: r.character }) }));
  }
  mkdirSync(dirname(arg('out')) || '.', { recursive: true });
  writeFileSync(arg('out'), lines.join('\n') + '\n');
  console.log(`${lines.length} records -> ${arg('out')}`);
} else if (arg('diff')) {
  const [fa, fb] = [arg('diff'), process.argv[process.argv.indexOf('--diff') + 2]];
  const load = (f) => new Map(readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { const r = JSON.parse(l); return [r.id, r]; }));
  const A = load(fa), B = load(fb);
  const byPath = new Map();
  const walk = (x, y, path, id) => {
    if (JSON.stringify(x) === JSON.stringify(y)) return;
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x)) {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], `${path}.${k}`, id);
      return;
    }
    const p = path.replace(/\.(options|criteria)\.[^.]+$/, '.$1.*');
    if (!byPath.has(p)) byPath.set(p, []);
    byPath.get(p).push({ id, path, before: x, after: y });
  };
  for (const id of new Set([...A.keys(), ...B.keys()])) walk(A.get(id), B.get(id), '', id);
  if (!byPath.size) { console.log('no change'); process.exit(0); }
  for (const [p, list] of [...byPath].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`\n${p}: ${list.length} changes`);
    for (const c of list.slice(0, 3)) console.log(`  ${c.id} ${c.path}\n    - ${JSON.stringify(c.before)?.slice(0, 300)}\n    + ${JSON.stringify(c.after)?.slice(0, 300)}`);
  }
  process.exit(1);
} else {
  console.log('usage: --pick | --out <file> | --diff <a> <b>');
}
