/**
 * Turns a pool read into the view everything else works from.
 *
 * Two shapes come out of here. The *arena* is numeric and is what the executor
 * and the reflexes use — distances, who is where, what is in hand. The
 * *semantic state* is what Jev sees. It is words but for HP and MP ("n of
 * max") and the rounded distance to each enemy and each thing flying, because
 * Jev is documented as unreliable at comparing numbers and there is no reason
 * to make it try more than that.
 */

import { F, readFighter, holderOf, MP_CAP } from './fields.mjs';
import { framesFor, BUSY_STATES, headerFor } from '../lf2data/tables.mjs';
import { ticksToHit, nextSpawn, ticksToEnd, BODY_HALF, laneSpeed, nextHit } from '../lf2data/frames.mjs';
import { plainName, rowingOf } from './options.mjs';
import { enemyMoves, enemyMoveNow, ballNow, ballSpent, ticksToMeet } from './enemykit.mjs';
import { BOT } from './bot.mjs';

/** Data-file types that can be picked up. 6 is milk and beer. */
const ITEM_TYPES = new Set([1, 2, 4, 6]);
const PICK_STATES = new Set([1004, 2004]);
/**
 * Energy a fighter casts: balls, arrows fired by a special, chasers, ground
 * flames and ice columns. Nobody picks these up, so they are kept out of the
 * item list, but they fly at us exactly like a thrown weapon. Left unread,
 * Freeze's ice ball hit Dennis with nothing in the log for 0.5 s before it
 * (2026-09-26T21-30-24, tick 900). Each carries its caster's `group`.
 */
const ENERGY_TYPE = 3;

/**
 * A hit only connects when attacker and target share roughly the same depth,
 * and a straight attack leaves at the attacker's own height. Coordinates are
 * `x` horizontal, `y` vertical (negative is up) and `z` depth, so a target that
 * is a long way off in `z` is missed by anything fired from where we stand even
 * though `x` says it is right in front. These are the arithmetic thresholds.
 */
export const Z_TOLERANCE = 12;
export const Y_TOLERANCE = 30;

/**
 * A weapon in hand sits at its holder's exact depth and rides along with it,
 * while a weapon on the ground keeps its own. The game's holder field (see
 * `holderOf`) settles it when the read has it; without it, this confirms the
 * proximity guess by motion:
 * an item being carried keeps a near-fixed offset to the fighter across reads,
 * while one the fighter is merely standing next to drifts as it moves. Two
 * reads are enough, and a false positive needs the fighter and a loose weapon
 * to be perfectly still at hand offset. Stateful, so one per run.
 */
const HELD_DX = 45;
const HELD_DZ = 2;

/**
 * A weapon on the ground stays where it is; a thrown weapon crosses the stage,
 * and one crossing toward us is the single most common way this harness gets
 * hit. Nothing in the entity states which is which, so flight is read from
 * motion: an item that has moved this far since the previous read is in the air.
 * At 30 Hz a thrown weapon covers far more ground between reads than a resting
 * one, which moves not at all.
 */
const FLIGHT_SLACK = 6;
/**
 * How long a weapon stays flagged as flying once it has been seen moving.
 *
 * The motion read is noisy in exactly the wrong place: a returning weapon's
 * range oscillates between reads (46→57→46), so `moved` can dip under the slack
 * in mid-flight and the flag drops for a tick or two. Every such gap is a tick
 * with no dodge, and the run data shows the worst of them land a stale answer
 * into an arriving weapon. So flight is sticky: seeing a weapon move keeps it
 * flagged for this many reads even if the next read shows little movement.
 */
const FLIGHT_STICKY = 10;
/**
 * How far away a weapon can be and still make the flying list. The old 110 only
 * saw a weapon once it was almost here, which is why the dodge never had time.
 * The CPU steps when a projectile is 150 away; the horizon has to be at least
 * that, with room for the dodge to finish its step before arrival.
 */
const PROJECTILE_RANGE = 200;
/**
 * Farther than any weapon travels between two reads. The game recycles pool
 * slots, so a new arrow or shuriken appears in the slot of one that vanished
 * elsewhere, and compared with that old position it reads as a weapon that just
 * closed hundreds of units in one tick. Every Henry shot was read that way: his
 * own arrow, leaving at 22 a read, came out as inbound at speed 385 and the
 * dodge fired after every shot.
 */
const RESPAWN_JUMP = 120;
/**
 * The slowest a thrown weapon closes, in units per read; Rudolf's shuriken
 * does 15-19 and an arrow 22. A weapon on the ground that the stage nudges, or
 * one we are walking toward, closes at 2-5 and was being dodged "45 ticks out".
 */
const MIN_THROWN_SPEED = 8;
/**
 * Reads in a row without moving after which a weapon is no longer coming. A
 * weapon pausing mid-flight reads the same position 2-3 times; Rudolf's
 * shurikens stuck in their flight frame stood still for 30 and more
 * (2026-10-17T17-24-01, ticks 591-621).
 */
const STILL_READS = 4;
/**
 * Energy never lies on the ground to be nudged, so any closing counts. Freeze's
 * ball flies at 9 a read, which a fighter walking away brings under the thrown
 * weapon's 8.
 */
const MIN_ENERGY_SPEED = 2;
/**
 * Energy never rests: an ended one stands exactly still in its slot, so any
 * move at all is flight. The weapons' 6 missed the slow ones: Firen's ground
 * flames drift at 2-4 a tick and Freeze's column spawner at 4-6.
 */
export const ENERGY_SLACK = 1;

