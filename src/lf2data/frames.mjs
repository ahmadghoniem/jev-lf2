
import { framesFor, headerFor, weapons, index, idFor } from './tables.mjs';
import { renameLink } from './move-names.mjs';

const HURTS = new Set([0, 6]);
const HIT_Z_DEFAULT = 16;
const STOP_STATES = new Set([0, 1, 2, 7]);
const charById = new Map(index.filter((r) => r.type === 0 && r.character).map((r) => [r.id, r.character]));

function defaultCenter(id) {
  const ch = charById.get(id);
  const h = ch ? headerFor(ch) : null;
  return { cx: h?.default_centerx ?? 0, cy: h?.default_centery ?? 0 };
}

function boxToWorld(x, y, box, facing, cx, cy) {
  const bx1 = facing === 'right' ? x + (box.x - cx) : x - (box.x + box.w - cx);
  const bx2 = facing === 'right' ? x + (box.x + box.w - cx) : x - (box.x - cx);
  const by1 = y + (box.y - cy);
  const by2 = y + (box.y + box.h - cy);
  return [Math.min(bx1, bx2), Math.max(bx1, bx2), Math.min(by1, by2), Math.max(by1, by2)];
}

function weaponBoxesForFrame(frame, weaponId) {
  if (weaponId == null) return [];
  const wFrames = framesFor(weaponId);
  const wMeta = weapons[weaponId];
  if (!wFrames || !wMeta) return [];
  const out = [];
  for (const wp of frame?.wpoint ?? []) {
    if (!(wp.attacking > 0)) continue;
    const wf = wFrames[wp.weaponact];
    if (!wf) continue;
    const gripX = wf.wpoint?.[0]?.x ?? wf.centerx ?? 0;
    const gripY = wf.wpoint?.[0]?.y ?? wf.centery ?? 0;
    const strength = Object.values(wMeta.attacks ?? {}).find((a) => a.entry === wp.attacking);
    for (const it of wf.itr ?? []) {
      if (it.kind !== 5) continue;
      out.push({
        kind: 5,
        x: wp.x + (it.x - gripX),
        y: wp.y + (it.y - gripY),
        w: it.w,
        h: it.h,
        zwidth: it.zwidth,
        bdefend: strength?.bdefend ?? it.bdefend ?? 0,
        dvx: strength?.dvx ?? it.dvx ?? 0,
        injury: it.injury ?? 1,
      });
    }
  }
  return out;
}

