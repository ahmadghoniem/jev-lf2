
import { buildOptions, label, gripOptions, fallOptions, fallFacts, landingOptions, landsIn, inTheAir, airAttackOptions, followUpOptions, drainOptions, WAIT_TEXT, JUMP_AIR_FRAME, landingDue } from '../state/options.mjs';
import { semanticState, doing, unhittable, painWindow, enemyHitWindow } from '../state/arena.mjs';
import { profileFor, profileById, headerFor } from '../lf2data/tables.mjs';
import { executableOptions, planAction, closeStopFor, reachStopFor } from './actions.mjs';
import { incoming, inboundWeapon, canShoot, upperHand } from './reflex.mjs';
import { studentCopy } from '../state/student.mjs';
import { meleeReach, attackReach } from '../state/bot.mjs';
import { framesFor } from '../lf2data/tables.mjs';
// The menu hides attacks only while the enemy lies knocked down (the owner, 12-05: "if it ain't saving much we could
// remove it"): the jumping-enemy part hid moves on 1.6% of the 25 games' asks, about 84 ms each.
const lyingDown = (t) => enemyHitWindow(t).lying;
import { ticksToEnd, nextWindow } from '../lf2data/frames.mjs';

function windowLeft(t) {
  const frames = t && framesFor(t.id);
  if (!frames?.[t.frame]) return Infinity;
  return ticksToEnd(frames, t.frame, t.waiting ?? 0);
}



export function offer(arena, profile, explain = null) {
  const frames = framesFor(arena.me.id);
  const win = nextWindow(frames, arena.me.frame, arena.me.waiting ?? 0);
  // Every follow-up the current move opens is offered, however far off its window is; the executor holds the keys
  // until the window opens (the owner, 12-15 ruling: ask as soon as the move starts). The old cutoff (reply + 8 +
  // 2 x PRESS_EVERY ticks, 11-30) hid 10 of the 37 follow-ups of the ten base fighters on that first question
  // (scratch/l19-followup-open.mjs: windows opening 16-24 ticks into Woody's, Davis's, Henry's moves).
  const soon = win;
  if (doing(arena.me) === 'holding_enemy') {
    const grip = gripOptions(frames, headerFor(arena.me.name), arena.threats.length, {
      mp: arena.me.mp, me: profile, frame: arena.me.frame, turned: arena.me.turnedFrom != null, punches: arena.me.holdPunches ?? 0,
      timer: arena.me.holdTimer, waiting: arena.me.waiting,
      held: arena.threats[0] ? profileFor(arena.threats[0].name) : null });
    const more = followUpOptions(frames, soon, { profile, skip: new Set(['ja']),
      ...followUpEnemy(arena) });
    if (Object.keys(grip).length) return executableOptions({ ...grip, ...more }, { arena, profile });
  }
  const drain = drainOptions(frames, arena.me, soon, profile?.name ?? null);
  if (drain) return executableOptions(drain, { arena, profile });
  const fall = fallOptions(framesFor(arena.me.id), arena.me);
  if (Object.keys(fall).length) {
    fallFacts(fall, { frames: framesFor(arena.me.id), arena });
    return executableOptions(fall, { arena, profile });
  }
  // In the air, a menu of its own (the owner, 12-18/19, `airAttackOptions` in options.mjs). No ground moves: none can
  // start before touchdown, and the model is asked again once landed. A plain jump has two (ledger L23, 12-19
  // "agreed"): before the landing question is due, the moves in the air (the jump attack, the moves the jump frame
  // opens, wait); from then on, the landing moves and wait. A flip has one: the landing moves, wait and the moves its
  // frames open (Rudolf's leap attack), like Woody's teleport in a jump (12-19 "agreed").
  if (inTheAir(frames, arena.me)) {
    const jump = arena.me.frame === JUMP_AIR_FRAME;
    if (jump && landingDue(arena.me, arena.answerTicks ?? 0)) {
      if (explain) explain.gates = { air: 'jump_landing', mp: arena.me.mp, ...explain.gates };
      return { ...landingOptions(frames, arena), wait: WAIT_TEXT };
    }
    const near = arena.threats[0];
    const air = executableOptions({
      ...airAttackOptions(profile, frames, arena.me, { held: arena.held, mp: arena.me.mp, hp: arena.me.hp,
        enemyWindow: near ? enemyHitWindow(near) : null, nearest: arena.nearest, answerTicks: arena.answerTicks ?? 0, explain }),
      wait: WAIT_TEXT,
    }, { arena, profile });
    const more = executableOptions(followUpOptions(frames, soon, {
      profile, ...followUpEnemy(arena), enemyWindow: enemyHitWindow(near),
      nearest: arena.nearest, answerTicks: arena.answerTicks ?? 0, explain,
    }), { arena, profile });
    if (explain) explain.gates = { air: jump ? 'jump' : 'flip', mp: arena.me.mp, ...explain.gates };
    if (jump) return { ...more, ...air };
    return { ...landingOptions(frames, arena), ...more, ...air };
  }
  const near = arena.threats[0];
  const enemyWindow = enemyHitWindow(near);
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
    aligned: near?.aligned ?? true,
    targetDown: enemyWindow.lying,
    enemyWindow,
    enemyLaysFire: !!near && framesFor(near.id)?.[near.frame]?.state === 19,
    hasTarget: !!near,
    targetOnScreen: near?.onScreen !== false,
    threatened: !!incoming(arena, { within: 12 }),
    helpless: !!near?.helpless,
    pain: painWindow(near),
    depth: near?.zGap ?? 0,
    dz: near?.dz ?? 0,
    flying: arena.flying ?? [],
    walls: arena.walls ?? [],
    zClosing: near?.zClosing ?? 0,
    xClosing: near?.xClosing ?? 0,
    xComing: near?.xComing ?? 0,
    windowLeft: windowLeft(near),
    enemyReach: near ? meleeReach(profileFor(near.name)) : null,
    atCloseStop: !!near && Math.abs(near.x - arena.me.x) <= closeStopFor(arena, profile, near),
    reachStop: near ? reachStopFor(arena, profile, near) : null,
    closeStop: near ? closeStopFor(arena, profile, near) : null,
    xGap: near ? Math.abs(near.x - arena.me.x) : null,
    plainReach: near ? attackReach(profile, near) : null,
    myDoing: doing(arena.me, arena.held),
    myId: arena.me.id,
    myFrame: arena.me.frame,
    turnedFrom: arena.me.turnedFrom != null ? profileById(arena.me.turnedFrom) : null,
    lastForm: arena.me.lastForm != null ? profileById(arena.me.lastForm) : null,
    answerTicks: arena.answerTicks,
    weaponInbound: !!inboundWeapon(arena),
    roomAhead: roomAhead(arena),
    explain,
  });
  const out = executableOptions(options, { arena, profile });
  if (explain) {
    for (const name of Object.keys(options)) if (!(name in out)) (explain.withheld ??= []).push({ option: name, rule: 'executor', because: 'no plan for it from here' });
    explain.gates = { mp: arena.me.mp, cheapestRangedMp: profile?.cheapestRangedMp ?? null, canShoot: shoots,
      upperHand: upper, enemyDoing: near?.doing ?? null,
      nearest: near ? Math.round(near.gap ?? Math.abs(near.dx)) : null, threatened: !!incoming(arena, { within: 12 }),
      weaponInbound: !!inboundWeapon(arena), targetDown: enemyWindow.lying, ...explain.gates };
  }
  const more = executableOptions(followUpOptions(frames, soon, {
    profile, ...followUpEnemy(arena), enemyWindow,
    nearest: arena.nearest, answerTicks: arena.answerTicks ?? 0, explain,
  }), { arena, profile });
  return { ...more, ...out };
}