export function createItemMotion({ slack = FLIGHT_SLACK, stickyTicks = FLIGHT_STICKY } = {}) {
  const prev = new Map();
  const prev2 = new Map();   // the position two reads back, for a stable `closing`
  const sticky = new Map();
  const prevOffset = new Map(); // this weapon's offset to the nearest fighter
  const speeds = new Map();     // the last few closing speeds, for `pace`
  const zSpeeds = new Map();    // the last few depth moves, for `vz`
  const stillFor = new Map();   // reads in a row this weapon has not moved
  const gone = new Set();       // weapons that have gone past us and not come back
  return (item, fighters = []) => {
    const now = { x: Math.round(item.x), z: Math.round(item.z), range: item.range };
    // Where we stand now. Closing is measured from here to where the weapon was
    // and is, so only the weapon's own motion counts: walking toward a shuriken
    // stuck in its flight frame read as one closing on us, and the block turned
    // Henry to face two of those while Rudolf threw real ones into his back
    // (2026-10-17T17-24-01, ticks 612-625).
    const meX = item.x - (item.dx ?? item.x);
    const meZ = item.z - (item.dz ?? item.z);
    const from = (p) => (p ? Math.hypot(p.x - meX, p.z - meZ) : undefined);
    let was = prev.get(item.slot);
    const left = sticky.get(item.slot) ?? 0;
    // Launched: it reappeared somewhere else, or it was lying still and is now
    // moving. Either way the previous read says nothing about which way it is
    // going — an arrow recycled into the slot of one lying 28 units further
    // out read as closing on us at 28 a read.
    const jump = was ? Math.hypot(now.x - was.x, now.z - was.z) : 0;
    const launched = !!was && (jump > RESPAWN_JUMP || (left === 0 && jump > slack));
    if (launched) { was = undefined; prevOffset.delete(item.slot); speeds.delete(item.slot); zSpeeds.delete(item.slot); gone.delete(item.slot); }
    const was2 = launched ? undefined : prev2.get(item.slot);
    prev2.set(item.slot, was ?? now);
    prev.set(item.slot, now);

    // A weapon a fighter is holding moves exactly with that fighter: its offset
    // to the nearest one stays small and barely changes between reads. A thrown
    // weapon's offset to everyone changes at its own speed. This is the
    // difference the motion read could not make on its own, and the run data
    // shows what the miss cost: an enemy's held weapon swaying with its idle
    // animation passed every flight test, the dodge fired at it for 27 ticks
    // while it sat at our feet doing nothing, and every attack was refused in
    // that window because the lane looked occupied.
    const near = fighters.length
      ? fighters.reduce((best, f) => {
          const d = Math.hypot(f.x - item.x, f.z - item.z);
          return !best || d < best.d
            ? { d, dx: Math.round(item.x - f.x), dz: Math.round(item.z - f.z) } : best;
        }, null)
      : null;
    const wasOffset = prevOffset.get(item.slot);
    prevOffset.set(item.slot, near);
    // The game's own holder field when the read has it. The offset guess read
    // Firen's bat as thrown and hostile while he swung it in hand, and a bat
    // or stone just thrown as still carried for its first 3 ticks
    // (2026-10-17T17-51-47, tick 1211; 2026-10-17T18-02-10, ticks 625-627).
    const carried = item.holder !== undefined ? item.holder !== null
      : !!near && near.d < 60 && !!wasOffset
        && Math.abs(wasOffset.dx - near.dx) <= 8 && Math.abs(wasOffset.dz - near.dz) <= 8;

    // A launched weapon is in the air, but which way it is going is only known
    // from the next read. Our own arrow then reads as leaving and is never a
    // threat; nothing else is needed to tell whose it is.
    if (launched) {
      sticky.set(item.slot, stickyTicks);
      return { inFlight: !carried, closing: false, speed: 0, pace: 0, vz: 0, carried };
    }
    if (!was) return { inFlight: left > 0, closing: false, speed: 0, pace: 0, vz: 0, carried };
    const fresh = jump > slack;
    sticky.set(item.slot, fresh ? stickyTicks : Math.max(0, left - 1));
    // The fastest it has closed over the last three reads: a weapon pausing
    // mid-flight keeps its pace, a weapon crawling never gets one.
    const wasRange = from(was);
    const ownRange = from(now);
    // Travelling away from us along x, on the far side of us: it has gone past.
    // Read from the range, a star crossing our line still closed in depth for
    // a read or two after it passed (18 reads in 2 games, scratch/passed-stars.mjs);
    // its direction says it at once, and a ball that steers back reads as
    // coming again on the read it turns.
    // Once past, it stays past until it moves back toward us: Rudolf's star
    // stopped on the floor 60 beyond Davis, slid 5 back, read as closing and
    // the block turned him to face it (2026-10-30T21-18-33, tick 1494).
    const vx = now.x - was.x;
    const away = Math.sign(vx) === Math.sign(now.x - meX);
    if (Math.abs(vx) > slack) { if (away) gone.add(item.slot); else gone.delete(item.slot); }
    const passed = gone.has(item.slot);
    const recent = [...(speeds.get(item.slot) ?? []), wasRange - ownRange].slice(-3);
    speeds.set(item.slot, recent);
    // Depth per read, averaged over the last three. A thrown weapon keeps the
    // depth speed of the fighter who threw it: Rudolf walks toward our line
    // as he throws, so a star thrown while Henry stepped off the line followed
    // him at his own walking pace, 14-18 off, and hit (2026-09-25T05-18-30,
    // ticks 980-987).
    const zs = [...(zSpeeds.get(item.slot) ?? []), now.z - was.z].slice(-3);
    zSpeeds.set(item.slot, zs);
    // A pause only keeps a weapon coming if it was coming before it paused. A
    // Deep ball that flew past Dennis and ended 15 behind him read the same
    // range twice and turned closing again; the block turned him around to
    // face it (2026-10-02T18-01-00, tick 1281).
    const lastMove = recent.slice(0, -1).reverse().find((v) => v !== 0) ?? 0;
    const still = jump === 0 ? (stillFor.get(item.slot) ?? 0) + 1 : 0;
    stillFor.set(item.slot, still);
    const was2Range = from(was2);
    return { inFlight: (fresh || sticky.get(item.slot) > 0) && !carried,
             // Closing across two reads, and inclusive: a weapon pausing
             // mid-flight (its range read the same twice in a row) is still
             // coming only if it was already closing before the pause.
             closing: still < STILL_READS && (ownRange < wasRange
               || (ownRange === wasRange && lastMove > 0)
               || (was2Range != null && ownRange <= was2Range && lastMove > 0)),
             // Units closed per read, which is what turns distance into time.
             speed: was.range - now.range,
             pace: Math.max(...recent),
             vz: zs.reduce((s, v) => s + v, 0) / zs.length,
             passed,
             carried };
  };
}

/**
 * Whether a weapon is in our hands, read from whether it moves with us.
 *
 * A read only carries evidence when we actually moved. Standing still, a weapon
 * lying at our feet holds exactly the offset a carried one does, so "the offset
 * did not change" confirms a weapon we are not holding — and the recordings show
 * what that costs: a knife thrown at us was claimed as our own the moment it
 * came inside `HELD_DX`, 203 ticks of one loss run reading `holding
 * rudolf_weapon` with 152 changes of mind. The verdict is therefore only revised
 * when our own displacement makes the two cases distinguishable, and otherwise
 * the last verdict stands.
 *
 * The evidence is taken from the read of the last verdict, not the last tick:
 * walking 3-5 a tick crossed the old 4-unit test only on some ticks, and a
 * carried bottle swaying in hand (dx -5 to 4) then read as dropped, 34 ticks
 * of `holding null` with the milk in hand (2026-10-04T20-44-39, ticks
 * 1290-1324). After `move` of our own travel, a weapon lying still has
 * shifted that much and a carried one by no more than its sway.
 */
export function createHeldTracker({ move = 16, sway = 10 } = {}) {
  const anchor = new Map();
  const verdict = new Map();
  return (me, item) => {
    const mx = Math.round(me.x);
    const mz = Math.round(me.z);
    const dx = Math.round(item.x - me.x);
    const dz = Math.round(item.z - me.z);
    const was = anchor.get(item.slot);
    if (!was) { anchor.set(item.slot, { dx, dz, mx, mz }); return false; }
    const moved = Math.abs(was.mx - mx) > move || Math.abs(was.mz - mz) > move;
    // No evidence yet: keep what we last concluded rather than restating
    // "still holding it" from reads that could not tell the difference.
    if (!moved) return verdict.get(item.slot) ?? false;
    const stable = Math.abs(was.dx - dx) <= sway && Math.abs(was.dz - dz) <= sway;
    anchor.set(item.slot, { dx, dz, mx, mz });
    verdict.set(item.slot, stable);
    return stable;
  };
}

/**
 * The entity pool keeps fighters from a finished match. They still read as
 * alive, at whatever health they ended on, and nothing in the entity marks them
 * as retired — a summary screen after a 1v1 was found holding two fighters from
 * the match before it, which the executor then counted as enemies and walked
 * toward.
 *
 * What separates them from a real fighter is that nothing about them changes.
 * A fighter in play always moves through frames, and `waiting` counts down on
 * every one, so a signature that has not changed for a second belongs to an
 * entity the game has stopped simulating.
 *
 * This is stateful, so the caller holds one per run and passes it in. Items are
 * deliberately not checked: a weapon lying on the ground is motionless and
 * still very much real.
 */
export function createLiveness({ staleMs = 1000 } = {}) {
  const seen = new Map();
  return (f) => {
    const sig = `${f.frame}:${f.waiting}:${Math.round(f.x)}:${Math.round(f.y)}:${Math.round(f.z)}:${f.hp}`;
    const prev = seen.get(f.slot);
    const now = Date.now();
    if (!prev || prev.sig !== sig) {
      seen.set(f.slot, { sig, at: now });
      return true;
    }
    return now - prev.at < staleMs;
  };
}

/**
 * `human` is the reliable way to find our own fighter, and the only one that
 * survives Phase 1: Jev and a COM playing the *same character* means the name
 * matches two entities. An explicit slot wins over it; the name is a last
 * resort for a run where no slot is human-controlled.
 */
