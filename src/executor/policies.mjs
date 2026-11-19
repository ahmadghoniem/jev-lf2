/**
 * What sits in the decision seat: Drex, or a test seat that answers one move.
 * Both answer the same questions and are logged the same way.
 */

import { buildOptions, label, moveFacts, mpCost, mpLine, inlineDanger, gripOptions, fallOptions, fallFacts, landingOptions, landsIn } from '../state/options.mjs';
import { semanticState, doing, unhittable, inSight, painWindow } from '../state/arena.mjs';
import { profileFor, profileById, headerFor } from '../lf2data/tables.mjs';
import { mpRegenPerSecond } from '../state/fields.mjs';
import { executableOptions, planAction, closeStopAt, reachStopAt } from './actions.mjs';
import { incoming, inboundWeapon, guardHolds, GUARD_BREAK, canShoot, upperHand,
  blockStrikeMoves, stopsBall, fireUnder, blockOutcome } from './reflex.mjs';
import { studentCopy } from '../state/student.mjs';
import { standoffOf, meleeReach, attackReach } from '../state/bot.mjs';
import { framesFor } from '../lf2data/tables.mjs';
import { ticksToEnd } from '../lf2data/frames.mjs';

/** Ticks until the enemy's current state plays out; unknown frames give no limit. */
function windowLeft(t) {
  const frames = t && framesFor(t.id);
  if (!frames?.[t.frame]) return Infinity;
  return ticksToEnd(frames, t.frame, t.waiting ?? 0);
}

/**
 * Well ahead (the teacher's note since v6): the enemy at this HP or less, and ours at least twice its and at least AHEAD_HP.
 * Firen won a recent game without once firing his explosion, which costs HP, while far ahead (the user, 2026-11-06).
 */
const AHEAD_ENEMY_HP = 150, AHEAD_HP = 200;

/**
 * The block question is asked with the enemy this near or nearer (since v6). In run D's games every
 * strike from the block at 117 to 288 away (6) landed nothing: the enemy had 6 to 14 ticks to see it coming and
 * blocked 4, jumped 2; up close the strikes landed 75 to 108 (2026-11-06).
 */
const BLOCK_STRIKE_NEAR = 110;
const blockNear = (arena) => (arena.threats[0]?.gap ?? Infinity) <= BLOCK_STRIKE_NEAR;

/** Whether the next blocked hit would break the guard. */
function guardWorn(arena) {
  const weapon = inboundWeapon(arena);
  return weapon ? !guardHolds(arena.me, weapon) : (arena.me.guard ?? 0) > GUARD_BREAK - 16;
}

/**
 * Options the executor can actually carry out, described for a reader. `explain`,
 * when given, gets the options left off and why, and the tests behind them
 * (see buildOptions); the loop writes both on the judgement row.
 */
