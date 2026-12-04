/**
 * Derives each character's fighting profile from the frame data.
 *
 * Strategy has to differ per character — an archer that walks into melee range
 * is playing itself badly — but the differences are already in the data, so
 * nothing here is hand-written per fighter. A move is ranged when its opoint
 * spawns an object that travels; its reach is how far its itr extends past the
 * sprite origin; its damage comes from its own itr or, for a projectile, from
 * the spawned object's.
 *
 * The output is what the executor turns into labelled options for Jev, and it
 * covers all 30-odd characters without a table of special cases.
 */

import { readFileSync } from 'node:fs';
import { damagingItr, reachOfFrame, lifeTicks, BODY_HALF, OBJECT_HP } from './frames.mjs';

/** Measured hit gaps per fighter and move (`reachGap` in frames.mjs; measured with scripts/hit-gaps.sh; only moves the rig repeats go in). */
const HIT_GAPS = JSON.parse(readFileSync(new URL('./hit-gaps.json', import.meta.url), 'utf8'));

/** Distance buckets, in game units. Tuned to LF2's own numbers: a character is
 *  about 60 wide, a walk step ~5/tick, a dash covers ~150 before it lands. */
const RANGE_BUCKETS = [
  { name: 'touching', max: 40 },
  { name: 'melee', max: 110 },
  { name: 'one_step', max: 220 },
  { name: 'one_dash', max: 420 },
  { name: 'far', max: Infinity },
];

export const bucketRange = (d) => RANGE_BUCKETS.find((b) => Math.abs(d) <= b.max).name;

/** Damage tiers, which group moves for the menu's cap. The asks give the number (the user, 2026-11-04). */
const DAMAGE_TIERS = [
  { name: 'chip', max: 20 },
  { name: 'light', max: 40 },
  { name: 'solid', max: 60 },
  { name: 'heavy', max: 90 },
  { name: 'huge', max: Infinity },
];

const tierDamage = (n) => DAMAGE_TIERS.find((t) => n <= t.max).name;

/** MP tiers against the 500 bar the game uses. */
const tierMp = (mp) =>
  mp === 0 ? 'free' : mp <= 50 ? 'cheap' : mp <= 150 ? 'moderate' : mp <= 300 ? 'expensive' : 'all_in';

/**
 * The basic attacks are not in `hit_*` — those fields only carry special moves,
 * and a character like Bandit has none at all. The engine reaches punches,
 * jump attacks and weapon swings by fixed entry frames instead, so the frame
 * ids are the lookup. The names were the lookup until 2026-10-02 and misled:
 * Rudolf's star throw (60, 65) has no name and his multiple star (285) is
 * named "punch", so his Attack was told as a 100 MP volley; Davis's jump
 * attack (80) has no name, and frames inside other chains (Davis 38, Woody 76,
 * Louis 75) carry basic names. Rudolf's enemy frames confirm 60 and 65.
 */
const BASIC_ATTACKS = {
  60: { input: 'a', label: 'punch' },
  65: { input: 'a', label: 'punch' },
  70: { input: 'a', label: 'super_punch' },
  80: { input: 'j+a', label: 'jump_attack' },
  85: { input: 'run+a', label: 'run_attack' },
  90: { input: 'dash+a', label: 'dash_attack' },
};

// No character frame carries a weapon's damage — a swing's frames hold no itr
// at all, and the hit comes from the weapon object's own `<wsl>` table. So what
// a weapon is worth is only knowable once one is in hand, which is why weapon
// options are built at run time from `build/_weapons.json` rather than baked
// into a character's profile.

/**
 * Furthest point an attack reaches ahead of the fighter, measured from the
 * frame's centerx (the build fills in the file's default where it is absent).
 */
const reachOf = (frame) => Math.round(Math.max(0, reachOfFrame(frame)));
/** A frame's centre, the way `reachOfFrame` places it. */
const centreOf = (frame) => frame.centerx;

/**
 * Walks a move's `next` chain, collecting reach, spawns and damage. A melee
 * hit followed by a shot in the same chain counts as the shot: Deep's blast
 * swings on frame 236 and throws his ball on 237, and stopping at the swing
 * read it as a melee move of reach 74, where the ball hits from about 260.
 */
function inspectMove(frames, entryId, isProjectile, maxDepth = 24) {
  let id = entryId;
  let ticks = 0;
  // A frame lasts wait + 1 ticks (px.js moves on once `waiting > wait`), so
  // this is when the hit or the shot really starts: Dennis's chase ball
  // leaves 9 ticks in, measured 265 ms from its first frame over 48 casts.
  let hitTicks = 0;
  let mp = 0;
  let hpCost = 0;
  let allowedWhenShort = false;
  let reach = 0;
  const spawns = [];
  const visited = new Set();
  let injury = null;
  let fall = 0;
  let bdefend = 0;
  let landsOnFrame = null;
  let melee = null;
  let shot = false;

  for (let step = 0; step < maxDepth; step++) {
    const frame = frames.get(id);
    if (!frame || visited.has(id)) break;
    visited.add(id);
    // A negative cost is the engine's marker for a move that stays available
    // when MP runs short; the amount is still what it spends. Only the first
    // cost counts: a later one is the price of repeating the move, like the
    // 100 on 5_arrow's second frame, which `hit_a` loops back to (measured:
    // one volley spent about 130, not the 250 a sum gives).
    // Above 1000 the thousands carry an HP price: px.js takes `mp % 1000` MP
    // and `10 * floor(mp / 1000)` HP (Firen's explosion, 4300, is 300 MP and
    // 40 HP).
    if (typeof frame.mp === 'number' && mp === 0) {
      mp = Math.abs(frame.mp) % 1000;
      hpCost = 10 * Math.floor(Math.abs(frame.mp) / 1000);
      if (frame.mp < 0) allowedWhenShort = true;
    }

    for (const o of frame.opoint) {
      // A `facing` of 10 or more spawns floor(facing / 10) copies (px.js).
      // `ahead` is where it appears, ahead of the caster's centre.
      // An odd `facing` turns the spawn round to face the caster's back.
      spawns.push({ oid: o.oid, action: o.action, dvx: o.dvx, dvy: o.dvy,
                    count: o.facing >= 10 ? Math.floor(o.facing / 10) : 1,
                    ahead: Math.round(o.x - centreOf(frame)),
                    flipped: o.facing % 2 === 1 });
    }
    const hit = damagingItr(frame)[0];
    if (hit && !melee) {
      melee = { mp, hpCost, allowedWhenShort, startupTicks: ticks, hitTicks, reach: Math.max(reach, reachOf(frame)),
                spawns: [...spawns], injury: hit.injury, fall: hit.fall, bdefend: hit.bdefend,
                landsOnFrame: id };
      // A hit and a shot on one frame are read as the hit, as before: Firen's
      // burn_run swings his body (45) and lays flames (20) from its first frame.
      if (spawns.some(isProjectile)) return melee;
    } else if (spawns.slice(melee ? melee.spawns.length : 0).some(isProjectile)) {
      // Only a spawn that hits ends the walk: Henry's blastpush puffs a harmless
      // cloud one frame before the wind that does the damage.
      landsOnFrame = id;
      shot = true;
      break;
    }

    ticks += typeof frame.wait === 'number' ? frame.wait : 0;
    hitTicks += (typeof frame.wait === 'number' ? frame.wait : 0) + 1;
    if (frame.next <= 0) break;
    id = frame.next;
  }
  if (melee && !shot) return melee;
  return { mp, hpCost, allowedWhenShort, startupTicks: ticks, hitTicks, reach, spawns, injury, fall, bdefend, landsOnFrame };
}

