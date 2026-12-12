// Shared paid-cancel vs free-defence checker used by build-probes.mjs and build-flips-paid-cancel.mjs.
// Proves whether an incoming live projectile can be handled for free (reflex lane_dodge, intact-guard block_thrown /
// block_holds, invulnerable_roll, or running_track_clear) while strictly excluding emergencies (broken guard, guard
// that would break, unblockable, homing, too late / helpless, cornered).
import { createReflex } from '../src/executor/reflex.mjs';
import { ROLL_START_TICKS } from '../src/executor/actions.mjs';
import { framesFor, headerFor } from '../src/lf2data/tables.mjs';
import { meet, ICE_BALL } from '../src/lf2data/interactions.mjs';
import { steers } from '../src/lf2data/profile.mjs';
import { doing, resetFrameMemory } from '../src/state/arena.mjs';
import { MP_CAP, mpRegenPerSecond } from '../src/state/fields.mjs';
import { label } from '../src/state/options.mjs';
import { BOT, PRESS_EVERY } from '../src/state/bot.mjs';
import { twoBeat, SPECIAL_SEQUENCE, followUpSpan } from '../src/executor/press-plan.mjs';
import { combatMove, contacts, fighterHit, firstFrame, flight, foeStrikes, objectThing, sampleOf } from './engine-targets.mjs';

const BALL_CLASS = { 3000: 'normal', 3005: 'breaker', 3006: 'piercing' };
const FREE_DOING = new Set(['neutral', 'walking', 'running', 'blocking']);
const GUARD_BREAK = 30;
const UNBLOCKABLE = 60;
const ROLL_ROOM = 180;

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
  if (arena.stageWidth != null) {
    const near = arena.threats?.[0];
    const awayFromX = near ? near.x : P.x;
    const roomBehind = awayFromX >= arena.me.x ? arena.me.x : arena.stageWidth - arena.me.x;
    if (roomBehind < ROLL_ROOM) return false;
  }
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
  const delay = (arena.answerTicks ?? 3) + (mine === 'running' ? 0 : ROLL_START_TICKS);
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

const directionOf = (facing) => (facing === 'right' ? 1 : facing === 'left' ? -1 : null);

// T2 (clashes/engine-proofs.md): fighters (type 0, 'strike') resolve before all other objects (type > 0).
// Two spawned objects (type > 0) resolve in slot order, which is unknown before our shot spawns.
export function resolvesFirstSameTick(oursKind, theirsKind) {
  return oursKind === 'strike' && theirsKind !== 'strike';
}

function projectileContact(arena, P) {
  const meBody = sampleOf(arena.me, framesFor(arena.me.id)?.[arena.me.frame]);
  const pDir = directionOf(P.facing) ?? (P.x > arena.me.x ? -1 : 1);
  const foeTrack = flight({ ...P, dir: pDir, speed: P.speed }, 0);
  const arrivalSample = meBody ? foeTrack.find((s) => fighterHit(s, meBody)) ?? null : null;
  const arrivalHit = arrivalSample && meBody ? fighterHit(arrivalSample, meBody) : null;
  return {
    meBody,
    pDir,
    foeTrack,
    arrivalSample,
    arrivalHit,
    pArrival: arrivalSample ? arrivalSample.tick : Infinity,
  };
}

function guardCanTakeFollowUps(arena, P, pArrival, meBody) {
  const guard0 = arena.me.guard ?? 0;
  const hits = [{ tick: pArrival, bd: bdefendOf(P.id, P.frame) }];
  for (const q of liveClosingProjectiles(arena)) {
    if (q.slot === P.slot) continue;
    if (isHoming(q)) return false;
    const qDir = directionOf(q.facing) ?? (q.x > arena.me.x ? -1 : 1);
    const qTrack = flight({ ...q, dir: qDir, speed: q.speed }, 0);
    const qArr = meBody ? qTrack.find((s) => fighterHit(s, meBody)) : null;
    if (qArr) {
      hits.push({ tick: qArr.tick, bd: bdefendOf(q.id, q.frame) });
    }
  }
  for (const strike of foeStrikes(arena)) {
    if (!strike.hit || strike.sample.tick < pArrival) continue;
    if (framesFor(strike.fighter.id)?.[strike.fighter.frame]?.state === 19) return false;
    hits.push({ tick: strike.sample.tick, bd: strike.hit.bdefend ?? 0 });
  }
  for (const foe of arena.threats ?? []) {
    if (framesFor(foe.id)?.[foe.frame]?.state === 19 && (foe.zGap ?? Infinity) <= BOT.AIM_MAX_Z + 4) {
      return false;
    }
  }
  hits.sort((a, b) => a.tick - b.tick);
  let g = 0;
  let prevTick = 0;
  for (let i = 0; i < hits.length; i++) {
    const { tick, bd } = hits[i];
    if (bd > UNBLOCKABLE) return false;
    const dt = Math.max(0, tick - prevTick);
    const decay = i === 0 ? dt : Math.max(0, dt - 5);
    g = Math.max(0, g + (i === 0 ? guard0 : 0) - decay) + bd;
    if (g > GUARD_BREAK) return false;
    prevTick = tick;
  }
  return true;
}

function castTimingTicks(move, delay, fighterId = null) {
  if (!move) return delay;
  // One press plan with the executor (press-plan.mjs): a 3-key special types
  // as Defend+direction, then the key a tick later unless frame 110 does not
  // take that combo; follow-ups type on.
  const seq = SPECIAL_SEQUENCE[move.input] ?? [move.input];
  const head = move.category === 'special' && twoBeat(seq, seq.length, fighterId) ? PRESS_EVERY : 0;
  return delay + head + followUpSpan(move.followUp);
}

