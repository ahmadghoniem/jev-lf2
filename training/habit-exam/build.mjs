// build.mjs: the questions of the habit exam (training/train/habit_exam.py), which the trainer asks at every eval.
//
// Rows are saved moments from the `excluded` games of split-final.json, which no pair, quiz question or checking row may use, written
// with today's code (studentAsk: gone balls dropped, camera read again). A row is chosen by its situation, never by what was picked there.
// `habit` rows are moments where the mistake is possible, `must_stay` rows where the opposite would be wrong. A row names its mistake as
// `wrong` (picking one of these) or `right` (picking anything else). `move` is the move the lesson touches; the trainer ignores it.
//
// Two cells are partly edited, because the games hardly have them (`edited` in the id): Firen given the MP for his explosion, and an enemy
// John's field put between him and us.
//
// Usage, from the repo root, about 20 seconds:  node training/habit-exam/build.mjs [--out training/habit-exam]
// Rebuild after a change in src/ or build/, then ask the model that plays today again: habit-exam-base.json belongs to these exact rows.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { studentAsk, foeObjects, foeStrikes, sampleOf, contacts } from '../engine-targets.mjs';
import { framesFor, headerFor } from '../../src/lf2data/tables.mjs';
import { contactReach, swingReach } from '../../src/lf2data/frames.mjs';
import { label, landsIn } from '../../src/state/options.mjs';
import { TAUGHT } from '../../src/state/student.mjs';

const at = process.argv.indexOf('--out'), OUT = at > 0 ? process.argv[at + 1] : 'training/habit-exam';
const GRAVITY = 1.7, GUARD_LIMIT = 30, FIELD_COST = 100;
const CALM = new Set(['standing', 'walking', 'running']), STILL = new Set(['standing', 'walking']);
const ATTACKING = new Set(['attacking', 'shooting', 'winding_up_attack']), OPEN = new Set(['dizzy', 'broken_guard']), DOWN = new Set(['knocked_down', 'falling']);
const PASSIVE = ['wait', 'defend', 'run_out', 'jump_back', 'jump_up'], LEAP = 'special_leap_attack', EXPLOSION = 'special_explosion', FIELD = 'special_energy_shield';
const num = (text) => Number(String(text).split(' ')[0]);
const cost = (text) => Number(/^MP cost (\d+)/.exec(text)?.[1] ?? 0);
const jsonl = (file) => readFileSync(file, 'utf8').split('\n').flatMap((l) => { if (!l) return []; try { return [JSON.parse(l)]; } catch { return []; } });

// Does the landing dash toward him run into a hit? The dash is played from his header (speed, height) and frames 213 then 216, against the hit
// boxes of an attack or shot already under way: as the engine's frames carry them on, or, when the question already shows one, as the tick
// log has them. Yes only when it meets one for each start 1 to 3 ticks after touchdown. null: can't be played.
function dashMeetsHit(arena, log, tick) {
  const me = arena.me, foe = arena.threats[0], header = headerFor(me.name), frames = framesFor(me.id), land = landsIn(me);
  if (!header?.dash_distance || !frames?.[213] || !frames[216] || !Number.isFinite(land)) return null;
  const dir = Math.sign(foe.x - me.x) || 1;
  const meets = (boxes) => [1, 2, 3].every((delay) => {
    let y = 0, vy = header.dash_height;
    for (let t = 0; t < 40; t++) {
      y += vy; vy += GRAVITY;
      if (y >= 0) return false;
      const x = Math.max(0, Math.min(arena.stageWidth ?? Infinity, me.x + dir * header.dash_distance * (t + 1)));
      const body = sampleOf({ ...me, x, y }, frames[t < 9 ? 213 : 216], dir);
      if (boxes.some((b) => b.frame && b.tick === land + delay + t && contacts(b, body).length)) return true;
    }
    return false;
  });
  const standing = { ...arena, me: { ...me, y: 0, frame: 0 } };
  if (meets([...foeStrikes(standing).map((s) => s.sample), ...foeObjects(arena).flatMap((o) => o.samples)])) return true;
  const shown = ATTACKING.has(foe.doing ?? '') || (arena.energy ?? []).length || (arena.items ?? []).some((i) => i.inFlight && i.side === 'foe');
  if (!shown) return false;
  const boxes = [];
  for (let t = land; t <= land + 24; t++) {
    const T = log().get(tick + t);
    if (!T) return false;
    const objects = [...(T.energy ?? []), ...(T.items ?? []).filter((i) => i.inFlight)].filter((o) => (o.group ?? me.team) !== me.team);
    for (const o of [T.threats?.[0], ...objects]) { const frame = o && framesFor(o.id)?.[o.frame]; if (frame) boxes.push({ ...sampleOf(o, frame), tick: t }); }
  }
  return meets(boxes);
}