/**
 * What a melee move does over its whole chain, played tick by tick the way
 * px.js moves a fighter: a frame lasts wait + 1 ticks; entering one raises the
 * speed to its dvx (over 500 sets dvx - 550) and sets dvy; on the ground speed
 * drops by 1 a tick, in the air gravity adds 1.7. After a hit the same target
 * is safe for the box's vrest (or arest), at least 4 and at most 12 ticks. A
 * fall of 0 adds 20, and the hits stop once the falls pass 60 and the target
 * goes down, counted as if the target stood in the first hit's way. `reach` is
 * the furthest any live hitbox sweeps from where the move started, so a move
 * that travels while it hits can be started from further away: Woody's tiger
 * dash flies 257 with its box out, where its first frame reached 31.
 * Dennis's many_foot reads 4 hits for 108, Louis's thunder kick 5 for 110 over
 * about 200 of ground, where the first box alone said 27 and 20.
 *
 * A landed hit, blocked or not, freezes the attacker for 3 ticks (px.js sets
 * `s3 = 3`): its frames stop while the victim's no-rehit timer (the vrest)
 * keeps counting, so the next hit comes sooner by the frames' clock. The
 * attacker's own rest (the arest, 4 when neither is set) counts only while its
 * frames run. Without the freeze Woody's breakdance read 2 hits for 40 where
 * the game lands 3 for 60 (`scratch/hits-recount.mjs`, 2026-11-07).
 *
 * Blocked (`blocked`), a hit adds its guard cost to the victim's meter, which
 * falls 1 a tick; past 30, or one hit over 60, the guard breaks and the hits
 * after it count as open. Nothing knocks a blocking victim down, so a one-hit
 * move whose box stays out lands twice into a block (Woody's tiger dash).
 */
// A hit freezes the attacker 3 ticks; a blocked hit freezes the blocker 5, and its guard meter with it (LEDGER).
const HIT_PAUSE = 3, BLOCK_FREEZE = 5, FALL_DOWN = 60, GUARD_BREAK = 30, BREAKS_AT_ONCE = 60;
function strikeOf(chain) {
  const open = playStrike(chain, false);
  const blocked = playStrike(chain, true);
  const { each, ...rest } = open;
  // The hit that breaks a block: each blocked hit adds its cost to the meter, which falls 1 a tick but not in the hit
  // freeze (engine-proofs G2); over 30 breaks it, one hit over 60 goes through (A5: Davis's 16-cost punches break a
  // fresh block at the 3rd, not at the 60 of the last).
  let meter = 0, late = -1;
  for (let i = 0; i < each.length && late < 0; i++) {
    if (i > 0) meter = Math.max(0, meter - Math.max(0, each[i].at - each[i - 1].at - BLOCK_FREEZE));
    meter += each[i].bdefend ?? 0;
    if (meter > GUARD_BREAK || (each[i].bdefend ?? 0) > BREAKS_AT_ONCE) late = i;
  }
  return { ...rest,
           hitDamages: each.map((h) => h.injury),
           // Each landed hit's guard cost (T1; Davis's many_punch 16 a punch, its last 60).
           hitGuard: each.map((h) => h.bdefend),
           // Each landed hit's fall (20 when the data has none) and its tick, for what the hits do to an enemy's fall
           // meter as it stands (`hitOutcome` in options.mjs).
           hitFalls: each.map((h) => h.fall),
           hitAt: each.map((h) => h.at),
           // The landed hit, counted from 1, that breaks a block the first one does not.
           ...(each[0]?.bdefend <= 30 && late > 0 ? { breaksBlockAt: late + 1 } : {}),
           // Into a block, when that lands a different number of hits.
           ...(blocked.hits !== open.hits ? { blockedHits: blocked.hits } : {}) };
}

function playStrike(chain, blocked) {
  let x = 0, y = 0, vx = 0, vy = 0, tick = 0, frozen = 0, ready = 0, armed = 0, fall = 0, guard = 0, lastBlocked = null;
  let hits = 0, damage = 0, knocksDown = false, reach = 0, leaps = false, broke = !blocked;
  // Each hit that lands, and its guard cost: Davis's many_punch blocks 16 a
  // punch, and its last punch costs 60, which breaks the block (agy's review,
  // 2026-11-05).
  const each = [];
  for (const f of chain) {
    if (f.dvx > 500) vx = f.dvx - 550;
    else if (f.dvx > vx && f.dvx > 0) vx = f.dvx;
    // px.js takes a negative dvx too when it is below the speed: Woody's super punch steps back 4 before its hit.
    else if (f.dvx < 0 && f.dvx < vx) vx = f.dvx;
    if (f.dvy) { vy = f.dvy; if (f.dvy < 0) leaps = true; }
    const it = damagingItr(f).reduce((a, b) => (!a || b.injury > a.injury ? b : a), null);
    for (let w = 0; w <= f.wait; w++, tick++) {
      const real = tick + frozen;
      if (it) reach = Math.max(reach, Math.round(x + it.x + it.w - centreOf(f)));
      if (it && !knocksDown && real >= ready && armed <= 0) {
        hits++;
        damage += it.injury;
        each.push({ injury: it.injury, bdefend: it.bdefend ?? 0, fall: it.fall || 20, at: real });
        // A hit over 60 is never blocked: it lands in full, with its fall (px.js `60<d.Uo`, engine-proofs G1).
        if (!broke && (it.bdefend ?? 0) <= BREAKS_AT_ONCE) {
          if (lastBlocked != null) guard = Math.max(0, guard - Math.max(0, real - lastBlocked - BLOCK_FREEZE));
          guard += it.bdefend ?? 0;
          lastBlocked = real;
          if (guard > GUARD_BREAK) broke = true;
        } else {
          broke = true;
          fall += it.fall || 20;
          if (fall > FALL_DOWN) knocksDown = true;
        }
        if (it.vrest > 0) ready = real + Math.min(12, Math.max(4, it.vrest));
        armed = !it.vrest && (it.arest ?? 0) < 4 ? 4 : Math.min(it.arest ?? 0, 12);
        frozen += HIT_PAUSE;
      }
      if (armed > 0) armed--;
      x += vx;
      if (y < 0 || vy < 0) {
        y += vy;
        vy += 1.7;
        if (y >= 0) { y = 0; vy = 0; }
      } else vx = vx > 0 ? Math.max(0, vx - 1) : Math.min(0, vx + 1);
    }
  }
  return { hits, damage, knocksDown, reach, travel: Math.round(x), leaps, each };
}

/**
 * A `hit_*` field on a continuation frame is not a move you can start — it is
 * the next link in a chain the engine is already running. Davis's energy ball is
 * entered from standing by `hit_Fa` on frame 0; the rapid-fire tail `ball2..4`
 * lives on `hit_a` fields deep inside that chain, and reading those as separate
 * specials offers a move that can never be fired from neutral — its input is a
 * plain attack press with no defend to start it, so the executor sends keys
 * that do nothing and the option is a recorded no-op.
 *
 * So only transitions on frames reachable from neutral are entry moves: the
 * standing loop (0, which its frames leave out), walking (1), running (2) and
 * defending (7).
 * Everything else — attacking (3), rowing (6), throwing (15), drinking (17) and
 * the rest — is a continuation. Verified across all characters: no root frame
 * carries a lowercase `hit_a`/`hit_j`/`hit_d`, so nothing legitimate is lost.
 */
const ENTRY_STATES = new Set([0, 1, 2, 7]);
const isEntryFrame = (frame) => ENTRY_STATES.has(frame.state);

/**
 * One character's profile.
 *
 * `objects` maps an object id to `{ type, damage, travels }` for everything a
 * move can spawn, which is what makes a projectile recognisable.
 */
/**
 * Reach measured in play, for projectiles whose data cannot give it. Henry's
 * arrow is a thrown object that drops under gravity, so its frame chain loops
 * and reads as flying until it hits. Over every Henry vs Rudolf run of
 * 2026-09-23 it landed 57% of the time from 100 to 499 away and 24% from 500
 * to 599; Rudolf drank 510-600 away through 55 ticks of arrows and lost no HP.
 * By 50-unit band over 34 runs it lands 55-70% of the time from 50 to 449 and
 * 43% from 450 to 499, so its reach is taken as 450.
 */
const MEASURED_RANGE = { henry_arrow1: 450 };
/** px.js's pull on anything in the air, per tick (the same 1.7 the knock-back walk uses). */
const GRAVITY = 1.7;
/**
 * Ticks a steering ball takes from its spawn to the hit, measured in play: the
 * engine steers it, so no frame says how fast it goes. Dennis's chasing ball
 * starts at 3 a tick and turns after its target; from its first frame it hit
 * after a median 21 ticks at every distance (20 under 150, 24 at 300-450, 436
 * hits since 2026-09-20; scratch/ball-arrival.mjs), 6 of them before the spawn.
 */
const MEASURED_FLIGHT = { dennis_chase: 15 };

/**
 * Specials px.js refuses by HP, by character id and the frame the input leads
 * to: Louis (6) cannot shed his armour (hit_ja to 300) at 150 HP or more.
 */
const HP_BELOW = { 6: { 300: 150 } };

