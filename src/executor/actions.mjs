
import { P4_KEYS } from './keyboard.mjs';
import { doing, unhittable, inSight, airborne, groundFireUnder } from '../state/arena.mjs';
import { contactReach, BODY_HALF, dashBand, takesCombo, holdTransform, nextWindow, findLink } from '../lf2data/frames.mjs';
import { framesFor, profileFor, headerFor, REELING } from '../lf2data/tables.mjs';
import { swingSpan } from '../lf2data/swing.mjs';
import { label, canFlip, ROLL_ROOM, areaZWidth, liftInReach, fireTicks, filterOn } from '../state/options.mjs';
import { incoming, inboundWeapon, laneDanger, laneLines, LANE_CLEAR, VOLLEY_BAND, itemUnderHand, STANDING, upperHand, punchBack } from './reflex.mjs';
import { BOT, standoffOf, meleeReach, meleeHitReach, attackReach, DASH_MIN_GAP, PRESS_EVERY, RUN_OUT_MAX_X, RUN_SKID, RUN_START_ROOM } from '../state/bot.mjs';

const SPECIAL_SEQUENCE = {
  a: ['attack'],
  j: ['jump'],
  d: ['defend'],
  Fa: ['defend', 'forward', 'attack'],
  Ua: ['defend', 'up', 'attack'],
  Da: ['defend', 'down', 'attack'],
  Uj: ['defend', 'up', 'jump'],
  Fj: ['defend', 'forward', 'jump'],
  Dj: ['defend', 'down', 'jump'],
  ja: ['defend', 'jump', 'attack'],
};

export const ROLL_START_TICKS = 9;
const hasRoll = (profile) => profile?.canRoll !== false;

const standoffFor = (profile, mp = Infinity) =>
  (profile?.hasRanged && mp >= (profile.cheapestRangedMp ?? 0) ? standoffOf(profile) : 0);

const MIN_GAP = BODY_HALF;
const APART_TICKS = 10;
const LYING_GAP = 2 * MIN_GAP;

function keepApart(until = MIN_GAP) {
  let away = null;
  let ticks = 0;
  const limit = Math.round(APART_TICKS * until / MIN_GAP);
  return (a, keys, t) => {
    if (t.gap >= (away ? until : MIN_GAP)) { away = null; ticks = 0; return null; }
    if (ticks >= limit) return null;
    ticks++;
    away ??= Math.abs(t.x - a.me.x) >= 1 ? (t.x >= a.me.x ? 'left' : 'right') : opposite(a.me.facing);
    return { hold: [keys[away]] };
  };
}

function hasInterceptable(a, reach, allowFlying = true, startup = 0, maxZ = BOT.AIM_MAX_Z) {
  for (const w of a.walls ?? []) {
    if (!w.breaks) continue;
    const infront = w.infront ?? ((w.dx ?? 0) >= 0) === (a.me.facing === 'right');
    if (!infront || Math.abs(w.dz ?? 0) > (w.zHalf ?? BOT.AIM_MAX_Z) + maxZ) continue;
    if (reach == null || Math.max(0, Math.abs(w.dx ?? 0) - (w.half ?? 0)) <= reach) return true;
  }
  if (!allowFlying) return false;
  for (const i of a.flying ?? []) {
    if (!i.hostile) continue;
    const infront = i.infront ?? ((i.dx ?? 0) >= 0) === (a.me.facing === 'right');
    if (!infront || Math.abs(i.dz ?? 0) > maxZ) continue;
    const dist = Number.isFinite(i.range) ? Math.max(0, i.range - (i.speed ?? 0) * startup) : Infinity;
    if (reach == null || (i.range ?? Infinity) <= reach || dist <= reach) return true;
  }
  return false;
}

function aimedAttack(keys, { seq = ['attack'], entry = seq.length, needReach = false, reach = 45,
                             maxZ = BOT.AIM_MAX_Z, canReach = null, startup = 0,
                             profile = null, homes = false, anyDepth = false, mp = 0, meetBall = false,
                             inPlace = false, intercepts = false }) {
  const groups = pressGroups(seq, entry);
  const heads = headGroups(seq, entry);
  const reachTo = (t) => (typeof reach === 'function' ? reach(t) : reach);
  let step = 0;
  let jumped = false;
  const apart = keepApart();
  const apartLying = keepApart(LYING_GAP);
  const started = () => step > 0 && step < pressSpan(groups, heads);
  const run = (a, { down = [] } = {}) => {
    const t = enemy(a);
    if (!t) return { hold: [] };
    const mine = doing(a.me);
    if (HURT.has(mine) && !(mine === 'in_the_air' && jumped)) {
      if (started()) step = 0;
      jumped = false;
      return { hold: [] };
    }
    if (mine !== 'in_the_air') jumped = false;
    if (step === 0 && mine === 'running') return { hold: [keys[opposite(a.me.facing)]] };
    if (step === 0 && !canStart(a.me, mine, seq)) return { hold: [] };
    const zLimit = typeof maxZ === 'function' ? maxZ(a) : maxZ;
    const xLimit = needReach ? reachTo(t) : null;
    const sending = () => (meetBall && punchBack(a, profile, { action: 'punch', delay: 0 }).inTime)
      || hasInterceptable(a, xLimit, intercepts, startup, zLimit);
    if (!inSight(t, profile)) {
      if (started()) step = 0;
      return { hold: [] };
    }
    if (unhittable(t)) {
      if (started()) step = 0;
      return apartLying(a, keys, t) ?? { hold: [] };
    }
    const apartKeys = started() || t.infront ? null : apart(a, keys, t);
    if (apartKeys) return apartKeys;
    const dz = t.z - a.me.z;
    const allowAnyDepth = anyDepth || homes || inPlace;
    if (canReach) {
      if (!sending() && !started() && !canReach(t, dz)) {
        return { hold: [] };
      }
    } else {
      if (!allowAnyDepth && Math.abs(dz) > zLimit && !sending()) {
        if (started()) step = 0;
        return { hold: [] };
      }
      if (needReach && !sending() && !started() && t.gap > reachTo(t)) {
        return { hold: [] };
      }
    }
    const turnFirst = !t.infront && seq.length === 1 && step === 0;
    if (!t.infront && !turnFirst) {
      if (step > 0 && step < heads * PRESS_EVERY) step = 0;
      return { hold: [], tap: [keys[dirTo(a.me, t)]] };
    }
    if (step < pressSpan(groups, heads)) {
      const tickIdx = atPress(groups, heads, step);
      const resume = step === 0 ? resumeAt(a.me, seq, entry, dirTo(a.me, t)) : null;
      const index = resume ? heads - 1 : tickIdx;
      if (index < 0 || index >= groups.length) { step++; return { hold: [] }; }
      if (step === 0 && a.me.mp < mp) return { hold: [], short: true };
      const presses = resume ?? groups[index];
      if (!presses || !comboOpen(a.me, seq, entry, presses)) return { hold: [] };
      const item = seq.length === 1 && presses[0] === 'attack' ? itemUnderHand(a, dirTo(a.me, t)) : null;
      if (item) return { hold: [item.dz >= 0 ? keys.up : keys.down] };
      const codes = presses.map((p) => (p === 'forward' ? keys[dirTo(a.me, t)] : keys[p]));
      if (turnFirst) { step++; return { hold: [], tap: [keys[dirTo(a.me, t)], ...codes], turn: true }; }
      if (seq.length > 1 && codes.some((c) => down.includes(c))) return { hold: [] };
      if (presses.includes('jump')) jumped = true;
      step = pressTick(groups, heads, index) + 1;
      return { hold: [], tap: codes, special: seq.length > 1,
               trigger: presses.includes(seq[entry - 1]) ? codes[presses.indexOf(seq[entry - 1])] : null };
    }
    return { hold: [] };
  };
  run.busy = started;
  run.committed = () => seq.length > 1 && started();
  return faced(keys, run);
}