// Single frame-data reachability test for an attacker's swing against our body box.
// Walks the swing's remaining frames up to `horizon` ticks (or until the swing ends
// when `horizon` is large/null), applying facing, per-frame travel (dvx/dvy/dvz),
// held weapon hit boxes (kind 5), zwidth (default 16), and y/h overlap with our bdy.
export function swingReach(me, t, { weaponId = null, horizon = 6 } = {}) {
  const meId = me?.id ?? idFor(me?.name);
  const tId = t?.id ?? idFor(t?.name);
  const meFrames = framesFor(meId);
  const tFrames = framesFor(tId);
  if (!meFrames || !tFrames) {
    return { reachable: false, hitTick: null, why: 'no_data', bdefend: 0, reach: 0, carried: false, facesUs: false, minXGap: null };
  }
  const meDef = defaultCenter(meId);
  const tDef = defaultCenter(tId);
  const meFrame = meFrames[me.frame ?? 0];
  const meCx = meFrame?.centerx ?? meDef.cx;
  const meCy = meFrame?.centery ?? meDef.cy;
  const meY = me.y ?? 0;
  const myBdys = (meFrame?.bdy ?? []).map((b) => boxToWorld(0, meY, b, me.facing ?? 'right', meCx, meCy));
  const hasBdy = myBdys.length > 0;

  let tx = Number.isFinite(t.dx) ? t.dx : ((t.x ?? 0) - (me.x ?? 0));
  let tz = Number.isFinite(t.dz) ? t.dz : ((t.z ?? 0) - (me.z ?? 0));
  let ty = meY + (Number.isFinite(t.dy) ? t.dy : ((t.y ?? 0) - meY));
  const tFacing = t.facing ?? 'left';
  const sign = tFacing === 'right' ? 1 : -1;
  const facesUs = (tFacing === 'right') === (tx < 0);

  let frameId = t.frame;
  const waiting = t.waiting ?? 0;
  const startActive = damagingItr(tFrames[frameId]).length > 0 || weaponBoxesForFrame(tFrames[frameId], weaponId).length > 0;
  const maxTicks = Number.isFinite(horizon) ? horizon : 80;

  let anyItr = false;
  let anyXY = false;
  let anyXZ = false;
  let anyX = false;
  let anyZOk = false;
  let hitTick = null;
  let hitBdefend = 0;
  let hitDvx = null;
  let hitReach = 0;
  let minXGap = Infinity;
  let chainLen = 0;

  for (let hop = 0; hop < 40 && chainLen <= maxTicks; hop++) {
    const f = tFrames[frameId];
    if (!f) break;
    const cx = f.centerx ?? tDef.cx;
    const cy = f.centery ?? tDef.cy;
    const itrs = [...damagingItr(f), ...weaponBoxesForFrame(f, weaponId)];
    const dur = Math.max(1, (f.wait ?? 0) + 1 - (hop === 0 ? waiting : 0));
    const dvx = Math.abs(f.dvx ?? 0) < 500 ? (f.dvx ?? 0) : 0;
    const dvy = Math.abs(f.dvy ?? 0) < 500 ? (f.dvy ?? 0) : 0;
    const dvz = Math.abs(f.dvz ?? 0) < 500 ? (f.dvz ?? 0) : 0;

    for (let s = 0; s < dur && chainLen <= maxTicks; s++) {
      for (const it of itrs) {
        anyItr = true;
        const zwidth = it.zwidth || HIT_Z_DEFAULT;
        const zOk = Math.abs(tz) < zwidth;
        if (zOk) anyZOk = true;
        const wBox = boxToWorld(tx, ty, it, tFacing, cx, cy);
        for (const bBox of myBdys) {
          const xGap = Math.max(0, wBox[0] - bBox[1], bBox[0] - wBox[1]);
          if (xGap < minXGap) minXGap = xGap;
          const xOk = wBox[0] < bBox[1] && bBox[0] < wBox[1];
          const yOk = wBox[2] < bBox[3] && bBox[2] < wBox[3];
          if (xOk) anyX = true;
          if (xOk && yOk) anyXY = true;
          if (xOk && zOk) anyXZ = true;
          if (xOk && yOk && zOk && hitTick == null) {
            hitTick = chainLen;
            hitBdefend = Math.max(hitBdefend, it.bdefend ?? 0);
            hitDvx = it.dvx ?? 0;
            hitReach = Math.max(hitReach, Math.round(it.x + it.w - cx));
          }
        }
      }
      if (hitTick != null) break;
      tx += sign * dvx;
      ty = Math.min(0, ty + dvy);
      tz += dvz;
      chainLen++;
    }
    if (hitTick != null) break;

    const next = f.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    const nf = tFrames[next];
    if (!nf) break;
    if (STOP_STATES.has(nf.state) && hop > 0) break;
    frameId = next;
  }

  let why = 'reachable';
  if (hitTick != null) why = 'reachable';
  else if (!hasBdy) why = 'no_bdy';
  else if (!anyItr) why = 'no_itr';
  else if (!facesUs && !anyXY) why = 'facing_away';
  else if (anyXY && !anyZOk) why = 'depth';
  else if (anyXZ && !anyXY) why = 'height';
  else if (!anyX) why = 'too_far';
  else why = 'other_miss';

  return {
    reachable: hitTick != null,
    hitTick,
    why,
    bdefend: hitBdefend,
    dvx: hitDvx,
    reach: hitReach,
    carried: hitTick != null && hitTick > 0 && startActive,
    facesUs,
    minXGap: Number.isFinite(minXGap) ? Math.round(minXGap * 10) / 10 : null,
    chainLen,
    anyItr,
    anyXY,
    anyZOk,
    anyXZ,
    anyX,
  };
}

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
  return Math.max(0, Math.ceil((gap - hit.reach - slack) / hit.speed));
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

// A drain move from its first tick: the repeating frames plus the frames of the same move that lead into them (2 for
// Firen's fire run, 3 for his fire breath, 4 for Dennis's whirlwind kick). The game takes no key on those first frames,
// so a "stop" picked there waits for the first frame that takes it.
const drains = new WeakMap();
export function drainFrames(frames) {
  if (!frames) return new Set();
  let set = drains.get(frames);
  if (!set) {
    const loop = mpLoopFrames(frames);
    set = new Set(loop);
    for (let grew = loop.size > 0; grew;) {
      grew = false;
      for (const [i, f] of Object.entries(frames)) {
        const next = Math.abs(f?.next ?? 0);
        if (set.has(Number(i)) || !set.has(next) || f.name !== frames[next].name) continue;
        set.add(Number(i));
        grew = true;
      }
    }
    drains.set(frames, set);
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

export function baseLinkName(frames, link, links, fighter = null) {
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
  // The stop of a drain move keeps one name from its first tick to its last (`drainOptions`): the next frame that takes it.
  const loop = mpLoopFrames(frames);
  const stop = win.links.filter((l) => loop.has(l.frame) && baseLinkName(frames, l, win.links, fighter) === want)
    .sort((a, b) => a.startsIn - b.startsIn)[0];
  if (stop) return stop;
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