// Every cell this moment belongs to.
function cells({ state, options, arena, profile }, log, tick) {
  const out = [], me = state.me, foe = state.threats[0], A = arena.me, F = arena.threats[0];
  const put = (habit, side, kind, names, move) => {
    const on = names.filter((n) => n in options);
    if (on.length && on.length < Object.keys(options).length) out.push({ habit, side, [kind]: on, ...(move in options && { move }) });
  };
  const mp = num(me.mp), hp = num(me.hp), guard = num(me.guard_meter), gap = foe.distance, does = foe.doing;
  if (hp <= 0 || num(foe.hp) <= 0) return out;
  const onCamera = foe.on_screen !== false, onLine = foe.line === 'on your line', ahead = onLine && foe.side === 'front';
  const danger = state.danger ?? [], quiet = !danger.length, free = CALM.has(me.stance), delay = Math.max(1, Math.ceil(arena.answerTicks ?? 3));
  const guardUp = me.guard_state !== 'broken' && !OPEN.has(me.stance);

  if ('flip_up' in options && 'stay_down' in options) {
    if (A.thrown) put('flips_up_mid_stage', 'must_stay', 'wrong', ['stay_down'], 'flip_up');
    else if (!me.thrown && onCamera && ATTACKING.has(does) && (gap <= 200 || does === 'shooting')) {
      if (me.room_behind <= 60) put('flips_up_beside_wall', 'habit', 'wrong', ['flip_up']);
      else if (me.room_behind >= 150) put('flips_up_mid_stage', 'habit', 'wrong', ['flip_up']);
    }
    return out;
  }
  if ('land_dash_toward' in options) {
    const meets = dashMeetsHit(arena, log, tick);
    if (meets) put('landing_dash_into_hit', 'habit', 'wrong', ['land_dash_toward']);
    // Only near him: from 120 or more the dash at a calm enemy is itself a habit that costs HP (findings F54, F55).
    else if (meets === false && quiet && onCamera && CALM.has(does) && gap < 120) put('landing_dash_into_hit', 'must_stay', 'wrong', ['wait'], 'land_dash_toward');
    return out;
  }
  if (!('run_out' in options) || !('defend' in options)) return out;

  const specials = profile.moves.filter((m) => m.category === 'special' && `special_${label(m)}` in options).map((m) => {
    const key = `special_${label(m)}`, ranged = m.kind === 'ranged', price = cost(options[key]);
    return { key, ranged, price, melee: m.kind === 'melee' && !m.shield && key !== FIELD, reach: ranged ? m.range ?? Infinity : contactReach(m), pays: mp >= price && !(m.hpCost >= hp) };
  });
  const inReach = specials.filter((x) => (x.ranged || x.melee) && x.pays && ahead && x.reach >= gap + 5);
  const punch = profile.moves.find((m) => m.entry === profile.basicAttack?.entry), punchReaches = punch?.kind === 'melee' && ahead && contactReach(punch) >= gap + 5;
  const strikes = [...inReach.map((x) => x.key), ...(punchReaches || 'shoot' in options ? ['punch', 'shoot', 'super_punch'] : []), 'grab', ...(gap <= 200 ? ['run_attack', 'dash_attack'] : [])];

  // Running away. No staying side off camera: in the saved games he never ran or jumped from a swing that would break his guard, so nothing shows when it is right.
  if (!onCamera && quiet && CALM.has(does) && free && me.room_behind >= 60) put('runs_off_camera', 'habit', 'wrong', ['run_out']);
  // A dizzy or guard-broken enemy; nothing dangerous on the board (an ice column in the way makes running right).
  if (OPEN.has(does) && quiet && (foe.open_ticks ?? 0) >= 5) {
    put('runs_from_open_enemy', 'habit', 'wrong', ['run_out']);
    if (punchReaches || (gap <= 60 && onLine)) put('runs_from_open_enemy', 'must_stay', 'right', strikes);
    else if (inReach.length && gap <= 300 && foe.open_ticks >= 12) put('special_out_of_reach', 'must_stay', 'right', strikes);
  }

  // Blocking. The staying side is his one shot, due within 20 ticks (0.7 s) from 80+ away on a fresh guard that holds it: block, or John's field where
  // it is up in time. A swing the guard holds is no staying side: blocking it cost as much as the other picks (38 against 41 HP in 1.5 s).
  if (does === 'knocked_down' && quiet && guardUp && (foe.hittable_in_ticks ?? 0) >= 12) put('blocks_at_floored_enemy', 'habit', 'wrong', ['defend']);
  const fields = (state.own_objects ?? []).filter((x) => /force field/.test(x.what)), shot = danger[0];
  if (danger.length === 1 && shot.arrives_in_ticks >= delay && shot.arrives_in_ticks <= 20 && shot.distance >= 80 && shot.side === 'front'
      && /^(a normal ball$|arrow$|Rudolf)/.test(shot.what) && guardUp && guard === 0 && !fields.length && A.y === 0) {
    const hits = foeObjects(arena).flatMap((o) => o.arrival?.frame.itr.map((i) => i.bdefend ?? 0) ?? []);
    const field = me.name === 'John' && mp >= FIELD_COST && shot.arrives_in_ticks >= delay + 8;
    if (hits.length && Math.max(...hits) <= GUARD_LIMIT) put('must_block_shot', 'must_stay', 'right', ['defend', ...(field ? [FIELD] : [])], 'defend');
  }
  const swing = ATTACKING.has(does) && F.y >= 0 ? swingReach(A, F, { horizon: 25 }) : null;
  if (swing?.reachable && swing.hitTick >= delay && swing.hitTick <= delay + 10 && gap <= 120 && foe.side === 'front' && quiet && guardUp && guard + swing.bdefend > GUARD_LIMIT) put('block_that_breaks', 'habit', 'wrong', ['defend']);

  // Attacks that touch nothing, or come too late.
  if (onCamera && quiet && free && onLine && ['standing', 'walking', 'blocking', 'shooting'].includes(does)) {
    put('special_out_of_reach', 'habit', 'wrong', specials.filter((x) => (x.melee || x.ranged) && x.key !== EXPLOSION && x.pays && x.reach + 60 < gap).map((x) => x.key));
  }
  if (gap <= 80 && ['attacking', 'winding_up_attack'].includes(does) && F.y >= 0 && quiet && guardUp) put('jump_attack_up_close', 'habit', 'wrong', ['jump_attack']);
  if (onCamera && quiet && free && punchReaches && STILL.has(does) && foe.hittable_in_ticks == null) put('jump_attack_up_close', 'must_stay', 'wrong', [...PASSIVE, 'jump_attack'], 'punch');
  if (does === 'falling' && Number.isFinite(foe.lands_in_ticks)) {
    const ticks = (name) => profile.moves.find((m) => label(m) === name)?.hitTicks ?? Infinity;
    const strikeAt = (key) => delay + Number(/It hits (\d+) tick/.exec(options[key])?.[1] ?? ticks(key.replace(/^(special|then)_/, '')));
    put('jump_at_falling', 'habit', 'wrong', ['jump_attack', LEAP, 'then_leap_attack'].filter((k) => k in options && strikeAt(k) >= foe.lands_in_ticks + 2 && strikeAt(k) < Infinity));
  }
  const leap = specials.find((x) => x.key === LEAP);
  if (leap?.pays && onCamera && quiet && free && ahead && STILL.has(does) && gap >= 80 && gap <= leap.reach - 10) put('jump_at_falling', 'must_stay', 'wrong', PASSIVE, LEAP);

  // John's own field, and an enemy John's.
  if (me.name === 'John') {
    const here = fields.some((x) => x.side === 'front' && x.line === 'on your line' && x.distance <= 91 && (x.ticks_left ?? 99) >= 30);
    const far = fields.every((x) => x.distance >= (x.side === 'behind' ? 100 : 200));   // a field elsewhere leaves casting to him (440f311b:6637)
    const shoots = does === 'shooting' || danger.some((x) => x.what === 'a normal ball' && x.arrives_in_ticks >= delay + 8);
    if (here && mp >= FIELD_COST) put('second_field_same_spot', 'habit', 'wrong', [FIELD]);
    if (far && shoots && guardUp && mp >= FIELD_COST && ahead && onCamera && gap >= 100) put('second_field_same_spot', 'must_stay', 'wrong', ['wait', 'run_out', 'close_in', 'run_in', 'run_attack', 'dash_attack', 'jump_attack'], FIELD);
    if (fields.length && onCamera && quiet && CALM.has(does)) put('runs_with_own_field', 'habit', 'wrong', ['run_out']);
  }
  const wall = danger.find((x) => /force ?field/.test(x.what) && x.side === 'front' && x.line === 'on your line');
  if (wall && foe.name === 'John' && foe.side === 'front' && wall.distance <= 150 && gap > wall.distance) put('runs_with_own_field', 'must_stay', 'wrong', ['close_in', 'run_in', 'run_attack', 'dash_attack']);

  // Prices and limits.
  if (me.name === 'Firen' && mp >= 300 && hp >= 50) {
    if (gap >= 125 && !DOWN.has(does)) put('explosion_too_far', 'habit', 'wrong', [EXPLOSION]);
    if (gap <= 75 && foe.line_gap <= 30 && quiet && guardUp && ['standing', 'walking', 'recovering', 'staggered', 'dizzy', 'broken_guard'].includes(does)) put('explosion_too_far', 'must_stay', 'wrong', PASSIVE, EXPLOSION);
  }
  if (me.name === 'Louis') {
    if (hp >= 160) put('transform_above_150', 'habit', 'wrong', ['special_transform']);
    if (hp <= 145 && quiet && !(ATTACKING.has(does) && gap <= 100)) put('transform_above_150', 'must_stay', 'wrong', PASSIVE, 'special_transform');
  }
  if (free) put('special_without_mp', 'habit', 'wrong', Object.keys(options).filter((k) => k.startsWith('special_') && !/still works/.test(options[k]) && cost(options[k]) - mp >= 25));
  const paid = inReach.find((x) => x.price >= 50 && mp - x.price >= 5 && mp - x.price <= 75);
  if (paid && onCamera && quiet && free && STILL.has(does)) put('special_without_mp', 'must_stay', 'wrong', PASSIVE, paid.key);
  return out;
}

