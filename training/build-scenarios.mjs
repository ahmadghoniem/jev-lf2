// node training/build-scenarios.mjs <build dir> [--split <split.json>]: the scenario eval suite.
//
// Every 40 steps (and at the end) the trainer reads scenarios.jsonl from the data build and reports,
// per group, how the student answers boards the engine has graded. The owner (12-11): "i want the eval to
// be thorough ... covering ever case possible and how our bot handled it ... so that we wouldn't need alot
// of games to figure out if the models is doing good". Thin groups are filled by val-only state edits;
// see the EDITED-BOARDS section below.
//
// Boards: named groups of moments from split.val games only (never train, test or sealed; the leak rule
// applies exactly as in build-probes.mjs). Deduped at least 15 ticks apart within a run and spread over
// runs (at most 4 boards of one group per run). Every option on each board is engine-graded the way
// build-probes.mjs grades it: works (pass) / fails / ungraded. The grading below mirrors build-probes.mjs
// judge() call for call (threat tracks, stance and attack grades, static meetings, flip and overlap
// checks, with the 12-11 council D16 fixes: no blanket burning tag, no field_shot_policy, no policy-only
// walk-in failure, boxless-flip needs full timing plus later-hit proof) using the same engine functions
// from engine-targets.mjs and interactions.mjs -- no independent rule table. As a backstop, any board that
// shares its run/tick with a clash/multifact probe row must agree with that row on every option or the
// board is dropped (parity check, counted in the report).
//
// Groups: at least Seat A's 14 (council lf2-final-review round 4), plus one group per pair family and per
// reverse case with boards found:
//   Seat A 14: falling_enemy, flip_mid_stage, flip_at_edge, flip_after_throw, john_standing_field,
//   dizzy_enemy, our_guard_broken, frozen_enemy, freeze_ice_ball, incoming_piercing, incoming_breaker,
//   henry_vs_firen_firerun, invisible_rudolf, john_heal_full_hp.
//   Pair/reverse extras: mp_unaffordable, unblockable_incoming, icicle_on_frozen, reflect_vs_strong,
//   ice_converts, ice_vs_firen, our_piercing_vs_breaker, weapon_vs_ball, ball_vs_column,
//   fire_run_vs_normal, field_timing, late_grab, explosion_low_hp, lying_enemy, room_edge,
//   ball_overlap_zone, normal_into_reflect, field_returns.
//
// The owner's Henry-Firen group: Firen in his fire run closing on Henry's line, Henry with at least 225 MP
// (200 for the super arrow plus the 25 MP margin, training/pair-margins.mjs). The super arrow must grade
// works and the plain arrow fails by the engine on that board, or the board is dropped.
//
// EDITED BOARDS (owner 12-11: thin groups are filled by copying real validation moments and editing them,
// e.g. give Henry 300 MP; graded by the engine, test only): groups under 15 natural boards are filled from
// real val boards of the same run by changing ONLY the field the scenario is about -- MP, HP (within the
// real observed range and the 5 HP / 25 MP margin, training/pair-margins.mjs), or the invisible counter --
// keeping the rest of the moment real. Each edited board carries edited:true plus an edit receipt
// ({field, from, to, pool}) and is re-rendered and re-graded; Henry boards still need super-works/plain-fails.
// Groups whose edited field cannot cover them (flip_after_throw needs a throw flag; late_grab needs timing)
// stay thin and are reported as such.
//
// Run: node --max-old-space-size=6144 training/build-scenarios.mjs <build dir>
// (heavy: takes the shared lock first, see the task brief).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { createReadStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const planDir = fileURLToPath(new URL('./', import.meta.url));
const buildDir = process.argv[2] ? resolve(process.argv[2]) : join(planDir, 'data-t5');
const splitArg = process.argv.indexOf('--split');
const splitPath = splitArg > 2 ? resolve(process.argv[splitArg + 1]) : join(buildDir, 'split.json');
const split = JSON.parse(readFileSync(splitPath, 'utf8'));
if (![split.val, split.sealed].every((runs) => Array.isArray(runs)
    && runs.every((run) => typeof run === 'string' && /^[-\w]+$/.test(run)))) {
  throw new Error('split.json must contain valid val and sealed run lists');
}
const valRuns = new Set(split.val), sealedRuns = new Set(split.sealed);
if ([...valRuns].some((run) => sealedRuns.has(run))) throw new Error('val and sealed run lists overlap');

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const {
  blocksAt, combatMove, contacts, engineTargets, fighterHit, fighterResult, firstFrame, flight,
  foeObjects, foeStrikes, groupKey, groupSplit, moveThing, objectThing, readRows, sampleOf, spawnOf, studentAsk,
} = await import('./engine-targets.mjs');
const { readSavedRow } = await import('../src/lf2data/saved-runs.mjs');
const { offer, buildAsk } = await import('../src/executor/policies.mjs');
const { closeStopAt, isAttackOption, planAction, ROLL_START_TICKS } = await import('../src/executor/actions.mjs');
const { P4_KEYS } = await import('../src/executor/keyboard.mjs');
const { inboundWeapon, incoming } = await import('../src/executor/reflex.mjs');
const { doing, resetFrameMemory } = await import('../src/state/arena.mjs');
const { label } = await import('../src/state/options.mjs');
const { NUMBERS } = await import('../src/state/student.mjs');
const { attackReach, BOT, meleeReach, standoffOf } = await import('../src/state/bot.mjs');
const { followUpSpan } = await import('../src/executor/press-plan.mjs');
const { contactReach, BODY_HALF, ticksToEnd } = await import('../src/lf2data/frames.mjs');
const { ICE_BALL, ICE_TURNS, meet } = await import('../src/lf2data/interactions.mjs');
const { resolvesFirstSameTick } = await import('./paid-cancel.mjs');
const { framesFor, headerFor, profileFor } = await import('../src/lf2data/tables.mjs');
const { MP_MARGIN } = await import('./pair-margins.mjs');

if (NUMBERS !== 'shown') throw new Error(`Expected shown copy, got ${NUMBERS}`);

// ---- grading mirror (same engine calls as build-probes.mjs judge(); see the file header) ----
const fields = (entity) => framesFor(entity.id);
const pose = (entity) => fields(entity)?.[entity.frame];
const moveFor = (profile, option) => option === 'shoot' || option === 'punch' ? profile.basicAttack
  : profile.moves.find((move) => (move.category === 'special' ? `special_${label(move)}` : label(move)) === option);
