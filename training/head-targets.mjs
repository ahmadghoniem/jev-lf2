/**
 * D6: rebuild the live student ask and attach the consequences of offered moves.
 * Run with --build <dir>. The harness tables resolve build/ relative to its cwd.
 */
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, writeFileSync, openSync, writeSync, closeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const harness = fileURLToPath(new URL('../jev-harness/', import.meta.url));
const main = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
const buildArg = process.argv.indexOf('--build');
const buildDir = main && buildArg >= 0 && process.argv[buildArg + 1]
  ? resolve(process.argv[buildArg + 1]) : null;
if (main && !buildDir) throw new Error('Usage: node head-targets.mjs --build <dir>');
if (main) process.chdir(harness);

const { markThrown } = await import('./history.mjs');
const { offer, buildAsk } = await import('../jev-harness/src/executor/policies.mjs');
const { doing, fallMeter, resetFrameMemory } = await import('../jev-harness/src/state/arena.mjs');
const { ballSpent, ticksToMeet } = await import('../jev-harness/src/state/enemykit.mjs');
const { inboundWeapon, incoming, punchBack } = await import('../jev-harness/src/executor/reflex.mjs');
const { framesFor, index, profileFor, weapons } = await import('../jev-harness/src/lf2data/tables.mjs');
const { damagingItr, lifeTicks, nextHit, reachGap, REACH_SLACK, ticksToEnd } =
  await import('../jev-harness/src/lf2data/frames.mjs');
const { BOT, PRESS_EVERY, meleeReach } = await import('../jev-harness/src/state/bot.mjs');
const { planAction } = await import('../jev-harness/src/executor/actions.mjs');
const { P4_KEYS } = await import('../jev-harness/src/executor/keyboard.mjs');
const { label } = await import('../jev-harness/src/state/options.mjs');
const { swingSpan } = await import('../jev-harness/src/lf2data/swing.mjs');
const { CHASER, meet, onFighter } = await import('../jev-harness/src/lf2data/interactions.mjs');

const READOUTS = ['meet_ours', 'meet_theirs', 'us', 'enemy'];
const DISPOSITIONS = new Set(['no_meeting', 'goes_on', 'stops', 'sent_back', 'turned_sent_back', 'sent_back_homes']);
const BALL = { 3000: 'normal', 3005: 'breaker', 3006: 'piercing' };
const HORIZON = 90;
const CAN_START = new Set(['neutral', 'walking']);
const FIGHTERS = new Map(index.filter((row) => row.type === 0).map((row) => [row.character, row.id]));
const frameFiles = new Map(index.map((row) => [row.id, row.file]));
const defaultCenters = new Map();
const sorted = (values) => [...new Set(values)].sort();
const direction = (facing) => facing === 'right' ? 1 : facing === 'left' ? -1 : null;
const finite = (...values) => values.every(Number.isFinite);
const increment = (record, key) => { record[key] = (record[key] ?? 0) + 1; };

// Animation frames carrying the same hit values share a phase. A strike
// additionally carries its move entry, so swapping sides preserves the key.
const hitPhase = (hit) => [hit.kind, hit.injury, hit.fall || 20, hit.bdefend, hit.effect];
const thingKey = (thing) => [thing.kind, thing.id ?? thing.by ?? null, thing.held ?? null, thing.entry ?? null];
const compareThings = (a, b) => {
  const key = (thing) => JSON.stringify([thingKey(thing), thing.phase]);
  return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
};

export function groupKey(ours, theirs, rules) {
  const pair = [ours, theirs].sort(compareThings);
  return JSON.stringify([pair.map(thingKey), pair.map((thing) => thing.phase ?? null), sorted(rules)]);
}

const groupSplits = new Map();
export function groupSplit(key) {
  if (!groupSplits.has(key)) {
    const bucket = createHash('sha256').update('0\0').update(key).digest().readUInt32BE(0) / 2 ** 32;
    groupSplits.set(key, bucket < 0.6 ? 'train' : bucket < 0.8 ? 'val' : 'sealed');
  }
  return groupSplits.get(key);
}

function objectThing(sample) {
  const { id, frame } = sample;
  const hit = frame.itr ?? [];
  const thing = { id, phase: [frame.state, sorted(hit.filter(hitBox).map((box) => JSON.stringify(hitPhase(box)))).map(JSON.parse)] };
  if (hit.some((box) => box.kind === 9)) return { ...thing, kind: 'field' };
  if (id === 212 && /^column/.test(frame.name ?? '') && frame.bdy?.length) return { ...thing, kind: 'column' };
  if (hit.some((box) => box.effect === 20)) return { ...thing, kind: 'groundfire' };
  if (frame.state === 18 && hit.length) return { ...thing, kind: 'flame' };
  if (frame.state === 1002 && hit.length) return { ...thing, kind: 'weapon' };
  if (hit.some((box) => box.kind === 15 || box.kind === 16)) return { ...thing, kind: 'whirlwind' };
  if (BALL[frame.state] && hit.length) return { ...thing, kind: 'ball', cls: BALL[frame.state] };
  return null;
}

function moveThing(sample, move, hit, held = null) {
  return { kind: 'strike', by: sample.id, entry: move?.entry ?? null, phase: hitPhase(hit), effect: hit.effect, held };
}

function fighterThing(fighter, blocking) {
  return { kind: 'fighter', id: fighter.id, phase: blocking ? 'blocking' : 'open' };
}

function hitBox(box) {
  return [0, 9, 15, 16].includes(box.kind) && box.injury > 0;
}

function sampleOf(entity, frame, dir = direction(entity.facing)) {
  return frame && dir && finite(entity.x, entity.y, entity.z)
    ? { id: entity.id, frame, dir, x: entity.x, y: entity.y, z: entity.z }
    : null;
}

function centerY(sample) {
  if (sample.frame.centery != null) return sample.frame.centery;
  if (!defaultCenters.has(sample.id)) {
    const data = JSON.parse(readFileSync(join(harness, 'build', `${frameFiles.get(sample.id)}.json`), 'utf8'));
    defaultCenters.set(sample.id, data.header?.default_centery ?? 0);
  }
  return defaultCenters.get(sample.id);
}

