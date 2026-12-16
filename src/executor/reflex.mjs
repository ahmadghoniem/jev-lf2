
import { framesFor, profileFor, index } from '../lf2data/tables.mjs';
import { nextHit, nextSpawn, reachOfFrame, lifeTicks, BODY_HALF, carriedTicks } from '../lf2data/frames.mjs';
import { Z_TOLERANCE, Y_TOLERANCE, doing, unhittable, airborne, groundFireUnder } from '../state/arena.mjs';
import { BOT, meleeReach, PRESS_EVERY } from '../state/bot.mjs';
import { steers } from '../lf2data/profile.mjs';
import { punchReturnReason } from '../state/enemykit.mjs';
import { swingSpan } from '../lf2data/swing.mjs';

export function incoming(arena, { within = 6 } = {}) {
  let worst = null;
  for (const t of arena.threats) {
    if (t.zGap > Z_TOLERANCE || t.dy > Y_TOLERANCE) continue;
    const weapon = (arena.items ?? []).find((item) => item.holder != null && item.holder === t.slot);
    const hit = nextHit(framesFor(t.id), t.frame, t.waiting, within, weapon?.id);
    if (!hit) continue;
    const facesUs = (t.facing === 'right') === (t.dx < 0);
    const reach = facesUs ? Math.max(hit.reach, hit.sweep ?? 0) : hit.reach;
    if (t.gap > reach + BODY_HALF) continue;
    const contact = carriedTicks(framesFor(t.id), t);
    const carried = contact != null;
    const ticks = carried ? contact : hit.ticks;
    if (carried && ticks > within) continue;
    if (!worst || ticks < worst.ticks) {
      worst = { slot: t.slot, ticks, reach, gap: t.gap, bdefend: hit.bdefend, ...(carried ? { carried: true } : {}) };
    }
  }
  return worst;
}

// When each hostile thing in the air reaches us, in ticks, nearest first: the tests of inboundWeapon without its
// distance cut, so a volley's later stars count too.
export function hostileArrivals(arena) {
  const out = [];
  for (const item of airborne(arena)) {
    if (!item.hostile || item.speed < 0 || diesShort(item)) continue;
    const eta = arrivalTicks(item);
    if (!Number.isFinite(eta) || Math.abs(arrivalDz(item, eta)) > BOT.DODGE_Z) continue;
    out.push(eta);
  }
  return out.sort((x, y) => x - y);
}

export function inboundWeapon(arena) {
  for (const item of airborne(arena)) {
    if (!item.hostile) continue;
    if (item.speed < 0) continue;
    if (diesShort(item)) continue;
    const eta = arrivalTicks(item);
    if (item.range > BOT.DODGE_X && eta > 15) continue;
    if (Math.abs(arrivalDz(item, eta)) > BOT.DODGE_Z) continue;
    return { ...item, eta };
  }
  return null;
}

const BALL_CLASS = { 3000: 'normal', 3005: 'breaker', 3006: 'piercing' };
const classAt = (id, frame) => BALL_CLASS[framesFor(id)?.[frame]?.state] ?? null;
const spawnClass = (id) => { const f = framesFor(id); const first = f && Object.keys(f).map(Number).sort((a, b) => a - b)[0]; return first == null ? null : classAt(id, first); };
export function stopsBall(move, ball, mp = 0) {
  if (!move || move.category !== 'special' || !ball?.energy || !ball.infront || !Number.isFinite(ball.eta)) return false;
  if (!move.allowedWhenShort && (move.mp ?? 0) > mp) return false;
  const cls = classAt(ball.id, ball.frame);
  if (!cls) return false;
  const spawn = (move.spawns ?? []).map(spawnClass).find(Boolean) ?? null;
  const beats = move.clash === 'all' || spawn === 'breaker'
    || (cls === 'normal' && (move.clash === 'shots' || spawn === 'piercing' || spawn === 'normal' || (move.kind === 'melee' && move.damage > 0)));
  if (!beats) return false;
  const keys = PRESS_EVERY * String(move.input ?? '').length;
  const out = move.kind === 'melee' ? (move.hitTicks ?? move.startupTicks) : move.startupTicks;
  return out != null && keys + out < ball.eta;
}

export const PUNCH_MARGIN = 1;
const REPLY_TICKS = 10;

function plainPunch(profile) {
  return (profile?.moves ?? []).find((m) => m.name === 'punch' && m.kind === 'melee' && m.category !== 'special') ?? null;
}

