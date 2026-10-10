/**
 * The sub-100 ms layer.
 *
 * A Jev round trip is about 330 ms and a Little Fighter attack can start and
 * land inside 150. Nothing that has to answer faster than a network call can
 * wait for one, so blocking and whiff suppression are decided locally from the
 * frame tables and reported separately in the log — otherwise a good result
 * could be the reflexes' doing and get credited to Jev.
 */

import { framesFor, headerFor, profileFor } from '../lf2data/tables.mjs';
import { nextHit, nextSpawn, reachOfFrame, lifeTicks, ticksToEnd, REACH_SLACK, BODY_HALF } from '../lf2data/frames.mjs';
import { Z_TOLERANCE, Y_TOLERANCE, doing, unhittable, airborne } from '../state/arena.mjs';
import { BOT, meleeReach } from '../state/bot.mjs';
import { steers } from '../lf2data/profile.mjs';
import { label, LONG_LEAP_TICKS } from '../state/options.mjs';

/**
 * The most urgent incoming attack, if one is close enough to matter.
 * `ticks` is how long until its hitbox goes live; 0 means it already is.
 */
export function incoming(arena, { within = 6 } = {}) {
  let worst = null;
  for (const t of arena.threats) {
    // Same depth and the same height: an attack from a platform above or a
    // ledge below cannot reach us, so reacting to it is a wasted block.
    if (t.zGap > Z_TOLERANCE || t.yGap > Y_TOLERANCE) continue;
    const hit = nextHit(framesFor(t.id), t.frame, t.waiting, within);
    if (!hit) continue;
    // Measured on the frame the hitbox goes live on, not the one the fighter is
    // in — a wind-up frame reaches nowhere, which is how wind-ups went unseen.
    if (t.gap > hit.reach + REACH_SLACK) continue;
    if (!worst || hit.ticks < worst.ticks) {
      worst = { slot: t.slot, ticks: hit.ticks, reach: hit.reach, gap: t.gap, bdefend: hit.bdefend };
    }
  }
  return worst;
}

/** Whether our own attack would reach anything from where we stand. */
export function wouldWhiff(arena, reach) {
  const t = arena.threats[0];
  if (!t) return true;
  return t.gap > reach + REACH_SLACK || t.zGap > Z_TOLERANCE;
}

/**
 * The nearest weapon that is actually going to hit us, if one is close enough
 * to matter.
 *
 * The trigger is the CPU's own dodge rule, read out of px.js: a projectile
 * inside 150 in x and 25 in depth gets stepped off the line. The old trigger —
 * arrival within 6 ticks or inside 45 — fired when the weapon was already
 * almost here, and the run data shows what that cost: the dodge held a key for
 * 180 ms and gained 5-7 units of separation where 25 were needed.
 *
 * The reflex answers such a weapon with a block (see `createReflex`): a star
 * blocked while the guard holds does no damage, and leaving its line early is
 * `laneDanger`'s job, which starts on the thrower's wind-up.
 */
export function inboundWeapon(arena) {
  // Read from the whole item list, not the flying list: a fast weapon only
  // crosses the 200-unit flying horizon for one or two reads before it lands,
  // and the run data shows exactly that — first flagged at r80 with 43 units
  // closing per read, hit two reads later. Whatever the range, a weapon that is
  // in the air, not carried, and closing at our lane gets the same answer.
  for (const item of airborne(arena)) {
    if (!item.hostile) continue;
    // Moving away: it has passed. Blocked anyway, a star that went by 23 off
    // our line turned Henry away from Rudolf (2026-09-24T20-37-48, tick 1175).
    if (item.speed < 0) continue;
    if (diesShort(item)) continue;
    const eta = arrivalTicks(item);
    // Inside the CPU's 150, answer as it does. Beyond it, only when the weapon
    // is fast enough that waiting would leave no time to clear the lane: a
    // 43-units-per-read weapon first seen at 300 has seven reads left, which is
    // exactly what the step needs, and a slow one at the same distance has
    // dozens — nothing gained by standing off the lane for all of them.
    if (item.range > BOT.DODGE_X && eta > 15) continue;
    // Where its line will be when it arrives, not where it is now: see `arrivalDz`.
    if (Math.abs(arrivalDz(item, eta)) > BOT.DODGE_Z) continue;
    return { ...item, eta };
  }
  return null;
}

const contactCache = new Map();
/**
 * How far from our centre a flying object touches us: its hitbox's front edge
 * ahead of its own centre, plus half our body. Measured to the object's centre,
 * Freeze's ball hit Dennis from 42-51 away, where the arrival time still read
 * 5 ticks and more, and the special that started on that reading was hit in
 * its wind-up (2026-09-26T22-35-57, ticks 771-774). Read from the frames the
 * object flies in; 0 for an object whose data has no hitbox.
 */
function contactRange(id) {
  if (!contactCache.has(id)) {
    // The frames it hits from while it flies; an object that hits standing
    // still (Freeze's ice columns rise where they are spawned) from those.
    const hitting = Object.values(framesFor(id) ?? {}).filter((f) => reachOfFrame(f) > 0);
    const flying = hitting.filter((f) => f.dvx);
    const reach = Math.max(0, ...(flying.length ? flying : hitting).map(reachOfFrame));
    contactCache.set(id, reach > 0 ? reach + BODY_HALF : 0);
  }
  return contactCache.get(id);
}

/**
 * Ticks until a flying object touches us: 0 once it is inside its contact
 * range, whatever its speed. An ice ball that has stopped against us reads
 * speed 0, and "never arrives" let a special start while it was hitting
 * (2026-09-26T22-35-57, tick 505).
 */
function arrivalTicks(item) {
  const gap = Math.max(0, item.range - contactRange(item.id));
  if (gap === 0) return 0;
  return item.speed > 0 ? gap / item.speed : Infinity;
}