/**
 * The view is LF2's 794 units wide and follows the human player, clamped at the
 * stage ends. A fighter whose body is past its edge is off the screen, which is
 * also where the observer saw Henry's shots go nowhere: every "enemy not on
 * screen" note of 2026-09-23 had Rudolf 398 or more from Henry. The margin
 * keeps half a body inside.
 */
const VIEW_HALF = 397;
const ON_SCREEN_MARGIN = 30;

/** Everything loose on the stage that can be flying at us: items, then energy. */
export const airborne = (arena) => [...(arena.items ?? []), ...(arena.energy ?? [])];

export function readArena(entities, { slot, name, isLive, heldTracker, motionTracker, energyTracker,
                                      ownEnergyTracker, stageWidth = Infinity, stageDepth = null } = {}) {
  const fighters = entities.filter((e) => e.type === 0).map(readFighter);
  const me = (slot !== undefined && fighters.find((f) => f.slot === slot))
    || fighters.find((f) => f.human)
    || (name && fighters.find((f) => f.name?.toLowerCase() === name.toLowerCase()));
  if (!me) return null;

  // Our own fighter is never liveness-checked: lying dead is motionless, and
  // dropping ourselves would end the run.
  const others = fighters.filter((f) => f !== me && f.alive && (!isLive || isLive(f)));
  const cameraX = Math.min(Math.max(me.x, VIEW_HALF), Math.max(VIEW_HALF, stageWidth - VIEW_HALF));
  // The margin keeps a body half out of view from counting, which only
  // happens at a view edge inside the stage: with the camera held at a stage
  // end, Deep lying at x 0 next to Dennis read off the screen and only
  // close_distance and wait were offered (2026-09-29T17-41-03, tick 233).
  const viewLeft = cameraX <= VIEW_HALF ? -Infinity : cameraX - VIEW_HALF + ON_SCREEN_MARGIN;
  const viewRight = cameraX >= stageWidth - VIEW_HALF ? Infinity : cameraX + VIEW_HALF - ON_SCREEN_MARGIN;
  const geo = (e) => {
    const dx = e.x - me.x;
    const dz = e.z - me.z;
    const dy = e.y - me.y;
    return { ...e, dx, dz, dy, gap: Math.abs(dx), zGap: Math.abs(dz), yGap: Math.abs(dy),
             range: Math.hypot(dx, dz),
             side: dx >= 0 ? 'right' : 'left',
             infront: (dx >= 0) === (me.facing === 'right'),
             // Level where the executor presses without stepping in depth, so
             // an option called level fires as described (was Z_TOLERANCE 12).
             // Depth alone: with height counted too, a ball at chest height,
             // John's force field (38 off the ground) and any fighter in a jump
             // read as off our line, and the options told the model to line
             // up in depth with an enemy it was already level with, 1,248
             // asks in 25 games v John (2026-10-31, scratch/height-asks.mjs).
             // A jumping enemy is out of reach by `unhittable` instead.
             aligned: Math.abs(dz) <= BOT.AIM_MAX_Z,
             onScreen: e.x >= viewLeft && e.x <= viewRight };
  };

  const threats = others.filter((f) => f.team !== me.team).map(geo)
    .sort((a, b) => a.range - b.range);
  // Read once here so the executor, the options and the log all mean the same
  // thing by "vulnerable" rather than each re-deriving it from the frame.
  for (const t of threats) {
    t.doing = doing(t);
    t.vulnerable = VULNERABLE.has(t.doing);
    // Whether the window is free or merely looks free: see HELPLESS.
    t.helpless = HELPLESS.has(t.doing);
  }
  const allies = others.filter((f) => f.team === me.team).map(geo);

  const items = entities.filter((e) => ITEM_TYPES.has(e.type) && e.name !== 'broken_weapon')
    .map((e) => geo({ slot: e.slot, name: e.name, id: e.id, type: e.type, x: e.x, y: e.y, z: e.z, frame: e[F.frame],
                      group: e.group, holder: holderOf(e),
                      // Its frame hits (an itr kind 0): thrown, falling or bouncing. A
                      // stone blocked at 39 rolled back in at 1-5 a read, too slow for
                      // the motion test, and hit Freeze for 60 (2026-10-16T00-52-59,
                      // ticks 385-397).
                      hurts: !!framesFor(e.id)?.[e[F.frame]]?.itr?.some((b) => b.kind === 0),
                      // On a frame the game lets a hand take it from (px.js: state 1004
                      // light, 2004 heavy). Spent arrows and stars lie in 1003 until
                      // they vanish and are never picked up.
                      pickable: PICK_STATES.has(framesFor(e.id)?.[e[F.frame]]?.state) }))
    // Every fighter is handed in, because the carried test needs the holder:
    // the same read that says "this weapon moved" has to be able to say "but it
    // moved with the fighter standing next to it".
    .map((i) => ({ ...i, ...(motionTracker
      ? motionTracker(i, [me, ...others])
      : { inFlight: false, closing: false, carried: false }) }))
    .map((i) => (i.hurts && !i.carried ? { ...i, inFlight: true } : i))
    // In the air, loose and coming our way at a thrown weapon's speed: the one
    // test every consumer means by "a thrown weapon". Not our own side's: Henry
    // overtaking his own arrow (an item, type 1) on a run read it as closing,
    // and 89 lane dodges and 9 blocks since 09-20 were against it
    // (scratch/own-item-dodges.mjs); one stepped him off a dazed Davis's line
    // (2026-10-02T17-58-16, tick 1179).
    // One that has gone past us is not coming (`passed`); a block turned to it
    // would turn its back on the next one.
    .map((i) => ({ ...i, hostile: i.inFlight && !i.carried && i.closing && !i.passed && i.group !== me.team
      && (i.hurts || (i.pace ?? 0) >= MIN_THROWN_SPEED) }));

  const inHand = items.filter((i) => i.gap <= HELD_DX && i.zGap <= HELD_DZ);
  // The holder field when the read has it; the motion guess only without it.
  const guessed = inHand.filter((i) => i.holder === undefined);
  const held = items.find((i) => i.holder != null && i.holder === me.slot)
    ?? (heldTracker ? guessed.find((i) => heldTracker(me, i)) : guessed[0]) ?? null;
  const ground = items.filter((i) => i !== held)
    .map((i) => ({ ...i, contested: others.some((o) => Math.hypot(o.x - i.x, o.z - i.z) < i.range) }))
    .sort((a, b) => a.range - b.range);

  // A thrown weapon is not a thing to walk over and pick up, and it is not a
  // thing to ignore either: it is the attack that lands most often. A weapon
  // carried in a hand is neither, whatever its idle sway looks like in the
  // motion read.
  // Only the enemy's: our own ball flies away from us, but a chaser turns and
  // reads as closing. A cast object that has ended stays in its pool slot where
  // it stopped, never moving again, so the motion read drops it.
  const energy = entities.filter((e) => e.type === ENERGY_TYPE && e.group !== me.team)
    // Its HP runs its life: some balls end when it runs out (see `lifeTicks`).
    .map((e) => geo({ slot: e.slot, name: e.name, id: e.id, type: e.type, x: e.x, y: e.y, z: e.z, frame: e[F.frame],
                      hp: e[F.hp], group: e.group }))
    .map((i) => ({ ...i, energy: true, ...((energyTracker ?? motionTracker)
      ? (energyTracker ?? motionTracker)(i, [])
      : { inFlight: false, closing: false, carried: false }) }))
    // Past us too (`passed`). A ball that steers back is read afresh each
    // read, and counts again from the read it turns toward us.
    .map((i) => ({ ...i, hostile: i.inFlight && i.closing && !i.passed && (i.pace ?? 0) >= MIN_ENERGY_SPEED }))
    .sort((a, b) => a.range - b.range);
  // Our side's energy, for the log only: the review could not tell our ball
  // from none at all. Its own tracker, so the enemy's reads are unchanged.
  const ownEnergy = entities.filter((e) => e.type === ENERGY_TYPE && e.group === me.team)
    .map((e) => geo({ slot: e.slot, name: e.name, id: e.id, type: e.type, x: e.x, y: e.y, z: e.z, frame: e[F.frame],
                      hp: e[F.hp], group: e.group }))
    .map((i) => ({ ...i, energy: true, hostile: false, ...(ownEnergyTracker
      ? ownEnergyTracker(i, [])
      : { inFlight: false, closing: false, carried: false }) }))
    .sort((a, b) => a.range - b.range);

  // What blocks walking: anything but a fighter whose frame carries an itr
  // kind 14 (Freeze's ice columns for 175 ticks, a stone or box lying), from
  // either side. Louis ran on the spot into an enemy column for 130 ticks
  // (note 2026-10-05T21-18-18, tick 1739); Freeze stalled on his own
  // (2026-10-05T21-37-59, ticks 1008-1068). A column (type 3) breaks at the
  // first hit from anyone (px.js sends it to its `hit` frame, then
  // `disappear`); a stone or box (type 2) is knocked about and Attack beside
  // it picks it up, so `breaks` is the column only. An enemy's force field
  // (itr kind 9, John's) is one too, as `field`: px.js hits a fighter who
  // touches it (40, knocked down) and turns any ball but a 3005 back at its
  // thrower. Hitting a fighter sets the field's HP to 0, so it ends there.
  const walls = entities.filter((e) => e.type !== 0).map((e) => {
    const itr = framesFor(e.id)?.[e[F.frame]]?.itr ?? [];
    const field = e.group !== me.team && itr.find((i) => i.kind === 9);
    const box = field || itr.find((i) => i.kind === 14);
    return box ? { ...geo({ slot: e.slot, name: e.name, x: e.x, y: e.y, z: e.z }),
                   half: box.w / 2, zHalf: box.zwidth ?? BOT.HIT_Z, breaks: !field && e.type === 3,
                   ...(field && { field: true, damage: field.injury, knocksDown: field.fall > 60 }) } : null;
  }).filter(Boolean);

  const flying = [...ground, ...energy].filter((i) => i.hostile && i.range <= PROJECTILE_RANGE)
    .sort((a, b) => a.range - b.range);

  // Every enemy fighter is at 0 HP: the fight is over, so nothing should be pressed (the user, 2026-11-29: "i don't
  // think we should be punching if the enemy is already dead ... make it global"). Read from HP, not from `threats`,
  // which also leaves out a fighter that reads unchanged for a second. Rudolf's copies are fighters on his team
  // with 10 HP each, so they keep this false while any stands: in 3 of 28 games with copies they outlived him by
  // 77-380 ticks, and the game does not end until they are down. In the 82 games of 11-22 to 11-26, 15 pressed keys
  // after the kill, 110 ticks: 58 punching or throwing a dead enemy still held, 33 the model's moves, 19 a block or
  // step against a ball still in flight.
  const foes = fighters.filter((f) => f !== me && f.team !== me.team);
  const foesDown = !threats.length && foes.some((f) => !f.alive);
  return { me, threats, allies, held, items: ground, energy, ownEnergy, walls, flying, stageWidth, stageDepth,
           nearest: threats[0]?.gap ?? Infinity, foesDown };
}

