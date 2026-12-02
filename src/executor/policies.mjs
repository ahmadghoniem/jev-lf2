/**
 * What sits in the decision seat: Drex, or a test seat that answers one move.
 * Both answer the same questions and are logged the same way.
 */

import { buildOptions, label, gripOptions, fallOptions, fallFacts, landingOptions, landsIn, flipping, followUpOptions } from '../state/options.mjs';
import { semanticState, doing, unhittable, inSight, painWindow, fallMeter } from '../state/arena.mjs';
import { profileFor, profileById, headerFor } from '../lf2data/tables.mjs';
import { executableOptions, planAction, closeStopAt, reachStopAt } from './actions.mjs';
import { incoming, inboundWeapon, canShoot, upperHand, punchBack } from './reflex.mjs';
import { studentCopy, calcFor } from '../state/student.mjs';
import { meleeReach, attackReach, PRESS_EVERY } from '../state/bot.mjs';
import { framesFor } from '../lf2data/tables.mjs';
import { ticksToEnd, nextWindow, windowWithin } from '../lf2data/frames.mjs';

/** Ticks until the enemy's current state plays out; unknown frames give no limit. */
function windowLeft(t) {
  const frames = t && framesFor(t.id);
  if (!frames?.[t.frame]) return Infinity;
  return ticksToEnd(frames, t.frame, t.waiting ?? 0);
}



/**
 * Options the executor can actually carry out, described for a reader. `explain`,
 * when given, gets the options left off and why, and the tests behind them
 * (see buildOptions); the loop writes both on the judgement row.
 */