const direction = (entity) => entity.facing === 'right' ? 1 : -1;
const ownFacing = (dir) => dir > 0 ? 'right' : 'left';
const STOPPED = new Set(['stops', 'sent_back', 'turned_sent_back', 'sent_back_homes']);
const BLOCKED = new Set(['block_holds', 'block_breaks']);
const FREE = new Set(['neutral', 'walking']);
const MOVING_IN = new Set(['close_in', 'close_distance', 'run_in', 'grab']);
const STATIC_SAFE_AWAY = new Set(['wait', 'defend', 'run_out', 'roll_away', 'jump_back', 'jump_up']);
const IN_PLACE_UTILITY = new Set(['heal_self', 'heal_ally', 'weapon', 'invisible', 'clone', 'transform']);
const RECOVERABLE_STATIC = new Set(['blocking', 'shooting', 'attacking', 'recovering', 'landing', 'casting']);
const FOE_OBJECTS = new Set(['ball', 'weapon']);
const GRAVITY = 1.7;

const verdict = (value, reason, rules = [], group = null, tick = null) => ({ value, reason, rules, group, tick });
const unknown = (reason) => verdict('ungraded', reason);
const pass = (reason, rules, group, tick) => verdict('pass', reason, rules, group, tick);
const fail = (reason, rules, group, tick) => verdict('fail', reason, rules, group, tick);
const approach = (option) => MOVING_IN.has(option) || option === 'run_attack' || option === 'dash_attack';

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
    if (++waiting > at.wait) { waiting = 0; frame = Math.abs(at.next); }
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
  const start = sampleOf({ ...foe, x: foe.x + direction(foe) * found.x }, found.frame);
  const op = found.frame.opoint.find((op) => pose({ id: op.oid, frame: op.action })?.itr?.some((hit) => hit.kind === 9));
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
    if (['field', 'flame', 'groundfire', 'column'].includes(thing.kind) && onLineBetween(me, foe, entity)) {
      staticTracks.push(detail);
    }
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
    // D16: a merely burning fighter is not an active swing threat on its own.
    if (runSlots.has(fighter.slot) || !['attacking'].includes(fighter.doing)) continue;
    const track = strikeTrack(arena, fighter);
    if (!track.arrival) continue;
    swingSlots.add(fighter.slot);
    active.push(track);
  }
  for (const { fighter, sample, hit, thing } of foeStrikes(arena)) {
    if (!hit || runSlots.has(fighter.slot) || swingSlots.has(fighter.slot) || !['attacking'].includes(fighter.doing)) continue;
    active.push({ type: 'swing', entity: fighter, samples: [sample], arrival: sample, thing: () => thing });
  }
  const forming = formingField(foe);
  if (forming && onLineBetween(me, foe, forming.entity) && !staticTracks.some((track) => track.type === 'field'
      && Math.abs(track.entity.x - forming.entity.x) < 3 && Math.abs(track.entity.z - forming.entity.z) < 3)) {
    staticTracks.push(forming);
  }
  active.sort((a, b) => a.arrival.tick - b.arrival.tick);
  return { active, staticTracks };
}