const DIRECTIONS = new Set(['forward', 'up', 'down']);
const twoBeat = (seq, entry) => entry === 3 && !!comboOf(seq) && DIRECTIONS.has(seq[1]);
const headGroups = (seq, entry) => (twoBeat(seq, entry) ? 2 : 1);
// A 3-key special types as Defend+direction, then the last key one tick later (the owner, 12-08);
// every press after the entry key keeps the old PRESS_EVERY spacing.
const pressTick = (groups, heads, i) => (heads > 1 && i > 0 ? 1 + (i - 1) * PRESS_EVERY : i * PRESS_EVERY);
const pressSpan = (groups, heads) => (heads > 1 ? pressTick(groups, heads, groups.length - 1) + 1 : groups.length * PRESS_EVERY);
const atPress = (groups, heads, step) => {
  if (heads <= 1) return step % PRESS_EVERY === 0 ? step / PRESS_EVERY : -1;
  if (step === 0) return 0;
  return (step - 1) % PRESS_EVERY === 0 ? 1 + (step - 1) / PRESS_EVERY : -1;
};

function pressGroups(seq, entry) {
  if (seq.length < 2) return seq.map((p) => [p]);
  const head = twoBeat(seq, entry) ? [seq.slice(0, 2), [seq[2]]] : [seq.slice(0, entry)];
  return [...head, ...seq.slice(entry).map((p) => [p])];
}

function resumeAt(me, seq, entry, forward) {
  if (entry !== 3 || !comboOf(seq)) return null;
  const dir = seq[1] === 'forward' ? forward : seq[1];
  const stage = me.readers?.[`${dir}+${seq[2]}`] ?? 0;
  if (stage === 2) return [seq[2]];
  if (stage === 1) return seq.slice(1, 3);
  return null;
}

function comboOpen(me, seq, entry, presses) {
  const combo = entry === 3 ? comboOf(seq) : null;
  return !combo || !presses.includes(seq[2]) || takesCombo(framesFor(me.id), me.frame, combo);
}

function faced(keys, run) {
  const step = (a, ctx) => {
    const out = run(a, ctx);
    const t = enemy(a);
    if (!t || t.infront) return out;
    if (!CAN_START.has(doing(a.me)) || Math.abs(t.x - a.me.x) <= BOT.X_DEADZONE) return out;
    if (t.gap < MIN_GAP && !(out.tap?.includes(keys.attack))) return out;
    if (out.hold.includes(keys.left) || out.hold.includes(keys.right)) return out;
    if (out.tap?.length === 1 && out.tap[0] === keys.attack && !out.special) {
      return { ...out, tap: [keys[dirTo(a.me, t)], keys.attack], turn: true };
    }
    if (out.tap?.length || run.busy?.() || run.noTurn?.()) return out;
    return { ...out, tap: [keys[dirTo(a.me, t)]] };
  };
  step.busy = run.busy;
  step.committed = run.committed;
  return step;
}

function jumpAttackStance(keys, { ranged = false } = {}) {
  let phase = 'ready';
  let ticks = 0;
  const run = (a) => {
    const t = enemy(a);
    ticks++;
    if (phase === 'ready') {
      if (!t || unhittable(t) || !CAN_START.has(doing(a.me))) return { hold: [] };
      if (!t.infront) return { hold: [], tap: [keys[dirTo(a.me, t)]] };
      if (ranged && t.zGap > BOT.AIM_MAX_Z) return { hold: [] };
      phase = 'air'; ticks = 0;
      return { hold: [], tap: [keys.jump] };
    }
    if (phase === 'air' && ticks >= JUMP_TO_ATTACK) {
      if (framesFor(a.me.id)?.[a.me.frame]?.state !== JUMP_STATE) {
        phase = 'done';
        return { hold: [] };
      }
      phase = 'done';
      return { hold: [], tap: [keys.attack] };
    }
    return { hold: [] };
  };
  run.busy = () => phase === 'air';
  return faced(keys, run);
}
function throwHeld(keys, forward) {
  let way = null;
  let thrown = false;
  const run = (a) => {
    const cp = framesFor(a.me.id)?.[a.me.frame]?.cpoint?.find((c) => c.kind === 1);
    if (!cp) return { hold: [] };
    if (!thrown) way ??= forward ? a.me.facing : opposite(a.me.facing);
    if (!way) return { hold: [] };
    if (cp.taction && !thrown) { thrown = true; return { hold: [keys[way]], tap: [keys.attack], entry: Math.abs(cp.taction) }; }
    return { hold: thrown ? [keys[way]] : [] };
  };
  run.busy = () => thrown;
  return run;
}
const JUMP_TO_ATTACK = 7;
const JUMP_STATE = 4;
const DIZZY_STATE = 16;
function keyedSpecial(keys, seq, entry = seq.length, { fromBlock: blockAsked = false, blocked = null, startWhen = null, mp = 0 } = {}) {
  const groups = pressGroups(seq, entry);
  const heads = headGroups(seq, entry);
  let step = 0;
  let fromBlock = false;
  const prep = { stepped: false };
  let jumped = false;
  const run = (a, { down = [] } = {}) => {
    const mine = doing(a.me);
    if (HURT.has(mine) && !(mine === 'in_the_air' && jumped)) {
      if (step > 0 && step < groups.length * PRESS_EVERY) step = 0;
      jumped = false;
      return { hold: [] };
    }
    if (mine !== 'in_the_air') jumped = false;
    if (step === 0 && blocked?.(a)) return { hold: [] };
    if (step === 0 && a.me.mp < mp) return { hold: [], short: true };
    if (step === 0 && mine === 'running') return { hold: [keys[opposite(a.me.facing)]] };
    if (step === 0) fromBlock = blockAsked && BLOCK_FRAMES.has(a.me.frame);
    if (step === 0 && startWhen && !startWhen(a, mine)) return { hold: [] };
    if (step === 0 && !fromBlock && !startWhen) {
      const wait = heads > 1 ? (canStart(a.me, mine, seq) ? null : { hold: [] }) : comboReady(a.me, mine, seq, keys, prep, down);
      if (wait) return wait;
    }
    if (step >= pressSpan(groups, heads)) return { hold: [] };
    const tickIdx = atPress(groups, heads, step);
    const t = enemy(a);
    const forward = t ? dirTo(a.me, t) : a.me.facing;
    const resume = step === 0 ? resumeAt(a.me, seq, entry, forward) : null;
    const index = resume ? heads - 1 : tickIdx;
    if (index < 0 || index >= groups.length) { step++; return { hold: [] }; }
    if (fromBlock && step >= heads * PRESS_EVERY && BLOCK_FRAMES.has(a.me.frame)) return { hold: [] };
    const presses = resume ?? groups[index];
    if (!presses || !comboOpen(a.me, seq, entry, presses)) return { hold: [] };
    const codes = presses.map((p) => (p === 'forward' ? keys[forward] : keys[p]));
    if (seq.length > 1 && codes.some((c) => down.includes(c))) return { hold: [] };
    if (presses.includes('jump')) jumped = true;
    step = pressTick(groups, heads, index) + 1;
    return { hold: [], tap: codes, special: seq.length > 1,
             trigger: presses.includes(seq[entry - 1]) ? codes[presses.indexOf(seq[entry - 1])] : null };
  };
  run.busy = () => (step > 0 && step < pressSpan(groups, heads)) || (step === 0 && prep.stepped);
  run.committed = () => seq.length > 1 && step > 0 && step < pressSpan(groups, heads);
  return run;
}