/**
 * Whether a ball runs out of HP before it can touch us (see `lifeTicks`).
 * Deep's balls live 10 ticks and fly 150, and the block was held for about 55
 * ticks against balls that ended short of Dennis (2026-09-29T17-31-48 note).
 */
function diesShort(item) {
  if (!item.energy || !(item.speed > 0) || item.hp == null) return false;
  const life = lifeTicks(framesFor(item.id), item.frame, item.hp);
  return life != null && life * item.speed < item.range - contactRange(item.id);
}

/**
 * Depth between a star's line and us for it to fly past. In the Rudolf runs,
 * 1 of 16 stars passing at 16 or more hit, against 8 of 28 closer than that.
 */
const LANE_CLEAR = 20;
/** Depth a standard fighter walks in a tick (walking_speedz 2.5 for Henry and Rudolf). */
const WALK_Z = 2.5;
/** Ticks of slack over the step's own length before a lane dodge starts. */
const DODGE_MARGIN = 4;

/**
 * A weapon's line minus ours when it arrives, if we stand still. A thrown
 * weapon keeps the thrower's depth speed (`vz`, per read like `eta`), so a
 * star thrown by a Rudolf walking toward our line drifts across it.
 */
const arrivalDz = (item, eta) => item.dz + (item.vz ?? 0) * (Number.isFinite(eta) ? eta : 0);

/**
 * Depth to walk in `dir` before a line that arrives `at` off ours is
 * LANE_CLEAR away. Away from the line that is what is missing; toward it, the
 * line has to be crossed first.
 */
const walkToClear = (dir, at) => ((dir === 'up' ? -at : at) <= 0
  ? Math.max(0, LANE_CLEAR - Math.abs(at)) : LANE_CLEAR + Math.abs(at));

/** How far ahead a swing is looked for when deciding to step out of it. */
const STEP_LOOKAHEAD = 10;
/** How far off a thrower in its wind-up is still worth leaving the lane for. */
const THROW_RANGE = 450;

/**
 * The line a thrown weapon will travel along through us, if one is coming:
 * a star already in the air, or an enemy facing us whose animation throws one
 * within the next few ticks. `laneDz` is the line's depth minus ours, and
 * `eta` the ticks until it arrives.
 */
export function laneDanger(arena) {
  const { me } = arena;
  let worst = null;
  const consider = (d) => { if (!worst || d.eta < worst.eta) worst = d; };
  for (const item of airborne(arena)) {
    if (!item.hostile) continue;
    // Moving away: it has passed. Its eta came out as Infinity, which every
    // step's time check passes, and a star that had just gone by walked
    // Henry up the stage for 259 ticks (2026-09-24T20-09-01, tick 1398).
    if (item.speed < 0) continue;
    if (diesShort(item)) continue;
    const eta = arrivalTicks(item);
    const at = arrivalDz(item, eta);
    if (Math.abs(at) >= LANE_CLEAR) continue;
    consider({ laneDz: at, eta, what: item.energy ? 'ball' : 'star', id: item.id,
               homes: item.energy && steers(item.id, framesFor(item.id), item.frame) });
  }
  for (const t of arena.threats) {
    if (t.zGap >= LANE_CLEAR || t.gap > THROW_RANGE || t.yGap > Y_TOLERANCE) continue;
    const facingUs = t.facing === (me.x >= t.x ? 'right' : 'left');
    if (!facingUs) continue;
    const spawn = nextSpawn(framesFor(t.id), t.frame, t.waiting);
    if (!spawn) continue;
    const flight = Math.max(0, t.gap - spawn.ahead - contactRange(spawn.oid)) / spawn.speed;
    consider({ laneDz: t.dz, eta: spawn.ticks + flight, what: 'throw', id: spawn.oid });
  }
  return worst;
}

const SAYS = { star: 'a star', ball: 'an energy ball', throw: 'a throw' };

/** The crouch after a jump or a flip lands, where Defend starts a roll. */
const LANDING = 215;
/** A star this close is rolled through on landing; the roll lasts about 13 ticks. */
const LAND_ROLL_ETA = 14;

/** px.js breaks a guard when a blocked hit takes the meter over this. */
export const GUARD_BREAK = 30;
const bdefendCache = new Map();
/**
 * px.js lets a hit through a block when its bdefend is over this: Julian's
 * second ball (100) goes through the guard, so blocking it only roots us on its
 * line.
 */
const UNBLOCKABLE = 60;
const unblockable = (id) => bdefendOf(id) > UNBLOCKABLE;
/** The most a weapon adds to the guard meter when blocked (Rudolf's star: 12-16). */
function bdefendOf(id) {
  if (!bdefendCache.has(id)) {
    let most = 0;
    for (const f of Object.values(framesFor(id) ?? {})) {
      for (const i of f.itr ?? []) if (i.kind === 0) most = Math.max(most, i.bdefend ?? 0);
    }
    bdefendCache.set(id, most || 16);
  }
  return bdefendCache.get(id);
}

/**
 * Whether blocking this weapon leaves the guard standing. The meter falls by
 * one a tick until the weapon arrives, then the block adds the weapon's
 * bdefend. Right after a clean hit the meter is 45, so the first star blocked
 * in the next half second breaks the guard.
 */
export function guardHolds(me, weapon) {
  const eta = Number.isFinite(weapon?.eta) ? Math.floor(weapon.eta) : 0;
  return Math.max(0, (me.guard ?? 0) - eta) + bdefendOf(weapon?.id) <= GUARD_BREAK;
}

/** Where Defend starts a block, and where it starts a roll, which nothing hits. */
const BLOCKS_FROM = new Set(['neutral', 'walking', 'blocking']);
const ROLLS_FROM = new Set(['running', 'landing']);

/**
 * Whether Defend pressed now does anything at all: it starts a block or a
 * roll, or the frame has a hit_d transition. Elsewhere (staggered, lying,
 * falling, mid-attack without hit_d) px.js ignores it, and a held key only
 * blocks the next press of the same key by Jev's action. One rule for every
 * reflex that holds Defend.
 */