function punchSpan(id, move) {
  const frames = framesFor(id);
  if (!frames || move?.entry == null) return null;
  let tick = 0;
  let start = null;
  let end = null;
  let reach = 0;
  const seen = new Set();
  for (let f = move.entry, n = 0; n < 24 && frames[f] && !seen.has(f); n++) {
    seen.add(f);
    const frame = frames[f];
    const dur = (typeof frame.wait === 'number' ? frame.wait : 0) + 1;
    const boxes = (frame.itr ?? []).filter((it) => (it.kind === 0 || it.kind === 6)
      && it.effect !== 2 && it.effect !== 20 && (it.injury ?? 0) > 0);
    if (boxes.length) {
      if (start == null) start = tick;
      end = tick + dur;
      for (const it of boxes) reach = Math.max(reach, (it.x ?? 0) + (it.w ?? 0) - (frame.centerx ?? 0));
    } else if (start != null) break;
    tick += dur;
    const next = frame.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    f = next;
  }
  return start == null ? null : { hit: start, openTicks: end - start, reach };
}

function cheapestStopMp(profile, ball) {
  let best = null;
  for (const m of profile?.moves ?? []) {
    if (!stopsBall(m, ball, Infinity)) continue;
    const cost = m.mp ?? 0;
    if (best == null || cost < best) best = cost;
  }
  return best;
}

export function punchBack(arena, profile, { action = 'punch', delay = 0 } = {}) {
  const ball = inboundWeapon(arena);
  const none = { yield: false, tell: false, ball: ball?.energy ? ball : null, reason: 'no_ball' };
  if (action !== 'punch') return { yield: false, tell: false, ball: null, reason: 'not_punch' };
  if (!ball?.energy) return none;
  if (!ball.infront) return { ...none, reason: 'behind' };
  const at = (ball.dz ?? 0) + (ball.vz ?? 0) * (Number.isFinite(ball.eta) ? ball.eta : 0);
  if (Math.abs(at) > Z_TOLERANCE) return { ...none, reason: 'off_line' };
  const why = punchReturnReason(ball.id, ball.frame);
  if (why) return { ...none, reason: why };
  if (!Number.isFinite(ball.eta)) return { ...none, reason: 'too_early' };
  const move = plainPunch(profile);
  const span = (arena.held?.id != null ? swingSpan(arena.me?.id, arena.held.id) : null) ?? punchSpan(arena.me?.id, move);
  if (!span) return { ...none, reason: 'no_punch' };
  const hit = span.hit;
  const wait = Number.isFinite(delay) ? delay : REPLY_TICKS;
  const lead = ball.speed > 0 ? Math.max(0, span.reach - BODY_HALF) / ball.speed : 0;
  const earliest = wait + hit + PUNCH_MARGIN;
  const latest = wait + hit + span.openTicks + lead;
  const inTime = ball.eta >= earliest && ball.eta < latest;
  const broken = doing(arena.me) === 'broken_guard';
  const worn = !guardHolds(arena.me, ball);
  const stopMp = cheapestStopMp(profile, ball);
  const lowMp = stopMp == null || (arena.me.mp ?? 0) < stopMp;
  const opens = broken || worn || lowMp;
  const reason = ball.eta < earliest ? 'too_early' : !inTime ? 'too_late' : !opens ? 'guard_and_mp' : 'yield';
  return { yield: inTime && opens, tell: true, ball, reason, hit, openTicks: span.openTicks, lead, inTime, worn, broken, lowMp, stopMp, eta: ball.eta };
}

const contactCache = new Map();
function contactRange(id) {
  if (!contactCache.has(id)) {
    const hitting = Object.values(framesFor(id) ?? {}).filter((f) => reachOfFrame(f) > 0);
    const flying = hitting.filter((f) => f.dvx);
    const reach = Math.max(0, ...(flying.length ? flying : hitting).map(reachOfFrame));
    contactCache.set(id, reach > 0 ? reach + BODY_HALF : 0);
  }
  return contactCache.get(id);
}

function arrivalTicks(item) {
  const gap = Math.max(0, item.range - contactRange(item.id));
  if (gap === 0) return 0;
  return item.speed > 0 ? gap / item.speed : Infinity;
}

function diesShort(item) {
  if (!item.energy || !(item.speed > 0) || item.hp == null) return false;
  const life = lifeTicks(framesFor(item.id), item.frame, item.hp);
  return life != null && life * item.speed < item.range - contactRange(item.id);
}