export function offer(arena, profile, explain = null) {
  // Holding an enemy, the hold's moves are the only ones (`gripOptions`).
  if (doing(arena.me) === 'holding_enemy') {
    const grip = gripOptions(framesFor(arena.me.id), headerFor(arena.me.name), arena.threats.length, {
      mp: arena.me.mp, me: profile, frame: arena.me.frame, turned: arena.me.turnedFrom != null, punches: arena.me.holdPunches ?? 0,
      held: arena.threats[0] ? profileFor(arena.threats[0].name) : null });
    if (Object.keys(grip).length) return executableOptions(grip, { arena, profile });
  }
  // Knocked into the air with the flip still to press, the fall's two ways are the only ones.
  const fall = fallOptions(framesFor(arena.me.id), arena.me);
  if (Object.keys(fall).length) {
    fallFacts(fall, { frames: framesFor(arena.me.id), arena });
    return executableOptions(fall, { arena, profile });
  }
  const near = arena.threats[0];
  const shoots = canShoot(profile, arena.me.mp);
  const upper = upperHand(near);
  const options = buildOptions({
    profile,
    canDo: (name) => planAction(name, { arena, profile }) !== null,
    held: arena.held,
    nearest: arena.nearest,
    mp: arena.me.mp,
    hp: arena.me.hp,
    hpMax: arena.me.hpMax,
    enemyHp: near?.hp ?? null,
    behind: near ? !near.infront : false,
    sameFacing: near?.facing ? near.facing === arena.me.facing : null,
    vulnerable: near?.vulnerable ?? false,
    enemyDoing: near?.doing ?? null,
    enemyAirTicks: near?.airTicks ?? null,
    enemyLandTicks: near ? landsIn(near) : null,
    aligned: near?.aligned ?? true,
    targetDown: unhittable(near),
    hasTarget: !!near,
    targetOnScreen: near ? inSight(near, profile) : true,
    threatened: !!incoming(arena, { within: 12 }),
    helpless: !!near?.helpless,
    pain: painWindow(near),
    depth: near?.zGap ?? 0,
    zClosing: near?.zClosing ?? 0,
    xClosing: near?.xClosing ?? 0,
    xComing: near?.xComing ?? 0,
    windowLeft: windowLeft(near),
    enemyReach: near ? meleeReach(profileFor(near.name)) : null,
    enemySwingTicks: near ? quickestSwing(profileFor(near.name)) : null,
    atCloseStop: !!near && Math.abs(near.x - arena.me.x) <= closeStopAt(profile, arena.me, near),
    reachStop: near ? reachStopAt(profile, arena.me, near) : null,
    xGap: near ? Math.abs(near.x - arena.me.x) : null,
    plainReach: near ? attackReach(profile, near) : null,
    myDoing: doing(arena.me),
    myId: arena.me.id,
    myFrame: arena.me.frame,
    turnedFrom: arena.me.turnedFrom != null ? profileById(arena.me.turnedFrom) : null,
    lastForm: arena.me.lastForm != null ? profileById(arena.me.lastForm) : null,
    answerTicks: arena.answerTicks,
    weaponInbound: !!inboundWeapon(arena),
    guardWorn: guardWorn(arena),
    blockBreaks: blockOutcome(arena),
    roomBehind: roomBehind(arena),
    allies: arena.allies?.length ?? 0,
    explain,
  });
  inlineDanger(options, { profile, arena });
  stopNotes(options, arena, profile);
  const out = executableOptions(options, { arena, profile });
  if (explain) {
    for (const name of Object.keys(options)) if (!(name in out)) (explain.withheld ??= []).push({ option: name, rule: 'executor', because: 'no plan for it from here' });
    explain.gates = { mp: arena.me.mp, cheapestRangedMp: profile?.cheapestRangedMp ?? null, canShoot: shoots,
      upperHand: upper, enemyDoing: near?.doing ?? null,
      nearest: near ? Math.round(near.gap ?? Math.abs(near.dx)) : null, threatened: !!incoming(arena, { within: 12 }),
      weaponInbound: !!inboundWeapon(arena), targetDown: unhittable(near), ...explain.gates };
  }
  return out;
}

/**
 * Ticks from the start of a fighter's quickest hand-to-hand hit to its first
 * hitting frame, from its own frame data; null if it has none.
 */
function quickestSwing(profile) {
  const ticks = (profile?.moves ?? []).filter((m) => m.kind === 'melee' && !m.needsWeapon && m.mp === 0)
    .map((m) => m.hitTicks ?? m.startupTicks).filter(Number.isFinite);
  return ticks.length ? Math.min(...ticks) : null;
}
/**
 * A test seat: answers `move` whenever it is offered and waits otherwise, so
 * one move's keys can be watched firing in a real fight. `ifBlocked` gives
 * the same answer to the block question every time, to watch the strike
 * from the block.
 */
export function forcePolicy(move, { ifBlocked = null } = {}) {
  return {
    name: 'force',
    questions: (options) => ({ action: { type: 'choice', instructions: 'force', criteria: options } }),
    async decide({ options }) {
      return { action: move in options ? move : 'wait',
               ...(ifBlocked && { answers: { if_blocked: { choice: ifBlocked } } }) };
    },
  };
}

/**
 * Drex in the seat. One attempt per decision with a hard deadline — a retry that
 * lands late answers a question about a fight that has moved on — and `null`
 * on a miss, which the loop treats as "keep doing what you were doing".
 * Runs before 2026-10-10 logged this policy and its ticks as `jev`.
 */