function defendWorks(me) {
  const mine = doing(me);
  if (BLOCKS_FROM.has(mine) || ROLLS_FROM.has(mine)) return true;
  return framesFor(me.id)?.[me.frame]?.transitions?.d != null;
}

/**
 * Whether Defend held now does anything against this swing. In 60 games at
 * 350 ms, 58% of the swing blocks were held while Dennis could not block
 * (staggered, knocked down, mid-attack), and against Deep's bdefend-60 swings,
 * which break any guard, 30 ticks from a block pose cost 33.0 hp against 33.9
 * from no block (2026-09-28). Such a block only took the keys from Jev's action.
 */
function swingBlockWorks(me, threat) {
  const mine = doing(me);
  if (ROLLS_FROM.has(mine)) return true;
  if (!defendWorks(me)) return false;
  const bdefend = threat.bdefend ?? 0;
  return bdefend <= UNBLOCKABLE && Math.max(0, (me.guard ?? 0) - threat.ticks) + bdefend <= GUARD_BREAK;
}

/**
 * What the reflex layer wants, ahead of any decision. `null` means it has no
 * opinion and the policy's choice stands.
 *
 * A swing is blocked for the moment it is live, then left to the policy: an
 * answer describing the fight from 300 ms ago is usually the better call, and
 * letting every reflex override the policy is what starved Jev's attacks. A
 * thrown weapon is the exception — it is already travelling and only the block
 * stops it — so it is marked and allowed to hold against a late answer.
 *
 * The block is deliberately finite. The game's own CPU blocks only while the
 * enemy is actually in an attack frame, commits for about ten frames, and then
 * re-decides; it is never seen standing in a guard while it is hit. Holding the
 * guard indefinitely is what the runs are full of — 89% of the damage in one
 * loss arrived while defending — because a block absorbs a few hits and then
 * breaks. So this counts its own consecutive blocks, stops once the budget is
 * spent, and rests for a few frames so the policy can answer instead of guarding
 * again. The counter itself is the policy's job: a blocked swing leaves the
 * enemy in its recovery tail, which the options layer already marks as a window.
 *
 * It is stateful, so the caller holds one per run and passes the arena in each
 * tick, exactly like the held-weapon and liveness trackers.
 *
 * A swing is blocked only where the block works; see `swingBlockWorks`.
 */