// D8 ruling: wasteful only when a proven free defence leaves HP >= the cast path, guard able to take every known
// follow-up, and strictly more MP at contact (MP refill counted, capped at 500); otherwise ungraded.
export function classifyPaidCancelWaste(arena, profile, P, move, freeDef) {
  if (!freeDef?.length) return { wasteful: false, winningDefences: [], reason: 'no_free_defence' };
  if (!move || !(move.mp > 0)) return { wasteful: false, winningDefences: [], reason: 'not_paid_move' };
  const { meBody, arrivalHit, pArrival } = projectileContact(arena, P);
  if (!Number.isFinite(pArrival) || !arrivalHit) {
    return { wasteful: false, winningDefences: [], reason: 'projectile_contact_unproven' };
  }
  const hp0 = arena.me.hp ?? 0;
  const mp0 = arena.me.mp ?? 0;
  const hpCast = hp0 - (move.hpCost ?? 0);
  if (hpCast <= 0) return { wasteful: false, winningDefences: [], reason: 'cast_lethal_hp_cost' };
  const refillPerTick = mpRegenPerSecond(hp0) / 30;
  const delay = arena.answerTicks ?? 3;
  const castTick = Math.min(pArrival, castTimingTicks(move, delay, arena.me?.id));
  const mpBeforeCast = Math.min(MP_CAP, mp0 + refillPerTick * castTick);
  const mpAfterCast = Math.max(0, mpBeforeCast - move.mp);
  const mpCast = Math.min(MP_CAP, mpAfterCast + refillPerTick * Math.max(0, pArrival - castTick));
  const mpDef = Math.min(MP_CAP, mp0 + refillPerTick * pArrival);

  const winning = [];
  let sawHpLoss = false, sawGuardRisk = false, sawMpTie = false;
  for (const def of freeDef) {
    let hpDef = hp0;
    let guardOk = true;
    if (def === 'block_thrown' || def === 'block_holds') {
      const chip = Math.floor((arrivalHit.injury ?? 0) / 10);
      hpDef = Math.max(0, hp0 - chip);
      guardOk = guardCanTakeFollowUps(arena, P, pArrival, meBody);
    }
    if (hpDef < hpCast) { sawHpLoss = true; continue; }
    if (!guardOk) { sawGuardRisk = true; continue; }
    if (!(mpDef > mpCast + 1e-9)) { sawMpTie = true; continue; }
    winning.push(def);
  }
  if (winning.length) {
    return { wasteful: true, winningDefences: winning, mpDef, mpCast, hpCast, pArrival };
  }
  const reason = sawHpLoss ? 'free_defence_costs_hp'
    : sawGuardRisk ? 'free_defence_guard_risk'
    : sawMpTie ? 'free_defence_no_mp_gain'
    : 'paid_cancel_unproven_waste';
  return { wasteful: false, winningDefences: [], reason, mpDef, mpCast, hpCast, pArrival };
}

// Returns all offered affordable paid options on `arena` whose meet(ours, P) is a pure cancel ({ stops, stops })
// with a proven finite meeting before P hits us (same-tick order per engine T2), and which do NOT hit the enemy first.
export function purePaidCancelOptions(arena, profile, offeredKeys, P) {
  const th = theirsDescriptor(P);
  if (!th.live || (th.kind !== 'ball' && th.kind !== 'weapon')) return [];
  const foe = arena.threats?.[0];
  if (!foe) return [];
  // Projectile must sit between us and the enemy (not behind the enemy where our shot would hit the enemy first).
  if ((P.gap ?? Infinity) > (foe.gap ?? Infinity) + 20) return [];
  const { meBody, foeTrack, pArrival } = projectileContact(arena, P);
  if (!meBody || !Number.isFinite(pArrival)) return [];
  const foeBody = sampleOf(foe, framesFor(foe.id)?.[foe.frame]);
  const out = [];
  for (const move of profile?.moves ?? []) {
    const key = optionKeyForMove(profile, move);
    if (!key || !offeredKeys.includes(key)) continue;
    if (key === 'jump_attack' || move.input === 'j+a' || move.fan || move.drifts) continue;
    if (!(move.mp > 0)) continue;
    if (!move.allowedWhenShort && move.mp > (arena.me.mp ?? 0)) continue;
    const ours = oursDescriptor(move);
    if (!ours || (ours.kind !== 'ball' && ours.kind !== 'weapon')) continue;
    const res = meet(ours, th);
    if (res.ours !== 'stops' || res.theirs !== 'stops') continue;
    // Clear-lane sanity: do not rule out a move that would miss in clear lane due to spawn deadzone overlap
    if (foe.gap < (move.spawnDeadzone ?? 0) + 15) continue;
    const parts = combatMove(key, arena, profile);
    if (!parts) continue;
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
    if (!Number.isFinite(meetTick) || meetTick > pArrival) continue;
    if (meetTick === pArrival && !resolvesFirstSameTick(ours.kind, th.kind)) continue;
    if (enemyTick < meetTick) continue;
    out.push({ key, mp: move.mp, hpCost: move.hpCost ?? 0, meetTick, pArrival, rules: res.rules, meet: { ours: res.ours, theirs: res.theirs } });
  }
  return out;
}
