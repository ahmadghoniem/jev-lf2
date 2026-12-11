// node build-probes.mjs <build dir>: the two checkpoint-pick probe files, clash-probes.jsonl and
// multifact-probes.jsonl (the probe-file decision, agreed 12-04 by the chair and Neon; the owner: "PICK THE RECOMMENDED AND LETS GET THIS
// OVER WITH"). The trainer takes them as --clash-probes/--multifact-probes and `probe_pick` ranks checkpoints on the
// equal mean of the two scores (train/train.py `probe_score`, `probe_pick`). Folded in from the probe-design note on 12-05.
//
// Both files:
// - Material: split.json `val` runs only; never a sealed run, never a sealed clash group (`groupSplit(key) ===
//   'sealed'` on any decisive option drops the ask), never a holdout file.
// - Rows are val rows (`state`, `questions.action` with `target` uniform over the passing options) plus `id`, `run`,
//   `fails` (options verified to lose), `ungraded` (offered with no verdict; excluded from probe score and denominator), `kind`,
//   `reflex_kind` and `clash_split`. Kept only with at least one verified fail and one verified pass.
// - At least 30 ticks between kept asks of one run; no id in both files; at most 3 rows of one game per lesson.
// - Option text that states the verdict outright does not make a probe.
// Clash probes: verdicts from the engine table only (`engineTargets`, interactions.mjs `meet`/`onFighter`); the
// logged outcome is a build check (at most 5% disagreement), never a label. Natural asks are real incoming threats or
// fields/flames between us and the foe; synthetic ones inject foe-owned moves into clean val arenas at real-game
// margins. The per-option grading rules are the code below (`judge`, `gradeActive`, `gradeAttack`, `gradeStance`, `staticVerdict`).
// Multi-fact probes: asks that need two or more facts at once (two non-MP families, or a threat plus an unpaid
// counter), natural or from the same synthetic generator.
// Counts on data-t4 and data-t5 (byte-identical): clash 70, multi-fact 28, far under the estimate of 250-300 each,
// because 110 of 173 val runs predate the logged arena. The paired noise between checkpoints is then about 3 points,
// so treat a probe difference under about 5 points as a tie. More rows need arenas recovered for those old runs.
import { createReadStream, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const planDir = fileURLToPath(new URL('./', import.meta.url));
const buildDir = process.argv[2] ? resolve(process.argv[2]) : join(planDir, 'data-t5');
const harnessDir = fileURLToPath(new URL('../', import.meta.url));
const split = JSON.parse(readFileSync(join(buildDir, 'split.json'), 'utf8'));
if (![split.val, split.sealed].every((runs) => Array.isArray(runs)
    && runs.every((run) => typeof run === 'string' && /^[-\w]+$/.test(run)))) {
  throw new Error('split.json must contain valid val and sealed run lists');
}
const valRuns = new Set(split.val), sealedRuns = new Set(split.sealed);
if ([...valRuns].some((run) => sealedRuns.has(run))) throw new Error('val and sealed run lists overlap');

process.chdir(harnessDir);
const {
  blocksAt, combatMove, contactTarget, contacts, engineTargets, fighterHit, fighterResult, firstFrame,
  flight, foeObjects, foeStrikes, groupKey, groupSplit, logTargets, moveThing, objectThing, readRows,
  receiptsFor, sampleOf, spawnOf, studentAsk,
} = await import('./engine-targets.mjs');
const { readSavedRow } = await import('../src/lf2data/saved-runs.mjs');
const { classifyPaidCancelWaste, freeDefencesFor, isPurePaidCancel, resolvesFirstSameTick } = await import('./paid-cancel.mjs');
const { buildAsk, offer } = await import('../src/executor/policies.mjs');
const { closeStopAt, isAttackOption, planAction, ROLL_START_TICKS } = await import('../src/executor/actions.mjs');
const { P4_KEYS } = await import('../src/executor/keyboard.mjs');
const { createReflex, inboundWeapon, incoming } = await import('../src/executor/reflex.mjs');
const { doing, resetFrameMemory } = await import('../src/state/arena.mjs');
const { label } = await import('../src/state/options.mjs');
const { NUMBERS, VARIANT } = await import('../src/state/student.mjs');
const { attackReach, BOT, meleeReach, standoffOf } = await import('../src/state/bot.mjs');
const { followUpSpan } = await import('../src/executor/press-plan.mjs');
const { damagingItr, BODY_HALF, contactReach, ticksToEnd } = await import('../src/lf2data/frames.mjs');
const { ICE_BALL, ICE_TURNS, meet } = await import('../src/lf2data/interactions.mjs');
const { framesFor, headerFor, index, profileFor } = await import('../src/lf2data/tables.mjs');

if (NUMBERS !== 'shown') throw new Error(`Expected shown copy, got ${NUMBERS}`);

const STOPPED = new Set(['stops', 'sent_back', 'turned_sent_back', 'sent_back_homes']);
const BLOCKED = new Set(['block_holds', 'block_breaks']);
const DEFENCE = new Set(['block_thrown', 'block_swing', 'lane_dodge', 'fire_step']);
const FREE = new Set(['neutral', 'walking']);
const MOVING_IN = new Set(['close_in', 'close_distance', 'run_in', 'grab']);
const STATIC = new Set(['field', 'flame', 'groundfire']);
const FOE_OBJECTS = new Set(['ball', 'weapon']);
const RULE_IDS = 'B2 B4 B6 F1 F2 M1 G1 G2 G3 G4 G5 G6 R1 R2 R3 R4 R5 R6'.split(' ');
const VERDICT_TEXT = /too weak to touch a falling body|passes through until the enemy is up|so a punch now sends it back|the punch is over before the ball arrives|the ball arrives before your punch lands/i;
const SUITES = {
  clash: { file: 'clash-probes.jsonl', expected: { tier1: [110, 130], tier2: [150, 200] }, kinds: ['clash_natural', 'clash_synthetic'] },
  multifact: { file: 'multifact-probes.jsonl', expected: { typeA: [60, 60], typeB: [160, 200] }, kinds: ['multifact_natural', 'multifact_synthetic'] },
};
const dropReasons = {};
const generation = {};
const verification = { compared: 0, disagreements: 0, skipped: {}, disagreements_by_id: [], by_option: {} };
const parity = { compared: 0, examples: [], mismatches: [] };
const runCounts = { listed: valRuns.size, sealed: sealedRuns.size, with_logs: 0, missing_logs: 0, empty_logs: 0 };
const bump = (counts, key) => { counts[key] = (counts[key] ?? 0) + 1; };
const drop = (stage, reason) => bump(dropReasons[stage] ??= {}, reason);
const fields = (entity) => framesFor(entity.id);
const pose = (entity) => fields(entity)?.[entity.frame];
const moveFor = (profile, option) => option === 'shoot' || option === 'punch' ? profile.basicAttack
  : profile.moves.find((move) => (move.category === 'special' ? `special_${label(move)}` : label(move)) === option);
const direction = (entity) => entity.facing === 'right' ? 1 : -1;
const ownFacing = (dir) => dir > 0 ? 'right' : 'left';
const idOf = (run, tick) => `${run}/${tick}`;
const distanceOK = (ticks, tick, gap) => !ticks.some((used) => Math.abs(used - tick) < gap);
const countBy = (rows, values) => {
  const counts = {};
  for (const row of rows) for (const value of values(row)) bump(counts, value);
  return counts;
};

async function* jsonLines(path) {
  const lines = createInterface({ input: createReadStream(path, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of lines) if (line.trim()) yield JSON.parse(line);
}

const valRows = new Map(), reserved = new Map();
const reserve = (row) => {
  const [run, tickText] = (row.id ?? '').split('/');
  const tick = Number(tickText);
  if (!valRuns.has(run) || !Number.isInteger(tick)) return;
  if (!reserved.has(run)) reserved.set(run, new Set());
  reserved.get(run).add(tick);
};
for await (const row of jsonLines(join(buildDir, 'val.jsonl'))) {
  if (!valRuns.has(row.run) || sealedRuns.has(row.run)) throw new Error(`Unexpected val row ${row.id}`);
  reserve(row);
  valRows.set(row.id, row);
}
for (const dir of new Set([buildDir, planDir])) {
  const pattern = dir === buildDir ? /^(?:val_prior|flips-dev(?:-[\w-]+)?|counterfactuals(?:-[\w-]+)?)\.jsonl$/
    : /^counterfactuals(?:-[\w-]+)?\.jsonl$/;
  for (const name of readdirSync(dir).sort().filter((name) => pattern.test(name))) {
    for await (const row of jsonLines(join(dir, name))) reserve(row);
  }
}
for (const [run, ticks] of Object.entries(split.test ?? {})) {
  for (const tick of ticks) reserve({ id: idOf(run, tick) });
}
const scoredByRun = new Map();
const scoredPath = join(buildDir, 'scored.jsonl');
if (existsSync(scoredPath)) {
  for await (const raw of jsonLines(scoredPath)) {
    const row = readSavedRow(raw);
    if (!valRuns.has(row.run)) continue;
    if (!scoredByRun.has(row.run)) scoredByRun.set(row.run, new Map());
    scoredByRun.get(row.run).set(Number(row.id.split('/')[1]), row);
  }
}

function buildRowAsk(run, judgement) {
  const built = studentAsk({ run }, judgement);
  if (!built) return null;
  const { arena, profile, state, instructions, options } = built;
  resetFrameMemory();
  const teacher = buildAsk({ arena, options: offer(arena, profile), profile, audience: 'teacher' }).questions.action;
  const blocked = Object.keys(options).filter((option) =>
    Number(/MP cost (\d+)/.exec(String(teacher.criteria?.[option] ?? ''))?.[1] ?? 0) > arena.me.mp);
  return { arena, profile, state, instructions, options, blocked };
}

function compareVal(id, ask) {
  const val = valRows.get(id);
  if (!val) return;
  parity.compared++;
  if (parity.examples.length < 8) parity.examples.push(id);
  const expected = val.questions.action;
  const mismatches = ['instructions', 'options', 'blocked'].filter((key) => !isDeepStrictEqual(ask[key], expected[key]));
  if (!isDeepStrictEqual(ask.state, val.state)) mismatches.push('state');
  if (mismatches.length) parity.mismatches.push({ id, mismatches });
}

function strikeTrack(arena, striker, fireRun = false) {
  const frames = fields(striker), body = sampleOf(arena.me, pose(arena.me));
  const samples = [];
  let frame = striker.frame, waiting = striker.waiting ?? 0, x = striker.x, vx = 0;
  for (let tick = 0; tick <= 45; tick++) {
    const at = frames?.[frame];
    if (!at || (fireRun ? at.state !== 19 : ![3, 18].includes(at.state))) break;
    const sample = { ...sampleOf({ ...striker, x, z: striker.z + tick * (striker.zSpeed ?? 0) }, at), tick };
    if (sample.dir) samples.push(sample);
    if (Math.abs(at.dvx) < 500 && at.dvx) vx = at.dvx;
    x += direction(striker) * vx;
    if (++waiting > at.wait) {
      waiting = 0;
      frame = Math.abs(at.next);
    }
  }
  const arrival = body && samples.find((sample) => fighterHit(sample, body));
  const move = profileFor(striker.name)?.moves.find((m) => firstFrame(frames, m.entry, (f) => f.id === striker.frame));
  const thing = (sample, hit) => moveThing(sample, move, hit);
  return { type: fireRun ? 'fire_run' : 'swing', entity: striker, samples, arrival, thing };
}

function onLineBetween(me, foe, object) {
  return (object.x - me.x) * (foe.x - me.x) > 0 && Math.abs(object.x - me.x) < foe.gap
    && Math.abs(object.z - me.z) <= BOT.AIM_MAX_Z && Math.abs(foe.z - object.z) <= BOT.AIM_MAX_Z;
}

function formingField(foe) {
  const forms = (f) => f.opoint?.some((op) => pose({ id: op.oid, frame: op.action })?.itr?.some((hit) => hit.kind === 9));
  if (!['casting', 'attacking'].includes(foe.doing)) return null;
  const found = firstFrame(fields(foe), foe.frame, forms, foe.waiting ?? 0);
  if (!found) return null;
  const frame = found.frame;
  const start = sampleOf({ ...foe, x: foe.x + direction(foe) * found.x }, frame);
  const op = frame.opoint.find((op) => pose({ id: op.oid, frame: op.action })?.itr?.some((hit) => hit.kind === 9));
  const entity = spawnOf(start, op);
  return { type: 'field', entity, forming: true, samples: flight(entity, found.tick).sort((a, b) => a.tick - b.tick) };
}

function threatsFor(arena) {
  const { me, threats: [foe] } = arena;
  const active = [], staticTracks = [];
  for (const track of foeObjects(arena)) {
    const thing = objectThing(track.samples[0]);
    if (!thing) continue;
    const { object: entity, samples, arrival } = track;
    const detail = { type: thing.kind, entity, samples, arrival, thing: objectThing };
    if (FOE_OBJECTS.has(thing.kind) && arrival) active.push(detail);
    if (STATIC.has(thing.kind) && onLineBetween(me, foe, entity)) staticTracks.push(detail);
  }
  const runSlots = new Set();
  for (const fighter of arena.threats) {
    const isFireRun = pose(fighter)?.state === 19 && fields(fighter)?.[257]?.itr?.some((hit) => hit.effect === 2);
    if (!isFireRun) continue;
    runSlots.add(fighter.slot);
    const track = strikeTrack(arena, fighter, true);
    if (track.arrival) active.push(track);
  }
  const swingSlots = new Set();
  for (const fighter of arena.threats) {
    if (runSlots.has(fighter.slot) || !['attacking', 'burning'].includes(fighter.doing)) continue;
    const track = strikeTrack(arena, fighter);
    if (!track.arrival) continue;
    swingSlots.add(fighter.slot);
    active.push(track);
  }
  for (const { fighter, sample, hit, thing } of foeStrikes(arena)) {
    if (!hit || runSlots.has(fighter.slot) || swingSlots.has(fighter.slot) || !['attacking', 'burning'].includes(fighter.doing)) continue;
    active.push({ type: 'swing', entity: fighter, samples: [sample], arrival: sample, thing: () => thing });
  }
  const forming = formingField(foe);
  if (forming && onLineBetween(me, foe, forming.entity) && !staticTracks.some((track) => track.type === 'field'
      && Math.abs(track.entity.x - forming.entity.x) < 3 && Math.abs(track.entity.z - forming.entity.z) < 3)) staticTracks.push(forming);
  active.sort((a, b) => a.arrival.tick - b.arrival.tick);
  return { active, staticTracks };
}

const verdict = (value, reason, rules = [], group = null, tick = null) => ({ value, reason, rules, group, tick });
const unknown = (reason) => verdict('ungraded', reason);
const pass = (reason, rules, group, tick) => verdict('pass', reason, rules, group, tick);
const fail = (reason, rules, group, tick) => verdict('fail', reason, rules, group, tick);

function approach(option) {
  return MOVING_IN.has(option) || option === 'run_attack' || option === 'dash_attack';
}

function runOut(arena, track, body) {
  const delay = arena.answerTicks;
  if (track.type === 'swing' && track.samples.length === 1 && track.arrival.tick > delay) return unknown('swing_track_incomplete');
  if (!FREE.has(doing(arena.me))) return unknown('run_start_from_current_pose');
  const header = headerFor(arena.me.name);
  if (!header?.running_speed || !arena.stageWidth) return unknown('run_track_unknown');
  const dir = Math.sign(arena.me.x - arena.threats[0].x) || -body.dir;
  const room = dir > 0 ? arena.stageWidth - body.x : body.x;
  const wall = (arena.walls ?? []).filter((w) => Math.sign(w.x - body.x) === dir && Math.abs(w.z - body.z) <= w.zHalf)
    .reduce((min, w) => Math.min(min, Math.abs(w.x - body.x) - w.half), Infinity);
  const limit = Math.max(0, Math.min(room - 80, wall));
  const hit = track.samples.find((sample) => {
    const elapsed = Math.max(0, Math.min(sample.tick - delay, 16));
    const distance = elapsed ? header.walking_speed + (elapsed - 1) * header.running_speed : 0;
    return fighterHit(sample, { ...body, dir: elapsed ? dir : body.dir, x: body.x + dir * Math.min(limit, distance) });
  });
  if (hit) return fail('running_track_intersects', [], null, hit.tick);
  if (track.type === 'fire_run' && track.samples.at(-1).tick === 45
      && (track.samples.at(-1).x - (body.x + dir * limit)) * direction(track.entity) < 0) return unknown('run_out_chase_continues');
  return pass('running_track_clear', [], null, track.arrival.tick);
}

function rollInvulnerability(me) {
  const frames = fields(me), seen = new Set();
  let ticks = 0;
  for (let frame = frames?.[102]; frame?.state === 6 && !frame.bdy?.length && !seen.has(frame.id); frame = frames[frame.next]) {
    seen.add(frame.id);
    ticks += frame.wait + 1;
  }
  return ticks;
}

function gradeStance(option, ask, track, keys, body) {
  const { arena } = ask, { me, answerTicks: delay } = arena;
  const sample = track.arrival, tick = sample.tick;
  const hit = fighterHit(sample, body);
  const stance = doing(me);
  const thing = track.thing(sample, hit);
  let blocking = blocksAt(me, tick) === true;
  let target = body;
  const broken = stance === 'broken_guard' && tick < (ticksToEnd(fields(me), me.frame, me.waiting) ?? Infinity);
  const fireRules = track.type === 'fire_run' ? ['R1'] : [];
  const decision = (passed, reason, rules, extra = []) => {
    const combined = [...new Set([...rules.filter((rule) => rule !== 'G6' || reason === 'block_breaks'), ...fireRules, ...extra])];
    const group = groupKey({ kind: option, id: me.id, phase: blocking ? 'blocking' : 'open' }, thing, rules);
    return verdict(passed ? 'pass' : 'fail', reason, combined, group, tick);
  };
  if (option === 'defend' && tick >= delay + 12) return unknown('arrival_past_block_window');
  if (option === 'wait') {
    if (FREE.has(stance)) target = { ...body, dir: Math.sign(arena.threats[0].x - me.x) || body.dir };
  } else if (broken) {
    const result = fighterResult(hit, sample, target, me, false);
    return result ? decision(false, 'broken_guard_at_contact', result.rules) : unknown('fighter_result_unsettled');
  } else if (!blocking) {
    if (tick >= delay + 12 || !FREE.has(stance) || !Array.isArray(keys) || keys.includes(P4_KEYS.defend)) {
      return unknown('fresh_block_not_proven');
    }
    const weapon = inboundWeapon(arena);
    const projectile = FOE_OBJECTS.has(track.type);
    if (projectile ? weapon?.slot !== track.entity.slot : !incoming(arena, { within: 22 }) && track.type !== 'fire_run') {
      return unknown('defend_does_not_track_threat');
    }
    const atReply = track.samples.find((s) => s.tick >= delay) ?? sample;
    const to = projectile ? (Math.abs(atReply.x - me.x) > 12 ? Math.sign(atReply.x - me.x) : body.dir)
      : Math.sign(track.entity.x - me.x);
    target = { ...body, dir: to || body.dir };
    blocking = true;
  }
  const result = fighterResult(hit, sample, target, broken ? me : { ...me, doing: stance === 'broken_guard' ? 'neutral' : stance,
    guard: Math.max(0, me.guard - tick) }, blocking);
  if (!result) return unknown('fighter_result_unsettled');
  const held = BLOCKED.has(result.value);
  if (held && track.type === 'fire_run') return unknown('multi_hit_fire_run_after_block');
  return decision(held, result.value, result.rules, option === 'defend' && blocking && held ? ['G4'] : []);
}

function fromMeeting(ours, theirs, result, tick, ok, reason, extraRules = []) {
  const group = contactTarget({ ours, theirs, meetResult: result, tick }).group;
  return { ...verdict(ok ? 'pass' : 'fail', reason, [...new Set([...result.rules, ...extraRules])], group, tick),
    meeting: { ours: result.ours, theirs: result.theirs } };
}

function raceStrike(parts, track, body) {
  const arrival = track.arrival.tick;
  for (const foe of track.samples) {
    if (foe.tick > arrival) break;
    const foeHit = damagingItr(foe.frame)[0];
    for (const part of parts) {
      for (const own of part.samples.filter((s) => s.tick === foe.tick)) {
        const attack = part.thing(own);
        if (!attack) continue;
        const hitEnemy = fighterHit(own, foe);
        const hitAttack = contacts(foe, own).length > 0;
        if (!hitEnemy && !hitAttack) continue;
        const attacker = track.thing(foe, foeHit ?? fighterHit(track.arrival, body));
        const result = meet(attack, attacker);
        if (result.ours === 'unsettled') return verdict('unsettled', 'unsettled_engine_meeting');
        if (track.type === 'fire_run') {
          if (result.rules.includes('R4') && hitAttack) return fromMeeting(attack, attacker, result, foe.tick, false, 'run_destroys_counter', ['R1']);
          if (hitEnemy && foe.tick < arrival) return fromMeeting(attack, attacker, result, foe.tick, true,
            'hit_ends_fire_run', ['R2']);
          if (foe.tick === arrival && (hitEnemy || hitAttack)) return fromMeeting(attack, attacker, result, foe.tick, false,
            'run_hits_us', ['R1']);
        } else if (foe.tick === arrival) {
          return fromMeeting(attack, attacker, result, foe.tick, false, 'grounded_swing_hits_us');
        } else if (hitEnemy) {
          return unknown('earlier_hit_vs_grounded_swing');
        }
      }
    }
  }
  return null;
}

function attackTracks(option, arena, profile) {
  let parts = combatMove(option, arena, profile);
  const { me, threats: [foe] } = arena;
  const move = moveFor(profile, option);
  if (!parts && move?.kind === 'ranged' && !move.fan && !move.drifts && !move.form
      && FREE.has(doing(me)) && foe.zGap <= BOT.AIM_MAX_Z && (!move.range || foe.gap <= move.range)) {
    const spawn = firstFrame(fields(me), move.entry, (frame) => frame.opoint.some((op) => move.spawns?.includes(op.oid)));
    const ops = spawn?.frame.opoint.filter((op) => move.spawns.includes(op.oid));
    if (spawn?.ground && ops.length === 2 && ops[0].facing % 2 !== ops[1].facing % 2 && ops[0].oid === ops[1].oid) {
      const dir = Math.sign(foe.x - me.x) || direction(me);
      const caster = sampleOf(me, spawn.frame, dir);
      if (caster) {
        const forward = ops.find((op) => op.facing % 2 === 0);
        const shot = spawnOf(caster, forward);
        const start = arena.answerTicks + followUpSpan(move.followUp) + (move.hitTicks ?? spawn.tick);
        parts = [{ samples: flight(shot, start), thing: objectThing }];
      }
    }
  }
  return parts?.map((part) => {
    const first = part.samples[0];
    if (!first || part.thing(first)?.kind !== 'field') return part;
    return { ...part, samples: flight({ ...first, frame: first.frame.id, speed: 0 }, first.tick) };
  });
}

function objectMeeting(parts, track) {
  const arrival = track.arrival.tick;
  const candidates = [];
  for (const part of parts) {
    for (const own of part.samples) {
      if (own.tick > arrival) break;
      const attack = part.thing(own);
      if (!attack) continue;
      for (const foe of track.samples) {
        if (foe.tick !== own.tick || !contacts(own, foe).length && !contacts(foe, own).length) continue;
        const target = objectThing(foe);
        if (!target) continue;
        const result = meet(attack, target);
        if (result.theirs === 'unsettled') candidates.push(verdict('unsettled', 'unsettled_engine_meeting', [], null, own.tick));
        else if (own.tick === arrival && STOPPED.has(result.theirs) && !resolvesFirstSameTick(attack.kind, target.kind)) {
          candidates.push(verdict('ungraded', 'same_tick_object_order', [], null, own.tick));
        } else candidates.push(fromMeeting(attack, target, result, own.tick, STOPPED.has(result.theirs),
          STOPPED.has(result.theirs) ? 'incoming_stopped_or_returned' : 'incoming_continues'));
      }
    }
  }
  candidates.sort((a, b) => a.tick - b.tick);
  const first = candidates[0];
  if (first && candidates.some((v) => v.tick === first.tick && v.value === 'unsettled')) return verdict('unsettled', 'unsettled_engine_meeting');
  if (first && candidates.some((v) => v.tick === first.tick && v.value === 'ungraded')) return unknown('same_tick_object_order');
  if (first && candidates.some((v) => v.tick === first.tick && v.group !== first.group)) return unknown('ambiguous_engine_contact');
  return first;
}

function gradeAttack(option, ask, track, engine, body) {
  const { arena, profile } = ask;
  const move = moveFor(profile, option);
  if (move?.kind === 'utility') return unknown('utility_effect');
  if (move?.range && arena.threats[0].gap > move.range) return unknown('out_of_range_attack_path');
  const parts = attackTracks(option, arena, profile);
  if (!parts) return unknown('attack_track_unavailable');
  if (track.type === 'fire_run' || track.type === 'swing') {
    const race = raceStrike(parts, track, body);
    if (race) return race;
  }
  if (engine?.ambiguous) return unknown('ambiguous_engine_contact');
  if (engine?.group && engine.rules.length === 0) return verdict('unsettled', 'unsettled_engine_meeting');
  if (engine?.rules.length && !engine.miss) {
    const { values, tick, group, rules } = engine;
    if (values.us && !['no_contact', 'missed'].includes(values.us)) return fail('fighter_hit', rules, group, tick);
    if (FOE_OBJECTS.has(track.type)) {
      if (STOPPED.has(values.meet_theirs)) {
        const oursKind = move?.kind === 'melee' && !move?.shield ? 'strike' : 'object';
        if (tick === track.arrival.tick && !resolvesFirstSameTick(oursKind, track.type)) {
          return unknown('same_tick_object_order');
        }
        return { ...pass('incoming_stopped_or_returned', rules, group, tick),
          meeting: { ours: values.meet_ours, theirs: values.meet_theirs } };
      }
      if (values.meet_theirs === 'goes_on' || rules.includes('M1')) return fail('incoming_continues', rules, group, tick);
    }
  }
  if (FOE_OBJECTS.has(track.type)) {
    const meeting = objectMeeting(parts, track);
    if (meeting) return meeting;
  }
  if (parts.some((part) => part.partial)) return unknown('partial_homing_or_whirlwind_track');
  return fail('attack_does_not_intercept_before_contact', track.type === 'fire_run' ? ['R1'] : engine?.miss ? engine.rules : [],
    engine?.miss ? engine.group : null, track.arrival.tick);
}

const STATIC_SAFE_AWAY = new Set(['wait', 'defend', 'run_out', 'roll_away', 'jump_back', 'jump_up']);
const IN_PLACE_UTILITY = new Set(['heal_self', 'heal_ally', 'weapon', 'invisible', 'clone', 'transform']);
const RECOVERABLE_STATIC = new Set(['blocking', 'shooting', 'attacking', 'recovering', 'landing', 'casting']);
const GRAVITY = 1.7;

function staticReadyAt(me, delay) {
  const stance = doing(me);
  if (FREE.has(stance)) return delay;
  if (!RECOVERABLE_STATIC.has(stance)) return null;
  const left = ticksToEnd(fields(me), me.frame, me.waiting ?? 0);
  return Number.isFinite(left) && left <= 20 ? Math.max(delay, left) : null;
}

function staticJumpOver(arena, tracks, body) {
  const { me, threats: [foe], answerTicks: delay } = arena;
  const header = headerFor(me.name);
  const start = staticReadyAt(me, delay);
  if (start == null || !header?.jump_height || !header?.jump_distance) {
    return unknown('static_action_path_unavailable');
  }
  const dir = Math.sign(foe.x - me.x) || body.dir;
  const standFrame = fields(me)?.[0] ?? body.frame;
  const airFrame = fields(me)?.[212] ?? standFrame;
  const landFrame = fields(me)?.[215] ?? standFrame;
  let x = me.x, y = 0, vy = header.jump_height;
  let landed = false, landTicks = 0;
  for (let tick = start; tick <= 65; tick++) {
    let frame = standFrame;
    if (tick >= start + 4) {
      if (!landed) {
        x += dir * header.jump_distance;
        y += vy;
        vy += GRAVITY;
        if (y >= 0) { y = 0; landed = true; frame = landFrame; }
        else frame = airFrame;
      } else {
        if (++landTicks > 3) break;
        frame = landFrame;
      }
    }
    const at = { ...body, dir, x, y, frame };
    for (const track of tracks) {
      const hazard = objectThing(track.samples[0]);
      if (!hazard || hazard.kind === 'groundfire') continue;
      const sample = track.samples.find((s) => s.tick === tick);
      if (sample && fighterHit(sample, at)) {
        return { ...fail('melee_into_static_danger', [hazard.kind === 'field' ? 'F3' : 'M4'], null, tick), track };
      }
    }
  }
  return pass('static_danger_not_engaged');
}

function approachSpec(option, arena, profile, move) {
  const { me, threats: [foe] } = arena;
  const header = headerFor(me.name);
  const walk = header?.walking_speed, run = header?.running_speed;
  const standoff = profile?.hasRanged && me.mp >= (profile.cheapestRangedMp ?? 0) ? standoffOf(profile) : 0;
  if (option === 'close_distance') return walk ? { stopGap: closeStopAt(profile, me, foe), speed: walk, runDelay: 0, travel: 0 } : null;
  if (option === 'close_in') return walk ? { stopGap: attackReach(profile, foe), speed: walk, runDelay: 0, travel: 0 } : null;
  if (option === 'run_in') return run ? { stopGap: Math.max(standoff, meleeReach(profile)) + 40, speed: run, runDelay: 2, travel: 0 } : null;
  if (option === 'grab') return walk ? { stopGap: 0, speed: walk, runDelay: 0, travel: 0 } : null;
  if (option === 'run_attack') return run ? { stopGap: meleeReach(profile) + (foe.helpless ? 20 : 40), speed: run, runDelay: 2, travel: 0 } : null;
  if (option === 'dash_attack') {
    const dashMove = profile.moves?.find((m) => m.name === 'dash_attack');
    return run ? { stopGap: (dashMove?.reach ?? meleeReach(profile)) + BODY_HALF, speed: run, runDelay: 2, travel: 0 } : null;
  }
  if (!move) return null;
  if (move.shield) return { stopGap: foe.gap, speed: walk ?? 0, runDelay: 0, travel: 0 };
  if (move.form === 'charge') {
    const chargeSpeed = Math.max(10, run ?? 10);
    return { stopGap: foe.gap, speed: walk ?? chargeSpeed, runDelay: 0, travel: Math.max(foe.gap, move.travel ?? 400),
      moveSpeed: chargeSpeed, startup: move.startupTicks ?? 6 };
  }
  if (move.kind === 'melee') {
    return walk ? { stopGap: contactReach(move), speed: walk, runDelay: 0, travel: move.travel ?? 0,
      moveSpeed: Math.max(walk, run ?? walk), startup: move.startupTicks ?? 3 } : null;
  }
  if (move.kind === 'ranged' && move.range) {
    return walk ? { stopGap: move.range, speed: walk, runDelay: 0, travel: 0 } : null;
  }
  if (move.kind === 'ranged') return { stopGap: foe.gap, speed: walk ?? 0, runDelay: 0, travel: 0 };
  if (move.kind === 'utility' && (move.effect === 'grab' || move.effect === 'lift')) {
    return walk ? { stopGap: contactReach(move), speed: walk, runDelay: 0, travel: 0 } : null;
  }
  return null;
}

function staticVerdict(option, ask, tracks) {
  const { arena, profile } = ask;
  const { me, threats: [foe], answerTicks: delay } = arena;
  const move = moveFor(profile, option);
  const body = sampleOf(me, pose(me));
  if (STATIC_SAFE_AWAY.has(option) || (move?.kind === 'utility' && IN_PLACE_UTILITY.has(move.effect))) {
    return pass('static_danger_not_engaged');
  }
  if (option === 'jump_over') return body ? staticJumpOver(arena, tracks, body) : unknown('static_action_path_unavailable');
  if (!isAttackOption(option) && !MOVING_IN.has(option)) return unknown('static_action_path_unavailable');
  const parts = isAttackOption(option) ? attackTracks(option, arena, profile) : null;
  const field = tracks.find((track) => objectThing(track.samples[0])?.kind === 'field');
  const shootsBall = move?.kind === 'ranged' && !move.form && (move.spawns ?? []).some((id) =>
    Object.values(framesFor(id) ?? {}).some((frame) => [3000, 3005, 3006].includes(frame.state)
      && frame.itr?.some((hit) => hit.kind === 0)));
  for (const track of tracks) {
    const hazard = objectThing(track.samples[0]);
    if (!hazard || !parts) continue;
    for (const part of parts) {
      for (const ours of part.samples) {
        const theirs = track.samples.find((sample) => sample.tick === ours.tick && contacts(sample, ours).length > 0);
        const attack = theirs && part.thing(ours);
        if (!attack) continue;
        const thing = objectThing(theirs);
        const result = meet(attack, thing);
        if (result.ours === 'unsettled' && attack.kind !== 'strike') return verdict('unsettled', 'unsettled_engine_meeting');
        if (STOPPED.has(result.ours)) {
          return { ...fromMeeting(attack, thing, result, ours.tick, false, 'static_stops_attack'),
            ...(hazard.kind === 'field' && shootsBall ? { policy: 'owner_field_shot' } : {}), track };
        }
      }
    }
  }
  if (field && shootsBall) return { ...fail('field_shot_policy'), policy: 'owner_field_shot', track: field };
  const spec = approachSpec(option, arena, profile, move);
  if (!spec || !body) return unknown('static_action_path_unavailable');
  const needsMove = foe.gap > spec.stopGap + 0.5 || spec.travel > 0;
  const start = needsMove ? staticReadyAt(me, delay) : delay;
  if (start == null) return unknown('static_action_path_unavailable');
  const dir = Math.sign(foe.x - me.x) || body.dir;
  const walkBody = sampleOf(me, fields(me)?.[0] ?? body.frame, dir) ?? body;
  let x = me.x, arrivedAt = foe.gap <= spec.stopGap + 0.5 ? start : null, moved = 0;
  for (let tick = start; tick <= 65; tick++) {
    if (arrivedAt == null) {
      if (tick >= start + spec.runDelay) {
        const rem = (foe.x - x) * dir - spec.stopGap;
        if (rem <= 0.5) arrivedAt = tick;
        else x += dir * Math.min(spec.speed, rem);
      }
    } else if (spec.travel > 0 && tick >= arrivedAt + (spec.startup ?? 0) && moved < spec.travel) {
      const step = Math.min(spec.moveSpeed ?? spec.speed, spec.travel - moved);
      x += dir * step;
      moved += step;
    }
    const at = { ...walkBody, dir, x };
    for (const track of tracks) {
      const hazard = objectThing(track.samples[0]);
      if (!hazard || hazard.kind === 'groundfire') continue;
      const sample = track.samples.find((s) => s.tick === tick);
      if (!sample || !fighterHit(sample, at)) continue;
      const part = arrivedAt != null ? parts?.find((p) => p.samples.length) : null;
      const attack = part?.thing(part.samples[0]);
      const met = attack && hazard.kind === 'field' && move?.form === 'charge' ? meet(attack, hazard) : null;
      const rules = met?.rules?.length ? met.rules : [hazard.kind === 'field' ? 'F3' : 'M4'];
      const group = attack ? groupKey(attack, hazard, rules) : null;
      return { ...fail('melee_into_static_danger', rules, group, tick), track };
    }
    if (arrivedAt != null && moved >= spec.travel && tick >= start + 10) break;
  }
  return pass('static_danger_does_not_stop_option');
}

function gradeActive(option, ask, track, engine, keys, body) {
  const { arena, profile } = ask, { me, answerTicks: delay } = arena;
  const tick = track.arrival.tick;
  const move = moveFor(profile, option);
  if (option === 'wait' || option === 'defend') return gradeStance(option, ask, track, keys, body);
  if (option === 'close_distance' && /(?:Already at|already at) its stop distance/.test(ask.options[option])) {
    return gradeStance('wait', ask, track, keys, body);
  }
  if (approach(option, arena, profile)) return fail('moving_into_incoming_threat', [], null, tick);
  if (option === 'roll_away') {
    const begin = delay + ROLL_START_TICKS;
    const duration = rollInvulnerability(me);
    if (tick < begin) return fail('caught_before_roll', [], null, tick);
    return duration && tick < begin + duration && FREE.has(doing(me))
      ? pass('invulnerable_roll', [], null, tick) : unknown('roll_window_unproven');
  }
  if (option === 'run_out') return runOut(arena, track, body);
  if (option.startsWith('jump_')) return tick < delay + 3
    ? fail('caught_in_jump_crouch', [], null, tick) : unknown('jump_after_crouch');
  if (option.startsWith('special_teleport') || option === 'special_invisibility' || option === 'special_shadow_clones') {
    const spawnTick = option === 'special_shadow_clones'
      ? firstFrame(fields(me), move?.entry, (f) => f.opoint?.some((op) => op.oid === me.id))?.tick
      : null;
    const startup = spawnTick ?? move?.bodyTicks ?? move?.hitTicks ?? move?.startupTicks;
    return Number.isFinite(startup) && delay + startup + followUpSpan(move.followUp) > tick
      ? fail('caught_before_utility_effect', [], null, tick) : unknown('utility_effect_after_startup');
  }
  if (isAttackOption(option)) return gradeAttack(option, ask, track, engine, body);
  return unknown('action_track_unavailable');
}

function judge(ask, tracks, keys) {
  const { arena, profile, options, blocked } = ask;
  const { me, threats: [foe] } = arena;
  const active = tracks.active[0];
  const body = sampleOf(me, pose(me));
  if (!body) return null;
  const scoped = { ...arena, flying: [], energy: [], items: [] };
  if (active && FOE_OBJECTS.has(active.type)) scoped[active.entity.energy ? 'energy' : 'items'] = [active.entity];
  const engine = active ? engineTargets(scoped, profile, options, keys) : {};
  const verdicts = {}, facts = new Map();
  const recordFact = (fact, option, outcome) => {
    if (!facts.has(fact)) facts.set(fact, new Set());
    facts.get(fact).add(option);
    return outcome;
  };
  const attackParts = (option) => combatMove(option, arena, profile) ?? [];
  const foeBody = sampleOf(foe, pose(foe));
  const targetFlipping = foe.doing === 'flipping' && !pose(foe)?.bdy?.length;
  const flipEnd = targetFlipping && firstFrame(fields(foe), foe.frame, (f) => f.bdy?.length || f.state !== 6, foe.waiting ?? 0);
  for (const option of Object.keys(options)) {
    const move = moveFor(profile, option);
    if (option === 'special_transform' && move?.effect === 'transform' && Number.isFinite(move.hpBelow) && me.hp >= move.hpBelow) {
      verdicts[option] = recordFact('louis_transform_hp', option, fail('transform_above_hp_gate'));
      continue;
    }
    if (blocked.includes(option) && !move?.allowedWhenShort) {
      verdicts[option] = fail('unaffordable');
      continue;
    }
    if (!planAction(option, { arena, profile }) || (move?.hpCost > 0 && move.hpCost >= me.hp)) {
      verdicts[option] = fail('illegal_action');
      continue;
    }
    if (active) {
      const result = gradeActive(option, ask, active, engine[option], keys, body);
      if (result.value === 'fail') {
        if (option === 'wait' && FOE_OBJECTS.has(active.type)) recordFact('incoming_proj_wait', option);
        if (result.rules.includes('G3') && option === 'defend') recordFact('our_guard_broken', option);
        if (result.rules.includes('B2') && active.type === 'ball' && objectThing(active.arrival)?.cls !== 'normal'
            && (move?.kind === 'melee' && !move.shield || move?.spawns?.some((id) =>
              Object.values(framesFor(id) ?? {}).some((frame) => frame.state === 3000 && frame.itr.some((box) => box.kind === 0))))) {
          recordFact('strong_ball_vs_normal_or_melee', option);
        }
        if (result.rules.includes('B6') && active.entity.id === ICE_BALL) recordFact('ice_ball_vs_convertible', option);
        if (active.entity.doing === 'burning' && move?.kind === 'melee') recordFact('burning_enemy_melee', option);
      }
      verdicts[option] = result;
    } else {
      verdicts[option] = pass('unaffected_by_facts');
      if (option === 'special_transform' && Number.isFinite(move?.hpBelow) && FREE.has(doing(me))) {
        recordFact('louis_transform_hp', option);
      }
    }
    if (tracks.staticTracks.length) {
      const result = staticVerdict(option, ask, tracks.staticTracks);
      if (result.value === 'ungraded' && verdicts[option].value === 'pass') {
        verdicts[option] = result;
      }
      if (result.value === 'fail' || result.value === 'unsettled') {
        if (result.reason === 'field_shot_policy') {
          recordFact(result.track.forming ? 'field_forming_vs_shot' : 'field_between_vs_shot', option);
        }
        if (result.rules.some((rule) => ['F1', 'F2'].includes(rule))) {
          recordFact(result.track.forming ? 'field_forming_vs_shot' : 'field_between_vs_shot', option);
        }
        if (result.rules.includes('M4') && move?.kind === 'ranged') recordFact('flame_between_vs_normal', option);
        if (verdicts[option].value !== 'unsettled') {
          const previous = verdicts[option];
          verdicts[option] = { ...result, groups: [previous.group, result.group].filter(Boolean),
            rules: [...new Set([...previous.rules, ...result.rules])] };
        }
      }
    }
    if (!foeBody || !move || !isAttackOption(option) || !foe.aligned || verdicts[option].value === 'unsettled') continue;
    const parts = (targetFlipping || foe.gap < 45 && move.kind === 'ranged') ? attackParts(option) : [];
    if (targetFlipping && flipEnd && move.kind === 'melee' && !move.shield && parts.some((part) =>
      part.samples.some((sample) => sample.tick < flipEnd.tick && contacts(sample,
        { ...foeBody, frame: fields(foe)[0] }).length))) {
      verdicts[option] = recordFact('flip_air_invuln', option, { ...verdicts[option], value: 'fail', reason: 'attack_hits_boxless_flip' });
    }
    if (!targetFlipping && FREE.has(foe.doing) && move.kind === 'ranged' && parts.some((part) => {
      const first = part.samples[0];
      return first && part.thing(first)?.kind === 'ball' && (first.x - foe.x) * first.dir > 0
        && !part.partial && !part.samples.some((sample) => contacts(sample, foeBody).length)
        && contacts(first, { ...foeBody, x: first.x }).length > 0;
    })) {
      verdicts[option] = recordFact('ball_overlap', option, { ...verdicts[option], value: 'fail', reason: 'shot_starts_beyond_target' });
    }
  }
  return { verdicts, facts, body };
}

function unpaidCounters(ask, track, body, { removeGuard = false } = {}) {
  if (!track) return [];
  const { arena, profile } = ask;
  const options = {};
  for (const option of ask.blocked) {
    const move = moveFor(profile, option);
    if (option.startsWith('special_') && move && !move.allowedWhenShort && move.kind !== 'utility') options[option] = move;
  }
  if (!Object.keys(options).length) return [];
  const paid = { ...arena, me: { ...arena.me, mp: 500, ...(removeGuard && { frame: 0, waiting: 0, guard: 0 }) } };
  const scoped = { ...paid, flying: [], energy: [], items: [] };
  if (FOE_OBJECTS.has(track.type)) scoped[track.entity.energy ? 'energy' : 'items'] = [track.entity];
  const engine = engineTargets(scoped, profile, options, []);
  return Object.keys(options).flatMap((option) => {
    const result = gradeAttack(option, { ...ask, arena: paid }, track, engine[option], body);
    return result.value === 'pass' ? [{ option, ...result }] : [];
  });
}

function naturalReflex(ticks, tick, window) {
  for (let offset = 0; offset <= window; offset++) {
    const current = ticks.get(tick + offset);
    if (DEFENCE.has(current?.reflexKind)) return current.reflexKind;
    if (!current?.reflexKind && (current?.reflex || String(current?.source).startsWith('reflex'))) {
      if (/^dodge_(up|down)$/.test(current.action)) return 'lane_dodge';
      if (current.action === 'defend') {
        return [...(current.energy ?? []), ...(current.items ?? [])].some((obj) => obj.side === 'foe'
          && Math.abs(obj.dx) < 160 && Math.abs(obj.dz) <= BOT.AIM_MAX_Z) ? 'block_thrown' : 'block_swing';
      }
    }
  }
  return 'none';
}

function finishCandidate(context, ask, tracks, grade, extra = {}) {
  const { run, tick, kind, tier, tag, reflexKind } = context;
  const { verdicts: rawVerdicts, facts } = grade;
  const verdicts = { ...rawVerdicts };
  const activeObj = tracks.active[0];
  const freeDef = activeObj && FOE_OBJECTS.has(activeObj.type)
    ? freeDefencesFor(ask.arena, ask.profile, activeObj.entity, verdicts) : [];
  const wasteful = [];
  if (freeDef.length) {
    for (const [option, v] of Object.entries(verdicts)) {
      if (v.value !== 'pass') continue;
      const move = moveFor(ask.profile, option);
      if (!isPurePaidCancel(option, move, v)) continue;
      const d8 = classifyPaidCancelWaste(ask.arena, ask.profile, activeObj.entity, move, freeDef);
      if (d8.wasteful) {
        wasteful.push(option);
        verdicts[option] = { ...v, wasteful: true, free_defence: d8.winningDefences };
      } else {
        verdicts[option] = unknown(d8.reason);
      }
    }
  }
  const decisive = Object.entries(verdicts).filter(([, v]) => v.value === 'pass' || v.value === 'fail');
  const fails = decisive.filter(([, v]) => v.value === 'fail').map(([option]) => option);
  const passes = decisive.filter(([, v]) => v.value === 'pass').map(([option]) => option);
  const ungraded = Object.keys(verdicts).filter((option) => verdicts[option].value === 'ungraded');
  const groups = [...new Set([...decisive.flatMap(([, v]) => v.groups ?? (v.group ? [v.group] : [])),
    ...(extra.counters ?? []).flatMap((v) => v.group ? [v.group] : [])])];
  const reason = Object.values(verdicts).some((v) => v.value === 'unsettled') ? 'unsettled_engine_meeting'
    : !fails.length ? 'no_verified_fail' : !passes.length ? 'no_verified_pass'
    : kind === 'clash_natural' && !tracks.active.length && !decisive.some(([, v]) => v.track) ? 'no_verified_static_clash'
    : groups.some((key) => groupSplit(key) === 'sealed') ? 'sealed_decisive_group' : null;
  if (reason) return { reason };
  const { state, instructions, options, blocked } = ask;
  if (Object.values(options).some((text) => VERDICT_TEXT.test(text))) return { reason: 'option_states_verdict' };
  if (!instructions || Object.keys(options).length <= fails.length) return { reason: 'invalid_rendered_ask' };
  const cleanPasses = passes.filter((option) => !wasteful.includes(option));
  const targetPool = cleanPasses.length ? cleanPasses : passes;
  const target = Object.fromEntries(targetPool.map((option) => [option, 1 / targetPool.length]));
  const candidate = {
    run, tick, tier, tag, verdicts, groups, facts: [...facts.keys()], counters: extra.counters ?? [],
    active: tracks.active[0], delay: ask.arena.answerTicks, static: tracks.staticTracks.length > 0,
    staticTracks: tracks.staticTracks.map((t) => ({ type: t.type, gap: Math.abs(t.entity.x - ask.arena.me.x),
      first_live_tick: t.samples[0]?.tick })),
    rules: [...new Set([...decisive.flatMap(([, v]) => v.rules), ...(extra.counters ?? []).flatMap((v) => v.rules)])],
    row: {
      id: tag ? `${idOf(run, tick)}/${tag}` : idOf(run, tick), run, state,
      questions: { action: { instructions, options, blocked, target } }, fails, wasteful, ungraded,
      kind, reflex_kind: reflexKind, clash_split: groups.some((key) => groupSplit(key) === 'val') ? 'val' : 'in',
    },
  };
  return { candidate };
}

function executionFor(judgement, ticks) {
  if (!judgement.action || !Number.isFinite(judgement.t)) return null;
  const sources = ['drex', 'student', 'jev', 'force'];
  let start = null, end;
  for (let tick = judgement.tick; tick <= judgement.tick + 32; tick++) {
    const current = ticks.get(tick);
    if (start == null) {
      if (current?.t >= judgement.t && current.action === judgement.action
          && sources.includes(current.source)) start = tick;
      if (tick > judgement.tick + 15) break;
    } else if (!current || current.action !== judgement.action || !sources.includes(current.source)) {
      break;
    }
    if (start != null) end = tick;
  }
  return start == null ? null : { action: judgement.action, appliedAfter: start - judgement.tick,
    cleanTicks: end - start, cleanEnd: 'cap' };
}

function auditNatural(candidate, judgement, scored, ticks, receipts) {
  const skip = (why) => {
    bump(verification.skipped, why);
    const examples = (verification.skipped_examples ??= {})[why] ??= [];
    if (examples.length < 5) examples.push(candidate.row.id);
  };
  if (!candidate.active) return skip('static_or_no_incoming_threat');
  const executedReflex = (tick) => String(tick?.source ?? '').startsWith('reflex');
  for (let tick = candidate.tick; tick <= candidate.tick + candidate.active.arrival.tick; tick++) {
    if (executedReflex(ticks.get(tick))) return skip('reflex');
  }
  const jAction = judgement.action;
  const scoredAction = scored?.action ?? null;
  const execution = scored && ['cap', 'move'].includes(scored.cleanEnd) && scoredAction === jAction
    ? { ...scored, action: scoredAction } : executionFor(judgement, ticks);
  if (!execution) return skip('no_clean_execution');
  const check = candidate.verdicts[execution.action];
  if ([...(check?.groups ?? []), check?.group].some((group) => group && groupSplit(group) === 'sealed')) return skip('sealed_chosen_group');
  if (check?.tick == null || check.value === 'ungraded' || !['wait', 'defend', 'run_out', 'roll_away'].includes(execution.action)
      && !['caught_in_jump_crouch', 'incoming_stopped_or_returned', 'incoming_continues', 'fighter_hit',
        'hit_ends_fire_run', 'run_destroys_counter'].includes(check.reason)) {
    return skip('logged_pick_without_comparable_engine_outcome');
  }
  const start = candidate.tick + execution.appliedAfter;
  const end = start + execution.cleanTicks - Number(execution.cleanEnd === 'move');
  const at = candidate.tick + candidate.active.arrival.tick;
  const sameObject = (frame) => (frame?.energy ?? []).concat(frame?.items ?? [])
    .some((obj) => obj.slot === candidate.active.entity.slot && (obj.id ?? obj.name) === (obj.id == null
      ? candidate.active.entity.name : candidate.active.entity.id) && obj.side !== 'ours');
  const beforeReply = ticks.get(start - 1);
  const stillTracked = FOE_OBJECTS.has(candidate.active.type) ? sameObject(beforeReply)
    : beforeReply?.threats?.some((t) => t.slot === candidate.active.entity.slot && t.name === candidate.active.entity.name);
  if (!stillTracked || !Number.isInteger(start) || !Number.isInteger(end) || at < start - 1 || end < at + 2
      || Math.abs(execution.appliedAfter - candidate.delay) > 2) {
    return skip('contact_outside_clean_execution');
  }
  const replyPose = beforeReply?.me?.doing;
  if (!['neutral', 'walking', 'running', 'blocking', 'broken_guard', 'rolling', 'in_the_air', 'landing'].includes(replyPose)) {
    return skip('previous_action_still_committed');
  }
  const from = start - 1, to = Math.min(end, at + 4);
  const cleanTicks = new Map();
  for (let tick = start - 1; tick <= to; tick++) {
    const logged = ticks.get(tick);
    if (!logged?.me || executedReflex(logged)) return skip('log_gap_or_override');
    cleanTicks.set(tick, { ...logged, reflex: null });
  }
  const log = logTargets({ ...execution, appliedAfter: from - candidate.tick, cleanTicks: to - from,
    cleanEnd: 'cap' }, candidate.tick, cleanTicks, receipts);
  if (!log.us || log.us === 'no_contact' && FOE_OBJECTS.has(candidate.active.type) && check.value === 'fail'
      && sameObject(ticks.get(to))) return skip('contact_not_yet_resolved_in_log');
  const logPass = ['no_contact', ...BLOCKED].includes(log.us);
  const disagreed = logPass !== (check.value === 'pass');
  const option = verification.by_option[execution.action] ??= { compared: 0, disagreements: 0 };
  verification.compared++;
  option.compared++;
  if (disagreed) {
    verification.disagreements++;
    option.disagreements++;
    verification.disagreements_by_id.push({ id: candidate.row.id, option: execution.action, engine: check.reason, log: log.us });
  }
  verification.examples ??= [];
  if (verification.examples.length < 12) verification.examples.push({ id: candidate.row.id, option: execution.action,
    engine: check.reason, log: log.us });
}

const natural = { clash: [], multifact: [] }, clean = [];
for (const run of [...valRuns].sort()) {
  if (!valRuns.has(run) || sealedRuns.has(run)) throw new Error(`Forbidden run ${run}`);
  const runDir = join(harnessDir, 'runs', run);
  const judgementPath = join(runDir, 'judgements.jsonl'), ticksPath = join(runDir, 'ticks.jsonl');
  if (!existsSync(judgementPath) || !existsSync(ticksPath)) {
    runCounts.missing_logs++;
    continue;
  }
  const judgements = new Map([...readRows(judgementPath, (j) => !!j.arena?.me)].map(([tick, row]) => [tick, readSavedRow(row)]));
  if (!judgements.size) {
    runCounts.empty_logs++;
    continue;
  }
  runCounts.with_logs++;
  const ticks = new Map([...readRows(ticksPath)].map(([tick, row]) => [tick, readSavedRow(row)]));
  let assignedMirror = false;
  const manifestPath = join(runDir, 'manifest.json');
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (typeof manifest.character === 'string' && typeof manifest.vs === 'string') {
      assignedMirror = manifest.character.toLowerCase() === manifest.vs.toLowerCase();
    } else {
      const firstTick = ticks.values().next().value;
      const firstJudge = judgements.values().next().value?.arena;
      const m0 = manifest.character ?? firstJudge?.me?.name ?? firstTick?.me?.name;
      const f0 = firstJudge?.threats?.[0]?.name ?? firstTick?.threats?.[0]?.name;
      assignedMirror = typeof m0 === 'string' && typeof f0 === 'string' && m0.toLowerCase() === f0.toLowerCase();
    }
  }
  const receipts = receiptsFor(judgements, ticks, judgements.values().next().value.arena.me.id);
  const reservedTicks = [...(reserved.get(run) ?? [])];
  for (const [tick, j] of judgements) {
    const { arena } = j, { me, threats: [foe] = [] } = arena;
    const id = idOf(run, tick);
    let ask;
    if (valRows.has(id)) {
      ask = buildRowAsk(run, j);
      if (ask) compareVal(id, ask);
      else parity.mismatches.push({ id, mismatches: ['missing_render'] });
    }
    if (!foe || me.hp <= 0 || foe.hp <= 0 || !profileFor(me.name)) {
      drop('natural', 'missing_live_fighters_or_profile');
      continue;
    }
    if (arena.threats.length === 1 && !arena.allies?.length && !arena.held
        && [0, 1].includes(pose(me)?.state) && me.y === 0 && arena.stageWidth > 0
        && !arena.items?.some((item) => item.pickable && item.gap <= 55 && item.zGap <= BOT.HIT_Z)
        && !arena.flying?.length && !arena.walls?.length
        && !incoming(arena, { within: 15 })
        && !arena.ownEnergy?.some((object) => object.inFlight && object.gap < 180 && object.zGap <= BOT.AIM_MAX_Z)
        && !arena.energy?.some((object) => object.inFlight && !object.passed && object.gap < 180 && object.zGap <= BOT.AIM_MAX_Z)) {
      if (distanceOK(reservedTicks, tick, 30)) clean.push({ run, tick, arena });
      else drop('synthetic_base', 'within_30_of_reserved_tick');
    }
    if (assignedMirror) {
      drop('natural', 'mirror_match');
      continue;
    }
    const delay = arena.answerTicks;
    if (!Number.isInteger(delay) || delay < 0 || delay > 10) {
      drop('natural', 'missing_or_over_10_answer_ticks');
      continue;
    }
    const tracks = threatsFor(arena);
    if (tracks.active[0]?.arrival.tick < delay) {
      drop('natural', 'contact_before_answer');
      continue;
    }
    tracks.active = tracks.active.filter((t) => t.arrival.tick < delay + 12);
    if (tracks.active.length > 1) {
      drop('natural', 'overlapping_active_threats');
      continue;
    }
    if (!tracks.active.length && !tracks.staticTracks.length && me.id !== 6
        && !['flipping', 'burning'].includes(foe.doing) && foe.gap >= 45) {
      drop('natural', 'no_in_window_threat_or_other_fact');
      continue;
    }
    ask ??= buildRowAsk(run, j);
    if (!ask) {
      drop('natural', 'missing_ask');
      continue;
    }
    if (Object.values(ask.options).some((text) => VERDICT_TEXT.test(text))) {
      drop('natural', 'option_states_verdict');
      continue;
    }
    const keys = ticks.get(tick)?.keys;
    const grade = judge(ask, tracks, keys);
    if (!grade) {
      drop('natural', 'missing_fighter_track');
      continue;
    }
    const counters = unpaidCounters(ask, tracks.active[0], grade.body);
    const reflexKind = naturalReflex(ticks, tick, tracks.active[0]?.arrival.tick ?? delay + 11);
    if (tracks.active.length) auditNatural({ active: tracks.active[0], verdicts: grade.verdicts, tick, delay,
      row: { id, reflex_kind: reflexKind } }, j, scoredByRun.get(run)?.get(tick), ticks, receipts);
    const isMulti = grade.facts.size >= 2 || counters.length > 0;
    const canClash = tracks.active.length || tracks.staticTracks.length;
    for (const suite of ['multifact', 'clash']) {
      if (suite === 'multifact' ? !isMulti : !canClash) continue;
      const { reason, candidate } = finishCandidate({ run, tick, kind: SUITES[suite].kinds[0],
        tier: suite === 'clash' ? 'tier1' : 'typeA', reflexKind }, ask, tracks, grade, { counters: suite === 'multifact' ? counters : [] });
      if (reason) drop(SUITES[suite].kinds[0], reason);
      else natural[suite].push(candidate);
    }
    if (!isMulti) drop('multifact_natural', 'fewer_than_two_relevant_facts');
  }
}

const byId = new Map(index.map((row) => [row.id, row]));
const projectileSpecs = [
  { id: 208, frame: 0, owner: 'Henry' }, { id: 204, frame: 0, owner: 'Henry' },
  { id: 214, frame: 44, spawnAction: 40, owner: 'John' }, { id: 200, frame: 0, owner: 'John' },
  { id: ICE_BALL, frame: 0, owner: 'Freeze' }, { id: 207, frame: 0, owner: 'Davis' },
  { id: 210, frame: 0, owner: 'Firen' }, { id: 203, frame: 0, owner: 'Deep' },
  { id: 200, frame: 60, owner: 'John', field: true },
];
const projectile = (id, frame = 0) => projectileSpecs.find((spec) => spec.id === id && spec.frame === frame);
const fighterIds = new Map(index.filter((row) => row.type === 0).map((row) => [row.character, row.id]));
const mpCosts = (profile) => [...new Set(profile.moves.map((m) => m.mp).filter((mp) => mp > 0))];
const optionsFor = (profile, check) => profile.moves.filter(check).map((m) => m.mp ?? 0);
const fieldMove = (move) => !!move.shield;
const strongMove = (move) => move.spawns?.some((id) => [204, 208, 214].includes(id));
const convertibleMove = (move) => move.spawns?.some((id) => ICE_TURNS.has(id));
const fireCounter = (move) => strongMove(move) || fieldMove(move);
const syntheticKeys = [];

function syntheticMp(profile, startingMp, mode, requiredCosts) {
  const costs = mpCosts(profile);
  const candidates = Array.from({ length: 101 }, (_, i) => i * 5)
    .filter((mp) => mp >= 25 && costs.every((cost) => Math.abs(cost - mp) >= 25));
  if (mode === 'paid') return candidates.filter((mp) => mp >= Math.max(0, ...requiredCosts))
    .sort((a, b) => Math.abs(a - startingMp) - Math.abs(b - startingMp))[0];
  if (mode === 'unpaid' || mode === 'mixed') return candidates.filter((mp) =>
    requiredCosts.some((cost) => mp < cost) && (mode === 'unpaid' || costs.some((cost) => mp >= cost)))
    .sort((a, b) => b - a)[0];
  return candidates.sort((a, b) => Math.abs(a - startingMp) - Math.abs(b - startingMp))[0];
}

function geo(me, x, z) {
  const dx = x - me.x, dz = z - me.z;
  return { x, y: 0, z, dx, dy: 0, dz, gap: Math.abs(dx), yGap: 0, zGap: Math.abs(dz), range: Math.hypot(dx, dz),
    side: dx > 0 ? 'right' : 'left', infront: Math.sign(dx) === direction(me), aligned: Math.abs(dz) <= BOT.AIM_MAX_Z, onScreen: true };
}

function inject(base, { owner, gap, spec, objectGap, mp, fireFrame, brokenGuard, behind }) {
  const { arena } = base, { stageWidth } = arena;
  if (arena.me.name.toLowerCase() === owner.toLowerCase()) return null;
  const ownerId = fighterIds.get(owner);
  const me = { ...arena.me, frame: 0, waiting: 0, mp, thrown: false };
  if (Math.abs(me.hp - 150) < 5) me.hp = me.hp < 150 ? 145 : 155;
  if (brokenGuard) Object.assign(me, { frame: 112, waiting: 0, guard: 31 });
  const dir = direction(me), x = me.x + dir * gap;
  const inside = (at) => at >= 20 && at <= stageWidth - 20;
  if (!inside(x) || (spec && !inside(me.x + dir * objectGap * (behind ? -1 : 1)))) return null;
  const frame = fireFrame ?? 0;
  const foe = { ...arena.threats[0], ...geo(me, x, me.z), name: owner, id: ownerId, frame, waiting: 0,
    facing: ownFacing(-dir), hp: Math.max(155, arena.threats[0].hp), guard: 0, fall: 0,
    xComing: fireFrame ? 10 : 0, xClosing: fireFrame ? 10 : 0, zClosing: 0, zSpeed: 0, vy: 0,
    vulnerable: false, helpless: false };
  resetFrameMemory();
  foe.doing = doing(foe);
  const result = { ...arena, me, threats: [foe], allies: [], held: null, items: [], energy: [], ownEnergy: [],
    walls: [], flying: [], nearest: gap, answerTicks: 3 };
  if (!spec) return result;
  const { id, file: name, type } = byId.get(spec.id);
  const data = fields({ id })[spec.frame];
  const speed = Math.abs(data.dvx);
  const matchesSpawn = (op) => op.oid === id && op.action === (spec.spawnAction ?? spec.frame);
  const shotHeight = (f) => f.opoint?.some(matchesSpawn);
  const spawnFrame = Object.values(fields(foe)).find(shotHeight);
  if (!spawnFrame) throw new Error(`Missing ${owner} spawn for ${id}/${spec.frame}`);
  const source = spawnFrame.opoint.find(matchesSpawn);
  const { y } = spawnOf(sampleOf(foe, spawnFrame), source);
  const object = { ...geo(me, me.x + dir * objectGap * (behind ? -1 : 1), me.z), id, name, type, frame: spec.frame,
    y, dy: y, yGap: Math.abs(y), slot: 900, hp: 500, group: foe.team, facing: foe.facing,
    waiting: 0, energy: true, inFlight: speed > 0, closing: speed > 0, passed: false, hostile: speed > 0,
    speed, pace: speed, vz: 0, vy: 0 };
  result.energy.push(object);
  if (spec.field) {
    const hit = data.itr.find((box) => box.kind === 9);
    result.walls.push({ ...object, field: true, half: hit.w / 2, zHalf: hit.zwidth || BOT.HIT_Z,
      breaks: false, damage: hit.injury, knocksDown: hit.fall > 60 });
  } else {
    result.flying.push(object);
  }
  return result;
}

const scenarios = {
  ball_classes: { suite: 'clash', target: 115, rules: ['B2', 'B4', 'B6', 'M1'] },
  equal_strong_balls: { suite: 'clash', target: 8, rules: ['B4'] },
  melee_against_strong_ball: { suite: 'clash', target: 10, rules: ['M1'] },
  field_counters: { suite: 'clash', target: 34, rules: ['F1', 'F2'] },
  fire_run: { suite: 'clash', target: 40, rules: ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'] },
  broken_guard_unpaid_counter: { suite: 'multifact', target: 40, rules: ['G3'] },
  freeze_convertible: { suite: 'multifact', target: 65, rules: ['B6'] },
  fire_run_mp_or_range: { suite: 'multifact', target: 55, rules: ['R1'] },
  field_between_behind_mp: { suite: 'multifact', target: 65, rules: ['F1', 'F2'] },
};

function* configurations(base, scenario, profile) {
  const mp = base.arena.me.mp;
  const phase = Math.floor(base.tick / 7);
  if (scenario.startsWith('fire_run')) {
    const costs = optionsFor(profile, fireCounter);
    if (!costs.length) return;
    const budget = scenario === 'fire_run' ? syntheticMp(profile, mp, 'paid', costs)
      : syntheticMp(profile, mp, 'unpaid', costs);
    for (const gap of [145, 165, 185, 210, 235, 260, 285, 310]) {
      yield { owner: 'Firen', gap: gap + phase % 8, mp: budget, fireFrame: 257 + phase % 5 };
    }
    return;
  }
  if (scenario === 'field_between_behind_mp') {
    const budget = syntheticMp(profile, mp, 'mixed', mpCosts(profile));
    const spec = projectile(200, 60);
    for (const objectGap of [52, 78, 102, 130, 155]) {
      yield { owner: spec.owner, spec, gap: 235 + phase % 35, objectGap: objectGap + phase % 7, mp: budget };
    }
    return;
  }
  let specs = projectileSpecs.filter((spec) => !spec.field);
  let costs = [];
  let mode = 'paid';
  if (scenario === 'field_counters') {
    costs = optionsFor(profile, fieldMove);
    if (!costs.length) return;
    specs = [projectile(207), projectile(210), projectile(204), projectile(208), projectile(203), projectile(ICE_BALL), projectile(200), projectile(214, 44)];
  } else if (scenario === 'freeze_convertible') {
    costs = optionsFor(profile, convertibleMove);
    if (!costs.length) return;
    specs = [projectile(ICE_BALL)];
  } else if (scenario === 'equal_strong_balls') {
    costs = optionsFor(profile, strongMove);
    if (!costs.length) return;
    const breakers = profile.moves.some((move) => move.spawns?.includes(204));
    specs = [...(breakers ? [projectile(204)] : []),
      ...(profile.moves.some((move) => move.spawns?.some((id) => [208, 214].includes(id))) ? [projectile(208), projectile(214, 44)] : [])];
  } else if (scenario === 'melee_against_strong_ball') {
    if (profile.basicAttack?.kind !== 'melee') return;
    specs = [projectile(208), projectile(214, 44), projectile(204)];
  } else if (scenario === 'broken_guard_unpaid_counter') {
    costs = optionsFor(profile, (move) => move.category === 'special' && move.kind !== 'utility');
    if (!costs.length) return;
    mode = 'unpaid';
  } else {
    costs = optionsFor(profile, (move) => move.kind !== 'utility');
  }
  const budget = syntheticMp(profile, mp, mode, costs);
  const options = specs.map((_, i) => specs[(i + phase) % specs.length]);
  for (const spec of options) {
    const speed = Math.abs(fields(spec)[spec.frame].dvx);
    const times = scenario === 'field_counters' ? [15, 17, 19, 21, 23]
      : ['broken_guard_unpaid_counter', 'melee_against_strong_ball'].includes(scenario) ? [4, 5, 6, 7, 8, 9]
      : scenario === 'equal_strong_balls' ? [12, 13, 14, 15, 16, 17, 19, 22] : [8, 10, 12, 14, 16, 19];
    for (const time of times) {
      const objectGap = Math.round(speed * time + 30 + phase % 9);
      yield { owner: spec.owner, spec, gap: objectGap + 54, objectGap, mp: budget, brokenGuard: scenario === 'broken_guard_unpaid_counter' };
    }
  }
}

function trySynthetic(base, scenario, config) {
  if (base.arena.me.name.toLowerCase() === config.owner.toLowerCase()) return { reason: 'mirror_match' };
  const arena = inject(base, config);
  if (!arena) return { reason: 'injected_foe_or_object_off_stage' };
  const tracks = threatsFor(arena);
  const track = tracks.active[0];
  if (tracks.active.length > 1 || (track && track.arrival.tick < arena.answerTicks)) return { reason: 'invalid_incoming_arrival' };
  if (config.spec?.field ? !tracks.staticTracks.length : !track) return { reason: 'no_engine_contact_track' };
  const ask = buildRowAsk(base.run, { arena, tick: base.tick });
  if (!ask) return { reason: 'missing_ask' };
  const grade = judge(ask, tracks, syntheticKeys);
  if (!grade) return { reason: 'missing_fighter_track' };
  const { verdicts } = grade;
  const rules = Object.values(verdicts).flatMap((v) => v.rules);
  let counters = [];
  if (scenario === 'broken_guard_unpaid_counter' || scenario === 'fire_run_mp_or_range') {
    if (scenario === 'broken_guard_unpaid_counter' && !grade.facts.has('our_guard_broken')) return { reason: 'guard_recovers_before_contact' };
    counters = unpaidCounters(ask, track, grade.body, { removeGuard: config.brokenGuard });
    if (!counters.length) return { reason: 'unpaid_move_cannot_counter_in_time_or_range' };
  }
  if (scenario === 'field_between_behind_mp') {
    if (!Object.values(verdicts).some((v) => v.reason === 'unaffordable')) return { reason: 'no_independent_unaffordable_option' };
    const behind = inject(base, { ...config, behind: true });
    if (!behind) return { reason: 'behind_field_off_stage' };
    const behindAsk = buildRowAsk(base.run, { arena: behind, tick: base.tick });
    const behindTracks = threatsFor(behind);
    if (!Object.keys(verdicts).some((key) => verdicts[key].reason === 'static_stops_attack'
        && Object.hasOwn(behindAsk.options, key) && staticVerdict(key, behindAsk, behindTracks.staticTracks).value === 'pass')) {
      return { reason: 'no_paid_option_flips_between_and_behind' };
    }
  } else if (scenario === 'fire_run') {
    if (!Object.values(verdicts).some((v) => v.reason === 'hit_ends_fire_run')) return { reason: 'no_paid_attack_stops_run' };
  } else if (!rules.some((rule) => scenarios[scenario].rules.includes(rule))) {
    return { reason: 'requested_engine_rule_did_not_resolve' };
  }
  const reflex = createReflex()(arena)?.kind;
  const reflexKind = DEFENCE.has(reflex) ? reflex : 'none';
  const { suite } = scenarios[scenario];
  return finishCandidate({ ...base, kind: SUITES[suite].kinds[1], tier: suite === 'clash' ? 'tier2' : 'typeB',
    tag: scenario, reflexKind }, ask, tracks, grade, { counters });
}

const output = { clash: [], multifact: [] }, keptTicks = new Map(), syntheticTicks = new Map();
const selectedIds = new Set();
const waitPasses = (c) => !c.row.fails.includes('wait');
const waitLimit = (list, candidate, max) =>
  (list.filter(waitPasses).length + Number(waitPasses(candidate))) / (list.length + 1) <= max;
const gapOK = (candidate, gapMap, gap) => distanceOK(gapMap.get(candidate.run) ?? [], candidate.tick, gap);
function keep(suite, candidate) {
  if (selectedIds.has(candidate.row.id) || !gapOK(candidate, keptTicks, 30)) return false;
  selectedIds.add(candidate.row.id);
  if (!keptTicks.has(candidate.run)) keptTicks.set(candidate.run, []);
  keptTicks.get(candidate.run).push(candidate.tick);
  output[suite].push(candidate);
  return true;
}

for (const suite of ['multifact', 'clash']) {
  for (const candidate of natural[suite].filter((c) => suite !== 'clash' || !c.static)) {
    if (!keep(suite, candidate)) drop(SUITES[suite].kinds[0], 'within_30_of_kept_ask');
  }
}

const seenRule = {};
const orderedBases = clean.sort((a, b) => (a.tick % 61) - (b.tick % 61) || a.tick - b.tick || a.run.localeCompare(b.run));
const scenarioOrder = [['equal_strong_balls', 3], ['fire_run', 5], ['fire_run_mp_or_range', 5], ['field_counters', 8],
  ['melee_against_strong_ball'], ['freeze_convertible'], ['ball_classes', 25],
  ['equal_strong_balls'], ['fire_run'], ['fire_run_mp_or_range'], ['field_counters'], ['broken_guard_unpaid_counter'],
  ['field_between_behind_mp'], ['ball_classes']];
for (const [scenario, quota] of scenarioOrder) {
  const { suite, target, rules } = scenarios[scenario];
  const stats = generation[scenario] ??= { tried: 0, eligible: 0, kept: 0 };
  for (const base of orderedBases) {
    if (stats.kept >= (quota ?? target) || output[suite].length >= 300) break;
    if (!gapOK(base, keptTicks, 30) || !gapOK(base, syntheticTicks, 60)) {
      drop(scenario, 'within_spacing_of_kept_ask_or_synthetic_base');
      continue;
    }
    const profile = profileFor(base.arena.me.name);
    let best, bestRank = -Infinity;
    for (const config of configurations(base, scenario, profile)) {
      if (config.mp == null) continue;
      const { candidate, reason } = trySynthetic(base, scenario, config);
      stats.tried++;
      if (!candidate) {
        drop(scenario, reason);
        continue;
      }
      stats.eligible++;
      const rank = Number(candidate.row.reflex_kind !== 'lane_dodge') * 10
        + candidate.rules.filter((rule) => rules.includes(rule)).reduce((value, rule) => value + 2 / ((seenRule[rule] ?? 0) + 1), 0)
        - 0.04 * candidate.row.ungraded.length;
      if (rank > bestRank) {
        best = candidate;
        bestRank = rank;
      }
      if (rank >= 10 && candidate.rules.every((rule) => !rules.includes(rule) || (seenRule[rule] ?? 0) >= 5)) break;
    }
    if (!best) continue;
    if (scenario === 'field_between_behind_mp' && !waitLimit(output[suite], best, 0.5)) {
      drop(scenario, 'wait_only_limit');
      continue;
    }
    if (!keep(suite, best)) continue;
    stats.kept++;
    for (const rule of best.rules) bump(seenRule, rule);
    if (!syntheticTicks.has(best.run)) syntheticTicks.set(best.run, []);
    syntheticTicks.get(best.run).push(best.tick);
  }
}

let staticCount = 0;
for (const candidate of natural.clash.filter((c) => c.static)) {
  if (output.clash.length >= 300 || (staticCount + 1) / (output.clash.length + 1) > 0.25) {
    drop('clash_natural', 'static_share_or_file_cap');
  } else if (!waitLimit(output.clash, candidate, 0.25)) {
    drop('clash_natural', 'wait_only_limit');
  } else if (keep('clash', candidate)) {
    staticCount++;
  } else {
    drop('clash_natural', 'within_30_of_kept_ask');
  }
}

const missingRules = {
  B2: 'No eligible unequal ball-class or strong ball against melee contact remained after timing, group and spacing checks.',
  B4: 'Same-class strong shots did meet in the generator, but asks with those meetings had a sealed decisive group. Other placements missed or ran out of flight before reaching us.',
  B6: 'The engine needed a live Freeze ice and convertible ball meeting within the reaction window.',
  F1: 'No known normal or piercing ball and live force field intersection survived the timing and selection checks.',
  F2: 'No known ball-breaker and live force field intersection survived the timing and selection checks.',
  M1: 'The shot and a grounded melee hitbox needed to meet in time before the shot reached the fighter.',
  G1: 'No retained block had a resolvable frontal, from-behind or unblockable fighter contact.',
  G2: 'No retained held block had a gradeable guard-meter change.',
  G3: 'A guard still broken at contact leaves few independently verified passes on the same ask.',
  G4: 'No fresh, timed guard with no competing contact survived the selection checks.',
  G5: 'Ground-fire blocking has no dedicated probe generator. A flame between fighters alone does not establish a ground-fire hit on our body.',
  G6: 'No verified single blocked hit and its guard result survived the selection checks.',
  R1: 'No gradeable running Firen reached the fighter in the selected asks.',
  R2: 'No supported attack reached Firen before his moving fire hitbox contacted us.',
  R3: 'No piercing or breaker counter hit the running Firen before contact in a kept ask.',
  R4: 'No normal shot or thrown weapon met the running fire hitbox in a kept ask.',
  R5: 'A field must have formed and hit Firen before he reached us. The legal timing and group checks removed the available cases.',
  R6: 'Melee must actually trade with the run. Simultaneous in-range body contact was required.',
};
const COPY_CAP = 3;
for (const suite of Object.keys(output)) {
  const seen = new Map();
  output[suite] = output[suite].filter((c) => {
    const key = `${c.row.run}|${c.tag ?? ''}|${[...c.row.fails].sort().join(',')}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    if (seen.get(key) <= COPY_CAP) return true;
    selectedIds.delete(c.row.id);
    drop(suite, 'same_lesson_copy_cap');
    return false;
  });
}
staticCount = output.clash.filter((c) => c.static).length;
// The lock caps the share of clash probes that always-waiting passes (report
// before_lock.wait_only_max.clash, 0.25): drop the weakest wait-passing clash
// probes until the set holds the limit, keeping at least 50 rows, else fail.
// Never raise the limit. Weakest first: most ungraded options, then latest tick.
const waitShare = (list) => list.length ? list.filter(waitPasses).length / list.length : 0;
if (waitShare(output.clash) > 0.25) {
  const ranked = output.clash.filter(waitPasses)
    .sort((a, b) => b.row.ungraded.length - a.row.ungraded.length || b.tick - a.tick);
  while (ranked.length && waitShare(output.clash) > 0.25 && output.clash.length > 50) {
    const victim = ranked.shift();
    output.clash = output.clash.filter((c) => c.row.id !== victim.row.id);
    selectedIds.delete(victim.row.id);
    drop('clash', 'wait_only_limit');
  }
}
if (waitShare(output.clash) > 0.25 || output.clash.length < 50) {
  throw new Error(`Clash wait-only share ${waitShare(output.clash).toFixed(4)} over 0.25 with ${output.clash.length} rows (min 50)`);
}
const counts = {};
const allRows = [...output.clash, ...output.multifact];
for (const [suite, list] of Object.entries(output)) {
  const { expected } = SUITES[suite];
  list.sort((a, b) => a.run.localeCompare(b.run) || a.tick - b.tick);
  const summarize = (rows) => ({
    rows: rows.length,
    wait_only: rows.length ? rows.filter(waitPasses).length / rows.length : null,
    mean_ungraded: rows.length ? rows.reduce((sum, { row }) => sum + row.ungraded.length, 0) / rows.length : null,
  });
  const tiers = countBy(list, (c) => [c.tier]);
  counts[suite] = {
    ...summarize(list), target: [250, 300],
    by_kind: countBy(list, (c) => [c.row.kind]), by_tier: tiers,
    by_rule: countBy(list, (c) => c.rules), by_reflex_kind: countBy(list, (c) => [c.row.reflex_kind]),
    by_clash_split: countBy(list, (c) => [c.row.clash_split]), by_scenario: countBy(list, (c) => c.tag ? [c.tag] : []),
    by_fact_family: countBy(list, (c) => c.facts),
    ungraded_options: countBy(list, (c) => c.row.ungraded),
    ungraded_reasons: countBy(list, (c) => c.row.ungraded.map((option) => c.verdicts[option].reason)),
    without_reflex: summarize(list.filter((c) => c.row.reflex_kind === 'none')),
    tiers_against_estimate: Object.fromEntries(Object.entries(expected).map(([tier, estimate]) => [tier, { kept: tiers[tier] ?? 0, estimate }])),
    ...(suite === 'clash' && { static_rows: staticCount, static_share: list.length ? staticCount / list.length : null }),
  };
}

for (const { row, groups, tick, tag } of allRows) {
  const { options, blocked, target } = row.questions.action;
  const names = Object.keys(options), passes = Object.keys(target);
  const wasteful = row.wasteful ?? [];
  const allPass = [...new Set([...passes, ...wasteful])];
  if (!valRuns.has(row.run) || sealedRuns.has(row.run) || groups.some((key) => groupSplit(key) === 'sealed')
      || row.fails.length <= 0 || row.fails.length >= names.length || !passes.length
      || [...row.fails, ...wasteful, ...row.ungraded, ...blocked, ...passes].some((name) => !Object.hasOwn(options, name))
      || wasteful.some((name) => row.fails.includes(name) || row.ungraded.includes(name))
      || new Set([...row.fails, ...row.ungraded, ...allPass]).size !== names.length
      || row.fails.length + row.ungraded.length + allPass.length !== names.length
      || Math.abs(1 - Object.values(target).reduce((sum, mass) => sum + mass, 0)) > 1e-9
      || tag && !distanceOK([...(reserved.get(row.run) ?? [])], tick, 30)) {
    throw new Error(`Invalid probe ${row.id}`);
  }
}
for (const [ticksByRun, gap] of [[keptTicks, 30], [syntheticTicks, 60]]) {
  for (const [run, ticks] of ticksByRun) {
    const sorted = ticks.toSorted((a, b) => a - b);
    if (sorted.some((tick, i) => i && tick - sorted[i - 1] < gap)) throw new Error(`Spacing violation in ${run}`);
  }
}
if (allRows.length !== selectedIds.size || counts.clash.static_share > 0.25) throw new Error('Probe selection invariant failed');
const coveredRules = countBy(allRows, (c) => c.rules);
const cleanCeiling = new Map();
let spacedCleanBases = 0;
for (const { run, tick } of clean.toSorted((a, b) => a.tick - b.tick)) {
  if (tick - (cleanCeiling.get(run) ?? -Infinity) < 60) continue;
  cleanCeiling.set(run, tick);
  spacedCleanBases++;
}

function auditSamples(rows) {
  const examples = [], diversity = new Set();
  const remaining = rows.toSorted((a, b) => a.row.id.localeCompare(b.row.id));
  while (examples.length < 5 && remaining.length) {
    const key = (c) => `${c.tag ?? ''}/${c.active?.type ?? c.staticTracks[0]?.type ?? 'facts'}/${c.row.state.me.name}`;
    const i = remaining.findIndex((c) => !diversity.has(key(c)));
    const [c] = remaining.splice(Math.max(0, i), 1);
    diversity.add(key(c));
    examples.push({ id: c.row.id, answer_ticks: c.delay, incoming: c.active && {
      type: c.active.type, name: c.active.entity.name, arrival_tick: c.active.arrival.tick,
    }, static: c.staticTracks, facts: c.facts,
    paid_counterfactuals: c.counters.map(({ option, tick, rules }) => ({ option, tick, rules })),
    decisive_options: Object.fromEntries(Object.entries(c.verdicts).filter(([, v]) => v.value !== 'ungraded')
      .map(([option, { value, reason, rules, tick }]) => [option, { value, reason, ...(rules.length && { rules }), ...(tick != null && { tick }) }])) });
  }
  return examples;
}

// `--reasons <file>`: write every kept row's per-option verdict (value, reason, rules, tick) there and stop, leaving the
// probe files and the report untouched (the owner's quiz page shows why each option fails or passes, 12-05).
const packVerdicts = (verdicts) => Object.fromEntries(Object.entries(verdicts).map(([option, { value, reason, rules = [], tick, meeting, policy, wasteful, free_defence }]) =>
  [option, { value, reason, ...(rules.length && { rules }), ...(tick != null && { tick }), ...(meeting && { meeting }), ...(policy && { policy }),
    ...(wasteful && { wasteful: true, free_defence }) }]));

const inspectAt = process.argv.indexOf('--inspect');
if (inspectAt > 2) {
  const outPath = resolve(process.argv[inspectAt + 1]);
  const want = String(process.argv[inspectAt + 2] ?? '').split(',').filter(Boolean);
  const byNatural = new Map([...allRows, ...natural.clash, ...natural.multifact].map((c) => [c.row.id, c]));
  const result = {};
  for (const id of want) {
    let c = byNatural.get(id);
    if (!c && id.split('/').length === 3) {
      const [run, tickStr, scenario] = id.split('/');
      const base = clean.find((b) => b.run === run && b.tick === Number(tickStr));
      if (base && scenarios[scenario]) {
        const profile = profileFor(base.arena.me.name);
        for (const config of configurations(base, scenario, profile)) {
          if (config.mp == null) continue;
          const got = trySynthetic(base, scenario, config);
          if (got.candidate) { c = got.candidate; break; }
        }
      }
    }
    if (c) result[id] = { state: c.row.state, verdicts: packVerdicts(c.verdicts) };
  }
  writeFileSync(outPath, JSON.stringify(result, null, 1) + '\n', 'utf8');
  console.error(`inspected ${Object.keys(result).length}/${want.length} rows -> ${outPath}`);
}

const reasonsAt = process.argv.indexOf('--reasons');
if (reasonsAt > 2) {
  const byId = Object.fromEntries(allRows.map((c) => [c.row.id, packVerdicts(c.verdicts)]));
  writeFileSync(resolve(process.argv[reasonsAt + 1]), JSON.stringify(byId, null, 1) + '\n', 'utf8');
  console.error(`reasons for ${allRows.length} rows -> ${process.argv[reasonsAt + 1]}`);
  process.exit(0);
}
verification.rate = verification.compared ? verification.disagreements / verification.compared : null;
verification.max_rate = 0.05;
const report = {
  variant: VARIANT, copy: NUMBERS, val_runs: runCounts, counts, drop_reasons: dropReasons,
  natural_candidates_before_spacing: Object.fromEntries(Object.entries(natural).map(([suite, rows]) => [suite, rows.length])),
  synthetic_bases: { eligible_ticks: clean.length, max_at_60_tick_spacing_before_probe_selection: spacedCleanBases },
  synthetic_generation: generation,
  wasteful_summary: {
    rows_with_wasteful: allRows.filter((c) => (c.row.wasteful?.length ?? 0) > 0).length,
    total_wasteful_options: allRows.reduce((s, c) => s + (c.row.wasteful?.length ?? 0), 0),
    by_suite: Object.fromEntries(Object.entries(output).map(([suite, list]) => [suite, {
      rows: list.filter((c) => (c.row.wasteful?.length ?? 0) > 0).length,
      options: list.reduce((s, c) => s + (c.row.wasteful?.length ?? 0), 0),
    }])),
  },
  rule_coverage: Object.fromEntries(RULE_IDS.map((rule) => [rule, coveredRules[rule]
    ? { rows: coveredRules[rule] } : { rows: 0, reason: missingRules[rule] }])),
  render_parity: parity, engine_vs_log: verification,
  spot_check_samples: Object.fromEntries(Object.values(SUITES).flatMap(({ kinds }) =>
    kinds.map((kind) => [kind, auditSamples(allRows.filter((c) => c.row.kind === kind))]))),
  natural_multifact_spacing_rejections: auditSamples(natural.multifact.filter((c) => !selectedIds.has(c.row.id)))
    .map((c) => ({ ...c, conflicts_with: allRows.filter((kept) => kept.run === c.id.split('/')[0]
      && Math.abs(kept.tick - Number(c.id.split('/')[1])) < 30).map((kept) => kept.row.id) })),
  findings: [
    'An attack must intercept the inbound threat before fighter contact. Cancelling it later, or trading hits, does not pass.',
    'A block that breaks on a single blocked hit counts as a pass. Fire-run blocks are ungraded where later hits are unresolved.',
    'The engine classifies Freeze’s ice ball as normal and still applies B6 against convertible balls. The ice ball keeps flying while our converted ball is sent back.',
    'The observed log check compares the played option’s pass or fail against its engine verdict. Its coverage excludes reflex intervention, pre-existing commitments and picks without a comparable outcome.',
    'Synthetic spacing also reserves val_prior, all flips-dev variants, split.test and available counterfactual IDs.',
  ],
  before_lock: { baseline_eval_only_run: false, wait_only_max: { clash: 0.25, multifact: 0.5 }, ungraded_pick_share_max: 0.15 },
  open_questions: ['Can arenas be recovered for the val runs whose judgement files contain no logged arena?'],
};
writeFileSync(join(buildDir, 'build-probes-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(report, null, 2));
if (!parity.compared || parity.mismatches.length) throw new Error('Val render parity failed');
if (verification.rate == null || verification.rate > verification.max_rate) throw new Error('Clean natural engine-vs-log check failed');
for (const [suite, list] of Object.entries(output)) {
  const lines = list.map(({ row }) => JSON.stringify(row));
  writeFileSync(join(buildDir, SUITES[suite].file), lines.length ? lines.join('\n') + '\n' : '', 'utf8');
}