function bounds(sample, box) {
  const from = sample.x + sample.dir * (box.x - (sample.frame.centerx ?? 0));
  const to = from + sample.dir * box.w;
  const top = sample.y + box.y - centerY(sample);
  return { left: Math.min(from, to), right: Math.max(from, to), top, bottom: top + box.h };
}

// T1 tests hit box against body box in both directions. For a field (F1)
// the field's own kind-9 box does the testing; it has no body box.
function overlap(hitter, hit, target, body, alongOnly = false) {
  const a = bounds(hitter, hit), b = bounds(target, body);
  return a.left < b.right && b.left < a.right && (alongOnly
    || (a.top < b.bottom && b.top < a.bottom && Math.abs(hitter.z - target.z) <= (hit.zwidth || BOT.HIT_Z)));
}

function contacts(hitter, target, alongOnly = false) {
  return (hitter.frame.itr ?? []).filter((hit) => hitBox(hit)
    && (target.frame.bdy ?? []).some((body) => overlap(hitter, hit, target, body, alongOnly)));
}

function fighterHit(hitter, target) {
  const hits = contacts(hitter, target).filter((hit) => !(hit.kind === 0 && hit.effect === 4));
  const first = hits[0];
  return first && hits.every((hit) => ['kind', 'injury', 'fall', 'bdefend', 'effect', 'dvx']
    .every((key) => hit[key] === first[key])) ? first : null;
}

// A bounded projection of the observed line. Use each live frame's boxes,
// speed and hit values so a box-less spawn or a weakening phase stays distinct.
function flight(entity, start = 0, depth = 0) {
  const frames = framesFor(entity.id);
  const initial = frames?.[entity.frame];
  if (!initial || !finite(entity.x, entity.y, entity.z, entity.dir) || !entity.dir) return [];
  const life = lifeTicks(frames, entity.frame, entity.hp ?? undefined);
  let remaining = Math.min(HORIZON - start, life == null ? Infinity : life - 1);
  // A homing object only has an observed line for its immediate contact.
  if (entity.id === CHASER) remaining = Math.min(remaining, 3);
  const result = [];
  let x = entity.x, y = entity.y, z = entity.z;
  let at = entity.frame, waited = entity.waiting ?? 0, spawned = waited > 0;
  let vx = entity.speed ?? 0;
  for (let i = 0; i <= remaining; i++) {
    const frame = frames[at];
    const tick = start + i;
    const sample = { id: entity.id, frame, dir: entity.dir, x, y, z, tick };
    if (objectThing(sample) || frame.itr?.some(hitBox)) result.push(sample);
    if (!spawned && depth < 2) {
      for (const op of frame.opoint ?? []) {
        if (op.oid !== entity.id || op.kind === 2) continue;
        result.push(...flight(spawnOf(sample, op), tick + 1, depth + 1));
      }
      spawned = true;
    }
    // A thrown item's speed is set by its throw. For balls the current flight
    // frame can change it. An observed chaser's velocity comes from motion.
    if ((entity.id !== CHASER || entity.frame === 0) && frame.state !== 1002
        && frame.dvx && Math.abs(frame.dvx) < 500) {
      vx = Math.abs(frame.dvx);
    }
    x += entity.dir * vx;
    if (frame.state === 1002) y += entity.vy ?? 0;
    z += entity.vz ?? 0;
    if (++waited > frame.wait) {
      if (frame.next === 1000 || (frame.next > 0 && frame.next !== 999 && !frames[frame.next])) break;
      if (frame.next > 0 && frame.next !== 999) {
        if (at !== frame.next) spawned = false;
        at = frame.next;
      }
      waited = 0;
    }
  }
  return result;
}

function spawnOf(caster, op) {
  return {
    id: op.oid, frame: op.action ?? 0,
    x: caster.x + caster.dir * (op.x - (caster.frame.centerx ?? 0)),
    y: caster.y + op.y - centerY(caster), z: caster.z,
    dir: op.facing % 2 === 1 ? -caster.dir : caster.dir,
    speed: Math.abs(op.dvx ?? 0), vy: op.dvy || 0, vz: 0,
  };
}

function firstFrame(frames, entry, test, waiting = 0) {
  let elapsed = -waiting, x = 0, vx = 0, ground = true;
  const visited = new Set();
  for (let at = entry; frames?.[at] && !visited.has(at) && elapsed <= HORIZON;) {
    const frame = frames[at];
    const has = test(frame);
    ground &&= !(frame.dvy < 0);
    if (has) return { frame, tick: Math.max(0, elapsed), x, ground };
    visited.add(at);
    const span = frame.wait + 1;
    if (Math.abs(frame.dvx) < 500 && frame.dvx) vx = frame.dvx;
    x += vx * Math.max(0, span + Math.min(0, elapsed));
    elapsed += span;
    if (frame.next <= 0 || frame.next >= 999) break;
    at = frame.next;
  }
  return null;
}

function objectTrack(object, me) {
  const frame = framesFor(object.id)?.[object.frame];
  if (!frame || object.passed || (object.energy && ballSpent(object))) return [];
  const stationary = ['field', 'groundfire', 'column', 'flame'].includes(objectThing({ id: object.id, frame })?.kind)
    && !object.closing;
  if (!stationary && (!object.closing || !finite(object.speed) || object.speed <= 0)) return [];
  const dir = direction(object.facing) ?? (object.x > me.x ? -1 : 1);
  return flight({ ...object, dir, speed: stationary ? 0 : object.speed });
}

function victimOf(fighter, blocking, fromBehind) {
  const stance = fighter.doing ?? doing(fighter);
  const fall = fallMeter(fighter);
  if (stance === 'unknown' || !finite(fighter.guard, fall) || typeof fromBehind !== 'boolean') return null;
  return {
    blocking, guardBroken: stance === 'broken_guard', guard: fighter.guard,
    fallMeter: fall, falling: stance === 'falling', burning: stance === 'burning', frozen: stance === 'frozen',
  };
}

function fighterResult(hit, hitter, target, fighter, blocking) {
  if (!hit || !target || !finite(hit.injury, hit.fall, hit.bdefend, hit.effect, hit.dvx)) return null;
  const fromBehind = hitter.dir === target.dir && hit.dvx >= 0;
  const victim = victimOf(fighter, blocking, fromBehind);
  // Already frozen bodies and passive armour need a fighter rule beyond
  // onFighter. Keep the contact disposition even when the fighter is masked.
  const armour = fighter.name === 'Louis' && fighter.guard <= 1
    && ['neutral', 'walking', 'running', 'in_the_air', 'blocking'].includes(fighter.doing ?? doing(fighter));
  if (!victim || victim.frozen || (armour && (!blocking || hit.bdefend > 60 || fromBehind))) return null;
  const { result, rules } = onFighter({ ...hit, fromBehind }, victim);
  return { value: result === 'burned' || result === 'frozen' ? 'burned_or_frozen' : result, rules };
}