export function buildProfile(name, frames, objects, id = null, header = null) {
  // What a spawn does depends on the frame it starts on: John's heal and his
  // energy ball are one object entered at different actions, and Rudolf's
  // transform smoke is Henry's wind entered at a harmless frame. A spawned
  // character (Rudolf's clones) is a summon, not a projectile.
  const spawnInfo = (s) => {
    const o = objects.get(s.oid);
    const info = { ...s, ...(o ?? {}), ...(o?.at?.(s.action) ?? {}) };
    if (o?.chasesAt?.(s.action)) info.homes = true;
    info.clash = o?.clashAt?.(s.action) ?? null;
    info.onFrozen = o?.frozenAt?.(s.action) ?? null;
    info.speed = Math.max(info.speed ?? 0, Math.abs(s.dvx)) || null;
    // A6: the ticks before its first damaging box, for a spawn whose hit the flight analysis does not read (Freeze's
    // column, 16; his whirlwind, 18; scripts/check-fire-timing.py reads them from the data files).
    if (info.boxlessTicks == null && o?.leadAt) {
      const lead = o.leadAt(s.action);
      if (lead != null) info.boxlessTicks = lead;
    }
    if (info.homes && MEASURED_FLIGHT[o?.name]) info.flightTicks = MEASURED_FLIGHT[o.name];
    if (!(info.damage > 0) && o?.hiddenAt) {
      const hidden = o.hiddenAt(s.action);
      if (hidden) Object.assign(info, hidden, { range: null, falloff: null });
    }
    if (!(info.damage > 0) && o?.laidAt) {
      const laid = o.laidAt(s.action);
      if (laid) {
        const range = Math.round((s.ahead ?? 0) + laid.reach + BODY_HALF);
        Object.assign(info, { damage: laid.damage, fall: laid.fall, bdefend: laid.bdefend,
                              range, falloff: [{ to: range, injury: laid.damage }] });
      }
    }
    // One thrown downward from a jump (Henry's air arrow: dvx 12, dvy 9) lands where its fall from the jump's top
    // meets the floor, not at the flat shot's measured reach: about 150 against 450 (lf2-s4, Seat A). From the top,
    // so it is the farthest it goes; fired on the way up or down it lands nearer.
    const peak = header?.jump_height ? header.jump_height ** 2 / (2 * GRAVITY) : null;
    if (s.dvy > 0 && peak && !info.falloff && info.damage > 0) {
      const t = (-s.dvy + Math.sqrt(s.dvy ** 2 + 2 * GRAVITY * peak)) / GRAVITY;
      info.range = Math.round((s.ahead ?? 0) + Math.abs(s.dvx ?? 0) * t + BODY_HALF);
      info.falloff = [{ to: info.range, injury: info.damage }];
    }
    const measured = MEASURED_RANGE[o?.name];
    if (measured && !info.falloff && info.damage > 0) {
      info.range = measured;
      info.falloff = [{ to: measured, injury: info.damage }];
    }
    // A ball that runs out of HP in flight reaches as far as it gets in that
    // time, counted from the caster: where it appears, its flight, its hitbox's
    // front and half the target's body. Deep's: 50 + 150 + 37 + 20 = 257, and
    // his ball hit from up to about 260 away (2026-09-29 runs).
    if (info.life && !info.homes && info.range == null && info.damage > 0) {
      info.range = Math.round((s.ahead ?? 0) + info.life.travel + info.life.front + BODY_HALF);
      info.falloff = [{ to: info.range, injury: info.damage }];
    }
    // One that drifts off the line it was thrown on hits an enemy on that line only while it is within ZWIDTH of it
    // in depth: Woody's blasts, 1 a tick at 17 a tick, from 48 ahead with a box 37 in front, about 360.
    // (The volley walk passes no dvx, which leaves the speed NaN; its own flight speed is the object's.)
    const flies = Number.isFinite(info.speed) && info.speed ? info.speed : o?.at?.(s.action)?.speed;
    if (info.drift && !info.homes && info.range == null && info.damage > 0 && flies) {
      const ticks = Math.floor((ZWIDTH - 1) / Math.abs(info.drift));
      info.range = Math.round((s.ahead ?? 0) + flies * ticks + (info.hitFront ?? 0) + BODY_HALF);
      info.falloff = [{ to: info.range, injury: info.damage }];
    }
    // One set down rather than thrown, that dies out where it stands or after
    // a short drift, hits only the ground it covers (`placedOf`): Firen's
    // explosion about 90 round him, his inferno's flame about 170 ahead. Read
    // as flying until it hit, the explosion was offered 250 away.
    if (!info.homes && info.range == null && info.damage > 0 && o?.placedAt) {
      const placed = o.placedAt(s.action, !!s.flipped);
      if (placed && placed.ticks < PLACED_TICKS) {
        const front = Math.round((s.ahead ?? 0) + placed.front + BODY_HALF);
        const back = Math.max(0, Math.round(placed.back - (s.ahead ?? 0) + BODY_HALF));
        Object.assign(info, { range: front, falloff: [{ to: front, injury: info.damage }],
                              area: { front, back, drifts: placed.travel > 0 } });
      }
    }
    return info;
  };
  const isProjectile = (s) => s.type !== 0 && s.damage > 0;
  const moves = [];
  const seen = new Set();

  /** Special moves from `hit_*`, then the engine's named basic attacks. */
  const entries = [];
  for (const frame of frames.values()) {
    if (!isEntryFrame(frame)) continue;
    for (const [input, target] of Object.entries(frame.transitions)) entries.push([input, target, 'special']);
  }
  for (const [id, basic] of Object.entries(BASIC_ATTACKS)) {
    if (frames.has(Number(id))) entries.push([basic.input, Number(id), 'basic', basic]);
  }

  {
    for (const [input, target, category, basic] of entries) {
      const key = `${input}:${target}`;
      if (seen.has(key)) continue;
      seen.add(key);

      let m = inspectMove(frames, target, (s) => isProjectile(spawnInfo(s)));
      // A fan (Henry's 5 arrows) keeps one shot's damage: how many land
      // depends on the distance, the depth and anything in the way, so the
      // count is not worked out (the user, 2026-11-05: "just the general case").
      let projectiles = m.spawns.map(spawnInfo).filter(isProjectile);
      let damage = m.injury ?? (projectiles.length ? Math.max(...projectiles.map((p) => p.damage ?? 0)) : null);
      let followUp = null;
      let effect = null;
      let weaponId = null;
      const chain = chainFrom(frames, target);
      // A transform or a vanishing act is what the move does, whatever its
      // frames spawn on the way: Louis's armour coming off spawns Henry's wind
      // at frames that read as a 60-damage shot.
      if (category === 'special' && changeOf(chain)) { projectiles = []; damage = null; }
      if ((damage === null || damage === 0) && projectiles.length === 0) {
        if (category !== 'special') continue;
        // Some specials end on a frame that waits for Attack to go on (Davis's
        // and Deep's jump into a hit): the hit is behind that press.
        const next = chain.at(-1)?.transitions?.a;
        const after = next != null ? inspectMove(frames, next, (s) => isProjectile(spawnInfo(s))) : null;
        const afterShots = after ? after.spawns.map(spawnInfo).filter(isProjectile) : [];
        if (after && (after.injury > 0 || afterShots.length)) {
          m = { ...after, mp: m.mp || after.mp, hpCost: m.hpCost || after.hpCost,
                allowedWhenShort: m.allowedWhenShort, startupTicks: m.startupTicks + after.startupTicks,
                hitTicks: m.hitTicks + after.hitTicks };
          projectiles = afterShots;
          damage = after.injury ?? Math.max(...afterShots.map((p) => p.damage ?? 0));
          followUp = ['attack'];
        } else {
          // Every special is kept: one the data shows no hit for is offered by
          // what it does instead (heal, teleport, clone...).
          effect = effectOf(chain, chain.flatMap((f) => f.opoint ?? []).map((o) => objects.get(o.oid)));
          // Which weapon it makes, so the option can say what its swings do.
          if (effect === 'weapon') {
            weaponId = chain.flatMap((f) => f.opoint ?? []).find((o) => objects.get(o.oid)?.type === 1)?.oid ?? null;
          }
        }
      }
      const tail = followUp ? chainFrom(frames, chain.at(-1).transitions.a) : chain;
      const held = heldLoop(tail);
      // A held move that carries the fighter is a charge (Firen's blaze runs
      // at 10 a tick until the MP is gone): it reaches wherever the run takes
      // it, so the trail it lays gives it no range.
      const charges = !!held && held.loop.some((f) => Math.abs(f.dvx) > 0);
      if (charges) projectiles = projectiles.map((p) => ({ ...p, range: null, falloff: null, area: null }));
      const best = projectiles.reduce((a, b) => (!a || (b.damage ?? 0) > (a.damage ?? 0) ? b : a), null);
      // A force field left behind (kind 9, John's): see `shieldOf`.
      const shield = projectiles.length === 0 && !effect ? shieldOf(chain, objects) : null;
      const form = shield ? 'shield'
        : projectiles.length === 0 ? null
        : charges ? 'charge'
        : best?.whirlwind ? 'whirlwind'
        : held ? 'stream'
        : best?.area && !best.area.drifts ? 'burst'
        : null;
      // Ice and fire, from the hit that lands: the shot's, or the fighter's
      // own for a charge or a melee move.
      const element = (form === 'charge' || projectiles.length === 0)
        ? elementOf(tail.flatMap((f) => damagingItr(f)))
        : best?.element ?? null;
      // A held move is played three times round its loop.
      const strike = !effect && projectiles.length === 0
        ? strikeOf([...(followUp ? chain : []), ...tail, ...(held ? [...held.loop, ...held.loop] : [])])
        : null;
      if (effect === 'grab') {
        const box = chain.flatMap((f) => (f.itr ?? []).filter((it) => it.kind === 3).map((it) => ({ f, it })))[0];
        m = { ...m, reach: box ? Math.round(Math.max(0, box.it.x + box.it.w - box.f.centerx)) : 0 };
      }
      // A lift starts on its first kind 10 frame, which takes one not yet up
      // (px.js); kind 11, wider, only keeps one already up. The walk above
      // looks for damage and ran to the flute's last frame (103 ticks).
      // Its boxes stand round the caster, so it reaches behind as well.
      if (effect === 'lift') {
        const at = chain.findIndex((f) => (f.itr ?? []).some((it) => it.kind === 10));
        const before = at < 0 ? [] : chain.slice(0, at);
        const boxes = at < 0 ? [] : (chain[at].itr ?? []).filter((it) => it.kind === 10);
        const cx = chain[at]?.centerx;
        const lifts = (at < 0 ? [] : chain.slice(at)).filter((f) => (f.itr ?? []).some((it) => it.kind === 10 || it.kind === 11));
        m = { ...m,
              startupTicks: before.reduce((s, f) => s + f.wait, 0),
              hitTicks: before.reduce((s, f) => s + f.wait + 1, 0),
              reach: Math.round(Math.max(0, ...boxes.map((it) => it.x + it.w - cx))),
              lift: { behind: Math.round(Math.max(0, ...boxes.map((it) => cx - (it.x ?? 0)))),
                      // Each box's front and depth: the narrow ones reach further off the line.
                      boxes: boxes.map((it) => ({ front: Math.round(it.x + it.w - cx), depth: it.zwidth || 16 })),
                      holdTicks: lifts.reduce((s, f) => s + f.wait + 1, 0),
                      busyTicks: chain.reduce((s, f) => s + f.wait + 1, 0) } };
      }

      moves.push({
        input,
        entry: target,
        category,
        name: basic?.label ?? frames.get(target)?.name ?? null,
        needsWeapon: basic?.needsWeapon ?? false,
        kind: effect ? 'utility' : projectiles.length > 0 ? 'ranged' : 'melee',
        effect,
        ...(weaponId != null ? { weaponId } : {}),
        followUp,
        ...(HP_BELOW[id]?.[target] ? { hpBelow: HP_BELOW[id][target] } : {}),
        ...(effect === 'transform' ? { becomes: becomesOf(chain) } : {}),
        // px.js sets the invisibility counter to 1100 - next: Rudolf's 1280 is
        // 180 ticks, measured 6.0 s in play, with no MP growth meanwhile
        // (scratch/rudolf-utility-live.mjs, 2026-11-05). It read next - 1000, 280.
        ...(effect === 'invisible' ? { hiddenTicks: chain.at(-1).next - 1100 } : {}),
        // Rudolf's +man: an opoint of his own id, facing 20 making 2; each copy
        // starts at 10 HP (px.js, and 2 of 10 HP in play, 2026-11-05).
        ...(effect === 'clone' ? { clones: { count: Math.max(1, ...chain.flatMap((f) => (f.opoint ?? []).filter((o) => o.oid === id).map((o) => (o.facing >= 10 ? Math.floor(o.facing / 10) : 1)))), hp: 10 } } : {}),
        // px.js moves the fighter on the frame of state 400/401 (Y3W6); it is
        // gone from the first frame through that one, the rest is reappearing.
        ...(effect?.startsWith('teleport') ? { goneTicks: goneTicksOf(chain), bodyTicks: bodyTicksOf(chain) } : {}),
        // Combos the move's last frame accepts: Woody's teleport ends on a
        // frame that goes straight into his super punch (Ua) or fly crash (Fj).
        ...(effect ? { endsInto: Object.keys(chain.at(-1).transitions ?? {}) } : {}),
        ...(m.lift ? { lift: m.lift } : {}),
        mp: m.mp,
        hpCost: m.hpCost,
        mpTier: tierMp(m.mp),
        // A basic move is entered by px.js itself, not through the combo check that refuses a short special: Louis's
        // run and dash attacks (frames 85 and 90, 50 and 75 MP) take what MP there is, stop at 0 and play (px.js
        // ~868963, ~874639; lf2-s3 Q3, all three seats).
        allowedWhenShort: m.allowedWhenShort || category !== 'special',
        startupTicks: m.startupTicks,
        hitTicks: m.hitTicks,
        // A special's reach counts the ground it covers while hitting (see
        // `strikeOf`); a basic attack keeps its first hit's, since a run or
        // dash attack starts from speeds the chain does not hold.
        reach: projectiles.length > 0 ? null : category === 'special' && strike ? strike.reach : m.reach,
        rangeBucket: projectiles.length > 0 ? 'far'
          : bucketRange((category === 'special' && strike ? strike.reach : m.reach) ?? 0),
        damage,
        damageTier: damage ? tierDamage(damage) : null,
        // What a hit does besides damage, read the way px.js applies it. A hit
        // lands through a block when its bdefend is over 60 (100 always does).
        // The fall value adds up and a fighter goes down past 60: the plain
        // arrow's 60 put Rudolf down on 14 of 36 hits, the ones that landed on
        // an earlier hit, while a single hit over 60 floors a fresh fighter.
        // A melee move's hits add up: Dennis's many_foot floors with its third.
        knocksDown: strike ? strike.knocksDown : hitFall(m, projectiles) > 60,
        // The fall the first hit adds, 0 counting as 20 the way px.js adds it.
        // It decides whether a hit on a fighter in the dance of pain knocks it
        // down (see `painText` in options.mjs).
        fall: damage ? hitFall(m, projectiles) || 20 : null,
        breaksGuard: hitBdefend(m, projectiles) > 60,
        // What a blocked hit adds to the guard meter (see `guardText` in
        // options.mjs).
        bdefend: damage ? hitBdefend(m, projectiles) : null,
        // Some projectiles are short-lived and weaken as they go — Henry's
        // blastpush is 80 up close and gone past about 600 — where others fly
        // until they hit. Null for a melee move and for a projectile that keeps
        // its hit at any distance.
        ...projectileRange(projectiles),
        // A9 (housekeeping-1202.md): a spawn of several copies (opoint facing 50: Henry's five arrows, Rudolf's five
        // stars) flies as a fan; px.js gives copy u of S a depth speed of 10u/(S-1) - 5 and takes as much off its
        // forward speed (the spawn loop after `S=Math.floor(y.As/10)`).
        ...(projectiles.some((p) => (p.count ?? 1) > 1) ? { fan: Math.max(...projectiles.map((p) => p.count ?? 1)) } : {}),
        // Where the shot appears, ahead of the caster's centre (Henry's arrows 60 ahead, frame 286), for the times and
        // the fan's spread counted from there (sol's review, 12-02).
        ...(projectiles.length && Number.isFinite(projectiles[0].ahead) ? { spawnAhead: Math.max(0, projectiles[0].ahead) } : {}),
        // Shots that all drift off the line (Woody's two blasts): how many from one press, and how fast they go off.
        // Counted from the opoints of its frames: the spawn list holds Woody's blast once.
        ...(() => {
          if (!projectiles.length || !projectiles.every((p) => p.drift)) return {};
          const shots = chain.flatMap((f) => f.opoint ?? []).map((o) => spawnInfo({ oid: o.oid, action: o.action ?? 0 })).filter((p) => p.drift);
          return { drifts: { shots: shots.length, perTick: Math.abs(shots[0].drift), spread: new Set(shots.map((p) => Math.sign(p.drift))).size > 1 } };
        })(),
        // A chasing ball steers to its target, so it needs no lining up: Dennis
        // chose his three times against a Freeze walking off his line and each
        // was replaced while he was still walking to it (2026-09-25T10-33-30).
        homes: projectiles.some((p) => p.homes),
        // What it does to the enemy's balls it meets (`clashOf`).
        clash: projectiles.some((p) => p.clash === 'all') ? 'all'
          : projectiles.some((p) => p.clash === 'shots') ? 'shots' : null,
        // How fast the strongest shot flies, a tick, or for a steering one the
        // ticks it was measured to take (MEASURED_FLIGHT); the options turn
        // either into the time to reach the enemy.
        ...flightOf(projectiles),
        volley: projectiles.length > 0 ? volleyOf(frames, target, spawnInfo, isProjectile) : null,
        spawns: projectiles.map((p) => p.oid),
        // A melee move's whole chain (`strikeOf`): how many hits land on a
        // target in the way, their sum, and how far the fighter goes.
        ...(strike ? { hits: strike.hits, totalDamage: strike.damage, travel: strike.travel, leaps: strike.leaps, hitDamages: strike.hitDamages,
                       hitFalls: strike.hitFalls, hitAt: strike.hitAt, hitGuard: strike.hitGuard,
                       ...(strike.breaksBlockAt ? { breaksBlockAt: strike.breaksBlockAt } : {}),
                       // Not for a held move: its loop is played twice, so a blocked count says only how long it was held.
                       ...(strike.blockedHits != null && !held ? { blockedHits: strike.blockedHits } : {}) } : {}),
        // The first hit's reach, before any ground the move covers: what sets
        // where a fighter stands to trade hits (`meleeReach` in bot.mjs).
        ...(projectiles.length === 0 ? { hitReach: m.reach } : {}),
        held: held ? { mpPerSecond: held.mpPerSecond } : null,
        // How the hit reaches when it is not a plain swing or a shot that
        // flies at the enemy: 'shield', 'whirlwind', 'burst' (round the
        // fighter), 'stream' (held, in front) or 'charge' (held run). The
        // ground a set-down hit covers is `area`.
        form,
        ...(best?.area && form !== 'charge' ? { area: best.area } : {}),
        element,
        // What it does to an enemy already frozen: 'plain' or 'misses' (`frozenHitOf`).
        ...(best?.onFrozen && form !== 'charge' ? { onFrozen: best.onFrozen } : {}),
        ...(shield ? { shield } : {}),
      });
    }
  }

  moves.sort((a, b) => (b.damage ?? 0) - (a.damage ?? 0));
  // Two specials sharing a frame name (Woody's two teleports) would share an
  // option name; the input tells them apart.
  const named = new Map();
  for (const mv of moves) named.set(mv.name, (named.get(mv.name) ?? 0) + 1);
  for (const mv of moves) if (mv.category === 'special' && named.get(mv.name) > 1) mv.name = `${mv.name ?? 'move'}_${mv.input}`;
  for (const mv of moves) if (mv.kind === 'melee' && HIT_GAPS[name]?.[mv.name] != null) mv.hitGap = HIT_GAPS[name][mv.name];
  const ranged = moves.filter((m) => m.kind === 'ranged');
  const melee = moves.filter((m) => m.kind === 'melee');
  const bare = melee.filter((m) => !m.needsWeapon);

  /**
   * What the plain attack button does from standing. This is the one fact that
   * decides how the character wants to fight: Henry's punch fires an arrow, so
   * he has no reason to close distance, while Bandit's punch is a punch.
   */
  const basicAttack = moves.find((m) => m.category === 'basic' && m.name === 'punch')
    ?? moves.find((m) => m.category === 'basic' && !m.needsWeapon);

  return {
    name,
    moves,
    archetype: basicAttack?.kind === 'ranged' ? 'ranged'
      : ranged.length > 0 ? 'mixed'
      : 'melee',
    basicAttack: basicAttack ?? null,
    hasRanged: ranged.length > 0,
    cheapestRangedMp: ranged.length ? Math.min(...ranged.map((m) => m.mp)) : null,
    /** Furthest a bare-handed attack reaches, which sets the melee stand-off. */
    meleeReach: bare.length ? Math.max(...bare.map((m) => m.hitReach)) : 0,
    bestMelee: bare[0] ?? null,
    bestRanged: ranged[0] ?? null,
  };
}

