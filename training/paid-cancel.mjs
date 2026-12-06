// Shared paid-cancel vs free-defence checker used by build-probes-d9.mjs and build-flips-paid-cancel.mjs.
// Proves whether an incoming live projectile can be handled for free (reflex lane_dodge, intact-guard block_thrown /
// block_holds, invulnerable_roll, or running_track_clear) while strictly excluding emergencies (broken guard, guard
// that would break, unblockable, homing, too late / helpless, cornered).
import { createReflex } from '../jev-harness/src/executor/reflex.mjs';
import { framesFor, headerFor } from '../jev-harness/src/lf2data/tables.mjs';
import { meet, ICE_BALL } from '../jev-harness/src/lf2data/interactions.mjs';
import { steers } from '../jev-harness/src/lf2data/profile.mjs';
import { doing, resetFrameMemory } from '../jev-harness/src/state/arena.mjs';
import { label } from '../jev-harness/src/state/options.mjs';
import { BOT } from '../jev-harness/src/state/bot.mjs';
import { combatMove, contacts, firstFrame, flight, objectThing, sampleOf } from './engine-targets.mjs';

const BALL_CLASS = { 3000: 'normal', 3005: 'breaker', 3006: 'piercing' };
const FREE_DOING = new Set(['neutral', 'walking', 'running', 'blocking']);
const GUARD_BREAK = 30;
const UNBLOCKABLE = 60;

export function classAt(id, frame) {
  return BALL_CLASS[framesFor(id)?.[frame]?.state] ?? null;
}

export function ballClassOf(move) {
  if (!move) return null;
  if (move.clash === 'all') return 'breaker';
  if (move.clash === 'shots') return 'piercing';
  if (move.form) return null;
  const spawns = move.spawns ?? [];
  const fires3000 = spawns.some((id) => {
    const f = framesFor(id);
    const first = f && Object.values(f)[0];
    return first?.state === 3000;
  });
  if (!fires3000) return null;
  return spawns[0] === ICE_BALL ? 'ice' : 'normal';
}

export const isNormalBallMove = (move) => ballClassOf(move) === 'normal';
export const isBallShotMove = (move) => ['normal', 'piercing', 'breaker'].includes(ballClassOf(move));

export function spawnClass(id) {
  const fr = framesFor(id);
  if (!fr) return null;
  for (const k of Object.keys(fr).map(Number).sort((a, b) => a - b)) {
    const c = BALL_CLASS[fr[k]?.state];
    if (c) return c;
  }
  return null;
}

export function bdefendOf(id, frame) {
  const frames = framesFor(id) ?? {};
  let most = 0, found = false;
  const take = (f) => {
    for (const i of f?.itr ?? []) {
      if (i.kind === 0 || i.kind === 9) { found = true; most = Math.max(most, i.bdefend ?? 0); }
    }
  };
  if (frame != null && frames[frame]) {
    for (let k = frame, seen = new Set(); frames[k] && !seen.has(k); k = Math.abs(frames[k].next)) {
      seen.add(k);
      take(frames[k]);
    }
  } else {
    for (const f of Object.values(frames)) take(f);
  }
  return found ? most : 16;
}

export function theirsDescriptor(obj) {
  if (!obj) return { kind: 'none', live: false };
  if (obj.energy) {
    if (obj.id === 211) return { kind: 'flame', id: obj.id, live: true };
    if (obj.id === 212) return { kind: 'column', id: obj.id, live: false };
    const cls = classAt(obj.id, obj.frame);
    return cls ? { kind: 'ball', cls, id: obj.id, live: true } : { kind: 'spent', id: obj.id, live: false };
  }
  const st = framesFor(obj.id)?.[obj.frame]?.state;
  return st === 1002 ? { kind: 'weapon', id: obj.id, live: true } : { kind: 'deadweapon', id: obj.id, live: false };
}