/**
 * States that are a locked animation rather than a choice: the fighter cannot
 * move, block or attack for as long as they run. These are the punish windows —
 * `17` is drinking (`55:weapon_drink` in the data), and a fighter that stops to
 * drink is defenceless for seconds at a time.
 */
const LOCKED_STATES = {
  8: 'broken_guard',
  10: 'caught',
  13: 'frozen',
  17: 'drinking',
  18: 'burning',
};

/**
 * State 15 is the game's "other" state, and it covers moves that have little
 * in common. All of it used to read as `throwing`, and helpless: Jev was told
 * a Rudolf landing from a jump (2-3 ticks) "cannot move or block" and offered
 * a rush at it, and his 1-second clone cast read the same as that. So it is
 * told apart by the frame's name: the landing crouch and the skid out of a
 * run are over before any answer arrives; a weapon throw and a cast (Rudolf's
 * vanish and his double) are real windows.
 */
function otherState(frames, n, from) {
  // A move can end on a pick frame: Louis's Fj (247-258) runs on into
  // picking_light (115) with nothing picked, and read as picking_up 8 times in
  // run11 while the game counted 0 pickups (run 2026-10-05T21-18-18, t219). A
  // real pick starts from the fighter's own pose, never by a frame's `next`.
  // A cast's own later frames (state 15: Rudolf's vanish and double, John's heal and field) stay a cast, not
  // 'recovering' from its first frame (Neon's sweep, 2026-11-23).
  if (from != null && frames[from]?.next === n && !frames[from]?.name?.startsWith('picking') && frames[n]?.state !== 15) return 'recovering';
  const name = frames[n]?.name;
  if (!name) return 'casting';
  if (name === 'crouch' || name === 'crouch2') return 'landing';
  // The dash attack's frames past its hit (90-92) read as casting, a run-in window.
  if (name === 'dash_attack') return 'recovering';
  if (name === 'stop_running' || name === 'heavy_stop_run') return 'skidding';
  if (name.startsWith('picking')) return 'picking_up';
  if (name.endsWith('_thw')) return 'throwing';
  return 'casting';
}

/**
 * The subset of vulnerability that is genuinely unanswerable: a locked animation
 * cannot move, block or attack, so walking in and hitting it costs nothing.
 *
 * `recovering` is deliberately not in here. It means the enemy has no hitbox now
 * and none within the lookahead, which reads as a free hit but is also exactly
 * what the frame after releasing a thrown weapon looks like — the runs show the
 * damage arriving from the weapon while the fighter reads as recovering. Walking
 * in on that is a trade, not a punish, which is the distinction this set draws.
 */
// Not burning: a fighter on fire is in the air falling and lands lying down. Of 105 punches, run attacks and rushes
// started at a burning enemy in 112 games since 2026-11-05, 8 landed (8%), against 36 of 44 at a staggered or dizzy
// one (the user's note, 2026-11-10T23-47-58 tick 573: "his opponent fell yet he rushed to attack").
const HELPLESS = new Set([...Object.values(LOCKED_STATES).filter((s) => s !== 'burning'), 'throwing', 'casting']);

/** Doing values that mean the next moment is a free hit, or close to it. */
const VULNERABLE = new Set([...HELPLESS, 'recovering']);

/**
 * Whether a shot or swing started now cannot land. A fighter on the floor is
 * below anything fired or swung from standing. A jump is over in about 20
 * ticks, so from further off a shot arrives after the landing; treating every
 * jump as down held Henry's specials while Rudolf hopped 200-380 away, which
 * the observer saw as passing up open chances.
 */
const JUMP_CLEAR_GAP = 200;

/**
 * A fighter's dance of pain (state 16, frames 226-229 in every fighter's file,
 * 28 ticks): the ticks `left` in it and the ticks `gone` since it began, or
 * null when it is not in one. The game puts a fighter there once its fall
 * value passes 40, sets it to 60, and takes 1 off a tick; a hit knocks it
 * down past 60, so only a hit whose fall is more than the ticks gone does.
 * That held for 306 of 306 of our hits (scratch/dop-fall-rule.mjs).
 */
export function painWindow(t) {
  const frames = t && framesFor(t.id);
  if (frames?.[t.frame]?.state !== 16) return null;
  const left = ticksToEnd(frames, t.frame, t.waiting ?? 0);
  const whole = ticksToEnd(frames, 226, 0);
  return Number.isFinite(left) && Number.isFinite(whole) ? { left, gone: Math.max(0, whole - left) } : null;
}

/**
 * How fast the depth gap and the x gap to each enemy are shrinking, in units
 * a tick over the last few reads, whoever is walking; set as `zClosing` and
 * `xClosing` on each threat. The enemy's own speeds, ours left out, are set
 * as `xComing` (toward us) and `zSpeed` (+ is down the screen). One per run,
 * called on every arena.
 */