/**
 * Damage and travel from one frame of an object onward, following `next`.
 * An opoint names the frame a spawn starts on, and one object file often holds
 * several unrelated things.
 */
function fromAction(frames, action, maxDepth = 40) {
  let damage = 0;
  let fall = 0;
  let bdefend = 0;
  let moving = false;
  // How the hit changes with distance. Each frame carries the ball `wait`
  // ticks at its own `dvx`, so the chain is a list of distance bands. A chain
  // that ends on 1000 is gone at the last band; one that loops (999, or back to
  // a frame already seen) flies until it hits, and has no range.
  // Checked against Henry's blastpush in the 2026-09-23 runs: 80 at 50-249,
  // 55 at 250-299 and 20 at 400-449, where the bands give 80 to 220, 55 to
  // 385 and 20 to 495.
  const falloff = [];
  let travelled = 0;
  let range = null;
  const seen = new Set();
  const order = [];
  // T1 (housekeeping-1202.md): the hit by tick from the spawn, each phase's damage, fall and guard cost, and the
  // box-less ticks before the first live box (John's biscuit 8, Louis's wind 6, Henry's wind 0). A frame lasts
  // wait + 1 ticks (px.js); the distance bands below keep their calibrated `dvx * wait`.
  const phases = [];
  let tick = 0, boxless = null;
  let id = action;
  for (let step = 0; step < maxDepth && frames.has(id) && !seen.has(id); step++) {
    seen.add(id);
    const f = frames.get(id);
    let injury = 0, pf = 0, pb = 0;
    for (const it of damagingItr(f)) {
      injury = Math.max(injury, it.injury);
      pf = Math.max(pf, it.fall ?? 0);
      pb = Math.max(pb, it.bdefend ?? 0);
      damage = Math.max(damage, it.injury);
      fall = Math.max(fall, it.fall);
      bdefend = Math.max(bdefend, it.bdefend);
    }
    if (injury > 0 && boxless == null) boxless = tick;
    const span = (f.wait ?? 0) + 1;
    const lastPhase = phases.at(-1);
    if (lastPhase && lastPhase.injury === injury && lastPhase.fall === pf && lastPhase.bdefend === pb) lastPhase.until = tick + span;
    else phases.push({ from: tick, until: tick + span, injury, fall: pf, bdefend: pb });
    tick += span;
    order.push({ id, injury, dvx: Math.abs(f.dvx) });
    if (Math.abs(f.dvx) > 0) moving = true;
    travelled += Math.abs(f.dvx) * f.wait;
    const last = falloff.at(-1);
    if (last && last.injury === injury && last.fall === pf && last.bdefend === pb) last.to = travelled;
    else falloff.push({ to: travelled, injury, fall: pf, bdefend: pb });
    if (f.next === 1000) { range = travelled; break; }
    if (f.next <= 0 || f.next >= 999) { id = null; break; }
    id = f.next;
  }
  // A thing that flies until it hits spends its flight in the frames it loops
  // through, so a hit lands with theirs. Dennis's chasing ball opens on one
  // frame of 65 for 3 ticks, then loops at 40: of 219 clean hits, 213 did 39
  // or 40 and 4 did 65 (Dennis games from 2026-09-27).
  const loopAt = range === null && seen.has(id) ? order.findIndex((o) => o.id === id) : -1;
  if (loopAt >= 0) {
    const inLoop = Math.max(...order.slice(loopAt).map((o) => o.injury));
    if (inLoop > 0) damage = inLoop;
  }
  // Its own speed in flight, from the same frames; a spawn's push is added in
  // `spawnInfo`.
  const speed = Math.max(0, ...(loopAt >= 0 ? order.slice(loopAt) : order).map((o) => o.dvx)) || null;
  // Under 100 of travel the thing is placed, not thrown — Firen's and Julian's
  // explosions stand still, Firen's flame is a trail laid while he runs — and
  // where it lands depends on the caster, so no distance band describes it.
  const finite = range !== null && range >= 100 && damage > 0;
  // One that flies until its own HP runs out (see `lifeTicks`) has a range
  // too; `spawnInfo` counts it from the caster.
  const drains = !finite && speed ? order.map((o) => lifeTicks(frames, o.id)).find((t) => t != null) : null;
  const front = Math.max(0, ...order.map((o) => reachOfFrame(frames.get(o.id))));
  const life = drains != null && damage > 0 ? { ticks: drains, travel: drains * speed, front: Math.round(front) } : null;
  // How far it moves off its line a tick: px.js moves a flying object (type 3) by its frame's hit_j less 50 in z
  // each tick. Woody's two blasts fly at 51 and 49, one down and one up; Davis's and Dennis's repeat shots too.
  const js = (loopAt >= 0 ? order.slice(loopAt) : order).map((o) => (frames.get(o.id)?.transitions?.j ?? 50) - 50);
  const drift = js.length && js.every((d) => d === js[0]) ? js[0] : 0;
  // A looping chain's phases are its first pass; the loop repeats the last ones until it hits.
  return { damage, fall, bdefend, speed, travels: moving && damage > 0, hitFront: Math.round(front),
           ...(drift ? { drift } : {}),
           range: finite ? Math.round(range) : null,
           falloff: finite ? falloff.filter((b) => b.injury > 0)
             .map((b) => ({ to: Math.round(b.to), injury: b.injury, fall: b.fall, bdefend: b.bdefend })) : null,
           ...(damage > 0 ? { phases: phases.filter((p, i) => p.injury > 0 || i === 0), boxlessTicks: boxless ?? 0 } : {}),
           ...(life ? { life } : {}) };
}