function combatMove(option, arena, profile) {
  const { me, threats: [foe], held } = arena;
  const charge = option === 'dash_attack' || option === 'run_attack';
  if (charge && planAction(option, { arena, profile })?.as !== 'punch') return null;
  const plain = charge || ['shoot', 'punch', 'rush_attack'].includes(option);
  const move = plain ? profile.basicAttack : profile.moves.find((m) =>
    (m.category === 'special' ? `special_${label(m)}` : label(m)) === option);
  if (!move || move.kind === 'utility' || move.fan || move.drifts
      || move.input === 'j+a' || option === 'jump_attack'
      || (!move.allowedWhenShort && move.mp > 0 && (!finite(me.mp) || move.mp > me.mp))
      || (move.hpCost > 0 && (!finite(me.hp) || move.hpCost >= me.hp))) return null;
  const stance = doing(me);
  const fromBlock = stance === 'blocking' && move.category === 'special';
  if (!CAN_START.has(stance) && !fromBlock) return null;
  if (plain && arena.items?.some((item) => item.pickable && item.gap <= 55 && item.zGap <= BOT.HIT_Z)) return null;
  const frames = framesFor(me.id);
  const delay = (arena.answerTicks ?? 10) + (move.followUp?.length ?? 0) * PRESS_EVERY;
  if (fromBlock && blocksAt(me, delay) !== true) return null;
  const dir = fromBlock || move.shield ? direction(me.facing) : Math.sign(foe.x - me.x) || direction(me.facing);
  if (!dir) return null;
  const from = { ...me, dir };
  const parts = [];
  const swing = plain && held && move.kind === 'melee' && swingSpan(me.id, held.id);
  const punch = option === 'punch' && move.kind === 'melee' && !held;
  const back = punch ? punchBack(arena, profile, { delay: arena.answerTicks ?? 10 }) : null;
  const linesUp = foe.zGap <= BOT.AIM_MAX_Z && (!fromBlock || foe.infront);
  const inReach = foe.gap <= (swing ? swing.reach + REACH_SLACK : reachGap(move));
  // Approaches and key preparation can change both line and timing. A direct
  // punch can instead meet an incoming ball as described by punchBack.
  if (!move.shield && !fromBlock && !linesUp && !back?.inTime) return null;
  if (move.range && foe.gap > move.range && !fromBlock) return null;
  if (move.kind === 'melee' && !move.shield && !inReach && !fromBlock
      && !back?.inTime && !punch) return null;
  if (move.form === 'charge' && !linesUp) return null;
  if (swing) {
    const first = firstFrame(frames, 20, (frame) => frame.wpoint.some((p) => p.kind === 1 && p.attacking > 0));
    const point = first?.frame.wpoint.find((wp) => wp.kind === 1 && wp.attacking > 0);
    const weapon = framesFor(held.id)?.[point?.weaponact];
    const strength = weapons[held.id]?.attacks?.normal;
    const caster = first && sampleOf(from, first.frame, dir);
    if (!point || !weapon || !strength || !caster) return null;
    const { x, y } = spawnOf(caster, point);
    const frame = { ...weapon, itr: weapon.itr.filter((box) => box.kind === 5)
      .map((box) => ({ ...box, ...strength, kind: 0 })) };
    const sample = { ...caster, id: held.id, x, y, frame, tick: delay + swing.hit };
    parts.push({ samples: [sample], thing: () => moveThing({ ...sample, frame: first.frame }, { entry: 20 }, strength, held.id) });
  } else if (move.kind === 'melee' || move.form === 'charge') {
    const first = firstFrame(frames, move.entry, (frame) => frame.itr.some(hitBox));
    const caster = first?.ground && sampleOf(from, first.frame, back?.inTime ? direction(me.facing) : dir);
    if (caster) {
      const sample = { ...caster, x: caster.x + caster.dir * first.x,
        tick: delay + Math.min(move.hitAt?.[0] ?? Infinity, first.tick) };
      const hit = first.frame.itr.find(hitBox);
      parts.push({ samples: [sample], thing: () => moveThing(sample, move, hit), counterOnly: punch && !inReach });
    }
  }
  if ((move.kind === 'ranged' && move.form !== 'charge') || move.shield) {
    const spawnIds = [...(move.spawns ?? []), move.shield?.id].filter(Number.isFinite);
    const first = firstFrame(frames, move.entry, (frame) => frame.opoint.some((op) =>
      (move.shield || spawnIds.includes(op.oid)) && !ballSpent({ ...op, id: op.oid, frame: op.action, energy: true })));
    if (!first?.ground) return null;
    const caster = sampleOf(from, first.frame, dir);
    const ops = first.frame.opoint.filter((op) => (move.shield || spawnIds.includes(op.oid))
      && !ballSpent({ id: op.oid, frame: op.action, energy: true }));
    if (!caster || ops.length !== 1) return null;
    const shot = spawnOf(caster, ops[0]);
    const start = delay + (move.shield ? first.tick : move.hitTicks ?? first.tick);
    const knownArrival = ticksToMeet(shot, foe, shot.dir, HORIZON - start);
    const samples = flight(shot, start);
    const firstLive = samples[0]?.tick;
    const body = sampleOf(foe, framesFor(foe.id)?.[foe.frame]);
    const seenContact = body && samples.find((sample) => contacts(sample, body).length > 0)?.tick;
    const end = move.shield ? firstLive : seenContact ?? (knownArrival == null ? HORIZON
      : start + Math.max(move.boxlessTicks ?? 0, knownArrival));
    parts.push({ samples: samples.filter((sample) => sample.tick <= end), thing: objectThing,
      partial: move.homes || move.form === 'whirlwind' });
  }
  return parts.length ? parts : null;
}

