/**
 * Frame-level questions the executor asks many times a second.
 *
 * `Ts` gives the frame a fighter is in and `waiting` how many ticks it has been
 * there, so "is a hitbox live" and "how long until one is" are table lookups,
 * not predictions. That is what lets the reflex layer answer inside one tick
 * while the Drex call is still in flight.
 */

import { framesFor, headerFor, weapons } from './tables.mjs';

/**
 * itr kinds that actually hurt someone. `kind 0` is an ordinary attack and
 * `kind 6` a super punch; `kind 2` is the pick-up box and `kind 5` marks a
 * weapon's in-hand strength, whose `injury 789` is a placeholder the engine
 * replaces from the weapon's `<wsl>` table. Counting those as damage reads an
 * arrow as an 789-point attack.
 */
const HURTS = new Set([0, 6]);

/**
 * A hit connects slightly outside the box `reachOfFrame` measures, so every
 * reach comparison — the reflexes' whiff check, the executor's rush range, the
 * option hints and the offline whiff analysis — allows this much. One number,
 * because a policy that commits to a swing must agree with the analysis that
 * calls it a whiff.
 */
export const REACH_SLACK = 25;

/**
 * The furthest x gap a melee move lands from, as the keys go in: measured in
 * the game where it was (`hitGap`, scripts/hit-gap.mjs against Henry held
 * standing, the narrowest body of the ten), else the reach plus the slack.
 * The slack alone said "already inside its reach" for Woody's super punch to
 * 92, and it lands to 75 (2026-11-11).
 */
export const reachGap = (move) => move?.hitGap ?? (move?.reach ?? 0) + REACH_SLACK;

/**
 * Ticks from a dash's Jump to its Attack press that the dash band is measured
 * at. The charge stance presses when the hit would land, which from inside the
 * band is on or before this tick.
 */
const DASH_PRESS_TICKS = 5;
/** Ticks of the crouch before a dash leaves the ground, covered at running speed. */
const DASH_CROUCH_TICKS = 2;

/**
 * The gaps a dash attack hits from, per fighter, from its data file: the
 * crouch at running_speed, then dash_distance a tick until the Attack's hit
 * frame, and the swing's reach past that. Nearer, the dash flies past the
 * enemy; further, it comes down short. Across the recorded dash jumps, 46 of
 * 146 inside this band hit (32%), 4 of 73 below it (5%) and 29 of 158 above
 * it (18%) (scratch/dash-band-check.mjs, 2026-09-29). Dennis: 147-231.
 * Null for a fighter without a dash attack or a data file.
 */
export function dashBand(profile) {
  const header = headerFor(profile?.name);
  const move = profile?.moves?.find((m) => m.name === 'dash_attack');
  if (!header || !move) return null;
  const near = DASH_CROUCH_TICKS * header.running_speed
    + header.dash_distance * (DASH_PRESS_TICKS + (move.startupTicks ?? 0));
  return { near, far: near + (move.reach ?? 0) + REACH_SLACK };
}

/**
 * The hitboxes that hurt a fighter. A kind-0 box with effect 4 never does:
 * px.js skips it against any type-0 object (the hit loop in ZLbB), so it only
 * strikes weapons and balls. Davis's many_punch and Dennis's many_foot
 * alternate such 45/fall-70 boxes with their real 25/27 hits, and Dennis's
 * measured 87 HP in 3.3 drops over 8 casts that hit (2026-10-02).
 */
export const damagingItr = (frame) =>
  (frame?.itr ?? []).filter((it) => HURTS.has(it.kind) && it.injury > 0 && !(it.kind === 0 && it.effect === 4));

/** Half a fighter's body box (Dennis's is 43 wide, Henry's 43, Freeze's 41). */
export const BODY_HALF = 20;
/** The HP a cast object starts with (px.js). */
export const OBJECT_HP = 500;

