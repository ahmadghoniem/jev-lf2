
import { P4_KEYS } from './keyboard.mjs';
import { doing as stateDoing, unhittable } from '../state/arena.mjs';
import { BODY_HALF, takesCombo, holdTransform, nextWindow, findLink } from '../lf2data/frames.mjs';
import { pressPlan, comboOf, SPECIAL_SEQUENCE } from './press-plan.mjs';
import { framesFor, profileFor, idFor, REELING } from '../lf2data/tables.mjs';
import { label, canFlip, areaZWidth } from '../state/options.mjs';
import { STANDING, punchBack, incoming, inboundWeapon, hostileArrivals } from './reflex.mjs';
import { BOT, standoffOf, meleeReach, attackReach, PRESS_EVERY, JUMP_TO_ATTACK } from '../state/bot.mjs';

export const ROLL_START_TICKS = 9;

const MIN_GAP = BODY_HALF;

// Something on our line in front that the attack would meet anyway: a breakable wall, or a hostile ball or weapon
// flying at us (12-05's line-hold exception, restored with the hold on 12-13).
function interceptable(a, maxZ) {
  const front = (o) => o.infront ?? ((o.dx ?? 0) >= 0) === (a.me.facing === 'right');
  if ((a.walls ?? []).some((w) => w.breaks && front(w) && Math.abs(w.dz ?? 0) <= (w.zHalf ?? BOT.AIM_MAX_Z) + maxZ)) return true;
  return (a.flying ?? []).some((i) => i.hostile && front(i) && Math.abs(i.dz ?? 0) <= maxZ);
}

// A Defend+forward combo (D>A, D>J) turns the fighter by itself: the game has one combo reader per side, and the left
// one fires the move facing left whichever way we faced (px.js `3==this.Vh&&(...,this.As=1,...)`, the right one sets
// As=0). So with the enemy behind it is typed like every other special, Defend+direction then the key, with the
// direction toward the enemy and no separate turn tap (the owner, 12-15, on dropping the one-key-per-beat case:
// "agreed"). The old turn tap followed by Defend+that same direction was a double tap: a run, and Defend in a run is a
// roll (fair-test Henry v Rudolf 2026-12-13T19-13-39 t16-22).
const turnsItself = (seq) => seq[0] === 'defend' && seq[1] === 'forward';

function aimedAttack(keys, { seq = ['attack'], entry = seq.length, fighterId = null, mp = 0, inPlace = false,
                             maxZ = null, anyDepth = false, profile = null, meetBall = false }) {
  const plan = pressPlan(seq, entry, fighterId);
  const selfTurn = plan.heads > 1 && turnsItself(seq);
  let typedDir = null;
  let step = 0;
  let jumped = false;
  const started = () => step > 0 && step < plan.span;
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
    // A move cast in place (a shield such as John's force field) needs no hittable target: it is still cast while the
    // enemy lies down, since his shots can still be in the air (the owner, 12-11; 00-46-36: John idle 232 ticks while
    // Firen lay down). The camera holds nothing back: the game has no screen (a ball leaves only 300 past the stage
    // edge, px.js J6av @883858), so a pick at an off-screen enemy is typed like any other (council lf2-offscreen D1,
    // owner 12-12: "agreed go with the consensus").
    if (!inPlace && unhittable(t)) {
      if (started()) step = 0;
      return { hold: [] };
    }
    // Line hold (the owner, 12-13: "this needs to be back asap"; removed 12-12 in ddb386e): while the enemy is farther
    // off our line than a picked attack's hit reaches, we step up or down onto his line (as on the 12-05 harness,
    // d163912 `depthTo`), and the attack is typed once he is on it. A homing
    // ball, a held charge and a move cast in place go at any depth. Ranged picks made off the line: 8% on 12-05, 21-23%
    // after the hold went (training/touchup/findings.md F13).
    // The enemy crossed sides after Defend+direction went in: tap the new direction only. Defend already started the
    // game's reader for both sides, so the tap brings the new side's reader to its second stage and the next tick
    // presses only the key (`resumeAt`); a fresh Defend would reset it and the special never fired (Neon 8bd8b551,
    // px.js simulation, enemy crossing at ticks 2-5).
    if (selfTurn && started() && typedDir && typedDir !== dirTo(a.me, t)) {
      step = 0; typedDir = dirTo(a.me, t);
      return { hold: [], tap: [keys[typedDir]] };
    }
    const zLimit = typeof maxZ === 'function' ? maxZ(a) : maxZ;
    // Measured to the nearest depth we can stand on, so an enemy past the stage's edge does not hold the pick forever.
    if (zLimit != null && !anyDepth && !inPlace && !started() && Math.abs(onStage(a, t.z ?? a.me.z) - a.me.z) > zLimit
        && !interceptable(a, zLimit) && !(meetBall && punchBack(a, profile, { action: 'punch', delay: 0 }).inTime)) {
      return { hold: depthTo(a, keys, t.z), lineHold: true };
    }
    const turnFirst = !t.infront && seq.length === 1 && step === 0;
    if (!t.infront && !turnFirst && !selfTurn) {
      if (step > 0 && step < plan.heads * PRESS_EVERY) step = 0;
      return { hold: [], tap: [keys[dirTo(a.me, t)]] };
    }
    if (step < plan.span) {
      const tickIdx = plan.at(step);
      const resume = step === 0 ? resumeAt(a.me, seq, entry, dirTo(a.me, t)) : null;
      const index = resume ? plan.heads - 1 : tickIdx;
      if (index < 0 || index >= plan.groups.length) { step++; return { hold: [] }; }
      if (step === 0 && a.me.mp < mp) return { hold: [], short: true };
      const presses = resume ?? plan.groups[index];
      if (!presses || !comboOpen(a.me, seq, entry, presses)) return { hold: [] };
      const codes = presses.map((p) => (p === 'forward' ? keys[dirTo(a.me, t)] : keys[p]));
      if (presses.includes('forward')) typedDir = dirTo(a.me, t);
      if (turnFirst) { step++; return { hold: [], tap: [keys[dirTo(a.me, t)], ...codes], turn: true }; }
      if (seq.length > 1 && codes.some((c) => down.includes(c))) return { hold: [] };
      if (presses.includes('jump')) jumped = true;
      step = plan.tickAt(index) + 1;
      return { hold: [], tap: codes, special: seq.length > 1,
               trigger: presses.includes(seq[entry - 1]) ? codes[presses.indexOf(seq[entry - 1])] : null };
    }
    return { hold: [] };
  };
  run.busy = started;
  run.committed = () => seq.length > 1 && started();
  run.pending = () => step === 0;
  run.noTurn = () => selfTurn;
  return faced(keys, run);
}