function collision(ours, theirs) {
  // The table records B7 with the ice ball first. Use the canonical order for
  // the lookup as well as the key, then restore the ask's orientation.
  if (compareThings(ours, theirs) <= 0) return meet(ours, theirs);
  const result = meet(theirs, ours);
  return { ours: result.theirs, theirs: result.ours, rules: result.rules };
}

function contactTarget(encounter, us = null, enemy = null) {
  const { ours, theirs, meetResult, tick } = encounter;
  const values = {};
  const rules = [...(meetResult?.rules ?? [])];
  for (const [name, value] of [['meet_ours', meetResult?.ours], ['meet_theirs', meetResult?.theirs]]) {
    if (DISPOSITIONS.has(value)) values[name] = value;
  }
  for (const [name, outcome] of [['us', us], ['enemy', enemy]]) {
    if (!outcome) continue;
    values[name] = outcome.value;
    rules.push(...outcome.rules);
  }
  // The fighter's response may add G rules without changing which two moves
  // met. Keep those variants in the same split as the underlying clash.
  const groupRules = meetResult?.rules.length ? meetResult.rules : rules;
  return { values, rules: sorted(rules), group: groupKey(ours, theirs, groupRules), tick };
}

const noContact = { value: 'no_contact', rules: ['T1'] };

function foeObjects(arena) {
  const { me } = arena;
  const slots = new Map();
  for (const object of [...(arena.flying ?? []), ...(arena.energy ?? []), ...(arena.items ?? [])]) {
    if (object.side === 'ours' || (object.group != null && object.group === me.team) || object.carried
        || (!object.energy && !object.inFlight)) continue;
    if (!slots.has(object.slot)) slots.set(object.slot, object);
  }
  const active = [...slots.values()].map((object) => ({ object, samples: objectTrack(object, me) }));
  // A wind-up may be interrupted before it spawns its object. The ask alone
  // does not establish that future object, so only already-live objects count.
  const body = sampleOf(me, framesFor(me.id)?.[me.frame]);
  return active.map(({ object, samples }) => {
    samples.sort((a, b) => a.tick - b.tick);
    const arrival = body && samples.find((sample) => fighterHit(sample, body));
    const byTick = new Map();
    for (const sample of samples) {
      if (!byTick.has(sample.tick)) byTick.set(sample.tick, []);
      byTick.get(sample.tick).push(sample);
    }
    return { object, samples, arrival, byTick };
  }).filter((track) => track.samples.length);
}

function foeStrikes(arena) {
  const { me } = arena;
  const target = sampleOf(me, framesFor(me.id)?.[me.frame]);
  return arena.threats.flatMap((fighter) => {
    // The log does not include vertical speed. A jump attack can land and
    // leave its hit frame before the projected contact.
    if ((fighter.dy ?? 0) < -5 || ['in_the_air', 'dashing'].includes(fighter.doing)) return [];
    const frames = framesFor(fighter.id);
    const estimate = nextHit(frames, fighter.frame, fighter.waiting ?? 0, HORIZON);
    if (!estimate || !target || !finite(fighter.gap, fighter.zGap)) return [];
    if (fighter.gap > Math.max(estimate.reach, estimate.sweep ?? 0) + REACH_SLACK) return [];
    const first = firstFrame(frames, fighter.frame, (frame) => damagingItr(frame).length > 0, fighter.waiting ?? 0);
    const initial = first && sampleOf(fighter, first.frame);
    if (!initial || !first.ground) return [];
    const timing = incoming({ ...arena, threats: [fighter] }, { within: HORIZON });
    const tick = timing?.ticks ?? first.tick;
    const sample = { ...initial, tick, x: initial.x + initial.dir * (first.x + Math.max(0, tick - first.tick) * (estimate.speed ?? 0)) };
    const hit = fighterHit(sample, target);
    const along = contacts(sample, target, true).length > 0;
    if (!hit && !along) return [];
    const profiles = profileFor(fighter.name)?.moves ?? [];
    const move = profiles.find((candidate) => firstFrame(frames, candidate.entry,
      (frame) => frame.id === first.frame.id));
    return [{ fighter, sample, hit, thing: moveThing(sample, move, hit ?? damagingItr(first.frame)[0]) }];
  });
}

function blocksAt(fighter, tick) {
  if ((fighter.doing ?? doing(fighter)) !== 'blocking') return false;
  const left = ticksToEnd(framesFor(fighter.id), fighter.frame, fighter.waiting ?? 0);
  return left == null || tick >= left ? null : true;
}

function stanceTargets(option, arena, objects, strikes, keys) {
  const { me } = arena;
  const delay = arena.answerTicks ?? 10;
  // Motion and later decisions can change the line before a distant threat
  // arrives. The ask has no receipt for those future changes.
  if (!['neutral', 'blocking', 'broken_guard'].includes(doing(me))) return [];
  const base = sampleOf(me, framesFor(me.id)?.[me.frame]);
  if (!base) return [];
  const weapon = option === 'defend' ? inboundWeapon(arena) : null;
  const affected = [
    ...objects.flatMap(({ object, arrival, samples }) => {
      const along = arrival ?? samples.find((sample) => contacts(sample, base, true).length > 0);
      return along ? [{ sample: along, thing: objectThing(along), hit: fighterHit(along, base), projectile: true, object }] : [];
    }),
    ...strikes.map(({ sample, thing, hit, fighter }) => ({ sample, thing, hit, fighter })),
  ];
  const candidates = affected.flatMap(({ sample, thing, hit, object, projectile, fighter }) => {
    if (!thing || sample.tick < delay || sample.tick > delay + 1) return [];
    let blocking = blocksAt(me, sample.tick);
    let target = base;
    if (option === 'defend' && blocking === false && doing(me) === 'broken_guard') {
      if (sample.tick >= ticksToEnd(framesFor(me.id), me.frame, me.waiting ?? 0)) return [];
    } else if (option === 'defend' && blocking === false) {
      const who = weapon ?? (!projectile ? fighter : null);
      if (!who || !CAN_START.has(doing(me)) || sample.tick >= delay + 12 || !Array.isArray(keys)
          || keys.includes(P4_KEYS.defend) || (projectile && (!object || who.slot !== object.slot))) return [];
      blocking = true;
      target = { ...base, dir: Math.sign(who.x - me.x) || base.dir };
    } else if (option === 'wait' && blocking === false && CAN_START.has(doing(me))) {
      target = { ...base, dir: Math.sign(arena.threats[0].x - me.x) || base.dir };
    }
    if (blocking == null) return [];
    const ours = { kind: option, id: me.id, phase: blocking ? 'blocking' : 'open' };
    const encounter = { ours, theirs: thing, tick: sample.tick };
    const us = hit ? fighterResult(hit, sample, target, me, blocking) : noContact;
    return [{ ...contactTarget(encounter, us), miss: !hit }];
  });
  // A pre-answer hit can change the pose in which the option would begin.
  return affected.some(({ sample, hit }) => hit && sample.tick < delay) ? [] : candidates;
}