function followUp(want, keys) {
  let step = 0;
  const run = (a) => {
    const frames = framesFor(a.me.id);
    const win = nextWindow(frames, a.me.frame, a.me.waiting ?? 0);
    const link = findLink(frames, win, want, a.me.name);
    const seq = link && SPECIAL_SEQUENCE[link.key];
    if (!seq || step >= seq.length * PRESS_EVERY) return { hold: [] };
    const target = frames[link.to];
    if (step === 0 && target.mp > 0 && (a.me.mp ?? 0) < target.mp % 1000) return { hold: [], short: true };
    if (step === 0 && link.startsIn > (seq.length - 1) * PRESS_EVERY + 1) return { hold: [] };
    if (step % PRESS_EVERY === 0) {
      const key = seq[step / PRESS_EVERY];
      const code = key === 'forward' ? keys[a.me.facing] : keys[key];
      const trigger = step / PRESS_EVERY === seq.length - 1 ? code : null;
      step++;
      return { hold: [], tap: [code], special: seq.length > 1, trigger, entry: link.to };
    }
    step++;
    return { hold: [] };
  };
  run.busy = () => step > 0 && step < PRESS_EVERY * 3;
  return run;
}
const HURT = new Set([...REELING, 'broken_guard', 'knocked_down', 'in_the_air']);
const CAN_START = new Set(['neutral', 'walking']);
function canStart(me, mine, seq) {
  const combo = comboOf(seq);
  if (!combo) return CAN_START.has(mine);
  return takesCombo(framesFor(me.id), me.frame, combo) || (DIRECTIONS.has(seq[1]) && CAN_START.has(mine));
}

const WALK_FRAME = 5;
const FRAME_LEFT = 2;
function comboReady(me, mine, seq, keys, prep, down = []) {
  const combo = comboOf(seq);
  if (!combo) return canStart(me, mine, seq) ? null : { hold: [] };
  if (prep.stepped && down.length) return { hold: [] };
  const frames = framesFor(me.id);
  const frame = frames?.[me.frame];
  const takes = (n) => combo in (frames?.[n]?.transitions ?? {});
  const ending = takes(me.frame) && !takes(frame?.next === 999 ? 0 : frame?.next)
    && (frame?.wait ?? 0) - (me.waiting ?? 0) < FRAME_LEFT;
  const step = { hold: [], tap: [keys[seq[1] === 'up' ? 'down' : 'up']] };
  if (mine === 'walking') prep.walked = true;
  if (!takesCombo(frames, me.frame, combo) || ending) {
    if (mine === 'neutral' && takes(0) && !prep.stepped) { prep.stepped = true; return step; }
    return { hold: [] };
  }
  if (!takes(WALK_FRAME) && mine === 'neutral' && !prep.stepped && !prep.walked) { prep.stepped = true; return step; }
  return null;
}

const COMBO_LETTER = { up: 'U', down: 'D', forward: 'F', jump: 'j', attack: 'a' };
function comboOf(seq) {
  if (seq.length < 3 || seq[0] !== 'defend') return null;
  return `${COMBO_LETTER[seq[1]]}${COMBO_LETTER[seq[2]]}`;
}

const BLOCK_FRAMES = new Set([110, 111]);