// Frames of a special that move along the lanes while Up or Down is held: Firen's burning run (state 19), Deep's dash
// sword (state 301), and frames with their own `dvz` (Dennis's whirlwind kick, Woody's fly crash, Mark's body attack;
// training/clashes/engine-proofs.md "Lane steering"; 550 keeps the speed and is not a steer).
const steerCache = new Map();
function steerFrames(myId, move) {
  const key = `${myId}:${move.entry}`;
  if (steerCache.has(key)) return steerCache.get(key);
  const cf = framesFor(myId) ?? {};
  // From the entry frame on, so the key is already down when a one-frame `dvz` (Woody's 253) is read.
  const chain = [];
  let last = -1;
  for (let id = move.entry, seen = new Set(); cf[id] && !seen.has(id) && seen.size < 40;) {
    seen.add(id);
    const f = cf[id];
    chain.push(id);
    if (f.state === 19 || f.state === 301 || (f.dvz && f.dvz !== 550)) last = chain.length - 1;
    const next = f.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    id = next;
  }
  const out = new Set(chain.slice(0, last + 1));
  steerCache.set(key, out);
  return out;
}

// While such a frame plays, hold Up or Down toward the enemy's line, as the CPU does (the owner, 12-13: Woody's knee
// "steer run into special"; Henry v Woody 2026-12-13T20-08-50 t14, the CPU's fly crash closed 23 to 7 off the line).
// A frame that launches us into the air with its `dvz` (Woody's 253: dvz 4, about 9 ticks of flight with no friction)
// drifts about dvz * 9 px off the line it starts from, so it is steered only while the gap is over half of that
// (Neon's review 12-13: a 4-13 px gap became a 36 px miss the other way).
const AIR_STEER_TICKS = 9;
function steer(keys, myId, frames, a) {
  const t = enemy(a);
  if (!t || !frames.has(a.me.frame)) return null;
  const f = framesFor(myId)?.[a.me.frame];
  const launch = framesFor(myId) && [...frames].map((id) => framesFor(myId)[id]).find((x) => x?.dvz && x.dvz !== 550 && x.dvy);
  if (launch && f?.state !== 19 && f?.state !== 301 && Math.abs(onStage(a, t.z) - a.me.z) <= launch.dvz * AIR_STEER_TICKS / 2) return [];
  return depthTo(a, keys, t.z);
}
function steered(keys, fighterId, move, run) {
  const frames = fighterId != null ? steerFrames(fighterId, move) : new Set();
  if (!frames.size) return run;
  const step = (a, ctx) => {
    const out = run(a, ctx);
    const keysNow = steer(keys, fighterId, frames, a);
    if (keysNow == null) return out;
    return { ...out, hold: [...(out.hold ?? []).filter((k) => k !== keys.up && k !== keys.down), ...keysNow] };
  };
  step.busy = () => run.busy?.() || false;
  step.committed = run.committed;
  step.pending = run.pending;
  // The loop keeps steering a started special through its MP loop frames and after a new answer (loop.mjs `steering`).
  step.steerKeys = (a) => steer(keys, fighterId, frames, a);
  return step;
}

