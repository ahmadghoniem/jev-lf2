
import { readArena, doing, createLiveness, createHeldTracker, createItemMotion, createDepthTrend, createJumpClock, ENERGY_SLACK, dangerFlying } from '../state/arena.mjs';
import { createCoverage } from '../telemetry/coverage.mjs';
import { profileFor, framesFor, REELING } from '../lf2data/tables.mjs';
import { ticksToEnd, nextWindow } from '../lf2data/frames.mjs';
import { renameMove } from '../lf2data/move-names.mjs';
import { targetOf, steerLane as steerAt, aimedArena } from './steer.mjs';
import { createReceipts, createAttackReceipts, observeBurstKeys } from './receipts.mjs';
import { enrichHitReceipts } from './hitlog.mjs';
import { P4_KEYS } from './keyboard.mjs';
import { planAction, findSpecial, landingStep } from './actions.mjs';
import { createReflex, laneDanger } from './reflex.mjs';
import { PRESS_EVERY, BOT } from '../state/bot.mjs';
import { offer } from './policies.mjs';
import { GRIP_ACTIONS, HOLD_PUNCH_FRAME, NECK_HOLD, canFlip, flipping, landingKeys, landsIn, FLIP_LANDING } from '../state/options.mjs';
import { stageWidth as readStageWidth, stageDepth as readStageDepth } from './setup.mjs';
import { bucketRange } from '../lf2data/profile.mjs';

export const STALE_MS = 250;
const LAST_ASKS_MS = 350;
export const DECIDE_EVERY_MS = 33;
// One question at a time, end to end (CLAUDE.md, the owner 12-05): never raise it or make it a flag without the
// owner's go; scripts/check-one-question.mjs fails if it changes.
export const MAX_IN_FLIGHT = 1;
export function supersedeRequest(inFlight) {
  const request = inFlight.find((r) => !r.settled && !r.onChange && !r.superseded);
  if (request) request.superseded = true;
  return request;
}
const REPLY_GUESS_MS = 55;
const IDLE_REASK_TICKS = 4;
const SETUP_HOLD_TICKS = 15;
const CLOSE_CALL = 0.5;
const CHANGE_DOINGS = new Set(['winding_up_attack', 'attacking', 'shooting', 'dizzy']);
const LANDINGS = new Set(['land_roll', 'land_dash_away', 'land_dash_toward']);
const PLAIN_JUMP = new Set([212]);
const DEFENCE = new Set(['block_thrown', 'block_swing', 'lane_dodge', 'fire_step']);
const SWINGS = new Set(['winding_up_attack', 'attacking', 'shooting']);

export function createInvalidationCounter() {
  let epoch = 0;
  let prevDanger = new Set();
  let prevSwings = new Set();
  let prevDizzy = new Set();
  let prevMeDown = false;
  let prevThreatsDown = new Set();
  let prevFoeSlot = null;
  let activeDefence = null;

  const setChanged = (now, prev) => now.size !== prev.size || [...now].some((s) => !prev.has(s));

  return {
    get epoch() { return epoch; },
    observeArena(arena, myDoing = doing(arena.me)) {
      const dangerNow = new Set(dangerFlying(arena).map((i) => i.slot));
      const swingsNow = new Set((arena.threats ?? []).filter((t) => SWINGS.has(t.doing ?? doing(t))).map((t) => t.slot));
      const dizzyNow = new Set((arena.threats ?? []).filter((t) => (t.doing ?? doing(t)) === 'dizzy').map((t) => t.slot));
      const meDownNow = DOWN.has(myDoing);
      const threatsDownNow = new Set((arena.threats ?? []).filter((t) => DOWN.has(t.doing ?? doing(t))).map((t) => t.slot));
      const foeSlot = arena.threats?.[0]?.slot ?? null;

      const changed = setChanged(dangerNow, prevDanger)
        || setChanged(swingsNow, prevSwings)
        || [...dizzyNow].some((s) => !prevDizzy.has(s))
        || (!prevMeDown && meDownNow)
        || [...threatsDownNow].some((s) => !prevThreatsDown.has(s))
        || foeSlot !== prevFoeSlot;

      prevDanger = dangerNow;
      prevSwings = swingsNow;
      prevDizzy = dizzyNow;
      prevMeDown = meDownNow;
      prevThreatsDown = threatsDownNow;
      prevFoeSlot = foeSlot;

      if (changed) epoch++;
      return epoch;
    },
    observeReflex(reflex, source) {
      const key = reflex && DEFENCE.has(reflex.kind)
        ? `${reflex.kind}:${reflex.slot ?? reflex.threat?.slot ?? ''}`
        : null;
      if (key != null && (source !== 'reflex' || key !== activeDefence)) {
        epoch++;
      }
      activeDefence = key;
      return epoch;
    },
  };
}

export function isStampValid(entry, epoch, nowMs, staleMs = STALE_MS) {
  return !!entry && entry.epoch === epoch && nowMs - entry.askedAtMs <= staleMs;
}

const DEAD_CONFIRM_TICKS = 15;

function sideOf(arena, team) {
  if (team === arena.me.team) return 'ours';
  return arena.threats.some((t) => t.team === team) ? 'foe' : 'none';
}
const stateOf = (i) => (i.holder != null || i.carried ? 'held' : i.inFlight ? 'flying' : 'lying');