export function oursDescriptor(move) {
  if (!move) return null;
  if (move.shield) return { kind: 'field' };
  if (move.form === 'column') return { kind: 'column' };
  if (move.form === 'whirlwind') return { kind: 'whirlwind' };
  if (move.form === 'stream' || move.form === 'burst') return { kind: 'flame' };
  if (move.kind === 'ranged' && (move.spawns ?? []).length) {
    const id = move.spawns[0];
    if (id === 201 || id === 202) return { kind: 'weapon', id };
    if (id === 211) return { kind: 'flame' };
    if (id === 212) return { kind: 'column' };
    const cls = spawnClass(id);
    return cls ? { kind: 'ball', cls, id } : null;
  }
  return null;
}

export function liveClosingProjectiles(arena) {
  const out = [];
  for (const e of arena.energy ?? []) {
    if (!e.hostile || !e.closing) continue;
    const d = theirsDescriptor({ ...e, energy: true });
    if (d.live && d.kind === 'ball') out.push({ ...e, energy: true });
  }
  for (const it of arena.items ?? []) {
    if (!it.hostile || !it.closing) continue;
    const d = theirsDescriptor({ ...it, energy: false });
    if (d.live && d.kind === 'weapon') out.push({ ...it, energy: false });
  }
  return out.sort((a, b) => (a.gap ?? Infinity) - (b.gap ?? Infinity));
}

export function isHoming(obj) {
  return !!obj?.energy && steers(obj.id, framesFor(obj.id), obj.frame);
}

export function isEmergencyProjectile(arena, P) {
  if (!arena?.me || !P) return true;
  const mine = doing(arena.me, arena.held ?? null);
  if (!FREE_DOING.has(mine)) return true; // broken_guard, caught, falling, dizzy, burning, frozen, busy
  if (isHoming(P)) return true;           // homing (Dennis chasing_blast 215, John energy_disk 214)
  if (bdefendOf(P.id, P.frame) > UNBLOCKABLE) return true;
  if (!(P.pace > 0) || P.infront === false) return true;
  const th = theirsDescriptor(P);
  if (!th.live || (th.kind !== 'ball' && th.kind !== 'weapon')) return true;
  return false;
}

function guardHoldsAgainstAll(arena, P, blockK = 0) {
  const all = liveClosingProjectiles(arena);
  const etaP = Math.max(0, Math.floor((P.range - (P.pace ?? 0) * blockK) / (P.speed || 1e-9)));
  let totalBd = 0;
  for (const q of all) {
    if (isHoming(q)) return false;
    const qEta = q.speed > 0 ? Math.max(0, (q.range - (q.pace ?? 0) * blockK) / q.speed) : Infinity;
    const arrDz = (q.dz ?? 0) + (q.vz ?? 0) * (Number.isFinite(qEta) ? qEta : 0);
    if (Math.abs(arrDz) > BOT.AIM_MAX_Z + 4) continue;
    const bd = bdefendOf(q.id, q.frame);
    if (bd > UNBLOCKABLE) return false;
    if (q.slot === P.slot || Math.abs(qEta - etaP) <= 14) totalBd += bd;
  }
  const guardAtHit = Math.max(0, (arena.me.guard ?? 0) - (blockK + etaP));
  return guardAtHit + totalBd <= GUARD_BREAK;
}