export function createReflex({ maxBlockTicks = BOT.BLOCK_COMMIT_FRAMES,
                               restTicks = BOT.BLOCK_REST_FRAMES } = {}) {
  let blocked = 0;
  let rest = 0;
  let evade = null; // { dir, z, still }: the side being stepped to, to notice a wall
  // The depth each stage edge was found at, kept for the run. In one run Henry
  // stepped up into the top edge (z 326) and stood there the rest of the
  // match, so every later "step up" went nowhere.
  const walls = { up: null, down: null };
  const room = (dir, z) => (walls[dir] == null ? Infinity : Math.abs(z - walls[dir]));
  return function reflex(arena, opts = {}) {
    // The stage's own depth limits, when read, are the walls from the start.
    if (arena.stageDepth) {
      walls.up ??= arena.stageDepth.top;
      walls.down ??= arena.stageDepth.bottom;
    }
    // Leave the line before the star is on it. Standing in it and blocking
    // wears the guard out in two or three stars and then every star lands
    // (the observer: "run towards a different lane instead of standing and
    // defending"). The older depth step failed because it started only once
    // the star was within 150, too late at 2.5 depth a tick; this starts on
    // Rudolf's wind-up and only when there is time to get clear.
    // No air recovery. Jump on the way down flips a fighter upright (px.js,
    // frame 182 or 188), but the flip lands it standing, where the lying
    // fighter is out of reach: in six runs with the flip Henry took 34-112 hp
    // per 100 ticks against 27-30 in the three before it, and nothing ever
    // hit him while he lay on the floor.
    // Holding an enemy by the neck (walking into a dizzy one grabs it). The
    // held frame takes Attack as a punch (its cpoint `aaction`), for the
    // catcher's own data, and nothing can hit the pair meanwhile. Left to
    // the policy, the hold ran out untouched: 22 ticks of a run_attack
    // stance holding the arrow key at tick 784 of 2026-09-24T02-44-46.
    const grip = framesFor(arena.me.id)?.[arena.me.frame]?.cpoint?.find((c) => c.kind === 1);
    if (grip) {
      return { action: grip.aaction ? 'punch_held' : 'hold_grip', owns: true,
               reason: 'holding the enemy — punch it while the grip lasts' };
    }
    const loopEnd = endHeldLoop(arena, opts.profile);
    if (loopEnd) return loopEnd;
    const lane = laneDanger(arena);
    // Landing from a jump or a fall is a 2-3 tick crouch on the same line, and the
    // next star was usually already on its way: 7 of 9 landings in two runs
    // were hit within 12 ticks. The crouch cannot walk, but px.js takes
    // Defend there as a roll (frame 215 -> 102), which nothing hits.
    if (arena.me.frame === LANDING && lane && lane.eta <= LAND_ROLL_ETA && !rollEndsInReach(arena)) {
      return { action: 'land_roll', owns: true, eta: lane.eta,
               reason: `${SAYS[lane.what]} on our line in ~${lane.eta.toFixed(0)} ticks as we land — roll through it` };
    }
    const mine = doing(arena.me);
    const canMove = ['neutral', 'walking', 'running'].includes(mine);
    let laneWait = false;
    // A ball that steers follows us off any line we step to, so stepping only
    // costs the time a block needs; it is blocked below instead.
    if (lane && canMove && !lane.homes) {
      // `up` lowers z. Step away from the line, unless the edge of the stage
      // on that side is too close to get clear; a line straight through us
      // goes to the side with more room. A side that does not move us for
      // three ticks is recorded as the edge. `laneDz` is where the line will
      // be on arrival, so a star drifting after us needs its drift outwalked,
      // which at the same walking pace never happens: it is blocked instead.
      const z = arena.me.z;
      const side = lane.laneDz > 1 ? 'up' : lane.laneDz < -1 ? 'down'
        : (evade?.dir ?? (room('up', z) >= room('down', z) ? 'up' : 'down'));
      const other = side === 'up' ? 'down' : 'up';
      const clearBy = (dir) => walkToClear(dir, lane.laneDz);
      const dir = room(side, z) >= clearBy(side) ? side : other;
      const need = clearBy(dir) / WALK_Z;
      // Short of time, the step is still taken when a block would break the
      // guard: that star lands either way, and a partial step may clear it. In
      // one run 534 hp went to stars, nearly all in chains that began with a
      // worn guard blocking while there was no time to step.
      // What the block would add is read from the object itself: an ice ball's
      // 16, a chaser's 60, or past what any guard stops.
      const worn = (arena.me.guard ?? 0) + bdefendOf(lane.id) > GUARD_BREAK + Math.floor(lane.eta);
      // Started only when the step is about due: the user, 2026-10-02, agreed
      // to no far dodges. A dodge begun 60-120 ticks out was followed by a
      // second evasion 74% of the time against throws and 95% against balls,
      // against 40% and 33% for those begun within 15 (difficult runs since
      // 09-28, scratch/dodge-eta-outcome.mjs): the shot is re-aimed or the
      // thrower moves. Until then the policy's answer goes on, and the
      // weapon's block below waits as well.
      if (!evade && !worn && lane.eta > need + DODGE_MARGIN) laneWait = true;
      else if ((lane.eta >= need || worn) && room(dir, z) >= clearBy(dir)) {
        if (evade?.dir === dir) {
          evade.still = Math.abs(z - evade.z) < 0.5 ? evade.still + 1 : 0;
          evade.z = z;
          if (evade.still >= 3) { walls[dir] = z; evade = null; }
        } else evade = { dir, z, still: 0 };
        return { action: dir === 'up' ? 'dodge_up' : 'dodge_down', thrown: true, eta: lane.eta,
                 reason: `${SAYS[lane.what]} on our line in ~${lane.eta.toFixed(0)} ticks — step ${dir} off it` };
      }
    } else if (!lane) evade = null;

    // A broken guard cannot block at all — the wall is already down — so the
    // only answers left are to move or to hit back, which are the policy's.
    if (doing(arena.me) === 'broken_guard') { blocked = 0; return null; }

    // A block does nothing against a hit that goes through it: stepping (above)
    // was the answer, and short of that the policy's own, a special that meets
    // it or a roll, are the rest.
    const thrown = inboundWeapon(arena);
    if (thrown && !laneWait && !unblockable(thrown.id)) {
      // Held where Defend does nothing, the key only kept the Attack repeats
      // of an energy-ball chain from being pressed (`defendWorks`).
      if (!defendWorks(arena.me)) return null;
      // Defend while landing or running is a roll the way we face, so it is
      // held only where the landing roll would be taken: 20 of the 27 rolls
      // toward the enemy in the loops, run3 and run4 games were this block
      // pressed on landing (scratch/roll-ends.mjs; note 2026-10-04T19-52-26,
      // tick 1463: "rolls into the exact same spot as his opponent").
      if (ROLLS_FROM.has(doing(arena.me)) && rollEndsInReach(arena)) return null;
      const when = Number.isFinite(thrown.eta) ? `~${thrown.eta.toFixed(0)} ticks out` : 'closing';
      // The block, not the depth step. Against Rudolf's stars the step is where
      // the damage came from: in the three Henry vs Rudolf runs of 2026-09-23,
      // 1,113 of 1,462 hp was lost while the reflex was stepping, and 17 while
      // blocking. px.js lets a hit through a block only when its bdefend is over
      // 60, and a thrown star's is 12. (The older note that guards broke came
      // from energy balls in the Deep/Firen runs.)
      // A block the meter cannot take still stops this star, but the guard
      // breaks and the next one lands: in the 2026-09-23 runs Rudolf threw
      // steadily from 150-220 and this block-break-stagger cycle cost most of
      // the HP. So a worn block is marked, and an attack or roll Jev chose
      // takes the keys instead.
      const worn = !guardHolds(arena.me, thrown);
      return { action: 'defend', thrown: true, worn, threat: null, eta: thrown.eta,
               reason: `${thrown.energy ? 'an energy ball' : 'a thrown weapon'} ${Math.round(thrown.range)} away, ${when} — block it${worn ? ' (guard worn)' : ''}` };
    }

    // A swing seen early enough is stepped out of rather than blocked: a hit
    // lands only inside 16 of depth (the default zwidth, px.js), and a block
    // roots Jev on the line while the CPU keeps swinging. In four runs 500 of
    // the ticks spent on the enemy's line were blocking, most ending in a
    // broken guard. Late swings are still blocked as before.
    const early = incoming(arena, { ...opts, within: STEP_LOOKAHEAD });
    const foe = early && arena.threats.find((x) => x.slot === early.slot);
    if (foe && canMove) {
      const z = arena.me.z;
      const need = Math.max(0, BOT.HIT_Z - foe.zGap) / WALK_Z;
      const dir = foe.z > z ? 'up' : foe.z < z ? 'down' : (room('up', z) >= room('down', z) ? 'up' : 'down');
      if (early.ticks >= need + 1 && room(dir, z) >= BOT.HIT_Z) {
        return { action: dir === 'up' ? 'dodge_up' : 'dodge_down', eta: early.ticks,
                 reason: `a swing from slot ${early.slot} in ${early.ticks} ticks — step ${dir} out of its reach` };
      }
    }
    const threat = incoming(arena, opts);
    if (threat) {
      if (!swingBlockWorks(arena.me, threat)) return null;
      // Inside the rest window the guard stays down on purpose: the swing has
      // passed, and the better answer is the counter the policy is about to pick.
      if (rest > 0) { rest--; return null; }
      if (blocked >= maxBlockTicks) { blocked = 0; rest = restTicks; return null; }
      blocked++;
      return { action: 'defend', reason: `hit from slot ${threat.slot} in ${threat.ticks} ticks`, threat };
    }
    blocked = 0;
    if (rest > 0) rest--;
    // `hold`: the model's latest follow-up answer was "hold range", which
    // switches off the pain rush only; the grab and the punish still fire.
    return grabDizzy(arena, opts.profile) ?? (opts.hold ? null : painRush(arena, opts.profile))
      ?? punish(arena, opts.profile) ?? keepAway(arena, opts.profile, opts.answer);
  };
}