function attackTargets(parts, arena, objects, strikes) {
  const { me, threats: [foe] } = arena;
  const oursBody = sampleOf(me, framesFor(me.id)?.[me.frame]);
  const foeBody = sampleOf(foe, framesFor(foe.id)?.[foe.frame]);
  const targets = [];
  for (const part of parts) {
    if (!part.samples.length) continue;
    for (const { byTick, arrival, samples } of objects) {
      let miss = null;
      for (const ours of part.samples) {
        if (arrival && arrival.tick < ours.tick) continue;
        let contactAtTick = false;
        for (const theirs of byTick.get(ours.tick) ?? []) {
          const oursThing = part.thing(ours), theirsThing = objectThing(theirs);
          if (!oursThing || !theirsThing) continue;
          const pair = { ours: oursThing, theirs: theirsThing, tick: ours.tick };
          const touching = contacts(ours, theirs).length || contacts(theirs, ours).length;
          if (!touching) {
            if (!miss && (contacts(ours, theirs, true).length || contacts(theirs, ours, true).length)) {
              miss = { ...contactTarget({ ...pair, meetResult: { ours: 'no_meeting', theirs: 'no_meeting', rules: ['T1'] } }), miss: true };
            }
            continue;
          }
          const meetResult = collision(oursThing, theirsThing);
          const us = meetResult.theirs === 'hits_fighter' && oursBody && arrival?.tick === ours.tick
            ? fighterResult(fighterHit(theirs, oursBody), theirs, oursBody, me, false) : null;
          targets.push(contactTarget({ ...pair, meetResult }, us));
          contactAtTick = true;
        }
        if (contactAtTick) { miss = null; break; }
      }
      if (miss) targets.push(miss);
      // If the incoming hit arrives before this option's hit box is live,
      // the option's continuation depends on how that hit interrupts it.
      if (arrival && arrival.tick < part.samples[0].tick && samples.length) {
        targets.push({ values: {}, rules: [], tick: arrival.tick });
      }
    }
    for (const strike of strikes) {
      const ours = part.samples.find((sample) => sample.tick === strike.sample.tick);
      if (!ours || !oursBody || !foeBody) continue;
      const oursThing = part.thing(ours);
      if (!oursThing) continue;
      const enemyBody = { ...foeBody, x: strike.sample.x, frame: strike.sample.frame };
      // A melee trade needs both confirmed contacts. Height and hit order in
      // the unsettled T3 cases cannot be inferred from the move names.
      const hit = fighterHit(ours, enemyBody);
      const touches = hit || contacts(strike.sample, ours).length || contacts(ours, strike.sample).length;
      if (!touches) continue;
      const meetResult = collision(oursThing, strike.thing);
      const enemyHit = hit && (meetResult.ours === 'hits_fighter'
        || (meetResult.ours === 'goes_on' && R3_CLASSES.has(oursThing.cls)) || meetResult.rules.includes('R5'));
      const enemy = enemyHit ? fighterResult(hit, ours, enemyBody, strike.fighter, false) : null;
      const us = meetResult.theirs === 'hits_fighter' && strike.hit
        ? fighterResult(strike.hit, strike.sample, oursBody, me, false) : null;
      targets.push(contactTarget({ ours: oursThing, theirs: strike.thing, tick: ours.tick, meetResult }, us, enemy));
    }
    if (part.counterOnly || !foeBody || blocksAt(foe, 0) !== true) continue;
    const hitAt = part.samples.find((sample) => contacts(sample, foeBody).length);
    const blocking = hitAt && blocksAt(foe, hitAt.tick);
    if (hitAt && blocking) {
      const ours = part.thing(hitAt);
      const enemy = fighterResult(fighterHit(hitAt, foeBody), hitAt, foeBody, foe, true);
      if (ours && enemy) targets.push(contactTarget({ ours, theirs: fighterThing(foe, true), tick: hitAt.tick }, null, enemy));
    } else if (!hitAt && !part.partial) {
      // A verified miss against the blocking body is observed over the whole
      // first-hit window, including projectiles that are born past its body.
      const first = part.samples[0];
      const ours = part.thing(first);
      if (ours && blocksAt(foe, first.tick)) {
        targets.push({ ...contactTarget({ ours, theirs: fighterThing(foe, true), tick: first.tick }, null, noContact), miss: true });
      }
    }
  }
  return targets;
}

const R3_CLASSES = new Set(['piercing', 'breaker']);

export function engineTargets(arena, profile, options, keys) {
  const objects = foeObjects(arena), strikes = foeStrikes(arena);
  const blocking = arena.threats[0]?.doing === 'blocking';
  if (!objects.length && !strikes.length && !blocking) return {};
  const result = {};
  for (const option of Object.keys(options)) {
    const stance = option === 'wait' || option === 'defend';
    const parts = stance ? null : combatMove(option, arena, profile);
    const candidates = stance ? stanceTargets(option, arena, objects, strikes, keys)
      : parts ? attackTargets(parts, arena, objects, strikes) : [];
    const contacts = candidates.filter((candidate) => !candidate.miss);
    const eligible = contacts.length ? contacts : candidates;
    eligible.sort((a, b) => a.tick - b.tick);
    const first = eligible[0];
    if (!first) continue;
    // Simultaneous distinct encounter groups cannot be resolved as a single
    // per-option target with this table.
    if (eligible.some((candidate) => candidate.tick === first.tick && candidate.group !== first.group)) {
      result[option] = { values: {}, rules: [], ambiguous: true };
      continue;
    }
    result[option] = first;
  }
  return result;
}

function readRows(file, accept = () => true) {
  const rows = new Map();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (row.tick != null && accept(row)) rows.set(row.tick, row);
  }
  return rows;
}