/**
 * Ticks a flying object has left before its own HP runs out and it turns into
 * a harmless frame. px.js takes the frame's `hit_a` off a type-3 object's HP
 * every tick and moves it to `hit_d` at 0: Deep's ball drains 50 a tick from
 * 500, flies 10 ticks at 15 and ends on frame 40, which has no hitbox. Null for
 * a frame that does not drain, and for one whose `hit_d` frame still hits: the
 * chasers (Dennis's, Bat's, Jan's, Firzen's, Julian's) turn into a hitting
 * frame there and fly on. `frames` is a Map or an object keyed by frame id.
 */
export function lifeTicks(frames, frameId, hp = OBJECT_HP) {
  const get = (id) => (frames instanceof Map ? frames.get(id) : frames?.[id]);
  const frame = get(frameId);
  const drain = frame?.transitions?.a;
  const endId = frame?.transitions?.d;
  if (!(drain > 0) || endId == null) return null;
  if (damagingItr(get(endId)).length) return null;
  return Math.max(0, Math.ceil(hp / drain));
}

/**
 * How far a frame's hit reaches past the fighter's own body, in game units.
 * Measured from where the fighter stands in the frame, its centerx, which
 * the build fills from the file's default_centerx where the frame gives
 * none.
 */
export function reachOfFrame(frame) {
  const hits = damagingItr(frame);
  if (hits.length === 0) return 0;
  return Math.max(...hits.map((it) => it.x + it.w - frame.centerx));
}

/**
 * A swing with a weapon in hand. The fighter's frame has no hitbox of its own,
 * only a wpoint whose `attacking` tells the engine to strike with the weapon's
 * box, so the swing read as recovering: Freeze's hoe (frames 20-23) and
 * Firen's swing (20-29) were punished into, 4 of 4 hit us for 162 HP
 * (2026-10-19T16-12-22 tick 333; Firen earlier). The weapon's tip is
 * measured from its grip in the frame it is drawn in (`weaponact`), the
 * longest over every weapon file, since the frames do not say which is held;
 * the guard cost is the highest of the weapons' strength entries for that swing.
 * The reach is the longest over the swing's striking frames: a jump swing
 * starts with the weapon over the head (Davis's frame 31 reaches 3) and comes
 * down in front (frame 32, 88).
 */
const tipCache = new Map();
function weaponTip(act) {
  if (!tipCache.has(act)) {
    let tip = 0;
    for (const w of Object.values(weapons)) {
      const f = framesFor(w.id)?.[act];
      const grip = f?.wpoint?.[0]?.x ?? f?.centerx ?? 0;
      for (const it of f?.itr ?? []) if (it.kind === 5) tip = Math.max(tip, it.x + it.w - grip);
    }
    tipCache.set(act, tip);
  }
  return tipCache.get(act);
}
function weaponSwing(frame) {
  const wp = (frame?.wpoint ?? []).find((w) => w.attacking > 0);
  if (!wp) return null;
  const centre = frame.centerx;
  const guard = Object.values(weapons).flatMap((w) => Object.values(w.attacks ?? {}))
    .filter((a) => a.entry === wp.attacking).map((a) => a.bdefend ?? 0);
  return { reach: Math.max(0, wp.x - centre + weaponTip(wp.weaponact)), bdefend: Math.max(0, ...guard) };
}

/**
 * The next damaging hitbox along this fighter's frame chain, or `null` if none
 * goes live inside the horizon. `ticks` is how long until it does — `0` means it
 * is live right now — and `reach` is how far *that* frame reaches.
 *
 * The reach has to come from the frame the hit lands on, not the frame the
 * fighter is in: a wind-up frame holds no itr at all, so its own reach is zero
 * and anyone comparing against it concludes the attack cannot possibly connect.
 * That is exactly the mistake that made the reflexes ignore every wind-up.
 *
 * Follows the frame chain through `next`, which is where the engine goes when
 * the current frame's `wait` runs out.
 *
 * `bdefend` is what the hit adds to a blocking defender's guard meter.
 *
 * `sweep` is how far ahead of where the fighter stands now the move's hits
 * reach once its forward push is counted (`dvx` each tick, to the last hit
 * of the chain): Woody's rushing kick hits 43 ahead from its frames but moves
 * 8 a tick for 16 ticks, about 170 in all.
 */