export const LANE_CLEAR = 20;
const WALK_Z = 2.5;
const DODGE_MARGIN = 4;

const arrivalDz = (item, eta) => item.dz + (item.vz ?? 0) * (Number.isFinite(eta) ? eta : 0);
// How far off our line a flying object still hits: its widest hit box zwidth, else the engine default (BOT.HIT_Z, a
// hit needs |dz| < 16). A ball passing farther off is not blocked (owner 12-12: after each sidestep of Louis's gust
// the block reflex still blocked the gust passing 21-24 off; DODGE_Z 25 is the wider band for noticing a weapon).
const hitZCache = new Map();
function hitZOf(id) {
  if (!hitZCache.has(id)) {
    let most = 0;
    for (const f of Object.values(framesFor(id) ?? {})) {
      for (const i of f.itr ?? []) if (i.kind === 0) most = Math.max(most, i.zwidth ?? BOT.HIT_Z);
    }
    hitZCache.set(id, most || BOT.HIT_Z);
  }
  return hitZCache.get(id);
}

const THROW_RANGE = 450;
export const VOLLEY_BAND = 60;
const MAX_STEP = 100;
const VOLLEY_TICKS = 40;

export function laneLines(arena, band = LANE_CLEAR) {
  const { me } = arena;
  const lines = [];
  for (const item of airborne(arena)) {
    if (!item.hostile) continue;
    if (item.speed < 0) continue;
    if (diesShort(item)) continue;
    const eta = arrivalTicks(item);
    const at = arrivalDz(item, eta);
    if (Math.abs(at) >= band) continue;
    lines.push({ laneDz: at, eta, what: item.energy ? 'ball' : 'star', id: item.id, frame: item.frame,
                 slot: item.slot, homes: item.energy && steers(item.id, framesFor(item.id), item.frame) });
  }
  for (const t of arena.threats) {
    if (t.zGap >= band || t.gap > THROW_RANGE || t.yGap > Y_TOLERANCE) continue;
    const facingUs = t.facing === (me.x >= t.x ? 'right' : 'left');
    if (!facingUs) continue;
    const spawn = nextSpawn(framesFor(t.id), t.frame, t.waiting);
    if (!spawn) continue;
    // The reflex does not foresee a special's shot from the caster's windup either (youngShotFilter sets the flag): a
    // shot that does not exist yet is younger than the unseen window. Before this, the lane dodge reacted up to 9 ticks
    // before the shot spawned (Neon 12-14, conversation 05846e41: 151 such starts in the 90 saved games, 22 of them
    // gusts). Since 12-17 the same holds for the plain star and arrow a basic attack throws.
    if (arena.specialSpawnsUnseen && MOVE_SHOTS.has(spawn.oid)) continue;
    const flight = Math.max(0, t.gap - spawn.ahead - contactRange(spawn.oid)) / spawn.speed;
    lines.push({ laneDz: t.dz, eta: spawn.ticks + flight, what: 'throw', id: spawn.oid, frame: spawn.action,
                 slot: t.slot, homes: steers(spawn.oid, framesFor(spawn.oid), spawn.action) });
  }
  return lines;
}

export function laneDanger(arena) {
  let worst = null;
  for (const l of laneLines(arena)) if (!worst || l.eta < worst.eta) worst = l;
  return worst;
}

function wallRoom(arena, dir) {
  const sign = dir === 'up' ? -1 : 1;
  let most = Infinity;
  for (const w of arena.walls ?? []) {
    if (Math.abs(w.dx) > w.half + BODY_HALF || Math.sign(w.dz) !== sign) continue;
    most = Math.min(most, Math.max(0, Math.abs(w.dz) - w.zHalf));
  }
  return most;
}

function stepToClear(lines, dir, room, { late = 0, timed = true } = {}) {
  const sign = dir === 'up' ? 1 : -1;
  const walked = (d, l) => (timed ? Math.min(d, WALK_Z * Math.max(0, l.eta - late)) : d);
  for (let d = 0; d <= Math.min(room, MAX_STEP); d++) {
    if (lines.every((l) => Math.abs(l.laneDz + sign * walked(d, l)) >= LANE_CLEAR)) return d;
  }
  return Infinity;
}

const SAYS = { star: 'a star', ball: 'an energy ball', throw: 'a throw' };

