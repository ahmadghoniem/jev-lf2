
import { framesFor, headerFor, weapons } from './tables.mjs';
import { renameLink } from './move-names.mjs';

const HURTS = new Set([0, 6]);

// One physical number for every melee swing and lunge: the centre-to-centre gap at
// which it connects on a standing enemy (the owner's 12-08 D3 ruling). Measured
// hit gaps (hit-gaps.json) win; otherwise the hitbox extent plus the enemy's
// half-width (BODY_HALF). No extra slack anywhere: the executor, the menu and
// the graders all use this one basis.
export const contactReach = (move) => move?.hitGap ?? (move?.reach ?? 0) + BODY_HALF;

const DASH_PRESS_TICKS = 5;
const DASH_CROUCH_TICKS = 2;

export function dashBand(profile) {
  const header = headerFor(profile?.name);
  const move = profile?.moves?.find((m) => m.name === 'dash_attack');
  if (!header || !move) return null;
  const near = DASH_CROUCH_TICKS * header.running_speed
    + header.dash_distance * (DASH_PRESS_TICKS + (move.startupTicks ?? 0));
  return { near, far: near + contactReach(move) };
}

export const damagingItr = (frame) =>
  (frame?.itr ?? []).filter((it) => HURTS.has(it.kind) && it.injury > 0 && !(it.kind === 0 && it.effect === 4));

export const BODY_HALF = 20;
export const OBJECT_HP = 500;

export function lifeTicks(frames, frameId, hp = OBJECT_HP) {
  const get = (id) => (frames instanceof Map ? frames.get(id) : frames?.[id]);
  const frame = get(frameId);
  const drain = frame?.transitions?.a;
  const endId = frame?.transitions?.d;
  if (!(drain > 0) || endId == null) return null;
  if (damagingItr(get(endId)).length) return null;
  return Math.max(0, Math.ceil(hp / drain));
}

export function reachOfFrame(frame) {
  const hits = damagingItr(frame);
  if (hits.length === 0) return 0;
  return Math.max(...hits.map((it) => it.x + it.w - frame.centerx));
}

function weaponTip(id, act) {
  const f = framesFor(id)?.[act];
  const grip = f?.wpoint?.[0]?.x ?? f?.centerx ?? 0;
  const hits = (f?.itr ?? []).filter((it) => it.kind === 5);
  return hits.length ? Math.max(0, ...hits.map((it) => it.x + it.w - grip)) : null;
}
function weaponSwing(frame, weaponId) {
  const wp = (frame?.wpoint ?? []).find((w) => w.attacking > 0);
  if (!wp) return null;
  const centre = frame.centerx;
  const strength = Object.values(weapons[weaponId]?.attacks ?? {}).find((a) => a.entry === wp.attacking);
  const tip = weaponTip(weaponId, wp.weaponact);
  if (!strength || tip == null) return null;
  return { reach: Math.max(0, wp.x - centre + tip), bdefend: strength.bdefend ?? 0 };
}

