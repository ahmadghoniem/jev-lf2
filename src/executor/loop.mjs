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

import { readArena, doing, unhittable, createLiveness, createHeldTracker, createItemMotion, createDepthTrend, ENERGY_SLACK } from '../state/arena.mjs';
import { createCoverage } from '../telemetry/coverage.mjs';
import { profileFor, framesFor, REELING } from '../lf2data/tables.mjs';
import { ticksToEnd } from '../lf2data/frames.mjs';
import { GROUPS } from '../state/nest.mjs';
import { P4_KEYS } from './keyboard.mjs';
import { planAction, planBlockStrike, findSpecial, ROLL_START_TICKS, landingStep } from './actions.mjs';
import { createReflex, laneDanger, createJumpClock, jumpLeap, jumpLeapMove, blockStrike, blockAwaits, BLOCK_FREEZE_TICKS, BLOCK_STRIKE_FRAMES } from './reflex.mjs';
import { PRESS_EVERY, BOT, attackReach } from '../state/bot.mjs';
import { offer } from './policies.mjs';
import { GRIP_ACTIONS, canFlip, flipping, landingKeys, FLIP_LANDING } from '../state/options.mjs';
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
export const STALE_MS = 900;
/** The longest the end of a game waits for the asks still out (`runLoop`). */
const LAST_ASKS_MS = 2000;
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
export const DECIDE_EVERY_MS = 90;
/**
 * Asks out at once. At elephant-1's 257 ms replies, two out every 140 ms is
 * already at its floor (257 / 2 = 128); three lower it to 86, so 90 is kept.
 * The answer in force on ticks the fighter can act was 10 ticks old against
 * 11, and a new one landed every 3 ticks against 5 (2026-10-28).
 */
export const MAX_IN_FLIGHT = 3;
/** The reply time assumed before the first is timed: elephant-9b's median, 2026-10-22. */
const REPLY_GUESS_MS = 260;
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
const CHANGE_DOINGS = new Set(['winding_up_attack', 'attacking', 'shooting']);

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
          // The game's last presses (px.js P3), to trace team shouts.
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
 * An attack Jev chose keeps the keys from the next attack or
 * move-in answer until its attack key is pressed, for up to this many ticks.
 * In 30 games at 350 ms, 64% of attack answers ended before Attack was ever
 * pressed; 43-48% were replaced by the next answer after a median 10-11 ticks
 * (one answer interval), with the enemy a median 141-148 away, still walking
 * in (2026-09-28). Two intervals give that walk room to finish.
 * Removed in 76facef and put back: without it Dennis dealt 307 per game and
 * won 1 of 10, against 464 and 2 of 10 with it (difficult, 2026-09-29).
 */
const HOLD_TICKS = 20;
const isAttack = (a) => GROUPS.some((g) => (g.name === 'special_move' || g.name === 'melee_attack') && g.match(a));
const MOVES_IN = GROUPS.find((g) => g.name === 'move_toward').match;
/** Answers that wait for an attack walking in; a roll, a block or a retreat does not. */
const waitsForAttack = (a) => isAttack(a) || MOVES_IN(a);
/** What an attack can still be walking in from. */
const HOLDABLE = new Set(['neutral', 'walking', 'running', 'blocking', 'landing', 'skidding', 'rolling', 'flipping']);
/**
 * Melee in melee range: with an enemy that can be hit inside the plain
 * attack's reach and on our line, a wait or move-in answer, or none, punches
 * at once rather than waiting for the next answer. Answers come 11-16 ticks
 * after the picture they judge; of 19 first hits taken under a wait in 20
 * games, 10 landed after the enemy had walked in since that picture, with the
 * next answer (an attack or a step back) arriving after the hit (2026-10-19,
 * CRAZY). User: "we can settle for melee in melee range always", and "melee
 * range shouldn't be wide so that drex could choose specials": only the plain
 * attack's own reach counts, and closing in is unchanged.
 */