// (press timing lives in ./press-plan.mjs, shared with the training graders)
function resumeAt(me, seq, entry, forward) {
  if (entry !== 3 || !comboOf(seq)) return null;
  const dir = seq[1] === 'forward' ? forward : seq[1];
  // Stage 2 only: the game reader already holds our own Defend+direction.
  // The stage-1 shortcut (re-pressing direction, then the key) caused wrong
  // specials (69/268 against px.js) and is removed; type both keys instead.
  const stage = me.readers?.[`${dir}+${seq[2]}`] ?? 0;
  if (stage === 2) return [seq[2]];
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
  step.pending = run.pending;
  step.done = run.done;
  return step;
}

function jumpAttackStance(keys, { ranged = false } = {}) {
  let phase = 'ready';
  let ticks = 0;
  const run = (a) => {
    const t = enemy(a);
    ticks++;
    if (phase === 'ready') {
      // Picked from the air menu (12-19): the jump is already under way, so Attack goes in at once.
      if (framesFor(a.me.id)?.[a.me.frame]?.state === JUMP_STATE && (a.me.y ?? 0) < 0) {
        phase = 'done';
        return { hold: [], tap: [keys.attack] };
      }
      if (!t || unhittable(t) || !CAN_START.has(doing(a.me))) return { hold: [] };
      if (!t.infront) return { hold: [], tap: [keys[dirTo(a.me, t)]] };
      if (ranged && t.zGap > BOT.AIM_MAX_Z) return { hold: depthTo(a, keys, t.z), lineHold: true };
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
  run.done = () => phase === 'done';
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
const JUMP_STATE = 4;
const DIZZY_STATE = 16;
function keyedSpecial(keys, seq, entry = seq.length, { fighterId = null, fromBlock: blockAsked = false, turns = false, blocked = null, startWhen = null, mp = 0 } = {}) {
  const plan = pressPlan(seq, entry, fighterId);
  const { groups, heads } = plan;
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
    const t = enemy(a);
    const forward = t ? dirTo(a.me, t) : a.me.facing;
    // Out of a block with the enemy behind: one tap toward him first, like a special from standing (the owner, 12-26, on
    // clip 9.1: "a genuine bug"). The block turns only on frame 110 (px.js `110==this.Ts&&0<this.left&&(this.As=1)`),
    // not on 111 right after a blocked hit, so there it waits. A Defend+forward combo turns by itself.
    if (step === 0 && turns && t && !t.infront && !turnsItself(seq)) {
      return a.me.frame === 110 || CAN_START.has(mine) ? { hold: [], tap: [keys[forward]] } : { hold: [] };
    }
    const resume = step === 0 ? resumeAt(a.me, seq, entry, forward) : null;
    if (step === 0 && !fromBlock && !startWhen && !(resume && comboOpen(a.me, seq, entry, resume))) {
      const wait = heads > 1 ? (canStart(a.me, mine, seq) ? null : { hold: [] }) : comboReady(a.me, mine, seq, keys, prep, down);
      if (wait) return wait;
    }
    if (step >= plan.span) return { hold: [] };
    const tickIdx = plan.at(step);
    const index = resume ? heads - 1 : tickIdx;
    if (index < 0 || index >= groups.length) { step++; return { hold: [] }; }
    if (fromBlock && step >= heads * PRESS_EVERY && BLOCK_FRAMES.has(a.me.frame)) return { hold: [] };
    const presses = resume ?? groups[index];
    if (!presses || !comboOpen(a.me, seq, entry, presses)) return { hold: [] };
    const codes = presses.map((p) => (p === 'forward' ? keys[forward] : keys[p]));
    if (seq.length > 1 && codes.some((c) => down.includes(c))) return { hold: [] };
    if (presses.includes('jump')) jumped = true;
    step = plan.tickAt(index) + 1;
    return { hold: [], tap: codes, special: seq.length > 1,
             trigger: presses.includes(seq[entry - 1]) ? codes[presses.indexOf(seq[entry - 1])] : null };
  };
  run.busy = () => (step > 0 && step < plan.span) || (step === 0 && prep.stepped);
  run.committed = () => seq.length > 1 && step > 0 && step < plan.span;
  run.pending = () => step === 0;
  return run;
}

const RISE_GRACE = 6;
function followUp(want, keys, profile = null) {
  let plan = null;
  let planId = null;
  let seq = null;
  let link = null;
  let step = 0;
  // A move that hits only on a second Attack (Davis's and Deep's leap attack, `followUp` in the profile) gets that
  // Attack here too, as the standing version does: out of a roll or a sword strike the fighter rose and never swung
  // (24 of 26 in the saved games since 11-30, scratch/then-leap.mjs). A new answer waits until it is pressed.
  let rise = null;
  const chainOf = (frames, from) => {
    const ids = new Set();
    for (let id = from; frames[id] && !ids.has(id) && ids.size < 30; id = Math.abs(frames[id].next)) ids.add(id);
    return ids;
  };
  const run = (a) => {
    const frames = framesFor(a.me.id);
    if (rise) {
      const inside = rise.frames.has(a.me.frame);
      if (inside) rise.entered = true;
      if (inside && frames[a.me.frame].transitions?.a) { rise = null; return { hold: [], tap: [keys.attack], special: true, trigger: null }; }
      if (!inside && (rise.entered || ++rise.waited > RISE_GRACE)) rise = null;
      return { hold: [] };
    }
    const win = nextWindow(frames, a.me.frame, a.me.waiting ?? 0);
    link = findLink(frames, win, want, a.me.name);
    const keys2 = link && SPECIAL_SEQUENCE[link.key];
    if (!keys2) return { hold: [] };
    if (!seq || keys2 !== seq || planId !== a.me.id) { seq = keys2; planId = a.me.id; plan = pressPlan(seq, seq.length, a.me.id); }
    if (step >= plan.span) return { hold: [] };
    const target = frames[link.to];
    const swing = profile?.moves?.find((m) => m.entry === link.to && m.followUp?.length);
    const price = target.mp > 0 ? target.mp % 1000 : swing?.mp ?? 0;
    if (step === 0 && (a.me.mp ?? 0) < price) return { hold: [], short: true };
    if (step === 0 && link.startsIn > (seq.length - 1) * PRESS_EVERY + 1) return { hold: [] };
    const group = plan.at(step);
    if (group >= 0) {
      const codes = plan.groups[group].map((key) => key === 'forward' ? keys[a.me.facing] : keys[key]);
      const trigger = group === plan.groups.length - 1 ? codes[codes.length - 1] : null;
      step = plan.tickAt(group) + 1;
      if (swing && group === plan.groups.length - 1) rise = { frames: chainOf(frames, link.to), entered: false, waited: 0 };
      return { hold: [], tap: codes, special: seq.length > 1, trigger, entry: link.to };
    }
    step++;
    return { hold: [] };
  };
  run.busy = () => !!rise || (step > 0 && step < PRESS_EVERY * 3);
  run.committed = () => !!rise;
  run.begun = () => !!rise || step > 0;
  return run;
}
const HURT = new Set([...REELING, 'broken_guard', 'knocked_down', 'in_the_air']);
const CAN_START = new Set(['neutral', 'walking']);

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
  // Always step Down rather than Up: px.js runs the Up+Jump reader (lg) before
  // Down+Jump (cg), so after a leftover Defend stepping Up for Dj would arm Uj
  // at stage 2 and fire the wrong teleport; stepping Down leaves bh at stage 2
  // (which Dj resumes cleanly) while staying behind lg for Uj.
  const step = { hold: [], tap: [keys.down] };
  if (mine === 'walking') prep.walked = true;
  if (!takesCombo(frames, me.frame, combo) || ending) {
    if (mine === 'neutral' && takes(0) && !prep.stepped) { prep.stepped = true; return step; }
    return { hold: [] };
  }
  if (!takes(WALK_FRAME) && mine === 'neutral' && !prep.stepped && !prep.walked) { prep.stepped = true; return step; }
  return null;
}

function canStart(me, mine, seq) {
  const combo = comboOf(seq);
  if (!combo) return CAN_START.has(mine);
  return takesCombo(framesFor(me.id), me.frame, combo) || (['forward', 'up', 'down'].includes(seq[1]) && CAN_START.has(mine));
}

// LouisEX's run carries a hit box (frames 9-11), so the state calls it "attacking", but the keys work as in any run: the
// other direction brakes it and Defend rolls. Read as an attack, no pick ever braked it: 12 of 12 blocks picked in it
// rolled, and a special waited while he ran on (t9 games, scratch/louisex-1225.py).
function doing(f, held) {
  const word = stateDoing(f, held);
  return framesFor(f?.id)?.[f?.frame]?.state === 2 ? 'running' : word;
}

const BLOCK_FRAMES = new Set([110, 111]);

export function planAction(name, ctx = {}) {
  const plan = planFor(name, ctx);
  return plan?.kind === 'stance' && plan.stop ? { ...plan, step: stopRunFirst(plan.step, ctx.keys ?? P4_KEYS) } : plan;
}
function planFor(name, { arena, profile, keys = P4_KEYS, blockSide = null } = {}) {
  const { threats } = arena;
  const target = threats[0];
  const fighterId = arena?.me?.id ?? idFor(profile?.name);
  if (name.startsWith('then_')) return stance(followUp(name.slice(5), keys, profile));

  if (name === 'carry_on') return stance(() => ({ hold: [] }));
  if (name === 'wait') {
    // Hold position and do nothing this instant: no auto-turn. The menu says
    // it holds position, so the executor must not turn behind its back.
    return stance(() => ({ hold: [] }));
  }
  if (name === 'defend') {
    // Manual defend holds the block facing the current front. No threat gate:
    // the model picked it, the executor carries it out (M1).
    const block = (a, { down = [], before = null } = {}) => {
      const t = enemy(a);
      const side = blockSide ?? (t ? dirTo(a.me, t) : a.me.facing);
      const turn = side !== a.me.facing ? [keys[side]] : [];
      if (blockSide && turn.length) return { hold: turn };
      if (down.includes(keys.defend) && CAN_START.has(doing(a.me)) && before && !CAN_START.has(before)) return { hold: turn };
      return { hold: [...turn, keys.defend] };
    };
    // Defend while running is the game's roll, and a roll has no body until it ends (rollCover). A block picked
    // mid-run rolls when the first danger lands inside the roll and nothing else follows it within FOLLOW_GAP ticks;
    // otherwise (nothing due, a danger landing after the roll, a volley) it brakes and then blocks (the owner, 12-16:
    // "It seems like a small help if it if it's been done right. So I agree with it"). On 12-12 main every running
    // block rolled: 126 of 132 with nothing due (scratch/roll-timing.mjs).
    const stopped = stopRunFirst(block, keys);
    const cover = rollCover(fighterId);
    return stance((a, o) => {
      if (doing(a.me) !== 'running') return stopped(a, o);
      const melee = incoming(a, { within: cover + FOLLOW_GAP });
      const etas = [...hostileArrivals(a), ...(melee ? [melee.ticks] : [])].sort((x, y) => x - y);
      if (!etas.length || etas[0] > cover || etas.some((e) => e > cover && e <= cover + FOLLOW_GAP)) {
        // Why it brakes instead of rolling, for the log (12-19): nothing due, the first danger lands after the roll, or
        // a second one follows it.
        const out = stopped(a, o);
        return out.brake ? { ...out, why: !etas.length ? 'nothing_due' : etas[0] > cover ? 'lands_after_roll' : 'follow_up' } : out;
      }
      return blockSide && blockSide !== a.me.facing ? { hold: [keys[blockSide]] } : { hold: [keys.defend], roll: true, dueIn: etas[0] };
    }, { stop: false });
  }

  if (name === 'close_distance' || name === 'close_in') {
    if (!target) return null;
    return stance((a) => {
      const t = enemy(a);
      if (!t) return { hold: [] };
      const stopAt = name === 'close_in' ? attackReach(profile, t) : closeStopFor(a, profile, t);
      const hold = toward(a, keys, t, { stopAt });
      if (!hold.length && !t.infront) return { hold: [], tap: [keys[dirTo(a.me, t)]] };
      if (!t.infront && !hold.includes(keys.left) && !hold.includes(keys.right)) {
        return { hold, tap: [keys[dirTo(a.me, t)]] };
      }
      return { hold };
    });
  }

  if (name === 'jump_back') return target ? stance(jumpBack(keys), { runs: true, stop: true }) : null;
  if (name === 'jump_up' || name === 'jump_over') return target ? stance(jumpWith(keys, name === 'jump_over'), { runs: true, stop: true }) : null;

  if (name === 'run_in' || name === 'run_out') {
    if (!target) return null;
    return stance(runStance(keys, name === 'run_in'), { runs: true });
  }

  if (name === 'grab') {
    if (!target) return null;
    const slot = target.slot;
    const dir = dirTo(arena.me, target);
    let ended = false;
    return stance((a) => {
      if (ended) return { hold: [] };
      const t = a.threats.find((x) => x.slot === slot);
      if (framesFor(t?.id)?.[t?.frame]?.state === DIZZY_STATE) return { hold: [keys[dir]] };
      ended = true;
      return { hold: [] };
    });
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
    const turn = keyedSpecial(keys, SPECIAL_SEQUENCE.ja, 3, { fighterId, startWhen: (a, mine) => mine === 'holding_enemy'
      && a.me.turnedFrom == null && !short(a) && 'ja' in (framesFor(a.me.id)?.[a.me.frame]?.transitions ?? {}) });
    const step = (a, opts) => (doing(a.me) === 'holding_enemy' && a.me.turnedFrom == null && short(a)
      ? { hold: [], short: true } : turn(a, opts));
    step.busy = turn.busy;
    step.committed = turn.committed;
    step.pending = turn.pending;
    return stance(step);
  }
  if (name === 'turn_back') {
    if (arena && arena.me.turnedFrom == null) return null;
    return stance(keyedSpecial(keys, SPECIAL_SEQUENCE.ja, 3, { fighterId, startWhen: (a, mine) => a.me.turnedFrom != null && CAN_START.has(mine) }));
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
    return stance(aimedAttack(keys, { fighterId, maxZ: BOT.AIM_MAX_Z, profile, meetBall: name === 'punch' }));
  }

  if (name === 'jump_attack') {
    // No reach or lane refusal: a jump that starts is the model's pick; the
    // stance below only fires the shot once airborne.
    if (!target) return null;
    const jump = profile?.moves?.find((m) => m.name === 'jump_attack');
    return stance(jumpAttackStance(keys, { ranged: jump?.kind === 'ranged' }));
  }

  if (name === 'run_attack' || name === 'dash_attack') {
    if (!target) return null;
    return stance(chargeStance(keys, name === 'dash_attack'), { runs: true });
  }

  if (name.startsWith('special_')) {
    const move = findSpecial(profile, name);
    if (!move || !SPECIAL_SEQUENCE[move.input]) return null;
    const entry = SPECIAL_SEQUENCE[move.input].length;
    const seq = [...SPECIAL_SEQUENCE[move.input], ...(move.followUp ?? [])];
    const untargeted = move.kind === 'utility' && move.effect !== 'grab' && move.effect !== 'lift';
    if (arena && BLOCK_FRAMES.has(arena.me.frame)) return stance(steered(keys, fighterId, move, keyedSpecial(keys, seq, entry, { fighterId, fromBlock: true, turns: !untargeted, mp: move.mp ?? 0 })));
    if (untargeted) {
      // A conjured weapon is keyed into full hands too: the game allows it, and whether it is worth the MP is the
      // model's call from `holding` in its state (owner 12-12: "executor shouldn't have a say in this so remove it").
      return stance(steered(keys, fighterId, move, keyedSpecial(keys, seq, entry, { fighterId, mp: move.allowedWhenShort ? 0 : move.mp })));
    }
    const hasArea = move.form === 'burst' || move.form === 'whirlwind';
    const heldCharge = move.form === 'charge' || (!!move.held && (move.travel ?? 0) > 60);
    // A lift reaches deeper close in (the flute: 34 off the line, 76 within 72 of the box edge, 92 centre-to-centre): the depth of the box that covers the
    // enemy's distance now, or the farthest box's depth while he is beyond them all (no reach hold).
    const liftZ = (a) => {
      const boxes = move.lift?.boxes ?? [];
      const gap = enemy(a)?.gap ?? 0;
      const fit = boxes.filter((b) => gap <= b.front + BODY_HALF);
      return Math.max(BOT.AIM_MAX_Z, ...(fit.length ? fit : boxes).map((b) => b.depth));
    };
    return stance(steered(keys, fighterId, move, aimedAttack(keys, { seq, entry, fighterId, inPlace: !!move.shield,
                                      maxZ: move.effect === 'lift' && move.lift?.boxes?.length ? liftZ
                                        : hasArea ? (a) => areaZWidth(a.me.id, move) : BOT.AIM_MAX_Z,
                                      anyDepth: !!move.homes || heldCharge,
                                      mp: move.allowedWhenShort ? 0 : move.mp })));
  }

  return null;
}

// Ticks a roll (frame 102 on) has no body, read from the frame table: 12 for most fighters, 13 for Rudolf, 21 for
// Henry. FOLLOW_GAP: a second danger due this soon after the roll ends lands while the fighter gets up.
const FOLLOW_GAP = 15;
const rollCovers = new Map();
export function rollCover(id) {
  if (rollCovers.has(id)) return rollCovers.get(id);
  const frames = framesFor(id);
  let ticks = 0;
  for (let k = 102, n = 0; frames?.[k] && n < 12 && !(frames[k].bdy ?? []).length; n++) {
    ticks += frames[k].wait + 1;
    k = frames[k].next;
    if (!k || k === 999) break;
  }
  const cover = ticks || 12;
  rollCovers.set(id, cover);
  return cover;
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
      // No gap cutoff: a jump back from any distance is the model's pick.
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
    }
    return { hold: [] };
  };
  run.busy = () => phase === 'takeoff' || phase === 'air';
  run.committed = run.busy;
  return run;
}
const JUMP_TAKEOFF = 8;