/**
 * A spawn whose own frames carry no ordinary hit but still hurt: a chasing
 * ball (state 3005 with a `hit_Fa` chase mode, Firzen's disaster, Jan's and
 * Bat's chasers, Julian's balls) flies on from frames the start chain does not
 * reach, so the object's own best hit stands for it; Freeze's whirlwind and
 * icicles hit with the freezing kinds 15 and 16. Harmless smoke (Rudolf's
 * transform, state 3001) has neither and stays harmless.
 */
/**
 * The `hit_Fa` modes under which px.js (`Olrd`) turns a flying object toward
 * its target every frame, x by 0.7 and z by 0.4: Dennis's chase ball is 2,
 * Firzen's and Jan's chasers and Bat's are among the rest. Modes 3, 6, 8, 9
 * and 13 release such chasers (objects 220-228), each given an enemy to chase.
 */
// Mode 1 is John's biscuit: x by 0.85 and z by 0.3 a tick, up to 13 and 2.
const STEERS = new Set([1, 2, 4, 7, 12, 14, 3, 6, 8, 9, 13]);

const steerCache = new Map();
/**
 * Whether a live object in frame `frameId` steers itself to its target, from
 * its plain frame table (`framesFor`). Frame-level, not object-level: John's
 * ball and his heal are one object entered at different frames.
 */