export function nextHit(frames, frameId, waiting = 0, horizon = 12) {
  if (!frames) return null;
  let id = frameId;
  let elapsed = -waiting;
  let travel = 0;
  for (let hop = 0; hop < 6; hop++) {
    const frame = frames[id];
    if (!frame) return null;
    const hits = damagingItr(frame);
    if (hits.length > 0) {
      const reach = reachOfFrame(frame);
      return { ticks: Math.max(0, elapsed), reach, speed: Math.max(0, push(frame)),
               bdefend: Math.max(...hits.map((it) => it.bdefend)),
               sweep: sweepFrom(frames, id, travel, reach) };
    }
    travel += push(frame) * Math.max(0, frame.wait + 1 - (hop === 0 ? waiting : 0));
    const swing = weaponSwing(frame);
    if (swing) {
      let reach = swing.reach;
      for (let k = frame.next, n = 0; n < 6 && weaponSwing(frames[k]); k = frames[k].next, n++) {
        reach = Math.max(reach, weaponSwing(frames[k]).reach);
      }
      return { ticks: Math.max(0, elapsed), reach, bdefend: swing.bdefend };
    }
    elapsed += frame.wait + 1;
    if (elapsed > horizon) return null;
    const next = frame.next;
    if (next <= 0 || next === id) return null;
    id = next;
  }
  return null;
}

/**
 * A7 (housekeeping-1202.md): ticks until a hit box that is live now but still carried toward us (Firen's fire run, 10
 * a tick) reaches an enemy at `t.gap`, or null when it is not such a box: not live now, not moving, not facing us,
 * already within its reach plus slack, or its chain never carries it that far. One function for the reflex's warning
 * (`incoming`) and the state's `takes_effect_in`, which disagreed at gap 60 (sol's review, 12-02: 0 against 3).
 */
export function carriedTicks(frames, t, slack = REACH_SLACK) {
  const hit = frames && nextHit(frames, t.frame, t.waiting ?? 0, 0);
  if (!hit || hit.ticks !== 0 || !(hit.speed > 0)) return null;
  const facesUs = (t.facing === 'right') === (t.dx < 0);
  const gap = t.gap ?? 0;
  if (!facesUs || gap <= hit.reach + slack || (hit.sweep ?? 0) + slack < gap) return null;
  return Math.ceil((gap - hit.reach) / hit.speed);
}

/** A frame's forward push a tick; 550 and up is the engine's "stop" code, not a speed. */
const push = (frame) => (Math.abs(frame.dvx) < 500 ? frame.dvx : 0);

/** The farthest any hit along the chain from `id` reaches, with the push up to it. */
function sweepFrom(frames, id, travel, reach) {
  let sweep = travel + reach;
  for (let hop = 0, ticks = 0; hop < 16 && ticks < 40; hop++) {
    const frame = frames[id];
    if (!frame) break;
    if (damagingItr(frame).length > 0) sweep = Math.max(sweep, travel + reachOfFrame(frame));
    const step = frame.wait + 1;
    travel += push(frame) * step;
    ticks += step;
    const next = frame.next;
    if (next <= 0 || next >= 999 || next === id) break;
    id = next;
  }
  return sweep;
}

/**
 * Ticks until this fighter's current animation throws something (a frame with
 * an `opoint`), and how fast it flies, or `null`. Rudolf's stars are thrown
 * from his punch frames, which have no hitbox of their own, so `nextHit` never
 * sees them coming.
 */
/**
 * How fast a spawned object leaves when the opoint gives it no speed: an energy
 * ball's speed is its own first frame's `dvx` (Freeze's ball starts at 9, and
 * its opoint has none, so a cast read as nothing thrown). A chaser starts with
 * none and steers, so it has no straight line to step off and reads 0 here.
 */
