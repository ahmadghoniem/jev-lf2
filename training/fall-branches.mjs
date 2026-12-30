// The two answers of a fall, replayed from the frames: flip up, or fall and lie. Used by build-flips-falls.mjs.
import { contacts, flight, foeObjects, foeStrikes, sampleOf, spawnOf } from './engine-targets.mjs';
import { framesFor, headerFor, index } from '../src/lf2data/tables.mjs';
import { FLIP_LANDING, ticksToFlip } from '../src/state/options.mjs';
const GRAVITY = 1.7; // the game's own, as in landsIn (src/state/options.mjs)

const HORIZON = 45;
const SLACK = 2; // a flown shot can be a tick or two off: one that passes the falling body this closely may hit it
const PRESS_SPREAD = 3; // the taps come every 3 ticks, so the flip starts 1 to 3 ticks after it opens
const fallFrame = (vy, back) => (vy < -8 ? 0 : vy < 1 ? 1 : vy < 8 ? 2 : 3) + (back ? 186 : 180); // px.js @863187

// Where his body is, tick by tick, when the flip starts at `start` (null: he never flips). The flip sets the speeds
// (rowing_height, rowing_distance; px.js @874206) and lands in frame 215; a fall lands in frames without a body.
function course(me, vx, width, start) {
  const frames = framesFor(me.id), header = headerFor(me.name), out = [];
  const facing = me.facing === 'right' ? 1 : -1, back = me.frame >= 186;
  let x = me.x, y = me.y, vy = me.vy, speed = vx;
  for (let tick = 1; tick <= HORIZON; tick++) {
    const flips = start != null && tick >= start;
    if (tick === start) { vy = Math.min(vy, header.rowing_height); speed = Math.sign(vx || facing) * header.rowing_distance; }
    x = Math.max(0, Math.min(width, x + speed)); y += vy; vy += GRAVITY;
    if (y >= 0) {
      // Only the crouch's first tick: from the next one a roll takes him through the shot (7 of 18 saved flips whose arrow came then).
      if (flips) out.push({ tick, crouch: true, sample: sampleOf({ ...me, x, y: 0 }, frames[FLIP_LANDING]) });
      return { touch: tick, bodies: out };
    }
    if (!flips) out.push({ tick, sample: sampleOf({ ...me, x, y }, frames[fallFrame(vy, back)]) });
  }
  return null;
}

// The shots the enemy's move under way still lets go (an arrow on the string), flown from the frame that lets it go.
function comingShots(arena) {
  const [foe] = arena.threats, frames = framesFor(foe.id), dir = foe.facing === 'right' ? 1 : -1, out = [];
  let at = foe.frame, waited = foe.waiting ?? 0;
  for (let tick = 0; tick <= HORIZON && frames?.[at]?.state === 3; tick++) {
    const frame = frames[at];
    if (waited === 0 || tick === 0) for (const op of frame.opoint ?? []) {
      // It is there on the frame's first tick (2026-12-12T00-50-58: Henry's frame 64 and the arrow both at 1111).
      if (tick > 0 && op.kind === 1) out.push(...flight(spawnOf({ ...foe, dir, frame }, op), tick, 0, arena.stageWidth));
    }
    if (++waited > frame.wait) { at = frame.next; waited = 0; }
  }
  return out;
}

// What the enemy already has under way at the question (his swing, a shot in the air, a shot he is letting go) does to
// each answer. `flipHit`: it touches the landing crouch whichever tick the flip starts (`someHit`: for some start).
// `downHit`: it can hit the falling body, which only a hit with a fall value over 40 does (px.js @895685); lying he has
// no body.
export function fallBranches(arena, vx) {
  const { me } = arena, opens = ticksToFlip(me);
  if (opens == null || ![me.x, me.y, me.vy, vx].every(Number.isFinite)) return null;
  const width = arena.stageWidth ?? 1500;
  const attacks = [...foeStrikes(arena).map((s) => ({ ...s.sample, by: 'swing' })),
    ...foeObjects(arena).flatMap((o) => o.samples.map((s) => ({ ...s, by: 'shot' }))),
    ...comingShots(arena).map((s) => ({ ...s, by: 'shot being fired' }))];
  const meets = (bodies, slack, minFall) => {
    for (const { tick, sample } of bodies) for (const attack of attacks) {
      if (Math.abs(attack.tick - tick) > slack) continue;
      const box = sample && contacts(attack, sample).find((b) => b.kind === 0 && (b.fall || 20) > minFall);
      if (box) return { tick, by: attack.by, id: attack.id, frame: attack.frame.id, injury: box.injury, fall: box.fall || 20 };
    }
    return null;
  };
  const press = arena.answerTicks ?? 4, first = Math.max(opens, press) + 1;
  const flips = Array.from({ length: PRESS_SPREAD }, (_, k) => course(me, vx, width, first + k));
  const down = course(me, vx, width, null);
  if (!down || flips.some((c) => !c || !c.bodies.some((b) => b.crouch))) return null;
  const hits = flips.map((c) => meets(c.bodies.filter((b) => b.crouch), 0, 0));
  return { flipHit: hits.every(Boolean) ? hits[0] : null, someHit: hits.find(Boolean) ?? null, lands: flips.map((c) => c.touch),
    downHit: meets(down.bodies, SLACK, 40) };
}