// The fighter's profile is looked up per ask, so a transform (Louis to LouisEX)
// is asked about with the new form's moves; `profile` is the one it started as.
// The local student is asked its own copy of each ask (`studentCopy`, student.mjs): the same ask with the cuts its
// training copy had, so one harness serves it and the hosted models (client.mjs `audience`).
export function drexPolicy(client, startProfile) {
  const now = (arena) => profileFor(arena?.me?.name) ?? startProfile;
  const student = client.audience === 'student';
  const asked = (options, arena) => {
    const q = questionSet(options, arena, now(arena));
    return student ? studentCopy({ state: null, questions: q, arena }).questions : q;
  };
  return {
    name: 'drex',
    model: client.model,
    readyInMs: () => client.readyInMs?.() ?? 0,
    questions: asked,
    async decide({ arena, options, questions = asked(options, arena) }) {
      const profile = now(arena);
      const teacherState = semanticState({ arena, profile });
      const state = student ? studentCopy({ state: teacherState, questions: {}, arena }).state : teacherState;
      const t0 = Date.now();
      let miss = null;
      const answer = await client.ask({ state, questions, onMiss: (m) => { miss = m; } });
      const latencyMs = Date.now() - t0;
      if (!answer) return { action: null, latencyMs, state, questions, miss };
      // With one special to strike back with, the block question is not asked
      // (`questionSet`), and that special is the answer.
      const strikes = blockStrikeMoves(profile, arena.me);
      const answers = strikes.length === 1 && !questions.if_blocked && blockNear(arena)
        ? { ...answer.answers, if_blocked: { choice: label(strikes[0]) } } : answer.answers;
      return {
        action: answer.answers?.action?.choice ?? null,
        answers,
        usage: answer.usage,
        requestId: answer.requestId,
        model: answer.model,
        evalMs: answer.evaluation_time_ms,
        latencyMs, state, questions,
      };
    },
  };
}

/** Distance to the stage edge on the side away from the nearest enemy. */
function roomBehind(arena) {
  const near = arena.threats[0];
  if (!near) return Infinity;
  return near.x >= arena.me.x ? arena.me.x : (arena.stageWidth ?? Infinity) - arena.me.x;
}

/**
 * How long the enemy's bar keeps it from every special it has, in seconds,
 * or null while it can afford one. Read from its own move list, so the same
 * note holds for any fighter.
 */
function enemyDry(t) {
  return dryOf(t, profileFor(t?.name));
}
function dryOf(t, profile) {
  const specials = (profile?.moves ?? []).filter((m) => m.mp > 20 && !m.allowedWhenShort && !m.needsWeapon);
  if (!t || !specials.length) return null;
  const cheapest = Math.min(...specials.map((m) => m.mp));
  const mp = t.mp ?? 0;
  if (mp >= cheapest) return null;
  return { mp, cheapest, ticks: Math.ceil(((cheapest - mp) * 30) / mpRegenPerSecond(t.hp ?? 500)) };
}

/**
 * The situation notes appended to the action question, each only when it
 * holds. They say in words what the arena says in numbers.
 */