function launchSpeed(oid, action) {
  const frames = framesFor(oid);
  let id = action;
  for (let hop = 0; hop < 3; hop++) {
    const f = frames?.[id];
    if (!f) return 0;
    if (Math.abs(f.dvx) > 0) return Math.abs(f.dvx);
    if (f.next <= 0 || f.next === id) return 0;
    id = f.next;
  }
  return 0;
}

export function nextSpawn(frames, frameId, waiting = 0, horizon = 10) {
  if (!frames) return null;
  let id = frameId;
  let elapsed = -waiting;
  for (let hop = 0; hop < 6; hop++) {
    const frame = frames[id];
    if (!frame) return null;
    for (const o of frame.opoint ?? []) {
      if (o.kind !== 1) continue;
      const speed = Math.abs(o.dvx) || launchSpeed(o.oid, o.action);
      if (speed > 0) return { ticks: Math.max(0, elapsed), speed, ahead: o.x, oid: o.oid, action: o.action };
    }
    elapsed += frame.wait + 1;
    if (elapsed > horizon) return null;
    const next = frame.next;
    if (next <= 0 || next === id) return null;
    id = next;
  }
  return null;
}

/**
 * Ticks an animation keeps the fighter until it ends (`next: 999`), from the
 * start of `frameId`. Henry's shot is 12: the arrow leaves at 8 and the bow
 * is lowered for 4 more, during which he can neither block nor step.
 */
export function animTicks(frames, frameId) {
  let id = frameId;
  let total = 0;
  for (let hop = 0; hop < 12; hop++) {
    const frame = frames?.[id];
    if (!frame) break;
    total += frame.wait + 1;
    const next = frame.next;
    if (next <= 0 || next === 999 || next === id) break;
    id = next;
  }
  return total;
}

/**
 * Ticks left until the animation this fighter is in hands back to standing
 * (`next: 999`), or Infinity when it has no fixed end: a fall lasts until the
 * fighter reaches the floor, and its frames carry `next: 0`. Dennis lying face
 * down is frame 230 (wait 30) and then the crouch 219, about 34 ticks.
 */
export function ticksToEnd(frames, frameId, waiting = 0) {
  let id = frameId;
  let left = -waiting;
  for (let hop = 0; hop < 12; hop++) {
    const frame = frames?.[id];
    if (!frame) return 0;
    left += frame.wait + 1;
    const next = frame.next;
    if (next === 999) return Math.max(0, left);
    if (next <= 0 || next === id) return Infinity;
    id = next;
  }
  return Infinity;
}

/**
 * Whether a Defend combo (`Uj`, `Fa`, `ja`) pressed on this frame starts its
 * move: the frame carries a transition for it, or the frame it plays into
 * next does and the game holds the combo till then (the blocked-hit frame 111
 * goes to 110: 292 presses there since 2026-10-02 started 96%). A `next` of
 * 999 is the standing pose, which a walk or a breath reaches by reading the
 * combo's Jump or Attack as a plain move first. On a frame that takes neither
 * the presses wait: Woody's teleport is on standing frame 0 only, and pressed
 * while walking or on standing frames 1-4 it became a jump (80% of 69 presses
 * while walking, scratch/combo-frames.mjs). Holding no keys ends a walk on
 * frame 0 the next tick; a breath reaches frame 0 in at most 23 ticks.
 */
export function takesCombo(frames, id, combo) {
  const takes = (n) => combo in (frames?.[n]?.transitions ?? {});
  const next = frames?.[id]?.next;
  return takes(id) || (typeof next === 'number' && next > 0 && next !== 999 && takes(next));
}

/**
 * The transform a hold by the neck can key: Rudolf's catching frame 121 takes
 * D J A to frame 235 (150 MP), and px.js switches him to the held fighter's
 * data at frame 239's throw (cpoint throwinjury -1), setting `Mu` to his own
 * id and `ts` to the victim's. Null for a fighter whose hold has none.
 */
export function holdTransform(frames) {
  for (const f of Object.values(frames ?? {})) {
    const to = f.name === 'catching' ? f.transitions?.ja : null;
    if (to != null && frames[Math.abs(to)]) return { frame: Math.abs(to), mp: frames[Math.abs(to)].mp ?? 0 };
  }
  return null;
}

