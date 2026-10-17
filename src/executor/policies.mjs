/**
 * The two things that can be sitting in the decision seat.
 *
 * They answer the same question and get logged the same way, which is the
 * whole point: the heuristic is the control arm. If Jev does not clearly beat
 * it, the harness is doing the work and the result means nothing.
 */

import { buildOptions, label, moveFacts, mpCost } from '../state/options.mjs';
import { semanticState, doing, unhittable, inSight, painWindow } from '../state/arena.mjs';
import { nestOptions, followUps, resolveChoice } from '../state/nest.mjs';
import { profileFor } from '../lf2data/tables.mjs';
import { mpRegenPerSecond } from '../state/fields.mjs';
import { executableOptions, planAction, closeStopAt } from './actions.mjs';
import { wouldWhiff, incoming, inboundWeapon, guardHolds, GUARD_BREAK, canShoot, upperHand, afterHitMove,
  jumpLeapMove, blockStrikeMoves } from './reflex.mjs';
import { standoffOf, meleeReach, attackReach } from '../state/bot.mjs';
import { framesFor } from '../lf2data/tables.mjs';
import { ticksToEnd } from '../lf2data/frames.mjs';

/** Ticks until the enemy's current state plays out; unknown frames give no limit. */
function windowLeft(t) {
  const frames = t && framesFor(t.id);
  if (!frames?.[t.frame]) return Infinity;
  return ticksToEnd(frames, t.frame, t.waiting ?? 0);
}

/** Below this much MP, spending it is flagged as a last resort. */
const MP_LOW = 100;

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
    behind: near ? !near.infront : false,
    vulnerable: near?.vulnerable ?? false,
    enemyDoing: near?.doing ?? null,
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
    enemies: arena.threats.length,
    enemyReach: near ? meleeReach(profileFor(near.name)) : null,
    enemySwingTicks: near ? quickestSwing(profileFor(near.name)) : null,
    atCloseStop: !!near && Math.abs(near.x - arena.me.x) <= closeStopAt(profile, arena.me, near),
    plainReach: near ? attackReach(profile, near) : null,
    myDoing: doing(arena.me),
    answerTicks: arena.answerTicks,
    weaponInbound: !!inboundWeapon(arena),
    guardWorn: guardWorn(arena),
    roomBehind: roomBehind(arena),
    allies: arena.allies?.length ?? 0,
    keepOut: !!near && shoots && !upper,
    swingReflects: swingReflects(near),
    explain,
  });
  const out = executableOptions(options, { arena, profile });
  if (explain) {
    for (const name of Object.keys(options)) if (!(name in out)) (explain.withheld ??= []).push({ option: name, rule: 'executor', because: 'no plan for it from here' });
    explain.gates = { mp: arena.me.mp, cheapestRangedMp: profile?.cheapestRangedMp ?? null, canShoot: shoots,
      upperHand: upper, keepOut: !!near && shoots && !upper, enemyDoing: near?.doing ?? null,
      nearest: near ? Math.round(near.gap ?? Math.abs(near.dx)) : null, threatened: !!incoming(arena, { within: 12 }),
      weaponInbound: !!inboundWeapon(arena), targetDown: unhittable(near), ...explain.gates };
  }
  return out;
}

/**
 * Whether an energy ball fired now would meet the enemy's swing: it is
 * attacking or winding up, faces us, on our line and within its own reach
 * plus what a ball flies before the swing ends. px.js sends a flying ball
 * (state 3000) back at its thrower when a fighter's attack hits it: Freeze's
 * ice ball met Dennis's whirlwind kick and froze Freeze, 77 to 32 HP
 * (2026-10-02T19-23-04, tick 1718).
 */