const reflex = (tick) => !!tick?.reflex || String(tick?.source ?? '').startsWith('reflex');
const ownedObjects = (tick) => [...(tick?.energy ?? []), ...(tick?.items ?? []).filter((item) => item.inFlight)]
  .filter((object) => object.side === 'ours');

// score-r4 computes ownDmg over the whole game and does not serialize the
// receipts for individual HP drops. Recover them using its decision order,
// first answer of the same-move segment, and melee/shot evidence.
function receiptsFor(judgements, ticks, fighterId) {
  const orderedTicks = [...ticks.values()].sort((a, b) => a.tick - b.tick);
  const timed = orderedTicks.filter((tick) => tick.t != null);
  const executions = [];
  for (const j of judgements.values()) {
    if (!j.action || !j.arena?.me) continue;
    let applied = j.tick;
    if (j.t != null) {
      let lo = 0, hi = timed.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (timed[mid].tick < j.tick) lo = mid + 1;
        else hi = mid;
      }
      while (lo < timed.length && timed[lo].tick <= j.tick + 20 && timed[lo].t < j.t) lo++;
      applied = timed[lo]?.tick;
    }
    if (applied == null || applied - j.tick > 20) continue;
    for (let k = applied; k <= applied + 2; k++) {
      const tick = ticks.get(k);
      if (reflex(tick)) break;
      if (tick?.action === j.action) {
        executions.push({ tick: j.tick, applied, action: j.action });
        break;
      }
    }
  }
  executions.sort((a, b) => a.applied - b.applied || a.tick - b.tick);
  for (let i = 0; i < executions.length; i++) {
    const current = executions[i], prior = executions[i - 1];
    current.owner = prior?.action === current.action && current.tick - prior.tick <= 15 ? prior.owner : current.tick;
  }

  const frames = framesFor(fighterId) ?? {};
  const hitFrames = new Set(Object.values(frames).filter((f) => f.itr.some((it) =>
    [0, 15, 16].includes(it.kind ?? 0) && it.injury > 0)
    || f.wpoint.some((wp) => wp.kind === 1 && wp.attacking > 0)
    || f.cpoint.some((cp) => cp.injury > 0)).map((f) => f.id));
  const castBy = new Map(), hits = new Map(), ownDmg = new Map();
  let cur = -1;
  for (const tick of orderedTicks) {
    const k = tick.tick;
    while (cur + 1 < executions.length && executions[cur + 1].applied <= k) cur++;
    for (const object of ownedObjects(tick)) {
      if (!castBy.has(object.slot) && cur >= 0) castBy.set(object.slot, executions[cur].owner);
    }
    const previous = ticks.get(k - 1);
    const before = previous?.threats?.[0];
    if (!tick.threats?.[0] || !before || !previous.me) continue;
    const after = tick.threats.find((enemy) => enemy.slot === before.slot);
    if (!(before.hp > after?.hp)) continue;
    const shot = ownedObjects(previous).filter((object) =>
      Math.abs(object.dx - before.dx) <= 130 && Math.abs(object.dz - before.dz) <= 24)
      .sort((a, b) => Math.abs(a.dx - before.dx) - Math.abs(b.dx - before.dx))[0];
    const struck = [0, 1, 2, 3, 4].some((lag) => hitFrames.has(ticks.get(k - lag)?.me?.frame));
    const owner = shot && castBy.has(shot.slot) ? castBy.get(shot.slot)
      : struck && cur >= 0 ? executions[cur].owner : null;
    hits.set(k, { slot: before.slot, owner });
    if (owner != null) ownDmg.set(owner, (ownDmg.get(owner) ?? 0) + before.hp - after.hp);
  }
  return { hits, ownDmg };
}

const isDown = (fighter) => fighter && (
  ['falling', 'knocked_down'].includes(fighter.doing)
  || (fighter.frame >= 180 && fighter.frame <= 199)
);

function observedEvent(before, after) {
  if (!before || !after || !finite(before.hp, after.hp, before.frame, after.frame)) return null;
  const changed = before.frame !== after.frame;
  const wasBlocking = before.frame === 110 || before.frame === 111 || before.doing === 'blocking';
  const guardRose = finite(before.guard, after.guard) && after.guard > before.guard;
  if (changed && (after.frame === 112 || after.doing === 'broken_guard')
      && (wasBlocking || before.frame === 111)) return 'block_breaks';
  if (wasBlocking && (after.frame === 110 || after.frame === 111 || after.doing === 'blocking')
      && (guardRose || (changed && after.frame === 111))) return 'block_holds';
  if (changed && (after.doing === 'frozen' || after.doing === 'burning'
      || (after.frame >= 200 && after.frame <= 206))) return 'burned_or_frozen';
  if (changed && isDown(after) && !isDown(before)) return 'knocked_down';
  if (changed && (after.frame === 226 || after.doing === 'dizzy')
      && before.frame !== 226 && before.doing !== 'dizzy') return 'dizzied';
  if (before.hp > after.hp) {
    if (isDown(after)) return 'knocked_down';
    if (after.doing === 'frozen' || after.doing === 'burning'
        || (after.frame >= 200 && after.frame <= 206)) return 'burned_or_frozen';
    if (after.frame === 226 || after.doing === 'dizzy') return 'dizzied';
    return 'hit';
  }
  return null;
}

const eventRank = { no_contact: 0, block_holds: 1, hit: 2, dizzied: 3,
  knocked_down: 4, burned_or_frozen: 5, block_breaks: 6 };
const stronger = (a, b) => eventRank[b] > eventRank[a] ? b : a;