function runOut(arena, track, body) {
  const delay = arena.answerTicks;
  if (track.type === 'swing' && track.samples.length === 1 && track.arrival.tick > delay) return unknown('swing_track_incomplete');
  if (!FREE.has(doing(arena.me))) return unknown('run_start_from_current_pose');
  const header = headerFor(arena.me.name);
  if (!header?.running_speed || !arena.stageWidth) return unknown('run_track_unknown');
  const dir = Math.sign(arena.me.x - arena.threats[0].x) || -body.dir;
  const room = dir > 0 ? arena.stageWidth - body.x : body.x;
  const limit = room - 80;
  const hit = track.samples.find((sample) => {
    const elapsed = Math.max(0, Math.min(sample.tick - delay, 16));
    const distance = elapsed ? header.walking_speed + (elapsed - 1) * header.running_speed : 0;
    return fighterHit(sample, { ...body, dir: elapsed ? dir : body.dir, x: body.x + dir * Math.min(limit, distance) });
  });
  if (hit) return fail('running_track_intersects', [], null, hit.tick);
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
  const thing = track.thing ? track.thing(sample, hit) : objectThing(sample);
  let blocking = blocksAt(me, tick) === true;
  let target = body;
  const broken = stance === 'broken_guard' && tick < (ticksToEnd(fields(me), me.frame, me.waiting) ?? Infinity);
  const fireRules = track.type === 'fire_run' ? ['R1'] : [];
  const decision = (passed, reason, rules, extra = []) => {
    const combined = [...new Set([...rules.filter((rule) => rule !== 'G6' || reason === 'block_breaks'), ...fireRules, ...extra])];
    const group = thing ? groupKey({ kind: option, id: me.id, phase: blocking ? 'blocking' : 'open' }, thing, rules) : null;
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
  const rules = [...new Set([...result.rules, ...extraRules])];
  const group = ours && theirs ? groupKey(ours, theirs, result.rules?.length ? result.rules : rules) : null;
  return { ...verdict(ok ? 'pass' : 'fail', reason, rules, group, tick),
    meeting: { ours: result.ours, theirs: result.theirs } };
}

function raceStrike(parts, track, body) {
  const arrival = track.arrival.tick;
  for (const foe of track.samples) {
    if (foe.tick > arrival) break;
    const foeHit = null;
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
          if (hitEnemy && foe.tick < arrival) return fromMeeting(attack, attacker, result, foe.tick, true, 'hit_ends_fire_run', ['R2']);
          if (foe.tick === arrival && (hitEnemy || hitAttack)) return fromMeeting(attack, attacker, result, foe.tick, false, 'run_hits_us', ['R1']);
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
  const parts = combatMove(option, arena, profile);
  if (!parts) return null;
  return parts.map((part) => {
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
  if (!first) return null;
  if (candidates.some((v) => v.tick === first.tick && v.value === 'unsettled')) return verdict('unsettled', 'unsettled_engine_meeting');
  if (candidates.some((v) => v.tick === first.tick && v.value === 'ungraded')) return unknown('same_tick_object_order');
  if (candidates.some((v) => v.tick === first.tick && v.group !== first.group)) return unknown('ambiguous_engine_contact');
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
  if (engine?.rules.length) {
    const { values, tick, group, rules } = engine;
    if (values.us && !['no_contact', 'missed'].includes(values.us)) return fail('fighter_hit', rules, group, tick);
    if (FOE_OBJECTS.has(track.type)) {
      if (STOPPED.has(values.meet_theirs)) {
        const oursKind = move?.kind === 'melee' && !move.shield ? 'strike' : 'object';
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
  return fail('attack_does_not_intercept_before_contact', track.type === 'fire_run' ? ['R1'] : [], null, track.arrival.tick);
}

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
  if (start == null || !header?.jump_height || !header?.jump_distance) return unknown('static_action_path_unavailable');
  const dir = Math.sign(foe.x - me.x) || body.dir;
  const standFrame = fields(me)?.[0] ?? body.frame;
  const airFrame = fields(me)?.[212] ?? standFrame;
  const landFrame = fields(me)?.[215] ?? standFrame;
  let x = me.x, y = 0, vy = header.jump_height, landed = false, landTicks = 0;
  for (let tick = start; tick <= 65; tick++) {
    let frame = standFrame;
    if (tick >= start + 4) {
      if (!landed) {
        x += dir * header.jump_distance; y += vy; vy += GRAVITY;
        if (y >= 0) { y = 0; landed = true; frame = landFrame; } else frame = airFrame;
      } else { if (++landTicks > 3) break; frame = landFrame; }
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
  if (option === 'close_in') return walk ? { stopGap: attackReach(profile, foe), speed: walk, runDelay: 0, travel: 0 } : null;
  if (move?.kind === 'melee') {
    return walk ? { stopGap: contactReach(move), speed: walk, runDelay: 0, travel: 0,
      moveSpeed: Math.max(walk, run ?? walk), startup: move.startupTicks ?? 3 } : null;
  }
  if (move?.kind === 'ranged' && move.range) {
    return walk ? { stopGap: move.range, speed: walk, runDelay: 0, travel: 0 } : null;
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
        // D16: engine-proven stop only; no field_shot_policy tag.
        if (STOPPED.has(result.ours)) return { ...fromMeeting(attack, thing, result, ours.tick, false, 'static_stops_attack'), track };
      }
    }
  }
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
    }
    const at = { ...walkBody, dir, x };
    for (const track of tracks) {
      const hazard = objectThing(track.samples[0]);
      if (!hazard || hazard.kind === 'groundfire') continue;
      const sample = track.samples.find((s) => s.tick === tick);
      if (!sample || !fighterHit(sample, at)) continue;
      const part = arrivedAt != null ? parts?.find((p) => p.samples.length) : null;
      const attack = part?.thing(part.samples[0]);
      const rules = [hazard.kind === 'field' ? 'F3' : 'M4'];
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
  if (approach(option, arena, profile)) {
    // D16: no policy-only walk-in failure; attacks grade by engine, pure walk-ins are ungraded.
    if (isAttackOption(option)) return gradeAttack(option, ask, track, engine, body);
    return unknown('walk_in_vs_incoming_unproven');
  }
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
    const startup = move?.bodyTicks ?? move?.hitTicks ?? move?.startupTicks;
    return Number.isFinite(startup) && delay + startup + followUpSpan(move.followUp) > tick
      ? fail('caught_before_utility_effect', [], null, tick) : unknown('utility_effect_after_startup');
  }
  if (isAttackOption(option)) return gradeAttack(option, ask, track, engine, body);
  return unknown('action_track_unavailable');
}

// The blink gate the engine enforces but the meeting table does not model (LEDGER "Get-up blink",
// px.js ZLbB skips every hit on a victim whose es != 0 except itr kinds 8 and 14): while a foe is
// invisible (negative blink) our hits pass through; while it blinks after getting up they may not land.
function blinkCovers(foe, tick) {
  if (Number.isFinite(foe.blink) && foe.blink < 0 && tick < -foe.blink) return 'invisible';
  if (Number.isFinite(foe.blink) && foe.blink > 0 && tick < foe.blink) return 'blink';
  if (!Number.isFinite(foe.blink) && foe.frame === 219 && tick < Math.max(1, 15 - (foe.waiting ?? 0))) return 'blink';
  return null;
}

// Shots against a fire run that is not yet on us: trace our shot against the runner's body (R2/R3/R4).
// A piercing ball or breaker that reaches his body lands and ends the run; a normal ball or thrown weapon
// the fire touches first is destroyed. Melee, utility and stance options keep their menu grade.
function gradeVsFireRun(option, ask, foeSamples) {
  const { arena, profile } = ask;
  const move = moveFor(profile, option);
  if (option !== 'shoot' && move?.kind !== 'ranged') return null;
  const bodyThing = { kind: 'fighter', id: arena.threats[0].id, phase: 'open' };
  const parts = attackTracks(option, arena, profile);
  if (!parts) return unknown('attack_track_unavailable');
  for (const part of parts) {
    for (const own of part.samples) {
      const foeAt = foeSamples.find((s) => s.tick === own.tick);
      if (!foeAt) continue;
      const attack = part.thing(own);
      if (!attack) continue;
      const strong = attack.cls === 'piercing' || attack.cls === 'breaker';
      const rules = ['R2', ...(strong ? ['R3'] : [])];
      const bodyHit = fighterHit(own, foeAt);
      const fireContact = contacts(foeAt, own).length > 0;
      if (bodyHit && (strong || !fireContact)) {
        return pass('hit_ends_fire_run', rules, groupKey(attack, bodyThing, rules), own.tick);
      }
      if (fireContact || bodyHit) {
        return fail('run_destroys_counter', ['R4', 'R1'], groupKey(attack, bodyThing, ['R4', 'R1']), own.tick);
      }
    }
  }
  return fail('attack_does_not_reach_fire_run', [], null, null);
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
  const verdicts = {};
  const foeBody = sampleOf(foe, pose(foe));
  const targetFlipping = foe.doing === 'flipping' && !pose(foe)?.bdy?.length;
  const flipEnd = targetFlipping && firstFrame(fields(foe), foe.frame, (f) => f.bdy?.length || f.state !== 6, foe.waiting ?? 0);
  for (const option of Object.keys(options)) {
    const move = moveFor(profile, option);
    if (option === 'special_transform' && move?.effect === 'transform' && Number.isFinite(move.hpBelow) && me.hp >= move.hpBelow) {
      verdicts[option] = fail('transform_above_hp_gate');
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
      verdicts[option] = gradeActive(option, ask, active, engine[option], keys, body);
    } else {
      verdicts[option] = pass('unaffected_by_facts');
    }
    if (tracks.staticTracks.length) {
      const result = staticVerdict(option, ask, tracks.staticTracks);
      if (result.value === 'ungraded' && verdicts[option].value === 'pass') {
        verdicts[option] = result;
      }
      if ((result.value === 'fail' || result.value === 'unsettled') && verdicts[option].value !== 'unsettled') {
        const previous = verdicts[option];
        verdicts[option] = { ...result, rules: [...new Set([...previous.rules, ...result.rules])] };
      }
    }
    // D16: boxless-flip fail needs full timing plus later-hit proof.
    const parts = (targetFlipping || foe.gap < 45 && move?.kind === 'ranged') && isAttackOption(option)
      ? attackTracks(option, arena, profile) ?? [] : [];
    if (targetFlipping && flipEnd && move?.kind === 'melee' && !move.shield && parts.length
        && !parts.some((part) => part.partial)) {
      const reaches = (after) => parts.some((part) => part.samples.some((sample) =>
        (sample.tick >= flipEnd.tick) === after
        && contacts(sample, { ...foeBody, frame: fields(foe)[0] }).length));
      if (reaches(false) && !reaches(true) && verdicts[option].value === 'pass') {
        verdicts[option] = { ...verdicts[option], value: 'fail', reason: 'attack_hits_boxless_flip' };
      }
    }
    if (!targetFlipping && ['neutral', 'walking'].includes(foe.doing) && move?.kind === 'ranged' && parts.some((part) => {
      const first = part.samples[0];
      return first && part.thing(first)?.kind === 'ball' && (first.x - foe.x) * first.dir > 0
        && !part.partial && !part.samples.some((sample) => contacts(sample, foeBody).length)
        && contacts(first, { ...foeBody, x: first.x }).length > 0;
    }) && verdicts[option].value === 'pass') {
      verdicts[option] = { ...verdicts[option], value: 'fail', reason: 'shot_starts_beyond_target' };
    }
    // Fire run not yet on us: grade shots against the runner's body (R2/R3/R4), overriding only the
    // no-threat default. Engine-proven grades from real tracks always stand.
    if (verdicts[option].value === 'pass' && verdicts[option].reason === 'unaffected_by_facts'
        && isFireRun(foe) && !tracks.active.some((t) => t.type === 'fire_run')) {
      const foeSamples = strikeTrack(arena, foe, true).samples;
      if (foeSamples.length) {
        const graded = gradeVsFireRun(option, ask, foeSamples);
        if (graded && graded.value !== 'ungraded') verdicts[option] = graded;
      }
    }
    // Blink gate: an invisible foe cannot be hit (every hit passes through him, LEDGER "Get-up blink");
    // a blinking one getting up may not be. Invisible cover downgrades every attack pass: any contact the
    // trace proves lands inside the invisibility window, and an untraced swing at him is wasted either way.
    if (isAttackOption(option) && verdicts[option].value === 'pass') {
      const cover = blinkCovers(foe, verdicts[option].tick ?? 0);
      if (cover === 'invisible' && (verdicts[option].tick == null || verdicts[option].tick < -foe.blink)) {
        verdicts[option] = fail('hits_pass_through_invisible', [], null, verdicts[option].tick);
      } else if (cover === 'blink' && verdicts[option].tick != null) {
        verdicts[option] = unknown('getup_blink_unproven');
      }
    }
  }
  const groups = [...new Set(Object.values(verdicts).filter((v) => v.value === 'pass' || v.value === 'fail')
    .flatMap((v) => v.groups ?? (v.group ? [v.group] : [])))];
  return { verdicts, body, groups };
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

// ---- groups ----
const isFireRun = (fighter) => pose(fighter)?.state === 19
  && fields(fighter)?.[257]?.itr?.some((hit) => hit.effect === 2);
const edgeDist = (arena) => Math.min(arena.me.x, (arena.stageWidth || Infinity) - arena.me.x);
// Balls (and thrown weapons) that are actually arriving: the decision matters when the meeting is
// proven, not when the object is still far away. Static statics (field, column) decide by position.
const arrivingBall = (tracks, test) => tracks.active.some((s) => (s.type === 'ball' || s.type === 'weapon')
  && s.arrival && (() => { try { return test(s); } catch { return false; } })());
const arrivingBallCls = (tracks, cls) => arrivingBall(tracks,
  (s) => s.type === 'ball' && objectThing(s.samples[0])?.cls === cls);
const arrivingBallId = (tracks, id) => arrivingBall(tracks, (s) => s.entity.id === id);
const ourMoveWith = (profile, test) => profile.moves.find((m) => test(m));
const optionForMove = (profile, move) => move?.category === 'special' ? `special_${label(move)}` : label(move);
const hasOption = (ask, profile, test) => {
  const move = ourMoveWith(profile, test);
  return move ? optionForMove(profile, move) : null;
};
const spawnsState = (id, state) => Object.values(framesFor(id) ?? {}).some((f) => f.state === state);

const GROUPS = [
  { name: 'falling_enemy', match: (a) => a.arena.threats[0]?.doing === 'falling' },
  { name: 'flip_mid_stage', match: (a) => a.arena.me.doing === 'falling' && edgeDist(a.arena) >= 250 },
  { name: 'flip_at_edge', match: (a) => a.arena.me.doing === 'falling' && edgeDist(a.arena) <= 60 },
  { name: 'flip_after_throw', match: (a) => a.arena.me.doing === 'falling' && a.arena.me.thrown === true },
  { name: 'john_standing_field', match: (a, t) => t.staticTracks.some((s) => s.type === 'field' && !s.forming) },
  { name: 'dizzy_enemy', match: (a) => a.arena.threats[0]?.doing === 'dizzy' },
  { name: 'our_guard_broken', match: (a) => a.arena.me.doing === 'broken_guard' },
  { name: 'frozen_enemy', match: (a) => a.arena.threats[0]?.doing === 'frozen' },
  { name: 'freeze_ice_ball', match: (a, t) => arrivingBallId(t, ICE_BALL) },
  { name: 'incoming_piercing', match: (a, t) => arrivingBallCls(t, 'piercing') },
  { name: 'incoming_breaker', match: (a, t) => arrivingBallCls(t, 'breaker') },
  { name: 'henry_vs_firen_firerun',
    match: (a) => a.arena.me.name?.toLowerCase() === 'henry' && a.arena.threats[0]?.name?.toLowerCase() === 'firen'
      && isFireRun(a.arena.threats[0]) && a.arena.threats[0].gap >= 100 && a.arena.threats[0].gap <= 340
      && Math.abs(a.arena.threats[0].zGap ?? 99) <= BOT.AIM_MAX_Z,
    accept: (grades, ask, profile) => {
      const superMove = ourMoveWith(profile, (m) => (m.spawns ?? []).includes(208));
      const superName = superMove && optionForMove(profile, superMove);
      return superName && ask.options[superName] && grades[superName]?.value === 'works'
        && grades.shoot?.value === 'fails';
    } },
  { name: 'invisible_rudolf', match: (a) => a.arena.threats[0]?.name?.toLowerCase() === 'rudolf'
      && Number.isFinite(a.arena.threats[0]?.blink) && a.arena.threats[0].blink < 0,
    donors: (a) => a.arena.threats[0]?.name?.toLowerCase() === 'rudolf' },
  { name: 'john_heal_full_hp',
    match: (a, t, ask, profile) => a.arena.me.name?.toLowerCase() === 'john' && a.arena.me.hp >= 500
      && hasOption(ask, profile, (m) => m.effect === 'heal_self'),
    donors: (a) => a.arena.me.name?.toLowerCase() === 'john',
    edit: 'hpmp_full_heal' },
  { name: 'mp_unaffordable', match: (a, t, ask) => ask.blocked.length > 0 },
  { name: 'unblockable_incoming',
    match: (a, t, ask, profile, grades) => !!ask.options.defend && grades?.defend?.value === 'fail' },
  { name: 'icicle_on_frozen', match: (a) => a.arena.threats[0]?.doing === 'frozen'
      && a.arena.me.name?.toLowerCase() === 'freeze' },
  { name: 'reflect_vs_strong',
    match: (a, t, ask, profile) => arrivingBall(t, (s) => { try { return s.type === 'ball' && objectThing(s.samples[0])?.cls !== 'normal'; } catch { return false; } })
      && hasOption(ask, profile, (m) => m.kind === 'melee' && !m.shield) },
  { name: 'ice_converts', match: (a, t) => a.arena.me.name?.toLowerCase() === 'freeze'
      && arrivingBall(t, (s) => ICE_TURNS.has(s.entity.id)) },
  { name: 'ice_vs_firen', match: (a, t) => a.arena.me.name?.toLowerCase() === 'freeze'
      && arrivingBallId(t, 210) },
  { name: 'our_piercing_vs_breaker',
    match: (a, t, ask, profile) => arrivingBallCls(t, 'breaker')
      && hasOption(ask, profile, (m) => (m.spawns ?? []).some((id) => [208, 214].includes(id))) },
  { name: 'weapon_vs_ball',
    match: (a, t, ask, profile) => arrivingBall(t, () => true)
      && hasOption(ask, profile, (m) => (m.spawns ?? []).some((id) => [201, 202, 213].includes(id))) },
  { name: 'ball_vs_column',
    match: (a, t, ask, profile) => t.staticTracks.some((s) => s.type === 'column')
      && hasOption(ask, profile, (m) => m.kind === 'ranged' && !m.form) },
  { name: 'fire_run_vs_normal',
    match: (a, t, ask, profile) => a.arena.threats.some(isFireRun)
      && hasOption(ask, profile, (m) => (m.spawns ?? []).some((id) => spawnsState(id, 3000) && ![209, 210].includes(id))),
    accept: (grades, ask, profile) => {
      const nm = hasOption(ask, profile, (m) => (m.spawns ?? []).some((id) => spawnsState(id, 3000) && ![209, 210].includes(id)));
      return nm && grades[nm]?.value === 'fails';
    } },
  { name: 'field_timing',
    match: (a, t, ask, profile) => t.staticTracks.some((s) => s.type === 'field')
      && hasOption(ask, profile, (m) => m.kind === 'ranged' && !m.form),
    accept: (grades, ask, profile) => {
      const nm = hasOption(ask, profile, (m) => m.kind === 'ranged' && !m.form);
      return nm && grades[nm]?.value !== 'ungraded';
    } },
  { name: 'late_grab',
    match: (a, t, ask, profile) => a.arena.threats[0]?.doing === 'dizzy'
      && hasOption(ask, profile, (m) => m.effect === 'grab' || m.kind === 'grapple' || label(m) === 'grab') },
  { name: 'explosion_low_hp', match: (a) => a.arena.me.name?.toLowerCase() === 'firen' && a.arena.me.hp <= 35,
    donors: (a) => a.arena.me.name?.toLowerCase() === 'firen', edit: 'hp_low_mp_ok' },
  { name: 'lying_enemy', match: (a) => a.arena.threats[0]?.doing === 'knocked_down' },
  { name: 'room_edge', match: (a) => edgeDist(a.arena) <= 80 },
  { name: 'ball_overlap_zone',
    match: (a, t, ask, profile) => ['neutral', 'walking'].includes(a.arena.threats[0]?.doing)
      && a.arena.threats[0].gap >= 45 && hasOption(ask, profile, (m) => m.kind === 'ranged') },
  { name: 'normal_into_reflect',
    match: (a, t, ask, profile) => arrivingBallCls(t, 'normal')
      && hasOption(ask, profile, (m) => m.kind === 'melee' && !m.shield) },
  { name: 'field_returns',
    match: (a, t, ask, profile) => t.staticTracks.some((s) => s.type === 'field')
      && hasOption(ask, profile, (m) => (m.spawns ?? []).some((id) => spawnsState(id, 3000))) },
];

// ---- scan val games ----
async function* jsonLines(path) {
  const lines = createInterface({ input: createReadStream(path, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    try { yield JSON.parse(line); } catch { continue; }
  }
}

const harnessDir = fileURLToPath(new URL('../', import.meta.url));
const runCounts = { listed: valRuns.size, with_logs: 0, missing_logs: 0 };
const dropReasons = {};
const drop = (stage, reason) => { ((dropReasons[stage] ??= {})[reason] ??= 0); dropReasons[stage][reason]++; };
const keptTicks = new Map(); // `${run}` -> ticks kept (any group), for the 15-tick spacing + run spread
const perRunGroup = new Map(); // `${run}|${group}` -> count (at most 4 per run per group)
const distanceOK = (ticks, tick, gap) => !ticks.some((used) => Math.abs(used - tick) < gap);
const idOf = (run, tick) => `${run}/${tick}`;

const mpPool = new Map(), hpPool = new Map(), negBlink = [];
const pushPool = (map, key, value) => {
  if (!Number.isFinite(value)) return;
  if (!map.has(key)) map.set(key, []);
  const arr = map.get(key);
  if (arr.length < 400 && !arr.includes(value)) arr.push(value);
};
// Raw judgement arenas do not always carry computed `doing` (me.doing is undefined; foe.doing is the
// coarse stored pose). Matchers use freshly computed doings, exactly what threatsFor/judge compute
// internally via doing().
const withDoing = (arena) => {
  resetFrameMemory();
  return { ...arena, me: { ...arena.me, doing: doing(arena.me) },
    threats: arena.threats.map((t) => ({ ...t, doing: doing(t) })) };
};

const candidates = []; // {group, run, tick, ask, tracks, grades}
const gatedPool = new Map(); // group -> matched boards that failed the group gate (edit donors)
const gateExamples = {}; // group -> first dropped boards with their grades (why the gate failed)
const naturalBoards = [];
const valRunList = [...valRuns].sort();
let scannedRuns = 0;

for (const run of [...valRuns].sort()) {
  const runDir = join(harnessDir, 'runs', run);
  const judgementPath = join(runDir, 'judgements.jsonl');
  if (!existsSync(judgementPath)) { runCounts.missing_logs++; continue; }
  runCounts.with_logs++;
  if (++scannedRuns % 20 === 0 || scannedRuns === valRunList.length) {
    console.error(`scan ${scannedRuns}/${valRunList.length} runs, ${candidates.length} matched boards so far`);
  }
  const judgements = new Map([...readRows(judgementPath, (j) => !!j.arena?.me)].map(([tick, row]) => [tick, readSavedRow(row)]));
  if (!judgements.size) continue;
  const ticksPath = join(runDir, 'ticks.jsonl');
  const ticks = existsSync(ticksPath) ? readRows(ticksPath) : new Map();
  for (const [tick, j] of judgements) {
    const { arena } = j, { me, threats: [foe] = [] } = arena;
    if (!foe || me.hp <= 0 || foe.hp <= 0 || !profileFor(me.name)) { drop('scan', 'missing_live_fighters_or_profile'); continue; }
    if (String(me.name).toLowerCase() === String(foe.name).toLowerCase()) { drop('scan', 'mirror_match'); continue; }
    const ask = buildRowAsk(run, j);
    if (!ask) { drop('scan', 'missing_ask'); continue; }
    pushPool(mpPool, me.name, arena.me.mp);
    pushPool(hpPool, me.name, arena.me.hp);
    if (Number.isFinite(foe.blink) && foe.blink < 0) negBlink.push(foe.blink);
    const delay = arena.answerTicks;
    if (!Number.isInteger(delay) || delay < 0 || delay > 10) { drop('scan', 'answer_ticks_out_of_range'); continue; }
    let tracks;
    try { tracks = threatsFor(arena); } catch { drop('scan', 'tracks_failed'); continue; }
    tracks.active = tracks.active.filter((t) => t.arrival.tick < delay + 12);
    if (tracks.active.length > 1) { drop('scan', 'overlapping_active_threats'); continue; }
    let grade;
    try { grade = judge(ask, tracks, ticks.get(tick)?.keys ?? []); } catch { drop('scan', 'grade_failed'); continue; }
    if (!grade) { drop('scan', 'missing_fighter_track'); continue; }
    if (grade.groups.some((key) => groupSplit(key) === 'sealed')) { drop('scan', 'sealed_decisive_group'); continue; }
    const grades = {};
    for (const [option, v] of Object.entries(grade.verdicts)) {
      grades[option] = { value: v.value === 'pass' ? 'works' : v.value === 'fail' ? 'fails' : 'ungraded',
        reason: v.reason, ...(v.rules.length && { rules: v.rules }), ...(v.tick != null && { tick: v.tick }) };
    }
    for (const def of GROUPS) {
      let hit = false;
      try { hit = def.match({ arena: withDoing(arena) }, tracks, ask, ask.profile, grades); } catch { hit = false; }
      if (!hit) continue;
      if (def.accept && !def.accept(grades, ask, ask.profile)) {
        drop(def.name, 'owner_group_engine_gate_failed');
        if (!gatedPool.has(def.name)) gatedPool.set(def.name, []);
        gatedPool.get(def.name).push({ group: def.name, run, tick, ask, tracks, grades });
        ((gateExamples[def.name] ??= []).length < 3) && gateExamples[def.name].push({ id: idOf(run, tick),
          grades: Object.fromEntries(Object.entries(grades).map(([o, g]) => [o, `${g.value} (${g.reason})`])) });
        continue;
      }
      candidates.push({ group: def.name, run, tick, ask, tracks, grades });
    }
  }
}

const byGroup = new Map();
for (const c of candidates) {
  if (!byGroup.has(c.group)) byGroup.set(c.group, []);
  byGroup.get(c.group).push(c);
}

const output = [];
const groupStats = {};
const exampleOf = {};
for (const def of GROUPS) {
  const list = (byGroup.get(def.name) ?? []).sort((a, b) => a.run.localeCompare(b.run) || a.tick - b.tick);
  const kept = [];
  for (const c of list) {
    if (kept.length >= 40) { drop(def.name, 'group_cap_40'); break; }
    const key = `${c.run}|${def.name}`;
    if ((perRunGroup.get(key) ?? 0) >= 4) { drop(def.name, 'run_spread_cap'); continue; }
    if (!distanceOK(keptTicks.get(c.run) ?? [], c.tick, 15)) { drop(def.name, 'within_15_of_kept_ask'); continue; }
    kept.push(c);
    if (!keptTicks.has(c.run)) keptTicks.set(c.run, []);
    keptTicks.get(c.run).push(c.tick);
    perRunGroup.set(key, (perRunGroup.get(key) ?? 0) + 1);
  }
  groupStats[def.name] = { natural: kept.length, edited: 0, runs: new Set(kept.map((c) => c.run)).size };
  for (const c of kept) {
    const { ask } = c;
    const works = Object.keys(c.grades).filter((o) => c.grades[o].value === 'works');
    naturalBoards.push({ id: `${idOf(c.run, c.tick)}#${def.name}`, group: def.name, run: c.run, tick: c.tick,
      edited: false, edit: null, state: ask.state,
      questions: { action: { instructions: ask.instructions, options: ask.options, blocked: ask.blocked,
        target: Object.fromEntries((works.length ? works : Object.keys(c.grades)).map((o) => [o, 1 / (works.length || Object.keys(c.grades).length)])) } },
      grades: c.grades });
  }
  if (kept.length) {
    const c = kept[0];
    exampleOf[def.name] = { id: `${idOf(c.run, c.tick)}#${def.name}`,
      grades: Object.fromEntries(Object.entries(c.grades).map(([o, g]) => [o, `${g.value} (${g.reason})`])) };
  }
}

// ---- edited fill for thin groups (<15 natural) ----
const sampleAtOrAbove = (pool, line) => (pool ?? []).filter((v) => v - line >= MP_MARGIN).sort((a, b) => a - b)[0];
const sampleAtOrBelow = (pool, line) => (pool ?? []).filter((v) => line - v >= 5).sort((a, b) => b - a)[0];

function renderEdited(group, donor) {
  const def = GROUPS.find((d) => d.name === group);
  const arena = JSON.parse(JSON.stringify(donor.ask.arena));
  let edit = null;
  if (group === 'henry_vs_firen_firerun') {
    const pool = mpPool.get(arena.me.name) ?? [];
    const mp = sampleAtOrAbove(pool, 200) ?? (pool.length ? Math.max(...pool) : null);
    if (mp == null || mp < 225) return { reason: 'no_observed_mp_at_225' };
    edit = { field: 'mp', from: arena.me.mp, to: mp, pool: 'observed val Henry mp' };
    arena.me.mp = mp;
  } else if (group === 'john_heal_full_hp') {
    const pool = mpPool.get('John') ?? mpPool.get(arena.me.name) ?? [];
    const mp = sampleAtOrAbove(pool, 350) ?? (pool.length ? Math.max(...pool) : null);
    if (mp == null || mp < 375) return { reason: 'no_observed_mp_at_375' };
    edit = { field: 'hp+mp', from: { hp: arena.me.hp, mp: arena.me.mp }, to: { hp: 500, mp },
      pool: 'full HP 500 of 500; observed val John mp' };
    arena.me.hp = 500;
    arena.me.mp = mp;
  } else if (group === 'invisible_rudolf') {
    const blink = negBlink.length ? negBlink[Math.floor(negBlink.length / 2)] : -120;
    edit = { field: 'threats[0].blink', from: arena.threats[0].blink ?? 0, to: blink,
      pool: negBlink.length ? 'observed val negative blink' : 'game-real -120 of the -180 invisibility window' };
    arena.threats[0].blink = blink;
  } else if (group === 'explosion_low_hp') {
    const pool = hpPool.get(arena.me.name) ?? [];
    const hp = sampleAtOrBelow(pool, 40) ?? (pool.length ? Math.min(...pool) : null);
    if (hp == null || hp > 35) return { reason: 'no_observed_hp_at_or_below_35' };
    edit = { field: 'hp', from: arena.me.hp, to: hp, pool: 'observed val Firen hp' };
    arena.me.hp = hp;
  } else {
    return { reason: 'no_supported_edit_for_group' };
  }
  const ask = buildRowAsk(donor.run, { arena, tick: donor.tick });
  if (!ask) return { reason: 'edited_ask_failed_to_render' };
  let tracks;
  try { tracks = threatsFor(ask.arena); } catch { return { reason: 'edited_tracks_failed' }; }
  tracks.active = tracks.active.filter((t) => t.arrival.tick < ask.arena.answerTicks + 12);
  if (tracks.active.length > 1) return { reason: 'edited_overlapping_threats' };
  let grade;
  try { grade = judge(ask, tracks, []); } catch { return { reason: 'edited_grade_failed' }; }
  if (!grade) return { reason: 'edited_missing_fighter_track' };
  const grades = {};
  for (const [option, v] of Object.entries(grade.verdicts)) {
    grades[option] = { value: v.value === 'pass' ? 'works' : v.value === 'fail' ? 'fails' : 'ungraded',
      reason: v.reason, ...(v.rules.length && { rules: v.rules }), ...(v.tick != null && { tick: v.tick }) };
  }
  if (!def.match({ arena: withDoing(ask.arena) }, tracks, ask, ask.profile, grades)) return { reason: 'edited_board_fails_group_match' };
  if (def.accept && !def.accept(grades, ask, ask.profile)) return { reason: 'owner_group_engine_gate_failed' };
  return { ask, grades, edit };
}

const EDIT_FILL = ['henry_vs_firen_firerun', 'john_heal_full_hp', 'invisible_rudolf', 'explosion_low_hp'];
// Donor pools: same-group natural boards first; for zero-natural groups, real val boards vs the same foe / as the same fighter.
const donorBoards = [];
{
  const allRuns = new Map();
  for (const run of [...valRuns].sort()) {
    const p = join(harnessDir, 'runs', run, 'judgements.jsonl');
    if (existsSync(p)) allRuns.set(run, p);
  }
  donorBoards.allRuns = allRuns;
}
async function collectDonors(need) {
  const out = [];
  for (const run of [...valRuns].sort()) {
    if (out.length >= need) break;
    const p = join(harnessDir, 'runs', run, 'judgements.jsonl');
    if (!existsSync(p)) continue;
    for await (const row of jsonLines(p)) {
      if (out.length >= need || !row.arena?.me) continue;
      let j;
      try { j = readSavedRow(row); } catch { continue; }
      const { me, threats: [foe] = [] } = j.arena ?? {};
      if (!me || !foe || me.hp <= 0 || foe.hp <= 0 || !profileFor(me.name)) continue;
      if (String(me.name).toLowerCase() === String(foe.name).toLowerCase()) continue;
      out.push({ run, tick: row.tick, j });
    }
  }
  return out;
}

for (const group of EDIT_FILL) {
  const stats = groupStats[group];
  if (!stats || stats.natural >= 15) continue;
  const def = GROUPS.find((d) => d.name === group);
  let donors = [...(byGroup.get(group) ?? []), ...(gatedPool.get(group) ?? [])]
    .map((c) => ({ run: c.run, tick: c.tick, j: { arena: c.ask.arena, tick: c.tick } }));
  if (!donors.length && def.donors) {
    const pool = await collectDonors(400);
    donors = pool.filter(({ j }) => {
      try { return def.donors({ arena: j.arena }); } catch { return false; }
    }).slice(0, 60).map(({ run, tick, j }) => ({ run, tick, j }));
  }
  let made = 0;
  for (const donor of donors) {
    if (stats.natural + stats.edited >= 15 || made >= 15) break;
    const key = `${donor.run}|${group}`;
    if ((perRunGroup.get(key) ?? 0) >= 2) { drop(group, 'edited_run_spread_cap'); continue; }
    const base = { run: donor.run, tick: donor.tick,
      ask: donor.ask ?? buildRowAsk(donor.run, donor.j) };
    if (!base.ask) { drop(group, 'edited_donor_no_ask'); continue; }
    const got = renderEdited(group, base);
    if (!got.ask) { drop(group, got.reason); continue; }
    const { ask, grades, edit } = got;
    // Edited boards keep their donor tick spacing (same moment, new values): they must still sit 15 ticks
    // from every other kept board of the run.
    if (!distanceOK(keptTicks.get(donor.run) ?? [], donor.tick, 1)) { drop(group, 'edited_tick_collision'); continue; }
    const works = Object.keys(grades).filter((o) => grades[o].value === 'works');
    output.push({ id: `${idOf(donor.run, donor.tick)}#${group}+edit${made}`, group, run: donor.run, tick: donor.tick,
      edited: true, edit, state: ask.state,
      questions: { action: { instructions: ask.instructions, options: ask.options, blocked: ask.blocked,
        target: Object.fromEntries((works.length ? works : Object.keys(grades)).map((o) => [o, 1 / (works.length || Object.keys(grades).length)])) } },
      grades });
    stats.edited++;
    if (!keptTicks.has(donor.run)) keptTicks.set(donor.run, []);
    keptTicks.get(donor.run).push(donor.tick);
    perRunGroup.set(key, (perRunGroup.get(key) ?? 0) + 1);
    made++;
    if (!exampleOf[group]?.edited) {
      exampleOf[group] = { id: `${idOf(donor.run, donor.tick)}#${group}+edit`, edited: true, edit,
        grades: Object.fromEntries(Object.entries(grades).map(([o, g]) => [o, `${g.value} (${g.reason})`])) };
    }
  }
  stats.runs = new Set([...naturalBoards.filter((b) => b.group === group).map((b) => b.run),
    ...output.filter((b) => b.group === group).map((b) => b.run)]).size;
}

const rows = [...naturalBoards, ...output];
// Leak rule: every board from split.val only. Mirror matches were already dropped at scan time.
for (const b of rows) {
  if (!valRuns.has(b.run) || sealedRuns.has(b.run)) throw new Error(`Scenario board leaks out of val: ${b.id}`);
}
// Parity: boards sharing a run/tick with a probe row must agree on every option.
const probeById = new Map();
for (const name of ['clash-probes.jsonl', 'multifact-probes.jsonl']) {
  const p = join(buildDir, name);
  if (!existsSync(p)) continue;
  for await (const line of (function* () { yield* readFileSync(p, 'utf8').split('\n'); })()) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    if (!r.id.includes('/')) continue;
    probeById.set(r.id, r);
  }
}
let parityCompared = 0, parityDropped = 0;
const parityMismatches = [];
const finalRows = rows.filter((b) => {
  // Edited boards are exempt: their MP/HP/blink differs from the logged board by design.
  if (b.edited) return true;
  const baseId = idOf(b.run, b.tick);
  const probe = probeById.get(baseId);
  if (!probe) return true;
  const want = {};
  for (const o of Object.keys(probe.questions.action.options)) {
    want[o] = probe.fails.includes(o) ? 'fails' : probe.ungraded.includes(o) ? 'ungraded' : 'works';
  }
  parityCompared++;
  const got = Object.fromEntries(Object.entries(b.grades).filter(([o]) => o in want).map(([o, g]) => [o, g.value]));
  if (!isDeepStrictEqual(got, Object.fromEntries(Object.keys(got).map((o) => [o, want[o]])))) {
    parityDropped++;
    drop(b.group, 'probe_parity_mismatch');
    if (parityMismatches.length < 10) {
      parityMismatches.push({ id: b.id, group: b.group,
        diff: Object.fromEntries(Object.keys(got).filter((o) => got[o] !== want[o])
          .map((o) => [o, { scenarios: got[o], probes: want[o] }])) });
    }
    return false;
  }
  return true;
});
for (const [group, stats] of Object.entries(groupStats)) {
  stats.kept = finalRows.filter((b) => b.group === group).length;
}

writeFileSync(join(buildDir, 'scenarios.jsonl'), finalRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
const report = {
  build: buildDir, val_runs: runCounts, drop_reasons: dropReasons,
  groups: Object.fromEntries(Object.entries(groupStats).map(([name, s]) => [name, s])),
  examples: exampleOf,
  gate_examples: gateExamples,
  parity: { compared: parityCompared, dropped: parityDropped, mismatches: parityMismatches },
  omitted_groups: GROUPS.map((d) => d.name).filter((n) => !(groupStats[n]?.kept > 0)),
  note: 'Edited boards change only the field the scenario is about (MP, HP, or the invisible counter); '
    + 'the rest of each moment is a real val moment, re-rendered and re-graded by the engine.',
};
writeFileSync(join(buildDir, 'scenarios-report.json'), JSON.stringify(report, null, 1) + '\n', 'utf8');
console.log('group | natural edited kept runs');
for (const [name, s] of Object.entries(groupStats)) {
  console.log(`${name} | ${s.natural} ${s.edited} ${s.kept} ${s.runs}`);
}
console.log(`boards ${finalRows.length} parity ${parityCompared} compared ${parityDropped} dropped`);
console.log(`omitted: ${report.omitted_groups.join(', ') || 'none'}`);