export const GUARD_BREAK = 30;
const bdefendCache = new Map();
const UNBLOCKABLE = 60;
const unblockable = (weapon) => bdefendOf(weapon?.id, weapon?.frame) > UNBLOCKABLE;
const LAST_BLOCK_TICKS = 6;
function bdefendOf(id, frame = null) {
  const frames = framesFor(id) ?? {};
  const from = frame != null && frames[frame] ? frame : null;
  const key = `${id}:${from}`;
  if (!bdefendCache.has(key)) {
    const boxes = (f) => (f?.itr ?? []).filter((i) => i.kind === 0 || i.kind === 9);
    let most = 0, found = false;
    const take = (f) => { for (const i of boxes(f)) { found = true; most = Math.max(most, i.bdefend ?? 0); } };
    if (from == null) for (const f of Object.values(frames)) take(f);
    else for (let k = from, seen = new Set(); frames[k] && !seen.has(k); k = Math.abs(frames[k].next)) {
      seen.add(k);
      take(frames[k]);
    }
    bdefendCache.set(key, found ? most : 16);
  }
  return bdefendCache.get(key);
}

function guardHolds(me, weapon) {
  const eta = Number.isFinite(weapon?.eta) ? Math.floor(weapon.eta) : 0;
  return Math.max(0, (me.guard ?? 0) - eta) + bdefendOf(weapon?.id, weapon?.frame) <= GUARD_BREAK;
}

const BLOCKS_FROM = new Set(['neutral', 'walking', 'blocking']);
const ROLLS_FROM = new Set(['running', 'landing']);

function defendWorks(me) {
  const mine = doing(me);
  if (BLOCKS_FROM.has(mine) || ROLLS_FROM.has(mine)) return true;
  return framesFor(me.id)?.[me.frame]?.transitions?.d != null;
}

function swingBlockWorks(me, threat) {
  const mine = doing(me);
  if (ROLLS_FROM.has(mine)) return true;
  if (!defendWorks(me)) return false;
  const bdefend = threat.bdefend ?? 0;
  return bdefend <= UNBLOCKABLE;
}