function situationNotes(options, arena, profile) {
  // Falling, the notes about the fight on foot do not apply (`fallOptions`).
  if ('flip_up' in options) {
    return ' You were knocked into the air and are falling.'
      + (inboundWeapon(arena) ? ' A weapon thrown at you is still in the air and closing.' : '');
  }
  const near = arena.threats[0];
  const canShoot = Object.keys(options).some((o) => o === 'shoot' || o.startsWith('special_'));
  const dry = enemyDry(near);
  const swing = incoming(arena, { within: 12 });
  // No note says the fighters are at different depths. It once said nothing
  // fired from here connects, wrong for a steering shot (Dennis's chasing
  // ball, John's biscuit); naming the steering shot instead told the model
  // which one to use. The model should work it out from the fighter it plays
  // (the user, 2026-11-04). Each straight shot still says it walks onto the
  // enemy's line first, and a steering one that it needs no lining up.
  // Each note as [when, text]: the fact, without advice after it (since v6). Told "close in and hit" with an enemy
  // force field on the way, elephant 9b walked into the field half the time though the walk's own option said what
  // the field does (John v John, 2026-10-31T18-56-48, tick 788); cut to the fact, 36 of 150 of Drex Max's picks moved
  // (scratch/advice-cut-test.mjs). The student's copy leaves out the teacher's notes (`studentCopy`, student.mjs).
  return [
    [dry,
      `The enemy has only ${dry?.mp} MP, less than its cheapest special move (${dry?.cheapest}), so for about ${dry?.ticks} ticks it has only its plain attacks.`],
    [near && near.gap < 100 && profileFor(near.name)?.basicAttack?.kind === 'ranged',
      'This enemy fights from range: when you come within about 100, its computer runs away about half the time.'],
    [near && !inSight(near, profile),
      'The enemy is off the screen, too far for any shot to land, so there is nothing to fire at until it is back on screen.'],
    [near?.doing === 'drinking',
      'The enemy is drinking and cannot move, block or attack until it finishes. It gains for as long as it drinks, and a hit stops the drink.'],
    [near?.helpless && near.doing !== 'drinking',
      'An enemy is helpless right now: it cannot move or block.'],
    [near?.vulnerable && !near.helpless,
      'The enemy is at the tail end of an attack. It has nothing live, but it may have released a weapon a moment ago.'],
    [near?.aligned && !unhittable(near) && canShoot && near.gap <= standoffOf(profile),
      'You are level with the enemy and inside your firing range, so the shot reaches from where you stand.'],
    [near && near.gap <= 80,
      'The enemy is inside punching range.'],
    [near && near.gap <= 100 && Object.keys(options).some((o) => o === 'dash_attack' || o === 'run_attack'),
      'The enemy is close enough for your free melee attacks, which cost no MP; an arrow or a special spends MP even at this range.'],
    [near && roomBehind(arena) < 60,
      'Your back is to the edge of the stage, so there is no ground behind you to back away into.'],
    [doing(arena.me) === 'blocking',
      'You are holding a block. It absorbs a few hits and then breaks.'],
    [unhittable(near),
      'The enemy is on the floor or in the air, so nothing you fire can connect until it is back on its feet.'],
    [inboundWeapon(arena) && !guardWorn(arena),
      inboundWeapon(arena)?.energy ? 'A ball thrown at you is closing on your line.'
        : 'A weapon that was thrown at you is still in the air and closing, and nothing you throw will stop it.'],
    // The teacher's note (v7). The user, 2026-11-08: "we need to account for the automatic block doing work for us".
    [inboundWeapon(arena),
      'Your block goes up by itself against what is coming at you on your line: what you pick starts only once it has passed, unless its option says it stops the ball.'],
    [inboundWeapon(arena) && guardWorn(arena),
      'A weapon is closing on you and your guard is too worn to hold it: blocking breaks the guard and the next throw lands.'],
    [swing,
      `An enemy swing is already coming at you and lands in ${swing?.ticks} ticks.`],
    // The teacher's note (2026-11-19; the student's copy leaves it out): the step out is the reflex's (reflex.mjs).
    [fireUnder(arena),
      "You are standing in the enemy's ground fire: a block does not keep it off, and unless you pick a move that takes you out of it you step out along the depth."],
    // The teacher's note (since v6).
    [aheadOf(options, arena, profile),
      `You are well ahead, ${arena.me.hp} HP to the enemy's ${near?.hp}: this is the time to spend MP, or HP on a move that costs it, on a special that lands, since a hit or two more ends the fight.`],
  ].filter(([when]) => when).map(([, text]) => ` ${text}`).join('');
}

/**
 * The teacher's asks only (v7; the student's copy leaves these out, `train_vela.py`): with a ball coming that the
 * automatic block will take, each special that stops it (`stopsBall`, from the game data) says it goes ahead of the
 * block, and one short of its MP says to block. Drex Max made the fire run its top pick in 7 of 894 labels while its
 * text never mentioned balls (the user, 2026-11-08: "if the mp is present then go for the run if not go for the block").
 */
function stopNotes(options, arena, profile) {
  const ball = inboundWeapon(arena);
  if (!ball?.energy) return;
  for (const m of profile?.moves ?? []) {
    const name = `special_${label(m)}`;
    if (m.category !== 'special' || !(name in options)) continue;
    if (stopsBall(m, ball, arena.me.mp)) options[name] += ' It stops the coming ball before it reaches you, ahead of your automatic block, so it beats blocking the ball.';
    else if (stopsBall(m, ball, Infinity)) options[name] += ' Short of its MP it does not start: block the coming ball instead.';
  }
}