export function createDepthTrend(reads = 3) {
  const seen = new Map();
  const trend = (gaps) => (gaps.length > 1 ? (gaps[0] - gaps.at(-1)) / (gaps.length - 1) : 0);
  return (arena) => {
    for (const t of arena?.threats ?? []) {
      const s = seen.get(t.slot) ?? { z: [], x: [], own: [], ownZ: [] };
      s.z.push(t.zGap);
      s.x.push(t.gap);
      s.own.push(t.x);
      s.ownZ.push(t.z);
      if (s.z.length > reads + 1) { s.z.shift(); s.x.shift(); s.own.shift(); s.ownZ.shift(); }
      seen.set(t.slot, s);
      t.zClosing = trend(s.z);
      t.xClosing = trend(s.x);
      // The enemy's own x speed toward us, whoever else is walking: the gap
      // also shrinks when we walk in, and the keep-away jump (removed
      // 2026-10-10) fired on that (78-83% of its jumps followed our own
      // approach, 2026-10-02T21-03 to 21-24).
      const toUs = Math.sign((arena.me?.x ?? t.x) - t.x);
      t.xComing = s.own.length > 1 ? -trend(s.own) * toUs : 0;
      // The enemy's own depth speed (z units a tick, + is down the screen):
      // the gap's trend also moves with our own steps, and an on-line special
      // aimed with it stepped up and down each tick for 40 ticks without
      // starting (note 2026-10-04T20-39-58, tick 1395).
      t.zSpeed = s.ownZ.length > 1 ? -trend(s.ownZ) : 0;
    }
  };
}

// A falling body is not on this list (council lf2-s8 D6, the user 2026-12-01: "remove it"). It can be hit while it
// falls by a hit whose fall is over 40 (px.js @895685; `fallingFact` in options.mjs says which), and a falling enemy
// 100 or more away was hidden from every attack: John's ball hit one for 55 from 201 while this said it couldn't
// (2026-11-02T11-22-43, ticks 1402-1403), and 8 of 9 such projectiles catch a falling enemy past 100.
export const unhittable = (t) => !!t && (t.doing === 'knocked_down'
  || (t.doing === 'in_the_air' && t.gap < JUMP_CLEAR_GAP));

/**
 * Whether a shot can reach the enemy: on the screen, or inside the fighter's
 * measured shot range. Henry's arrow flies on past the edge of the view, and
 * the runs have it landing about 6 in 10 from 400-449, but the screen alone
 * cut every shot off at 367 (the half-view less a body): with Rudolf 320-375
 * away the observer marked two chances to fire that were never offered.
 * A shot with no measured range (Rudolf's star flies until it hits)
 * reaches off the screen as well.
 */
export const inSight = (t, profile) => !!t && (t.onScreen !== false
  || (profile?.basicAttack?.kind === 'ranged'
    && (profile.basicAttack.range == null || t.gap <= profile.basicAttack.range)));

/**
 * The busy states by their own names. Falling (12) and the dance of pain (16)
 * read as staggered, so a fighter knocked into the air was told it was
 * staggered while the question said it was falling (141 landing asks,
 * 2026-10-30).
 */
const BUSY_WORD = { 11: 'staggered', 12: 'falling', 14: 'knocked_down', 16: 'dizzy' };
/**
 * Moves that run in states of their own and read as standing: John's and the
 * Sorcerer's heal (1700), Rudolf's and Louis's transforms (500, 501, 9995, 9996).
 * scratch/doing-audit.mjs.
 */
const CAST_STATES = new Set([500, 501, 1700, 9995, 9996]);

// Each fighter's current frame and the one before it, by slot: see otherState.
const curFrame = new Map(), prevFrame = new Map();
/** Forgets the frames seen so far: offline tools that rebuild asks from unrelated logged moments call it before each one,
 * so one moment's frame is not read as the previous frame of the next (Grok's audit, 2026-11-23). Live play never calls it. */
export function resetFrameMemory() { curFrame.clear(); prevFrame.clear(); }

/** What a fighter is doing, read off its current frame rather than inferred. */
export function doing(f) {
  const frames = framesFor(f.id);
  const frame = frames?.[f.frame];
  if (!frame) return 'unknown';
  const key = f.slot ?? f.id;
  if (curFrame.get(key) !== f.frame) { prevFrame.set(key, curFrame.get(key)); curFrame.set(key, f.frame); }
  if (BUSY_STATES.has(frame.state)) return BUSY_WORD[frame.state];
  if (frame.state === 7) return 'blocking';
  // State 9 is the catcher's: an enemy held by the neck, then thrown. It
  // read as neutral, so the model was told the fighter stood free.
  if (frame.state === 9 && frame.name === 'catching') return 'holding_enemy';
  if (frame.state === 9 && frame.name === 'throw_lying_man') return 'throwing';
  // Before the hit test: the fire frames (203-206) carry an itr and read as
  // attacking, 67 ticks of our fighter burning in batches 2-4 (2026-10-17).
  if (LOCKED_STATES[frame.state]) return LOCKED_STATES[frame.state];
  // The ice frames are state 15 with no state of their own, and read as
  // casting while frozen solid, 49 ticks in the same batches.
  if (frame.name === 'ice') return 'frozen';
  // A roll (state 6) has no hurtbox and takes no keys until it ends. It read
  // as neutral, so the log and the reviews counted its ticks as ones the
  // fighter could act on (the user, 2026-10-18).
  // The flip upright from a fall runs on rowing frames of its own (100-101,
  // 108-109), in the air: told as a roll, it put the fighter on the floor.
  if (frame.state === 6) return rowingOf(frames).includes(f.frame) ? 'flipping' : 'rolling';
  if (CAST_STATES.has(frame.state)) return 'casting';
  const hit = ticksToHit(frames, f.frame, f.waiting);
  if (hit === 0) return 'attacking';
  if (hit !== null) return 'winding_up_attack';
  // An animation that throws something within the lookahead. Rudolf's star
  // frames have no hitbox of their own, so they read as `recovering`, a
  // window: the punish reflex shot into them and Jev was told the enemy was
  // open while four stars were on their way (2026-09-25T05-18-30, tick 1241).
  if (nextSpawn(frames, f.frame, f.waiting) !== null) return 'shooting';
  // Attacking state with nothing live ahead is the recovery tail of a swing —
  // committed, unable to block, and the classic moment to be punished in.
  // Unless the tail can go straight into another attack on a button: Dennis's
  // frames between balls (240, 260) lead to 241 and 261, whose Attack starts
  // the next ball. Read as recovering, Jev was told Dennis was helpless 260
  // away, ran in, and was hit by the next ball (note 2026-10-05T20-33-47,
  // tick 1279).
  // Deep's dash sword (301) is an attack state of its own.
  if (frame.state === 3 || frame.state === 301) return chainsOn(frames, f.frame) ?? 'recovering';
  // A catch move's frames between its hits (Louis's whirlwind throw, Rudolf's
  // transform from a catch) read as standing.
  if (frame.state === 9) return 'holding_enemy';
  // States 400 and 401 are the teleport's move to the enemy (px.js Y3W6), one
  // frame inside Woody's state-15 vanish. Read as neutral, 97 specials were
  // pressed into it and dropped (scratch/combo-frames.mjs).
  if (frame.state === 15 || frame.state === 400 || frame.state === 401) return otherState(frames, f.frame, prevFrame.get(key));
  if (frame.state === 2) return 'running';
  // A dash (run, then Jump) is a long low jump that read as standing: Rudolf
  // dashed 62 times in the last 60 runs.
  if (frame.state === 5) return 'dashing';
  if (frame.state === 1) return 'walking';
  if (frame.state === 4) return 'in_the_air';
  return 'neutral';
}