/** Ticks until this fighter's next damaging hitbox goes live, or `null`. */
export const ticksToHit = (frames, frameId, waiting = 0, horizon = 12) =>
  nextHit(frames, frameId, waiting, horizon)?.ticks ?? null;

/**
 * The frames of a move that loops on its own while it costs MP (Firen's breath and burning run, Dennis's whirlwind
 * kick): every frame reachable from one with a negative MP and a Defend link. Their Defend and Jump links only end
 * the loop (the loop's `heldEnd` presses them), so they are no follow-up.
 */
const mpLoops = new WeakMap();
export function mpLoopFrames(frames) {
  if (!frames) return new Set();
  let set = mpLoops.get(frames);
  if (!set) {
    set = new Set();
    for (const [i, f] of Object.entries(frames)) {
      if (!(f?.mp < 0 && f.transitions?.d != null)) continue;
      const seen = [];
      for (let n = Number(i); frames[n] && !seen.includes(n) && seen.length < 30; n = Math.abs(frames[n].next ?? 0)) seen.push(n);
      seen.forEach((n) => set.add(n));
    }
    mpLoops.set(frames, set);
  }
  return set;
}

/**
 * Frame states whose key links are not follow-ups: standing, walking and running (the normal menu's specials) and
 * the block (the specials keyed from it). The rowing state is in since 2026-11-30 (the user, after the parked-links
 * page: "i want it in"): the roll's specials (Davis's singlong and jump hit, Woody's cleg, Deep's jump and dash
 * swords) and Rudolf's jump sword in the middle of a flip.
 */
const NOT_FOLLOW = new Set([0, 1, 2, 7]);
/**
 * The next follow-up window of the move under way (lf2-s7, the user 2026-11-30: "a key link"): the first frame, from
 * this one on along `next`, that takes a key starting something else (a ball chain's next round, many_punch into
 * singlong, a hold's specials). Only while that frame is up does the key do it. `startsIn` is the ticks until it is
 * up (0 if it is), `lasts` how long it stays; `links` the keys and the frames they lead to. Not past `horizon` ticks,
 * nor past the move's end. One rule from the frames for every fighter, so a new fighter's links need no code.
 *
 * Each link carries its own timing (council lf2-s9, issue #20): `{key, to, frame, endFrame, startsIn, lasts}`, from the
 * first frame that takes it, summed over the frames in a row that keep it. The walk goes on past the first frame with
 * links, so a link that opens later is not hidden behind an earlier one: Deep's 275 takes only Jump and 276 adds
 * Attack into jump_sword2; Dennis 88 → 89; Davis's jump hit behind his singlong across a frame with no links; Woody's
 * fly crash on 219. The window's own `frame`, `startsIn` and `lasts` are its earliest link's.
 */
export function nextWindow(frames, frameId, waiting = 0, horizon = 40) {
  const first = frames?.[frameId];
  if (!first || NOT_FOLLOW.has(first.state)) return null;
  const loop = mpLoopFrames(frames);
  // B3 (housekeeping-1202.md): each opening of a link is its own entry; a link that closes and opens again later in
  // the chain (a>30 on frames 10-11 and 13-14) was kept as its first opening only.
  const found = [];          // every opening, in order
  const open = new Map();    // `${key}>${to}` → its opening still running on the previous frame
  let id = frameId;
  let t = 0;
  let prev = new Set();      // the links the previous frame took, to extend a run
  const seen = new Set();
  for (let hop = 0; hop < 30 && t <= horizon; hop++) {
    const f = frames[id];
    if (!f || seen.has(id) || NOT_FOLLOW.has(f.state)) break;
    seen.add(id);
    const left = id === frameId ? Math.max(1, f.wait + 1 - waiting) : f.wait + 1;
    const here = new Set();
    for (const [key, raw] of Object.entries(f.transitions ?? {})) {
      const to = Math.abs(raw);
      if (raw === 999 || raw === 0 || !frames[to] || (loop.has(id) && (key === 'd' || key === 'j'))) continue;
      const k = `${key}>${to}`;
      here.add(k);
      const had = prev.has(k) ? open.get(k) : null;
      if (had) { if (had.endFrame !== id) { had.lasts += left; had.endFrame = id; } }
      else { const e = { key, to, frame: id, endFrame: id, startsIn: t, lasts: left }; found.push(e); open.set(k, e); }
    }
    prev = here;
    t += left;
    if (f.next === 999 || f.next <= 0 || Math.abs(f.next) === id) break;
    id = Math.abs(f.next);
  }
  if (!found.length) return null;
  const links = [...found].sort((a, b) => a.startsIn - b.startsIn);
  return { frame: links[0].frame, startsIn: links[0].startsIn, lasts: links[0].lasts, links };
}