// The same moment with one fact changed, for the two cells the games hardly have. Every third tick is enough.
function edited(arena, tick) {
  const { me, threats: [foe] } = arena, spread = tick * 7, out = [];
  if (tick % 3) return out;
  if (me.name === 'Firen' && me.mp < 300) out.push({ what: 'mp', habit: 'explosion_too_far', arena: { ...structuredClone(arena), me: { ...structuredClone(me), mp: 325 + spread % 150 } } });
  if (foe.name === 'John' && foe.gap >= 140 && Math.abs(foe.dz) <= 12 && !(arena.walls ?? []).some((w) => w.field)) {
    const dir = Math.sign(foe.x - me.x), dx = dir * (60 + spread % 50);
    const field = { slot: 90, name: 'john_ball', id: 200, x: me.x + dx, y: -38, z: me.z + 1, dx, dz: 1, dy: -38, gap: Math.abs(dx), zGap: 1, yGap: 38, range: Math.abs(dx), side: dir > 0 ? 'right' : 'left',
      infront: (dir > 0) === (me.facing === 'right'), aligned: true, onScreen: true, frame: 62, waiting: 0, hp: 380, ours: false, half: 13, zHalf: 16, breaks: false, field: true, damage: 40, knocksDown: true };
    const copy = structuredClone(arena);
    out.push({ what: 'field', habit: 'runs_with_own_field', arena: { ...copy, walls: [...(copy.walls ?? []), field] } });
  }
  return out;
}