/**
 * 'shooting' when a transition from a frame ahead in a recovery tail (`hit_a`,
 * `hit_j`, ...) leads into a throw, else null. Walks the tail to its end, as
 * `ticksToEnd` does. A tail that leads into a swing stays a window: counted
 * too, it took 23-76% of the recovering ticks off Davis, Deep and Firen
 * (scratch/recovering-chains.mjs), most of them punch combos in reach.
 */
function chainsOn(frames, frameId) {
  let id = frameId;
  for (let hop = 0; hop < 12; hop++) {
    const frame = frames[id];
    if (!frame) return null;
    for (const to of Object.values(frame.transitions ?? {})) {
      if (typeof to !== 'number' || to === 0 || Math.abs(to) === 999) continue;
      if (nextSpawn(frames, Math.abs(to), 0) !== null) return 'shooting';
    }
    const next = frame.next;
    if (typeof next !== 'number' || next <= 0 || next === 999 || next === id) return null;
    id = next;
  }
  return null;
}

/**
 * Where something sits in depth relative to us, as it looks on screen: nearer
 * the camera (dz > 0) is lower down. "Closer to the camera" made Drex picture
 * a camera; the user, 2026-10-17.
 */
/**
 * By depth alone: a ball flies at chest height and John's force field stands
 * 38 off the ground, its hit box covering a standing body. Judged with height
 * too, the state called 106 of 122 fields and 121 of 166 balls and thrown
 * weapons within 13 "above you" or "below you" (10 games v John, 2026-10-31),
 * and Davis walked into a field told "below you, line gap 2"
 * (2026-10-31T17-56-56, ticks 362-379). `within` is the depth the thing hits
 * across: the field's own.
 */
const lineOf = (e, within = BOT.AIM_MAX_Z) => (Math.abs(e.dz ?? 0) <= within ? 'on your line' : e.dz > 0 ? 'below you' : 'above you');
/**
 * Distance and depth gap as numbers beside the words: "one_step" and "below
 * you" could not give 200 and 21, which the reach and line texts are in (the
 * user, 2026-10-18).
 */
const lineGap = (e) => Math.round(Math.abs(e.dz ?? 0));

/**
 * HP in numbers. The tiers it replaced (healthy above 70%, hurt, low, critical
 * below 15%) were ours, not the game's, which has no such bands; the user,
 * 2026-10-17. Below 0 once knocked out, so floored.
 */
const health = (f) => `${Math.max(0, f.hp)} of ${f.hpMax || 500}`;

/**
 * The bar in numbers rather than a tier: "some" could not tell Jev whether a
 * 200 MP special was affordable. A full bar is flagged because it does not
 * store more, so MP held back at the cap is refill thrown away. The refill
 * rate itself is left out: the cost texts already give the wait for each
 * special (the user, 2026-10-18).
 */
const mana = (f) => `${Math.min(f.mp, MP_CAP)} of ${MP_CAP}`;

/**
 * The state Jev sees. Nearest three threats only — the documented failure mode
 * is distraction by large irrelevant state, and the fourth enemy across the
 * stage has never changed an answer.
 */
// Standing and free to act reads as "standing" to the model; the log keeps
// "neutral" (the user asked what "neutral" was for, 2026-10-18).
const told = (d) => (d === 'neutral' ? 'standing' : d);

/*
 * Run F's three state lines (v7; each agreed by the user on 2026-11-08).
 */
/**
 * `open_ticks`, beside the enemy's state: the ticks until it can act again, in a state whose frames give an end
 * (dizzy from its own count, the rest from the frames left). Replayed on recorded games, within 2 ticks of what
 * happened for recovering 95%, dizzy 97%, throwing 92%, staggered 92%, broken guard 87%, casting 85%. Drinking,
 * frozen, caught and burning have no end in their frames and get no line.
 */
const OPEN_STATES = new Set(['staggered', 'dizzy', 'recovering', 'broken_guard', 'throwing', 'casting']);
function openTicks(t) {
  if (!t || !OPEN_STATES.has(t.doing)) return null;
  const pain = painWindow(t);
  if (pain) return pain.left;
  const frames = framesFor(t.id);
  if (!frames?.[t.frame]) return null;
  const left = ticksToEnd(frames, t.frame, t.waiting ?? 0);
  return Number.isFinite(left) ? left : null;
}
/**
 * `pose_ticks_left`, beside our own stance: the ticks until our block pose (frames 110-111) or broken guard (112) ends,
 * from the frames left. Only a D-combo special starts from the block pose and nothing from a broken guard, so a punch,
 * shot, run or step chosen there waits that long; a hit taken on the block starts the pose again (frame 111). Told
 * instead of taking those moves off the menu (the user, 2026-11-27, reverting 70cbb7a).
 */
function poseTicksLeft(me, myDoing) {
  if (myDoing !== 'blocking' && myDoing !== 'broken_guard') return null;
  const frames = framesFor(me.id);
  if (!frames?.[me.frame]) return null;
  const left = ticksToEnd(frames, me.frame, me.waiting ?? 0);
  return Number.isFinite(left) ? left : null;
}
/** `bottle`: the bottle an enemy holds, by name, for the milk and beer facts; the ask did not say which. */
const BOTTLES = new Set(['weapon6', 'weapon8']);
const bottleOf = (t, items = []) => {
  const b = items.find((i) => i.holder === t.slot && BOTTLES.has(i.name));
  return b ? plainName(b.name) : null;
};
/**
 * The enemy's fall meter (px.js `Xo`, read since 2026-11-08). Older logs lack it, so it is rebuilt from the state the
 * last hit left: a dizzy starts at 60, hurt 2 at 40, hurt 1 at 20, each less 1 a tick since.
 */
const HURT_METER = { 220: 20, 221: 20, 222: 40, 223: 40, 224: 40, 225: 40 };
export function fallMeter(t) {
  if (Number.isFinite(t.fall)) return t.fall;
  const pain = painWindow(t);
  if (pain) return Math.max(0, 60 - pain.gone);
  const set = HURT_METER[t.frame];
  return set != null ? Math.max(0, set - (t.waiting ?? 0)) : 0;
}
/**
 * `about_to_land`: our own ball, arrow or star still flying at an enemy on its line and short of it, with its class,
 * the ticks until its hit box meets that enemy's body, and what the hit does by the game's fall rule (px.js): the
 * hit's fall value (20 if none) is added to the enemy's fall meter, which falls 1 a tick until then; over 60 knocks
 * down, over 40 dizzies, anything less staggers. A frozen body always falls. An enemy free to block and facing the
 * shot reads "unless blocked". No line for a body lying, falling or in the air, or with an enemy ball on the line
 * in between, which the shot meets first: replayed on 898 recorded asks before those were left out, the shot hit a
 * falling enemy 50 of 210 times and one throwing its own ball 42 of 120, against 281 of 349 for one standing. Of the
 * hits, 381 of 487 came within 2 ticks of the count. The shot flies away from us, the way it left our hand. The
 * rush kept running in after our own ball had floored the enemy: 87 of 221 rushes with our ball on its way, over 283
 * CRAZY games (the user, 2026-11-08: "atleast our own ball is a safe middle ground").
 */