export function planAction(name, ctx = {}) {
  const plan = planFor(name, ctx);
  return plan?.kind === 'stance' && plan.stop ? { ...plan, step: stopRunFirst(plan.step, ctx.keys ?? P4_KEYS) } : plan;
}
function planFor(name, { arena, profile, keys = P4_KEYS } = {}) {
  const { threats } = arena;
  const target = threats[0];
  if (name.startsWith('then_')) return stance(followUp(name.slice(5), keys));

  if (name === 'wait') {
    return stance((a) => {
      const t = enemy(a);
      return t && !t.infront && ['neutral', 'walking'].includes(doing(a.me))
        ? { hold: [], tap: [keys[dirTo(a.me, t)]] } : { hold: [] };
    });
  }
  if (name === 'defend') {
    const block = (a, { down = [], before = null } = {}) => {
      const t = enemy(a);
      const weapon = inboundWeapon(a);
      if (!incoming(a, { within: 12 }) && !weapon) return { hold: [] };
      const side = weapon ? (Math.abs(weapon.dx) > PASSING_DX ? (weapon.dx > 0 ? 'right' : 'left') : a.me.facing)
        : t ? dirTo(a.me, t) : a.me.facing;
      const turn = side !== a.me.facing ? [keys[side]] : [];
      if (down.includes(keys.defend) && CAN_START.has(doing(a.me)) && before && !CAN_START.has(before)) return { hold: turn };
      return { hold: [...turn, keys.defend] };
    };
    const stopped = stopRunFirst(block, keys);
    return stance((a, o) => (doing(a.me) === 'running' && (incoming(a, { within: 12 }) || inboundWeapon(a))
      ? { hold: [keys.defend] } : stopped(a, o)), { stop: false });
  }

  if (name === 'close_distance' || name === 'close_in') {
    if (!target) return null;
    const apart = keepApart();
    return stance((a) => {
      const t = enemy(a);
      if (!t) return { hold: [] };
      const apartKeys = apart(a, keys, t);
      if (apartKeys) return apartKeys;
      const w = weaponOnLane(a) ?? laneDanger(a);
      const theirs = upperHand(t) ? 0 : meleeReach(profileFor(t.name)) + CLOSE_SLACK;
      const standoff = standoffFor(profile, a.me.mp);
      const ownPunch = name === 'close_in' ? attackReach(profile, t) : null;
      const stopAt = ownPunch ?? closeStopAt(profile, a.me, t);
      const held = ownPunch == null && theirs > standoff && Math.abs(t.x - a.me.x) <= stopAt;
      const far = Math.abs(t.x - a.me.x) > Math.max(stopAt, meleeReach(profile)) + LINE_UP_GAP;
      const hold = toward(a, keys, t, { stopAt, noDepth: !!w || held, ...(far ? { zDead: BOT.AIM_MAX_Z } : {}) });
      if (!hold.length && !t.infront) return { hold: [], tap: [keys[dirTo(a.me, t)]] };
      if (!t.infront && !hold.includes(keys.left) && !hold.includes(keys.right)) {
        return { hold, tap: [keys[dirTo(a.me, t)]] };
      }
      return { hold };
    });
  }

  if (name === 'roll_away') {
    if (!target || !hasRoll(profile)) return null;
    if (filterOn('room') && roomTo(arena, opposite(dirTo(arena.me, target))) < ROLL_ROOM) return null;
    return stance(faced(keys, rollAway(keys)), { runs: true });
  }
  if (name === 'jump_back') return target ? stance(jumpBack(keys), { runs: true, stop: true }) : null;
  if (name === 'jump_up' || name === 'jump_over') return target ? stance(jumpWith(keys, name === 'jump_over'), { runs: true, stop: true }) : null;

  if (name === 'run_in' || name === 'run_out') {
    if (!target) return null;
    const stopGap = () => meleeReach(profile) + RUN_SKID;
    return stance(runStance(keys, { toward: name === 'run_in', stopGap }), { runs: true });
  }

  if (name === 'grab') {
    const slot = target?.slot;
    return target ? stance((a) => {
      const t = a.threats.find((x) => x.slot === slot);
      if (!t || framesFor(t.id)?.[t.frame]?.state !== DIZZY_STATE) return { hold: [] };
      const hold = toward(a, keys, t, { xDead: 0 });
      return { hold: hold.length ? hold : [keys[dirTo(a.me, t)]] };
    }) : null;
  }
  if (name === 'flip_up' || name === 'stay_down') {
    const open = (a) => canFlip(framesFor(a.me.id), a.me);
    if (!arena || !open(arena)) return null;
    return stance((a) => ({ hold: [], tap: name === 'flip_up' && open(a) ? [keys.jump] : [] }));
  }
  if (name === 'punch_held') return stance(() => ({ hold: [], tap: [keys.attack] }));
  if (name === 'throw_forward' || name === 'throw_backward') return stance(throwHeld(keys, name === 'throw_forward'), { runs: true });
  if (name === 'turn_into_held') {
    const short = (a) => (a.me.mp ?? 0) < (holdTransform(framesFor(a.me.id))?.mp ?? 0);
    const turn = keyedSpecial(keys, SPECIAL_SEQUENCE.ja, 3, { startWhen: (a, mine) => mine === 'holding_enemy'
      && a.me.turnedFrom == null && !short(a) && 'ja' in (framesFor(a.me.id)?.[a.me.frame]?.transitions ?? {}) });
    const step = (a, opts) => (doing(a.me) === 'holding_enemy' && a.me.turnedFrom == null && short(a)
      ? { hold: [], short: true } : turn(a, opts));
    step.busy = turn.busy;
    step.committed = turn.committed;
    return stance(step);
  }
  if (name === 'turn_back') {
    if (arena && arena.me.turnedFrom == null) return null;
    return stance(keyedSpecial(keys, SPECIAL_SEQUENCE.ja, 3, { startWhen: (a, mine) => a.me.turnedFrom != null && CAN_START.has(mine) }));
  }
  if (name === 'hold_grip') return stance(() => ({ hold: [] }));
  if (name === 'dodge_up' || name === 'dodge_down') {
    const key = name === 'dodge_up' ? keys.up : keys.down;
    return stance(() => ({ hold: [key] }));
  }


  if (name === 'line_up') {
    if (!target) return null;
    return stance((a) => {
      const t = enemy(a);
      if (!t) return { hold: [] };
      const hold = depthTo(a, keys, t.z);
      if (!hold.length && !t.infront && CAN_START.has(doing(a.me))) {
        return { hold: [], tap: [keys[dirTo(a.me, t)]] };
      }
      return { hold };
    });
  }

  if (name === 'shoot' || name === 'punch') {
    const melee = name !== 'shoot';
    const shotRange = !melee ? profile?.basicAttack?.range : null;
    const sw = melee && arena?.held?.id != null ? swingSpan(arena.me?.id, arena.held.id) : null;
    return stance(aimedAttack(keys, { profile, meetBall: melee, intercepts: !melee,
                                       startup: !melee && profile?.basicAttack ? fireTicks(profile.basicAttack) : 0,
                                       needReach: melee || !!shotRange,
                                       reach: sw ? sw.reach + BODY_HALF : melee ? (t) => attackReach(profile, t) : (shotRange ?? 0) }));
  }

  if (name === 'jump_attack') {
    const jump = profile?.moves?.find((m) => m.name === 'jump_attack');
    if (jump?.kind === 'melee' && (!target || target.zGap > BOT.HIT_Z
        || target.gap > (jump.reach ?? 0) + BODY_HALF)) return null;
    return stance(jumpAttackStance(keys, { ranged: jump?.kind === 'ranged' }));
  }

  if (name === 'run_attack' || name === 'dash_attack') {
    if (!target) return null;
    return stance(chargeStance(keys, { dash: name === 'dash_attack', reach: meleeHitReach(profile),
                                       header: headerFor(profile?.name),
                                       skid: helpless(target) ? HELPLESS_SKID : RUN_SKID,
                                       swing: profile.moves?.find((m) => m.name === 'run_attack')?.startupTicks ?? 0,
                                       band: name === 'dash_attack' ? dashBand(profile) : null,
                                       dashMove: profile.moves?.find((m) => m.name === 'dash_attack') ?? null }), { runs: true });
  }

  if (name.startsWith('special_')) {
    const move = findSpecial(profile, name);
    if (!move || !SPECIAL_SEQUENCE[move.input]) return null;
    const entry = SPECIAL_SEQUENCE[move.input].length;
    const seq = [...SPECIAL_SEQUENCE[move.input], ...(move.followUp ?? [])];
    if (arena && BLOCK_FRAMES.has(arena.me.frame)) return stance(keyedSpecial(keys, seq, entry, { fromBlock: true, mp: move.mp ?? 0 }));
    if (move.kind === 'utility') {
      if (move.effect === 'grab' || move.effect === 'lift') {
        return stance(aimedAttack(keys, { seq, entry, profile,
                                          canReach: move.effect === 'lift' && move.lift?.boxes?.length
                                            ? (t, dz) => liftInReach(move, t.gap, Math.abs(dz), t.infront) : null,
                                          needReach: true, reach: contactReach(move),
                                          mp: move.allowedWhenShort ? 0 : move.mp }));
      }
      return stance(keyedSpecial(keys, seq, entry, { blocked: move.effect === 'weapon' ? (a) => !!a.held : null,
                                                    mp: move.allowedWhenShort ? 0 : move.mp }));
    }
    const field = !!move.shield;
    const melee = move.kind === 'melee' && !field;
    const isHeldCharge = move.form === 'charge' || (!!move.held && (move.travel ?? 0) > 60);
    const hasArea = move.form === 'burst' || move.form === 'whirlwind';
    // The press turns to face the enemy first, so the starting gate always uses
    // the front reach (Freeze's whirlwind: 195), even when it starts behind us.
    // The back reach covers enemies that end up behind once the whirlwind is out.
    const areaReach = (t) => move.area?.front ?? move.range ?? 0;
    return stance(aimedAttack(keys, { seq, entry, profile, homes: !!move.homes, anyDepth: isHeldCharge, inPlace: field,
                                      maxZ: hasArea ? (a) => areaZWidth(a.me.id, move) : BOT.AIM_MAX_Z,
                                      startup: fireTicks(move),
                                      intercepts: !field && move.form !== 'whirlwind' && (melee || move.form !== 'charge'),
                                      mp: move.allowedWhenShort ? 0 : move.mp,
                                      needReach: !field && !isHeldCharge && (melee || !!move.range),
                                      reach: melee ? contactReach(move) : hasArea ? areaReach : (move.range ?? 0) }));
  }

  return null;
}