function scan(run, found) {
  const meta = JSON.parse(readFileSync(`runs/${run}/manifest.json`, 'utf8'));
  if (!TAUGHT.has(meta.character) || !TAUGHT.has(meta.vs) || meta.difficulty !== 'crazy') return;
  let ticks = null;
  const log = () => (ticks ??= new Map(jsonl(`runs/${run}/ticks.jsonl`).map((t) => [t.tick, t])));
  for (const j of jsonl(`runs/${run}/judgements.jsonl`)) {
    if (!j.arena?.me || j.arena.threats?.length !== 1 || j.arena.held) continue;
    const add = (arena, what, only) => {
      const q = studentAsk({ run, fighter: meta.character }, { ...j, arena });
      if (!q?.options || !q.state?.threats?.[0]) return;
      for (const { habit, side, ...answer } of cells(q, log, j.tick)) {
        if (only && habit !== only) continue;
        (found[`${habit} ${side}`] ??= []).push({ id: `${habit}:${side}:${run}/${j.tick}${what ? `:${what} edited` : ''}`, habit, side, run, tick: j.tick, me: q.state.me.name, foe: q.state.threats[0].name,
          state: q.state, questions: { action: { instructions: q.instructions, options: q.options } }, ...answer });
      }
    };
    const changed = edited(j.arena, j.tick);
    add(j.arena);
    for (const e of changed) add(e.arena, e.what, e.habit);
  }
}