// Reaction delay for an enemy's shot (the owner, 12-13: reacting on the gust's first frame "feels like cheating and it
// happens way too early"; 12-14: "I'm sure about the short 6 ticks window"; 12-17, on giving Rudolf's plain star and
// Henry's plain arrow the same delay: "agreed yet try and make the about 6 ticks even lower like 3 ticks or 0.1 sec so
// match it for all"). The reflex does not see a foe shot until it is SHOT_UNSEEN_TICKS old (about 0.1 s); the model's
// asks see it from its first frame, as before, so an answer the model gives in those ticks is its own decision.
// In step 160's 40 games and 5 of the fair test's, 32 of the 328 plain stars and arrows that reached us (10%) did so
// within 3 ticks of first being seen, against 174 (53%) within 6; for special-only shots 40 of 130 (31%) against 55 (42%).
// Age is counted along the gust's frames from where it spawns: Henry's frame 0 (wait 4, 5 ticks) then 1, Louis's
// frames 50-52 (2 ticks each) then 53 (henry_wind-r.txt). Louis's gust loops on to frame 1 after 53, so the frame
// a gust spawned on is remembered per slot and its age is counted along that chain only; a gust this reflex did not
// see spawn is treated as old, and without the game's `waiting` count the age is the number of reflex calls since.
export const SHOT_UNSEEN_TICKS = 3;
// The window covers every object a fighter's move spawns, from the move data: balls, gusts, arrows, stars, ice columns,
// flames (the owner, 12-14, on Neon's audit: "the same 6-tick delay for all special projectiles" - "agreed"; 12-17:
// Rudolf's plain star and Henry's plain arrow too, "match it for all"). Thrown weapons are not a move's spawn and are
// seen at once.
export const MOVE_SHOTS = (() => {
  const shots = new Set();
  for (const r of index) {
    for (const m of profileFor(r.character)?.moves ?? []) for (const id of m.spawns ?? []) shots.add(id);
  }
  return shots;
})();
export function gustAge(item, spawn = item?.frame >= 50 ? 50 : 0) {
  if (item?.name !== 'henry_wind') return Infinity;
  const frames = framesFor(index.find((r) => r.file === 'henry_wind')?.id) ?? {};
  let age = 0;
  for (let f = spawn, hops = 0; frames[f] && hops < 8; hops++) {
    if (f === item.frame) return age + (Number.isFinite(item.waiting) ? item.waiting : 0);
    age += (frames[f].wait ?? 0) + 1;
    f = frames[f].next;
  }
  return Infinity;
}
// A gust's age comes from its frame chain (above); any other shot's age is the number of reflex calls
// (one a tick) since this slot first held it. A shot already there on the reflex's first call is old: its age is
// unknown, and in a game the reflex starts before any shot exists, so only the one-board graders call it that way
// (training/paid-cancel.mjs, training/build-probes.mjs). Before 12-17 they saw every special's shot as new and found
// no block against any ball (training/scripts/check-paid-cancel.mjs 4c had failed since 19a51c9).
function youngShotFilter() {
  const spawnOf = new Map();
  const firstSeen = new Map();
  let calls = 0;
  return (arena) => {
    calls++;
    const all = [...(arena.energy ?? []), ...(arena.flying ?? [])];
    const gusts = all.filter((i) => i.name === 'henry_wind');
    for (const slot of [...spawnOf.keys()]) if (!gusts.some((g) => g.slot === slot)) spawnOf.delete(slot);
    for (const g of gusts) {
      if (spawnOf.has(g.slot)) continue;
      if (g.frame === 0) spawnOf.set(g.slot, { spawn: 0, at: calls });
      else if (g.frame >= 50 && g.frame <= 52) spawnOf.set(g.slot, { spawn: 50, at: calls });
    }
    // A burning patch on the ground is not a shot: the fire step keeps reacting to it at once (Neon 05846e41, "leave
    // alone": it only ever fired on patches 53-69 ticks old).
    const isShot = (i) => MOVE_SHOTS.has(i.id) && i.hostile !== false && framesFor(i.id)?.[i.frame]?.name !== 'ground_fire';
    const shots = all.filter((i) => i.name !== 'henry_wind' && isShot(i));
    const key = (i) => `${i.slot}:${i.id}`;
    const live = new Set(shots.map(key));
    for (const k of [...firstSeen.keys()]) if (!live.has(k)) firstSeen.delete(k);
    for (const s of shots) if (!firstSeen.has(key(s))) firstSeen.set(key(s), calls === 1 ? -Infinity : calls);
    const young = (i) => {
      if (i.name === 'henry_wind') {
        const s = spawnOf.get(i.slot);
        if (!s) return false;
        const age = Number.isFinite(i.waiting) ? gustAge(i, s.spawn) : calls - s.at;
        return age < SHOT_UNSEEN_TICKS;
      }
      const at = isShot(i) ? firstSeen.get(key(i)) : null;
      return at != null && calls - at < SHOT_UNSEEN_TICKS;
    };
    if (!all.some(young)) return { ...arena, specialSpawnsUnseen: true };
    return { ...arena, specialSpawnsUnseen: true, energy: (arena.energy ?? []).filter((i) => !young(i)),
             flying: (arena.flying ?? []).filter((i) => !young(i)) };
  };
}