export function probeReflexFor(arena, P) {
  if (isEmergencyProjectile(arena, P)) return null;
  resetFrameMemory();
  const adv = (e, k) => (e.hostile && e.closing && e.pace > 0 ? {
    ...e,
    gap: e.gap - e.pace * k,
    range: e.range - e.pace * k,
    dx: (Math.sign(e.dx) || 1) * (Math.abs(e.dx) - e.pace * k),
    x: e.x - (Math.sign(e.dx) || 1) * e.pace * k,
    dz: (e.dz ?? 0) + (e.vz ?? 0) * k,
  } : e);
  for (let k = 0; k < 60; k++) {
    if (P.gap - P.pace * k < 0) break;
    const stepped = {
      ...arena,
      energy: (arena.energy ?? []).map((e) => adv(e, k)),
      items: (arena.items ?? []).map((e) => adv(e, k)),
    };
    const o = createReflex()(stepped);
    if (!o) continue;
    const etaP = (P.range - P.pace * k) / (P.speed || 1e-9);
    if (o.kind === 'lane_dodge') {
      const typeOk = P.energy ? /energy ball/.test(o.reason) : /thrown weapon|star/.test(o.reason);
      if (typeOk && Math.abs((o.eta ?? etaP) - etaP) <= 6) {
        // Verify timed clearance: reflex.mjs:299 falls back to untimed lane_dodge when guard is worn even if eta is too short!
        const zSpeed = headerFor(arena.me.name)?.walking_speedz ?? 2.2;
        const sign = o.action === 'dodge_up' ? 1 : -1;
        const arrDz = (P.dz ?? 0) + (P.vz ?? 0) * (k + Math.max(0, o.eta ?? etaP));
        const clearsInTime = Math.abs(arrDz + sign * zSpeed * Math.max(0, o.eta ?? etaP)) >= BOT.HIT_Z + 1;
        return { kind: 'lane_dodge', k, worn: !clearsInTime, reason: o.reason };
      }
    } else if (o.kind === 'block_thrown' && o.slot === P.slot) {
      const worn = !!o.worn || !guardHoldsAgainstAll(arena, P, k);
      return { kind: 'block_thrown', k, worn, reason: o.reason };
    } else if (o.worn) {
      return { kind: o.kind, k, worn: true, reason: o.reason };
    }
  }
  return null;
}

export function rollAvoidsProjectile(arena, P) {
  if (isEmergencyProjectile(arena, P)) return false;
  const mine = doing(arena.me, arena.held ?? null);
  if (!['neutral', 'walking', 'running'].includes(mine)) return false;
  const frames = framesFor(arena.me.id);
  const rollStart = frames?.[102];
  if (!rollStart) return false;
  const dir = P.x > arena.me.x ? -1 : 1;
  const track = flight({ ...P, dir, speed: P.speed }, 0);
  const meBody = sampleOf(arena.me, frames[arena.me.frame]);
  if (!meBody) return false;
  const hitTicks = track.filter((s) => contacts(s, meBody).length > 0).map((s) => s.tick);
  if (!hitTicks.length) return false;
  const firstHit = hitTicks[0], lastHit = hitTicks[hitTicks.length - 1];
  const delay = arena.answerTicks ?? 3;
  // Walk roll frames (102..109) to check invulnerability span (!bdy.length)
  let elapsed = delay;
  let invStart = null, invEnd = null;
  for (let at = 102, seen = new Set(); frames[at] && !seen.has(at) && elapsed <= 45;) {
    seen.add(at);
    const f = frames[at];
    const dur = (f.wait ?? 0) + 1;
    if (!f.bdy?.length) {
      if (invStart == null) invStart = elapsed;
      invEnd = elapsed + dur - 1;
    } else if (invStart != null) break;
    elapsed += dur;
    if (f.next <= 0 || f.next >= 999 || f.state !== 7 && f.state !== 6 && at > 109) break;
    at = f.next;
  }
  return invStart != null && invStart <= firstHit && invEnd >= lastHit;
}

export function freeDefencesFor(arena, profile, P, verdicts = null) {
  if (isEmergencyProjectile(arena, P)) return [];
  const found = [];
  if (verdicts) {
    if (verdicts.defend?.value === 'pass' && verdicts.defend?.reason === 'block_holds' && guardHoldsAgainstAll(arena, P, 0)) {
      found.push('block_holds');
    }
    if (verdicts.roll_away?.value === 'pass' && verdicts.roll_away?.reason === 'invulnerable_roll') {
      found.push('invulnerable_roll');
    }
    if (verdicts.run_out?.value === 'pass' && verdicts.run_out?.reason === 'running_track_clear') {
      found.push('running_track_clear');
    }
  }
  const ref = probeReflexFor(arena, P);
  if (ref && !ref.worn) found.push(ref.kind);
  if (!verdicts && rollAvoidsProjectile(arena, P)) found.push('invulnerable_roll');
  return [...new Set(found)];
}

