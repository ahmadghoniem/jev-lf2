/**
 * What sits in the decision seat: Drex, or a test seat that answers one move.
 * Both answer the same questions and are logged the same way.
 */

import { buildOptions, label, moveFacts, mpCost, mpLine, gripOptions, fallOptions, fallFacts, landingOptions, landsIn } from '../state/options.mjs';
import { semanticState, doing, unhittable, inSight, painWindow } from '../state/arena.mjs';
import { profileFor, profileById, headerFor } from '../lf2data/tables.mjs';
import { executableOptions, planAction, closeStopAt, reachStopAt } from './actions.mjs';
import { incoming, inboundWeapon, canShoot, upperHand, blockStrikeMoves, punchBack } from './reflex.mjs';
import { studentCopy, calcFor, VARIANT } from '../state/student.mjs';
import { meleeReach, attackReach } from '../state/bot.mjs';
import { framesFor } from '../lf2data/tables.mjs';
import { ticksToEnd } from '../lf2data/frames.mjs';

/** Ticks until the enemy's current state plays out; unknown frames give no limit. */
function windowLeft(t) {
  const frames = t && framesFor(t.id);
  if (!frames?.[t.frame]) return Infinity;
  return ticksToEnd(frames, t.frame, t.waiting ?? 0);
}


/**
 * The block question is asked with the enemy this near or nearer (since v6). In run D's games every
 * strike from the block at 117 to 288 away (6) landed nothing: the enemy had 6 to 14 ticks to see it coming and
 * blocked 4, jumped 2; up close the strikes landed 75 to 108 (2026-11-06).
 */
const BLOCK_STRIKE_NEAR = 110;
const blockNear = (arena) => (arena.threats[0]?.gap ?? Infinity) <= BLOCK_STRIKE_NEAR;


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
  const ballBack = punchBack(arena, profile, { delay: arena.answerTicks });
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
    closeStop: near ? closeStopAt(profile, arena.me, near) : null,
    xGap: near ? Math.abs(near.x - arena.me.x) : null,
    plainReach: near ? attackReach(profile, near) : null,
    myDoing: doing(arena.me),
    myId: arena.me.id,
    myFrame: arena.me.frame,
    turnedFrom: arena.me.turnedFrom != null ? profileById(arena.me.turnedFrom) : null,
    lastForm: arena.me.lastForm != null ? profileById(arena.me.lastForm) : null,
    answerTicks: arena.answerTicks,
    // The ball a punch would send back, so the punch's own text can say when. Null unless it is that ball.
    // `reason` is the timing (`too_early`, `too_late`, or in time), which the text repeats and the yield does not.
    ballBack: ballBack.tell ? { eta: ballBack.eta, reason: ballBack.reason, inTime: ballBack.inTime, hit: ballBack.hit } : null,
    weaponInbound: !!inboundWeapon(arena),
    roomBehind: roomBehind(arena),
    allies: arena.allies?.length ?? 0,
    explain,
  });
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
      // The calc student reads each fight option's exact differences (student.mjs calcFor), from the teacher's uncut
      // text and state, as training did (export-r4.mjs, the flip builders: studentCopy with the teacher's state).
      if (student && VARIANT === 'calc') {
        const teacherQs = questionSet(options, arena, profile);
        for (const [id, q] of Object.entries(questions)) {
          if (['action', 'if_blocked', 'on_landing'].includes(id) && teacherQs[id]?.criteria) q.calc = calcFor(teacherState, teacherQs[id].criteria);
        }
      }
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
 * Plain factual situation notes appended to the action question only when they
 * add something not already obvious in the state numbers (no advice, no CPU quirks).
 */
function situationNotes(options, arena, profile) {
  if ('flip_up' in options) {
    return ' You were knocked into the air and are falling.'
      + (inboundWeapon(arena) ? ' A thrown weapon or ball is closing on you.' : '');
  }
  const near = arena.threats[0];
  const swing = incoming(arena, { within: 12 });
  return [
    [near && !inSight(near, profile),
      'The enemy is off the screen.'],
    [near?.doing === 'drinking',
      'The enemy is drinking and cannot move, block or attack until it finishes; a hit stops the drink.'],
    [near?.helpless && near.doing !== 'drinking',
      'The enemy cannot move or block right now.'],
    [near?.vulnerable && !near.helpless,
      'The enemy is in the recovery frames of an attack.'],
    [near && roomBehind(arena) < 60,
      'Your back is near the edge of the stage.'],
    [unhittable(near),
      'The enemy is on the floor or in the air.'],
    [swing,
      `An enemy swing is coming and lands in ${swing?.ticks} ticks.`],
  ].filter(([when]) => when).map(([, text]) => ` ${text}`).join('');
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
        ? [mpLine(m, arena.me.mp), ...facts] : [...facts, mpCost(m)]).join(' ');
    }
    questions.if_blocked = { type: 'choice',
      instructions: 'When your block takes a hit and the next hit is still far enough off for a special to get out, the bot strikes back from the block. Which special should it use?',
      criteria };
  }
  return questions;
}