const ROLL_DZ = 30;
const ROLL_TICKS = 14;
function rollSide(a) {
  const t = enemy(a);
  const { top = -Infinity, bottom = Infinity } = a.stageDepth ?? {};
  const room = { up: a.me.z - top, down: bottom - a.me.z };
  const away = !t ? null : t.z > a.me.z + 1 ? 'up' : t.z < a.me.z - 1 ? 'down' : null;
  if (away && room[away] >= ROLL_DZ) return away;
  return room.up >= room.down ? 'up' : 'down';
}
function tapStep(ticks, key) {
  return ticks === 0 ? { hold: [key], run: key } : null;
}
function rollAway(keys) {
  let phase = 'ready';
  let dir = null;
  let side = null;
  let ticks = 0;
  const step = (a) => {
    const t = enemy(a);
    const now = doing(a.me);
    ticks++;
    if (phase === 'ready') {
      if (!t || !ACTIONABLE.has(now)) return { hold: [] };
      dir = dirTo(a.me, t) === 'right' ? 'left' : 'right';
      if (filterOn('room') && roomTo(a, dir) < ROLL_ROOM) return { hold: [] };
      side = rollSide(a);
      phase = 'tap'; ticks = 0;
    }
    if (phase === 'tap') {
      const tap = tapStep(ticks, keys[dir]);
      if (tap) return tap;
      phase = 'run'; ticks = 0;
      return { hold: [keys[dir]] };
    }
    if (phase === 'run') {
      if (now === 'running') { phase = 'roll'; ticks = 0; return { hold: [keys[side]], tap: [keys.defend], special: true }; }
      if (ticks > RUN_START_TICKS) { phase = 'done'; return { hold: [] }; }
      return { hold: [keys[dir]] };
    }
    if (phase === 'roll' && ticks <= ROLL_TICKS) return { hold: [keys[side]] };
    return { hold: [] };
  };
  step.noTurn = () => phase === 'tap' || phase === 'run' || (phase === 'roll' && ticks <= ROLL_TICKS);
  return step;
}
function jumpWith(keys, toward) {
  let phase = 'ready';
  let dir = null;
  let ticks = 0;
  const run = (a, { down = [] } = {}) => {
    const t = enemy(a);
    ticks++;
    if (phase === 'ready') {
      if (!t || !CAN_START.has(doing(a.me))
          || !STANDING.has(framesFor(a.me.id)?.[a.me.frame]?.state ?? 0)) return { hold: [] };
      dir = toward ? dirTo(a.me, t) : null;
      if (dir && down.includes(keys[opposite(dir)])) return { hold: [] };
      phase = 'takeoff'; ticks = 0;
      return { hold: dir ? [keys[dir]] : [], tap: [keys.jump] };
    }
    if (phase === 'takeoff') {
      if (ticks < JUMP_TAKEOFF) return { hold: dir ? [keys[dir]] : [] };
      phase = 'air'; ticks = 0;
    }
    if (phase === 'air') {
      if (doing(a.me) !== 'in_the_air' && ticks > 2) { phase = 'done'; return { hold: [] }; }
      if (t && !t.infront && ticks > 2) return { hold: [], tap: [keys[dirTo(a.me, t)]] };
    }
    return { hold: [] };
  };
  run.busy = () => phase === 'takeoff' || phase === 'air';
  run.committed = run.busy;
  return run;
}

function jumpBack(keys) {
  let phase = 'ready';
  let dir = null;
  let ticks = 0;
  const run = (a, { down = [] } = {}) => {
    const t = enemy(a);
    ticks++;
    if (phase === 'ready') {
      if (!t || !CAN_START.has(doing(a.me))
          || !STANDING.has(framesFor(a.me.id)?.[a.me.frame]?.state ?? 0)) return { hold: [] };
      if (t.gap > RUN_OUT_MAX_X) { phase = 'done'; return { hold: [] }; }
      dir = dirTo(a.me, t) === 'right' ? 'left' : 'right';
      if (down.includes(keys[opposite(dir)])) return { hold: [] };
      phase = 'takeoff'; ticks = 0;
      return { hold: [keys[dir]], tap: [keys.jump] };
    }
    if (phase === 'takeoff') {
      if (ticks < JUMP_TAKEOFF) return { hold: [keys[dir]] };
      phase = 'air'; ticks = 0;
    }
    if (phase === 'air') {
      if (doing(a.me) !== 'in_the_air' && ticks > 2) { phase = 'done'; return { hold: [] }; }
      if (t && !t.infront) return { hold: [], tap: [keys[dirTo(a.me, t)]] };
    }
    return { hold: [] };
  };
  run.busy = () => phase === 'takeoff' || phase === 'air';
  run.committed = run.busy;
  return run;
}
const JUMP_TAKEOFF = 8;