export function logTargets(row, askTick, ticks, receipts) {
  if (row.cleanEnd === 'reflex' || !['move', 'cap'].includes(row.cleanEnd)
      || !Number.isInteger(row.appliedAfter) || !Number.isInteger(row.cleanTicks)) return {};
  const start = askTick + row.appliedAfter;
  const end = start + row.cleanTicks - (row.cleanEnd === 'move' ? 1 : 0);
  const initial = ticks.get(start);
  const slot = initial?.threats?.[0]?.slot;
  if (start >= end || !initial?.me) return {};
  let us = 'no_contact', enemy = 'no_contact';
  let ownHit = false, enemyUnclear = slot == null, usUnclear = false, otherHit = false;
  const receiptsAgree = (receipts.ownDmg.get(askTick) ?? 0) === row.ownDmg;
  for (let k = start + 1; k <= end; k++) {
    const tick = ticks.get(k), previous = ticks.get(k - 1);
    if (reflex(tick)) return {};
    const a = previous?.me, b = tick?.me;
    if (!finite(a?.hp, b?.hp, a?.frame, b?.frame)) usUnclear = true;
    else {
      if (([110, 111].includes(a.frame) || [110, 111].includes(b.frame))
          && !finite(a.guard, b.guard)) usUnclear = true;
      const event = observedEvent(a, b);
      if (event) us = stronger(us, event);
    }
    const before = previous?.threats?.find((foe) => foe.slot === slot);
    const after = tick?.threats?.find((foe) => foe.slot === slot);
    if (!finite(before?.hp, after?.hp, before?.frame, after?.frame)) {
      enemyUnclear = true;
      continue;
    }
    if (before.hp > after.hp) {
      const receipt = receipts.hits.get(k);
      if (!receiptsAgree || receipt?.slot !== slot || receipt.owner !== askTick) otherHit = true;
      else ownHit = true;
    }
    if (ownHit && !otherHit) {
      const event = observedEvent(before, after);
      if (event) enemy = stronger(enemy, event);
    }
  }
  const result = {};
  if (!usUnclear) result.us = us;
  if (!enemyUnclear && !otherHit) result.enemy = ownHit ? (enemy === 'no_contact' ? 'hit' : enemy) : 'no_contact';
  return result;
}

// A forecast at a future tick assumes the other fighter and all objects keep
// the projected trajectory. For the executed option, only compare a positive
// contact when the clean log has a contact near that tick. A projection beyond
// the clean window, or with no contact evidence, is unknown for this window.
export function observedProjection(theory, row, askTick, ticks) {
  if (!theory || !Number.isInteger(theory.tick)) return theory;
  const start = askTick + row.appliedAfter;
  const end = start + row.cleanTicks - (row.cleanEnd === 'move' ? 1 : 0);
  const at = askTick + theory.tick;
  const values = { ...theory.values };
  for (const key of ['us', 'enemy']) {
    if (!values[key]) continue;
    if (row.cleanEnd === 'reflex' || !finite(start, end) || at <= start || at > end || values[key] === 'no_contact') {
      delete values[key];
      continue;
    }
    const events = [];
    for (let k = start + 1; k <= end; k++) {
      const previous = ticks.get(k - 1), current = ticks.get(k);
      const slot = ticks.get(start)?.threats?.[0]?.slot;
      const before = key === 'us' ? previous?.me : previous?.threats?.find((t) => t.slot === slot);
      const after = key === 'us' ? current?.me : current?.threats?.find((t) => t.slot === slot);
      if (observedEvent(before, after)) events.push({ tick: k, before, after });
    }
    const event = events[0];
    const expectsBlock = values[key] === 'block_holds' || values[key] === 'block_breaks';
    const blocking = event && (event.before.frame === 110 || event.before.frame === 111
      || event.before.doing === 'blocking');
    let guardMatches = true;
    if (expectsBlock && blocking && theory.group) {
      const [things, phases] = JSON.parse(theory.group);
      const attacker = things.findIndex((thing) => !['fighter', 'wait', 'defend'].includes(thing[0]));
      const phase = phases[attacker];
      const hits = Array.isArray(phase?.[1]) ? phase[1] : [phase];
      const observed = event.after.guard - event.before.guard;
      if (finite(observed)) {
        guardMatches = hits.some((hit) => Array.isArray(hit) && finite(hit[3])
          && observed >= hit[3] - 1 && observed <= hit[3]);
      }
    }
    if (events.length !== 1 || Math.abs(event.tick - at) > 4
        || (expectsBlock && (!blocking || !guardMatches))) delete values[key];
  }
  return { ...theory, values };
}

function studentAsk(row, judgement) {
  const marked = markThrown(row.run, judgement?.arena, judgement?.tick);
  if (!marked?.me || !marked.threats?.[0]) return null;
  const character = marked.me.name || row.fighter;
  const profile = profileFor(character);
  if (!profile) return null;
  resetFrameMemory();
  const arena = { ...marked, nearest: marked.threats[0].gap ?? Infinity };
  const offered = offer(arena, profile);
  const teacher = buildAsk({ arena, options: offered, profile, audience: 'teacher' }).questions.action;
  const { state, questions } = buildAsk({ arena, options: offered, profile, audience: 'student' });
  const qa = questions.action;
  return {
    arena, profile, character, state,
    instructions: qa.instructions ?? teacher.instructions,
    options: qa.criteria || teacher.criteria || offered,
  };
}

const SPLITS = ['train', 'val', 'holdout'];
function splitStats() {
  return {
    scoredAsks: 0, rebuiltAsks: 0, asks: 0, offeredOptions: 0, labelledOptions: 0,
    asksBySource: {}, labelledOptionsBySource: {}, classes: {},
    readouts: Object.fromEntries(READOUTS.map((key) => [key, { labelled: 0, masked: 0, maskedShare: 0 }])),
    disagreements: {}, compared: {}, rawDisagreements: {}, rawCompared: {}, projectionMasked: {}, heldOutOptionsMasked: 0,
    heldOutOptionsInOutput: 0, heldOutGroupsInOutput: 0,
  };
}

function recordGroup(groups, group, split, kept) {
  if (!group) return;
  const entry = groups[group] ??= { split: groupSplit(group), counts: {}, written: {} };
  increment(entry.counts, split);
  if (kept) increment(entry.written, split);
}