function swingReflects(t) {
  if (!t || (t.doing !== 'attacking' && t.doing !== 'winding_up_attack')) return false;
  const facesUs = (t.dx < 0) === (t.facing === 'right');
  const reach = meleeReach(profileFor(t.name)) ?? 0;
  return facesUs && t.zGap <= REFLECT_Z && t.gap <= reach + REFLECT_SLACK;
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
/** Ground a ball covers in the ticks a swing stays live, and the depth a hit lands within (with margin). */
const REFLECT_SLACK = 100;
const REFLECT_Z = 20;

/**
 * Phase 0's stand-in: close, and hit when in range. Deliberately simple — it is a baseline,
 * not a competitor.
 */
export function heuristicPolicy(profile) {
  const reach = profile?.basicAttack?.reach ?? 40;
  return {
    name: 'heuristic',
    questions: (options) => ({ action: { type: 'choice', instructions: 'heuristic', criteria: options } }),
    async decide({ arena, options }) {
      if (!wouldWhiff(arena, reach)) {
        const attack = ['dash_attack', 'punch', 'shoot', 'swing']
          .flatMap((p) => Object.keys(options).filter((o) => o === p || o.startsWith(`${p}_`)));
        if (attack.length) return { action: attack[0] };
      }
      if (arena.threats.length === 0) return { action: 'wait' };
      return { action: 'close_distance' };
    },
  };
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
export function drexPolicy(client, profile, { deadlineMs = 1400 } = {}) {
  return {
    name: 'drex',
    model: client.model,
    readyInMs: () => client.readyInMs(),
    questions: (options, arena) => questionSet(options, arena, profile),
    async decide({ arena, options, questions = questionSet(options, arena, profile) }) {
      const state = semanticState({ arena, profile });
      const t0 = Date.now();
      let miss = null;
      const answer = await client.ask({ state, questions, deadlineMs, onMiss: (m) => { miss = m; } });
      const latencyMs = Date.now() - t0;
      if (!answer) return { action: null, latencyMs, state, questions, miss };
      return {
        action: resolveChoice(answer.answers?.action?.choice ?? null, answer.answers,
          nestOptions(options).groups),
        answers: answer.answers,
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
  return { mp, cheapest, seconds: Math.ceil((cheapest - mp) / mpRegenPerSecond(t.hp ?? 500)) };
}

/**
 * The situation notes appended to the action question, each only when it
 * holds. They say in words what the arena says in numbers.
 */
function situationNotes(options, arena, profile) {
  const near = arena.threats[0];
  const canShoot = Object.keys(options).some((o) => o === 'shoot' || o.startsWith('special_'));
  const dry = enemyDry(near);
  return [
    [dry,
      `The enemy has only ${dry?.mp} MP, less than its cheapest special move (${dry?.cheapest}), so for about ${dry?.seconds} s it has only its plain attacks. This is the time to press it: close in and hit, since nothing big can come back.`],
    [near && near.gap < 100 && profileFor(near.name)?.basicAttack?.kind === 'ranged',
      'This enemy fights from range: when you come within about 100, its computer runs away about half the time, so chasing it rarely lands unless its back is to the edge of the stage.'],
    [near && !inSight(near, profile),
      'The enemy is off the screen, too far for any shot to land, so there is nothing to fire at until it is back on screen.'],
    [near?.doing === 'drinking',
      'The enemy is drinking to heal and cannot move, block or attack until it finishes. Every moment it drinks is health it gets back, so hit it now: a shot that reaches from here lands and stops the drink, and running in works if nothing you fire reaches.'],
    [near?.helpless && near.doing !== 'drinking',
      'An enemy is helpless right now — it cannot move or block — so a free hit is on the table.'],
    [near?.vulnerable && !near.helpless,
      'The enemy is at the tail end of an attack. It has nothing live, but it may have released a weapon a moment ago, so check the air before walking in.'],
    [near && !near.aligned,
      'You and the enemy are at different depths, so nothing fired from here will connect until you line up on its depth.'],
    [near?.aligned && canShoot && near.gap <= standoffOf(profile),
      'You are level with the enemy and inside your firing range, so the shot reaches from where you stand — holding this distance beats walking in, where it can hit back.'],
    [near && near.gap <= 80,
      'The enemy is inside punching range. Unless a swing is already coming, a block here only waits for its next hit: hitting it first is the faster answer at this distance, and rolling away gets you out of its reach.'],
    [near && near.gap <= 100 && Object.keys(options).some((o) => o === 'dash_attack' || o === 'run_attack'),
      'The enemy is close enough for your free melee attacks, which cost no MP; an arrow or a special spends MP even at this range.'],
    [near && roomBehind(arena) < 60,
      'Your back is to the edge of the stage, so there is no ground behind you to back away into; moving away only pins you in the corner. The way out is along the depth or past the enemy.'],
    [doing(arena.me) === 'blocking',
      'You are holding a block. It absorbs a few hits and then breaks, so the moment the swing passes, answer with an attack rather than blocking again.'],
    [unhittable(near),
      'The enemy is on the floor or in the air, so nothing you fire can connect — spend no MP until it is back on its feet.'],
    [inboundWeapon(arena) && !guardWorn(arena),
      'A weapon that was thrown at you is still in the air and closing, so nothing you throw will stop it — block it, or roll away if it is still far enough off for the roll to start.'],
    [inboundWeapon(arena) && guardWorn(arena),
      'A weapon is closing on you and your guard is too worn to hold it: blocking breaks the guard and the next throw lands. Rolling, or hitting the thrower while it is throwing, ends the volley; standing in its line does not.'],
    [incoming(arena, { within: 12 }),
      'An enemy swing is already coming at you, so blocking or rolling away beats trading.'],
    [arena.me.mp < MP_LOW,
      'Your MP is nearly spent, so spend what is left only on a shot that will land.'],
  ].filter(([when]) => when).map(([, text]) => ` ${text}`).join('');
}

/**
 * Independent questions, evaluated in parallel by the service. Options of one
 * kind are offered once in the action question, and a follow-up per kind
 * picks between them in the same request (see `src/state/nest.mjs`).
 *
 * Built around what TypeSafe documents for Jev 1.13. It is unreliable at math,
 * counting and numeric comparison, so the code does the counting, and distance
 * and HP go as named buckets. A large irrelevant state distracts it, so only
 * the nearest three threats go. It reads literally, so criteria spell out
 * boundary cases. Question ids are not sent to the model, so every instruction
 * and criterion has to stand on its own.
 */
function questionSet(options, arena, profile) {
  const { top, groups } = nestOptions(options);
  const questions = {
    action: {
      type: 'choice',
      instructions: 'Choose what to do next in this fight. Every option listed is available right now.'
        + situationNotes(options, arena, profile),
      criteria: top,
    },
    ...followUps(groups),
  };
  if (arena.threats.length > 1) {
    questions.target = {
      type: 'choice',
      instructions: 'Which enemy should be the focus right now?',
      criteria: Object.fromEntries(arena.threats.slice(0, 3).map((t) => [`e${t.slot}`,
        `${t.name}, ${t.infront ? 'in front of you' : 'behind you'}.`])),
    };
  }
  // The follow-up, answered ahead of the window it is for: the bot keeps the
  // answer until the next one and carries it out the tick a dance of pain or
  // a broken guard opens (`hold` in reflex.mjs). Asked only where it can
  // change something (`afterHitMove`); the name and damage come from the
  // fighter's own data.
  const finisher = afterHitMove(arena, profile);
  if (finisher) {
    questions.after_hit = {
      type: 'choice',
      instructions: 'If your attack lands and the enemy is left unable to act, what next?',
      criteria: {
        rush_in: `${finisher.name === 'run_attack' ? 'Run' : 'Walk'} in and finish with the ${finisher.name.replace(/_/g, ' ')} (${finisher.damage} damage).`,
        hold_range: profile.basicAttack?.kind === 'ranged'
          ? 'Stay where you are and keep shooting.'
          : 'Stay where you are; your ordinary attack still fires if the enemy is in its reach.',
      },
    };
  }
  // Answered ahead the same way: a jump is 24 ticks in the air and a reply
  // takes about 12, so 5 of 6 leap answers in the first two Deep v Rudolf
  // games of 2026-10-10 came after the landing and the fighter stood still.
  // The bot keys the leap at the tick it is timed for (`jumpLeap` in
  // reflex.mjs); with no answer there is no leap.
  const leap = jumpLeapMove(profile, arena.me.mp);
  const near = arena.threats[0];
  if (leap && near && near.gap <= leap.reach + JUMP_ASK_SLACK) {
    questions.if_jumps = {
      type: 'choice',
      instructions: 'If the enemy jumps near you, what then?',
      criteria: {
        leap: `Leap at it and strike it as it comes down (${leap.totalDamage ?? leap.damage} damage${leap.knocksDown ? ', knocks it down' : ''}, costs ${leap.mp} MP).`,
        let_it_land: 'Let it land and carry on with your current plan.',
      },
    };
  }
  // Answered ahead too: the open block frame lasts a few ticks between hits,
  // far shorter than a reply. Whether to strike is the bot's (`blockStrike`
  // in reflex.mjs: only when nothing lands in the move's start-up); which
  // special is the model's. Asked with "keep blocking" as a choice, Drex
  // took it 142 of 145 times (2026-10-17T14-48-08, 14-49-05), so the
  // question is only which move (the user, 2026-10-17).
  // Told with the main menu's sentences (`moveFacts` in options.mjs).
  const strikes = blockStrikeMoves(profile, arena.me);
  if (strikes.length) {
    const criteria = {};
    for (const m of strikes) {
      criteria[label(m)] = [...moveFacts(m, { distance: near?.gap ?? null, depth: near?.zGap ?? 0, profile, peers: strikes }),
        mpCost(m, { mp: arena.me.mp, hp: arena.me.hp, profile })].join(' ');
    }
    questions.if_blocked = { type: 'choice',
      instructions: 'When your block takes a hit and the next hit is still far enough off for a special to get out, the bot strikes back from the block. Which special should it use?',
      criteria };
  }
  return questions;
}
/** How far beyond the leap's reach the jump question is still asked: a jump carries the enemy in. */
const JUMP_ASK_SLACK = 100;