export function offer(arena, profile, explain = null) {
  // The follow-up window of the move under way, when its answer can still land in it (lf2-s7): asked a reply and 2
  // ticks before it opens (loop.mjs), so offered from a few ticks further out.
  const frames = framesFor(arena.me.id);
  const win = nextWindow(frames, arena.me.frame, arena.me.waiting ?? 0);
  // Only the links that open within a reply and a few ticks, each by its own start (lf2-s9).
  const soon = windowWithin(win, (arena.answerTicks ?? 3) + 8 + 2 * PRESS_EVERY);
  // Holding an enemy, the hold's moves are the only ones (`gripOptions`), with the specials its frame takes.
  if (doing(arena.me) === 'holding_enemy') {
    const grip = gripOptions(frames, headerFor(arena.me.name), arena.threats.length, {
      mp: arena.me.mp, me: profile, frame: arena.me.frame, turned: arena.me.turnedFrom != null, punches: arena.me.holdPunches ?? 0,
      timer: arena.me.holdTimer, waiting: arena.me.waiting,
      held: arena.threats[0] ? profileFor(arena.threats[0].name) : null });
    // D J A in a hold is the turn (`turn_into_held`), offered only while the timer allows it (A11): never also as a
    // follow-up, which came back as `then_transform` once the timer hid the turn (sol's review, 12-02).
    const more = followUpOptions(frames, soon, { profile, skip: new Set(['ja']),
      ...followUpEnemy(arena) });
    if (Object.keys(grip).length) return executableOptions({ ...grip, ...more }, { arena, profile });
  }
  // Flipped upright and still rowing: the normal menu, for once the crouch is over, and the crouch's own moves
  // (`landingOptions`), asked mid-air so the answer lands before the crouch (lf2-s7). Asked as the flip started
  // with the crouch's moves alone, the enemy's state had changed by the landing in 181 of 267 flips.
  // A plain jump in the air (212) lands on the same crouch and gets the same moves (council lf2-s8 E).
  const landing = flipping(framesFor(arena.me.id), arena.me) || arena.me.frame === 212
    ? landingOptions(framesFor(arena.me.id), arena) : null;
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
    // Firen's burning run (state 19) lays ground fire along its path (`jump_up`, `jump_over`).
    enemyLaysFire: !!near && framesFor(near.id)?.[near.frame]?.state === 19,
    hasTarget: !!near,
    targetOnScreen: near ? inSight(near, profile) : true,
    threatened: !!incoming(arena, { within: 12 }),
    helpless: !!near?.helpless,
    pain: painWindow(near),
    // A frozen body always falls when hit (px.js), whatever its meter.
    enemyFall: !near ? null : near.doing === 'frozen' ? Infinity : fallMeter(near),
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
  const more = executableOptions(followUpOptions(frames, soon, { profile, ...followUpEnemy(arena) }), { arena, profile });
  return { ...(landing ?? {}), ...more, ...out };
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
 * one move's keys can be watched firing in a real fight.
 */
export function forcePolicy(move) {
  return {
    name: 'force',
    questions: (options) => ({ action: { type: 'choice', instructions: 'force', criteria: options } }),
    async decide({ options }) {
      return { action: move in options ? move : 'wait' };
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
/**
 * The ask a model reads, built one way for every caller (council lf2-s8 D5): live play, `replay-asks.mjs`, the data
 * builders through `drexPolicy().questions`, and a relabeller. `audience` 'student' is the student's copy (studentCopy:
 * the cuts its training had) with, for the calc variant, each fight option's exact differences (`calcFor`) from the
 * teacher's uncut text and state, as training did; anything else is the full (teacher's) ask.
 */
export function buildAsk({ arena, options, profile, audience = 'student', questions = null, questionsOnly = false }) {
  const student = audience === 'student';
  const qs = questions ?? (student ? studentCopy({ state: null, questions: questionSet(options, arena, profile), arena }).questions
    : questionSet(options, arena, profile));
  // The questions alone (the policy's `questions`, which the loop asks ahead): the state and the calc numbers are
  // added when the ask goes out (`decide`).
  if (questionsOnly) return { questions: qs };
  if (!student) return { state: semanticState({ arena, profile }), questions: qs };
  const teacherState = semanticState({ arena, profile });
  const state = studentCopy({ state: teacherState, questions: {}, arena }).state;
  const teacherQs = questionSet(options, arena, profile);
  for (const [id, q] of Object.entries(qs)) {
    if (id === 'action' && teacherQs[id]?.criteria) q.calc = calcFor(teacherState, teacherQs[id].criteria);
  }
  return { state, questions: qs };
}

export function drexPolicy(client, startProfile) {
  const now = (arena) => profileFor(arena?.me?.name) ?? startProfile;
  const audience = client.audience === 'student' ? 'student' : 'teacher';
  const asked = (options, arena) => buildAsk({ arena, options, profile: now(arena), audience, questionsOnly: true }).questions;
  return {
    name: 'drex',
    model: client.model,
    readyInMs: () => client.readyInMs?.() ?? 0,
    questions: asked,
    async decide({ arena, options, questions = null }) {
      const built = buildAsk({ arena, options, profile: now(arena), audience, questions });
      const { state } = built;
      questions = built.questions;
      const t0 = Date.now();
      let miss = null;
      const answer = await client.ask({ state, questions, onMiss: (m) => { miss = m; } });
      const latencyMs = Date.now() - t0;
      if (!answer) return { action: null, latencyMs, state, questions, miss };
      const answers = answer.answers;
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

/** The nearest enemy as a follow-up round's text needs it: what it is doing, how high it is, when it lands. */
function followUpEnemy(arena) {
  const near = arena.threats[0];
  return {
    enemy: near ? { doing: near.doing, height: near.dy != null ? Math.max(0, -near.dy) : null, landsIn: landsIn(near) } : null,
    centery: headerFor(arena.me.name)?.default_centery ?? 79,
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
    [swing && !swing.carried,
      `An enemy swing is coming and lands in ${swing?.ticks} ticks.`],
    // A7: a live box carried toward us (the fire run) has a contact window, not a landing tick.
    [swing?.carried,
      `An enemy attack is coming with its hit already out: it reaches you in about ${swing?.ticks} ticks if it holds its line; steering changes that.`],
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
  // No questions answered ahead either (the user, 2026-11-30; lf2-s6): the landing after a flip is asked as the flip
  // starts (`offer`), and a strike from the block is asked when the block takes a hit (loop.mjs `changeNow`), with the
  // 13-18 ticks the guard frame stays open. Asked ahead, if_blocked went out on 6,076 of 22,038 asks for 32 strikes.
  return questions;
}