export function steers(id, frames, frameId) {
  const key = `${id}/${frameId}`;
  if (!steerCache.has(key)) {
    const map = new Map(Object.entries(frames ?? {}).map(([k, v]) => [Number(k), v]));
    steerCache.set(key, chases(map, frameId));
  }
  return steerCache.get(key);
}

/** Whether a spawn from this frame steers itself to its target. */
/**
 * How a ball fares when it meets another, from the state of the frames it
 * flies in, as px.js settles a clash: one in state 3005 wipes out any ball it
 * meets ('all'), one in 3006 wipes out the others but a 3005 ('shots'), and
 * two of the same kind cancel. Null for an ordinary ball. Henry's super arrow
 * flies in 3006, his blastpush wind in 3005.
 */
function clashOf(chain) {
  // Only frames with a hit or body box meet a ball (#11, engine-proofs S1): Freeze's column mother (101-103) is state
  // 3005 with no box, and its columns are state 15 then 3000, so the column is not a ball-breaker.
  const boxed = chain.filter((f) => f.itr?.length || f.bdy?.length);
  const states = new Set(boxed.map((f) => f.state));
  return states.has(3005) ? 'all' : states.has(3006) ? 'shots' : null;
}

function chases(frames, action) {
  const seen = new Set();
  for (let id = action, step = 0; step < 20 && frames.has(id) && !seen.has(id); step++) {
    seen.add(id);
    const f = frames.get(id);
    if (STEERS.has(f.transitions?.Fa)) return true;
    // 999 starts the object over at frame 0: John's biscuit flies straight
    // from frame 40 to 44, then steers from 0.
    if (f.next === 999) { id = 0; continue; }
    if (f.next <= 0 || f.next > 999) break;
    id = f.next;
  }
  return false;
}

/**
 * Returns `{ damage }`, and for a whirlwind its fall and `whirlwind: true`
 * (px.js: kind 15 pulls the target in and lifts it, kind 16 freezes it; the
 * whirlwind's 75 comes with a fall of 70, so it knocks down), or null.
 */
function hiddenHit(frames, action, objectDamage) {
  const seen = new Set();
  for (let id = action, step = 0; step < 20 && frames.has(id) && !seen.has(id); step++) {
    seen.add(id);
    const f = frames.get(id);
    if (f.state === 3005 && f.transitions?.Fa) return objectDamage > 0 ? { damage: objectDamage } : null;
    const freeze = (f.itr ?? []).filter((it) => (it.kind === 15 || it.kind === 16) && it.injury > 0);
    if (freeze.length) {
      return { damage: Math.max(...freeze.map((it) => it.injury)), fall: Math.max(...freeze.map((it) => it.fall)),
               bdefend: Math.max(...freeze.map((it) => it.bdefend)), whirlwind: freeze.some((it) => it.kind === 15) };
    }
    if (f.next <= 0 || f.next >= 999) break;
    id = f.next;
  }
  return null;
}

/** Hit kinds that hurt besides 0 and 6: John's force field (9), Freeze's whirlwind (15, 16). */
const PLACED_KINDS = new Set([9, 15, 16]);
/** A set-down thing still alive after this many ticks flies on like a shot. */
const PLACED_TICKS = 300;

/**
 * The ground a spawn's hits cover over its life, played tick by tick from its
 * own frames: it moves its `dvx` a tick the way it faces, a negative one
 * backward (`flipped` turns it to face the caster's back, px.js opoint facing
 * 1; the whirlwind is turned and moves at -2, so it drifts forward), its HP
 * drains by `hit_a` a tick and sends it to `hit_d` at 0 (`lifeTicks`), and it
 * ends on `next` 1000. Copies of itself it lays count too: the whirlwind's
 * freezing core (freeze_column frame 170). Returns how far in front of and
 * behind its spawn point a box reached, how far it moved and how long it lived
 * (Infinity for one that loops on), or null when nothing in it hits.
 * Firen's explosion stands still and covers 71 in front, 75 behind; the
 * whirlwind drifts 2 a tick for about 56 ticks, to about 195 ahead.
 */
function placedOf(frames, action, flipped, self, depth = 0) {
  const dir = flipped ? -1 : 1;
  let pos = 0, ticks = 0, life = 0, hp = OBJECT_HP, front = null, back = null, ended = false;
  const sweep = (lo, hi) => { front = Math.max(front ?? -Infinity, hi); back = Math.max(back ?? -Infinity, -lo); };
  for (let id = action, step = 0; step < 200 && frames.has(id) && ticks < PLACED_TICKS; step++) {
    const f = frames.get(id);
    const cx = centreOf(f);
    const boxes = [...damagingItr(f), ...(f.itr ?? []).filter((it) => PLACED_KINDS.has(it.kind) && it.injury > 0)];
    const wait = f.wait + 1;
    const moved = pos + dir * (f.dvx ?? 0) * wait;
    for (const it of boxes) {
      const a = it.x - cx, b = it.x + it.w - cx;
      for (const p of [pos, moved]) sweep(dir > 0 ? p + a : p - b, dir > 0 ? p + b : p - a);
    }
    for (const o of f.opoint ?? []) {
      if (o.oid !== self || depth > 0) continue;
      const child = placedOf(frames, o.action, flipped !== (o.facing % 2 === 1), self, depth + 1);
      if (!child) continue;
      const at = pos + dir * (o.x - cx);
      sweep(at - child.back, at + child.front);
      life = Math.max(life, ticks + child.ticks);
    }
    pos = moved;
    ticks += wait;
    const drain = f.transitions?.a;
    if (drain > 0 && f.transitions?.d != null) {
      hp -= drain * wait;
      if (hp <= 0) { id = f.transitions.d; hp = Infinity; continue; }
    }
    // 999 starts it over at frame 0, as a ball that flies on does.
    if (f.next === 999) { id = 0; continue; }
    if (f.next <= 0 || f.next > 999) { ended = true; break; }
    id = f.next;
  }
  if (front == null) return null;
  return { front: Math.round(front), back: Math.round(back), travel: Math.round(Math.abs(pos)),
           ticks: ended ? Math.max(ticks, life) : Infinity };
}

