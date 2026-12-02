/**
 * The executor.
 *
 * Reads the arena at 30 Hz, asks about every third of a reply with three asks
 * in flight, and never lets the asking hold up the reading: a decision is asked
 * for without awaiting it, tagged with the tick it was asked at, and thrown
 * away if it comes back describing a fight that has already moved on, or
 * after a newer answer. In between, the character keeps playing on
 * reflexes and on whatever it was last told to do.
 *
 * Every tick records which layer produced the action — the policy (`drex`) or
 * `reflex` — because otherwise there is no way to tell whose result it is.
 */

import { readArena, doing, createLiveness, createHeldTracker, createItemMotion, createDepthTrend, createJumpClock, ENERGY_SLACK } from '../state/arena.mjs';
import { createCoverage } from '../telemetry/coverage.mjs';
import { profileFor, framesFor, REELING } from '../lf2data/tables.mjs';
import { ticksToEnd, nextWindow } from '../lf2data/frames.mjs';
import { targetOf, steerLane as steerAt, aimedArena } from './steer.mjs';
import { createReceipts } from './receipts.mjs';
import { P4_KEYS } from './keyboard.mjs';
import { planAction, findSpecial, ROLL_START_TICKS, landingStep } from './actions.mjs';
import { createReflex, laneDanger } from './reflex.mjs';
import { PRESS_EVERY, BOT } from '../state/bot.mjs';
import { offer } from './policies.mjs';
import { GRIP_ACTIONS, HOLD_PUNCH_FRAME, NECK_HOLD, canFlip, flipping, landingKeys, landsIn, FLIP_LANDING } from '../state/options.mjs';
import { stageWidth as readStageWidth, stageDepth as readStageDepth } from './setup.mjs';
import { bucketRange } from '../lf2data/profile.mjs';

/**
 * An answer about a fight this old is about a different fight. Measured in
 * milliseconds rather than ticks because the loop does not always hit its
 * target rate — a run that paces at 22 Hz would otherwise get a 1.4-second
 * staleness window while believing it had one second.
 *
 * 1500 was inherited from a dedup of two copies of this file (1300 and 1500)
 * rather than measured. Decision latency across three recent games (352
 * answers) ran p50 350ms, p99 530-630ms, max 628ms — so 1500 never once
 * fired and let the loop treat any answer as fresh for three decide cycles.
 * Set with margin over the observed max instead. Elephant-9b's slow spell on
 * 2026-10-22 ran a median 705 ms, still under it; with this at 500 and the
 * deadline at 700, half the asks of that game went unanswered.
 */
// The local student (DREX_PROVIDER=local) answers in a median 54 ms, p99 157, max 427 (run E, 5,971 answers on
// 2026-11-07); 14 took over 250. So 250 for it, about 8 ticks, where 900 was 27 ticks of a different fight (the user:
// "let's apply those new values").
// Live play is the local student only since 2026-12-01 (council lf2-s8 D5): the values below are its own; the hosted
// models' were in git at the tag pre-local-only.
export const STALE_MS = 250;
/** The longest the end of a game waits for the asks still out (`runLoop`): over the call's deadline (client.mjs). */
const LAST_ASKS_MS = 350;
/**
 * The least time between asks. Up to MAX_IN_FLIGHT asks are out at once, one
 * every max(this, reply time / MAX_IN_FLIGHT), and the newest answer to land
 * is the one carried out. With one ask in flight and this at 350, elephant-9b's
 * 260 ms replies left the answer in force 8-19 ticks old (2026-10-22); at 0
 * against 350, with Drex's replies near 350 ms, the asks came 367 ms apart
 * either way (10 games each, 2026-09-29). Two out every 140 ms ran 233-312
 * asks a minute; three every 90 ms ran 378-453, under Baseten's budget of 540
 * (client.mjs), dealt 246 a 1000 ticks against 216 and took 369 against 360
 * (Woody v Rudolf on crazy, 10 games each, 2026-10-28).
 */
// The local student: at 90 the harness sat about 40 ms idle after each answer; one tick (33) asks again as soon as
// the answer is in, about every 55 ms.
export const DECIDE_EVERY_MS = 33;
/**
 * Asks out at once. At elephant-1's 257 ms replies, two out every 140 ms is
 * already at its floor (257 / 2 = 128); three lower it to 86, so 90 is kept.
 * The answer in force on ticks the fighter can act was 10 ticks old against
 * 11, and a new one landed every 3 ticks against 5 (2026-10-28).
 */
// The local student answers one ask at a time on the GPU: 3 at once took about 327 ms against 78 for one (run D,
// 2026-11-04), so one.
export const MAX_IN_FLIGHT = 1;
/** The reply time assumed before the first is timed: elephant-9b's median, 2026-10-22; run E's for the student. */
const REPLY_GUESS_MS = 55;
/**
 * How many ticks a chosen, non-reflex action is left pressing nothing before
 * it is asked about again, instead of waiting out the rest of decideEveryMs.
 * An action goes empty mid-cycle when what it was asked about stops holding
 * — a special asked into a Freeze that went knocked down a tick later sat
 * idle for 13 ticks with the current answer still "valid" by staleMs, since
 * staleMs only measures ask-to-apply time, not whether the target held
 * (2026-09-27T19-05-17, tick 563). A held special's between-press gaps are
 * not this: `busy()` covers those. Nor are the ticks the fighter spends in
 * its own move or down, when no key would do anything: 39% of the asks sent
 * within 8 ticks of the one before came from such ticks (2026-09-29).
 */
const IDLE_REASK_TICKS = 4;
// Variable ask period (the owner, 2026-11-26): an attack the model chose that the harness is still setting up (walking
// to the line, waiting to press) is not asked about again on the timer for up to SETUP_HOLD_TICKS, until its Attack
// is pressed. A change (CHANGE_DOINGS, a new thing flying, a fall) or a hit taken still asks at once, and an answer
// that lands then replaces the attack only when the model clearly prefers it: the attack's own probability in that
// answer below CLOSE_CALL of the new choice's. In the 20 r7Y games (2026-11-25T22-*) answers changed every 4 ticks
// (median), and Deep v Henry pressed 3-5 of the 34-38 attacks it chose.
const SETUP_HOLD_TICKS = 15;
const CLOSE_CALL = 0.5;
/**
 * What the nearest enemy starts doing that is asked about at once, without
 * waiting out decideEveryMs: an attack or a shot. So is a new thing flying at
 * us. An ask already out then describes the fight before it, so its answer is
 * dropped (the judgement row says `superseded`) and a new ask goes out in its
 * place, the request budget allowing. An ask that went out on such a change is
 * not dropped for the next one: in a 25 s test game, dropping every time
 * (26 of 74 asks) chained up to 5 drops in a row through Rudolf's star
 * volleys, and the answers that were used came up to 22 ticks (about 0.7 s)
 * apart at the 90th percentile, against 11-14 (about 0.4 s) without.
 */
// The enemy turning dizzy asks too (lf2-s3 N5/Q4, 2026-11-29): its 25-30 ticks are the time to choose a finisher or
// the grab, and the local model answers in 2-3.
const CHANGE_DOINGS = new Set(['winding_up_attack', 'attacking', 'shooting', 'dizzy']);
/** The landing crouch's own moves (`landingOptions`), on the menu while a flip rows. */
const LANDINGS = new Set(['land_roll', 'land_dash_away', 'land_dash_toward']);
/**
 * A plain jump once off the ground (every fighter's 212), before the landing crouch (215). Not its take-off frames
 * 210-211: the jump's plan holds its direction there, and the jump's carry is set as it leaves the ground.
 */