function labelAsk({ result, engine, observed, scored, stats, groups, optionTypes, ticks, askTick }) {
  const { split, options } = result;
  const askSources = new Set();
  for (const option of Object.keys(options)) {
    const prediction = engine[option];
    const theory = option === scored.action ? observedProjection(prediction, scored, askTick, ticks) : prediction;
    if (option === scored.action) {
      for (const key of ['us', 'enemy']) {
        if (prediction?.values?.[key] && !theory?.values?.[key]) increment(stats.projectionMasked, key);
      }
    }
    const log = option === scored.action ? observed : {};
    for (const key of ['us', 'enemy']) {
      if (prediction?.values?.[key] && log[key]) {
        increment(stats.rawCompared, key);
        if (prediction.values[key] !== log[key]) increment(stats.rawDisagreements, key);
      }
    }
    const values = { ...log, ...theory?.values };
    const source = Object.keys(theory?.values ?? {}).length ? 'engine' : 'log';
    const hasValue = Object.keys(values).length > 0;
    const group = theory?.group;
    const clashSplit = group ? groupSplit(group) : 'train';
    const masked = split === 'train' && clashSplit !== 'train';
    const count = optionTypes[option] ??= { offered: 0, engine: 0, log: 0, maskedByGroup: 0 };
    stats.offeredOptions++;
    count.offered++;
    for (const key of READOUTS) {
      if (log[key] && theory?.values[key]) {
        increment(stats.compared, key);
        if (log[key] !== theory.values[key]) increment(stats.disagreements, key);
      }
      if (masked || !values[key]) stats.readouts[key].masked++;
      else stats.readouts[key].labelled++;
    }
    if (!hasValue) continue;
    recordGroup(groups, group, split, !masked);
    if (masked) {
      stats.heldOutOptionsMasked++;
      count.maskedByGroup++;
      continue;
    }
    result.head[option] = {
      ...values, source,
      rules: source === 'engine' ? theory.rules : [],
      groups: group ? [group] : [],
      ...(split !== 'train' && { held: clashSplit === 'train' ? 'in' : clashSplit }),
    };
    if (clashSplit !== 'train') stats.heldOutOptionsInOutput++;
    count[source]++;
    stats.labelledOptions++;
    increment(stats.labelledOptionsBySource, source);
    askSources.add(source);
    for (const [key, value] of Object.entries(values)) {
      // A mixed option keeps engine provenance; this breakdown credits each
      // individual readout to the source that supplied it.
      const readoutSource = theory?.values[key] ? 'engine' : 'log';
      increment(((stats.classes[readoutSource] ??= {})[key] ??= {}), value);
    }
  }
  for (const source of askSources) increment(stats.asksBySource, source);
  if (askSources.size) stats.asks++;
  return askSources.size > 0;
}

async function* scoredRuns(file) {
  const lines = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity });
  let batch = [], run;
  for await (const line of lines) {
    if (!line.trim()) continue;
    const row = JSON.parse(line);
    if (row.run !== run && batch.length) {
      yield [run, batch];
      batch = [];
    }
    run = row.run;
    batch.push(row);
  }
  if (batch.length) yield [run, batch];
}

async function build(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, 'split.json'), 'utf8'));
  if (![manifest.val, manifest.sealed].every((runs) =>
    Array.isArray(runs) && runs.every((run) => typeof run === 'string'))) {
    throw new Error('split.json must contain val and sealed run lists');
  }
  const val = new Set(manifest.val), sealed = new Set(manifest.sealed);
  if (manifest.val.some((run) => sealed.has(run))) throw new Error('val and sealed runs overlap');
  const started = Date.now();
  const summary = {
    splits: Object.fromEntries(SPLITS.map((split) => [split, splitStats()])),
    optionTypes: {},
    skipped: {},
  };
  const groups = {};
  const files = {};
  try {
    for (const split of SPLITS) files[split] = openSync(join(dir, `head-${split}.jsonl`), 'w');
    for await (const [run, rows] of scoredRuns(join(dir, 'scored.jsonl'))) {
      const split = sealed.has(run) ? 'holdout' : val.has(run) ? 'val' : 'train';
      const stats = summary.splits[split];
      stats.scoredAsks += rows.length;
      const runDir = join(harness, 'runs', run);
      const judgements = readRows(join(runDir, 'judgements.jsonl'));
      const ticks = readRows(join(runDir, 'ticks.jsonl'));
      const receipts = receiptsFor(judgements, ticks, FIGHTERS.get(rows[0].fighter));
      const written = [];
      const seen = new Set();
      for (const scored of rows) {
        if (seen.has(scored.id)) {
          increment(summary.skipped, 'duplicateId');
          continue;
        }
        seen.add(scored.id);
        const askTick = Number(scored.id.slice(run.length + 1));
        const judgement = judgements.get(askTick);
        const ask = studentAsk(scored, judgement);
        if (!ask) {
          increment(summary.skipped, 'missingArenaOrProfile');
          continue;
        }
        stats.rebuiltAsks++;
        const { arena, profile, character, state, instructions, options } = ask;
        const result = { id: scored.id, run, character, split, state, instructions, options, head: {} };
        const engine = engineTargets(arena, profile, options, ticks.get(askTick)?.keys);
        const observed = Object.hasOwn(options, scored.action) ? logTargets(scored, askTick, ticks, receipts) : {};
        if (labelAsk({ result, engine, observed, scored, stats, groups, optionTypes: summary.optionTypes, ticks, askTick })) {
          written.push(JSON.stringify(result));
        }
      }
      if (written.length) writeSync(files[split], written.join('\n') + '\n');
    }
  } finally {
    for (const fd of Object.values(files)) closeSync(fd);
  }
  for (const stats of Object.values(summary.splits)) {
    for (const readout of Object.values(stats.readouts)) {
      const total = readout.labelled + readout.masked;
      readout.maskedShare = total ? readout.masked / total : null;
    }
  }
  summary.heldOutGroupsInTraining = Object.values(groups)
    .filter((group) => group.split !== 'train' && group.written.train).length;
  if (summary.heldOutGroupsInTraining) throw new Error('Held-out clash group leaked into head-train.jsonl');
  summary.groupsBySplit = {};
  for (const group of Object.values(groups)) {
    increment(summary.groupsBySplit, group.split);
    if (group.split !== 'train') {
      for (const split of SPLITS) {
        if (group.written[split]) summary.splits[split].heldOutGroupsInOutput++;
      }
    }
  }
  summary.heldOutGroupsSeenInTrainingAsks = Object.values(groups)
    .filter((group) => group.split !== 'train' && group.counts.train).length;
  summary.elapsedSeconds = (Date.now() - started) / 1000;
  writeFileSync(join(dir, 'clash-groups.json'), JSON.stringify(groups, null, 2) + '\n');
  writeFileSync(join(dir, 'head-summary.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(`Built ${Object.values(summary.splits).reduce((sum, stats) => sum + stats.asks, 0)} head asks in ${summary.elapsedSeconds} s`);
}

if (main) await build(buildDir);