const idOf = new Map(index.map((r) => [r.file.replace(/.*[/]/, '').replace(/-r[.]txt$|[.]txt$/, '').toLowerCase(), r.id]));
const strikes = (frame) => (frame?.itr ?? []).some((b) => b.injury > 0 || b.kind === 10 || b.kind === 11);

// The flip he really made at row `start` of the tick log, if the first hit after it struck him as he landed: his last
// logged frame was a flip frame or the landing crouch. `down`: had he not flipped, the same fall was on the floor by
// then (no body for the next 30 ticks and more), and nothing the enemy did on the way, in the recorded frames and shots,
// could have hit the falling body. Returns { ok, reason } or the receipt.
export function savedFlipHit(rows, start, arena) {
  const no = (reason) => ({ ok: false, reason });
  const { me } = arena, frames = framesFor(me.id), foeId = arena.threats[0].id, foeFrames = framesFor(foeId);
  const down = course(me, rows[start + 2].me.x - rows[start + 1].me.x, arena.stageWidth ?? 1500, null);
  if (ticksToFlip(me) == null || !down) return no('fall_unknown');
  let flipped = null, y = me.y, hit = null;
  const attacks = [];
  for (let k = start + 1; k < rows.length && k <= start + HORIZON; k++) {
    const prev = rows[k - 1], row = rows[k], tick = k - start, foe = row.threats?.[0];
    if (row.tick !== prev.tick + 1 || row.threats?.length !== 1) return no('discontinuous_log');
    y = Math.min(0, y + (prev.me.vy ?? 0)); // older logs have no height, only the speed
    if (row.me.hp < prev.me.hp) {
      if (flipped == null || !(prev.me.doing === 'flipping' || prev.me.frame === FLIP_LANDING)) return no('first_hit_not_at_the_landing');
      const by = (row.hits ?? []).filter((h) => h.victim === (me.slot ?? 0) && h.hp > 0).map(({ hitter, id, frame, hp }) => ({ hitter, id, frame, hp }));
      hit = { tick, lost: prev.me.hp - row.me.hp, by };
      break;
    }
    if (row.me.doing === 'flipping') flipped ??= tick;
    else if (flipped != null && row.me.frame !== FLIP_LANDING) return no('landed_unhurt');
    const at = { x: row.me.x + foe.dx, y: y + (foe.dy ?? 0), z: row.me.z + foe.dz };
    attacks.push({ tick, sample: sampleOf({ id: foeId, ...at, facing: foe.facing }, foeFrames?.[foe.frame]) });
    for (const o of [...(row.energy ?? []), ...(row.items ?? []).filter((i) => i.inFlight)]) {
      if (o.side === 'ours') continue;
      const id = idOf.get(o.name);
      // The log has no frame or facing for a shot: every frame of it that hurts, both ways round.
      for (const frame of Object.values(framesFor(id) ?? {}).filter(strikes)) for (const facing of ['left', 'right']) {
        attacks.push({ tick, sample: sampleOf({ id, x: row.me.x + o.dx, y: y + (o.dy ?? 0), z: row.me.z + o.dz, facing }, frame) });
      }
    }
  }
  if (!hit) return no('never_hurt');
  if (hit.tick <= down.touch) return no('still_falling_then');
  const met = down.bodies.some(({ tick, sample }) => sample && attacks.some((a) => a.sample && Math.abs(a.tick - tick) <= 1
    && contacts(a.sample, sample).some((b) => b.kind !== 0 || (b.fall || 20) > 40)));
  if (met) return no('lying_down_is_hit_too');
  return { ok: true, flipped, hit, down: down.touch };
}