const PLAIN_JUMP = new Set([212]);
/** The reflexes left once every enemy is down: they answer what is still in the air or on fire. */
const DEFENCE = new Set(['block_thrown', 'block_swing', 'lane_dodge', 'fire_step']);
/** An enemy's swing, from its wind-up: what block_swing answers. */
const SWINGS = new Set(['winding_up_attack', 'attacking']);

// A single frame can read hp as 0/undefined while the entity is mid-transition
// (spawn, certain hit states), which used to log a false death at t≈0. A fighter
// only counts as dead once it has read not-alive for this many ticks in a row.
const DEAD_CONFIRM_TICKS = 15;

// Which side a loose thing is on, from its team: ours, the foe's, or neither
// (a weapon nobody has thrown). The game gives an item the team of whoever
// last threw or knocked it back, so a lying item can be on either.
function sideOf(arena, team) {
  if (team === arena.me.team) return 'ours';
  return arena.threats.some((t) => t.team === team) ? 'foe' : 'none';
}
// held, flying or lying, so a weapon in a hand, one in the air and one on the
// ground never read alike in the log.
const stateOf = (i) => (i.holder != null || i.carried ? 'held' : i.inFlight ? 'flying' : 'lying');

// What a tick row records of the fight itself, apart from the decisions.
// Every fighter, item and cast object, not the nearest three: an arrow
// dropped out of the log mid-flight, and a drink taken off the ground went
// unrecorded (the user, 2026-10-18). dy is height above us (negative is up).
function observed(arena) {
  return {
    me: { frame: arena.me.frame, doing: doing(arena.me), hp: arena.me.hp,
          darkHp: arena.me.darkHp, mp: arena.me.mp, x: arena.me.x, z: arena.me.z,
          facing: arena.me.facing, holding: arena.held?.name ?? null, guard: arena.me.guard,
          fall: arena.me.fall, vy: arena.me.vy, lifted: !!arena.me.lifted, thrown: !!arena.me.thrown,
          ...(arena.me.holdPunches != null ? { holdPunches: arena.me.holdPunches } : {}),
          // The game's last presses (px.js P3), to trace the key entry.
          keyHistory: arena.me.keyHistory,
          // The special readers past stage 0, to check the key entry after the fact.
          ...(() => {
            const r = Object.entries(arena.me.readers ?? {}).filter(([, s]) => s > 0);
            return r.length ? { readers: Object.fromEntries(r) } : {};
          })() },
    // MP and guard: whether the foe could afford a special when it swung
    // instead (the user, 2026-10-18).
    threats: arena.threats.map((t) => ({ slot: t.slot, name: t.name, frame: t.frame,
      doing: t.doing, vulnerable: t.vulnerable, hp: t.hp, mp: t.mp, guard: t.guard,
      fall: t.fall, vy: t.vy, ...(t.airTicks != null ? { airTicks: t.airTicks } : {}),
      dx: Math.round(t.dx), dz: Math.round(t.dz), dy: Math.round(t.dy),
      onScreen: !!t.onScreen, facing: t.facing, waiting: t.waiting })),
    // Logged only, to check the lane dodge after the fact: whether a throw
    // or star on our line was seen on this tick.
    lane: (() => { const l = laneDanger(arena); return l ? { dz: Math.round(l.laneDz), eta: +l.eta.toFixed(1), what: l.what } : null; })(),
    // `dx`/`dz` and `inFlight` are what make a thrown weapon checkable after
    // the fact: with range alone, a weapon crossing the stage and one lying
    // beside us look the same in the log. `speed` is the measured closing
    // rate, which is what the dodge's reaction maths is built on.
    items: arena.items.map((i) => ({ slot: i.slot, name: i.name, side: sideOf(arena, i.group), state: stateOf(i),
      range: Math.round(i.range), dx: Math.round(i.dx), dz: Math.round(i.dz), dy: Math.round(i.dy),
      inFlight: !!i.inFlight, closing: !!i.closing, passed: !!i.passed,
      hostile: !!i.hostile, speed: Math.round(i.speed ?? 0), vz: +(i.vz ?? 0).toFixed(1),
      ...(i.holder != null ? { holder: i.holder } : {}) })),
    // Cast energy while it is moving, both sides'; an ended ball keeps its
    // pool slot and would otherwise fill this with dead objects.
    energy: [...arena.energy, ...(arena.ownEnergy ?? [])].filter((i) => i.inFlight).map((i) => ({ slot: i.slot,
      name: i.name, side: i.group === arena.me.team ? 'ours' : 'foe', state: 'flying',
      range: Math.round(i.range), dx: Math.round(i.dx), dz: Math.round(i.dz), dy: Math.round(i.dy), closing: !!i.closing,
      hostile: !!i.hostile, speed: Math.round(i.speed ?? 0), vz: +(i.vz ?? 0).toFixed(1), hp: i.hp })),
    walls: (arena.walls ?? []).map((w) => ({ slot: w.slot, name: w.name, field: !!w.field,
      range: Math.round(w.range), dx: Math.round(w.dx), dz: Math.round(w.dz), dy: Math.round(w.dy) })),
  };
}
/**
 * Our keys reaching the game is proved by a frame only a key makes: walking,
 * running, attacking, jumping, dashing or blocking (states 1-5 and 7; a hit
 * cannot put us in any of them). This many ticks with keys down and none of
 * those frames ends the run. It replaced the attack pressed before the fight
 * (2026-09-22 to 2026-10-16), which cost 0.8 s of every run; it caught a game
 * that had stopped taking keys or a covered window 7 times.
 */
const INPUT_PROOF_TICKS = 90;
const KEY_STATES = new Set([1, 2, 3, 4, 5, 7]);
/**
 * How long a decided match keeps running before the loop stops. Past this the
 * run only logs a corpse or an empty stage and pays for Jev calls about
 * nothing: two of three recent runs spent over half their decisions after the
 * enemy was dead.
 */
const DECIDED_TICKS = 90;
/** How long a chosen roll keeps the reflex off: run-up, tumble, and a margin. */
const ROLL_OWNS_MS = 1000;

/**
 * Every new answer takes the keys, an attack still walking in included.
 * Removed on 2026-11-02, from Argon's review: a 20-tick hold that kept an
 * attack walking in against the next attack or move-in answer (2026-09-28, at
 * 350 ms between answers; removed once before in 76facef, when Dennis dealt
 * 307 a game and won 1 of 10, against 464 and 2 of 10 with it, difficult), and
 * the punch pressed for a wait or move-in answer with the enemy inside the
 * plain attack's reach (2026-10-19, "we can settle for melee in melee range
 * always"). Answers now come every 90-120 ms, so the next one is the fix for
 * a stale one.
 */
/**
 * Whether this frame is inside a move's MP loop (Firen's fire run 257-261 and breath 270-275, Dennis's whirlwind kick
 * 284-287): the frames reached from one that takes MP and ends on Defend, by `next`, until they come round again. The
 * loop's frames that cost nothing (the whirlwind's 284-285, the breath's 270-271) count too: a direction held against
 * the whirlwind on 285 ended it with 117 MP left (2026-11-12T10-01-58, tick 36).
 */
const loopSets = new Map();
/** A falling enemy this far off lands out of a held loop's reach (Firen's fire run and breath, Dennis's whirlwind), so the loop ends to keep its MP. Not a menu filter: the menu no longer hides attacks on a falling enemy (council lf2-s8 D6). */
const LOOP_FALL_CLEAR = 100;
/** Past a loop move's reach by this much, and moving away, it is out of it. */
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