/** Ice (px.js effects 3 and 30) or fire (2, 20, 21, 22) among some hits, or null. */
function elementOf(itrs) {
  if (itrs.some((it) => it.effect === 3 || it.effect === 30 || it.kind === 16)) return 'ice';
  if (itrs.some((it) => [2, 20, 21, 22].includes(it.effect))) return 'fire';
  return null;
}

/**
 * A force field a move leaves in front of the fighter: a spawn whose frames
 * hit with kind 9 (John's, john_ball frame 60). px.js lets kind 9 hit a
 * fighter, and an enemy ball it touches (any not in state 3005, the wind
 * Henry and Louis push) is stopped and turned to the caster's side. Lives
 * until its HP drains: about 5.6 s.
 */
function shieldOf(chain, objects) {
  // A2 (housekeeping-1202.md): when the field forms, counted from the keys as `hitTicks` counts (a frame lasts wait + 1
  // ticks: John's push lands at 4, the field forms at 12, frame 278), and how far ahead of the caster.
  let tick = 0;
  for (const f of chain) {
    for (const o of f.opoint ?? []) {
      const hit = objects.get(o.oid)?.shieldAt?.(o.action);
      if (hit) return { ...hit, formsAt: tick, ahead: Math.round(o.x - centreOf(f)) };
    }
    tick += (f.wait ?? 0) + 1;
  }
  return null;
}

/**
 * What a transform turns the fighter into: px.js state 9995 sheds Louis's
 * armour (he becomes LouisEX, id 50); 500 turns the fighter into the last one
 * it caught with a transforming catch, and does nothing before one; 8000 + id
 * into that id.
 */
function becomesOf(chain) {
  if (chain.some((f) => f.state === 9995 || f.state === 9996)) return 'armour_off';
  if (chain.some((f) => f.state === 500)) return 'last_caught';
  const into = chain.find((f) => f.state >= 8000 && f.state < 9000)?.state;
  return into ? into - 8000 : null;
}

/**
 * A spawn that hurts nothing itself but walks ahead laying hurting copies of
 * its own object: Freeze's icicle (object 212, frame 100) moves 70 and lays
 * columns from frames 50 and 60 that hit for 60. The move read as doing
 * nothing and Jev never picked it (note, 2026-10-02T18-07-34 tick 1734).
 * Returns the columns' hit and how far ahead of the spawn point the furthest
 * one reaches, or null.
 */
function laidHit(frames, action, self) {
  let travelled = 0;
  let best = null;
  const seen = new Set();
  for (let id = action, step = 0; step < 20 && frames.has(id) && !seen.has(id); step++) {
    seen.add(id);
    const f = frames.get(id);
    for (const o of f.opoint ?? []) {
      if (o.oid !== self || !frames.has(o.action) || o.action === action) continue;
      const hit = fromAction(frames, o.action);
      if (!(hit.damage > 0)) continue;
      const front = Math.max(0, ...chainFrom(frames, o.action).map((c) => reachOfFrame(c)));
      const reach = travelled + o.x - centreOf(f) + front;
      if (!best || reach > best.reach) best = { damage: hit.damage, fall: hit.fall, bdefend: hit.bdefend, reach };
    }
    travelled += Math.abs(f.dvx) * f.wait;
    if (f.next <= 0 || f.next >= 999) break;
    id = f.next;
  }
  return best;
}

/**
 * What an ice spawn does to an enemy already frozen (state 13), from px.js: an effect-3 hit (Freeze's ice ball) lands
 * but does not freeze it again, 'plain'; an effect-30 hit of kind 0 (his icicles, freeze_column) skips a target in the
 * frozen frames 200-202, 'misses' (the note.com guide: "the attack itself will not hit enemies that are already
 * frozen"). The whirlwind's kind 16 sends the target to frame 200 with no such check, freezing it afresh: null, as is
 * anything not ice. The copies a spawn lays count (`laidHit`).
 */
function frozenHitOf(frames, action, self) {
  const chain = chainFrom(frames, action);
  const laid = chain.flatMap((f) => (f.opoint ?? []).filter((o) => o.oid === self && o.action !== action && frames.has(o.action)))
    .flatMap((o) => chainFrom(frames, o.action));
  const itrs = [...chain, ...laid].flatMap((f) => f.itr ?? []);
  if (itrs.some((it) => it.kind === 16)) return null;
  if (itrs.some((it) => (it.kind ?? 0) === 0 && it.effect === 30 && it.injury > 0)) return 'misses';
  if (itrs.some((it) => it.effect === 3 && it.injury > 0)) return 'plain';
  return null;
}

/** Ticks a move keeps a body from its first frame: Woody's teleport has one on 275-277 (6 ticks), none from 278. */
function bodyTicksOf(chain) {
  const at = chain.findIndex((f) => !(f.bdy?.length));
  return at < 0 ? null : chain.slice(0, at).reduce((s, f) => s + (typeof f.wait === 'number' ? f.wait : 0) + 1, 0);
}

/** px.js lets an attack hit only within this far in depth when its itr gives no zwidth. */
const ZWIDTH = 16;

/** Ticks a teleport is gone: its frames through the one that moves it (state 400 or 401). */
function goneTicksOf(chain) {
  const at = chain.findIndex((f) => f.state === 400 || f.state === 401);
  return chain.slice(0, at + 1).reduce((s, f) => s + (typeof f.wait === 'number' ? f.wait : 0) + 1, 0);
}

/**
 * What a special does when it deals no damage the data can measure, read from
 * its own frames and what it spawns (px.js states: 1700 heals the caster, 400
 * and 401 teleport to an enemy and to an ally, 500/501 transform; itr kind 3
 * grabs, 8 heals whoever it touches, 10/11 lift and hold). A spawned character
 * is a clone and a spawned weapon lands in the caster's hands.
 */
function effectOf(chain, spawned) {
  const change = changeOf(chain);
  if (change) return change;
  const states = new Set(chain.map((f) => f.state));
  const kinds = new Set(chain.flatMap((f) => (f.itr ?? []).map((it) => it.kind)));
  if (states.has(1700)) return 'heal_self';
  if (states.has(400)) return 'teleport_to_enemy';
  if (states.has(401)) return 'teleport_to_ally';
  if (states.has(500) || states.has(501)) return 'transform';
  if (kinds.has(10) || kinds.has(11)) return 'lift';
  if (kinds.has(3)) return 'grab';
  if (spawned.some((o) => o?.type === 0)) return 'clone';
  if (spawned.some((o) => o?.type === 1)) return 'weapon';
  if (spawned.some((o) => o?.heals)) return 'heal_ally';
  return 'unknown';
}

/**
 * A move that loops on frames which each take MP goes on until the MP runs
 * out or Defend or Jump stops it: Dennis's whirlwind kick spins on 284-287 at
 * 17 a two frames, Firen's inferno breathes on 270-275 at 8 a frame. Null for
 * a move that ends by itself. `mpPerSecond` takes 30 ticks a second.
 */
function heldLoop(chain) {
  const back = Math.abs(chain.at(-1)?.next ?? 0);
  const at = chain.findIndex((f) => f.id === back);
  if (at < 0) return null;
  const loop = chain.slice(at);
  const drain = loop.reduce((s, f) => s + (f.mp < 0 ? -f.mp : 0), 0);
  if (!drain) return null;
  const ticks = loop.reduce((s, f) => s + f.wait + 1, 0);
  return { loop, mpPerSecond: Math.round((drain / ticks) * 30) };
}

/**
 * A move that turns the fighter into another one or hides it: px.js swaps the
 * character on state 9995 (to LouisEX) and 8000 + id, and a chain that ends on
 * a `next` of 1000-1999 leaves the fighter invisible (Rudolf's disappear ends
 * on 1280). Null for any other move.
 */
function changeOf(chain) {
  if (chain.some((f) => f.state === 9995 || f.state === 9996 || (f.state >= 8000 && f.state < 9000))) return 'transform';
  const end = chain.at(-1)?.next;
  if (end >= 1000 && end < 2000) return 'invisible';
  return null;
}