function runStance(keys, { toward, stopGap }) {
  let phase = 'ready';
  let dir = null;
  let ticks = 0;
  return (a) => {
    const t = enemy(a);
    const now = doing(a.me);
    ticks++;
    if (phase === 'ready') {
      if (!t || !ACTIONABLE.has(now)) return { hold: [] };
      dir = toward ? dirTo(a.me, t) : opposite(dirTo(a.me, t));
      phase = roomTo(a, dir) < RUN_START_ROOM || (toward && t.gap <= stopGap(a)) ? 'done' : 'tap';
      ticks = 0;
    }
    if (phase === 'tap') {
      const tap = tapStep(ticks, keys[dir]);
      if (tap) return tap;
      phase = 'run'; ticks = 0;
    }
    if (phase === 'run') {
      const there = !t || roomTo(a, dir) < RUN_EDGE || inLane(wallAhead(a, t, dir === 'right' ? 1 : -1))
        || (toward ? dirTo(a.me, t) !== dir || t.gap <= stopGap(a) : ticks > RUN_TICKS);
      const never = now !== 'running' && ticks > RUN_START_TICKS;
      if (!there && !never) {
        const steer = now === 'running' ? (toward ? runInSteer(a, keys, t, stopGap(a)) : runOutDrift(a, keys)) : [];
        return { hold: [keys[dir], ...steer] };
      }
      phase = 'stop'; ticks = 0;
    }
    if (phase === 'stop') {
      if (now === 'running' && ticks <= 6) return ticks % 2 ? { hold: [] } : { hold: [keys[opposite(dir)]] };
      phase = 'done';
    }
    if (t && !t.infront && ACTIONABLE.has(now)) return { hold: [], tap: [keys[dirTo(a.me, t)]] };
    return { hold: [] };
  };
}
// run_in holds up/down toward the enemy's lane with the same rule close_in uses:
// no depth input while a ball or thrown weapon threatens the lane, and the wide aim
// band while far so a small lane gap does not cost running speed.
function runInSteer(a, keys, t, stop) {
  if (!t) return [];
  if (weaponOnLane(a) ?? laneDanger(a)) return [];
  const far = Math.abs(t.x - a.me.x) > stop + LINE_UP_GAP;
  const zDead = far ? BOT.AIM_MAX_Z : BOT.Z_DEADZONE;
  const dz = onStage(a, t.z) - a.me.z;
  if (dz < -zDead) return depthStep(a, keys, -1);
  if (dz > zDead) return depthStep(a, keys, 1);
  return [];
}
// run_out drifts off a non-homing incoming ball's lane only when the drift clears
// every other incoming line and leads neither into a wall, the stage edge nor ground fire.
function runOutDrift(a, keys) {
  const lane = laneDanger(a);
  if (!lane || lane.homes) return [];
  const vz = headerFor(a.me.name)?.running_speedz ?? 0;
  const eta = Math.max(0, lane.eta ?? 0);
  if (!(vz > 0) || !(eta > 0)) return [];
  const lines = laneLines(a, VOLLEY_BAND);
  const { top = -Infinity, bottom = Infinity } = a.stageDepth ?? {};
  const fire = groundFireUnder(a);
  let best = null;
  for (const dir of ['up', 'down']) {
    const sign = dir === 'up' ? -1 : 1;
    const z1 = a.me.z + sign * vz * eta;
    if (z1 < top || z1 > bottom) continue;
    if (fire && Math.abs((fire.z ?? 0) - z1) <= BOT.HIT_Z) continue;
    if ((a.walls ?? []).some((w) => Math.abs(w.dx ?? 0) <= (w.half ?? 0) + BODY_HALF + 40
        && (Math.sign(w.dz ?? 0) === sign || (w.dz ?? 0) === 0)
        && Math.abs(w.dz ?? 0) - (w.zHalf ?? 0) < Math.abs(z1 - a.me.z) + LANE_CLEAR)) continue;
    const clear = Math.min(...lines.map((l) => Math.abs(l.laneDz - sign * vz * eta)));
    if (clear < LANE_CLEAR) continue;
    if (!best || clear > best.clear) best = { dir, clear };
  }
  return best ? [keys[best.dir]] : [];
}
function chargeStance(keys, { dash, reach, band = null, dashMove = null, swing = 0, skid = RUN_SKID, header = null }) {
  const near = band?.near ?? DASH_MIN_GAP, far = band?.far ?? Infinity;
  const dashReach = (dashMove?.reach ?? reach) + BODY_HALF;
  const startup = dashMove?.startupTicks ?? 0;
  let phase = 'ready';
  let dir = null;
  let ticks = 0;
  let lastAhead = null;
  let lastZ = null;
  let closest = Infinity;
  let closestAt = 0;
  let atHelpless = false;
  const run = (a) => {
    const t = enemy(a);
    atHelpless = !!t && helpless(t);
    const now = doing(a.me);
    ticks++;
    if (phase === 'ready') {
      if (!t || unhittable(t) || !ACTIONABLE.has(now)) return { hold: [] };
      closest = Infinity;
      if (wallBetween(a, t)) return { hold: toward(a, keys, t) };
      if (dash && Math.abs(t.z - a.me.z) > BOT.AIM_MAX_Z && !(t.gap < near && runLevels(a, t, header, reach + skid))) {
        const along = t.gap > far ? [keys[dirTo(a.me, t)]] : [];
        const plan = dashPlan(a, t, header, near, far, dashReach);
        if (!plan.ahead || Math.abs(t.z - a.me.z) > plan.deepest) return { hold: [...depthTo(a, keys, t.z), ...along] };
      }
      if (!dash && Math.abs(t.z - a.me.z) > BOT.AIM_MAX_Z && !runLevels(a, t, header, reach + skid)) {
        const along = t.gap > reach + skid ? [keys[dirTo(a.me, t)]] : [];
        return { hold: [...depthTo(a, keys, t.z), ...along] };
      }
      dir = dirTo(a.me, t);
      phase = now === 'running' && a.me.facing === dir ? 'run' : 'tap';
      ticks = 0;
    }
    const behind = t && dirTo(a.me, t) !== dir && Math.abs(t.x - a.me.x) > BOT.X_DEADZONE;
    if (behind && (phase === 'tap' || (phase === 'run' && now !== 'running'))) {
      phase = 'ready';
      return { hold: [] };
    }
    if (behind && phase === 'run') { phase = 'stop'; ticks = 0; }
    if (phase === 'run' && now === 'running' && t) {
      if (t.gap < closest - CLOSING_MIN) { closest = t.gap; closestAt = ticks; }
      if (ticks - closestAt > NOT_CLOSING_TICKS) { phase = 'stop'; ticks = 0; }
    }
    if (phase === 'tap') {
      const tap = tapStep(ticks, keys[dir]);
      if (tap) return tap;
      phase = 'run'; ticks = 0;
    }
    if (phase === 'run' && t && inLane(wallAhead(a, t, dir === 'right' ? 1 : -1))) { phase = 'stop'; ticks = 0; }
    if (phase === 'run') {
      if (now !== 'running') {
        if (ticks > RUN_START_TICKS) { phase = 'done'; return { hold: [] }; }
        return { hold: [keys[dir]] };
      }
      const steer = t ? depthTo(a, keys, t.z) : [];
      const level = t && Math.abs(t.z - a.me.z) < BOT.HIT_Z;
      if (!level && ticks >= CHARGE_GIVE_UP && !runLevels(a, t, header, reach + skid)
          && !(dash && dashPlan(a, t, header, near, far, dashReach).ahead)) { phase = 'done'; return { hold: [] }; }
      const plan = dash && t ? dashPlan(a, t, header, near, far, dashReach) : null;
      const angled = !!plan && !level && plan.now;
      const keepZ = level || !plan?.ahead ? steer : [];
      if (dash && t && t.gap > far) return { hold: [keys[dir], ...keepZ] };
      if (dash && t && t.gap >= near) {
        if (!level && !angled) return { hold: [keys[dir], ...keepZ] };
        phase = 'dash'; ticks = 0; lastAhead = aheadOf(a, t); lastZ = a.me.z;
        return { hold: [keys[dir], ...(angled ? steer : [])], tap: [keys.jump] };
      }
      if (dash) {
        if (!level) return { hold: [keys[dir], ...steer] };
        phase = 'done'; return { hold: [keys[dir]], tap: [keys.attack] };
      }
      const receding = t ? Math.max(0, -(t.xComing ?? 0)) * swing : 0;
      const there = !t || t.gap + receding <= reach + skid;
      if (!there || !level) return { hold: [keys[dir], ...steer] };
      phase = 'done';
      return { hold: [keys[dir]], tap: [keys.attack] };
    }
    if (phase === 'stop') {
      if (now === 'running' && ticks <= 6) return ticks % 2 ? { hold: [] } : { hold: [keys[opposite(dir)]] };
      phase = 'done';
    }
    if (phase === 'dash') {
      const frame = framesFor(a.me.id)?.[a.me.frame];
      if (frame?.state !== 5 || a.me.facing !== dir) {
        if (t) lastAhead = aheadOf(a, t);
        if (ticks <= DASH_START_TICKS) return { hold: [keys[dir]] };
        phase = 'done'; return { hold: [] };
      }
      const ahead = t ? aheadOf(a, t) : null;
      const closing = ahead !== null && lastAhead !== null ? lastAhead - ahead : 0;
      lastAhead = ahead;
      const atHit = ahead === null ? -1 : ahead - closing * (1 + startup);
      const zSpeed = lastZ === null ? 0 : a.me.z - lastZ;
      lastZ = a.me.z;
      const zAtHit = t ? Math.abs(t.z - (a.me.z + zSpeed * (1 + startup))) : Infinity;
      if (!t || unhittable(t) || atHit < 0) { phase = 'done'; return { hold: [] }; }
      if (zAtHit < BOT.HIT_Z && atHit <= dashReach) { phase = 'done'; return { hold: [], tap: [keys.attack] }; }
      return { hold: [keys[dir]] };
    }
    return { hold: [] };
  };
  run.busy = () => phase !== 'ready' && phase !== 'done';
  run.committed = () => run.busy() && (atHelpless || phase === 'dash');
  return faced(keys, run);
}
const helpless = (t) => !!framesFor(t.id)?.[t.frame]?.itr?.some((i) => i.kind === 6);
const CHARGE_GIVE_UP = 16;
function runLevels(a, t, header, swingAt) {
  if (!t || !header?.running_speed || !header?.running_speedz) return false;
  const closing = header.running_speed / 1.2 - Math.max(0, -(t.xComing ?? 0));
  if (closing <= 0) return false;
  const ticks = Math.max(0, t.gap - swingAt) / closing;
  return Math.abs(t.z - a.me.z) - BOT.AIM_MAX_Z <= header.running_speedz * ticks;
}
function dashPlan(a, t, header, near, far, reach) {
  const none = { now: false, ahead: false, deepest: 0 };
  if (!t || !header?.dash_distance || !header?.dash_distancez || !header?.running_speed) return none;
  const away = Math.max(0, -(t.xComing ?? 0));
  const dashClosing = header.dash_distance - away;
  const runClosing = header.running_speed - away;
  if (dashClosing <= 0 || runClosing <= 0) return none;
  const dz = Math.abs(t.z - a.me.z);
  const miss = (g) => Math.abs(dz - header.dash_distancez * Math.max(0, Math.ceil((g - reach) / dashClosing)));
  const fits = (g) => g >= near && g <= far && miss(g) <= BOT.AIM_MAX_Z;
  let best = Infinity;
  for (let g = t.gap - runClosing; g >= near; g -= runClosing) if (fits(g)) best = Math.min(best, miss(g));
  const now = fits(t.gap) && miss(t.gap) <= best;
  const deepest = header.dash_distancez * Math.ceil((far - reach) / dashClosing);
  return { now, ahead: now || best < Infinity, deepest };
}
const DASH_START_TICKS = 4;
const aheadOf = (a, t) => (a.me.facing === 'left' ? -t.dx : t.dx);
const CLOSING_MIN = 8;
const NOT_CLOSING_TICKS = 6;
const PASSING_DX = 12;
const RUN_TICKS = 16;
const RUN_EDGE = 80;
const HELPLESS_SKID = 20;
const CLOSE_SLACK = 40;
export const closeStopAt = (profile, me, t) =>
  Math.max(standoffFor(profile, me.mp), upperHand(t) ? 0 : meleeReach(profileFor(t.name)) + CLOSE_SLACK);