/**
 * The move a rush on a helpless enemy ends with: the run
 * attack when it hits and knocks down at least as hard as the super punch,
 * else the super punch, walked in to. Null for a fighter with no super punch
 * (Julian, Knight). Henry's run attack is his super punch's hit (35, fall 60).
 */
export function painRunMove(profile) {
  const punch = profile?.moves?.find((m) => m.name === 'super_punch' && m.input === 'a');
  if (!punch) return null;
  const run = profile.moves.find((m) => m.name === 'run_attack');
  return run && run.damage >= punch.damage && (run.fall ?? 0) >= (punch.fall ?? 0) ? run : punch;
}
/** Ticks from the one-frame double-tap to a run that moves. */
const RUN_START = 1;

/**
 * The finishing move when the follow-up question ("rush in or hold range?")
 * can change something: the fighter has one (`painRunMove`) and the nearest
 * enemy is beyond the super punch's reach, inside which the pain rush never
 * fires. Null otherwise, and the question is not asked.
 */
export function afterHitMove(arena, profile) {
  const t = arena.threats[0];
  const move = painRunMove(profile);
  if (!t || !move) return null;
  const punch = profile.moves.find((m) => m.name === 'super_punch');
  return t.gap > punch.reach + REACH_SLACK ? move : null;
}

/**
 * The leap the follow-up question "if the enemy jumps near you" offers: a
 * melee special that leaps with a wind-up of LONG_LEAP_TICKS or more (Deep's
 * D^J, Davis's jumphit), when the bar pays for it. Null otherwise, and the
 * question is not asked.
 */
export function jumpLeapMove(profile, mp) {
  return profile?.moves?.find((m) => m.category === 'special' && m.kind === 'melee' && m.leaps
    && !m.needsWeapon && (m.startupTicks ?? 0) >= LONG_LEAP_TICKS && m.mp <= mp) ?? null;
}
/** A plain jump's frames; a jump attack (80-84) or a dash (213-) leaves them. */
const JUMP_FRAMES = new Set([210, 211, 212]);
/**
 * Ticks a plain jump spends in frames 210-212 before the landing crouch: 24
 * for Rudolf (23 jumps), Davis (16) and Freeze (5) in the games since
 * 2026-10-05; the shorter spells turned into a jump attack or a dash, or
 * were hit (scratch/enemy-jumps.mjs).
 */
export const JUMP_AIR_TICKS = 24;
/**
 * Ticks into the jump of each enemy in a plain jump, by slot: `clock(arena,
 * tick)` once per live tick returns `slot => ticks | null`.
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
/**
 * The window to start keying the leap in, as ticks into the jump: from
 * JUMP_AIR_TICKS + LEAP_LEAD - the move's wind-up, LEAP_WINDOW ticks long.
 * Deep's 8 leaps at a jumping enemy (2026-10-04 to 10-10): the 6 that hit
 * reached frame 266 18-21 ticks into the jump (keys 1-3 ticks before) and
 * struck as the enemy came down or in its landing crouch; one reached it at
 * 9 and missed, one at 20 from 200 away and missed. For Deep (12) that is
 * keys at 14-18; for Davis's jumphit (18) 8-12, not yet seen in a game.
 */
const LEAP_LEAD = 2;
const LEAP_WINDOW = 5;
/** Out of reach by this much less: the miss above was 200 away, reach 204. */
const LEAP_REACH_MARGIN = 10;
/**
 * And no nearer than the hits were seen from (106-199 away): the leap
 * travels 153, so from closer it may carry past the enemy.
 */
const LEAP_MIN_GAP = 100;
/** Depth the leap may step first: 15 off was stepped in two ticks and hit. */
const LEAP_MAX_Z = 20;
const LEAP_FROM = new Set(['neutral', 'walking']);
/**
 * The leap the model chose ahead ("if the enemy jumps near you"), when the
 * nearest enemy's plain jump is at the tick to start it, in reach and depth,
 * and the fighter can key it (Defend while running is a roll). Null otherwise.
 */
export function jumpLeap(arena, move, airTicks) {
  const t = arena.threats[0];
  if (!t || !move || !LEAP_FROM.has(doing(arena.me))) return null;
  const at = airTicks(t.slot);
  const from = JUMP_AIR_TICKS + LEAP_LEAD - move.startupTicks;
  if (at == null || at < from || at >= from + LEAP_WINDOW) return null;
  if (t.gap > move.reach - LEAP_REACH_MARGIN || t.gap < LEAP_MIN_GAP || t.zGap > LEAP_MAX_Z) return null;
  return { action: `special_${label(move)}`,
           reason: `${t.name ?? 'the enemy'} is ${at} ticks into a jump ${Math.round(t.gap)} away — leap to meet its landing (answered ahead)` };
}