function runStance(keys, towardEnemy) {
  let phase = 'ready';
  let dir = null;
  let brake = 0;
  return (a) => {
    const t = enemy(a);
    const now = doing(a.me);
    if (phase === 'ready') {
      if (!t || !ACTIONABLE.has(now)) return { hold: [] };
      dir = towardEnemy ? dirTo(a.me, t) : opposite(dirTo(a.me, t));
      phase = 'run';
      return { hold: [keys[dir]], run: keys[dir] };
    }
    if (phase === 'run') {
      const sign = dir === 'right' ? 1 : -1;
      const atWall = (a.walls ?? []).some((w) => !w.field && Math.sign(w.dx) === sign
        && Math.abs(w.dx) <= w.half + BODY_HALF && inLane(w));
      if (roomTo(a, dir) > 0 && !atWall) return { hold: [keys[dir]] };
      phase = 'brake';
    }
    if (phase === 'brake' && now === 'running' && brake <= 6) {
      return brake++ % 2 ? { hold: [keys[opposite(dir)]] } : { hold: [] };
    }
    phase = 'done';
    return { hold: [] };
  };
}

const DASH_START_TICKS = 4;
// Steering onto the enemy's line while running (the owner, 12-13: "this needs to be brought back as well"; the 12-05
// harness steered its runs and dashes, d163912 chargeStance). The run attack or dash goes once we are on his line
// (within HIT_Z), or after CHARGE_GIVE_UP ticks of running if we cannot get there, so the pick is never dropped.
const CHARGE_GIVE_UP = 16;
function chargeStance(keys, dash) {
  let angled = [];
  let phase = 'ready';
  let dir = null;
  let ticks = 0;
  const run = (a) => {
    const now = doing(a.me);
    if (phase === 'ready') {
      const t = enemy(a);
      if (!t || unhittable(t) || !ACTIONABLE.has(now)) return { hold: [] };
      dir = dirTo(a.me, t);
      phase = 'run';
      if (now !== 'running' || a.me.facing !== dir) return { hold: [keys[dir]], run: keys[dir] };
    }
    if (phase === 'run') {
      if (now !== 'running' || a.me.facing !== dir) return { hold: [keys[dir]] };
      const t = enemy(a);
      const steer = t ? depthTo(a, keys, t.z) : [];
      const level = !t || Math.abs(t.z - a.me.z) < BOT.HIT_Z;
      // Once we have run past him, waiting longer for his line only takes us farther away: go now.
      const passed = !!t && dirTo(a.me, t) !== dir;
      if (!level && !passed && ++ticks <= CHARGE_GIVE_UP) return { hold: [keys[dir], ...steer] };
      ticks = 0;
      if (dash) {
        // Up/Down held at the jump sets a dash's depth speed for its whole flight: only when still off his line
        // (as 12-05's `angled` dash, d163912), never on it.
        phase = 'dash';
        angled = level ? [] : steer;
        return { hold: [keys[dir], ...angled], tap: [keys.jump] };
      }
      phase = 'done';
      return { hold: [keys[dir]], tap: [keys.attack] };
    }
    if (phase === 'dash') {
      if (framesFor(a.me.id)?.[a.me.frame]?.state === 5) {
        phase = 'done';
        return { hold: [], tap: [keys.attack] };
      }
      if (++ticks <= DASH_START_TICKS) return { hold: [keys[dir], ...angled] };
      phase = 'done';
    }
    return { hold: [] };
  };
  run.busy = () => phase === 'run' || phase === 'dash';
  run.committed = () => phase === 'dash';
  return run;
}