export const reachStopAt = (profile, me, t) =>
  (!upperHand(t) && !standoffFor(profile, me.mp) ? meleeReach(profileFor(t.name)) + CLOSE_SLACK : null);
const roomTo = (a, dir) => (dir === 'left' ? a.me.x : (a.stageWidth ?? Infinity) - a.me.x);
const opposite = (dir) => (dir === 'right' ? 'left' : 'right');
const ACTIONABLE = new Set(['neutral', 'walking', 'running']);
const RUN_START_TICKS = 6;

export const findSpecial = (profile, name) =>
  profile?.moves?.find((m) => `special_${label(m)}` === name) ?? null;

const enemy = (arena) => arena.threats[0] ?? null;

const dirTo = (me, t) => (t && t.x >= me.x ? 'right' : 'left');

function toward(arena, keys, t, { stopAt = 0, xDead = BOT.X_DEADZONE, zDead = BOT.Z_DEADZONE,
                             noDepth = false } = {}) {
  if (!t) return [];
  const out = [];
  const dx = t.x - arena.me.x;
  const dz = onStage(arena, t.z) - arena.me.z;
  const wall = Math.abs(dx) > xDead && Math.abs(dx) > stopAt ? wallAhead(arena, t, Math.sign(dx)) : null;
  if (wall) {
    const clear = wall.zHalf + WALL_Z_MARGIN;
    if (inLane(wall)) {
      const near = t.z >= wall.z ? 1 : -1;
      if (depthBlock(arena, near)) return depthStep(arena, keys, near);
      const fits = (s) => onStage(arena, wall.z + s * clear) === wall.z + s * clear
        && !(arena.walls ?? []).some((o) => o !== wall && Math.abs(o.dx - wall.dx) < o.half + wall.half + BODY_HALF
          && Math.abs(o.z - (wall.z + s * clear)) < o.zHalf + WALL_Z_MARGIN);
      if (!fits(near) && !fits(-near) && wall.breaks && Math.abs(wall.dx) <= wall.half + BODY_HALF + WALL_CONTACT
          && breakSafe(arena)) {
        return ['neutral', 'walking', 'running'].includes(doing(arena.me)) ? [keys.attack] : [];
      }
      const side = fits(near) || !fits(-near) ? near : -near;
      out.push(keys[side > 0 ? 'down' : 'up']);
      if (Math.abs(wall.dx) <= wall.half + BODY_HALF + WALL_CONTACT) out.push(keys[dx >= 0 ? 'left' : 'right']);
      return out;
    }
    out.push(keys[dx >= 0 ? 'right' : 'left']);
    const into = (wall.z - arena.me.z) * dz > 0;
    if (!noDepth && !into) {
      if (dz < -zDead) out.push(keys.up);
      if (dz > zDead) out.push(keys.down);
    }
    return out;
  }
  if (Math.abs(dx) > xDead && Math.abs(dx) > stopAt) out.push(keys[dx >= 0 ? 'right' : 'left']);
  if (!noDepth) {
    if (dz < -zDead) out.push(keys.up);
    if (dz > zDead) out.push(keys.down);
  }
  return out;
}