/**
 * Walking into a dizzy enemy (state 16, the dance of pain)
 * grabs it: every fighter's walking frames carry an itr kind 1 (catch) in
 * front of the body, and the hold_grip/punch_held reflex then punches it.
 * A grab dealt 72 HP on average and knocked down in 29 of 30 (Henry, 09-24
 * to 09-27), against 35 for the super punch an Attack gives there. Since the
 * punish reflex took the dance too (223eadd, 09-27) it fires first, and
 * Henry's grabs fell from 17 in 70 games to 1 in 134 (scratch/catches.mjs).
 * So the fighter walks in when it reaches the catch box before the dance ends.
 * Trialled as --grab (2026-10-02): 15 grabs, 66 HP each, 13 knocked down
 * (87%); made the default the same day.
 */
function grabDizzy(arena, profile) {
  const t = arena.threats[0];
  const header = headerFor(profile?.name);
  if (!t || !header?.walking_speed) return null;
  const frames = framesFor(t.id);
  if (frames?.[t.frame]?.state !== 16) return null;
  const walk = framesFor(arena.me.id)?.[WALK_FRAME];
  const box = walk?.itr?.find((i) => i.kind === 1);
  if (!box) return null;
  if (laneDanger(arena)) return null;
  if (!['neutral', 'walking'].includes(doing(arena.me))) return null;
  if (t.zGap > BOT.AIM_MAX_Z) return null;
  const far = box.x + box.w - (walk.centerx ?? 0) + BODY_HALF;
  const left = ticksToEnd(frames, t.frame, t.waiting ?? 0);
  const steps = Math.ceil(Math.max(0, t.gap - far) / header.walking_speed);
  const arrive = steps + 1;
  if (!(arrive <= left) || steps > GRAB_WALK_TICKS) return null;
  return { action: 'grab', owns: true, reason: `${t.name ?? 'the enemy'} is dizzy for ${left} ticks — walk into it and grab it (${arrive} ticks)` };
}
/** The first walking frame, where the catch box is. */
const WALK_FRAME = 5;
/**
 * The longest walk to a grab. A dance started by a shot slides the enemy
 * away at about walking speed: in the first --grab games, walks begun within
 * 84 caught 5 of 5 (7 ticks of walking at most) and those from 89 or more 0
 * of 11, while the run attack went unused (note, 2026-10-02T14-03-37 tick
 * 1450). Further out the pain rush or the punish reflex answers.
 */
const GRAB_WALK_TICKS = 7;

/**
 * The pain rush (trialled as --pain-rush, default since 2026-10-02). An enemy whose frame carries an itr kind 6 (the dance of
 * pain, 226-229, 28 ticks; the broken guard, 112-114) cannot act or block,
 * and an Attack touching it is the super punch. Out of the super punch's
 * reach, the punish reflex fires the ordinary attack, for Henry an arrow (40,
 * fall 20) that knocks down only within 20 ticks of the dance starting. So
 * the fighter runs in when the hit lands before the state ends: its start,
 * the run at running_speed to the move's reach, and the move's wind-up.
 * Otherwise null, and punish goes on as before.
 */
function painRush(arena, profile) {
  const t = arena.threats[0];
  const move = painRunMove(profile);
  const header = headerFor(profile?.name);
  if (!t || !move || !header) return null;
  const frames = framesFor(t.id);
  if (!frames?.[t.frame]?.itr?.some((i) => i.kind === 6)) return null;
  if (laneDanger(arena)) return null;
  if (!['neutral', 'walking', 'running'].includes(doing(arena.me))) return null;
  if (t.zGap > BOT.AIM_MAX_Z) return null;
  const punch = profile.moves.find((m) => m.name === 'super_punch');
  // In reach, the plain Attack of the punish reflex is the super punch.
  if (t.gap <= punch.reach + REACH_SLACK) return null;
  const runs = move.name === 'run_attack';
  const speed = runs ? header.running_speed : header.walking_speed;
  if (!speed) return null;
  const left = ticksToEnd(frames, t.frame, t.waiting ?? 0);
  // An enemy still sliding from the hit gains ground on the run, so its
  // current speed away is taken off ours: Henry ran from 363 at a Davis
  // sliding away "26 ticks" off and reached it as it got up, 60 px further
  // (note 2026-10-04T21-30-14, tick 1544).
  const closing = speed - Math.max(0, -(t.xComing ?? 0));
  if (closing <= 0) return null;
  const arrive = (runs ? RUN_START : 0) + Math.ceil(Math.max(0, t.gap - move.reach - REACH_SLACK) / closing)
    + (move.startupTicks ?? 0) + 1;
  if (!(arrive <= left)) return null;
  return { action: 'pain_rush', reason: `${t.name ?? 'the enemy'} cannot act for ${left} ticks — ${runs ? 'run' : 'walk'} in and hit it (${arrive} ticks)` };
}

/**
 * Hit an enemy stuck in a recovery the moment it is in reach, as the CPU does:
 * it swings 1 time in 3 every tick a target is in range (px.js TI2f),
 * where an answer from Jev arrives up to a second later, after the window.
 * The ordinary attack only, read from the fighter's own profile: a swing
 * inside its reach, or a shot inside its range while the MP covers it. Depth
 * within `BOT.AIM_MAX_Z`, where a hit still lands.
 */
/** The standing attack's first frame, where its pick box is. */
const PUNCH_FRAME = 60;
/**
 * Half the width of an item lying on the ground: the widest body on its
 * ground frames (46 for a light weapon or a bottle, 36 for a heavy one). Read
 * as 10, a bottle 41 behind Rudolf was not under his hand, and his star throw
 * picked it up (note 2026-10-05T21-01-55, tick 1266); across the runs since
 * 09-20 items were picked from 44 either side (scratch/pick-window.mjs).
 */
const halfWidth = (item) => {
  const widths = Object.values(framesFor(item.id) ?? {})
    .filter((f) => f?.state === 1004 || f?.state === 2004).flatMap((f) => f.bdy ?? []).map((b) => b.w);
  return widths.length ? Math.max(...widths) / 2 : 23;
};