/** A move's frames from its entry, following `next` until it ends or loops. */
function chainFrom(frames, entry, maxDepth = 40) {
  const out = [];
  const seen = new Set();
  for (let id = entry; out.length < maxDepth && frames.has(id) && !seen.has(id);) {
    seen.add(id);
    const f = frames.get(id);
    out.push(f);
    if (f.next <= 0 || f.next >= 999) break;
    id = f.next;
  }
  return out;
}

/**
 * What pressing Attack again while a shot plays adds. Some shots carry an
 * Attack transition into a frame with its own MP cost: Dennis's energy ball
 * goes on to a second ball and then a pair, Henry's five arrows and Rudolf's
 * stars loop back into themselves. The walk takes every such transition at
 * once (the executor presses Attack throughout, see `repeats` in actions.mjs)
 * and times each shot at wait + 1 ticks a frame. Null when nothing follows.
 *
 * `shots` lists every shot of the whole volley with its tick, damage and the
 * MP spent up to it; `loopMp`, `loopTicks` and `loopShots` describe the part
 * that repeats for as long as MP lasts, when it does.
 */
function volleyOf(frames, entry, spawnInfo, isProjectile, maxFrames = 80) {
  const shots = [];
  const linkAt = new Map();   // link entry frame -> index into `marks`
  const marks = [];           // { tick, mp, shots } at each link entry
  let tick = 0;
  let mp = 0;
  let links = 0;
  let loop = null;
  let id = entry;
  const seen = new Set();
  for (let n = 0; n < maxFrames && frames.has(id); n++) {
    const f = frames.get(id);
    // px.js takes a frame's MP on the key that enters it (the entry, a link), and a negative MP on any frame reached
    // by `next` too: Rudolf's star frame 61 takes 15, so the volley costs 15/30/45, not 0/15/30 (lf2-s5/s6).
    if (typeof f.mp === 'number' && (id === entry || linkAt.has(id))) mp += Math.abs(f.mp) % 1000;
    else if (typeof f.mp === 'number' && f.mp < 0) mp += -f.mp % 1000;
    for (const o of f.opoint ?? []) {
      const s = spawnInfo({ oid: o.oid, action: o.action, count: o.facing >= 10 ? Math.floor(o.facing / 10) : 1 });
      if (!isProjectile(s)) continue;
      for (let c = 0; c < (s.count ?? 1); c++) shots.push({ tick, damage: s.damage, mp, ...(s.drift ? { drift: s.drift, range: s.range ?? null } : {}) });
    }
    const to = f.transitions?.a;
    if (to != null && frames.get(to)?.mp) {
      if (linkAt.has(to)) { loop = marks[linkAt.get(to)]; break; }
      linkAt.set(to, marks.length);
      marks.push({ tick: tick + f.wait + 1, mp, shots: shots.length });
      links++;
      tick += f.wait + 1;
      id = to;
      seen.clear();
      continue;
    }
    if (seen.has(id)) break;
    seen.add(id);
    tick += f.wait + 1;
    if (f.next <= 0 || f.next >= 999) break;
    id = f.next;
  }
  if (!links || shots.length < 2) return null;
  const out = { shots };
  if (loop) {
    out.loopShots = shots.length - loop.shots;
    out.loopMp = mp - loop.mp;
    // From a shot to the same shot one repeat later.
    out.loopTicks = shots.at(-1).tick - shots[shots.length - 1 - out.loopShots].tick;
  }
  return out;
}

/** A projectile's damage at a distance: its full hit if it has no range. */
export function damageAt(move, distance) {
  if (!move.falloff) return move.damage;
  return move.falloff.find((b) => distance <= b.to)?.injury ?? 0;
}


/** The strongest projectile's range and damage bands, or none if any flies on. */
function projectileRange(projectiles) {
  const best = projectiles.length ? projectiles.reduce((a, b) => ((b.damage ?? 0) > (a.damage ?? 0) ? b : a)) : null;
  // T1: the strongest shot's phases by tick from its spawn, and the ticks it flies before its box is live.
  const timing = best?.phases ? { phases: best.phases.filter((p) => p.injury > 0), boxlessTicks: best.boxlessTicks ?? 0 }
    : best?.boxlessTicks != null ? { boxlessTicks: best.boxlessTicks } : {};
  if (!projectiles.length || projectiles.some((p) => !p.falloff)) return { range: null, falloff: null, ...timing };
  return { range: best.range, falloff: best.falloff, ...timing };
}

function flightOf(projectiles) {
  if (!projectiles.length) return {};
  const best = projectiles.reduce((a, b) => ((b.damage ?? 0) > (a.damage ?? 0) ? b : a));
  return best.homes ? { flightTicks: best.flightTicks ?? null } : { speed: best.speed ?? null };
}

const hitFall = (m, projectiles) => (m.injury != null ? m.fall
  : Math.max(0, ...projectiles.map((p) => p.fall ?? 0)));
const hitBdefend = (m, projectiles) => (m.injury != null ? m.bdefend
  : Math.max(0, ...projectiles.map((p) => p.bdefend ?? 0)));

/** Everything a move can spawn, keyed by object id. */
export function buildObjectIndex(parsedById) {
  const objects = new Map();
  for (const [id, { header, frames }] of parsedById) {
    let damage = 0;
    let moving = false;
    const hits = [];
    for (const f of frames.values()) {
      for (const it of damagingItr(f)) damage = Math.max(damage, it.injury);
      hits.push(...(f.itr ?? []).filter((it) => it.injury > 0));
      if (Math.abs(f.dvx) > 0) moving = true;
    }
    objects.set(id, {
      name: header.name ?? null,
      type: header.type ?? null,
      damage,
      /** A projectile is an object that carries itself across the screen. */
      travels: moving && damage > 0,
      heals: [...frames.values()].some((f) => (f.itr ?? []).some((it) => it.kind === 8)),
      /** Not serialized: the same facts from one starting frame. */
      at: (action) => (frames.has(action) ? fromAction(frames, action) : null),
      /** Not serialized: a hit started from this frame that `at` cannot see. */
      hiddenAt: (action) => hiddenHit(frames, action, damage),
      /** Not serialized: the hit of what a spawn from this frame lays as it goes. */
      laidAt: (action) => laidHit(frames, action, id),
      /** Not serialized: whether a spawn from this frame chases its target. */
      chasesAt: (action) => chases(frames, action),
      /** Not serialized: how a spawn from this frame fares against other balls (`clashOf`). */
      clashAt: (action) => clashOf(chainFrom(frames, action)),
      /** Not serialized: what a spawn from this frame does to an enemy already frozen (`frozenHitOf`). */
      frozenAt: (action) => frozenHitOf(frames, action, id),
      /** Not serialized: the ground a spawn from this frame covers (`placedOf`). */
      placedAt: (action, flipped) => placedOf(frames, action, flipped, id),
      /** Not serialized: ticks from a spawn at this frame to its first frame with a damaging hit box (A6), or null. */
      // A damaging box is kind 0, 15 (the whirlwind's pull) or 16 (ice) with injury; a spawn of its own kind (Freeze's
      // column mother lays columns) counts from the frame that spawns it.
      leadAt: (action) => {
        const lead = (from, depth) => {
          let t = 0, best = null;
          for (const f of chainFrom(frames, from)) {
            if ((f.itr ?? []).some((it) => [0, 15, 16].includes(it.kind ?? 0) && it.injury > 0)) return best == null ? t : Math.min(best, t);
            for (const o of f.opoint ?? []) {
              if (o.oid !== id || depth > 3) continue;
              const child = lead(o.action, depth + 1);
              if (child != null && (best == null || t + child < best)) best = t + child;
            }
            if (best != null && best <= t) return best;
            t += (f.wait ?? 0) + 1;
          }
          return best;
        };
        return lead(action, 0);
      },
      /** Not serialized: the force field a spawn from this frame leaves, or null. */
      shieldAt: (action) => {
        const box = chainFrom(frames, action).flatMap((f) => f.itr ?? []).find((it) => it.kind === 9 && it.injury > 0);
        if (!box) return null;
        const placed = placedOf(frames, action, false, id);
        return { damage: box.injury, fall: box.fall, bdefend: box.bdefend ?? 0, knocksDown: box.fall > 60, ticks: placed?.ticks ?? 0 };
      },
      element: elementOf(hits),
    });
  }
  return objects;
}