const LINE_UP_GAP = 60;

const WALL_Z_MARGIN = 6;
const WALL_CONTACT = 6;
const WALL_LOOK = 40;

function wallAhead(arena, t, sign) {
  const gap = Math.abs(t.x - arena.me.x);
  return (arena.walls ?? []).find((w) => Math.sign(w.dx) === sign
    && Math.abs(w.dx) - w.half - BODY_HALF <= WALL_LOOK && Math.abs(w.dx) - w.half < gap
    && Math.abs(w.dz) < w.zHalf + WALL_Z_MARGIN + WALL_LOOK) ?? null;
}

const inLane = (w) => !!w && Math.abs(w.dz) < w.zHalf + WALL_Z_MARGIN;

function wallBetween(arena, t) {
  const sign = Math.sign(t.x - arena.me.x);
  const gap = Math.abs(t.x - arena.me.x);
  return (arena.walls ?? []).find((w) => Math.sign(w.dx) === sign && Math.abs(w.dx) - w.half < gap
    && (inLane(w) || Math.abs(t.z - w.z) < w.zHalf + WALL_Z_MARGIN)) ?? null;
}

const BREAK_CLEAR_GAP = 100;
const breakSafe = (arena) => !laneDanger(arena)
  && !arena.threats.some((e) => e.doing === 'attacking' && e.gap <= BREAK_CLEAR_GAP);

function onStage(arena, z) {
  const { top = -Infinity, bottom = Infinity } = arena.stageDepth ?? {};
  return Math.min(bottom, Math.max(top, z));
}

function depthTo(arena, keys, z) {
  const dz = onStage(arena, z) - arena.me.z;
  return dz < -BOT.Z_DEADZONE ? depthStep(arena, keys, -1) : dz > BOT.Z_DEADZONE ? depthStep(arena, keys, 1) : [];
}

function depthBlock(arena, step) {
  const ahead = arena.me.facing === 'right' ? 1 : -1;
  return (arena.walls ?? []).filter((w) => Math.abs(w.dx) < w.half + BODY_HALF && Math.sign(w.dz) === step
    && Math.abs(w.dz) < w.zHalf + WALL_Z_MARGIN)
    .sort((p, q) => (Math.sign(q.dx) === ahead) - (Math.sign(p.dx) === ahead) || Math.abs(p.dx) - Math.abs(q.dx))[0] ?? null;
}

function depthStep(arena, keys, step) {
  const wall = depthBlock(arena, step);
  if (!wall) return [keys[step < 0 ? 'up' : 'down']];
  const side = wall.dx >= 0 ? 'right' : 'left';
  if (wall.breaks && breakSafe(arena)) {
    if (!['neutral', 'walking'].includes(doing(arena.me))) return [];
    return arena.me.facing === side ? [keys.attack] : [keys[side], keys.attack];
  }
  return doing(arena.me) === 'running' ? [] : [keys[side === 'right' ? 'left' : 'right']];
}

const weaponOnLane = (arena) =>
  airborne(arena).find((i) => i.hostile
    && i.zGap <= BOT.DODGE_Z && i.range <= BOT.DODGE_X) ?? null;

export const isAttackOption = (name) => name === 'shoot' || name === 'punch'
  || name === 'jump_attack' || name === 'run_attack' || name === 'dash_attack'
  || name.startsWith('special_');

export function landingStep(choice, arena, keys) {
  if (choice === 'land_roll') return { hold: [], tap: [keys.defend] };
  const t = enemy(arena);
  if (!t || (choice !== 'land_dash_away' && choice !== 'land_dash_toward')) return { hold: [] };
  const to = dirTo(arena.me, t);
  return { hold: [keys[choice === 'land_dash_toward' ? to : to === 'right' ? 'left' : 'right']], tap: [keys.jump] };
}

const stance = (step, { runs = false, stop = !runs } = {}) => ({ kind: 'stance', step, busy: step.busy ?? (() => false),
                            committed: step.committed ?? (() => false), runs, stop });

const STOP_REPRESS_TICKS = 7;
const STOP_GIVE_UP_TICKS = 14;
function stopRunFirst(step, keys) {
  let ticks = 0;
  let dir = null;
  let done = false;
  return (a, o) => {
    if (!done && ticks < STOP_GIVE_UP_TICKS && (doing(a.me) === 'running' || (dir && ticks % STOP_REPRESS_TICKS))) {
      dir ??= opposite(a.me.facing);
      return ticks++ % STOP_REPRESS_TICKS === 0 ? { hold: [keys[dir]] } : { hold: [] };
    }
    done = true;
    return step(a, o);
  };
}

export function executableOptions(options, ctx) {
  const out = {};
  for (const [name, description] of Object.entries(options)) {
    if (planAction(name, ctx)) out[name] = description;
  }
  return out;
}