/**
 * An item lying inside the standing attack's pick box (its itr kind 2, px.js):
 * Attack from a stance picks it up instead of attacking. In
 * 2026-09-24T20-06-11 the punish reflex picked up a baseball bat 14 in front
 * of Henry, and its next press threw it.
 *
 * `facing` is the way the Attack goes out: an attack that turns first is
 * judged after the turn.
 */
export function itemUnderHand(arena, facing = arena.me.facing) {
  const f = framesFor(arena.me.id)?.[PUNCH_FRAME];
  const box = f?.itr?.find((i) => i.kind === 2);
  if (!box) return null;
  const from = box.x - (f.centerx ?? 0);
  const to = from + box.w;
  const ahead = facing === 'right' ? 1 : -1;
  return (arena.items ?? []).find((i) => !i.inFlight && Math.abs(i.dz) < (box.zwidth ?? BOT.HIT_Z)
    && ahead * i.dx + halfWidth(i) >= from && ahead * i.dx - halfWidth(i) <= to) ?? null;
}

/**
 * Injured and dizzy: on its feet, reeling from a hit, and unable to act. The
 * next hit carries the combo on, where an answer from Jev lands after the
 * stagger is over. With it not counted, a Davis staggered by two hits of a
 * rush was given a jump attack from 44 away, which missed, and Dennis took 45
 * on landing (2026-09-27T09-36-07, ticks 1780-1825); across 4 games a
 * staggered enemy in reach drew 9 punches and 8 jump attacks from Jev.
 */
const STUNNED = new Set([11, 16]);
const stunned = (t) => STUNNED.has(framesFor(t.id)?.[t.frame]?.state);

/**
 * Out of the enemy's melee reach unless we have the upper hand (the user,
 * 2026-10-02: "i don't want to be in melee range with the enemy unless i have
 * the upper hand i.e he is in a pain or dazed state otherwise we jump back").
 * Far approaches were hit first more often than they hit, in every matchup
 * with games recorded: Dennis v Deep 30% against 19%, Henry v Rudolf 31%
 * against 21%, Davis v Firen 32% against 12% (scratch/far-approach.mjs).
 * The upper hand is an enemy reeling, dizzy, falling or helpless (broken guard,
 * caught, frozen, drinking, burning, throwing, casting); a knocked-down enemy
 * is not, since it cannot be hit and gets up with a moment of no hurt box.
 * Only for a fighter that can hit from range now (a ranged plain attack, or
 * MP for its cheapest ranged move): one with nothing to fire from out there
 * would have no way to attack at all.
 * Only from standing or walking (frame states 0 and 1): started on the last
 * frame of a roll, which reads as neutral, the jump never left the floor and
 * Dennis was hit (2026-10-02T18-01-00, tick 493). Not into a swing already
 * coming, which the block answers: the jump takes about 3 ticks to leave the
 * floor, and 2 of 2 started on a wind-up were hit before it did (ticks 48, 997).
 * Only against an enemy coming in, or winding up a swing that lands after the
 * jump has left the floor (the user, 2026-10-02: agreed). Of 75 in the first 9
 * games, 28 were at an enemy that was not closing in (11 lying on the floor)
 * and each one put off our own attack (scratch/keepaway-by-approach.mjs; the
 * note 2026-10-02T19-17-58, tick 222: "evading just to get rushed in ... just
 * delays the attack").
 */
function keepAway(arena, profile, answer = null) {
  const t = arena.threats[0];
  if (!t || !profile) return null;
  if (!canShoot(profile, arena.me.mp)) return null;
  if (upperHand(t)) return null;
  if (!STANDING.has(framesFor(arena.me.id)?.[arena.me.frame]?.state ?? 0)) return null;
  if (t.doing === 'attacking') return null;
  // Not at an enemy in the air or on the floor: of the jumps at one in the
  // air 4% were hit within 20 ticks, on the floor none (2026-10-02T21-03 to
  // 21-24, scratch/jump-back-scenarios.mjs). Nor while Jev's answer is going
  // in: the note "contradiction going in then jump back" (21-19-59, tick 1594).
  if (unhittable(t) || t.doing === 'in_the_air') return null;
  if (answer && approaches(answer, profile)) return null;
  if (t.doing === 'winding_up_attack') {
    const hit = nextHit(framesFor(t.id), t.frame, t.waiting ?? 0);
    if (!hit || hit.ticks < KEEP_AWAY_LEAVE) return null;
  } else if (!((t.xComing ?? 0) > KEEP_AWAY_CLOSING)) return null;
  if (laneDanger(arena)) return null;
  const reach = meleeReach(profileFor(t.name)) + KEEP_AWAY_SLACK;
  if (t.gap > reach || t.zGap > KEEP_AWAY_Z) return null;
  const room = t.x >= arena.me.x ? arena.me.x : (arena.stageWidth ?? Infinity) - arena.me.x;
  if (room < KEEP_AWAY_ROOM) return null;
  return { action: 'jump_back', owns: true,
           reason: `${t.name ?? 'the enemy'} ${Math.round(t.gap)} away, inside its reach ${reach}, and ${t.doing} — jump back out of it` };
}
const FALLING = new Set([12]);
/** Frame states standing and walking. */
export const STANDING = new Set([0, 1]);
/** Whether the fighter can hit from range now: a ranged plain attack, or MP for its cheapest ranged move. */
export const canShoot = (profile, mp) => profile?.basicAttack?.kind === 'ranged'
  || (profile?.cheapestRangedMp != null && (mp ?? 0) >= profile.cheapestRangedMp);
/** Reeling, dizzy, falling or helpless: the states in which going in close is ours. */
export const upperHand = (t) => !!t && (stunned(t) || !!t.helpless
  || FALLING.has(framesFor(t.id)?.[t.frame]?.state));
