
import { readArena, doing, createLiveness, createHeldTracker, createItemMotion, createDepthTrend, createJumpClock, ENERGY_SLACK, createLogObservation, arenaForLog } from '../state/arena.mjs';
import { createCoverage } from '../telemetry/coverage.mjs';
import { createGameTelemetry } from '../telemetry/summary.mjs';
import { profileFor, framesFor, REELING } from '../lf2data/tables.mjs';
import { ticksToEnd, nextWindow, BODY_HALF, mpLoopFrames, drainFrames, findLink } from '../lf2data/frames.mjs';
import { renameMove } from '../lf2data/move-names.mjs';
import { targetOf, aimedArena } from './steer.mjs';
import { createReceipts, createAttackReceipts, createCastTracker, createControlLog } from './receipts.mjs';
import { enrichHitReceipts, objectMoveName, logObjectTelemetry, logObjectId, firedByMove } from './hitlog.mjs';
import { P4_KEYS } from './keyboard.mjs';
import { planAction, findSpecial, landingStep, closeStopFor } from './actions.mjs';
import { createReflex, laneDanger, incoming, hostileArrivals } from './reflex.mjs';
import { PRESS_EVERY, BOT, attackReach } from '../state/bot.mjs';
import { offer } from './policies.mjs';
import { GRIP_ACTIONS, HOLD_PUNCH_FRAME, NECK_HOLD, canFlip, flipping, landingKeys, landsIn, FLIP_LANDING, inTheAir,
  landingDue, ticksToFlip, gripThrowOpen, JUMP_AIR_FRAME } from '../state/options.mjs';
import { stageWidth as readStageWidth, stageDepth as readStageDepth } from './setup.mjs';
import { bucketRange } from '../lf2data/profile.mjs';

export const STALE_MS = 250;
// Setup hold (the owner, 12-11, after council lf2-final-review round 3): while a special picked by the model has not
// sent its first key yet, a different answer waits, for at most this many ticks from the pick. It ends at the first
// key, when we are hit or a reflex takes the keys (epoch), or when the plan is gone. 39 student runs 12-05..12-11
// (scripts/setup-ticks.py): of the specials that started, 90% sent the first key within 6 ticks, 95% within 10, 99%
// within 15. The 15-tick hold removed in 7dd30eb also held off asking; this one only parks the answer.
export const SETUP_HOLD_TICKS = 10;
// A block answer parked behind a lining-up special is let through early when a hit is about to land (a shot within
// 6 ticks, a swing, a held item's included, within 3) and the new answer rates the special under half the block
// (Astra's review 12-15: ends 5% of holds, covers the 205 HP lost while a block waited, interrupts 1 special in 85;
// the owner, 12-16: "agreed"). Kept as a harness rule, not taught to the model, so these three numbers can be tuned
// after games (the owner, 12-19: "i'd like it maleable as if i found it not that good enough i can change the harness").
// Since L29 a swing counts only when its hit box can reach us (`incoming`).
const RELEASE_SHOT_TICKS = 6;
const RELEASE_SWING_TICKS = 3;
const RELEASE_BLOCK_MARGIN = 0.5;
export const hitClose = (arena) => !!incoming(arena, { within: RELEASE_SWING_TICKS })
  || (hostileArrivals(arena)[0] ?? Infinity) <= RELEASE_SHOT_TICKS;
const LAST_ASKS_MS = 350;
export const DECIDE_EVERY_MS = 33;
// One question at a time, end to end (AGENTS.md, the owner 12-05): never raise it or make it a flag without the
// owner's go; scripts/check-one-question.mjs fails if it changes.
export const MAX_IN_FLIGHT = 1;
export function supersedeRequest(inFlight) {
  const request = inFlight.find((r) => !r.settled && !r.onChange && !r.superseded);
  if (request) request.superseded = true;
  return request;
}
const REPLY_GUESS_MS = 55;
const IDLE_REASK_TICKS = 4;
const CHANGE_DOINGS = new Set(['winding_up_attack', 'attacking', 'shooting', 'dizzy']);
const LANDINGS = new Set(['land_roll', 'land_dash_away', 'land_dash_toward']);
const PLAIN_JUMP = new Set([212]);