const MELEE_FREE = new Set(['neutral', 'walking', 'running']);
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
  mp: (w) => `${w.because.match(/\d+/)?.[0] ?? ''} MP`, far: () => 'too far', close: () => 'too close',
  inBand: () => 'too close', outOfRange: () => 'out of range', offScreen: () => 'off screen',
  executor: () => 'can\'t from here', noThreat: () => 'nothing coming', runWindow: () => 'not reeling',
  fightBack: () => 'out of its reach', targetDown: () => 'enemy down', keepOut: () => 'shoot instead',
  plainInReach: () => 'plain attack reaches', needs: () => 'nothing to act on', cannotEvade: () => 'busy',
};
/** A withheld option's reason in a few words: by its rule, else the text up to its first comma, colon or bracket. */
const shortReason = (w) => SHORT_REASON[w.rule]?.(w) ?? w.because.split(/[,:(]/)[0].trim();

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
  // The order is the bot's own leap (`jumpLeap`): it runs as a model answer
  // would, but the log says 'leap', not the model.
  let ownLeap = false;
  let ownMelee = false;    // the punch is ours, not the answer's (MELEE_FREE)
  let meleeFrom = null;    // the answer it stands in for, back once the enemy is out of reach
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
  let lastFlying = new Set();   // the slots flying at us the tick before
  let wasFalling = false;  // whether the flip could still be pressed the tick before (`fallOptions`)
  let fallSince = 0;       // when the fall in which the flip could be pressed began
  let flipped = false;     // flipped upright and not yet past the landing crouch
  let landing = null;      // the latest landing answer (`landingOptions`)
  let lastLandingTick = -2; // the last tick on the landing crouch, to count each landing once
  let shown = { policy: policy.name, model: policy.model ?? null };   // what the overlay is currently saying
  let fatal = null;                      // an error that ends the game: no credit, a bad key or request
  let forceDraw = false;                 // set when an answer lands, cleared once drawn
  let deadStreak = 0;                    // consecutive not-alive reads (debounce)
  let confirmedDead = false;             // once true, every later tick logs as dead
  let noEnemyStreak = 0;
  let idleTicks = 0;      // consecutive ticks a chosen action has pressed nothing
  const counts = { ticks: 0, decisions: 0, misses: 0, reflexes: 0, stale: 0, bursts: 0, dead: 0,
                   defused: 0, outcome: 'time',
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
  // Ticks into each enemy's plain jump, for the leap answered ahead.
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
  let afterHit = null;     // the latest follow-up answer (rush_in or hold_range), until stale
  let ifBlocked = null;    // the latest block answer (which special to strike back with), until stale
  let blockHit = false;    // whether the block under way has taken a hit
  let strikeLeft = 0;      // ticks a strike from the block keeps the reflex off
  let held = null;         // an answer waiting for an attack to walk in
  let attackOf = null;     // the Jev attack holding the keys, and since which tick
  let attackTick = 0;
  let fired = false;       // whether its plan has pressed Attack
  let pressedOf = -1;      // the attackTick of the last attack counted as pressed
  // Attacks taken up from an answer, and those that pressed Attack: more
  // answers mean more chances to replace an attack before it lands.
  const pressed = () => {
    fired = true;
    if (attackOf && pressedOf !== attackTick) { pressedOf = attackTick; counts.attacksPressed = (counts.attacksPressed ?? 0) + 1; }
  };
  let stepEmpty = false;   // whether the last tick's plan pressed nothing
  let inputProven = !verifyInput;
  let pressedTicks = 0;    // ticks with keys down before input was proven
  let latencyMs = null;    // ask to arrival, smoothed
  const attackCode = (keys ?? P4_KEYS).attack;
  // An attack Jev chose, not yet pressed, still walking in or mid-move.
  const walkingIn = (arena) => source === policy.name && attackOf === action && !fired
    && tick - attackTick <= HOLD_TICKS
    && (planned?.busy?.() || (!stepEmpty && HOLDABLE.has(doing(arena.me))));
  const HOLDS = new Set(['defend', 'wait']);
  const PUNISHES = new Set(['punish', 'pain_rush', 'grab']);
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

    // --- the layer that cannot wait for a network call
    // With no follow-up answer, or one too old to use, the pain rush runs as before.
    const afterHitNow = afterHit && Date.now() - afterHit.askedAtMs <= staleMs ? afterHit.choice : null;
    const airTicks = jumpClock(arena, tick);
    let reflex = reflexFor(arena, { profile, hold: afterHitNow === 'hold_range' });
    // A hold is the model's once it has answered with one of the hold's moves
    // (`gripOptions` in options.mjs); the reflex punches until then. The answer
    // stays in force for the whole hold, not for staleMs: a hold lasts about
    // 1.8-2 s and a throw keys only on the frame between punches, so a throw
    // answered late or missing that frame once is tried again at the next.
    const holding = doing(arena.me) === 'holding_enemy';
    if (holding && !wasHolding) gripSince = Date.now();
    wasHolding = holding;
    const gripAnswer = (a) => holding && GRIP_ACTIONS.has(a?.action) && a.askedAtMs >= gripSince;
    if (reflex?.kind === 'grip' && gripAnswer(answered)) reflex = null;
    // The punish reflex does not cut into a special being keyed in.
    if (PUNISHES.has(reflex?.action) && source === policy.name
        && (planned?.busy?.() || planned?.committed?.())) reflex = null;
    // Nor does it take the place of a special Jev picked and the bar can pay
    // for. Henry's punish is an arrow that staggers again, so against Rudolf
    // it fired at every return to neutral and 9 super-arrow answers never got
    // a key in (2026-09-27T09-57-23, 09-58-17).
    // A rush or grab on an enemy that cannot act is kept.
    if (reflex?.action === 'punish' && source === policy.name && action?.startsWith('special_')
        && (findSpecial(profile, action)?.mp ?? Infinity) <= arena.me.mp) reflex = null;
    // A run into a dance of pain goes on until it has swung, even once the
    // reflex no longer asks for it: a run let go carries on into the enemy
    // without the swing. Answers wait for it (see the answer below).
    const rushing = source === 'reflex' && action === 'pain_rush'
      && (planned?.busy?.() || doing(arena.me) === 'running');
    if (rushing && (!reflex || PUNISHES.has(reflex.action))) {
      reflex = { action: 'pain_rush', kind: 'pain_rush', reason: 'running in on an enemy that cannot act' };
    }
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
    if (flipping(myFrames, arena.me)) flipped = true;
    else if (arena.me.frame !== FLIP_LANDING) flipped = false;
    if (flipped) reflex = null;
    // A strike from the block is keyed and started before the block may come back.
    if (strikeLeft > 0) { strikeLeft--; reflex = null; }
    // A block the guard meter cannot take only delays the hit by one star, so
    // an attack or roll Jev chose goes ahead of it.
    if (reflex?.worn && answered && !HOLDS.has(answered.action)
        && Date.now() - answered.askedAtMs <= staleMs) {
      counts.wornYields = (counts.wornYields ?? 0) + 1;
      if (source === 'reflex') standing = answered;
      reflex = null;
    }
    if (reflex) {
      counts.reflexes++;
      deferred = null;     // the reflex hands back through `standing`
      held = null;
      // A reflex tick is a new order, re-planned, except a rush under way.
      if (!(rushing && reflex.action === 'pain_rush')) plannedFor = null;
      action = reflex.action; source = 'reflex'; stance = null; ownLeap = false; ownMelee = false;
    }

    // --- a decision that arrived since the last tick
    // The newest answer wins: one asked before an answer already carried out,
    // or landing on the same tick as a newer one, describes an older fight.
    const landed = inFlight.filter((r) => r.settled);
    if (landed.length) inFlight = inFlight.filter((r) => !r.settled);
    let newest = landed.findLast((r) => r.result?.action) ?? landed.at(-1);
    for (const r of landed) {
      if (r === newest && r.askedAtMs > appliedMs) continue;
      if (r.result?.action) counts.overtaken = (counts.overtaken ?? 0) + 1;
      else counts.misses++;
      if (r === newest) newest = null;
    }
    if (newest) {
      const { result, askedAt, askedAtMs, rolling } = newest;
      if (result?.action) appliedMs = askedAtMs;
      if (result?.action) answered = { action: result.action, askedAtMs };
      if (result?.answers?.after_hit?.choice) afterHit = { choice: result.answers.after_hit.choice, askedAtMs };
      if (result?.answers?.if_blocked?.choice) ifBlocked = { choice: result.answers.if_blocked.choice, askedAtMs };
      if (result?.answers?.on_landing?.choice) landing = { choice: result.answers.on_landing.choice, askedAtMs };
      if (result?.action) held = null;   // a newer answer replaces a held one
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
      // A special being keyed in or chained finishes first; see `committed`
      // in actions.mjs. The answer takes over as soon as it lets go.
      else if (result?.action && result.action !== action && source === policy.name
               && planned?.committed?.()) {
        deferred = standing = { action: result.action, askedAtMs };
        counts.deferred = (counts.deferred ?? 0) + 1;
      }
      // An attack still walking in is let finish; see HOLD_TICKS.
      else if (result?.action && result.action !== action && waitsForAttack(result.action) && walkingIn(arena)) {
        held = standing = { action: result.action, askedAtMs };
        counts.held = (counts.held ?? 0) + 1;
      }
      // A thrown weapon is already in the air and the block answers it, so that
      // one reflex holds against a late answer; everything else steps aside.
      // The roll is the exception: nothing hits it either, so it may replace the
      // block when the weapon is far enough off for the roll to start first.
      // Without this, a roll chosen against Rudolf's stars — most of the times
      // it is offered — was always overruled by the block.
      // No answer cuts a pain rush: it waits as the standing answer until the
      // swing. A blastpush cut into one skidded and spent 150 MP on a dance a
      // punch would have ended (2026-10-02T14-19-28, tick 394), and runs cut
      // by any answer before the swing (Oct 2-4, difficult) cost the enemy
      // 16.1 HP and dropped it 6 of 12 times, against 35.6 HP and 39 of 40
      // for runs let go on (scratch/rush-cut-outcome.mjs). The model's say on
      // the run is the follow-up question, answered before the dance.
      else if (result?.action && (!(reflex?.thrown || reflex?.owns)
               || (reflex.worn && !HOLDS.has(result.action))
               || (result.action === 'roll_away' && reflex.eta >= ROLL_START_TICKS))
               && reflex?.action !== 'pain_rush') {
        // Each answer owns one execution, except that the same answer arriving
        // while a special is half played lets it finish. A special takes 15
        // ticks, about one decision interval, so restarting it on every repeat
        // meant it rarely completed. Committed covers the repeat window after
        // the last key, where a restart dropped the chain (88% one shot when
        // the same energy answer arrived during frames 235-241, 40% otherwise).
        const finishing = result.action === action && source === policy.name
          && (planned?.busy?.() || planned?.committed?.());
        action = result.action; source = policy.name; stance = null; ownLeap = false; ownMelee = false;
        if (!finishing) plannedFor = null;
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
        action = deferred.action; stance = null; ownLeap = false; ownMelee = false;
        plannedFor = null;
        if (action === 'roll_away') rollUntil = Date.now() + ROLL_OWNS_MS;

      }
      deferred = null;
    }

    // The held answer takes over once the attack is pressed, gives up, or
    // runs out of time.
    if (held && !walkingIn(arena)) {
      if (source === policy.name && Date.now() - held.askedAtMs <= staleMs) {
        action = held.action; stance = null; ownLeap = false; ownMelee = false;
        plannedFor = null;

        counts.heldApplied = (counts.heldApplied ?? 0) + 1;
      }
      held = null;
    }

    // --- the leap at an enemy's jump, keyed on time (`jumpLeap`). It goes in
    // as the model's answer would; it waits for a reflex and for a special
    // already being keyed.
    const leap = !reflex
      && !(source === policy.name && (planned?.busy?.() || planned?.committed?.()))
      ? jumpLeap(arena, jumpLeapMove(profile, arena.me.mp), airTicks) : null;
    if (leap && !(action === leap.action && source === policy.name)) {
      action = leap.action; source = policy.name; stance = null; ownLeap = true; ownMelee = false;
      plannedFor = null; deferred = null; held = null;
      counts.jumpLeaps = (counts.jumpLeaps ?? 0) + 1;
    }

    // --- the strike from the block the model chose ahead, keyed the tick it is due.
    const f = arena.me.frame;
    if (f < 110 || f > 114) blockHit = false;
    else if (f === 111) blockHit = true;
    const ifBlockedNow = ifBlocked && Date.now() - ifBlocked.askedAtMs <= staleMs ? ifBlocked.choice : null;
    let strike = null;
    if (ifBlockedNow && strikeLeft === 0) {
      const move = findSpecial(profile, `special_${ifBlockedNow}`);
      strike = blockStrike(arena, move, { hit: blockHit });
      const plan = strike && planBlockStrike(strike.action, { profile, keys });
      if (plan) {
        action = strike.action; source = policy.name; stance = null; ownLeap = false; ownMelee = false;
        planned = plan; plannedFor = action;
        deferred = null; held = null;
        strikeLeft = BLOCK_FREEZE_TICKS + PRESS_EVERY * (1 + (move.followUp?.length ?? 0)) + move.startupTicks + 2;
        counts.blockStrikes = (counts.blockStrikes ?? 0) + 1;
      } else strike = null;
    }

    // --- once the reflex lets go, Jev's latest answer takes the keys back.
    // Before, an answer that landed while a star was being blocked was thrown
    // away, and the fighter stood in a dropped guard until the next decision:
    // the observer's "blocks the volley but never hits back while Rudolf
    // reloads".
    if (!reflex && standing && (Date.now() - standing.askedAtMs <= staleMs || gripAnswer(standing)) && source === 'reflex') {
      action = standing.action; source = policy.name; stance = null; ownLeap = false; ownMelee = false;
      plannedFor = null;
      if (action === 'roll_away') rollUntil = Date.now() + ROLL_OWNS_MS;
      standing = null;
    } else if (!reflex && source === 'reflex') {
      // A reflex's keys end with the reflex. With no fresh answer to hand back
      // to, the last one stayed on: when eight decision calls in a row timed
      // out (2026-09-24T20-09-01, from tick 1379), a lane dodge was held for
      // 275 ticks into the top edge of the stage.
      action = 'wait'; source = 'idle'; stance = null; ownLeap = false; ownMelee = false;
      plannedFor = null;
      idleWhy = standing ? 'answer too old' : 'no answer since the reflex';
    }

    // --- melee in melee range; see MELEE_FREE.
    // It ends with the reach: a punch left on would chase the enemy as an
    // answer's punch does, and closing in stays the answer's.
    const close = arena.threats[0];
    const inReach = !!close && !unhittable(close) && close.gap <= attackReach(profile, close)
      && Math.abs(close.dz) <= BOT.AIM_MAX_Z;
    if (!reflex && !burst && inReach && MELEE_FREE.has(doing(arena.me))
        && (source === 'idle' || (source === policy.name && !ownLeap && !ownMelee
            && (action === 'wait' || MOVES_IN(action))))) {
      meleeFrom = { action, source };
      action = 'punch'; source = policy.name; stance = null; ownLeap = false; ownMelee = true;
      plannedFor = null; deferred = null; held = null;
      counts.meleeInReach = (counts.meleeInReach ?? 0) + 1;
    } else if (ownMelee && !inReach && !burst) {
      ({ action, source } = meleeFrom);
      stance = null; ownMelee = false; plannedFor = null;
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
    const changeNow = (!!foe && CHANGE_DOINGS.has(foeDoing)
        && !(lastFoe?.slot === foe.slot && CHANGE_DOINGS.has(lastFoe.doing)))
      || [...flyingNow].some((s) => !lastFlying.has(s))
      || (falling && !wasFalling);
    lastFoe = foe ? { slot: foe.slot, doing: foeDoing } : null;
    lastFlying = flyingNow;
    wasFalling = falling;
    const budgetOk = (policy.readyInMs?.() ?? 0) <= 0;
    // A change with every seat taken drops the oldest ask out; one sent on a
    // change is not dropped for another.
    const dropped = changeNow && inFlight.length >= inFlightMax && !burst
      && downFor <= lead && ownFor <= lead && budgetOk
      ? inFlight.find((r) => !r.settled && !r.onChange) : null;
    if (dropped) {
      dropped.superseded = true;
      inFlight = inFlight.filter((r) => r !== dropped);
      counts.superseded = (counts.superseded ?? 0) + 1;
    }
    const gapMs = Math.max(decideEveryMs, replyMs / inFlightMax);
    const due = inFlight.length < inFlightMax && !burst
      && (changeNow || Date.now() - lastAsk >= gapMs);
    if (due && downFor > lead) counts.downWaits = (counts.downWaits ?? 0) + 1;
    if (due && ownFor > lead) counts.ownWaits = (counts.ownWaits ?? 0) + 1;
    // Ticks an ask was due but the request budget had none to spare (client.mjs, PROVIDERS).
    if (due && downFor <= lead && ownFor <= lead && !budgetOk) counts.budgetWaits = (counts.budgetWaits ?? 0) + 1;
    if (due && downFor <= lead && ownFor <= lead && budgetOk) {
      lastAsk = Date.now();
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
    // While a strike from the block is chosen and not yet due, and a hit is
    // on its way to the block (`blockAwaits`), the fighter presses nothing:
    // the block itself stays up, the press that started it
    // stays the Defend of the special's input, and only the direction and
    // Attack remain. A held Defend would have to be let go first, and an
    // answer that walked during the blocked-hit pause put another move's input
    // ahead and fired it instead (2026-10-17T16-43-27 tick 154).
    // Up or Down held while our shot leaves steers it in depth: the model's
    // walk toward the enemy sent Henry's arrow 45 off the enemy's line
    // (2026-10-17T17-20-23, ticks 101-123). Only the key toward an enemy off
    // our line stays.
    const steadyShot = (hold, a, me) => {
      if (me !== 'shooting') return hold;
      const dz = a.threats[0]?.dz ?? 0;
      const { up, down } = keys ?? P4_KEYS;
      const toward = dz > BOT.HIT_Z ? down : dz < -BOT.HIT_Z ? up : null;
      return hold.filter((k) => (k !== up && k !== down) || k === toward);
    };
    const blockWait = !!ifBlockedNow && !strike && strikeLeft === 0 && BLOCK_STRIKE_FRAMES.has(arena.me.frame)
      && blockAwaits(arena, findSpecial(profile, `special_${ifBlockedNow}`));
    // The move on landing from a flip, answered during this fall; with no
    // answer, nothing is pressed (`landingOptions`).
    const landingNow = flipped && !burst && landingKeys(framesFor(arena.me.id), arena.me)
      ? (landing && landing.askedAtMs >= fallSince ? landing.choice : 'none') : null;
    if (landingNow) {
      counts.landings = counts.landings ?? {};
      if (arena.me.frame === FLIP_LANDING && lastLandingTick !== tick - 1) counts.landings[landingNow] = (counts.landings[landingNow] ?? 0) + 1;
      if (arena.me.frame === FLIP_LANDING) lastLandingTick = tick;
      const step = landingNow === 'none' ? { hold: [] } : landingStep(landingNow, arena, keys ?? P4_KEYS);
      await kb.hold(step.hold);
      for (const code of step.tap ?? []) await kb.tap(code);
    } else if (blockWait) {
      counts.blockWaits = (counts.blockWaits ?? 0) + 1;
      await kb.hold([]);
    } else if (!burst) {
      if (source !== policy.name || !isAttack(action)) attackOf = null;
      else if (plannedFor !== action) {
        if (attackOf !== action) { attackTick = tick; counts.attacksChosen = (counts.attacksChosen ?? 0) + 1; }
        attackOf = action; fired = false;
      }
      if (plannedFor !== action) {
        planned = planAction(action, { arena, profile, keys });
        plannedFor = action;
      }
      const plan = planned;
      stepEmpty = !plan;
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
        const step = stance(arena, { down: kb.stats.down, before: doingBefore });
        // A run started inside one tick (`tapStep`).
        if (step.run) await kb.quickDouble(step.run);
        // Only a stance that runs on purpose, or a special's own presses, may
        // press a direction again inside the double-tap window (keyboard.mjs).
        await kb.hold(steadyShot(step.hold ?? [], arena, myDoing), { again: !!plan.runs });
        for (const code of step.tap ?? []) {
          const sent = await kb.tap(code, undefined, { intended: !!step.special, again: !!plan.runs || !!step.special });
          // A turn held back as a double-tap would leave the Attack after it
          // facing away, so the rest waits for the next tick.
          if (!sent && step.turn) break;
        }
        // Nothing pressed and nothing mid-move: what this action was asked
        // about stopped holding. Ask again rather than sit out the interval.
        const empty = !step.hold?.length && !step.tap?.length;
        stepEmpty = empty;
        if (step.tap?.includes(attackCode) || step.hold?.includes(attackCode)) pressed();
        if (empty && source === policy.name && action !== 'wait' && !plan.busy?.()
            && !DOWN.has(myDoing) && !OWN_MOVE.has(myDoing)) {
          if (++idleTicks >= IDLE_REASK_TICKS) { lastAsk = 0; idleTicks = 0; }
        } else idleTicks = 0;
      } else {
        await kb.hold([]);
      }
    }

    const logged = ownLeap ? 'leap' : ownMelee ? 'melee' : source;
    const control = controlOf(logged, reflex, strike);
    const keysNow = kb.stats.down;
    const pressedNow = keysNow.filter((k) => !prevKeys.includes(k)).length;
    prevKeys = [...keysNow];
    counts.control.ticks[control] = (counts.control.ticks[control] ?? 0) + 1;
    if (pressedNow) counts.control.presses[control] = (counts.control.presses[control] ?? 0) + pressedNow;
    run?.tick({
      tick,
      ...observed(arena),
      ...(arena.walls?.length && { walls: arena.walls.slice(0, 3).map((w) => ({ name: w.name,
        dx: Math.round(w.dx), dz: Math.round(w.dz), half: w.half })) }),
      action, source: logged,
      ...(held && { held: held.action }),
      // An answer that landed and waits: for a special to finish, or for the reflex to let go.
      ...(deferred && { deferred: deferred.action }),
      ...(source === 'reflex' && standing && { waiting: standing.action }),
      ...(logged === 'idle' && { idle: idleWhy, asksOut: inFlight.length }),
      ...(afterHitNow && { afterHit: afterHitNow }),
      ...(leap && { jumpLeap: leap.reason }),
      ...(ifBlockedNow && { ifBlocked: ifBlockedNow }),
      ...(strike && { blockStrike: strike.reason }),
      ...(blockWait && { blockWait: true }),
      ...(landingNow && { landing: landingNow }),
      ...(planned?.as && plannedFor === action && { as: planned.as }),
      ...(downFor > 0 && { downFor: Number.isFinite(downFor) ? downFor : -1 }),
      ...(ownFor > 0 && { ownFor }),
      reflex: reflex?.reason ?? null,
      ...(reflex?.kind && { reflexKind: reflex.kind }),
      keys: kb.stats.down,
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
  // always the last 1-2 of a game. An ask ends at its deadline (1.4 s).
  await Promise.race([Promise.allSettled([...unlogged]), new Promise((r) => setTimeout(r, LAST_ASKS_MS))]);
  // A note typed in the last moments is still waiting in the page.
  fromPage(await overlay?.update({ ...shown, counts }, { force: true }));
  counts.defused = kb.stats.defused ?? 0;
  counts.unshouted = kb.stats.unshouted ?? 0;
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