/** Answers that walk or run in, and the melee moves, which walk in to their reach. */
const APPROACHES = new Set(['close_distance', 'run_in', 'rush_attack', 'run_attack', 'dash_attack']);
const approaches = (answer, profile) => APPROACHES.has(answer)
  || profile.moves.some((m) => m.kind === 'melee' && (answer === label(m) || answer === `special_${label(m)}`));

/**
 * Whether the roll on landing would end inside the enemy's reach. The roll
 * goes the way the fighter faces, and after a jump back that is toward the
 * enemy: all 24 landing rolls since 09-28 went at it, and 10 were hit within
 * 120 ticks (the note "rolls into the enemy's exact spot", 2026-10-02T21-03-15,
 * tick 1709). Then the roll is not taken.
 */
function rollEndsInReach(arena) {
  const t = arena.threats[0];
  if (!t || unhittable(t)) return false;
  const toward = (t.x >= arena.me.x) === (arena.me.facing === 'right');
  if (!toward) return false;
  const reach = meleeReach(profileFor(t.name)) + KEEP_AWAY_SLACK;
  return Math.abs(t.gap - LAND_ROLL_X) <= reach;
}
/** Ground a roll from the landing crouch covers (frames 102-107; 1951 to 1759 in 21-03-15). */
const LAND_ROLL_X = 190;
/** Ground the enemy can cover while the jump leaves the floor (about 6 ticks). */
const KEEP_AWAY_SLACK = 40;
/** Depth within which its swing could land, with a margin over the hit depth 16. */
const KEEP_AWAY_Z = 20;
/** Room behind for the jump to carry us clear rather than into the edge. */
const KEEP_AWAY_ROOM = 100;
/** Units a tick the enemy must be walking toward us to count as closing in. */
const KEEP_AWAY_CLOSING = 1;
/** Ticks a wind-up must have left for the jump to be off the floor before it hits. */
const KEEP_AWAY_LEAVE = 6;

/**
 * A special that loops by itself on frames that take MP runs until the MP is
 * gone unless Defend or Jump ends it. In every fighter's file these are
 * Dennis's whirlwind kick (284-287), Firen's blaze run (258-261) and inferno
 * (270-275), Firzen's 271-273 and Mark's 241-244 (scratch/held-loops.cjs);
 * the rule reads the frames, so it names none of them. Ended with Defend once
 * the enemy is behind us or out of the move's reach (the user, 2026-10-02):
 * in 2026-10-02T19-15-13, ticks 478-550, Dennis spun on past Deep to the
 * stage edge, 190 MP for no damage. The reach is along x for a loop that
 * stands still (the move's `area` or `range`) and in depth for any.
 */
function endHeldLoop(arena, profile) {
  const frames = framesFor(arena.me.id);
  if (!frames || !selfLoop(frames, arena.me.frame)) return null;
  if (frames[arena.me.frame].transitions?.d == null) return null;
  const t = arena.threats[0];
  const exit = (why) => ({ action: 'end_loop', owns: true, reason: `${why} — end the move with Defend` });
  if (!t) return exit('no enemy left');
  if (!t.infront && t.gap > LOOP_PASSED) return exit(`${t.name ?? 'the enemy'} is behind us`);
  if (t.zGap > LOOP_Z) return exit(`${t.name ?? 'the enemy'} is ${Math.round(t.zGap)} off our line`);
  const travels = selfLoop(frames, arena.me.frame).some((id) => frames[id].dvx);
  // The held move the loop belongs to: the one with the last entry before it.
  const move = (profile?.moves ?? []).filter((m) => m.held && m.entry <= arena.me.frame)
    .reduce((a, m) => (!a || m.entry > a.entry ? m : a), null);
  const reach = move?.area?.front ?? move?.range ?? null;
  if (!travels && reach != null && t.gap > reach + REACH_SLACK) return exit(`${t.name ?? 'the enemy'} is ${Math.round(t.gap)} away, past its reach ${reach}`);
  return null;
}
/** The frames of a self-running loop that takes MP through this frame, or null; cached per frame table. */
function selfLoop(frames, id) {
  let seen = loopCache.get(frames);
  if (!seen) loopCache.set(frames, (seen = new Map()));
  if (!seen.has(id)) {
    const ids = [];
    for (let at = id; ids.length < 16 && frames[at];) {
      ids.push(at);
      const next = Math.abs(frames[at].next ?? 0);
      if (!next || next >= 999) { ids.length = 0; break; }
      if (next === id) break;
      if (ids.includes(next)) { ids.length = 0; break; }
      at = next;
    }
    const back = ids.length && Math.abs(frames[ids.at(-1)].next) === id;
    seen.set(id, back && ids.some((i) => frames[i].mp < 0) ? ids : null);
  }
  return seen.get(id);
}
const loopCache = new WeakMap();
/** How far past us the enemy must be to count as behind, so a pass through it is not cut. */
const LOOP_PASSED = 30;
/** Depth gap past which a looping move no longer reaches the enemy: hit depth 16 and its own drift. */
const LOOP_Z = 40;

function punish(arena, profile) {
  const t = arena.threats[0];
  const basic = profile?.basicAttack;
  if (!t || !basic || !(t.vulnerable || stunned(t)) || unhittable(t)) return null;
  if (itemUnderHand(arena, t.x >= arena.me.x ? 'right' : 'left')) return null;
  // Not with a star or a throw on our line: the attack's animation roots us
  // on it until the star lands.
  if (laneDanger(arena)) return null;
  if (!['neutral', 'walking'].includes(doing(arena.me))) return null;
  if (t.zGap > BOT.AIM_MAX_Z) return null;
  const inReach = basic.kind === 'ranged'
    ? t.gap <= (basic.range ?? 0) && (arena.me.mp ?? 0) >= (basic.mp ?? 0)
    : t.gap <= (basic.reach ?? 0) + REACH_SLACK;
  if (!inReach) return null;
  return { action: 'punish', reason: `${t.name ?? 'the enemy'} is ${t.doing} in reach — hit it now` };
}