function observed(arena) {
  return {
    me: { slot: arena.me.slot, frame: arena.me.frame, doing: doing(arena.me), hp: arena.me.hp,
          darkHp: arena.me.darkHp, mp: arena.me.mp, x: arena.me.x, z: arena.me.z,
          facing: arena.me.facing, holding: arena.held?.name ?? null, guard: arena.me.guard,
          fall: arena.me.fall, vy: arena.me.vy, lifted: !!arena.me.lifted, thrown: !!arena.me.thrown,
          ...(arena.me.blink ? { blink: arena.me.blink } : {}),
          ...(arena.me.holdPunches != null ? { holdPunches: arena.me.holdPunches } : {}),
          keyHistory: arena.me.keyHistory,
          ...(() => {
            const r = Object.entries(arena.me.readers ?? {}).filter(([, s]) => s > 0);
            return r.length ? { readers: Object.fromEntries(r) } : {};
          })() },
    ...(arena.allies?.length && { allies: arena.allies.map((a) => ({ slot: a.slot, name: a.name, hp: a.hp,
      frame: a.frame, doing: doing(a), ...(a.parent != null ? { parent: a.parent } : {}) })) }),
    threats: arena.threats.map((t) => ({ slot: t.slot, name: t.name, frame: t.frame,
      doing: t.doing, vulnerable: t.vulnerable, hp: t.hp, mp: t.mp, guard: t.guard,
      fall: t.fall, vy: t.vy, ...(t.airTicks != null ? { airTicks: t.airTicks } : {}),
      dx: Math.round(t.dx), dz: Math.round(t.dz), dy: Math.round(t.dy),
      onScreen: !!t.onScreen, facing: t.facing, waiting: t.waiting,
      ...(t.blink ? { blink: t.blink } : {}) })),
    lane: (() => { const l = laneDanger(arena); return l ? { dz: Math.round(l.laneDz), eta: +l.eta.toFixed(1), what: l.what } : null; })(),
    items: arena.items.map((i) => ({ slot: i.slot, name: i.name, side: sideOf(arena, i.group), state: stateOf(i),
      range: Math.round(i.range), dx: Math.round(i.dx), dz: Math.round(i.dz), dy: Math.round(i.dy),
      inFlight: !!i.inFlight, closing: !!i.closing, passed: !!i.passed,
      hostile: !!i.hostile, speed: Math.round(i.speed ?? 0), vz: +(i.vz ?? 0).toFixed(1),
      ...(i.holder != null ? { holder: i.holder } : {}) })),
    energy: [...arena.energy, ...(arena.ownEnergy ?? [])].filter((i) => i.inFlight).map((i) => ({ slot: i.slot,
      name: i.name, side: i.group === arena.me.team ? 'ours' : 'foe', state: 'flying',
      range: Math.round(i.range), dx: Math.round(i.dx), dz: Math.round(i.dz), dy: Math.round(i.dy), closing: !!i.closing,
      hostile: !!i.hostile, speed: Math.round(i.speed ?? 0), vz: +(i.vz ?? 0).toFixed(1), hp: i.hp })),
    walls: (arena.walls ?? []).map((w) => ({ slot: w.slot, name: w.name, field: !!w.field,
      range: Math.round(w.range), dx: Math.round(w.dx), dz: Math.round(w.dz), dy: Math.round(w.dy) })),
  };
}
const INPUT_PROOF_TICKS = 90;
const KEY_STATES = new Set([1, 2, 3, 4, 5, 7]);
const DECIDED_TICKS = 90;
const ROLL_OWNS_MS = 1000;

const loopSets = new Map();
const LOOP_FALL_CLEAR = 100;
const LOOP_REACH_SLACK = 25;
function inMpLoop(frames, id, frame) {
  if (!frames) return false;
  let set = loopSets.get(id);
  if (!set) {
    set = new Set();
    for (const [i, f] of Object.entries(frames)) {
      if (!(f?.mp < 0 && f.transitions?.d != null)) continue;
      const seen = [];
      for (let n = Number(i); frames[n] && !seen.includes(n) && seen.length < 30; n = Math.abs(frames[n].next ?? 0)) seen.push(n);
      seen.forEach((n) => set.add(n));
    }
    loopSets.set(id, set);
  }
  return set.has(frame);
}

const isAttack = (a) => a.startsWith('special_') || ['dash_attack', 'run_attack', 'jump_attack', 'punch'].includes(a);
const isTrackedAttack = (a) => isAttack(a) || ['shoot', 'punch_held', 'throw_forward', 'throw_backward'].includes(a)
  || a.startsWith('then_');
const DOWN = new Set(['knocked_down', ...REELING, 'broken_guard']);
const OWN_MOVE = new Set(['winding_up_attack', 'attacking', 'recovering', 'shooting', 'landing',
                          'skidding', 'picking_up', 'throwing']);