const LAND_LOOKAHEAD = 90;
function landing(shot, t, me, theirs) {
  const f = framesFor(shot.id)?.[shot.frame];
  const hit = f?.itr?.find((b) => b.kind === 0);
  if (!hit || ballSpent(shot) || Math.abs((shot.z ?? 0) - (t.z ?? 0)) > BOT.AIM_MAX_Z) return null;
  const dir = Math.sign(shot.x - me.x) || (me.facing === 'right' ? 1 : -1);
  if (Math.sign(t.x - shot.x) !== dir) return null;
  const state = framesFor(t.id)?.[t.frame]?.state;
  const fall = hit.fall || 20;
  if (state === 14 || state === 12 || (t.y ?? 0) < -10) return null;
  const meets = theirs.some((b) => Math.abs((b.z ?? 0) - (shot.z ?? 0)) <= BOT.AIM_MAX_Z && (b.x - shot.x) * dir > 0 && (t.x - b.x) * dir > 0);
  if (meets) return null;
  if (!framesFor(t.id)?.[t.frame]?.bdy?.[0]) return null;
  const ticks = ticksToMeet(shot, t, dir, LAND_LOOKAHEAD);
  if (ticks == null) return null;
  const meter = Math.max(0, fallMeter(t) - ticks) + fall;
  const does = state === 13 || meter > 60 ? 'knocks down' : meter > 40 ? 'dizzies' : 'staggers';
  const blocks = [0, 1, 7].includes(state) && (t.facing === 'left') === (dir > 0);
  return { ticks, does: blocks ? `${does}, unless blocked` : does };
}
function aboutToLand({ me, threats, ownEnergy = [], items = [], flying = [] }) {
  const theirs = flying.filter((b) => b.energy && b.hostile);
  const shots = [...ownEnergy.filter((i) => i.inFlight), ...items.filter((i) => i.group === me.team && i.inFlight && !i.carried && i.hurts)];
  let best = null;
  for (const shot of shots) for (const t of threats.slice(0, 3)) {
    const l = landing(shot, t, me, theirs);
    if (l && (!best || l.ticks < best.ticks)) best = { ...l, shot, t };
  }
  if (!best) return null;
  const what = best.shot.energy ? (ballNow(best.shot) ?? plainName(best.shot.name)) : plainName(best.shot.name);
  // A ball named by owner and frame ("Firen's ground fire") drops the owner after "your".
  const name = `your ${String(what).replace(/^(an?|the) /, '').replace(/^[A-Z][a-z]*'s /, '')}`;
  return `${name}${threats.length > 1 ? `, at e${best.t.slot}` : ''}, ${best.ticks} tick${best.ticks === 1 ? '' : 's'}, ${best.does}`;
}
const GUARD_CAP = 30;
const FALL_CAP = 70;
const guardMeter = (f) => `${Math.max(0, Math.round(f.guard ?? 0))} of ${GUARD_CAP}`;
const fallMeterStr = (f) => `${Math.max(0, Math.round(fallMeter(f)))} of ${FALL_CAP}`;
/** Guard state as its own field, never overwritten by a move or cast name. */
const guardStateOf = (d) => (d === 'blocking' ? 'blocking' : d === 'broken_guard' ? 'broken' : 'none');

/** Ticks until a lying enemy stands up, or null when not knocked down. */
function hittableInTicks(t) {
  if (t?.doing !== 'knocked_down') return null;
  const frames = framesFor(t.id);
  if (!frames?.[t.frame]) return null;
  const left = ticksToEnd(frames, t.frame, t.waiting ?? 0);
  return Number.isFinite(left) ? left : null;
}

/** Whether a spawned object (oid, action) has any live hitbox or body (excludes cosmetic sparks/puffs). */
const spawnLiveCache = new Map();
function isLiveSpawn(oid, action = 0) {
  const key = `${oid}:${action}`;
  if (spawnLiveCache.has(key)) return spawnLiveCache.get(key);
  const frames = framesFor(oid);
  let live = false;
  if (frames) {
    let f = action;
    const seen = new Set();
    for (let i = 0; i < 20 && frames[f] && !seen.has(f); i++) {
      seen.add(f);
      if ((frames[f].itr ?? []).length || (frames[f].bdy ?? []).length) { live = true; break; }
      const next = frames[f].next;
      if (typeof next !== 'number' || next <= 0 || next >= 999) break;
      f = next;
    }
  }
  spawnLiveCache.set(key, live);
  return live;
}

// kind 1 (the catch box every fighter carries on its walking frames 5-8 to grab a dizzy enemy) is left out: with it,
// takes_effect_in read 0 on every walking frame (Neon's sweep, 2026-11-23, run 2026-11-22T20-28-05 t10, t42).
const EFFECT_ITR = new Set([0, 10, 11, 15, 16]);
const EFFECT_STATES = new Set([400, 1700, 9995, 9996]);

/**
 * Universal, data-driven ticks until an enemy's current move takes effect:
 * ticks until its hitbox goes live, its utility state triggers, or its spawned
 * projectile/object/field appears. Works identically for every move.
 */
function takesEffectIn(t) {
  const frames = t && framesFor(t.id);
  if (!frames?.[t.frame]) return null;
  let id = t.frame;
  let elapsed = -(t.waiting ?? 0);
  const seen = new Set();
  let firstHit = null;
  let firstSpawn = null;
  for (let hop = 0; hop < 20 && frames[id] && !seen.has(id) && elapsed <= 60; hop++) {
    seen.add(id);
    const fr = frames[id];
    const ticks = Math.max(0, elapsed);
    if (!firstHit) {
      const hits = (fr.itr ?? []).filter((it) => EFFECT_ITR.has(it.kind));
      const weapon = (fr.wpoint ?? []).some((w) => w.kind === 1 && (w.attacking ?? 0) > 0);
      if (hits.length || weapon || EFFECT_STATES.has(fr.state)) {
        const reach = hits.length
          ? Math.max(0, ...hits.map((it) => (it.x + it.w) - (fr.centerx ?? 0)))
          : null;
        firstHit = { ticks, reach, speed: Math.abs(fr.dvx ?? 0) < 500 ? Math.max(0, fr.dvx ?? 0) : 0 };
      }
    }
    if (!firstSpawn && (fr.opoint ?? []).some((op) => isLiveSpawn(op.oid, op.action ?? 0))) {
      firstSpawn = { ticks };
    }
    if (firstHit && firstSpawn) break;
    elapsed += (fr.wait ?? 0) + 1;
    const next = fr.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    id = next;
  }
  // A7: a live box still carried toward us (Firen's fire run, 10 a tick) takes effect when it closes the gap, as
  // `incoming` reads it, not at once (the trail it lays is not the hit that matters, and read 0 at 250 away).
  const facesUs = (t.facing === 'right') === (t.dx < 0);
  // Only when its chain carries the box that far (the run loops; a kick that steps 3 a tick for a few frames does not).
  const sweep = firstHit?.ticks === 0 ? nextHit(frames, t.frame, t.waiting ?? 0, 0)?.sweep ?? 0 : 0;
  if (firstHit && firstHit.ticks === 0 && firstHit.reach != null && firstHit.speed > 0 && facesUs && (t.gap ?? 0) > firstHit.reach + 20
      && sweep + 20 >= (t.gap ?? 0)) {
    return Math.ceil(((t.gap ?? 0) - firstHit.reach) / firstHit.speed);
  }
  if (firstSpawn && (!firstHit
      || (firstHit.reach != null && (t.gap ?? Infinity) > firstHit.reach + 20)
      || (firstHit.ticks === 0 && firstSpawn.ticks > 0))) {
    return firstSpawn.ticks;
  }
  return firstHit ? firstHit.ticks : null;
}

/** Enemy lift move (itr kind 10/11, e.g. Henry's flute) lifting us, or post-flute fall (px.js A3 < 0). */
function liftedBy(arena) {
  const { me, threats = [] } = arena;
  for (const t of threats) {
    const f = framesFor(t.id)?.[t.frame];
    if (!f?.itr?.some((i) => i.kind === 10 || i.kind === 11)) continue;
    if (me?.lifted || doing(me) === 'falling' || me.frame === 182) {
      const moveName = (f.name ?? 'lift').replace(/_/g, ' ');
      return `${t.name}'s ${moveName}`;
    }
  }
  if (me?.lifted) return "Henry's flute";
  return null;
}

/** Enemy ground fire currently touching our body (Firen's ground_fire, itr box ~36 wide). */
function groundFireUnder(arena) {
  const me = arena.me;
  for (const e of arena.energy ?? []) {
    if (framesFor(e.id)?.[e.frame]?.name !== 'ground_fire' || e.x == null || e.z == null) continue;
    if (Math.abs(e.x - me.x) <= 18 + BODY_HALF && Math.abs(e.z - me.z) <= Z_TOLERANCE) return e;
  }
  return null;
}

