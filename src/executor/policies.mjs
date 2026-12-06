
import { buildOptions, label, gripOptions, fallOptions, fallFacts, landingOptions, landsIn, flipping, followUpOptions } from '../state/options.mjs';
import { semanticState, doing, unhittable, inSight, painWindow, fallMeter, enemyHitWindow } from '../state/arena.mjs';
import { profileFor, profileById, headerFor } from '../lf2data/tables.mjs';
import { executableOptions, planAction, closeStopAt, reachStopAt } from './actions.mjs';
import { incoming, inboundWeapon, canShoot, upperHand, punchBack } from './reflex.mjs';
import { studentCopy } from '../state/student.mjs';
import { meleeReach, attackReach, PRESS_EVERY } from '../state/bot.mjs';
import { framesFor } from '../lf2data/tables.mjs';
// The menu hides attacks only while the enemy lies knocked down (the owner, 12-05: "if it ain't saving much we could
// remove it"): the jumping-enemy part hid moves on 1.6% of the 25 games' asks, about 84 ms each.
const lyingDown = (t) => enemyHitWindow(t).lying;
import { ticksToEnd, nextWindow, windowWithin } from '../lf2data/frames.mjs';

function windowLeft(t) {
  const frames = t && framesFor(t.id);
  if (!frames?.[t.frame]) return Infinity;
  return ticksToEnd(frames, t.frame, t.waiting ?? 0);
}



export function offer(arena, profile, explain = null) {
  const frames = framesFor(arena.me.id);
  const win = nextWindow(frames, arena.me.frame, arena.me.waiting ?? 0);
  const soon = windowWithin(win, (arena.answerTicks ?? 3) + 8 + 2 * PRESS_EVERY);
  if (doing(arena.me) === 'holding_enemy') {
    const grip = gripOptions(frames, headerFor(arena.me.name), arena.threats.length, {
      mp: arena.me.mp, me: profile, frame: arena.me.frame, turned: arena.me.turnedFrom != null, punches: arena.me.holdPunches ?? 0,
      timer: arena.me.holdTimer, waiting: arena.me.waiting,
      held: arena.threats[0] ? profileFor(arena.threats[0].name) : null });
    const more = followUpOptions(frames, soon, { profile, skip: new Set(['ja']),
      ...followUpEnemy(arena) });
    if (Object.keys(grip).length) return executableOptions({ ...grip, ...more }, { arena, profile });
  }
  const landing = flipping(framesFor(arena.me.id), arena.me) || arena.me.frame === 212
    ? landingOptions(framesFor(arena.me.id), arena) : null;
  const fall = fallOptions(framesFor(arena.me.id), arena.me);
  if (Object.keys(fall).length) {
    fallFacts(fall, { frames: framesFor(arena.me.id), arena });
    return executableOptions(fall, { arena, profile });
  }
  const near = arena.threats[0];
  const enemyWindow = enemyHitWindow(near);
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
    enemyLandTicks: enemyWindow.landsIn ?? (near ? landsIn(near) : null),
    aligned: near?.aligned ?? true,
    targetDown: enemyWindow.lying,
    enemyWindow,
    enemyLaysFire: !!near && framesFor(near.id)?.[near.frame]?.state === 19,
    hasTarget: !!near,
    targetOnScreen: near ? inSight(near, profile) : true,
    threatened: !!incoming(arena, { within: 12 }),
    helpless: !!near?.helpless,
    pain: painWindow(near),
    enemyFall: !near ? null : near.doing === 'frozen' ? Infinity : fallMeter(near),
    depth: near?.zGap ?? 0,
    dz: near?.dz ?? 0,
    flying: arena.flying ?? [],
    walls: arena.walls ?? [],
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
    myDoing: doing(arena.me, arena.held),
    myId: arena.me.id,
    myFrame: arena.me.frame,
    turnedFrom: arena.me.turnedFrom != null ? profileById(arena.me.turnedFrom) : null,
    lastForm: arena.me.lastForm != null ? profileById(arena.me.lastForm) : null,
    answerTicks: arena.answerTicks,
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
      weaponInbound: !!inboundWeapon(arena), targetDown: enemyWindow.lying, ...explain.gates };
  }
  const more = executableOptions(followUpOptions(frames, soon, {
    profile, ...followUpEnemy(arena), enemyWindow,
    nearest: arena.nearest, answerTicks: arena.answerTicks ?? 0, explain,
  }), { arena, profile });
  return { ...(landing ?? {}), ...more, ...out };
}

function quickestSwing(profile) {
  const ticks = (profile?.moves ?? []).filter((m) => m.kind === 'melee' && !m.needsWeapon && m.mp === 0)
    .map((m) => m.hitTicks ?? m.startupTicks).filter(Number.isFinite);
  return ticks.length ? Math.min(...ticks) : null;
}
export function forcePolicy(move) {
  return {
    name: 'force',
    questions: (options) => ({ action: { type: 'choice', instructions: 'force', criteria: options } }),
    async decide({ options }) {
      return { action: move in options ? move : 'wait' };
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

function followUpEnemy(arena) {
  const near = arena.threats[0];
  return {
    enemy: near ? { doing: near.doing, height: near.dy != null ? Math.max(0, -near.dy) : null, landsIn: landsIn(near) } : null,
    centery: headerFor(arena.me.name)?.default_centery ?? 79,
  };
}

function roomBehind(arena) {
  const near = arena.threats[0];
  if (!near) return Infinity;
  return near.x >= arena.me.x ? arena.me.x : (arena.stageWidth ?? Infinity) - arena.me.x;
}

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
      'The enemy is on the floor.'],
    [swing && !swing.carried,
      `An enemy swing is coming and lands in ${swing?.ticks} ticks.`],
    [swing?.carried,
      `An enemy attack is coming with its hit already out: it reaches you in ${swing?.ticks} ticks if it holds its line; steering changes that.`],
  ].filter(([when]) => when).map(([, text]) => ` ${text}`).join('');
}

function questionSet(options, arena, profile) {
  const wait = arena?.answerTicks ?? 10;
  const keyLead = Number.isFinite(wait) ? ` Your keys go in ${wait} tick${wait === 1 ? '' : 's'} from now.` : '';
  const questions = {
    action: {
      type: 'choice',
      instructions: 'Choose what to do next in this fight.' + keyLead + situationNotes(options, arena, profile),
      criteria: options,
    },
  };
  return questions;
}