export function createReflex({ maxBlockTicks = BOT.BLOCK_COMMIT_FRAMES,
                               restTicks = BOT.BLOCK_REST_FRAMES } = {}) {
  let blocked = 0;
  let rest = 0;
  let evade = null;
  const walls = { up: null, down: null };
  const room = (dir, z) => (walls[dir] == null ? Infinity : Math.abs(z - walls[dir]));
  const withoutYoungShots = youngShotFilter();
  return function reflex(seen, opts = {}) {
    const arena = withoutYoungShots(seen);
    if (arena.stageDepth) {
      walls.up ??= arena.stageDepth.top;
      walls.down ??= arena.stageDepth.bottom;
    }
    const fire = groundFireUnder(arena);
    if (fire && ['neutral', 'walking', 'running'].includes(doing(arena.me))) {
      const z = arena.me.z;
      const roomOf = (d) => Math.min(room(d, z), wallRoom(arena, d));
      const lean = z < fire.z ? 'up' : z > fire.z ? 'down' : (roomOf('up') >= roomOf('down') ? 'up' : 'down');
      const dir = roomOf(lean) >= FIRE_STEP ? lean : (lean === 'up' ? 'down' : 'up');
      return { action: dir === 'up' ? 'dodge_up' : 'dodge_down', kind: 'fire_step', slot: fire.slot,
               reason: `standing in the enemy's ground fire, ${Math.round(Math.abs(fire.x - arena.me.x))} off — step ${dir} out of it` };
    }
    const lane = laneDanger(arena);
    const mine = doing(arena.me);
    const canMove = ['neutral', 'walking', 'running'].includes(mine);
    let laneWait = false;
    const volley = lane && canMove && !lane.homes ? laneLines(arena, VOLLEY_BAND)
      .filter((l) => !l.homes && l.eta <= Math.max(VOLLEY_TICKS, lane.eta)) : [];
    if (volley.length) {
      const z = arena.me.z;
      const roomOf = (d) => Math.min(room(d, z), wallRoom(arena, d));
      const stepFor = (d, how) => stepToClear(volley, d, roomOf(d), how);
      const up = stepFor('up');
      const down = stepFor('down');
      const kept = evade && Number.isFinite(evade.dir === 'up' ? up : down) ? evade.dir : null;
      const dir = kept ?? (up < down ? 'up' : down < up ? 'down'
        : (roomOf('up') >= roomOf('down') ? 'up' : 'down'));
      if (!evade && Number.isFinite(stepFor(dir, { late: DODGE_MARGIN }))) laneWait = true;
      else if (Number.isFinite(dir === 'up' ? up : down)) {
        if (evade?.dir === dir) {
          evade.still = Math.abs(z - evade.z) < 0.5 ? evade.still + 1 : 0;
          evade.z = z;
          if (evade.still >= 3) { if (!Number.isFinite(wallRoom(arena, dir))) walls[dir] = z; evade = null; }
        } else evade = { dir, z, still: 0 };
        return { action: dir === 'up' ? 'dodge_up' : 'dodge_down', thrown: true, eta: lane.eta, kind: 'lane_dodge',
                 slot: lane.slot,
                 reason: `${SAYS[lane.what]} on our line in ~${lane.eta.toFixed(0)} ticks — step ${dir} off it` };
      }
    } else if (!laneLines(arena, VOLLEY_BAND).length) evade = null;

    if (doing(arena.me) === 'broken_guard') { blocked = 0; return null; }

    const thrown = inboundWeapon(arena);
    if (thrown && !laneWait && !unblockable(thrown) && Number.isFinite(thrown.eta) && thrown.eta <= LAST_BLOCK_TICKS
        && Math.abs(arrivalDz(thrown, thrown.eta)) < hitZOf(thrown.id)) {
      if (!defendWorks(arena.me)) return null;
      if (ROLLS_FROM.has(doing(arena.me)) && rollEndsInReach(arena)) return null;
      const when = Number.isFinite(thrown.eta) ? `~${thrown.eta.toFixed(0)} ticks out` : 'closing';
      const face = thrown.side ?? (thrown.infront !== false ? arena.me.facing : arena.me.facing === 'left' ? 'right' : 'left');
      return { action: 'defend', thrown: true, threat: null, slot: thrown.slot, eta: thrown.eta, kind: 'block_thrown',
               face,
               reason: `${thrown.energy ? 'an energy ball' : 'a thrown weapon'} ${Math.round(thrown.range)} away, ${when} — block it` };
    }

    const threat = incoming(arena, opts);
    if (threat) {
      if (!swingBlockWorks(arena.me, threat)) return null;
      if (rest > 0) { rest--; return null; }
      if (blocked >= maxBlockTicks) { blocked = 0; rest = restTicks; return null; }
      blocked++;
      return { action: 'defend', kind: 'block_swing', reason: `hit from slot ${threat.slot} in ${threat.ticks} ticks`, threat };
    }
    blocked = 0;
    if (rest > 0) rest--;
    return null;
  };
}

const FIRE_STEP = Z_TOLERANCE + 4;

const STUNNED = new Set([11, 16]);
const stunned = (t) => STUNNED.has(framesFor(t.id)?.[t.frame]?.state);

const FALLING = new Set([12]);
export const STANDING = new Set([0, 1]);
export const canShoot = (profile, mp) => profile?.basicAttack?.kind === 'ranged'
  || (profile?.cheapestRangedMp != null && (mp ?? 0) >= profile.cheapestRangedMp);
export const upperHand = (t) => !!t && (stunned(t) || !!t.helpless
  || FALLING.has(framesFor(t.id)?.[t.frame]?.state));

function rollEndsInReach(arena) {
  const t = arena.threats[0];
  if (!t || unhittable(t)) return false;
  const toward = (t.x >= arena.me.x) === (arena.me.facing === 'right');
  if (!toward) return false;
  const reach = meleeReach(profileFor(t.name)) + ROLL_SLACK;
  return Math.abs(t.gap - LAND_ROLL_X) <= reach;
}
const LAND_ROLL_X = 190;
const ROLL_SLACK = 40;
