
import { framesFor, profileFor } from '../lf2data/tables.mjs';
import { nextHit, nextSpawn, reachOfFrame, lifeTicks, BODY_HALF, carriedTicks, swingReach } from '../lf2data/frames.mjs';
import { Z_TOLERANCE, Y_TOLERANCE, doing, unhittable, airborne, groundFireUnder } from '../state/arena.mjs';
import { BOT, meleeReach, PRESS_EVERY } from '../state/bot.mjs';
import { steers } from '../lf2data/profile.mjs';
import { punchReturnReason } from '../state/enemykit.mjs';
import { swingSpan } from '../lf2data/swing.mjs';

// Kept by the owner after the clips of 12-25 ("we can keep it. That's okay"). The game lets a swing
// through a block when the attacker faces the same way as the blocker and the hit does not pull (engine-proofs G1).
// Blocking toward the enemy fails that way when it overlaps or has passed us and swings facing away from its own side
// of us; then the block must face against the attacker's facing. Null: toward the enemy is right, as before.
function blockFace(me, t, dvx) {
  const toward = (Number.isFinite(t.dx) ? t.dx : (t.x ?? 0) - (me.x ?? 0)) >= 0 ? 'right' : 'left';
  return t.facing === toward && (dvx ?? 0) >= 0 ? (toward === 'right' ? 'left' : 'right') : null;
}

export function incoming(arena, { within = 6 } = {}) {
  let worst = null;
  for (const t of arena.threats) {
    const weapon = (arena.items ?? []).find((item) => item.holder != null && item.holder === t.slot);
    if (arena.me) {
      const res = swingReach(arena.me, t, { weaponId: weapon?.id ?? null, horizon: within });
      if (!res.reachable) continue;
      if (!worst || res.hitTick < worst.ticks) {
        worst = {
          slot: t.slot,
          ticks: res.hitTick,
          reach: res.reach,
          gap: t.gap ?? Math.abs(t.dx ?? 0),
          bdefend: res.bdefend,
          face: blockFace(arena.me, t, res.dvx),
          ...(res.carried ? { carried: true } : {}),
        };
      }
      continue;
    }
    if (t.zGap > Z_TOLERANCE || t.dy > Y_TOLERANCE) continue;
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

// Our own force field stands between us and the shot, on its row, and is still up when the shot gets there: the field sends
// it back or ends it (engine-proofs F1, F2, W5), so there is nothing to block or step off (the owner, 12-26). A flame goes
// through a field (F4), and a chasing shot can come round it.
const FIELD = 200, FLAME = 211, FIELD_CLEAR = 30;
export function ownFieldStops(arena, shot) {
  if (!Number.isFinite(shot.dx) || !(shot.speed > 0) || shot.id === FLAME) return false;
  if (shot.energy && steers(shot.id, framesFor(shot.id), shot.frame)) return false;
  return (arena.ownEnergy ?? []).some((f) => {
    if (f.id !== FIELD || !framesFor(FIELD)?.[f.frame]?.itr?.some((i) => i.kind === 9)) return false;
    const between = Math.abs(shot.dx) - Math.abs(f.dx);
    if (Math.sign(f.dx) !== Math.sign(shot.dx) || Math.abs(f.dx) < FIELD_CLEAR || between <= 0) return false;
    const ticks = between / shot.speed;
    return Math.abs(shot.dz + (shot.vz ?? 0) * ticks - f.dz) < BOT.HIT_Z && (f.hp ?? 0) - 3 * ticks > 3;
  });
}

// When each hostile thing in the air reaches us, in ticks, nearest first: the tests of inboundWeapon without its
// distance cut, so a volley's later stars count too.
export function hostileArrivals(arena) {
  const out = [];
  for (const item of airborne(arena)) {
    if (!item.hostile || item.speed < 0 || diesShort(item) || ownFieldStops(arena, item)) continue;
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
    if (diesShort(item) || ownFieldStops(arena, item)) continue;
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
    if (diesShort(item) || ownFieldStops(arena, item)) continue;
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
    // The reflex foresees the shot from the caster's windup (the owner, 12-19: "remove any kind of artificial delay ...
    // That is how it was meant"), so a gust, ball, ice column, plain star or arrow is read off the windup frames and
    // not only once it exists.
    if (ownFieldStops(arena, { id: spawn.oid, frame: spawn.action, energy: true, dx: t.dx, dz: t.dz, speed: spawn.speed })) continue;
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

// A step is never one pixel: the key moves us WALK_Z a tick and carries on for a tick after it is let go. Toward a shot we
// already stand clear of, the step counts as at least that long (2026-12-23T00-57-24 tick 1485: one pixel down looked safe,
// the step went 4 and the fire ball hit).
const LEAST_STEP = 2 * WALK_Z;
function stepToClear(lines, dir, room, { late = 0, timed = true } = {}) {
  const sign = dir === 'up' ? 1 : -1;
  const walked = (d, l) => {
    const far = d > 0 && sign * l.laneDz < 0 ? Math.max(d, LEAST_STEP) : d;
    return timed ? Math.min(far, WALK_Z * Math.max(0, l.eta - late)) : far;
  };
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

// The reflex sees an enemy's shot from its first frame and foresees it from the caster's windup (the owner, 12-19:
// "remove any kind of artificial delay, even the one that we've I have asked about for the gust wind ... Remove
// everything that has to do with, artificial. Stuff remove it"; "Remove all of that. That is how it was meant").
// The 12-13, 12-14 and 12-17 rulings (a 6-tick window for the gust, then for every shot only a special spawns, then
// a 3-tick window for every shot a move spawns, and no foresight from the windup) are undone; the shots a move
// spawns (gusts, balls, ice columns, the plain star and arrow) are read as they appear, and the windup frames are
// read as the coming shot. There is no window and no flag.
export function createReflex({ maxBlockTicks = BOT.BLOCK_COMMIT_FRAMES,
                               restTicks = BOT.BLOCK_REST_FRAMES } = {}) {
  let blocked = 0;
  let rest = 0;
  let evade = null;
  const walls = { up: null, down: null };
  const room = (dir, z) => (walls[dir] == null ? Infinity : Math.abs(z - walls[dir]));
  return function reflex(arena, opts = {}) {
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
      return { action: 'defend', kind: 'block_swing', ...(threat.face ? { face: threat.face } : {}),
               reason: `hit from slot ${threat.slot} in ${threat.ticks} ticks`, threat };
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