// A special, or one of the close-range attacks (once grouped as kinds in nest.mjs, gone 2026-11-19).
const isAttack = (a) => a.startsWith('special_') || ['dash_attack', 'run_attack', 'jump_attack', 'rush_attack', 'punch'].includes(a);
/**
 * No question goes out while the fighter cannot act for longer than an answer
 * takes, and the first one goes out so that it lands as it can act again.
 * 32% of 7455 answers at 350 ms landed while Dennis was knocked down (16%),
 * staggered (13%) or in a broken guard (3%), about a fight that had moved on.
 */
const DOWN = new Set(['knocked_down', ...REELING, 'broken_guard']);
/**
 * The same for the fighter's own move: a swing and its recovery, a shot, a
 * landing, a skid. Across 463 runs 36% of the answers that took the keys
 * arrived during one; of the melee answers among them 23% were replaced by
 * the next answer before the fighter could act and 33% ever pressed a key,
 * against 83% of those that arrived with it free (scratch/busy-answers.mjs).
 * Only a move whose end the frames give counts. The prediction is seldom
 * late: at p90 it ran over the real end by 2 ticks or less for every fighter
 * and pose but Davis's wind-up (5), Firen's wind-up and recovery and Woody's shot
 * (3). An early one, when a combo chains on, only asks sooner
 * (scratch/own-move-end.mjs).
 */
const OWN_MOVE = new Set(['winding_up_attack', 'attacking', 'recovering', 'shooting', 'landing',
                          'skidding', 'picking_up', 'throwing']);