export function nextHit(frames, frameId, waiting = 0, horizon = 12, weaponId = null) {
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
    const swing = weaponSwing(frame, weaponId);
    if (swing) {
      let reach = swing.reach;
      for (let k = frame.next, n = 0; n < 6 && weaponSwing(frames[k], weaponId); k = frames[k].next, n++) {
        reach = Math.max(reach, weaponSwing(frames[k], weaponId).reach);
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

export function carriedTicks(frames, t, slack = BODY_HALF) {
  const hit = frames && nextHit(frames, t.frame, t.waiting ?? 0, 0);
  if (!hit || hit.ticks !== 0 || !(hit.speed > 0)) return null;
  const facesUs = (t.facing === 'right') === (t.dx < 0);
  const gap = t.gap ?? 0;
  if (!facesUs || gap <= hit.reach + slack || (hit.sweep ?? 0) + slack < gap) return null;
  return Math.ceil((gap - hit.reach) / hit.speed);
}

const push = (frame) => (Math.abs(frame.dvx) < 500 ? frame.dvx : 0);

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

export function takesCombo(frames, id, combo) {
  const takes = (n) => combo in (frames?.[n]?.transitions ?? {});
  const next = frames?.[id]?.next;
  return takes(id) || (typeof next === 'number' && next > 0 && next !== 999 && takes(next));
}

export function holdTransform(frames) {
  for (const f of Object.values(frames ?? {})) {
    const to = f.name === 'catching' ? f.transitions?.ja : null;
    if (to != null && frames[Math.abs(to)]) return { frame: Math.abs(to), mp: frames[Math.abs(to)].mp ?? 0 };
  }
  return null;
}

export const ticksToHit = (frames, frameId, waiting = 0, horizon = 12, weaponId = null) =>
  nextHit(frames, frameId, waiting, horizon, weaponId)?.ticks ?? null;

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

const NOT_FOLLOW = new Set([0, 1, 2, 7]);
export function nextWindow(frames, frameId, waiting = 0, horizon = 40) {
  const first = frames?.[frameId];
  if (!first || NOT_FOLLOW.has(first.state)) return null;
  const found = [];
  const open = new Map();
  let id = frameId;
  let t = 0;
  let prev = new Set();
  const seen = new Set();
  for (let hop = 0; hop < 30 && t <= horizon; hop++) {
    const f = frames[id];
    if (!f || seen.has(id) || NOT_FOLLOW.has(f.state)) break;
    seen.add(id);
    const left = id === frameId ? Math.max(1, f.wait + 1 - waiting) : f.wait + 1;
    const here = new Set();
    const pick = sameTargetKeys(f.transitions, frames);
    for (const [key, raw] of Object.entries(f.transitions ?? {})) {
      const to = Math.abs(raw);
      if (raw === 999 || raw === 0 || !frames[to]) continue;
      if (pick.get(to) !== key) continue;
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

// Two keys from one frame into the same move are one follow-up, listed and pressed with one key: a single key over a
// combination, then Defend over Jump over Attack (the owner, 12-16: "we should make it defend ... since it is what we
// use for other similar situations"; 12-17/18: one option per move, "agreed"). Firen's stop running and flame and
// Dennis's whirlwind kick (Defend or Jump), Deep's jump sword (Jump or Up+Jump) were offered twice, once per key.
const KEY_RANK = { d: 0, j: 1, a: 2 };
export function sameTargetKeys(transitions, frames) {
  const best = new Map();
  const rank = (k) => [k.length, KEY_RANK[k] ?? 3, k];
  const better = (a, b) => { const ra = rank(a); const rb = rank(b); for (let i = 0; i < 3; i++) if (ra[i] !== rb[i]) return ra[i] < rb[i]; return false; };
  for (const [key, raw] of Object.entries(transitions ?? {})) {
    const to = Math.abs(raw);
    if (raw === 999 || raw === 0 || !frames[to]) continue;
    if (!best.has(to) || better(key, best.get(to))) best.set(to, key);
  }
  return best;
}

export function linkName(frames, link, links, fighter = null) {
  const base = baseLinkName(frames, link, links, fighter);
  const openings = links.filter((l) => l.key === link.key && l.to === link.to);
  return openings.length > 1 ? `${base}_from${link.frame}` : base;
}

function baseLinkName(frames, link, links, fighter = null) {
  const raw = frames[link.to]?.name;
  const name = fighter ? renameLink(fighter, raw, link.to, link.key) : raw;
  const otherName = (l) => (fighter ? renameLink(fighter, frames[l.to]?.name, l.to, l.key) : frames[l.to]?.name);
  const clash = links.some((l) => l !== link && otherName(l) === name && l.to !== link.to);
  return clash ? `${name}_${link.key}` : name;
}

export function findLink(frames, win, want, fighter = null) {
  if (!win) return null;
  const exact = win.links.find((l) => linkName(frames, l, win.links, fighter) === want);
  if (exact) return exact;
  const m = /^(.*)_from(\d+)$/.exec(want ?? '');
  if (!m) return null;
  const at = Number(m[2]);
  const named = (l) => {
    const nm = fighter ? renameLink(fighter, frames[l.to]?.name, l.to, l.key) : frames[l.to]?.name;
    return [nm, `${nm}_${l.key}`].includes(m[1]);
  };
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

export function laneSpeed(f, header) {
  if (!f) return null;
  if (f.state === 19 || f.state === 301) return header?.running_speedz ?? null;
  return f.state === 3 && f.dvz && f.dvz !== 550 ? Math.abs(f.dvz) : null;
}

export function windowWithin(win, ticks) {
  const links = win?.links.filter((l) => l.startsIn <= ticks) ?? [];
  return links.length ? { ...win, links, all: win.links } : null;
}