const CLOSE_SLACK = 40;
// "Close the distance" stops by MP (L1; the owner, 12-18: "that's much better go for it", council D5 "this one"; 12-19
// "do it"): with the MP for the cheapest ranged move, at shooting range; without it, just outside the enemy's punch
// reach, and the text says so. MP pairs pin the original board's wording so it can't give away the answer.
const standoffFor = (profile, mp = Infinity) =>
  (profile?.hasRanged && mp >= (profile.cheapestRangedMp ?? 0) ? standoffOf(profile) : 0);
export const closeStopAt = (profile, me, t) =>
  Math.max(standoffFor(profile, me?.mp), meleeReach(profileFor(t?.name)) + CLOSE_SLACK);
export const reachStopAt = (profile, me, t) =>
  standoffFor(profile, me?.mp) ? null : meleeReach(profileFor(t?.name)) + CLOSE_SLACK;
// The stop is the harness's choice, not the game's. A board can carry its own (`arena.closeStop`): the data builders
// draw one per board so the student reads the printed number instead of memorising 150 (L19, the owner 12-18:
// "agreed"); live play leaves it unset and walks to the stop above.
export const closeStopFor = (a, profile, t) => a.closeStop ?? closeStopAt(profile, a.me, t);
export const reachStopFor = (a, profile, t) => {
  if (a.reachStop !== undefined) return a.reachStop; // null pins the shooting-range wording
  const stop = reachStopAt(profile, a.me, t);
  return stop == null ? null : a.closeStop ?? stop;
};
const roomTo = (a, dir) => (dir === 'left' ? a.me.x : (a.stageWidth ?? Infinity) - a.me.x);
const opposite = (dir) => (dir === 'right' ? 'left' : 'right');
const ACTIONABLE = new Set(['neutral', 'walking', 'running']);