// Late-answer rule (council lf2-r9 step 3): an answer counts as late only when
// it is over STALE_MS old, or the reflex took the keys, or we were hit. One
// record per answer: each settled answer lands in exactly one of the
// counts.used / counts.stale / counts.invalidated buckets below.
export function createInvalidationCounter() {
  let epoch = 0;
  let prevHp = null;
  let prevMeDown = false;
  let prevReflex = false;

  return {
    get epoch() { return epoch; },
    observeArena(arena, myDoing = doing(arena.me)) {
      const hp = arena.me.hp;
      const meDownNow = DOWN.has(myDoing);
      // The owner, 12-13 ("i'm against this change"): losing HP no longer drops the pending answer; being knocked down still does.
      const hit = !prevMeDown && meDownNow;
      prevHp = hp;
      prevMeDown = meDownNow;
      if (hit) epoch++;
      return epoch;
    },
    // The owner, 12-13: only a reflex's start drops answers asked before it; an answer asked while the reflex holds
    // the keys survives and takes them when the reflex ends, if it is at most STALE_MS old.
    observeReflex(reflex) {
      if (reflex && !prevReflex) epoch++;
      prevReflex = !!reflex;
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
function observed(arena, snapshot, casts) {
  const { objectOf, finish, observation, ...world } = snapshot;
  const lane = laneDanger(arena);
  const nearObject = lane && [...world.energy, ...world.items].find((o) => o.slot === lane.slot);
  const caster = lane?.what === 'throw' ? arena.threats.find((f) => f.slot === lane.slot) : null;
  const laneObject = nearObject?.move ?? (caster ? objectMoveName({ id: lane.id, frame: lane.frame, casterId: caster.id }) : null);
  const objectDetails = (o) => {
    if (!o) return null;
    const cast = casts.objectCast(o);
    const move = objectMoveName(o);
    return { ...logObjectTelemetry(o), parentObjectId: logObjectId(o.parentObjectId), move, name: move, kind: move, firedBy: firedByMove(o),
      spawnExecution: cast?.exec ?? null, castStartTick: cast?.tick ?? null };
  };
  const impactDetails = (h) => ({ ...h, hitterObjectId: logObjectId(h.hitterObjectId),
    victimObjectId: logObjectId(h.victimObjectId), hitterObject: objectDetails(h.hitterObject),
    victimObject: objectDetails(h.victimObject), hitterAfter: objectDetails(h.hitterAfter), victimAfter: objectDetails(h.victimAfter) });
  const impacts = observation.objectHits?.map(impactDetails) ?? [];
  const spawns = observation.spawns?.map(objectDetails) ?? [];
  return { ...world, activeMove: world.me.activeMove,
    engineTick: observation.engineTick ?? null, roundTick: observation.roundTick ?? null, afterMatch: observation.afterMatch ?? null,
    windowHidden: observation.windowHidden ?? null, windowFocused: observation.windowFocused ?? null,
    pageWasHidden: observation.pageWasHidden ?? null, pageWasUnfocused: observation.pageWasUnfocused ?? null,
    observedAtMs: observation.observedAtMs ?? null, instrumented: observation.instrumentation ?? false,
    ...(observation.instrumentationErrors?.length && { instrumentationErrors: observation.instrumentationErrors }),
    ...(observation.preStart && { preStart: { ...observation.preStart, objects: spawns, objectHits: impacts } }),
    ...(impacts.length && { objectHits: impacts }),
    ...(spawns.length && { spawns }),
    ...(observation.inputTransitions?.length && { inputTransitions: observation.inputTransitions }),
    lane: lane ? { dz: Math.round(lane.laneDz), eta: +lane.eta.toFixed(1), what: nearObject?.move ?? lane.what,
      rawWhat: lane.what, object: laneObject, alive: nearObject?.alive ?? true, slot: lane.slot, id: lane.id, frame: lane.frame } : null,
    items: world.items.map((i) => ({ ...i, side: sideOf(arena, i.group) })),
    energy: world.energy.filter((i) => i.alive !== false).map((i) => ({ ...i, side: i.group === arena.me.team ? 'ours' : 'foe' })),
    walls: (arena.walls ?? []).filter((w) => (w.hp ?? 1) > 0 && snapshot.objectOf(w.slot, w.id)?.alive !== false).map((w) => {
      const obj = snapshot.objectOf(w.slot, w.id);
      return { ...w, ...obj, side: w.ours ? 'ours' : 'foe', alive: (w.hp ?? 1) > 0 };
    }),
  };
}
const INPUT_PROOF_TICKS = 90;
const KEY_STATES = new Set([1, 2, 3, 4, 5, 7]);
const DECIDED_TICKS = 90;

function frameAllowsAction(frames, me, action, win) {
  const frame = frames?.[me.frame];
  if (!frame || (frame.name !== 'teleport' && !mpLoopFrames(frames).has(me.frame))) return true;
  if (action === 'defend') return !!frames[frame.transitions?.d];
  return action.startsWith('then_') && findLink(frames, win, action.slice(5), me.name)?.startsIn === 0;
}

const isAttack = (a) => a.startsWith('special_') || ['dash_attack', 'run_attack', 'jump_attack', 'punch'].includes(a);
const isTrackedAttack = (a) => isAttack(a) || ['shoot', 'punch_held', 'throw_forward', 'throw_backward'].includes(a)
  || a.startsWith('then_');
const DOWN = new Set(['knocked_down', ...REELING, 'broken_guard']);
const HELD = new Set(['caught', 'frozen']);
const OWN_MOVE = new Set(['winding_up_attack', 'attacking', 'recovering', 'shooting', 'landing',
                          'skidding', 'picking_up', 'throwing']);
// Whether a move, from its entry frame, opens a follow-up window (the same frame-table read as the live follow-up
// asks, `nextWindow`).
const followUpCache = new WeakMap();
function opensFollowUp(frames, entry) {
  if (!frames || entry == null) return false;
  let byEntry = followUpCache.get(frames);
  if (!byEntry) followUpCache.set(frames, byEntry = new Map());
  if (!byEntry.has(entry)) byEntry.set(entry, (nextWindow(frames, entry, 0)?.links?.length ?? 0) > 0);
  return byEntry.get(entry);
}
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
  let inFlight = [];
  const unlogged = new Set();
  let appliedMs = 0;
  let planned = null;
  let plannedFor = null;
  // A started special that moves along the lanes keeps steering onto his line through its MP loop frames and after a
  // new answer replaces it, while its frames play (the owner, 12-13: steering "brought back"; actions.mjs `steered`).
  let steering = null;
  // Every answer dropped this tick, with why (the owner, 12-17 note 2: more logging, no change to play). Written on the
  // tick row as `drops`; `askedAt` names the question (its judgement row's tick).
  let drops = [];
  let answerEvents = [];
  const pendingDispositions = new Map();
  const finishedDispositions = new Set();
  let logLock = null;
  const disposition = (entry, status, why = null) => {
    if (entry?.askedAt == null || finishedDispositions.has(entry.askedAt)) return;
    if (status === 'applied' && logLock === 'transform') { status = 'ignored'; why = logLock; }
    const event = { askedAt: entry.askedAt, tick, status, why };
    answerEvents.push(event);
    run?.disposition?.(event);
    if (status === 'deferred') pendingDispositions.set(entry.askedAt, entry);
    else { pendingDispositions.delete(entry.askedAt); finishedDispositions.add(entry.askedAt); }
  };
  const logObservation = createLogObservation();
  let lastWorld = null, lastReceipt = null, latestAnswer = null, moveTriggeredBy = null, priorPose = null, priorFrame = null;
  const casts = createCastTracker();
  const recentPresses = [];
  const bindings = keys ?? P4_KEYS;
  const controlLog = createControlLog(bindings, policy.name);
  const keyLog = (held, reflex, world, hits, src, dispatchedKeys = []) => controlLog.observe({
    tick, held, reflex, me: world.me, hits, source: src, dispatched: dispatchedKeys,
  });
  const logHits = (raw, live, arena, snapshot) => {
    const enriched = enrichHitReceipts(raw, { live, arena, castOf: receipts.castOf, objectOf: snapshot.objectOf,
      castTracker: live.observation ? casts : null, previousMe: controlLog.previousMe,
      previousKeys: controlLog.previousKeys, defendKey: bindings.defend });
    const hits = enriched.filter((h) => h.kind !== 'heal');
    const selfEffects = enriched.filter((h) => h.kind === 'heal');
    return { hits, ...(selfEffects.length && { selfEffects }) };
  };
  const lastDispatch = new Map(), keySources = new Map();
  const moveEvidence = (world) => {
    const pose = `${world.me.id}:${world.activeMove}`;
    const move = profileFor(world.me.name)?.moves?.find((m) => m.name === world.activeMove);
    const transition = world.inputTransitions?.findLast((e) => e.slot === world.me.slot) ?? null;
    if (pose !== priorPose || (move?.entry === world.me.frame && priorFrame !== world.me.frame && transition?.to === move.entry)) {
      const prior = recentPresses.at(-1);
      const sources = [...new Set([...keySources.values(), ...recentPresses.filter((p) => p.tick === prior?.tick)])];
      const wanted = prior?.action?.replace(/^(special_|then_)/, '');
      const special = move?.category === 'special';
      moveTriggeredBy = prior && tick - prior.tick <= 10 && (special || transition || wanted === world.activeMove || wanted === 'throw_forward' || wanted === 'throw_backward') ? {
        ...prior, sources, kind: special && wanted !== world.activeMove ? 'key_history' : 'recent_input',
        keyHistory: world.me.keyHistory, transition, inferred: true,
      } : { kind: special && transition ? 'key_history' : 'unobserved', tick, keyHistory: world.me.keyHistory, transition, inferred: true };
      priorPose = pose;
    }
    priorFrame = world.me.frame;
    return moveTriggeredBy;
  };
  const rememberInput = (control, receipt, currentAction, currentSource, currentKeys) => {
    const dispatched = Object.values(keys ?? P4_KEYS).filter((code) => {
      const count = kb.dispatchCount?.(code) ?? (currentKeys.includes(code) ? 1 : 0);
      const changed = count > (lastDispatch.get(code) ?? 0);
      lastDispatch.set(code, count);
      return changed;
    });
    if (dispatched.length) {
      const input = { tick, source: currentSource, control, action: currentAction, keys: dispatched, exec: receipt.exec.id, askedAt: actionAskedAt };
      recentPresses.push(input);
      casts.input({ ...input, trigger: dispatched.includes(bindings.attack) || dispatched.includes(bindings.jump) }, lastWorld?.engineTick);
      for (const code of dispatched) keySources.set(code, input);
    }
    for (const code of keySources.keys()) if (!currentKeys.includes(code) && !dispatched.includes(code)) keySources.delete(code);
    while (recentPresses.length && tick - recentPresses[0].tick > 10) recentPresses.shift();
    return dispatched;
  };
  // Logging only (the owner, 12-19 "do it", the rest of L10): what the executor's plan did this tick (lining up onto
  // the enemy's line, braking a run, rolling from a run), and the idle spell after a reflex handed back with nothing
  // usable. No effect on play.
  let did = null;
  let reflexIdle = null;
  const dropAnswer = (e, why) => {
    if (finishedDispositions.has(e?.askedAt)) return;
    const pick = e?.result?.action ?? e?.action ?? e?.choice ?? null;
    disposition(e, why === 'replaced_by_reflex' ? 'replaced' : 'dropped', why);
    drops.push({ askedAt: e?.askedAt ?? null, ...(pick && { action: pick }), why,
      ...(e?.result?.miss && { miss: e.result.miss }) });
  };
  let lastAsk = 0;
  let lastDoing = null;
  let lastFoe = null;
  let changePending = false;
  let linkAsk = false;
  let lastFlying = new Set();
  let wasFalling = false;
  let wasHeld = false;
  let fallSince = 0;
  let flipped = false;
  let landing = null;
  let landingTappedFor = -1;
  let landingTappedChoice = null;
  let landingHold = [];
  let airSince = 0;
  let wasAirborne = false;
  let inJump = false;
  let lastFallRank = null;
  // The one-off questions of the menus of their own (ledger L23, the ask block below): the stretch (its start time)
  // each was last asked for, and the stretch whose question was already asked again once.
  const gateFor = { air: null, landing: null, fall: null, grip: null, gripPunch: null };
  const gateRetried = { air: null, landing: null, fall: null, grip: null, gripPunch: null };
  const windowAsked = new Map();
  const foeDownAt = new Map();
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
  const counts = { ticks: 0, decisions: 0, misses: 0, reflexes: 0, stale: 0, dead: 0,
                   defused: 0, unstuck: 0, outcome: 'time',
                   answers: { used: 0, stale: 0, invalidated: 0 },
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
  const telemetry = createGameTelemetry();
  const reflexFor = createReflex();
  const jumpClock = createJumpClock();

  let profile = profileFor(name);
  if (!profile) throw new Error(`no derived profile for ${name} — rebuild build/_profiles.json`);
  const stageWidth = await readStageWidth(cdp);
  const stageDepth = await readStageDepth(cdp);
  counts.stageWidth = stageWidth;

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
  let attackEpoch = -1;
  // A special the model picked is still lining up (no key sent yet), inside the setup hold.
  const settingUp = (now, ep) => source === policy.name && String(action).startsWith('special_') && plannedFor === action
    && attackOf === action && !!planned?.pending?.() && ep === attackEpoch && now - attackTick < SETUP_HOLD_TICKS;
  let pressedOf = -1;
  const pressed = () => {
    if (attackOf && pressedOf !== attackTick) { pressedOf = attackTick; counts.attacksPressed = (counts.attacksPressed ?? 0) + 1; }
  };
  let inputProven = !verifyInput;
  let pressedTicks = 0;
  let latencyMs = null;
  const attackCode = (keys ?? P4_KEYS).attack;
  const contextCounter = createInvalidationCounter();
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
    const live = sync ? await pool.next() : await pool.read(true);
    // The game left the fight screen (L27): nothing more is read, and the game ends here rather than spinning until
    // the time limit or reading fighters the menu has regrouped (a live foe read as an ally gave a false win). The
    // outcome comes from the last fight ticks: we were dying or dead, or no foe was left standing; else it is unknown.
    if (live?.screen != null && live.screen !== 0) {
      counts.outcome = confirmedDead || deadStreak > 0 ? 'lost' : noEnemyStreak > 0 ? 'won' : 'left_fight';
      await kb.releaseAll();
      if (lastWorld) {
        const { preStart, objectHits, spawns, inputTransitions, ...lastObserved } = lastWorld;
        run?.tick({ ...lastObserved, tick: tick + 1, phase: 'end_screen', observed: false, action: null, source,
          observedAtMs: live.observation?.observedAtMs ?? null, engineTick: live.observation?.engineTick ?? null,
          keys: [], keysOwner: null, pressed: [], ...keyLog([], null, lastObserved, [], source), windowHidden: live.observation?.windowHidden ?? null, windowFocused: live.observation?.windowFocused ?? null, pageWasHidden: live.observation?.pageWasHidden ?? null, pageWasUnfocused: live.observation?.pageWasUnfocused ?? null, exec: lastReceipt?.exec ?? null, latestAnswer, lockedReason: 'left_fight', menuWindow: null, askSuppressed: 'left_fight' });
      }
      break;
    }
    const rawHits = live?.hits ?? [];
    if (live?.hasHits) counts.hitReceipts = true;
    const t0 = performance.now();
    if (lastT0) timing.gap.push(t0 - lastT0);
    lastT0 = t0;
    timing.wait.push(t0 - tWait);
    const arena = readArena(live, { name, isLive, heldTracker, motionTracker, energyTracker, ownEnergyTracker,
                                    stageWidth, stageDepth });
    tick++; counts.ticks++;
    drops = [];
    answerEvents = [];
    did = null;
    depthTrend(arena);
    coverage.observe(live, arena, tick);

    if (!arena) { await kb.releaseAll(); if (!sync) await pace(t0, period); continue; }
    const activeCast = casts.observe(arena.me, live.observation ?? {}, tick, live, rawHits);
    const snapshot = logObservation(arena, live, tick, casts);
    const world = observed(arena, snapshot, casts);
    if (activeCast) { world.activeExecution = activeCast.exec; world.castStartTick = activeCast.tick; }
    if (!lastWorld && !world.preStart) world.preStart = { complete: false, firstObservedRoundTick: world.roundTick,
      hits: rawHits, objects: [...world.energy, ...world.items], objectHits: world.objectHits ?? [] };
    const openingHit = (h) => h.objectTelemetry ? { ...h, objectTelemetry: logObjectTelemetry(h.objectTelemetry) } : h;
    if (world.preStart) world.preStart = { ...world.preStart,
      selfEffects: world.preStart.hits?.filter((h) => h.kind === 'heal').map(openingHit) ?? [],
      hits: world.preStart.hits?.filter((h) => h.kind !== 'heal').map(openingHit) ?? [],
      objectsPresentAtFirstRead: [...world.energy, ...world.items],
      firstLoggedRoundTick: world.roundTick };
    world.moveTriggeredBy = moveEvidence(world);
    lastWorld = world;
    const phase = (live.observation?.afterMatch ?? 0) >= 144 ? 'end_screen'
      : (!arena.me.alive || arena.foesDown) ? 'ko_fall' : 'fight';
    const logFrame = framesFor(arena.me.id)?.[arena.me.frame];
    logLock = phase !== 'fight' ? 'ko' : logFrame?.name === 'transform' && !Object.values(logFrame.transitions ?? {}).some(Boolean) ? 'transform' : null;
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
      const keysBeforeRelease = [...kb.stats.down];
      await kb.releaseAll();
      const { hits: deadHits, selfEffects } = logHits(rawHits, live, arena, snapshot);
      const deadRow = { tick, ...world, phase, action: null, source: 'locked', latestAnswer, exec: lastReceipt?.exec ?? null, keys: [], keysOwner: null, pressed: [],
        lockedReason: 'ko', keysBeforeRelease, ...keyLog([], null, world, deadHits, 'locked'), ...(selfEffects && { selfEffects }), menuWindow: null, askSuppressed: 'ko', ...(deadHits.length && { hits: deadHits }) };
      snapshot.finish();
      if (!confirmedDead && deadStreak < DEAD_CONFIRM_TICKS) {
        run?.tick({ ...deadRow, dying: true });
      }
      if (deadStreak >= DEAD_CONFIRM_TICKS || confirmedDead) {
        confirmedDead = true;
        counts.dead++;
        run?.tick({ ...deadRow, dead: true });
        if (counts.dead >= DECIDED_TICKS) { counts.outcome = 'lost'; break; }
        fromPage(await overlay?.update({ ...shown, dead: true, action, source, counts,
          hp: arena.me.hp, hpMax: arena.me.hpMax, mp: arena.me.mp, darkHp: arena.me.darkHp }));
      }
      if (!sync) await pace(t0, period);
      continue;
    }
    deadStreak = 0;
    noEnemyStreak = arena.threats.length ? 0 : noEnemyStreak + 1;
    for (const name of new Set(arena.threats.map((t) => t.name))) counts.foes[name] = (counts.foes[name] ?? 0) + 1;
    if (noEnemyStreak >= DECIDED_TICKS) {
      counts.outcome = 'won';
      const { hits, selfEffects } = logHits(rawHits, live, arena, snapshot);
      run?.tick({ tick, ...world, phase, action: null, source: 'locked', lockedReason: 'ko', keys: kb.stats.down, keysOwner: null, pressed: [],
        ...keyLog(kb.stats.down, null, world, hits, source), ...(selfEffects && { selfEffects }), menuWindow: null, askSuppressed: 'opponents_down', ...(hits.length && { hits }) });
      snapshot.finish(); break;
    }
    const over = !!arena.foesDown;
    if (over) counts.foesDownTicks = (counts.foesDownTicks ?? 0) + 1;

    const nowMs = Date.now();
    const myDoing = doing(arena.me);
    // Held or frozen: no move can start (frames 130-144 and 200-202 have no key entry in any fighter file, and walk,
    // run, jump, block and attack start only from states 0/1), and the end is the other side's (the owner, 12-18,
    // eb74fc6e: "we can make it so we don't ask while we are being held"; frozen, 12-19: "agreed since afaik nothing
    // you do can unfreeze you"). No question goes out, an answer that lands is dropped, and one goes out on release.
    const heldNow = HELD.has(myDoing);
    const airTicks = jumpClock(arena, tick);
    for (const t of arena.threats) { const at = airTicks(t.slot); if (at != null) t.airTicks = at; }
    for (const t of world.threats) { const at = airTicks(t.slot); if (at != null) t.airTicks = at; }

    // Event detection runs before reflex takeover and before any consumer of settled replies.
    let epoch = contextCounter.observeArena(arena, myDoing);

    let reflex = over ? null : reflexFor(arena, { profile });
    const holding = myDoing === 'holding_enemy';
    const holdStarted = holding && !wasHolding;
    if (holdStarted) { gripSince = nowMs; holdPunches = 0; }
    wasHolding = holding;
    if (arena.me.frame === HOLD_PUNCH_FRAME && holdFrame !== HOLD_PUNCH_FRAME) holdPunches++;
    holdFrame = arena.me.frame;
    if (NECK_HOLD.has(arena.me.frame)) arena.me.holdPunches = holdPunches;
    if (arena.me.holdPunches != null) world.me.holdPunches = arena.me.holdPunches;
    if (holdStarted && !GRIP_ACTIONS.has(action)) {
      for (const e of [deferred, standing]) if (pendingDispositions.has(e?.askedAt)) disposition(e, 'dropped', 'hold_began');
      action = 'wait'; source = 'idle'; stance = null; plannedFor = null; deferred = null; standing = null;
      idleWhy = 'the hold began';
    }
    if (reflex?.kind === 'fire_step' && isStampValid(answered, epoch, nowMs, staleMs)
        && !['wait', 'defend', 'punch', null, undefined].includes(answered.action)) reflex = null;
    const myFrames = framesFor(arena.me.id);
    // A move that repeats while MP lasts (the fire run, Dennis's whirlwind kick) ends when Defend is pressed, so only the
    // model may end it: no automatic block during it (the owner, 11-12; removed 12-12, put back 12-22: "add it back"),
    // from its first tick on (council lf2-final-data, 12-26).
    if (reflex && (drainFrames(myFrames).has(arena.me.frame) || !frameAllowsAction(myFrames, arena.me, reflex.action, null))) reflex = null;
    const special = source === policy.name && planned?.busy?.();
    if (reflex?.action === 'defend' && reflex.thrown && special) reflex = null;
    // A jump attack whose plan has pressed its keys leaves the jump to land like any other (12-19, the air menu: a
    // landing pick stays through a jump attack pressed in the air). Until then its plan has the keys.
    const plainJump = PLAIN_JUMP.has(arena.me.frame) && (action !== 'jump_attack' || (plannedFor === action && !!planned?.done?.()))
      && !String(action).startsWith('special_') && !String(action).startsWith('then_');
    // A jump's air time starts when the fighter leaves the ground, whatever move it jumped with: a landing pick that
    // arrives during a jump attack keeps counting from then (the owner, 12-17: "fix all 3").
    const airborne = (arena.me.y ?? 0) < 0;
    if (airborne && !wasAirborne) airSince = nowMs;
    wasAirborne = airborne;
    if (!airborne || DOWN.has(myDoing)) inJump = false;
    else if (arena.me.frame === JUMP_AIR_FRAME) inJump = true;
    if (plainJump && !flipped) fallSince = airborne ? airSince : nowMs;
    if (flipping(myFrames, arena.me) || plainJump) flipped = true;
    else if (arena.me.frame !== FLIP_LANDING) flipped = false;
    if (flipped) reflex = null;
    const blockTook = myDoing === 'blocking' && (arena.me.guard ?? 0) > lastGuard;
    lastGuard = arena.me.guard ?? 0;

    epoch = contextCounter.observeReflex(reflex, source);
    // An answer from before a reflex or a knockdown is dropped the moment the context changes, not when the reflex
    // hands back (the owner, 12-17, on council lf2-lastbuild Q3: "agreed"). It could never be used again, and dropping
    // it late filed it as "answer too old" in 182 of the 191 fair-test handovers that said so. An answer already in
    // force is counted as replaced by the reflex; one still waiting behind a special, as invalidated.
    if (standing && standing.epoch !== epoch) {
      if (deferred === standing) { counts.answers.invalidated++; dropAnswer(deferred, 'reflex_or_knockdown'); deferred = null; }
      else { counts.answers.replacedByReflex = (counts.answers.replacedByReflex ?? 0) + 1; dropAnswer(standing, reflex ? 'replaced_by_reflex' : 'knockdown'); }
      standing = null;
    }
    if (deferred && deferred.epoch !== epoch) { counts.answers.invalidated++; dropAnswer(deferred, 'reflex_or_knockdown'); deferred = null; }
    if (reflex) {
      counts.reflexes++;
      if (pendingDispositions.has(deferred?.askedAt)) disposition(deferred, 'dropped', 'reflex');
      deferred = null;
      plannedFor = null;
      action = reflex.action; source = 'reflex'; stance = null;
    }

    const landed = inFlight.filter((r) => r.settled);
    if (landed.length) inFlight = inFlight.filter((r) => !r.settled);
    const usable = landed.filter((r) => !r.superseded);
    let newest = usable.findLast((r) => r.result?.action) ?? usable.at(-1);
    for (const r of landed) {
      if (r.superseded) continue;
      if (r === newest && r.askedAtMs > appliedMs) continue;
      if (r.result?.action) counts.overtaken = (counts.overtaken ?? 0) + 1;
      else counts.misses++;
      dropAnswer(r, r.result?.action ? 'overtaken' : 'no_answer');
      if (r === newest) newest = null;
    }

    // A pick that only works inside a window (a landing move, a `then_` link) arriving after that window has closed
    // does not replace what the fighter is doing, and a fresh question goes out (the owner, 12-14: a late landing
    // answer "would no longer replace the current action ... this would apply to all submenus that have items that
    // would no longer be doable in the new window"). Before this, a late land_* replaced a jump attack in flight and
    // the landing cleanup then set the fighter idle (1,294 idle ticks in the 25 fair-test games, Neon 70b53d36).
    // A landing pick is open for the whole time in the air, a jump attack's included: after its swing the fighter
    // falls back onto the jump frame and lands on the same crouch (Neon 3705da7c: 19% of the missed landing picks in
    // step 160's games were asked during a jump attack, offered and never run).
    // "Carry on" and "stop" are answers to a drain move, and nothing else is an answer inside one: the move can end
    // before the reply (MP ran out in 45 of 63 moves of the 90 games of 12-23, a hit in 2; 42 of 551 replies came after
    // the end), or start before it (36 replies). Either way the answer is dropped and a fresh question goes out at once
    // (the owner, 12-25: "we wouldn't always be in the same situation"; scratch/drain-late.mjs).
    const drainNow = drainFrames(framesFor(arena.me.id)).has(arena.me.frame);
    const windowClosed = (pick) => {
      if (pick === 'carry_on') return !drainNow;
      if (LANDINGS.has(pick)) return !flipped && !airborne;
      if (!String(pick).startsWith('then_')) return drainNow;
      const frames = framesFor(arena.me.id);
      return !findLink(frames, nextWindow(frames, arena.me.frame, arena.me.waiting ?? 0), pick.slice(5), arena.me.name);
    };
    if (newest) {
      const { result, askedAtMs, askedAt, epoch: askedEpoch } = newest;
      const tookMs = nowMs - askedAtMs;
      latencyMs = latencyMs == null ? tookMs : 0.8 * latencyMs + 0.2 * tookMs;
      if (result?.action) appliedMs = askedAtMs;
      if (!result?.action) {
        counts.misses++;
        dropAnswer(newest, 'no_answer');
      } else if (askedEpoch !== epoch) {
        // Invalidated since the ask: the reflex took the keys or we were knocked down. Checked before the age, so a
        // reply the context already ruled out is not filed as too old (council lf2-lastbuild Q3).
        counts.droppedDelayed = (counts.droppedDelayed ?? 0) + 1;
        counts.answers.invalidated++;
        dropAnswer(newest, 'reflex_or_knockdown');
      } else if (heldNow) {
        counts.answers.whileHeld = (counts.answers.whileHeld ?? 0) + 1;
        dropAnswer(newest, 'while_held');
      } else if (nowMs - askedAtMs > staleMs) {
        // Over 250 ms old: late no matter what changed since the ask.
        counts.stale++;
        counts.answers.stale++;
        dropAnswer(newest, 'too_old');
      } else if (windowClosed(result.action)) {
        counts.answers.windowClosed = (counts.answers.windowClosed ?? 0) + 1;
        dropAnswer(newest, 'window_closed');
        if (String(result.action).startsWith('then_')) attackReceipts.counts.followUps.late++;
        lastAsk = 0;
      } else {
        answered = { action: result.action, askedAtMs, askedAt, epoch: askedEpoch };
        newest.applied = true;
        idleTicks = 0;
        if (LANDINGS.has(result.action)) {
          if (pendingDispositions.has(landing?.askedAt)) disposition(landing, 'dropped', 'replaced_landing');
          landing = { choice: result.action, askedAtMs, askedAt, epoch: askedEpoch };
          counts.landingPicks = counts.landingPicks ?? {};
          counts.landingPicks[result.action] = (counts.landingPicks[result.action] ?? 0) + 1;
        }
        // A later answer never cancels a landing pick; only a later landing pick (above) replaces it (the owner, 12-18
        // note 17: "i disagree" with a later ground pick cancelling it; 12-19 on wait cancelling it: "i don't want
        // that so remvoe it"; in 245 games since 12-05 a wait never followed a landing pick in the same air time).

        if (result.action !== action && source === policy.name && !LANDINGS.has(result.action)
                 && (planned?.committed?.() || settingUp(tick, epoch))) {
          if (deferred) { counts.answers.invalidated++; dropAnswer(deferred, 'replaced_while_waiting'); }
          const probs = result.answers?.action?.probabilities ?? {};
          const outweighs = result.action === 'defend' && (probs[action] ?? 0) < RELEASE_BLOCK_MARGIN * (probs.defend ?? 0);
          deferred = standing = { action: result.action, askedAtMs, askedAt, epoch: askedEpoch, outweighs,
            p: { defend: probs.defend ?? null, waitingMove: probs[action] ?? null } };
          disposition(newest, 'deferred', 'committed_move');
          counts.deferred = (counts.deferred ?? 0) + 1;
        } else if (!(reflex?.thrown || reflex?.kind === 'block_swing')) {
          const ownFrames = framesFor(arena.me.id)?.[arena.me.frame]?.name;
          const ownMove = ownFrames ? renameMove(arena.me.name, ownFrames) : null;
          // The same pick again keeps the plan that is still lining up (12-11: 503 of 1,223 special picks in 39 runs
          // were restarted this way before their first key).
          const finishing = result.action === action && source === policy.name
            && (planned?.busy?.() || planned?.committed?.() || (ownMove && action === `special_${ownMove}`)
              || (plannedFor === action && !!planned?.pending?.()));
          action = result.action; source = policy.name; stance = null;
          if (!finishing) actionAskedAt = askedAt;
          if (!finishing) { plannedFor = null; freshExec = true; }

          if (pendingDispositions.has(deferred?.askedAt)) disposition(deferred, 'dropped', 'new_answer');
          standing = { action, askedAtMs, askedAt: actionAskedAt, epoch: askedEpoch }; deferred = null;
          disposition(newest, LANDINGS.has(result.action) ? 'deferred' : 'applied', LANDINGS.has(result.action) ? 'landing_window' : finishing ? 'same_plan' : null);
          counts.answers.used++;
        } else {
          // Parked while the reflex owns the keys; its record lands on restore.
          standing = { action: result.action, askedAtMs, askedAt, epoch: askedEpoch }; deferred = null;
          disposition(newest, 'deferred', 'reflex');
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
    // A one-off question whose answer could not be used (none came, too old, ...) is asked again once while its
    // moment is still open (Neon a7a3dc46, ledger L23).
    for (const r of landed) {
      if (!r.gate || r.applied) continue;
      const { slot, key } = r.gate;
      if (gateFor[slot] === key && gateRetried[slot] !== key) {
        gateFor[slot] = null; gateRetried[slot] = key;
        counts.gateRetries = (counts.gateRetries ?? 0) + 1;
      }
    }

    const parkedBlock = !!deferred?.outweighs && settingUp(tick, epoch);
    const releaseBlock = parkedBlock && hitClose(arena);
    // The waiting block, logged on every tick it waits behind a special's first keys: whether it went through, what
    // was close (a swing within 3 ticks, a shot within 6), the model's two likelihoods, guard meter and HP (the owner,
    // 12-18 M1.11). Read only; the release test above is unchanged.
    let blockWait = null;
    if (parkedBlock) {
      const swing = incoming(arena, { within: RELEASE_SWING_TICKS });
      const shotIn = hostileArrivals(arena)[0] ?? null;
      const shot = shotIn != null && shotIn <= RELEASE_SHOT_TICKS;
      blockWait = { special: action, waited: tick - attackTick, released: releaseBlock,
        trigger: swing && shot ? 'both' : swing ? 'swing' : shot ? 'shot' : null,
        swingIn: swing?.ticks ?? null, shotIn: shotIn != null && Number.isFinite(shotIn) ? +shotIn.toFixed(1) : null,
        pDefend: deferred.p?.defend ?? null, pSpecial: deferred.p?.waitingMove ?? null,
        guard: arena.me.guard ?? null, hp: arena.me.hp };
      const bw = counts.blockWaits ??= { released: { shot: 0, swing: 0, both: 0 }, heldTicks: 0 };
      if (releaseBlock) bw.released[blockWait.trigger] = (bw.released[blockWait.trigger] ?? 0) + 1;
      else bw.heldTicks++;
    }
    // An answer that waited behind a special's keys is checked like a fresh one when its turn comes: inside a drain move
    // that has begun, or after its own window closed, it is dropped and a fresh question goes out (the owner, 12-26,
    // 7a6b4e0e, on "drop them during a drain move and ask again": "agreed"; 14 such answers were used in the 90 games of 12-23).
    if (deferred && source === policy.name && windowClosed(deferred.action)) {
      counts.answers.windowClosed = (counts.answers.windowClosed ?? 0) + 1;
      dropAnswer(deferred, 'window_closed');
      if (standing === deferred) standing = null;
      deferred = null;
      lastAsk = 0;
    }
    if (deferred && source === policy.name && !planned?.committed?.() && (!settingUp(tick, epoch) || releaseBlock)) {
      if (releaseBlock) counts.blockReleases = (counts.blockReleases ?? 0) + 1;
      if (isStampValid(deferred, epoch, nowMs, staleMs)) {
        action = deferred.action; stance = null;
        actionAskedAt = deferred.askedAt;
        disposition(deferred, 'applied');
        plannedFor = null;
        counts.answers.used++;
      } else if (nowMs - deferred.askedAtMs > staleMs) {
        counts.stale++;
        counts.answers.stale++;
        dropAnswer(deferred, 'too_old');
      } else {
        counts.droppedDelayed = (counts.droppedDelayed ?? 0) + 1;
        counts.answers.invalidated++;
        dropAnswer(deferred, 'reflex_or_knockdown');
      }
      deferred = null;
    }

    // A follow-up waits for its window without a new question, up to 17 ticks in Davis's many punch. When the enemy
    // was up at the question and is on the floor before the first key, a striking follow-up is dropped and its window
    // is asked about again (the owner, 12-28 on clip 20.1: "i'd like it fixed"; 5 of 282 follow-ups of the t9 games,
    // none hit: scratch/behaviour-1228/followup.py). A pick made with him on the floor is the model's own and is played.
    if (String(action).startsWith('then_') && source === policy.name && !(plannedFor === action && planned?.begun?.())
      && foeDownAt.get(actionAskedAt) === false && arena.threats[0] && doing(arena.threats[0]) === 'knocked_down') {
      const why = {};
      offer(arena, profile, why);
      if (why.strikes?.includes(action)) {
        counts.answers.enemyDown = (counts.answers.enemyDown ?? 0) + 1;
        drops.push({ askedAt: actionAskedAt, action, why: 'enemy_down' });
        action = 'wait'; source = 'idle'; stance = null; plannedFor = null; standing = null;
        idleWhy = 'the enemy went down'; lastAsk = 0; windowAsked.clear();
      }
    }

    if (!holding && GRIP_ACTIONS.has(action)) {
      if (pendingDispositions.has(deferred?.askedAt)) disposition(deferred, 'dropped', 'hold_ended');
      action = 'wait'; source = 'idle'; stance = null; plannedFor = null; deferred = null;
      idleWhy = 'the hold ended';
    }

    if (action === 'carry_on' && !drainNow && source === policy.name) {
      action = 'wait'; source = 'idle'; stance = null; plannedFor = null; idleWhy = 'the move ended'; lastAsk = 0;
    }

    if (!flipped && !airborne && LANDINGS.has(action) && source === policy.name) {
      action = 'wait'; source = 'idle'; stance = null; plannedFor = null; idleWhy = 'landed'; lastAsk = 0;
    }

    if (!reflex && source === 'reflex') {
      if (isStampValid(standing, epoch, nowMs, staleMs)) {
        action = standing.action; source = policy.name; stance = null;
        actionAskedAt = standing.askedAt;
        disposition(standing, 'applied');
        plannedFor = null; freshExec = true;
        counts.answers.used++;
      } else {
        if (standing) {
          if (nowMs - standing.askedAtMs > staleMs) { counts.stale++; counts.answers.stale++; dropAnswer(standing, 'too_old'); }
          else { counts.droppedDelayed = (counts.droppedDelayed ?? 0) + 1; counts.answers.invalidated++; dropAnswer(standing, 'reflex_or_knockdown'); }
        }
        action = 'wait'; source = 'idle'; stance = null;
        plannedFor = null;
        idleWhy = standing
          ? (nowMs - standing.askedAtMs > staleMs ? 'answer too old' : 'answer invalidated after reflex')
          : 'no answer since the reflex';
        reflexIdle = { since: tick, why: idleWhy };
        // Nothing usable at the hand-back: ask at once instead of waiting out the usual gap (the owner, 12-17, on
        // council lf2-lastbuild Q3: "agreed"). A question already out keeps the one slot; this only lifts the gap.
        lastAsk = 0;
      }
      standing = null;
    }
    if (over) {
      for (const e of [deferred, standing]) if (pendingDispositions.has(e?.askedAt)) disposition(e, 'dropped', 'opponents_down');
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
    // A hit during the fall sends it back to an earlier falling frame: a new fall, with its own question.
    const fallRank = falling ? (arena.me.frame - 180) % 6 : null;
    if (falling && (!wasFalling || fallRank < lastFallRank)) fallSince = nowMs;
    lastFallRank = fallRank;
    const downFor = DOWN.has(myDoing) && !falling ? left : 0;
    const ownFor = OWN_MOVE.has(myDoing) && Number.isFinite(left) ? left : 0;
    const replyMs = latencyMs ?? REPLY_GUESS_MS;
    const lead = Math.ceil(replyMs * hz / 1000);
    const foe = arena.threats[0];
    const foeDoing = foe ? doing(foe) : null;
    const flyingNow = new Set(arena.flying.map((i) => i.slot));
    const win = over ? null : nextWindow(myFrames, arena.me.frame, arena.me.waiting ?? 0);
    for (const [k, until] of windowAsked) if (tick > until) windowAsked.delete(k);
    // A follow-up window is asked about as soon as the move under way shows it (its first frame, after the move's MP
    // is taken), not a reply's time before it opens: the answer is held and its keys go in on the window's tick
    // (`followUp` in actions.mjs), and the ask counts as a change, so it supersedes a question already out (the owner,
    // 12-15: "Ask early ... Give this question priority for the one-question slot"; in the 25 fair-test games about 40%
    // of follow-up picks fired, the windows being 2-6 ticks long against a 3.4-tick answer). A window is asked once;
    // a pick that still arrives after it closed is dropped (`windowClosed`), the fallback.
    const dueLinks = (win?.links ?? []).filter((l) => !windowAsked.has(`${l.key}>${l.to}@${l.endFrame}`));
    const windowAsk = dueLinks.length > 0;
    // He is knocked up (also out of a fall), dizzied or his guard breaks while our move runs and one of its follow-up windows can still be answered in time:
    // ask again, once, because what fits that window has changed since it was asked about (the owner, 12-30: "go for it ... variable asks intead of
    // fixing period between asks"). Knocked up shows as a jump in his upward speed, 2 or 3 ticks after the hit: until then the question would still
    // give his old landing time. The windows close 5 to 13 ticks after the hit (scratch/final-1230/shadow/linktime.py). A body bouncing on the floor
    // (frames 185, 191) also moves up for a moment, and is no new hit.
    const linkOpen = (win?.links ?? []).some((l) => l.startsIn + l.lasts > lead);
    const foeTurned = !!foe && lastFoe?.slot === foe.slot && (foeDoing === 'falling' ? foe.vy < Math.min(0, lastFoe.vy ?? 0) && ![185, 191].includes(foe.frame)
      : (foeDoing === 'broken_guard' || foeDoing === 'dizzy') && lastFoe.doing !== foeDoing);
    linkAsk = linkOpen && (linkAsk || foeTurned);
    // One question per moment the game reads a key (the owner, 12-19, ledger L23; Neon a7a3dc46). Inside a menu of its
    // own (a plain jump, a flip, the fall window, a grip; held and frozen ask nothing, above) no routine question goes
    // out and nothing seen there (a swing, a new shot, a follow-up window) asks. Only these do, each once:
    // - a plain jump: one at take-off about the moves in the air (none when the jump was picked as a jump attack), and
    //   one a reply's time before touchdown about the landing moves, nothing in between (12-19 "agreed");
    // - a flip: one, a reply's time before touchdown, about the landing moves, wait and the moves its frames open;
    // - the fall window: one, timed to arrive as the game starts taking the flip (`ticksToFlip`), not at the fall's start;
    // - a grip: one at its start and one as each punch starts, while a throw (or Rudolf's transform, the same test) is
    //   still possible after that punch (the owner, 12-22, daaa290f:4370 note 1; replaces the 12-19 start + 4th punch).
    const flipNow = flipping(myFrames, arena.me);
    const jumpAir = inJump && PLAIN_JUMP.has(arena.me.frame);
    const landingSoon = flipNow || jumpAir ? (landsIn(arena.me) == null ? flipNow : landingDue(arena.me, lead)) : false;
    const toFlip = falling ? ticksToFlip(arena.me) : null;
    let gateNow = [
      landingSoon && { name: flipNow ? 'flip' : 'landing', slot: 'landing', key: flipNow ? fallSince : airSince },
      jumpAir && !landingSoon && { name: 'air', slot: 'air', key: airSince },
      toFlip != null && toFlip <= lead + 1 && { name: 'fall', slot: 'fall', key: fallSince },
      holding && { name: 'grip', slot: 'grip', key: gripSince },
      holding && holdPunches >= 1 && gripThrowOpen(myFrames, arena.me, holdPunches)
        && { name: 'grip_punch', slot: 'gripPunch', key: `${gripSince}:${holdPunches}` },
    ].find((g) => g && gateFor[g.slot] !== g.key) || null;
    if (gateNow?.slot === 'air' && action === 'jump_attack' && source === policy.name) { gateFor.air = gateNow.key; gateNow = null; }
    const ownMenu = inTheAir(myFrames, arena.me) || (inJump && airborne) || falling || holding;
    const changeSeen = (!!foe && CHANGE_DOINGS.has(foeDoing)
        && !(lastFoe?.slot === foe.slot && CHANGE_DOINGS.has(lastFoe.doing)))
      || (!!foe && foeDoing === 'dizzy' && !(lastFoe?.slot === foe.slot && lastFoe.doing === 'dizzy'))
      || [...flyingNow].some((s) => !lastFlying.has(s))
      || blockTook || windowAsk || linkAsk || (wasHeld && !heldNow);
    wasHeld = heldNow;
    const changeNow = ownMenu ? !!gateNow : changeSeen || changePending;
    lastFoe = foe ? { slot: foe.slot, doing: foeDoing, vy: foe.vy } : null;
    lastFlying = flyingNow;
    wasFalling = falling;
    const budgetOk = (policy.readyInMs?.() ?? 0) <= 0;
    const ownOk = ownFor <= lead || windowAsk || linkAsk;
    const dropped = changeNow && inFlight.length >= inFlightMax && !heldNow
      && downFor <= lead && ownOk && budgetOk
      ? supersedeRequest(inFlight) : null;
    if (dropped) {
      counts.superseded = (counts.superseded ?? 0) + 1;
      drops.push({ askedAt: dropped.askedAt, why: 'superseded' });
      disposition(dropped, 'dropped', 'superseded');
    }
    const gapMs = Math.max(decideEveryMs, replyMs / inFlightMax);
    // Quiet before a follow-up (the owner, 12-16: "agreed"): from a special's first key until its first frame, no
    // routine question goes out when the move opens a follow-up window, so the one question slot is free when the
    // window's question is asked on that first frame. Asks on a change still go out.
    const quiet = source === policy.name && String(action).startsWith('special_') && !!planned?.committed?.()
      && !OWN_MOVE.has(myDoing) && opensFollowUp(myFrames, findSpecial(profile, action)?.entry);
    if (quiet && !changeNow && Date.now() - lastAsk >= gapMs) counts.followUpQuiet = (counts.followUpQuiet ?? 0) + 1;
    if (heldNow && inFlight.length < inFlightMax && !over) counts.heldWaits = (counts.heldWaits ?? 0) + 1;
    if (ownMenu && !changeNow && !over && Date.now() - lastAsk >= gapMs) counts.ownMenuWaits = (counts.ownMenuWaits ?? 0) + 1;
    const due = inFlight.length < inFlightMax && !over && !heldNow
      && (changeNow || (!ownMenu && !quiet && Date.now() - lastAsk >= gapMs));
    if (due && downFor > lead) counts.downWaits = (counts.downWaits ?? 0) + 1;
    if (due && !ownOk) counts.ownWaits = (counts.ownWaits ?? 0) + 1;
    if (due && downFor <= lead && ownOk && !budgetOk) counts.budgetWaits = (counts.budgetWaits ?? 0) + 1;
    const menuWindow = { ownMenu, gate: gateNow?.name ?? null, followUp: win, dueLinks,
      holding, falling, airborne, landingSoon, heldNow, lead, downFor: Number.isFinite(downFor) ? downFor : null, ownFor };
    const askSuppressed = due && downFor <= lead && ownOk && budgetOk ? null
      : over ? 'opponents_down' : heldNow ? myDoing : inFlight.length >= inFlightMax ? 'in_flight'
      : ownMenu && !changeNow ? 'own_menu' : quiet && !changeNow ? 'follow_up_quiet'
      : !due ? 'ask_gap' : downFor > lead ? 'down_window' : !ownOk ? 'own_move' : 'budget';
    changePending = changeNow;
    if (due && downFor <= lead && ownOk && budgetOk) {
      lastAsk = Date.now();
      changePending = false;
      linkAsk = false;
      for (const l of dueLinks) windowAsked.set(`${l.key}>${l.to}@${l.endFrame}`, tick + l.startsIn + l.lasts);
      if (changeNow) counts.changeAsks = (counts.changeAsks ?? 0) + 1;
      if (gateNow) {
        gateFor[gateNow.slot] = gateNow.key;
        counts.gateAsks = counts.gateAsks ?? {};
        counts.gateAsks[gateNow.name] = (counts.gateAsks[gateNow.name] ?? 0) + 1;
      }
      arena.answerTicks = lead;
      const explain = {};
      // Time spent before the question leaves (the owner, 12-15): copying the arena for the log, building the menu,
      // and the question text; the round trip and the server's own split are logged beside them.
      const p0 = performance.now();
      const arenaAt = arenaForLog(arena, snapshot, live);
      const p1 = performance.now();
      const options = offer(arena, profile, explain);
      const p2 = performance.now();
      shown = { ...shown, options: Object.keys(options), withheld: offPanel(explain.withheld, options) };
      forceDraw = true;
      const questions = policy.questions(options, arena);
      const { schema, questions: asked } = run?.useSchema(questions) ?? {};
      const p3 = performance.now();
      const ms = (a, b) => Math.round((b - a) * 10) / 10;
      const prep = { copyMs: ms(p0, p1), menuMs: ms(p1, p2), questionsMs: ms(p2, p3) };
      const askedAt = tick;
      foeDownAt.set(askedAt, foeDoing === 'knocked_down');
      if (foeDownAt.size > 64) foeDownAt.delete(foeDownAt.keys().next().value);
      const record = { settled: false, askedAt, askedAtMs: nowMs, epoch, result: null, onChange: changeNow,
        ...(gateNow && { gate: gateNow }) };
      inFlight.push(record);
      counts.decisions++;
      const logged = policy.decide({ arena, options, questions }).then((result) => {
        record.result = result; record.settled = true;
        latestAnswer = { action: result?.action ?? null, askedAt, arrivalTick: tick, arrivedAtMs: Date.now() };
        telemetry.observeJudgement(result);
        run?.judgement({
          tick: askedAt, schema, questions: asked, criteria: { action: options }, withheld: explain.withheld, gates: explain.gates,
          state: result?.state, answers: result?.answers, latencyMs: result?.latencyMs,
          timing: { ...prep, buildMs: result?.buildMs, ...result?.serverTiming },
          arrivalTick: latestAnswer.arrivalTick, arrivedAtMs: latestAnswer.arrivedAtMs, observation: world, menuWindow, askSuppressed,
          usage: result?.usage, requestId: result?.requestId, model: result?.model, source: policy.name,
          action: result?.action, miss: result?.miss ?? undefined, superseded: record.superseded, arena: arenaAt,
          ...(record.gate && { menuAsk: record.gate.name }),
        });
      }).catch((error) => {
        record.settled = true;
        telemetry.observeJudgement(null);
        run?.judgement({ tick: askedAt, schema, questions: asked, criteria: { action: options }, arena: arenaAt, source: policy.name, error, arrivalTick: tick, arrivedAtMs: Date.now(), observation: world, menuWindow, askSuppressed });
        disposition(record, 'dropped', 'error');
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
    // A landing pick that arrived in time lasts until the landing: a jump stays 12-21 ticks (about 0.4-0.7 s) in the
    // air, longer than the 250 ms an answer may take to arrive (Neon 3705da7c: 17-67% of the missed landing picks had
    // expired in the air). Only a reflex or a knockdown since the ask drops it, and the next jump never reuses it
    // (`fallSince` below).
    if (landing && landing.epoch !== epoch) {
      counts.droppedDelayed = (counts.droppedDelayed ?? 0) + 1;
      dropAnswer(landing, 'reflex_or_knockdown');
      landing = null;
    }
    if (planned?.steerKeys && plannedFor === action && source === policy.name) steering = planned;
    const steerNow = steering?.steerKeys?.(aimedArena(arena, moveTarget)) ?? null;
    if (steerNow == null) steering = null;
    const landingNow = !over && flipped && !action.startsWith('then_')
      ? (landingKeys(framesFor(arena.me.id), arena.me) && landing && landing.askedAtMs >= fallSince ? landing.choice : 'none') : null;
    const dispatchStartedAtMs = Date.now();
    if (over) {
      await kb.releaseAll();
    } else if (landingNow) {
      counts.landings = counts.landings ?? {};
      if (arena.me.frame === FLIP_LANDING && lastLandingTick !== tick - 1) counts.landings[landingNow] = (counts.landings[landingNow] ?? 0) + 1;
      if (arena.me.frame === FLIP_LANDING) lastLandingTick = tick;
      // Jump is tapped once, the tick before touchdown or on the crouch (`landingKeys`); a dash's direction stays held
      // until the dash starts. The crouch reads Left/Right on its own tick and dashes along the leftover drift when
      // neither is down, so releasing the direction after the tap sent 37 of 38 "dash toward" picks away from the
      // enemy on 12-05 (px.js @873789; Neon 3705da7c; runs/2026-12-05T00-57-11 ticks 863-867).
      // A landing pick that replaces the one already tapped is tapped too (Neon a7a3dc46).
      const done = landingTappedFor === fallSince && landingTappedChoice === landingNow;
      const step = landingNow === 'none' ? { hold: [] }
        : done ? { hold: landingHold } : landingStep(landingNow, arena, keys ?? P4_KEYS);
      await kb.hold(step.hold);
      for (const code of step.tap ?? []) await kb.tap(code);
      if (step.tap?.length && landing) disposition(landing, 'applied', 'landing_keys');
      if (step.tap?.length) { landingTappedFor = fallSince; landingTappedChoice = landingNow; landingHold = step.hold ?? []; }
    } else if (!frameAllowsAction(myFrames, arena.me, action, win)) {
      if (myFrames[arena.me.frame].name === 'teleport') counts.teleportWaits = (counts.teleportWaits ?? 0) + 1;
      else counts.loopHolds = (counts.loopHolds ?? 0) + 1;
      if (steerNow?.length) await kb.hold(steerNow);
      else await kb.releaseAll();
    } else {
      if (source !== policy.name || !isAttack(action)) attackOf = null;
      else if (plannedFor !== action) {
        if (attackOf !== action) { attackTick = tick; attackEpoch = epoch; counts.attacksChosen = (counts.attacksChosen ?? 0) + 1; }
        attackOf = action;
      }
      if (plannedFor !== action) {
        planned = planAction(action, { arena, profile, keys, blockSide: reflex?.face });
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
      if (plan?.kind === 'stance') {
        stance = plan.step;
        const step = stance(aimedArena(arena, moveTarget), { down: kb.unseen, before: doingBefore });
        if (step.short && source === policy.name) {
          attackReceipts.close('short_mp', tick); trackedAction = null;
          counts.shortDrops = (counts.shortDrops ?? 0) + 1;
          action = 'wait'; source = 'idle'; stance = null; plannedFor = null; idleWhy = 'short of MP for it';
          lastAsk = 0;
        }
        did = step.lineHold ? { did: 'line_up' } : step.brake ? { did: 'brake', ...(step.why && { why: step.why }) }
          : step.roll ? { did: 'roll', dueIn: step.dueIn } : null;
        if (did) { const d = counts.did ??= {}; const k = did.why ? `${did.did}:${did.why}` : did.did; d[k] = (d[k] ?? 0) + 1; }
        if (step.run) await kb.quickDouble(step.run);
        const { up: upKey, down: downKey } = keys ?? P4_KEYS;
        const held = steerNow?.length && steering !== planned
          ? [...(step.hold ?? []).filter((k) => k !== upKey && k !== downKey), ...steerNow] : step.hold ?? [];
        // A brake is one press the other way while running, where the game reads it at once and starts no run (px.js
        // @872419: state 2 with the opposite key down goes to frame 218). The double-tap guard must not hold it back: a
        // "run away" pick that a new answer replaces was preceded by a walk toward the enemy, so that key had just been
        // let go, the press was refused, and the fighter ran on for up to 8 ticks (12-25: 148 of 660 brakes in the 90
        // games of 12-23, scratch/brake-held.mjs; the owner, 12-24: "facing the wrong way just to be able to execute a move").
        await kb.hold(steadyShot(held, arena, myDoing), { again: !!plan.runs || !!step.brake });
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
          if (++idleTicks >= IDLE_REASK_TICKS) { lastAsk = 0; idleTicks = 0; }
        } else idleTicks = 0;
      } else {
        await kb.hold([]);
      }
    }

    const logged = source;
    const reflexObject = reflex && [...world.energy, ...world.items].find((o) => o.slot === reflex.slot);
    const reflexReason = reflexObject && reflex?.reason?.startsWith('a star ') && reflexObject.move !== 'five_ninja_stars'
      ? reflex.reason.replace('a star ', `a ${reflexObject.move.replaceAll('_', ' ')} `) : reflex?.reason ?? null;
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
      ownSlots: ownProj.map((e) => e.slot), liveSlots: allProj.map((e) => e.slot), projectiles: allProj,
      attributedObjects: live.observation ? [...world.energy, ...world.items].filter((o) => o.alive !== false) : null });
    const { hits, selfEffects } = logHits(rawHits, live, arena, snapshot);
    lastReceipt = receipt;
    snapshot.finish();
    const dispatchedKeys = rememberInput(control, receipt, action, logged, keysNow);
    for (const [askedAt, entry] of pendingDispositions) {
      if (![deferred, standing, landing].some((e) => e?.askedAt === askedAt)) disposition(entry, 'dropped', 'no_longer_pending');
    }
    // Guard breaks by cause, per game: who broke our guard with which move (the per-hit rows already carry it).
    for (const h of hits) {
      if (!h.guardBroken || h.victim !== arena.me.slot) continue;
      const gb = counts.guardBreaks ??= {};
      const k = `${h.source ?? 'unknown'}:${h.move ?? 'unknown'}`;
      gb[k] = (gb[k] ?? 0) + 1;
    }
    // The idle spell after a reflex handed back with no usable answer: its length on each tick and per-game totals.
    let idleFor = null;
    if (reflexIdle && logged === 'idle') {
      idleFor = tick - reflexIdle.since;
      const ia = counts.idleAfterReflex ??= { spells: 0, ticks: 0, longest: 0, byWhy: {} };
      ia.ticks++;
      if (idleFor === 0) { ia.spells++; ia.byWhy[reflexIdle.why] = (ia.byWhy[reflexIdle.why] ?? 0) + 1; }
      ia.longest = Math.max(ia.longest, idleFor + 1);
    } else reflexIdle = null;
    freshExec = false;
    const attackEvents = attackReceipts.drain();
    telemetry.observeTick({ me: { mp: arena.me.mp }, attackEvents });
    run?.tick({
      tick,
      ...world, phase, menuWindow, askSuppressed, latestAnswer,
      action: over ? null : action, source: heldNow || logLock ? 'locked' : logged,
      ...((heldNow || logLock) && { lockedReason: logLock ?? myDoing, answerSource: logged, answerAction: action }),
      keysOwner: (() => {
        const owners = new Set([...keysNow, ...dispatchedKeys].map((code) => keySources.get(code)?.control ?? control));
        return owners.size > 1 ? 'mixed' : owners.values().next().value ?? null;
      })(),
      keySources: Object.fromEntries([...keySources].filter(([code]) => keysNow.includes(code) || dispatchedKeys.includes(code))),
      dispatchedKeys, dispatchStartedAtMs, dispatchAtMs: Date.now(),
      movementTarget: moveTarget,
      intendedStop: (() => {
        const target = targetOf(arena, moveTarget);
        return target && action === 'close_in' ? attackReach(profile, target)
          : target && action === 'close_distance' ? closeStopFor(aimedArena(arena, moveTarget), profile, target) : null;
      })(),
      ...(answerEvents.length && { answerEvents }),
      ...(deferred && { deferred: deferred.action }),
      ...(source === 'reflex' && standing && { waiting: standing.action }),
      ...(logged === 'idle' && { idle: idleWhy, asksOut: inFlight.length }),
      ...(logged === policy.name && actionAskedAt != null && { askedAt: actionAskedAt }),
      ...(drops.length && { drops }),
      ...(blockWait && { blockWait }),
      ...(steerNow?.length && { steer: steerNow }),
      ...did,
      ...(idleFor != null && { idleFor }),
      ...(landingNow && { landing: landingNow }),
      ...(planned?.as && plannedFor === action && { as: planned.as }),
      ...(downFor > 0 && { downFor: Number.isFinite(downFor) ? downFor : -1 }),
      ...(ownFor > 0 && { ownFor }),
      reflex: reflexReason,
      ...(reflexObject && { reflexObject: reflexObject.move }),
      ...(reflexReason !== (reflex?.reason ?? null) && { reflexRawReason: reflex.reason }),
      ...(reflex?.kind && { reflexKind: reflex.kind }),
      keys: kb.stats.down,
      ...keyLog(keysNow, reflex, world, hits, logged, dispatchedKeys),
      ...(selfEffects && { selfEffects }),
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
  const finalReflexEnd = controlLog.finish();
  if (finalReflexEnd) counts.finalReflexEnd = finalReflexEnd;
  counts.timing = summarise(timing);
  counts.coverage = coverage.report();
  counts.telemetry = telemetry.report();

  await kb.releaseAll();
  if (run && ['won', 'lost'].includes(counts.outcome) && lastWorld?.afterMatch != null && lastWorld.afterMatch < 144) {
    const endReadDeadline = performance.now() + 3000;
    for (let reads = 0; reads < 180 && performance.now() < endReadDeadline; reads++) {
      const live = await (sync ? pool.next() : pool.read(true)).catch(() => null);
      if (!live) break;
      const observation = live.observation;
      if (!observation || observation.afterMatch == null) break;
      if (live.screen != null && live.screen !== 0) break;
      if (observation.engineTick === lastWorld.engineTick && observation.afterMatch < 144) continue;
      const arena = readArena(live, { name, stageWidth, stageDepth });
      if (!arena) break;
      tick++; counts.ticks++;
      const rawHits = live.hits ?? [];
      casts.observe(arena.me, observation, tick, live, rawHits);
      const snapshot = logObservation(arena, live, tick, casts);
      const world = observed(arena, snapshot, casts);
      const { hits, selfEffects } = logHits(rawHits, live, arena, snapshot);
      const phase = observation.afterMatch >= 144 ? 'end_screen' : 'ko_fall';
      run.tick({ tick, ...world, phase, action: null, source: 'locked', lockedReason: 'ko', keys: [], keysOwner: null,
        pressed: [], ...keyLog([], null, world, hits, 'locked'), menuWindow: null, askSuppressed: 'ko',
        ...(hits.length && { hits }), ...(selfEffects && { selfEffects }) });
      snapshot.finish();
      lastWorld = world;
      if (phase === 'end_screen') break;
    }
  }
  await Promise.race([Promise.allSettled([...unlogged]), new Promise((r) => setTimeout(r, LAST_ASKS_MS))]);
  for (const entry of [...pendingDispositions.values(), ...inFlight]) disposition(entry, 'dropped', 'run_ended');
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