export function isPurePaidCancel(option, move, verdict) {
  if (!move || !(move.mp > 0)) return false;
  if (verdict?.value !== 'pass' || verdict?.reason !== 'incoming_stopped_or_returned') return false;
  const m = verdict?.meeting;
  return m?.ours === 'stops' && m?.theirs === 'stops';
}

export function optionKeyForMove(profile, move) {
  if (!move) return null;
  const basic = profile?.basicAttack;
  if (move.category === 'special') return `special_${label(move)}`;
  if (move.kind === 'ranged' && basic && move.entry === basic.entry) return 'shoot';
  return label(move);
}

// Returns all offered affordable paid options on `arena` whose meet(ours, P) is a pure cancel ({ stops, stops })
// and which do NOT hit the enemy before colliding with P (strictly excludes group b, group c, melee, damage-dealing).
export function purePaidCancelOptions(arena, profile, offeredKeys, P) {
  const th = theirsDescriptor(P);
  if (!th.live || (th.kind !== 'ball' && th.kind !== 'weapon')) return [];
  const foe = arena.threats?.[0];
  if (!foe) return [];
  // Projectile must sit between us and the enemy (not behind the enemy where our shot would hit the enemy first).
  if ((P.gap ?? Infinity) > (foe.gap ?? Infinity) + 20) return [];
  const pDir = P.x > arena.me.x ? -1 : 1;
  const foeTrack = flight({ ...P, dir: pDir, speed: P.speed }, 0);
  const meBody = sampleOf(arena.me, framesFor(arena.me.id)?.[arena.me.frame]);
  const foeBody = sampleOf(foe, framesFor(foe.id)?.[foe.frame]);
  const pArrival = (meBody && foeTrack.find((s) => contacts(s, meBody).length > 0)?.tick)
    ?? (P.pace > 0 ? Math.ceil(P.gap / P.pace) : Infinity);
  const out = [];
  for (const move of profile?.moves ?? []) {
    const key = optionKeyForMove(profile, move);
    if (!key || !offeredKeys.includes(key)) continue;
    if (key === 'jump_attack' || move.input === 'j+a' || move.fan) continue;
    if (!(move.mp > 0)) continue;
    if (!move.allowedWhenShort && move.mp > (arena.me.mp ?? 0)) continue;
    const ours = oursDescriptor(move);
    if (!ours || (ours.kind !== 'ball' && ours.kind !== 'weapon')) continue;
    const res = meet(ours, th);
    if (res.ours !== 'stops' || res.theirs !== 'stops') continue;
    // Clear-lane sanity: do not rule out a move that would miss in clear lane due to spawn deadzone overlap
    if (foe.gap < (move.spawnDeadzone ?? 0) + 15) continue;
    // Frame-simulator check when trajectory is available: never include a move that hits the enemy before P arrives/meets
    const parts = combatMove(key, arena, profile);
    if (parts) {
      let enemyTick = Infinity, meetTick = Infinity;
      for (const part of parts) {
        for (const own of part.samples) {
          if (foeBody && own.tick < enemyTick && contacts(own, foeBody).length > 0) enemyTick = own.tick;
          const f = foeTrack.find((s) => s.tick === own.tick);
          if (f && (contacts(own, f).length > 0 || contacts(f, own).length > 0)) {
            if (own.tick < meetTick) meetTick = own.tick;
          }
        }
      }
      if (enemyTick < meetTick && enemyTick < pArrival) continue;
    }
    out.push({ key, mp: move.mp, rules: res.rules, meet: { ours: res.ours, theirs: res.theirs } });
  }
  return out;
}