function offPanel(withheld = [], options) {
  const seen = new Map();
  for (const w of withheld) {
    if (w.option in options || seen.has(w.option)) continue;
    seen.set(w.option, shortReason(w));
  }
  return [...seen].map(([option, because]) => ({ option, because }));
}
const SHORT_REASON = {
  mp: (w) => `${w.because.match(/\d+/)?.[0] ?? ''} MP`, close: () => 'too close',
  offScreen: () => 'off screen',
  executor: () => 'can\'t from here', targetDown: () => 'enemy down',
  needs: () => 'nothing to act on',
};
const shortReason = (w) => SHORT_REASON[w.rule]?.(w) ?? w.because.split(/[,:(]/)[0].trim();

async function gameHeldKeys(cdp) {
  try {
    const { vars } = await cdp.scopeVars();
    const id = vars.find((p) => p.name === 'XELe')?.value?.objectId;
    if (!id) return null;
    const r = await cdp.send('Runtime.callFunctionOn', { objectId: id, returnByValue: true,
      functionDeclaration: 'function () { return Object.keys(this.Z0 || {}).filter((k) => this.Z0[k]); }' });
    return r.result?.result?.value ?? null;
  } catch { return null; }
}

export async function runLoop({ cdp, pool, kb, run, name, policy, overlay, hz = 30, noSync = false,
                               decideEveryMs = DECIDE_EVERY_MS, seconds = 120, onTick, keys,
                               staleMs = STALE_MS, verifyInput = true } = {}) {
  const inFlightMax = MAX_IN_FLIGHT;
  const period = 1000 / hz;
  const sync = typeof pool.next === 'function' && !noSync;
  const timing = { gap: [], wait: [], work: [] };
  let lastT0 = 0;
  let until = Date.now() + seconds * 1000;

  let tick = 0;
  let action = 'wait';
  let source = 'idle';
  let idleWhy = 'no answer yet';
  let prevKeys = [];
  let stance = null;
  let burst = null;
  let inFlight = [];
  const unlogged = new Set();
  let appliedMs = 0;
  let planned = null;
  let plannedFor = null;
  let lastAsk = 0;
  let lastDoing = null;
  let lastFoe = null;
  let changePending = false;
  let lastFlying = new Set();
  let wasFalling = false;
  let fallSince = 0;
  let flipped = false;
  let landing = null;
  let landingTappedFor = -1;
  let flipAsked = false;
  const windowAsked = new Map();
  let lastGuard = 0;
  let lastLandingTick = -2;
  let shown = { policy: policy.name, model: policy.model ?? null };
  let fatal = null;
  let forceDraw = false;
  let deadStreak = 0;
  let loneWalk = 0;
  let confirmedDead = false;
  let noEnemyStreak = 0;
  let idleTicks = 0;
  const counts = { ticks: 0, decisions: 0, misses: 0, reflexes: 0, stale: 0, bursts: 0, dead: 0,
                   defused: 0, unstuck: 0, outcome: 'time',
                   control: { ticks: {}, presses: {} }, foes: {} };
  const controlOf = (src, reflexNow, struck) => (src === 'reflex' ? `reflex:${reflexNow?.kind ?? 'other'}`
    : src === policy.name ? (struck ? 'block_strike' : 'model') : src);

  const isLive = createLiveness();
  const heldTracker = createHeldTracker();
  const motionTracker = createItemMotion();
  const energyTracker = createItemMotion({ slack: ENERGY_SLACK });
  const ownEnergyTracker = createItemMotion({ slack: ENERGY_SLACK });
  const depthTrend = createDepthTrend();
  const coverage = createCoverage();
  const reflexFor = createReflex();
  const jumpClock = createJumpClock();

  let profile = profileFor(name);
  if (!profile) throw new Error(`no derived profile for ${name} — rebuild build/_profiles.json`);
  const stageWidth = await readStageWidth(cdp);
  const stageDepth = await readStageDepth(cdp);
  counts.stageWidth = stageWidth;

  let rollUntil = 0;
  let standing = null;
  let deferred = null;
  let answered = null;
  let actionAskedAt = null;
  let gripSince = 0, wasHolding = false;
  let holdPunches = 0, holdFrame = null;
  let moveTarget = null;
  const receipts = createReceipts();
  const attackReceipts = createAttackReceipts();
  counts.attackReceipts = attackReceipts.counts;
  let previousAttackFrame = null;
  let trackedAction = null;
  let freshExec = false;
  let attackOf = null;
  let attackTick = 0;
  let pressedOf = -1;
  const pressed = () => {
    if (attackOf && pressedOf !== attackTick) { pressedOf = attackTick; counts.attacksPressed = (counts.attacksPressed ?? 0) + 1; }
  };
  let released = false;
  let lastMyHp = null;
  const settingUp = (now) => !!attackOf && attackOf === action && source === policy.name && pressedOf !== attackTick
    && now - attackTick < SETUP_HOLD_TICKS && !released;
  let inputProven = !verifyInput;
  let pressedTicks = 0;
  let latencyMs = null;
  const attackCode = (keys ?? P4_KEYS).attack;
  const contextCounter = createInvalidationCounter();
  const ROLLING = (frame) => frame >= 102 && frame <= 107;
  let paused = false;
  let pausedAtMs = 0;
  const fromPage = (res) => {
    if (!res) return;
    for (const n of res.notes ?? []) run?.note({ tick, text: n.text });
    paused = !!res.paused;
  };

  while (Date.now() < until) {
    if (fatal) { counts.outcome = 'error'; counts.error = String(fatal.message ?? fatal); break; }
    if (paused) {
      if (!pausedAtMs) {
        pausedAtMs = Date.now();
        for (const request of inFlight) request.superseded = true;
        await kb.releaseAll();
      }
      fromPage(await overlay?.update({ ...shown, paused: true }, { force: true }));
      if (!paused) {
        until += Date.now() - pausedAtMs;
        pausedAtMs = 0;
        lastAsk = 0;
        await kb.releaseAll();
      } else {
        await new Promise((r) => setTimeout(r, 100));
      }
      continue;
    }

    const tWait = performance.now();
    const live = sync ? await pool.next() : await pool.read();
    const rawHits = live?.hits ?? [];
    if (live?.hasHits) counts.hitReceipts = true;
    const t0 = performance.now();
    if (lastT0) timing.gap.push(t0 - lastT0);
    lastT0 = t0;
    timing.wait.push(t0 - tWait);
    const arena = readArena(live, { name, isLive, heldTracker, motionTracker, energyTracker, ownEnergyTracker,
                                    stageWidth, stageDepth });
    tick++; counts.ticks++;
    depthTrend(arena);
    coverage.observe(live, arena, tick);

    if (!arena) { await kb.releaseAll(); if (!sync) await pace(t0, period); continue; }
    kb.facing = arena.me.facing;
    kb.gameKeys = arena.me.keyHistory;
    kb.edge = !stageDepth ? null : arena.me.z > stageDepth.bottom - 30 ? 'bottom'
      : arena.me.z < stageDepth.top + 30 ? 'top' : null;
    if (framesFor(arena.me.id)?.[arena.me.frame]?.state === 1 && !kb.holdsDirection()) {
      if (++loneWalk === 5) {
        (counts.stuckKeys ??= []).push({ tick, held: await gameHeldKeys(cdp) });
        await kb.unstick(); counts.unstuck++;
      }
    } else loneWalk = 0;
    if (arena.me.name !== profile.name) profile = profileFor(arena.me.name) ?? profile;

    if (!arena.me.alive) {
      deadStreak++;
      await kb.releaseAll();
      const deadHits = rawHits.length ? enrichHitReceipts(rawHits, { live, arena, castOf: receipts.castOf }) : [];
      if (!confirmedDead && deadStreak < DEAD_CONFIRM_TICKS) {
        run?.tick({ tick, dying: true, ...observed(arena), ...(deadHits.length && { hits: deadHits }) });
      }
      if (deadStreak >= DEAD_CONFIRM_TICKS || confirmedDead) {
        confirmedDead = true;
        counts.dead++;
        if (counts.dead >= DECIDED_TICKS) { counts.outcome = 'lost'; break; }
        run?.tick({ tick, dead: true, ...(deadHits.length && { hits: deadHits }) });
        fromPage(await overlay?.update({ ...shown, dead: true, action, source, counts,
          hp: arena.me.hp, hpMax: arena.me.hpMax, mp: arena.me.mp, darkHp: arena.me.darkHp }));
      }
      if (!sync) await pace(t0, period);
      continue;
    }
    deadStreak = 0;
    noEnemyStreak = arena.threats.length ? 0 : noEnemyStreak + 1;
    for (const name of new Set(arena.threats.map((t) => t.name))) counts.foes[name] = (counts.foes[name] ?? 0) + 1;
    if (noEnemyStreak >= DECIDED_TICKS) { counts.outcome = 'won'; break; }
    const over = !!arena.foesDown;
    if (over) counts.foesDownTicks = (counts.foesDownTicks ?? 0) + 1;

    const nowMs = Date.now();
    const myDoing = doing(arena.me);
    const airTicks = jumpClock(arena, tick);
    for (const t of arena.threats) { const at = airTicks(t.slot); if (at != null) t.airTicks = at; }

    // Event detection runs before reflex takeover and before any consumer of settled replies.
    let epoch = contextCounter.observeArena(arena, myDoing);

    let reflex = reflexFor(arena, { profile });
    if (over && reflex && !DEFENCE.has(reflex.kind)) reflex = null;
    const holding = myDoing === 'holding_enemy';
    const holdStarted = holding && !wasHolding;
    if (holdStarted) { gripSince = nowMs; holdPunches = 0; }
    wasHolding = holding;
    if (arena.me.frame === HOLD_PUNCH_FRAME && holdFrame !== HOLD_PUNCH_FRAME) holdPunches++;
    holdFrame = arena.me.frame;
    if (NECK_HOLD.has(arena.me.frame)) arena.me.holdPunches = holdPunches;
    if (holdStarted && !GRIP_ACTIONS.has(action)) {
      action = 'wait'; source = 'idle'; stance = null; plannedFor = null; deferred = null; standing = null;
      idleWhy = 'the hold began';
    }
    if (reflex?.kind === 'fire_step' && isStampValid(answered, epoch, nowMs, staleMs)
        && !['wait', 'defend', 'punch', null, undefined].includes(answered.action)) reflex = null;
    if (reflex?.action === 'defend' && inMpLoop(framesFor(arena.me.id), arena.me.id, arena.me.frame)) reflex = null;
    if (nowMs < rollUntil) {
      const running = myDoing === 'running';
      const dodge = reflex?.action?.startsWith('dodge_') && !running && !ROLLING(arena.me.frame);
      const block = reflex?.thrown && reflex.action === 'defend' && reflex.eta <= 3 && !ROLLING(arena.me.frame);
      if (dodge) rollUntil = 0;
      else if (!block) reflex = null;
    }
    const special = source === policy.name && planned?.busy?.();
    if (reflex?.action === 'defend' && reflex.thrown && special) reflex = null;
    const myFrames = framesFor(arena.me.id);
    const plainJump = PLAIN_JUMP.has(arena.me.frame) && action !== 'jump_attack' && !String(action).startsWith('special_')
      && !String(action).startsWith('then_');
    if (plainJump && !flipped) fallSince = nowMs;
    if (flipping(myFrames, arena.me) || plainJump) flipped = true;
    else if (arena.me.frame !== FLIP_LANDING) flipped = false;
    if (flipped) reflex = null;
    if (!flipped) flipAsked = false;
    const blockTook = myDoing === 'blocking' && (arena.me.guard ?? 0) > lastGuard;
    lastGuard = arena.me.guard ?? 0;

    epoch = contextCounter.observeReflex(reflex, source);
    if (reflex) {
      counts.reflexes++;
      deferred = null;
      plannedFor = null;
      action = reflex.action; source = 'reflex'; stance = null;
    }

    const rollPlanned = () => !!planAction('roll_away', { arena, profile, keys });
    const landed = inFlight.filter((r) => r.settled);
    if (landed.length) inFlight = inFlight.filter((r) => !r.settled);
    const usable = landed.filter((r) => !r.superseded);
    let newest = usable.findLast((r) => r.result?.action) ?? usable.at(-1);
    for (const r of landed) {
      if (r.superseded) continue;
      if (r === newest && r.askedAtMs > appliedMs) continue;
      if (r.result?.action) counts.overtaken = (counts.overtaken ?? 0) + 1;
      else counts.misses++;
      if (r === newest) newest = null;
    }

    if (newest) {
      const { result, askedAtMs, askedAt, rolling, epoch: askedEpoch } = newest;
      const tookMs = nowMs - askedAtMs;
      latencyMs = latencyMs == null ? tookMs : 0.8 * latencyMs + 0.2 * tookMs;
      if (result?.action) appliedMs = askedAtMs;
      if (!result?.action) {
        counts.misses++;
      } else if (nowMs - askedAtMs > staleMs) {
        counts.stale++;
      } else if (askedEpoch !== epoch) {
        counts.droppedDelayed = (counts.droppedDelayed ?? 0) + 1;
      } else {
        answered = { action: result.action, askedAtMs, askedAt, epoch: askedEpoch };
        idleTicks = 0;
        if (LANDINGS.has(result.action)) landing = { choice: result.action, askedAtMs, epoch: askedEpoch };
        else if (landing && askedAtMs > landing.askedAtMs) landing = null;

        if (result.action === 'roll_away' && rolling && action === 'roll_away') {
          counts.rollRepeats = (counts.rollRepeats ?? 0) + 1;
        } else if (result.action !== action && settingUp(tick)
                 && (result.answers?.action?.probabilities?.[action] ?? 0)
                   >= CLOSE_CALL * (result.answers?.action?.probabilities?.[result.action] ?? 1)) {
          counts.keptSetup = (counts.keptSetup ?? 0) + 1;
          standing = { action, askedAtMs, askedAt: actionAskedAt, epoch: askedEpoch }; deferred = null;
        } else if (result.action !== action && source === policy.name
                 && planned?.committed?.()) {
          deferred = standing = { action: result.action, askedAtMs, askedAt, epoch: askedEpoch };
          counts.deferred = (counts.deferred ?? 0) + 1;
        } else if (!(reflex?.thrown || reflex?.kind === 'block_swing')) {
          const ownFrames = framesFor(arena.me.id)?.[arena.me.frame]?.name;
          const ownMove = ownFrames ? renameMove(arena.me.name, ownFrames) : null;
          const finishing = result.action === action && source === policy.name
            && (planned?.busy?.() || planned?.committed?.() || (ownMove && action === `special_${ownMove}`));
          action = result.action; source = policy.name; stance = null;
          if (!finishing) actionAskedAt = askedAt;
          if (!finishing) { plannedFor = null; freshExec = true; }
          if (action === 'roll_away' && rollPlanned()) rollUntil = nowMs + ROLL_OWNS_MS;

          standing = { action, askedAtMs, askedAt: actionAskedAt, epoch: askedEpoch }; deferred = null;
        } else {
          standing = { action: result.action, askedAtMs, askedAt, epoch: askedEpoch }; deferred = null;
        }
      }
      shown = {
        ...shown,
        latencyMs: result?.latencyMs ?? null,
        model: result?.model ?? shown.model,
        confidence: result?.answers?.action?.confidence ?? null,
        probabilities: result?.answers?.action?.probabilities ?? null,
        followUps: Object.fromEntries(Object.entries(result?.answers ?? {})
          .filter(([k]) => k.startsWith('which_'))
          .map(([k, a]) => [k.slice('which_'.length), { probabilities: a.probabilities ?? {}, choice: a.choice }])),
      };
      forceDraw = true;
    }

    if (deferred && source === policy.name && !planned?.committed?.()) {
      if (isStampValid(deferred, epoch, nowMs, staleMs)) {
        action = deferred.action; stance = null;
        actionAskedAt = deferred.askedAt;
        plannedFor = null;
        if (action === 'roll_away' && rollPlanned()) rollUntil = nowMs + ROLL_OWNS_MS;
      } else if (nowMs - deferred.askedAtMs > staleMs) {
        counts.stale++;
      } else {
        counts.droppedDelayed = (counts.droppedDelayed ?? 0) + 1;
      }
      deferred = null;
    }

    if (!holding && GRIP_ACTIONS.has(action)) {
      action = 'wait'; source = 'idle'; stance = null; plannedFor = null; deferred = null;
      idleWhy = 'the hold ended';
    }

    if (!flipped && LANDINGS.has(action) && source === policy.name) {
      action = 'wait'; source = 'idle'; stance = null; plannedFor = null; idleWhy = 'landed'; lastAsk = 0;
    }

    if (!reflex && source === 'reflex') {
      if (isStampValid(standing, epoch, nowMs, staleMs)) {
        action = standing.action; source = policy.name; stance = null;
        actionAskedAt = standing.askedAt;
        plannedFor = null; freshExec = true;
        if (action === 'roll_away' && rollPlanned()) rollUntil = nowMs + ROLL_OWNS_MS;
      } else {
        if (standing) {
          if (nowMs - standing.askedAtMs > staleMs) counts.stale++;
          else counts.droppedDelayed = (counts.droppedDelayed ?? 0) + 1;
        }
        action = 'wait'; source = 'idle'; stance = null;
        plannedFor = null;
        idleWhy = standing
          ? (nowMs - standing.askedAtMs > staleMs ? 'answer too old' : 'answer invalidated after reflex')
          : 'no answer since the reflex';
      }
      standing = null;
    }
    if (over && !reflex) {
      action = 'wait'; source = 'idle'; stance = null; plannedFor = null; deferred = null; standing = null;
      idleWhy = 'every enemy is down';
    }
    attackReceipts.observe({ tick, frame: arena.me.frame, previousFrame: previousAttackFrame });
    previousAttackFrame = arena.me.frame;
    if (trackedAction && (source !== policy.name || action !== trackedAction)) {
      const reason = source === 'reflex' ? `reflex:${reflex?.kind ?? 'unknown'}`
        : DOWN.has(myDoing) ? 'interrupted_by_hit'
          : over ? 'opponents_down' : source === 'idle' ? `idle:${idleWhy}` : 'new_answer';
      attackReceipts.close(reason, tick);
      trackedAction = null;
    }
    const doingBefore = lastDoing;
    lastDoing = myDoing;
    const left = DOWN.has(myDoing) || OWN_MOVE.has(myDoing)
      ? ticksToEnd(framesFor(arena.me.id), arena.me.frame, arena.me.waiting ?? 0) : 0;
    const falling = canFlip(framesFor(arena.me.id), arena.me);
    if (falling && !wasFalling) fallSince = nowMs;
    const downFor = DOWN.has(myDoing) && !falling ? left : 0;
    const ownFor = OWN_MOVE.has(myDoing) && Number.isFinite(left) ? left : 0;
    const replyMs = latencyMs ?? REPLY_GUESS_MS;
    const lead = Math.ceil(replyMs * hz / 1000);
    const foe = arena.threats[0];
    const foeDoing = foe ? doing(foe) : null;
    const flyingNow = new Set(arena.flying.map((i) => i.slot));
    const win = over ? null : nextWindow(myFrames, arena.me.frame, arena.me.waiting ?? 0);
    for (const [k, until] of windowAsked) if (tick > until) windowAsked.delete(k);
    const linkLead = (l) => lead + 2 + (l.key.length > 1 ? 2 * PRESS_EVERY : 0);
    const dueLinks = (win?.links ?? []).filter((l) => l.startsIn <= linkLead(l) && !windowAsked.has(`${l.key}>${l.to}@${l.endFrame}`));
    const windowAsk = dueLinks.length > 0;
    const landTicks = flipping(myFrames, arena.me) || (flipped && PLAIN_JUMP.has(arena.me.frame)) ? landsIn(arena.me) : null;
    const flipAsk = flipped && !flipAsked && (landTicks == null || landTicks <= lead + 2);
    if (flipAsk) flipAsked = true;
    const changeSeen = (!!foe && CHANGE_DOINGS.has(foeDoing)
        && !(lastFoe?.slot === foe.slot && CHANGE_DOINGS.has(lastFoe.doing)))
      || (!!foe && foeDoing === 'dizzy' && !(lastFoe?.slot === foe.slot && lastFoe.doing === 'dizzy'))
      || [...flyingNow].some((s) => !lastFlying.has(s))
      || (falling && !wasFalling)
      || holdStarted || flipAsk || blockTook || windowAsk;
    const changeNow = changeSeen || changePending;
    lastFoe = foe ? { slot: foe.slot, doing: foeDoing } : null;
    lastFlying = flyingNow;
    wasFalling = falling;
    const budgetOk = (policy.readyInMs?.() ?? 0) <= 0;
    const ownOk = ownFor <= lead || (win?.links ?? []).some((l) => l.startsIn <= linkLead(l));
    const dropped = changeNow && inFlight.length >= inFlightMax && !burst
      && downFor <= lead && ownOk && budgetOk
      ? supersedeRequest(inFlight) : null;
    if (dropped) {
      counts.superseded = (counts.superseded ?? 0) + 1;
    }
    const gapMs = Math.max(decideEveryMs, replyMs / inFlightMax);
    if (lastMyHp != null && arena.me.hp < lastMyHp) released = true;
    lastMyHp = arena.me.hp;
    const setupHold = settingUp(tick);
    const due = inFlight.length < inFlightMax && !burst && !over
      && (changeNow || (!setupHold && Date.now() - lastAsk >= gapMs));
    if (setupHold && !changeNow && inFlight.length < inFlightMax && Date.now() - lastAsk >= gapMs) {
      counts.setupHolds = (counts.setupHolds ?? 0) + 1;
    }
    if (due && downFor > lead) counts.downWaits = (counts.downWaits ?? 0) + 1;
    if (due && !ownOk) counts.ownWaits = (counts.ownWaits ?? 0) + 1;
    if (due && downFor <= lead && ownOk && !budgetOk) counts.budgetWaits = (counts.budgetWaits ?? 0) + 1;
    changePending = changeNow;
    if (due && downFor <= lead && ownOk && budgetOk) {
      lastAsk = Date.now();
      changePending = false;
      for (const l of dueLinks) windowAsked.set(`${l.key}>${l.to}@${l.endFrame}`, tick + l.startsIn + l.lasts);
      if (changeNow) counts.changeAsks = (counts.changeAsks ?? 0) + 1;
      arena.answerTicks = lead;
      const explain = {};
      const arenaAt = JSON.parse(JSON.stringify(arena));
      const options = offer(arena, profile, explain);
      shown = { ...shown, options: Object.keys(options), withheld: offPanel(explain.withheld, options) };
      forceDraw = true;
      const questions = policy.questions(options, arena);
      const { schema, questions: asked } = run?.useSchema(questions) ?? {};
      const askedAt = tick;
      const record = { settled: false, askedAt, askedAtMs: nowMs, epoch, result: null, onChange: changeNow,
                       rolling: action === 'roll_away' && source === policy.name && nowMs < rollUntil };
      inFlight.push(record);
      counts.decisions++;
      const logged = policy.decide({ arena, options, questions }).then((result) => {
        record.result = result; record.settled = true;
        run?.judgement({
          tick: askedAt, schema, questions: asked, criteria: { action: options }, withheld: explain.withheld, gates: explain.gates,
          state: result?.state, answers: result?.answers, latencyMs: result?.latencyMs, evalMs: result?.evalMs,
          usage: result?.usage, requestId: result?.requestId, model: result?.model, source: policy.name,
          action: result?.action, miss: result?.miss ?? undefined, superseded: record.superseded, arena: arenaAt,
        });
      }).catch((error) => {
        record.settled = true;
        run?.judgement({ tick: askedAt, schema, source: policy.name, error });
        fatal = error;
      }).finally(() => unlogged.delete(logged));
      unlogged.add(logged);
    }

    const steadyShot = (hold, a, me) => {
      if (me !== 'shooting') return hold;
      const dz = targetOf(a, moveTarget)?.dz ?? 0;
      const { up, down } = keys ?? P4_KEYS;
      const toward = dz > BOT.HIT_Z ? down : dz < -BOT.HIT_Z ? up : null;
      return hold.filter((k) => (k !== up && k !== down) || k === toward);
    };
    const steerLane = (hold, a) => steerAt(hold, a, keys ?? P4_KEYS, moveTarget);
    const heldFrame = framesFor(arena.me.id)?.[arena.me.frame];
    const loopTarget = targetOf(arena, moveTarget);
    const loopMove = heldFrame?.mp < 0 && heldFrame.transitions?.d != null
      ? findSpecial(profile, `special_${renameMove(arena.me.name, heldFrame.name)}`) : null;
    const loopReach = loopMove?.range ?? loopMove?.reach ?? null;
    const heldEnd = !burst && !!loopMove && !!loopTarget
      && (loopTarget.doing === 'knocked_down' || (loopTarget.frame >= 180 && loopTarget.frame <= 191 && loopTarget.gap >= LOOP_FALL_CLEAR)
        || (loopReach != null && loopTarget.gap > loopReach + LOOP_REACH_SLACK && (loopTarget.xComing ?? 0) < 0));
    if (landing && !isStampValid(landing, epoch, nowMs, staleMs)) {
      if (nowMs - landing.askedAtMs > staleMs) counts.stale++;
      else counts.droppedDelayed = (counts.droppedDelayed ?? 0) + 1;
      landing = null;
    }
    const landingNow = flipped && !burst && !action.startsWith('then_')
      ? (landingKeys(framesFor(arena.me.id), arena.me) && landing && landing.askedAtMs >= fallSince ? landing.choice : 'none') : null;
    if (landingNow) {
      counts.landings = counts.landings ?? {};
      if (arena.me.frame === FLIP_LANDING && lastLandingTick !== tick - 1) counts.landings[landingNow] = (counts.landings[landingNow] ?? 0) + 1;
      if (arena.me.frame === FLIP_LANDING) lastLandingTick = tick;
      const done = landingTappedFor === fallSince;
      const step = landingNow === 'none' || done ? { hold: [] } : landingStep(landingNow, arena, keys ?? P4_KEYS);
      await kb.hold(step.hold);
      for (const code of step.tap ?? []) await kb.tap(code);
      if (step.tap?.length) landingTappedFor = fallSince;
    } else if (heldEnd) {
      counts.heldEnds = (counts.heldEnds ?? 0) + 1;
      await kb.hold([]);
      await kb.tap((keys ?? P4_KEYS).defend);
    } else if (!burst && inMpLoop(framesFor(arena.me.id), arena.me.id, arena.me.frame)) {
      counts.loopHolds = (counts.loopHolds ?? 0) + 1;
      await kb.hold(steerLane([], arena));
    } else if (!burst && heldFrame?.name === 'teleport') {
      counts.teleportWaits = (counts.teleportWaits ?? 0) + 1;
      await kb.hold([]);
    } else if (!burst) {
      if (source !== policy.name || !isAttack(action)) attackOf = null;
      else if (plannedFor !== action) {
        if (attackOf !== action) { attackTick = tick; released = false; counts.attacksChosen = (counts.attacksChosen ?? 0) + 1; }
        attackOf = action;
      }
      if (plannedFor !== action) {
        planned = planAction(action, { arena, profile, keys });
        if (source === policy.name && isTrackedAttack(action)) {
          const move = action.startsWith('special_') ? findSpecial(profile, action)
            : action === 'punch_held' ? { entry: HOLD_PUNCH_FRAME }
              : ['shoot', 'punch'].includes(action) ? profile.basicAttack
                : profile.moves?.find((m) => m.name === action);
          attackReceipts.begin({ action, judgementTick: actionAskedAt, tick, entry: move?.entry, frames: myFrames });
          trackedAction = action;
          if (!planned) { attackReceipts.close('no_plan', tick); trackedAction = null; }
        }
        moveTarget = arena.threats?.[0]?.slot ?? null;
        plannedFor = action;
        idleTicks = 0;
      }
      const plan = planned;
      if (plan?.kind === 'burst') {
        counts.bursts++;
        plannedFor = null;
        const move = findSpecial(profile, action);
        const triggerKey = move?.input?.endsWith('j') ? (keys ?? P4_KEYS).jump : attackCode;
        const burstKeys = observeBurstKeys(kb, triggerKey, (key) => {
          attackReceipts.trigger({ tick, key });
          pressed();
        });
        burst = kb.hold([]).then(() => plan.run(burstKeys)).finally(() => { burst = null; });
      } else if (plan?.kind === 'stance') {
        stance = plan.step;
        const step = stance(aimedArena(arena, moveTarget), { down: kb.unseen, before: doingBefore });
        if (step.short && source === policy.name) {
          attackReceipts.close('short_mp', tick); trackedAction = null;
          counts.shortDrops = (counts.shortDrops ?? 0) + 1;
          action = 'wait'; source = 'idle'; stance = null; plannedFor = null; idleWhy = 'short of MP for it';
          lastAsk = 0; released = true;
        }
        if (step.run) await kb.quickDouble(step.run);
        await kb.hold(steerLane(steadyShot(step.hold ?? [], arena, myDoing), arena), { again: !!plan.runs });
        let triggerSent = false;
        for (const code of step.tap ?? []) {
          const beforeDispatch = kb.dispatchCount?.(code);
          const sent = await kb.tap(code, undefined, { intended: !!step.special, again: !!plan.runs || !!step.special });
          const dispatched = beforeDispatch == null ? sent : kb.dispatchCount(code) > beforeDispatch;
          if (dispatched && (step.trigger === code || (!step.special && code === attackCode))) triggerSent = true;
          if (dispatched && (step.trigger === code || (!step.special && code === attackCode))) {
            attackReceipts.trigger({ tick, key: code, entry: step.entry });
          }
          if (!sent && step.turn) break;
        }
        const empty = !step.hold?.length && !step.tap?.length;
        if (triggerSent) pressed();
        if (empty && source === policy.name && action !== 'wait' && !plan.busy?.()
            && !DOWN.has(myDoing) && !OWN_MOVE.has(myDoing)) {
          if (++idleTicks >= IDLE_REASK_TICKS) { lastAsk = 0; idleTicks = 0; released = true; }
        } else idleTicks = 0;
      } else {
        await kb.hold([]);
      }
    }

    const logged = source;
    const control = controlOf(logged, reflex, false);
    const keysNow = kb.stats.down;
    const pressedNow = keysNow.filter((k) => !prevKeys.includes(k)).length;
    prevKeys = [...keysNow];
    counts.control.ticks[control] = (counts.control.ticks[control] ?? 0) + 1;
    if (pressedNow) counts.control.presses[control] = (counts.control.presses[control] ?? 0) + pressedNow;
    const ownProj = [...(arena.ownEnergy ?? []),
      ...(arena.items ?? []).filter((i) => i.group === arena.me.team && i.inFlight && !i.carried)];
    const allProj = [...(arena.ownEnergy ?? []), ...(arena.energy ?? []),
      ...(arena.items ?? []).filter((i) => i.inFlight && !i.carried)];
    const receipt = receipts.step({ action, by: control, fresh: freshExec, target: moveTarget, keys: keysNow,
      ownSlots: ownProj.map((e) => e.slot), liveSlots: allProj.map((e) => e.slot), projectiles: allProj });
    const hits = rawHits.length ? enrichHitReceipts(rawHits, { live, arena, castOf: receipts.castOf }) : [];
    freshExec = false;
    const attackEvents = attackReceipts.drain();
    run?.tick({
      tick,
      ...observed(arena),
      action, source: logged,
      ...(deferred && { deferred: deferred.action }),
      ...(source === 'reflex' && standing && { waiting: standing.action }),
      ...(logged === 'idle' && { idle: idleWhy, asksOut: inFlight.length }),
      ...(landingNow && { landing: landingNow }),
      ...(planned?.as && plannedFor === action && { as: planned.as }),
      ...(downFor > 0 && { downFor: Number.isFinite(downFor) ? downFor : -1 }),
      ...(ownFor > 0 && { ownFor }),
      reflex: reflex?.reason ?? null,
      ...(reflex?.kind && { reflexKind: reflex.kind }),
      keys: kb.stats.down,
      exec: receipt.exec, pressed: receipt.pressed,
      ...(attackEvents.length && { attackEvents }),
      ...(Object.keys(receipt.owners).length && { cast: receipt.owners }),
      ...(hits.length && { hits }),
    });
    if (!inputProven) {
      if (KEY_STATES.has(framesFor(arena.me.id)?.[arena.me.frame]?.state)) inputProven = true;
      else if (kb.stats.down.length && ++pressedTicks >= INPUT_PROOF_TICKS) {
        fatal = new Error(`input never reached the game: ${pressedTicks} ticks with keys down and no walking, attacking, jumping or blocking frame`);
      }
    }
    const near = arena.threats[0];
    fromPage(await overlay?.update({
      ...shown, action, source, counts, reflex: reflex?.reason ?? null,
      hp: arena.me.hp, darkHp: arena.me.darkHp, hpMax: arena.me.hpMax, mp: arena.me.mp,
      nearest: near ? { name: near.name, distance: bucketRange(near.gap), doing: near.doing, vulnerable: near.vulnerable, helpless: near.helpless } : null,
      threat: arena.flying[0]
        ? { name: arena.flying[0].name, distance: bucketRange(arena.flying[0].range) } : null,
      input: kb.input,
    }, { force: forceDraw }));
    forceDraw = false;

    onTick?.({ tick, arena, action, source });

    timing.work.push(performance.now() - t0);
    if (!sync) await pace(t0, period);
  }
  const most = Math.max(0, ...Object.values(counts.foes));
  attackReceipts.close('run_ended', tick);
  const finalAttackEvents = attackReceipts.drain();
  if (finalAttackEvents.length) counts.attackReceipts.finalEvents = finalAttackEvents;
  counts.vs = Object.keys(counts.foes).filter((n) => counts.foes[n] >= 0.2 * most).join(', ') || null;
  counts.timing = summarise(timing);
  counts.coverage = coverage.report();

  await kb.releaseAll();
  await Promise.race([Promise.allSettled([...unlogged]), new Promise((r) => setTimeout(r, LAST_ASKS_MS))]);
  fromPage(await overlay?.update({ ...shown, counts }, { force: true }));
  counts.defused = kb.stats.defused ?? 0;
  counts.heldBack = kb.stats.heldBack ?? 0;
  return counts;
}

function summarise({ gap, wait, work }) {
  const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.floor((s.length - 1) * p)].toFixed(1) : null; };
  const mean = gap.length ? gap.reduce((a, b) => a + b, 0) / gap.length : null;
  return { hz: mean ? +(1000 / mean).toFixed(1) : null,
           gapMs: { p50: pct(gap, 0.5), p90: pct(gap, 0.9), p99: pct(gap, 0.99) },
           waitMs: { p50: pct(wait, 0.5), p90: pct(wait, 0.9) },
           workMs: { p50: pct(work, 0.5), p90: pct(work, 0.9), p99: pct(work, 0.99) } };
}

async function pace(t0, period) {
  const left = period - (performance.now() - t0);
  if (left > 0) await new Promise((r) => setTimeout(r, left));
}