export const findSpecial = (profile, name) =>
  profile?.moves?.find((m) => `special_${label(m)}` === name) ?? null;

const enemy = (arena) => arena.threats[0] ?? null;

const dirTo = (me, t) => (t && t.x >= me.x ? 'right' : 'left');

function toward(arena, keys, t, { stopAt = 0 } = {}) {
  if (!t) return [];
  const out = [];
  const dx = t.x - arena.me.x;
  const dz = onStage(arena, t.z) - arena.me.z;
  const advance = Math.abs(dx) > BOT.X_DEADZONE && Math.abs(dx) > stopAt;
  const wall = advance ? wallAhead(arena, t, Math.sign(dx)) : null;
  if (wall) {
    const clear = wall.zHalf + WALL_Z_MARGIN;
    if (inLane(wall)) {
      const near = t.z >= wall.z ? 1 : -1;
      if (depthBlock(arena, near)) return depthStep(arena, keys, near);
      const fits = (s) => onStage(arena, wall.z + s * clear) === wall.z + s * clear
        && !(arena.walls ?? []).some((o) => o !== wall && Math.abs(o.dx - wall.dx) < o.half + wall.half + BODY_HALF
          && Math.abs(o.z - (wall.z + s * clear)) < o.zHalf + WALL_Z_MARGIN);
      // No auto-attack on breakable walls: steer around; breaking is the model's pick.
      const side = fits(near) || !fits(-near) ? near : -near;
      out.push(keys[side > 0 ? 'down' : 'up']);
      if (Math.abs(wall.dx) <= wall.half + BODY_HALF + WALL_CONTACT) out.push(keys[dx >= 0 ? 'left' : 'right']);
      return out;
    }
    out.push(keys[dx >= 0 ? 'right' : 'left']);
    const into = (wall.z - arena.me.z) * dz > 0;
    if (into) return out;
  } else if (advance) {
    out.push(keys[dx >= 0 ? 'right' : 'left']);
  }
  if (dz < -BOT.Z_DEADZONE) out.push(keys.up);
  if (dz > BOT.Z_DEADZONE) out.push(keys.down);
  return out;
}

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
  // A wall is a wall: step around it, never auto-attack it.
  const side = wall.dx >= 0 ? 'right' : 'left';
  return doing(arena.me) === 'running' ? [] : [keys[side === 'right' ? 'left' : 'right']];
}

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
                            done: step.done ?? (() => false),
                            steerKeys: step.steerKeys ?? null,
                            committed: step.committed ?? (() => false), pending: step.pending ?? (() => false),
                            begun: step.begun ?? (() => false), runs, stop });

const STOP_REPRESS_TICKS = 7;
const STOP_GIVE_UP_TICKS = 14;
function stopRunFirst(step, keys) {
  let ticks = 0;
  let dir = null;
  let done = false;
  return (a, o) => {
    if (!done && ticks < STOP_GIVE_UP_TICKS && (doing(a.me) === 'running' || (dir && ticks % STOP_REPRESS_TICKS))) {
      dir ??= opposite(a.me.facing);
      return ticks++ % STOP_REPRESS_TICKS === 0 ? { hold: [keys[dir]], brake: true } : { hold: [], brake: true };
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