export function forcePolicy(move) {
  return {
    name: 'force',
    questions: (options) => ({ action: { type: 'choice', instructions: 'force', criteria: options } }),
    async decide({ options }) {
      // Loud, never silent: a missing move is recorded as a miss on the
      // judgement row (and play.mjs fails the run if it never fires).
      if (!(move in options)) return { action: 'wait', miss: `force ${move} not on the menu` };
      return { action: move };
    },
  };
}

export function buildAsk({ arena, options, profile, audience = 'student', questions = null, questionsOnly = false }) {
  const student = audience === 'student';
  const qs = questions ?? (student ? studentCopy({ state: null, questions: questionSet(options, arena, profile), arena }).questions
    : questionSet(options, arena, profile));
  if (questionsOnly) return { questions: qs };
  const state = semanticState({ arena, profile });
  return { state: student ? studentCopy({ state, questions: {}, arena }).state : state, questions: qs };
}

export function studentPolicy(client, startProfile) {
  const now = (arena) => profileFor(arena?.me?.name) ?? startProfile;
  const audience = client.audience === 'student' ? 'student' : 'teacher';
  const asked = (options, arena) => buildAsk({ arena, options, profile: now(arena), audience, questionsOnly: true }).questions;
  return {
    name: 'student',
    model: client.model,
    readyInMs: () => client.readyInMs?.() ?? 0,
    questions: asked,
    async decide({ arena, options, questions = null }) {
      const b0 = performance.now();
      const built = buildAsk({ arena, options, profile: now(arena), audience, questions });
      const buildMs = Math.round((performance.now() - b0) * 10) / 10;
      const { state } = built;
      questions = built.questions;
      const t0 = Date.now();
      let miss = null;
      const answer = await client.ask({ state, questions, onMiss: (m) => { miss = m; } });
      const latencyMs = Date.now() - t0;
      if (!answer) return { action: null, latencyMs, buildMs, state, questions, miss };
      const answers = answer.answers;
      return {
        action: answer.answers?.action?.choice ?? null,
        answers,
        usage: answer.usage,
        requestId: answer.requestId,
        model: answer.model,
        serverTiming: answer.timing,
        latencyMs, buildMs, state, questions,
      };
    },
  };
}

function followUpEnemy(arena) {
  const near = arena.threats[0];
  return {
    enemy: near ? { doing: near.doing, height: near.dy != null ? Math.max(0, -near.dy) : null, landsIn: landsIn(near) } : null,
    centery: headerFor(arena.me.name)?.default_centery ?? 79,
  };
}

function roomAhead(arena) {
  const near = arena.threats[0];
  const dir = near ? (near.x >= arena.me.x ? 1 : -1) : (arena.me?.facing === 'left' ? -1 : 1);
  return dir > 0 ? (arena.stageWidth ?? Infinity) - arena.me.x : arena.me.x;
}

function situationNotes(options, arena, profile) {
  return '';
}

function questionSet(options, arena, profile) {
  const questions = {
    action: {
      type: 'choice',
      instructions: 'Choose what to do next in this fight.' + situationNotes(options, arena, profile),
      criteria: options,
    },
  };
  return questions;
}