/**
 * The follow-up name of each link (`then_` + this name): the frame it leads to, with the key added when two links
 * lead to frames of one name (Woody's jump: Up J and Down J both into `teleport`, lf2-s9), so neither hides the other.
 */
export function linkName(frames, link, links) {
  const base = baseLinkName(frames, link, links);
  // B3: a link that opens more than once in the window: each opening is named by the frame it opens on.
  const openings = links.filter((l) => l.key === link.key && l.to === link.to);
  return openings.length > 1 ? `${base}_from${link.frame}` : base;
}

function baseLinkName(frames, link, links) {
  const name = frames[link.to]?.name;
  const clash = links.some((l) => l !== link && l.to !== link.to && frames[l.to]?.name === name);
  return clash ? `${name}_${link.key}` : name;
}

/**
 * B3: the link a follow-up name means in the window read now. A name carrying `_fromN` is the opening that began on
 * frame N: read later from inside that opening (the window now starts on a later frame of it) it is the link whose
 * frames run on from N with the same key and target; once that opening has passed, nothing (not the next opening).
 */
export function findLink(frames, win, want) {
  if (!win) return null;
  const exact = win.links.find((l) => linkName(frames, l, win.links) === want);
  if (exact) return exact;
  const m = /^(.*)_from(\d+)$/.exec(want ?? '');
  if (!m) return null;
  const at = Number(m[2]);
  // The base name may have carried the key (`x_a`) only while another link to a frame of the same name was in the
  // window; it is matched with or without it (sol's review, 12-02: `x_a_from13` was lost on frame 14).
  const named = (l) => [frames[l.to]?.name, `${frames[l.to]?.name}_${l.key}`].includes(m[1]);
  return win.links.find((l) => named(l) && sameOpening(frames, at, l)) ?? null;
}

function sameOpening(frames, from, link) {
  for (let id = from, hop = 0; hop < 30 && frames[id]; hop++) {
    if (id === link.frame) return true;
    const f = frames[id];
    if (Math.abs(f.transitions?.[link.key] ?? 0) !== link.to) return false;
    id = Math.abs(f.next);
  }
  return false;
}

/**
 * Whether a frame moves along the lanes while Up or Down is held, and how fast: Firen's burning run (state 19) and
 * Deep's dash sword (state 301) at the fighter's `running_speedz` (px.js @867045), and an attack frame with its own
 * `dvz` (Dennis's whirlwind kick 284-287, Woody's fly crash 253). Henry's rowing (102-107, dvz 2) is the flip, which
 * the landing's own keys drive, so it is left out (lf2-s10, Seat C). Null if it doesn't steer.
 */
export function laneSpeed(f, header) {
  if (!f) return null;
  if (f.state === 19 || f.state === 301) return header?.running_speedz ?? null;
  return f.state === 3 && f.dvz && f.dvz !== 550 ? Math.abs(f.dvz) : null;
}

/** The window's links that open within `ticks`, as a window of their own (null if none). */
export function windowWithin(win, ticks) {
  const links = win?.links.filter((l) => l.startsIn <= ticks) ?? [];
  // `all` keeps every link, so a name (`linkName`) is the same here as in the executor, which sees the whole window.
  return links.length ? { ...win, links, all: win.links } : null;
}