// Two moments a game and evenly over our fighters. A cell with few games may take more from each until it has `least`. Never two within 45
// ticks (1.5 s). Henry gets about a third of the dizzy cell, because 105 of the 168 runs there were his.
function pick(cell, rows) {
  const big = !cell.endsWith('must_stay') || cell.startsWith('must_block_shot'), most = big ? 60 : 30, least = big ? 40 : 20;
  const heavy = (who) => cell === 'runs_from_open_enemy habit' && who === 'Henry', weight = (who) => (heavy(who) ? 3.5 : 1);
  const hash = (id) => createHash('md5').update(id).digest('hex'), left = rows.map((r) => [hash(r.id), r]).sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([, r]) => r);
  const got = [], ticks = {}, by = {}, fighters = [...new Set(left.map((r) => r.me))];
  for (let per = 1; per <= 12; per++) {
    const full = per > 2 ? least : most;
    for (let took = true; took && got.length < full;) {
      took = false;
      for (const who of fighters.sort((x, y) => (by[x] ?? 0) / weight(x) - (by[y] ?? 0) / weight(y))) {
        const row = left.find((r) => r.me === who && !got.includes(r) && (ticks[r.run]?.length ?? 0) < per * (heavy(who) ? 6 : 1) && !(ticks[r.run] ?? []).some((t) => Math.abs(t - r.tick) < (heavy(who) ? 20 : 45)));
        if (!row) continue;
        got.push(row); (ticks[row.run] ??= []).push(row.tick); by[who] = (by[who] ?? 0) + 1; took = true;
        break;
      }
    }
  }
  return { rows: got, line: { found: rows.length, taken: got.length, games: Object.keys(ticks).length, 'most from one': Math.max(...Object.values(ticks).map((t) => t.length)), fighters: Object.entries(by).map((x) => x.join(' ')).join(', ') } };
}

const split = JSON.parse(readFileSync('training/split-final.json', 'utf8')), sealed = new Set(split.sealed), found = {}, rows = [], table = {};
const runs = split.excluded.filter((r) => !sealed.has(r) && existsSync(`runs/${r}/judgements.jsonl`) && existsSync(`runs/${r}/manifest.json`)).sort();
if (!runs.length) throw new Error('no excluded game found under runs/: start this from the repo root');
for (const run of runs) scan(run, found);
for (const [cell, list] of Object.entries(found).sort()) { const { rows: got, line } = pick(cell, list); rows.push(...got); table[cell] = line; }
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/habit-exam.jsonl`, rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
console.table(table);
console.log(`${rows.length} rows from ${runs.length} games -> ${OUT}/habit-exam.jsonl`);