/** Well ahead, with a special on the menu that the bar can pay for and that does not cost the HP we have (v6). */
function aheadOf(options, arena, profile) {
  const near = arena.threats[0];
  if (!near || unhittable(near) || near.hp == null || near.hp > AHEAD_ENEMY_HP) return false;
  if (arena.me.hp < AHEAD_HP || arena.me.hp < 2 * near.hp) return false;
  return (profile?.moves ?? []).some((m) => m.category === 'special' && m.kind !== 'utility'
    && `special_${label(m)}` in options && (m.mp ?? 0) <= arena.me.mp && (m.hpCost ?? 0) < arena.me.hp);
}

/**
 * Independent questions, evaluated in parallel by the service. One flat menu
 * for every model, as the students were trained: the grouped kinds and their
 * which_* follow-ups (nest.mjs) went on 2026-11-19 with the hosted models'
 * prompt v5.
 *
 * Built around what TypeSafe documents for Jev 1.13. It is unreliable at math,
 * counting and numeric comparison, so the code does the counting, and distance
 * and HP go as named buckets. A large irrelevant state distracts it, so only
 * the nearest three threats go. It reads literally, so criteria spell out
 * boundary cases. Question ids are not sent to the model, so every instruction
 * and criterion has to stand on its own.
 */
function questionSet(options, arena, profile) {
  const questions = {
    action: {
      type: 'choice',
      // The specials the bar cannot pay for stay on the menu, each with its MP line (`mpLine`).
      instructions: 'Choose what to do next in this fight.' + situationNotes(options, arena, profile),
      criteria: options,
    },
  };
  if (arena.threats.length > 1) {
    questions.target = {
      type: 'choice',
      instructions: 'Which enemy should be the focus right now?',
      criteria: Object.fromEntries(arena.threats.slice(0, 3).map((t) => [`e${t.slot}`,
        `${t.name}, ${t.infront ? 'in front of you' : 'behind you'}.`])),
    };
  }
  // No follow-up after a hit: an enemy in the dance of pain or a broken guard
  // is described on the action menu like any other state, and the model picks
  // from all of it (the user, 2026-11-04: "it's no longer a follow-up question").
  // The move on landing from a flip, asked with the fall (`landingOptions`):
  // there is no time to ask once in the air.
  const landing = 'flip_up' in options ? landingOptions(framesFor(arena.me.id), arena) : {};
  if (Object.keys(landing).length > 1) {
    questions.on_landing = { type: 'choice',
      instructions: 'If you flip upright, what do you do the moment you land?',
      criteria: landing };
  }
  const near = arena.threats[0];
  // Answered ahead: the open block frame lasts a few ticks between hits,
  // far shorter than a reply. Whether to strike is the bot's (`blockStrike`
  // in reflex.mjs: only when nothing lands in the move's start-up); which
  // special is the model's. Asked with "keep blocking" as a choice, Drex
  // took it 142 of 145 times (2026-10-17T14-48-08, 14-49-05), so the
  // question is only which move (the user, 2026-10-17).
  // Told with the main menu's sentences (`moveFacts` in options.mjs).
  // With one special there is nothing to choose, so it is not asked
  // (`drexPolicy` fills it in).
  const strikes = blockStrikeMoves(profile, arena.me);
  if (strikes.length > 1 && blockNear(arena)) {
    const criteria = {};
    for (const m of strikes) {
      const facts = moveFacts(m, { distance: near?.gap ?? null, depth: near?.zGap ?? 0, profile, peers: strikes, mp: arena.me.mp, hp: arena.me.hp });
      criteria[label(m)] = (m.mp || m.hpCost
        ? [mpLine(m, { mp: arena.me.mp, hp: arena.me.hp, enemyHp: near?.hp ?? null }), ...facts] : [...facts, mpCost(m)]).join(' ');
    }
    questions.if_blocked = { type: 'choice',
      instructions: 'When your block takes a hit and the next hit is still far enough off for a special to get out, the bot strikes back from the block. Which special should it use?',
      criteria };
  }
  return questions;
}