/**
 * The options not offered this ask, one per name with its reason, for the
 * panel to draw dimmed under the offered ones: hidden, the list read as all
 * the fighter could do (the user, 2026-10-18). Each reason is cut to a few
 * words from its rule ("cut the desc of the attacks that are withheld even
 * more", note 2026-10-20T22-42-13); the full text stays in the judgements.
 */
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
/** A withheld option's reason in a few words: by its rule, else the text up to its first comma, colon or bracket. */
const shortReason = (w) => SHORT_REASON[w.rule]?.(w) ?? w.because.split(/[,:(]/)[0].trim();

/** The key codes px.js counts as held right now (XELe.Z0), or null when it cannot be read. */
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
                               staleMs = STALE_MS, inFlightMax = MAX_IN_FLIGHT, verifyInput = true } = {}) {
  const period = 1000 / hz;
  // `hz` is only the fallback pace, for a pool that cannot wait on a frame.
  const sync = typeof pool.next === 'function' && !noSync;
  const timing = { gap: [], wait: [], work: [] };
  let lastT0 = 0;
  let until = Date.now() + seconds * 1000;

  let tick = 0;
  let action = 'wait';
  let source = 'idle';
  let idleWhy = 'no answer yet';   // why source is idle, for the log
  let prevKeys = [];               // keys down the tick before, to count new presses
  let stance = null;
  let burst = null;
  let inFlight = [];       // asks not yet carried out, oldest first
  const unlogged = new Set();  // asks whose answer is not yet written, awaited at the end
  let appliedMs = 0;       // when the answer last carried out was asked
  let planned = null;      // the cached plan for the current action
  let plannedFor = null;   // which action it was planned for
  let lastAsk = 0;
  let lastDoing = null;    // what our fighter was doing the tick before
  let lastFoe = null;      // the nearest enemy's slot and what it was doing the tick before (CHANGE_DOINGS)
  let changePending = false; // a change seen while no ask could go out, asked at the first tick one can
  let lastFlying = new Set();   // the slots flying at us the tick before
  let wasFalling = false;  // whether the flip could still be pressed the tick before (`fallOptions`)
  let fallSince = 0;       // when the fall in which the flip could be pressed began
  let flipped = false;     // flipped upright and not yet past the landing crouch
  let landing = null;      // the latest landing answer (`landingOptions`, the menu while the flip rows)
  let landingTappedFor = -1; // the fall (`fallSince`) whose landing keys went in
  let flipAsked = false;   // the flip's mid-air ask has been due (once a flip)
  const windowAsked = new Map();  // follow-up links asked for (`key>to@endFrame`), until each closes (`nextWindow`)
  let lastGuard = 0;       // our guard meter the tick before: it rises when the block takes a hit
  let lastLandingTick = -2; // the last tick on the landing crouch, to count each landing once
  let shown = { policy: policy.name, model: policy.model ?? null };   // what the overlay is currently saying
  let fatal = null;                      // an error that ends the game: no credit, a bad key or request
  let forceDraw = false;                 // set when an answer lands, cleared once drawn
  let deadStreak = 0;                    // consecutive not-alive reads (debounce)
  let loneWalk = 0;                      // ticks walking with no direction key of ours down
  let confirmedDead = false;             // once true, every later tick logs as dead
  let noEnemyStreak = 0;
  let idleTicks = 0;      // consecutive ticks a chosen action has pressed nothing
  const counts = { ticks: 0, decisions: 0, misses: 0, reflexes: 0, stale: 0, bursts: 0, dead: 0,
                   defused: 0, unstuck: 0, outcome: 'time',
                   // Alive ticks and new key presses by who held the keys (controlOf), and
                   // ticks each enemy was in the threat list, for `vs`. Logging only.
                   control: { ticks: {}, presses: {} }, foes: {} };
  const controlOf = (src, reflexNow, struck) => (src === 'reflex' ? `reflex:${reflexNow?.kind ?? 'other'}`
    : src === policy.name ? (struck ? 'block_strike' : 'model') : src);

  // One tracker for the whole run, so fighters left over from an earlier match
  // drop out of the threat list about a second in.
  const isLive = createLiveness();
  // And one for the weapon in hand, which is confirmed by motion rather than by
  // the fighter merely standing next to something on the ground.
  const heldTracker = createHeldTracker();
  // And one for weapons in flight, which is the only way a thrown weapon is
  // told apart from one lying on the ground.
  const motionTracker = createItemMotion();
  // Cast energy is tracked apart: it never rests, so any move is flight.
  const energyTracker = createItemMotion({ slack: ENERGY_SLACK });
  const ownEnergyTracker = createItemMotion({ slack: ENERGY_SLACK });
  // And how fast each enemy's depth gap is closing, for the options.
  const depthTrend = createDepthTrend();
  // What was in play and never read; see coverage.mjs.
  const coverage = createCoverage();
  // And the reflex layer's own state, so its block is a finite parry with a rest
  // between rather than a guard held until it breaks.
  const reflexFor = createReflex();
  // Ticks into each enemy's plain jump, said in the long leap option (`leapText`).
  const jumpClock = createJumpClock();

  let profile = profileFor(name);
  if (!profile) throw new Error(`no derived profile for ${name} — rebuild build/_profiles.json`);
  // Where the camera can go, so "on screen" can be worked out from positions.
  const stageWidth = await readStageWidth(cdp);
  const stageDepth = await readStageDepth(cdp);
  // In the manifest, so a review can place the camera at the stage's right end.
  counts.stageWidth = stageWidth;

  // The game paused (Esc) is a person looking at the fight. Nothing is asked
  // or pressed until it resumes, the paused time is added back to the run, and
  // anything typed into the pause box is logged against the tick the pause
  // began on.
  let rollUntil = 0;
  let standing = null;     // Jev's latest answer, for when a reflex lets go
  let deferred = null;     // a different answer waiting for a committed special
  let answered = null;     // Jev's latest answer, kept even once applied
  let gripSince = 0, wasHolding = false;   // when the current hold of an enemy began
  let holdPunches = 0, holdFrame = null;   // punches started in that hold, for the state
  let moveTarget = null;   // B2: the slot of the enemy the current move was planned at
  const receipts = createReceipts();   // B8: execution receipts in the tick rows
  let freshExec = false;               // an answer accepted on this tick that starts its move again
  let attackOf = null;     // the Jev attack holding the keys, and since which tick
  let attackTick = 0;
  let pressedOf = -1;      // the attackTick of the last attack counted as pressed
  // Attacks taken up from an answer, and those that pressed Attack: more
  // answers mean more chances to replace an attack before it lands.
  const pressed = () => {
    if (attackOf && pressedOf !== attackTick) { pressedOf = attackTick; counts.attacksPressed = (counts.attacksPressed ?? 0) + 1; }
  };
  let released = false;    // the hold let go: a hit taken since the attack was chosen
  let lastMyHp = null;
  // The model's attack, taken up and not yet pressed, inside its hold (`SETUP_HOLD_TICKS`).
  const settingUp = (now) => !!attackOf && attackOf === action && source === policy.name && pressedOf !== attackTick
    && now - attackTick < SETUP_HOLD_TICKS && !released;
  let inputProven = !verifyInput;
  let pressedTicks = 0;    // ticks with keys down before input was proven
  let latencyMs = null;    // ask to arrival, smoothed
  const attackCode = (keys ?? P4_KEYS).attack;
  // Since when each danger has been in view (ms): a weapon or ball in the air by its slot, an enemy's attack by the
  // enemy's slot from its wind-up. The one rule below hands a block to an answer asked after that.
  const airSince = new Map();
  const swingSince = new Map();
  const PUNISHES = new Set(['grab']);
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
        inFlight = [];   // their answers would describe the fight before the pause
        await kb.releaseAll();
      }
      fromPage(await overlay?.update({ ...shown, paused: true }, { force: true }));
      if (!paused) {
        until += Date.now() - pausedAtMs;
        pausedAtMs = 0;
        lastAsk = 0;      // ask about the resumed fight at once
        await kb.releaseAll();
      } else {
        await new Promise((r) => setTimeout(r, 100));
      }
      continue;
    }

    // Frame-synced when the pool supports it: the read waits for the game's
    // next frame, so no timer sleeps between ticks.
    const tWait = performance.now();
    const live = sync ? await pool.next() : await pool.read();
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
    // Walking with none of our direction keys down is the game holding a key we
    // let go of. 1 to 3 ticks is a walk ending; since 11-06, 5 or more came 10
    // times, 7 of them 20 ticks or longer. Send the key-ups again.
    if (framesFor(arena.me.id)?.[arena.me.frame]?.state === 1 && !kb.holdsDirection()) {
      // Which keys the game itself counts as held (px.js XELe.Z0, set on
      // keydown, cleared on keyup) is logged first, to tell a lost key-up from
      // the game moving the fighter on its own (counts.stuckKeys).
      if (++loneWalk === 5) {
        (counts.stuckKeys ??= []).push({ tick, held: await gameHeldKeys(cdp) });
        await kb.unstick(); counts.unstuck++;
      }
    } else loneWalk = 0;
    // A transform changes the fighter's data file (Louis to LouisEX), and with
    // it the moves; the move list follows the fighter on screen.
    if (arena.me.name !== profile.name) profile = profileFor(arena.me.name) ?? profile;

    if (!arena.me.alive) {
      deadStreak++;
      await kb.releaseAll();
      // Still logged in full until the death is confirmed: the hit that ends a
      // lost game lands on these ticks, and every loss on 2026-10-17 had them
      // missing from the log.
      if (!confirmedDead && deadStreak < DEAD_CONFIRM_TICKS) run?.tick({ tick, dying: true, ...observed(arena) });
      if (deadStreak >= DEAD_CONFIRM_TICKS || confirmedDead) {
        confirmedDead = true;
        counts.dead++;
        if (counts.dead >= DECIDED_TICKS) { counts.outcome = 'lost'; break; }
        run?.tick({ tick, dead: true });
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
    // Every enemy at 0 HP (`foesDown`, arena.mjs): defence only until the game ends. No asks and no attack, but the
    // last-moment block, the lane dodge and the fire step still answer anything still flying or burning: px.js names
    // the winner 80 ticks after one team is left, by who is alive then, and a ball or a thrown bat in the air can
    // still hit (2 of 44 killed runs; one 35 HP hit, 2026-11-25T23-42-18 t1714-1715; lf2-s6, the user 2026-11-30).
    const over = !!arena.foesDown;
    if (over) counts.foesDownTicks = (counts.foesDownTicks ?? 0) + 1;

    // --- a decision that arrived since the last tick, read before the reflex is checked: read after it, the reflex
    // kept the keys a tick past an answer that had already landed (grip kept tick 2 on a 48 ms reply,
    // 2026-11-25T22-26-42 t800; lf2-s5). The newest answer wins: one asked before an answer already carried out, or
    // landing on the same tick as a newer one, describes an older fight.
    const landed = inFlight.filter((r) => r.settled);
    if (landed.length) inFlight = inFlight.filter((r) => !r.settled);
    let newest = landed.findLast((r) => r.result?.action) ?? landed.at(-1);
    for (const r of landed) {
      if (r === newest && r.askedAtMs > appliedMs) continue;
      if (r.result?.action) counts.overtaken = (counts.overtaken ?? 0) + 1;
      else counts.misses++;
      if (r === newest) newest = null;
    }
    if (newest?.result?.action) {
      const { result, askedAtMs } = newest;
      appliedMs = askedAtMs;
      answered = { action: result.action, askedAtMs };
      // Each answer gets its own idle count: carried over, a fresh answer was re-asked after 1-3 idle ticks of its own
      // (lf2-s4 bug 6).
      idleTicks = 0;
    }
    // The latest answer decides the landing (lf2-s10, Seat C): a landing move asked later replaces it, and a normal
    // answer asked later than it clears it, so the crouch takes no keys and the normal answer plays after it.
    if (LANDINGS.has(newest?.result?.action)) landing = { choice: newest.result.action, askedAtMs: newest.askedAtMs };
    else if (newest?.result?.action && landing && newest.askedAtMs > landing.askedAtMs) landing = null;

    // --- the layer that cannot wait for a network call
    const nowMs = Date.now();
    const inAir = new Set([...(arena.items ?? []).filter((i) => i.inFlight), ...(arena.energy ?? [])].map((i) => i.slot));
    for (const s of inAir) if (!airSince.has(s)) airSince.set(s, nowMs);
    for (const s of airSince.keys()) if (!inAir.has(s)) airSince.delete(s);
    const swinging = new Set(arena.threats.filter((t) => SWINGS.has(doing(t))).map((t) => t.slot));
    for (const s of swinging) if (!swingSince.has(s)) swingSince.set(s, nowMs);
    for (const s of swingSince.keys()) if (!swinging.has(s)) swingSince.delete(s);
    const airTicks = jumpClock(arena, tick);
    for (const t of arena.threats) { const at = airTicks(t.slot); if (at != null) t.airTicks = at; }
    let reflex = reflexFor(arena, { profile });
    if (over && reflex && !DEFENCE.has(reflex.kind)) reflex = null;
    // A hold of the enemy by the neck is the model's from its start (no grip reflex since 2026-11-30, the user: the
    // hold's timer, 300 at the catch and 7 a tick on the held frame, leaves about 40 ticks before it lets go, and the
    // answer lands in 2-3). A new hold asks at once (`changeNow`) and lets go of whatever was held: the walk's arrow
    // key with the coming Attack would throw instead of punching. Until the answer, nothing is pressed.
    const holding = doing(arena.me) === 'holding_enemy';
    const holdStarted = holding && !wasHolding;
    if (holdStarted) { gripSince = Date.now(); holdPunches = 0; }
    wasHolding = holding;
    if (arena.me.frame === HOLD_PUNCH_FRAME && holdFrame !== HOLD_PUNCH_FRAME) holdPunches++;
    holdFrame = arena.me.frame;
    if (NECK_HOLD.has(arena.me.frame)) arena.me.holdPunches = holdPunches;
    if (holdStarted && !GRIP_ACTIONS.has(action)) {
      action = 'wait'; source = 'idle'; stance = null; plannedFor = null; deferred = null; standing = null;
      idleWhy = 'the hold began';
    }
    // Out of a ground fire, an answer that moves the fighter (a run, a roll, a jump, a dash, a special) is left to
    // carry it out; standing, blocking or punching where it stands is not.
    if (reflex?.kind === 'fire_step' && answered && Date.now() - answered.askedAtMs <= staleMs
        && !['wait', 'defend', 'punch', null, undefined].includes(answered.action)) reflex = null;
    // The grab does not cut into a special being keyed in, or into a run in
    // at a helpless enemy (`helpless` in actions.mjs).
    if (PUNISHES.has(reflex?.action) && source === policy.name
        && (planned?.busy?.() || planned?.committed?.())) reflex = null;
    // No block from a frame that loops on MP (Firen's fire run and breath, Dennis's whirlwind kick): Defend there only
    // ends the move, into its end frames, and blocks nothing. Forced fire runs v Freeze, 2026-11-12T09-56-34: 4 of 10
    // ended by the block reflex's Defend (ticks 51, 210, 426, 452; the user, 2026-11-12: the run goes until MP runs out).
    if (reflex?.action === 'defend' && inMpLoop(framesFor(arena.me.id), arena.me.id, arena.me.frame)) reflex = null;
    // A roll owns the keys until it is done, since the block would cut it
    // short — except against a weapon about to land during the run-up, where
    // Defend is what starts the tumble anyway (running + Defend is the roll).
    // A lane dodge also goes ahead of a roll still walking into its run: the
    // run is along the star's line, and stars are faster than a run.
    if (Date.now() < rollUntil) {
      const running = doing(arena.me) === 'running';
      const dodge = reflex?.action?.startsWith('dodge_') && !running && !ROLLING(arena.me.frame);
      const block = reflex?.thrown && reflex.action === 'defend' && reflex.eta <= 3 && !ROLLING(arena.me.frame);
      if (dodge) rollUntil = 0;
      else if (!block) reflex = null;
    }
    // A special whose Defend has been pressed is already in a block pose, and
    // the star that interrupted it restarted it: against a steady thrower 1
    // blastpush in 12 fired. So a half-played special is left to finish.
    // Only the block waits for it; a lane dodge does not, since a special held
    // at its last press stands in the star's line out of its block pose (111 hp
    // were lost that way in one run). Holding off the swing block and later
    // answers as well (080205e, ddea175) was removed after 12 on/off games:
    // Davis dealt less with it on (75 v 103 and 118 v 194 per 1000 ticks).
    const special = source === policy.name && planned?.busy?.();
    if (reflex?.action === 'defend' && reflex.thrown && special) reflex = null;
    // The landing after a flip is the model's (`landingOptions`): on the
    // crouch Defend rolls, so the block against a weapon would roll where the
    // model chose otherwise, or where it had not answered.
    const myFrames = framesFor(arena.me.id);
    // A plain jump lands on the same crouch, so it gets the flip's rule too (council lf2-s8 E; the user, 2026-12-01:
    // "this needs to match our new analogy for the flip"): asked mid-air, the crouch's moves beside the normal menu, no
    // block reflex rolling on the crouch (a block rolled on 155 of 3,376 plain-jump landings, research/landing-roll.html).
    // Not a jump attack or a special in the air: their own plan presses there.
    const plainJump = PLAIN_JUMP.has(arena.me.frame) && action !== 'jump_attack' && !String(action).startsWith('special_')
      && !String(action).startsWith('then_');
    if (plainJump && !flipped) fallSince = Date.now();
    if (flipping(myFrames, arena.me) || plainJump) flipped = true;
    else if (arena.me.frame !== FLIP_LANDING) flipped = false;
    if (flipped) reflex = null;
    if (!flipped) flipAsked = false;
    // The block took a hit: the guard meter rises while blocking (or the blocked-hit frame shows). The strike from the
    // block is asked now, in the 13-18 ticks the guard frame stays open with the specials on it (lf2-s6).
    const blockTook = doing(arena.me) === 'blocking' && (arena.me.guard ?? 0) > lastGuard;
    lastGuard = arena.me.guard ?? 0;
    // The one rule for the blocks (lf2-s5, lf2-s6; the user 2026-11-29/30): a block keeps the keys only until the
    // model has answered an ask that already showed the danger; from then on that answer stands, whatever it is, worn
    // guard or not. It replaces the special cases where an answer beat the block: a ball-stopping special
    // (`stopsBall`), a punch that sends the ball back (`punchBack`), the worn block, and before them `dodgesBall`.
    // The model chooses Defend itself against a ball it is shown (119 of 169 replies, lf2-s5). A danger no answer has
    // seen yet, or one thrown in the last ticks before the reply, still gets the last-moment block.
    const since = reflex?.kind === 'block_thrown' ? airSince.get(reflex.slot)
      : reflex?.kind === 'block_swing' ? swingSince.get(reflex.threat?.slot) : undefined;
    if (!over && since != null && answered && answered.askedAtMs >= since && Date.now() - answered.askedAtMs <= staleMs) {
      counts.answerOwns = (counts.answerOwns ?? 0) + 1;
      if (source === 'reflex') standing = answered;
      reflex = null;
    }
    if (reflex) {
      counts.reflexes++;
      deferred = null;     // the reflex hands back through `standing`
      // A reflex tick is a new order, re-planned.
      plannedFor = null;
      action = reflex.action; source = 'reflex'; stance = null;
    }

    // --- the decision that arrived since the last tick, applied below (read above, before the reflex)
    if (newest) {
      const { result, askedAtMs, rolling } = newest;
      const tookMs = Date.now() - askedAtMs;
      latencyMs = latencyMs == null ? tookMs : 0.8 * latencyMs + 0.2 * tookMs;
      if (Date.now() - askedAtMs > staleMs) counts.stale++;
      // A roll asked for while the last roll was already under way is the
      // same answer to the same moment, so it does not start a second one:
      // Dennis rolled again from 222 away, the enemy long out of reach, on an
      // answer asked as the first roll began (note 2026-10-04T18-33-30, tick 607).
      // Only while the roll owns the keys (`rollUntil`): a roll answer stays in
      // force after the tumble, and 7 of 39 repeats dropped were asked 34-57
      // ticks after it began, leaving the fighter standing (2026-10-04 games,
      // scratch/roll-repeat-drops.mjs).
      else if (result?.action === 'roll_away' && rolling && action === 'roll_away') {
        counts.rollRepeats = (counts.rollRepeats ?? 0) + 1;
      }
      // An attack still being set up stays when the new answer is a close call (`CLOSE_CALL`).
      else if (result?.action && result.action !== action && settingUp(tick)
               && (result.answers?.action?.probabilities?.[action] ?? 0)
                 >= CLOSE_CALL * (result.answers?.action?.probabilities?.[result.action] ?? 1)) {
        counts.keptSetup = (counts.keptSetup ?? 0) + 1;
        standing = { action, askedAtMs };
      }
      // A special being keyed in or chained finishes first; see `committed`
      // in actions.mjs. The answer takes over as soon as it lets go.
      else if (result?.action && result.action !== action && source === policy.name
               && planned?.committed?.()) {
        deferred = standing = { action: result.action, askedAtMs };
        counts.deferred = (counts.deferred ?? 0) + 1;
      }
      // A thrown weapon is already in the air and the block answers it, so that
      // one reflex holds against a late answer; everything else steps aside.
      // The roll is the exception: nothing hits it either, so it may replace the
      // block when the weapon is far enough off for the roll to start first.
      // Without this, a roll chosen against Rudolf's stars — most of the times
      // it is offered — was always overruled by the block.
      else if (result?.action && (!(reflex?.thrown || reflex?.owns)
               || (result.action === 'roll_away' && reflex.eta >= ROLL_START_TICKS))) {
        // Each answer owns one execution, except that the same answer arriving
        // while a special is half played lets it finish. A special takes 15
        // ticks, about one decision interval, so restarting it on every repeat
        // meant it rarely completed. Once its keys are in, it finishes while the
        // fighter is still in the special's own frames (by the frame's name in
        // the data): a restart there dropped an energy chain (88% one shot when
        // the same answer arrived during frames 235-241, 40% otherwise), and the
        // restart's Defend ended Firen's fire run 3-4 ticks in. This replaces the
        // 4 ticks after the last press that committed() held (the user,
        // 2026-11-12: no artificial delay).
        const ownFrames = framesFor(arena.me.id)?.[arena.me.frame]?.name;
        const finishing = result.action === action && source === policy.name
          && (planned?.busy?.() || planned?.committed?.() || (ownFrames && action === `special_${ownFrames}`));
        action = result.action; source = policy.name; stance = null;
        if (!finishing) { plannedFor = null; freshExec = true; }
        if (action === 'roll_away') rollUntil = Date.now() + ROLL_OWNS_MS;

        standing = { action, askedAtMs };
      } else if (result?.action) {
        // Overruled by the block for now, but still the answer for when the
        // weapon has passed.
        standing = { action: result.action, askedAtMs };
      } else counts.misses++;
      shown = {
        ...shown,
        latencyMs: result?.latencyMs ?? null,
        // Which model answered, so a game with Drex in the seat says so.
        model: result?.model ?? shown.model,
        confidence: result?.answers?.action?.confidence ?? null,
        probabilities: result?.answers?.action?.probabilities ?? null,
        // The follow-up per grouped kind ("which special"), keyed by the kind
        // as it appears among the probabilities above.
        followUps: Object.fromEntries(Object.entries(result?.answers ?? {})
          .filter(([k]) => k.startsWith('which_'))
          .map(([k, a]) => [k.slice('which_'.length), { probabilities: a.probabilities ?? {}, choice: a.choice }])),
      };
      forceDraw = true;
    }

    if (deferred && source === policy.name && !planned?.committed?.()) {
      if (Date.now() - deferred.askedAtMs <= staleMs) {
        action = deferred.action; stance = null;
        plannedFor = null;
        if (action === 'roll_away') rollUntil = Date.now() + ROLL_OWNS_MS;

      }
      deferred = null;
    }

    // A hold answer stays in force for the whole hold, not for staleMs (a throw keys only on the frame between
    // punches, so one that misses it is tried at the next), and only while we hold: out of a hold, the hold's moves
    // end, an answer landing after it included. Kept on, the last punch_held keyed a plain punch or shot after 10 of
    // 32 holds (82 games, 11-22..26).
    if (!holding && GRIP_ACTIONS.has(action)) {
      action = 'wait'; source = 'idle'; stance = null; plannedFor = null; deferred = null;
      idleWhy = 'the hold ended';
    }

    // A landing answer is for the landing only: once the flip is over, it ends and the next answer is asked at once.
    // A normal answer given during the flip waits for the crouch to end (`landingNow` presses nothing till then).
    if (!flipped && LANDINGS.has(action) && source === policy.name) {
      action = 'wait'; source = 'idle'; stance = null; plannedFor = null; idleWhy = 'landed'; lastAsk = 0;
    }

    // --- once the reflex lets go, Jev's latest answer takes the keys back.
    // Before, an answer that landed while a star was being blocked was thrown
    // away, and the fighter stood in a dropped guard until the next decision:
    // the observer's "blocks the volley but never hits back while Rudolf
    // reloads".
    if (!reflex && standing && Date.now() - standing.askedAtMs <= staleMs && source === 'reflex') {
      action = standing.action; source = policy.name; stance = null;
      plannedFor = null; freshExec = true;
      if (action === 'roll_away') rollUntil = Date.now() + ROLL_OWNS_MS;
      standing = null;
    } else if (!reflex && source === 'reflex') {
      // A reflex's keys end with the reflex. With no fresh answer to hand back
      // to, the last one stayed on: when eight decision calls in a row timed
      // out (2026-09-24T20-09-01, from tick 1379), a lane dodge was held for
      // 275 ticks into the top edge of the stage.
      action = 'wait'; source = 'idle'; stance = null;
      plannedFor = null;
      idleWhy = standing ? 'answer too old' : 'no answer since the reflex';
    }
    if (over && !reflex) {
      action = 'wait'; source = 'idle'; stance = null; plannedFor = null; deferred = null; standing = null;
      idleWhy = 'every enemy is down';
    }

    // --- ask for the next one, without waiting for it
    // Not while down or in its own move for longer than an answer takes to
    // arrive; see DOWN and OWN_MOVE.
    const myDoing = doing(arena.me);
    const doingBefore = lastDoing;
    lastDoing = myDoing;
    const left = DOWN.has(myDoing) || OWN_MOVE.has(myDoing)
      ? ticksToEnd(framesFor(arena.me.id), arena.me.frame, arena.me.waiting ?? 0) : 0;
    // A fall has no fixed end, so it would wait out the
    // whole fall; while the flip can still be pressed it asks (`fallOptions`).
    const falling = canFlip(framesFor(arena.me.id), arena.me);
    if (falling && !wasFalling) fallSince = Date.now();
    const downFor = DOWN.has(myDoing) && !falling ? left : 0;
    const ownFor = OWN_MOVE.has(myDoing) && Number.isFinite(left) ? left : 0;
    const replyMs = latencyMs ?? REPLY_GUESS_MS;
    const lead = Math.ceil(replyMs * hz / 1000);
    // A question timed to land as the enemy got up (2026-10-20) was taken out
    // on 2026-10-29: over 1038 get-ups before it and 604 after, the answer in
    // use at the get-up was 19 and 17 ticks old, damage in the next 3 s
    // dealt/taken 18.7/26.9 and 17.9/26.3, and with three asks out a new
    // answer lands every 3 ticks anyway (scratch/getup-ask.mjs).
    const foe = arena.threats[0];
    // The enemy starting an attack or a shot, or a new thing flying at us; see CHANGE_DOINGS.
    const foeDoing = foe ? doing(foe) : null;
    const flyingNow = new Set(arena.flying.map((i) => i.slot));
    // The start of a fall too: its answer has about 12 ticks to land.
    // Turning dizzy is its own edge: from attacking or shooting straight to dizzy (the log skips the short hurt frame)
    // the grouped test saw no change, 40 of 108 dizzy starts (lf2-s4 bug 3).
    // The flip's ask goes out mid-air, timed so its answer lands before the crouch: a reply's time and 2 ticks before
    // the landing (lf2-s7; `landsIn` from our height and fall speed). The flip is a median 6 ticks in the air (3-13).
    // A follow-up window ahead (a ball chain's next round, many_punch into singlong, a hold's specials): asked once
    // each, a reply's time and 2 ticks before it opens, under its own gate, not held off by the move under way
    // (lf2-s7 D2). At a round's first frame an earlier ask was still out about 200 times in 330, against 3-4 at the
    // window's start less 4; asked at the move's start, the state was 16-24 ticks old on long moves.
    // Each pass through a window is its own (Davis's fourth round leads back into the first one's frames; a hold
    // comes back to its frame between punches).
    // Each link of the window is asked for once by its own start (lf2-s9, #20): Deep's Attack link on 276 gets its
    // own ask after the Jump-only 275's; a run of frames keeping a link is one pass, not an ask per frame.
    const win = over ? null : nextWindow(myFrames, arena.me.frame, arena.me.waiting ?? 0);
    for (const [k, until] of windowAsked) if (tick > until) windowAsked.delete(k);
    // A three-key link (Defend, a direction, Jump or Attack: Woody's fly crash on 219) needs its first key 2 presses
    // before the window, so it is asked that much earlier (lf2-s10, Seat C: a 3-tick reply lost the Jump).
    // Marked as asked only when an ask actually goes out (below), so a tick with every seat taken does not burn the
    // link (lf2-s10 round 2, Seats A and C).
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
    // A change is kept until an ask goes out: with every seat taken by another change ask, the edge was lost and the
    // dizzy or new-hold ask never went (26 of 108 dizzy starts within 3 ticks of an earlier change, lf2-s4 bug 3).
    const changeNow = changeSeen || changePending;
    lastFoe = foe ? { slot: foe.slot, doing: foeDoing } : null;
    lastFlying = flyingNow;
    wasFalling = falling;
    const budgetOk = (policy.readyInMs?.() ?? 0) <= 0;
    // A change with every seat taken drops the oldest ask out; one sent on a
    // change is not dropped for another.
    // The move under way holds asks off until it nearly ends, except for its follow-up window.
    // Each link by its own lead, three-key links included (lf2-s10 round 2, Seat A).
    const ownOk = ownFor <= lead || (win?.links ?? []).some((l) => l.startsIn <= linkLead(l));
    const dropped = changeNow && inFlight.length >= inFlightMax && !burst
      && downFor <= lead && ownOk && budgetOk
      ? inFlight.find((r) => !r.settled && !r.onChange) : null;
    if (dropped) {
      dropped.superseded = true;
      inFlight = inFlight.filter((r) => r !== dropped);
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
    // Ticks an ask was due but the request budget had none to spare (client.mjs, PROVIDERS).
    if (due && downFor <= lead && ownOk && !budgetOk) counts.budgetWaits = (counts.budgetWaits ?? 0) + 1;
    changePending = changeNow;
    if (due && downFor <= lead && ownOk && budgetOk) {
      lastAsk = Date.now();
      changePending = false;
      for (const l of dueLinks) windowAsked.set(`${l.key}>${l.to}@${l.endFrame}`, tick + l.startsIn + l.lasts);
      if (changeNow) counts.changeAsks = (counts.changeAsks ?? 0) + 1;
      // Ticks until the answer takes effect, for options judged on arrival.
      arena.answerTicks = lead;
      const explain = {};
      // The arena as asked about, so scripts/replay-asks.mjs can rebuild the ask with later code.
      const arenaAt = JSON.parse(JSON.stringify(arena));
      const options = offer(arena, profile, explain);
      // The panel names the options as they are chosen, so the list on screen is
      // the list Jev was handed — not a redraw of the last answer's keys.
      shown = { ...shown, options: Object.keys(options), withheld: offPanel(explain.withheld, options) };
      forceDraw = true;
      // The question set is built once and both hashed and sent, so the schema
      // on record is the one the policy actually asked.
      const questions = policy.questions(options, arena);
      const { schema, questions: asked } = run?.useSchema(questions) ?? {};
      const askedAt = tick;
      const record = { settled: false, askedAt, askedAtMs: Date.now(), result: null, onChange: changeNow,
                       rolling: action === 'roll_away' && source === policy.name && Date.now() < rollUntil };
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

    // --- carry out whatever is current
    // The plan is cached while the action is unchanged. Re-planning every tick
    // recreated each stance from scratch, which silently reset any state it
    // kept — the aimed attack's sequence counter never got past its first
    // press, so the special was tapped into nothing and the fighter stood
    // there. The stance still re-reads the arena every tick; only its
    // construction is cached.
    // Up or Down held while our shot leaves steers it in depth: the model's
    // walk toward the enemy sent Henry's arrow 45 off the enemy's line
    // (2026-10-17T17-20-23, ticks 101-123). Only the key toward an enemy off
    // our line stays.
    const steadyShot = (hold, a, me) => {
      if (me !== 'shooting') return hold;
      const dz = targetOf(a, moveTarget)?.dz ?? 0;
      const { up, down } = keys ?? P4_KEYS;
      const toward = dz > BOT.HIT_Z ? down : dz < -BOT.HIT_Z ? up : null;
      return hold.filter((k) => (k !== up && k !== down) || k === toward);
    };
    // A move that steers along the lanes while Up or Down is held follows the enemy there: Firen's burning run (state
    // 19) and Deep's dash sword (state 301) at the fighter's running_speedz, px.js @867045; Dennis's whirlwind kick
    // and Woody's fly crash by their frames' dvz. Nothing held it before, so an enemy that stepped off the line left the
    // run going straight past (council lf2-s8 E; the user, 2026-12-01: "we need to account for this ... steering when
    // the enemy tries to evade the lanes and also see if this could apply to other specials").
    // B2: by the slot of the enemy the move was started at (steer.mjs).
    const steerLane = (hold, a) => steerAt(hold, a, keys ?? P4_KEYS, moveTarget);
    // Through the flip and its crouch only a landing move's keys go in, on the frames that take them
    // (`landingKeys`); any other answer waits for the crouch to end, since Defend on the crouch rolls.
    // A special that loops on its own until the MP runs out (Firen's fire breath and burning run: frames costing MP,
    // left only by pressing Defend or Jump) is ended with one Defend once the answer is something else. Without it the
    // fire poured on at a Freeze lying down after the model had picked "wait" (2026-11-07T00-41-30, ticks 1508-1543,
    // MP 59 to 14). The user: "agreed let's try it out for a while" (2026-11-07).
    const heldFrame = framesFor(arena.me.id)?.[arena.me.frame];
    // Not the burning run: it carries Firen at the enemy, and with an answer every tick the next one (run attack, close
    // distance) came within a few ticks and its Defend cut every run since 2026-11-07 to 5-6 ticks with MP left (5 of 5,
    // 11-07 to 11-11), against 3-86 ticks and up to 770 across the stage in the 63 runs of 10-30 to 11-07 (the user,
    // 2026-11-12: "firen decided to run but ended it early"). It still ends by itself when the MP runs out.
    // Since 2026-11-16 it ends when the move can no longer hit, not when the answer changes: the enemy knocked down or
    // falling clear, or (a move with a reach) past it and moving away. The answer flipping cut nearly every run to a
    // few ticks with the enemy still standing (breath and whirlwind kick a median 5 ticks since 11-07, against 46 and 19
    // before, 277 and 322 ticks of them run on an enemy already down), and the burning run's exemption is no longer
    // needed. The user, 2026-11-16: "the harness rule could stay ... small and not ground breaking yet useful".
    const loopTarget = targetOf(arena, moveTarget);
    const loopMove = heldFrame?.mp < 0 && heldFrame.transitions?.d != null ? findSpecial(profile, `special_${heldFrame.name}`) : null;
    const loopReach = loopMove?.range ?? loopMove?.reach ?? null;
    const heldEnd = !burst && !!loopMove && !!loopTarget
      && (loopTarget.doing === 'knocked_down' || (loopTarget.frame >= 180 && loopTarget.frame <= 191 && loopTarget.gap >= LOOP_FALL_CLEAR)
        || (loopReach != null && loopTarget.gap > loopReach + LOOP_REACH_SLACK && (loopTarget.xComing ?? 0) < 0));
    // A follow-up chosen mid-flip (Rudolf's jump sword from frames 108-109) is pressed by its own plan.
    const landingNow = flipped && !burst && !action.startsWith('then_')
      ? (landingKeys(framesFor(arena.me.id), arena.me) && landing && landing.askedAtMs >= fallSince ? landing.choice : 'none') : null;
    if (landingNow) {
      counts.landings = counts.landings ?? {};
      if (arena.me.frame === FLIP_LANDING && lastLandingTick !== tick - 1) counts.landings[landingNow] = (counts.landings[landingNow] ?? 0) + 1;
      if (arena.me.frame === FLIP_LANDING) lastLandingTick = tick;
      // One landing move a fall: once its keys went in, nothing more is pressed on that crouch (lf2-s10, Seat C).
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
      // Any answer during the move's own MP loop presses nothing until `heldEnd` ends it: the plan kept facing the enemy,
      // and the turn's direction key (held against the run) stopped Firen's fire run with MP left, 2 of 9 forced runs v
      // Freeze (2026-11-12T09-58-05, ticks 13-16 and 38-42). Since 2026-11-16 a different answer waits too, so it no
      // longer cuts the move.
      counts.loopHolds = (counts.loopHolds ?? 0) + 1;
      // Up or Down toward the enemy's lane still goes in: Firen's burning run is an MP loop and steers (lf2-s10, Seat C:
      // this branch held nothing, so the run never followed). Only Up/Down, never the turn's direction key.
      await kb.hold(steerLane([], arena));
    } else if (!burst && heldFrame?.name === 'teleport') {
      // No key goes in during a teleport: its last frames accept an Attack or a Jump, and the super punch came straight
      // out of them 120 from the enemy. The answer that lands as it ends picks from the real position (the user, 2026-11-08).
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
        moveTarget = arena.threats?.[0]?.slot ?? null;   // B2: the enemy this move is aimed at, kept for its whole run
        plannedFor = action;
        idleTicks = 0;
      }
      const plan = planned;
      if (plan?.kind === 'burst') {
        counts.bursts++;
        plannedFor = null;
        pressed();
        // Keys a stance or the block left down would play into the burst: a
        // dash attack started over a held Defend and a left from the block's
        // turn jumped Henry the wrong way and spent 18 MP on a special.
        burst = kb.hold([]).then(() => plan.run(kb)).finally(() => { burst = null; });
      } else if (plan?.kind === 'stance') {
        stance = plan.step;
        // B2: the plan reads its target as the first threat, so it is shown the enemy it was planned at first, and
        // aims and steers at the same one (sol's review, 12-02: it pressed Up toward a nearer slot 12 while steering
        // followed slot 11).
        const step = stance(aimedArena(arena, moveTarget), { down: kb.unseen, before: doingBefore });
        // A special the MP can't pay for now (`short`, actions.mjs): dropped and asked again at once, with the MP the
        // fighter has by then (D11: no wait for the MP, lf2-s6; 1 such start in 36 r7Y games).
        if (step.short && source === policy.name) {
          counts.shortDrops = (counts.shortDrops ?? 0) + 1;
          action = 'wait'; source = 'idle'; stance = null; plannedFor = null; idleWhy = 'short of MP for it';
          lastAsk = 0; released = true;
        }
        // A run started inside one tick (`tapStep`).
        if (step.run) await kb.quickDouble(step.run);
        // Only a stance that runs on purpose, or a special's own presses, may
        // press a direction again inside the double-tap window (keyboard.mjs).
        await kb.hold(steerLane(steadyShot(step.hold ?? [], arena, myDoing), arena), { again: !!plan.runs });
        for (const code of step.tap ?? []) {
          const sent = await kb.tap(code, undefined, { intended: !!step.special, again: !!plan.runs || !!step.special });
          // A turn held back as a double-tap would leave the Attack after it
          // facing away, so the rest waits for the next tick.
          if (!sent && step.turn) break;
        }
        // Nothing pressed and nothing mid-move: what this action was asked
        // about stopped holding. Ask again rather than sit out the interval.
        const empty = !step.hold?.length && !step.tap?.length;
        if (step.tap?.includes(attackCode) || step.hold?.includes(attackCode)) pressed();
        if (empty && source === policy.name && action !== 'wait' && !plan.busy?.()
            && !DOWN.has(myDoing) && !OWN_MOVE.has(myDoing)) {
          // It releases the setup hold too, which otherwise kept this re-ask out for its full 15 ticks (8 idle
          // stretches of 5+ ticks in 14 runs, up to 18; lf2-s3 D8).
          if (++idleTicks >= IDLE_REASK_TICKS) { lastAsk = 0; idleTicks = 0; released = true; }
        } else idleTicks = 0;
      } else {
        await kb.hold([]);
      }
    }

    const logged = source;
    // 22b415f removed the block strike (and its `strike` variable) but left this argument, so every game failed
    // on its first tick (found 12-02 at the start of the part 2 series). No strike path is left to count.
    const control = controlOf(logged, reflex, false);
    const keysNow = kb.stats.down;
    const pressedNow = keysNow.filter((k) => !prevKeys.includes(k)).length;
    prevKeys = [...keysNow];
    counts.control.ticks[control] = (counts.control.ticks[control] ?? 0) + 1;
    if (pressedNow) counts.control.presses[control] = (counts.control.presses[control] ?? 0) + pressedNow;
    const receipt = receipts.step({ action, by: control, fresh: freshExec, target: moveTarget, keys: keysNow,
      ownSlots: (arena.ownEnergy ?? []).map((e) => e.slot) });
    freshExec = false;
    run?.tick({
      tick,
      ...observed(arena), // its walls keep every wall with field/slot/range (a 3-wall copy here dropped standing fields)
      action, source: logged,
      // An answer that landed and waits: for a special to finish, or for the reflex to let go.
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
      // B8: which execution held the keys (id, action, model or reflex kind, target slot), the keys first pressed on
      // this tick, and our spawned objects with the execution that cast each.
      exec: receipt.exec, pressed: receipt.pressed,
      ...(Object.keys(receipt.owners).length && { cast: receipt.owners }),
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
      // Shown because a thrown weapon is invisible in every other reading: the
      // enemy looks idle and the weapon looks like something to walk over.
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
  counts.vs = Object.keys(counts.foes).filter((n) => counts.foes[n] >= 0.2 * most).join(', ') || null;
  counts.timing = summarise(timing);
  counts.coverage = coverage.report();

  await kb.releaseAll();
  // The asks still out at the end are logged before the run closes: their
  // answers came after it, and 115 of 30,775 asks (2026-10-22) had no row,
  // always the last 1-2 of a game. An ask ends at its deadline (1.4 s hosted, 300 ms local).
  await Promise.race([Promise.allSettled([...unlogged]), new Promise((r) => setTimeout(r, LAST_ASKS_MS))]);
  // A note typed in the last moments is still waiting in the page.
  fromPage(await overlay?.update({ ...shown, counts }, { force: true }));
  counts.defused = kb.stats.defused ?? 0;
  counts.heldBack = kb.stats.heldBack ?? 0;
  return counts;
}

/** Per-tick timings as percentiles: the loop's rate and where its time goes. */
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