function projectileEta(i, me) {
  const paced = i.pace > 0 ? Math.max(1, Math.round(i.range / i.pace))
    : i.speed > 0 ? Math.max(1, Math.round(i.range / i.speed)) : null;
  if (i.energy && me?.x != null && i.x != null) {
    return ticksToMeet(i, me, Math.sign(me.x - i.x) || 1) ?? paced;
  }
  return paced;
}

/**
 * Ground left between a fighter and the stage edge on the side away from the other one (the owner, 2026-11-24:
 * knowing the corner is useful). Null when the stage width was not read.
 */
function edgeBehind(f, other, stageWidth) {
  if (!f || !other || !Number.isFinite(stageWidth) || f.x == null || other.x == null) return null;
  return Math.round(Math.max(0, other.x >= f.x ? f.x : stageWidth - f.x));
}

/**
 * Louis's armour, on his threat row (the student reads that row; the move list of a taught fighter is cut). Pin test
 * 2026-11-11 (scratch/armour-test.mjs, Davis's punch on a pinned Louis): standing 2 HP and no stagger, running 1-2,
 * every attack or wind-up frame 20 and a stagger, standing with guard meter 10 also 20. px.js lets fire, ice and
 * piercing hits through (council-families.md, 2026-11-23). Said only where the test settles it; null elsewhere
 * (staggered, falling, dashing, ...). LouisEX has thrown it off.
 */
const ARMOUR_ON = new Set(['neutral', 'walking', 'running', 'in_the_air', 'blocking']);
const ARMOUR_OFF = new Set(['attacking', 'winding_up_attack', 'casting', 'shooting']);
function louisArmour(t) {
  if (t?.name !== 'Louis') return null;
  if (ARMOUR_OFF.has(t.doing)) return 'off while he attacks: a hit now deals full damage and staggers him';
  if (!ARMOUR_ON.has(t.doing)) return null;
  // A block with the meter up takes the hit as a block, which the armour line has nothing to add to.
  if ((t.guard ?? 0) > 1) return t.doing === 'blocking' ? null : 'off while his guard meter is above 1: a hit now deals full damage and staggers him';
  return 'on: a hit now deals a tenth of its damage and does not stagger him, unless it is a fire, ice or piercing hit';
}

/**
 * How fast an enemy's move follows us up or down the lanes, against our own walk there, when its frame steers:
 * Firen's burning run (state 19) and Deep's dash sword (state 301) at the fighter's running_speedz (px.js @867045,
 * the LF Empire states page), Dennis's whirlwind kick and Woody's fly crash by their frames' dvz. Null otherwise.
 * Stepping off its line works only as fast as our walk beats it: Davis 2.5 against Firen's 1.58 (council lf2-s8 E).
 */
function laneSteer(t, me) {
  // What the move can do, not a claim that the enemy is steering it (lf2-s10, Seat C): the frame allows it.
  const speed = laneSpeed(framesFor(t.id)?.[t.frame], headerFor(t.name));
  if (!speed) return null;
  const mine = headerFor(me.name)?.walking_speedz;
  return `can be steered up or down the lanes at ${Math.round(speed * 100) / 100} a tick${mine ? `; you walk up or down at ${mine}` : ''}`;
}

export function semanticState({ arena, profile }) {
  const { me, threats, allies, held, flying, walls = [] } = arena;
  const myDoing = doing(me);
  const myEdge = edgeBehind(me, threats[0], arena.stageWidth);
  const lifted = liftedBy(arena);
  const fire = groundFireUnder(arena);
  return {
    me: {
      archetype: profile?.archetype ?? 'unknown',
      hp: health(me),
      mp: mana(me),
      guard_meter: guardMeter(me),
      guard_state: guardStateOf(myDoing),
      holding: held ? plainName(held.name) : 'none',
      stance: told(myDoing),
      ...(poseTicksLeft(me, myDoing) != null && { pose_ticks_left: poseTicksLeft(me, myDoing) }),
      ...(lifted && { lifted_by: lifted }),
      ...(me.thrown && !lifted && { thrown: true }),
      ...(me.holdPunches != null && { punches_this_hold: me.holdPunches }),
      facing: me.facing,
      ...(myEdge != null && { edge_behind: myEdge }),
    },
    // Separate fields so guard state, pose, current move, and timing never overwrite each other.
    threats: threats.slice(0, 3).map((t, i, near) => {
      const move = enemyMoveNow(t);
      const effectIn = takesEffectIn(t);
      const hitIn = hittableInTicks(t);
      return {
        ...(threats.length > 1 ? { id: `e${t.slot}` } : {}),
        distance: Math.round(t.gap),
        side: t.infront ? 'front' : 'behind',
        facing: t.facing ?? 'unknown',
        ...(edgeBehind(t, me, arena.stageWidth) != null && { edge_behind: edgeBehind(t, me, arena.stageWidth) }),
        line: lineOf(t),
        line_gap: lineGap(t),
        doing: told(t.doing),
        ...(move && { move }),
        ...(laneSteer(t, me) && { steers: laneSteer(t, me) }),
        ...(effectIn != null && { takes_effect_in: effectIn }),
        guard_meter: guardMeter(t),
        guard_state: guardStateOf(t.doing),
        fall_meter: fallMeterStr(t),
        vulnerable: t.vulnerable,
        ...(openTicks(t) != null && { open_ticks: openTicks(t) }),
        ...(hitIn != null && { hittable_in_ticks: hitIn }),
        ...(bottleOf(t, arena.items) && { bottle: bottleOf(t, arena.items) }),
        ...(louisArmour(t) && { armour: louisArmour(t) }),
        hp: health(t),
        mp: `${Math.min(t.mp ?? 0, MP_CAP)} of ${MP_CAP}`,
        ...(enemyMoves(t) && !near.slice(0, i).some((o) => o.id === t.id) && { special_moves: enemyMoves(t) }),
      };
    }),
    ...(aboutToLand(arena) && { about_to_land: aboutToLand(arena) }),
    danger: [
      ...flying.filter((i) => !ballSpent(i)).slice(0, 2).map((i) => {
        const eta = projectileEta(i, me);
        return {
          what: (i.energy && ballNow(i)) || plainName(i.name),
          distance: Math.round(i.range),
          ...(eta != null && { arrives_in_ticks: eta }),
          line: lineOf(i),
          line_gap: lineGap(i),
        };
      }),
      ...walls.filter((w) => w.field).map((w) => ({
        what: 'force field',
        distance: Math.round(w.range),
        side: w.infront ? 'front' : 'behind',
        line: lineOf(w, w.zHalf),
        line_gap: lineGap(w),
      })),
      // B4: in the block pose the fire's touches are blocked hits that start the pose again (open-issues #19).
      ...(fire ? [{ what: "enemy's ground fire", under_you: true, ...(doing(me) === 'blocking' ? { in_your_block: 'each touch is a blocked hit that starts your block pose again until your guard breaks; no step, walk or jump leaves the pose, only a special that starts from Defend' } : {}) }] : []),
    ],
    phase: {
      enemies_left: threats.length,
      allies: allies.length,
      ally_status: allies.length ? health(allies[0]) : 'none',
    },
  };
}

/** A plain jump's frames; a jump attack (80-84) or a dash (213-) leaves them. */
const JUMP_FRAMES = new Set([210, 211, 212]);
/**
 * Ticks into the jump of each enemy in a plain jump, by slot: `clock(arena,
 * tick)` once per live tick returns `slot => ticks | null`. The long leap's
 * option says it (`leapText` in options.mjs).
 */
export function createJumpClock() {
  const since = new Map();
  return (arena, tick) => {
    for (const t of arena.threats) {
      if (!JUMP_FRAMES.has(t.frame)) since.delete(t.slot);
      else if (!since.has(t.slot)) since.set(t.slot, tick);
    }
    return (slot) => (since.has(slot) ? tick - since.get(slot) : null);
  };
}
