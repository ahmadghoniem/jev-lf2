/**
 * Turns the live arena into the labelled options Jev chooses between.
 *
 * The rule is not "code decides, Jev obeys". Code does the arithmetic — which
 * attacks can reach and what each one costs — and
 * then hands Jev every option that is actually available, each described in
 * words, including how hard it hits and what it risks. Choosing among them is
 * the judgement, and that is Jev's.
 *
 * So Jev is the one that decides a shot beats closing to punch. It never has to
 * subtract two numbers to get there, because the numbers arrive as tiers.
 */

import { damageAt } from '../lf2data/profile.mjs';
import { REACH_SLACK, reachGap, ticksToEnd, nextHit, takesCombo, holdTransform, dashBand } from '../lf2data/frames.mjs';
import { ballNow, ballSpent, ticksToMeet } from './enemykit.mjs';
import { inlinesFacts, fallPlain, exactTicks, turnAtOnce, twoWalks, drinkTaught, evadeFacts } from './prompt.mjs';
import { mpRegenPerSecond } from './fields.mjs';
import { standoffOf, meleeReach, PRESS_EVERY, BOT, SHOT_REACH_SHARE } from './bot.mjs';
import { framesFor, headerFor, profileById, weapons, REELING, index } from '../lf2data/tables.mjs';

/**
 * Menu filters switched off by rule name (MENU_FILTERS_OFF=targetDown,outOfRange), all on by default: the teacher's
 * labels for the local student's next round are made here with the student's menu (branch exp/student-1105, which
 * offers shots past their reach and is to learn the can't-be-hit call rather than have it applied). Copied from the
 * branch, 2026-11-07 (the user: "agreed"). `judgement` switches off every filter that is a judgement the model is to
 * learn rather than a limit of the game or the executor (the user, 2026-11-07: the next round's labels are made with
 * all of them off).
 */
const JUDGEMENT = ['targetDown', 'outOfRange', 'inBand', 'keepOut', 'far', 'noThreat',
  'fightBack', 'drinking', 'downJump', 'hpBelow'];
const filtersNamed = (names) => new Set(names.map((s) => s.trim()).filter(Boolean).flatMap((s) => (s === 'judgement' ? JUDGEMENT : [s])));
let FILTERS_OFF = filtersNamed((process.env.MENU_FILTERS_OFF ?? '').split(','));
/** Sets the filters that are off, as MENU_FILTERS_OFF names them; the labeller builds each ask with them on and off. */
export function setMenuFiltersOff(names) { FILTERS_OFF = filtersNamed(names); }
const filterOn = (rule) => !FILTERS_OFF.has(rule);
/** What a hit started now meets, by what the enemy that cannot be hit is doing (`unhittable` in arena.mjs). */
const DOWN_TEXT = {
  knocked_down: 'The enemy is lying on the ground and cannot be hit until it stands up, so this would miss now.',
  in_the_air: 'The enemy is in the air close by and lands before this arrives, so this would miss now.',
  falling: 'The enemy is falling and cannot be hit until it lands and stands up, so this would miss now.',
  other: 'The enemy cannot be hit right now, so this would miss.',
};

/**
 * Whether a move fires an energy ball: an object whose first frame is state
 * 3000; arrows, stars and blasts are not in it. The CPU blocks every one of
 * these that comes within 200 of it while it is free to act (px.js TI2f). The
 * shots said so from 2026-09-24 to 2026-11-05; the user had it removed: a
 * blocked ball still fills the guard meter, and the model was told off firing
 * at a free enemy that was a danger to it (with the sentence drex-max fired a
 * ball in 4 of 80 recorded asks, without it 28, scratch/ball-hint-test.mjs).
 */
const firesBall = (move) => (move.spawns ?? []).some((id) => {
  const f = framesFor(id);
  const first = f && Object.values(f)[0];
  return first?.state === 3000;
});

/**
 * An enemy in one of these can turn and block. A roll is over in a third of a
 * second, before anything thrown now arrives; it read as neutral until 2026-10-18.
 */
const FREE_TO_BLOCK = new Set(['neutral', 'walking', 'running', 'blocking', 'rolling']);
/** An enemy in one of these can swing at us now, or already is. */
const FREE_TO_SWING = new Set([...FREE_TO_BLOCK, 'attacking', 'winding_up_attack']);

/**
 * Once trial flags, now always on. Since 2026-09-30: no ranged special while a
 * plain melee move on the list already reaches the enemy, for the note "jev needs to not do any
 * specials when in melee range he needs to do melee attacks"
 * (2026-09-29T22-36-37, tick 1457); melee specials and the ordinary attack
 * stay. Judged where the enemy will be when the answer takes effect: in the
 * first 3 trial games all 7 ranged specials begun inside that reach were
 * picked with the enemy 104-204 away or 52-55 off the line, and it came in
 * during the 17-21 ticks the answer took (scratch/close-special-asks.mjs).
 * Since 2026-10-02 (the user: "bake it in"): `jump_back` is offered with the
 * enemy close, for the note "can we try evading close range melee attacks
 * not projectiles by jumping backwards" (2026-10-01T23-39-33, tick 1).
 */

/** Our own states in which no evasion can start. */
const CANNOT_EVADE = new Set([...REELING, 'blocking', 'broken_guard', 'knocked_down']);
/**
 * What the enemy is doing when a run in at it cannot be answered: reeling
 * from a hit or locked (arena.mjs HELPLESS) apart from a weapon throw. It
 * picks the rush's text; it no longer keeps the rush or the run attack off.
 */
/** What a free enemy is doing: it can move, block or hit at once, so it has no "can't act" window. */
const FREE_DOING = new Set(['standing', 'neutral', 'walking', 'running', 'blocking', 'in_the_air', 'landing', 'dashing']);
const RUN_IN_WINDOW = new Set([...REELING, 'broken_guard', 'caught', 'frozen', 'drinking', 'casting']);
/**
 * Where jump_back is offered: the window scratch/melee-hits-taken.mjs counts
 * close swings in, where 68% of the HP Henry lost over 62 games went.
 */
const JUMP_BACK_X = 120;
/**
 * A special that leaps with a wind-up this long or longer is a long leap
 * (Deep's D^J, Davis's jump hit): its option says how far into a jump the
 * enemy is (`leapText`), picked at a jumping enemy it is begun only while the
 * jump lasts (`antiAir` in actions.mjs), and it is not among the specials
 * keyed from the block. It is offered at any gap; which gap pays is the
 * teacher's to label (the user, 2026-11-07: "let the teacher's labels teach
 * it"). Davis's jumphit started 29 times with the enemy on the ground and
 * landed 2 (7%) in his games from 2026-09-20 to 10-04 (scratch/jumphit-starts.mjs).
 */
export const LONG_LEAP_TICKS = 10;
/**
 * Ticks a plain jump spends in frames 210-212 before the landing crouch: 24
 * for Rudolf (23 jumps), Davis (16) and Freeze (5) in the games since
 * 2026-10-05; the shorter spells turned into a jump attack or a dash, or
 * were hit (scratch/enemy-jumps.mjs).
 */
export const JUMP_AIR_TICKS = 24;
/** LF2's fall speed added each tick in the air. */
const GRAVITY = 1.7;
/**
 * Ticks until a fighter in the air lands, from its height and height speed (`vy`; px.js: each tick the height moves by
 * the speed, then 1.7 is added to the speed while it is still off the ground). Null on the ground or without the speed
 * (logs before 2026-11-08), where the plain jump's 24 ticks stand.
 */
export function landsIn(t) {
  if (!Number.isFinite(t?.vy) || !Number.isFinite(t?.y) || (t.y >= 0 && t.vy >= 0)) return null;
  let { y, vy } = t, n = 0;
  while (n < 120) { y += vy; n++; if (y >= -1e-4) return n; vy += GRAVITY; }
  return null;
}
/**
 * The answer's own wait, said apart from the move's own time (v7): the loop's measured reply time, rounded up to
 * ticks (`answerTicks`). The compiled server moved it from 3 ticks to 2, so a total learned in training would go stale.
 */
const keysIn = (w, start = false) => `${start ? 'Your' : 'your'} keys go in ${w} tick${w === 1 ? '' : 's'} from now`;

/** How a weapon's four swing types read as options. */
/** Room the roll needs behind the fighter to end out of reach. */
const ROLL_ROOM = 180;

/**
 * Room a run away needs. Against the edge of the stage it presses into it: in
 * one run Henry spent most of his last 250 hp at the right edge answering
 * run_out and the walk away, with his back to Rudolf.
 *
 * The walk away (open_distance) was dropped on 2026-10-10 for the note "would
 * like to consider dropping open distance option all together enough that we
 * have jumping backward as a dodge" (2026-10-10T08-35-40, tick 986). It was
 * never picked with jump_back on offer: its 164 picks since 10-02 came from an
 * average 262 away, and they closed the gap from 262 to 221 over the next 60
 * ticks (scratch/open-distance-use.mjs).
 */
const RUN_OUT_ROOM = 150;

/**
 * Every action worth offering this tick.
 *
 *                   52 runs and never chosen)
 * @param held       the item in the fighter's hands, or null
 * @param nearest    distance to the closest threat, in game units
 * @param targetDown nothing started now can hit the nearest enemy: it is on
 *                   the floor, or in a jump close by (`unhittable` in arena.mjs)
 * @param depth      depth gap to the nearest threat
 * @param roomBehind ground between the fighter and the stage edge behind it
 * @param canDo      whether the executor can actually carry an option out
 * @param explain    optional; filled with `withheld` (each option not offered, as
 *                   `{option, rule, because}`) and `gates` (the tests' results), for
 *                   the judgement log, so a review can tell why an option was or
 *                   was not on the list. The rule ids are listed in docs/option-rules.md.
 */
export function buildOptions({ profile, held = null, nearest = Infinity, mp = 0,
                               hp = null, hpMax = null, enemyHp = null, behind = false, vulnerable = false,
                               enemyDoing = null, aligned = true, targetDown = false,
                               hasTarget = false, threatened = false, targetOnScreen = true,
                               helpless = false, weaponInbound = false, guardWorn = false,
                               roomBehind = Infinity, allies = 0, pain = null,
                               depth = 0, zClosing = 0, xClosing = 0, xComing = 0, myDoing = null, keepOut = false,
                               windowLeft = Infinity, enemyReach = null, enemySwingTicks = null,
                               atCloseStop = false, plainReach = null, reachStop = null, xGap = null, myId = null, myFrame = null,
                               turnedFrom = null, lastForm = null, enemyAirTicks = null, enemyLandTicks = null,
                               answerTicks = ANSWER_TICKS, canDo = () => true, explain = null,
                               sameFacing = null }) {
  const options = {};
  const withheld = explain ? (explain.withheld ??= []) : null;
  const skip = (option, rule, because) => withheld?.push({ option, rule, because });
  const away = Math.round(nearest);
  const kept = (name, bar) => { if (bar) skip(name, ...bar); return !bar; };
  // Turned into another fighter by Rudolf's hold (`turnedFrom`, his own
  // profile), D J A only turns him back: px.js starts none of the form's
  // D J A moves while `Mu` is set, so Henry's 5 arrows are out of reach.
  if (turnedFrom) {
    for (const m of profile.moves.filter((x) => x.category === 'special' && x.input === 'ja')) {
      skip(`special_${label(m)}`, 'turnedInto', `D J A turns you back into ${turnedFrom.name}`);
    }
    profile = { ...profile, moves: profile.moves.filter((x) => x.input !== 'ja') };
  }

  // v2 keeps every special on the menu and starts each paid option with its
  // MP line (`mpLine`, added at the end); v1 leaves the unaffordable ones off.
  const v2 = inlinesFacts();
  const affordable = (m) => v2 || m.mp <= mp || m.allowedWhenShort;
  const basic = profile.basicAttack;
  const cost = v2 ? (m) => (m.mp || m.hpCost ? '' : mpCost(m)) : mpCost;

  // Where a fighter that can fire wants to stand, and so where "close the
  // distance" stops meaning "walk into it". A fighter with nothing to fire has
  // to close all the way, and its stand-off is zero.
  const standoff = standoffOf(profile);

  const misaligned = hasTarget && !aligned;
  // No attack stays on the list while the target cannot be hit: gating only
  // the moves that cost MP left 50-odd ticks of dash_attack chosen at a
  // knocked-down enemy 200-430 away. A jump further off than a shot takes to
  // arrive does not count, since the enemy has landed by then.

  // A free window is the one branch that opens because of the enemy rather than
  // for us: a fighter locked in a drink or a recovery cannot move or block, so
  // reaching it and hitting it is unanswerable for as long as it lasts. Offered
  // as one option so the choice is "punish or not", not which key to press.
  // Only offered into a window we can walk into: a locked enemy cannot answer,
  // but a recovering one may have released a weapon a moment ago, and rushing in
  // to that is the trade the loss runs are full of. Committing on top of an
  // incoming swing or a weapon in the air is never a punish.
  const window = vulnerable ? (enemyDoing ?? 'stuck') : null;
  // The rush and the run attack were offered only into a run-in window from
  // 2026-10-02 to 2026-11-11. Removed (the user, 2026-11-11: "i think it's
  // redundant ... the enemy could be trying to avoid being attacked ... and go
  // all the way to the end of the stage and since rush attack and run attack
  // are off we need to walk to get to him and he could've drunk the bottle by
  // then"). The window and its end are still told in the rush's text, so the
  // model sees what the filter used to decide: difficult runs since 09-29 by
  // what the enemy was doing as the run began (scratch/rush-in-by-state.mjs):
  // staggered, we hit first in 55% and were hit first in 7%; recovering 19%
  // and 44%; throwing 32% and 42%; walking 33% and 35%; winding up 5% and 82%.
  // Kept off only where nothing can hit the enemy (`targetDown`), as every
  // other melee move.
  // The arrival counts the enemy sliding away from the hit, as the pain rush
  // in reflex.mjs did (removed 2026-11-04): Henry was offered a run at a Davis sliding off 260
  // away that could only arrive as it got up (note 2026-10-04T21-30-14, tick 1544).
  const lateBy = (move) => (move ? meleeArrival(move, nearest, depth, profile, xComing) : null);
  const arrival = (move) => { const at = lateBy(move); return at == null ? null : at - ANSWER_TICKS + answerTicks; };
  const inTime = (move) => { const at = arrival(move); return at == null || at <= windowLeft; };
  // Only while the enemy's state has a known end. Reeling covers a hit
  // (state 11), the dance of pain (16) and falling (12); a fall has no end in
  // the frame data and ends lying down, out of reach: Drex picked 63 rushes
  // at falling enemies and none landed (scratch/rush-idle.mjs). Caught,
  // frozen, drinking and burning stay, though their frames give no end either.
  const knownEnd = !REELING.has(enemyDoing) || Number.isFinite(windowLeft);
  const runWindow = hasTarget && RUN_IN_WINDOW.has(enemyDoing) && knownEnd;
  const walkIn = basic ? { ...basic, name: 'rush', reach: plainReach ?? meleeReach(profile) } : null;
  // The window and the time to hit, in numbers, for the rush and the run attack.
  const timing = (move, verb) => {
    const at = arrival(move);
    if (at == null) return '';
    // Not for a free enemy: `windowLeft` is any frame's time to its end, so a walking or standing enemy read "can't
    // act for 26 more ticks" (2026-11-12, the user's note in 2026-11-12T12-24-49). A lying, reeling or committed one keeps it.
    return (!FREE_DOING.has(enemyDoing) && Number.isFinite(windowLeft) ? `The enemy can't act for ${windowLeft} more ticks. ` : '')
      + (exactTicks() ? `${keysIn(answerTicks, true)}; ${verb.toLowerCase()} in and hitting takes ${at - answerTicks} ticks after them.`
        : `${verb} in and hitting takes ${at} ticks, your answer included.`);
  };
  // In the dance of pain it says what the hit becomes (the super punch), and
  // whether it knocks the enemy down, as the melee moves do (`painText`).
  if (hasTarget && targetDown) {
    skip('rush_attack', 'targetDown', 'the enemy cannot be hit now');
  } else if (runWindow && inTime(walkIn) && pain) {
    options.rush_attack = `Walk in and hit it. ${painText(walkIn, exactTicks() ? arrival(walkIn) : lateBy(walkIn), pain, profile, answerTicks)}`;
  } else if (runWindow && inTime(walkIn)) {
    options.rush_attack = [enemyDoing === 'drinking' && drinkTaught()
      ? 'The enemy is drinking: it cannot move, block or hit back until it finishes, and it gains for as long as it is left. Run in and hit it; the first hit also stops the drink.'
      : enemyDoing === 'drinking'
      ? 'The enemy is drinking to heal: it cannot move, block or hit back until it finishes, and every moment it keeps drinking comes back to it as health. Run in and hit it; the first hit also stops the drink.'
      : enemyDoing === 'staggered'
      ? 'The enemy is reeling from a hit and cannot move, block or hit back for the moment. Close in and hit it before it recovers.'
      : `The enemy is ${enemyDoing} and cannot move or block for the moment. Close in and hit it before it recovers.`,
      timing(walkIn, 'Walking')].filter(Boolean).join(' ');
  } else if (hasTarget) {
    // What the labels said with the window filters off, now the only wording.
    options.rush_attack = runWindow
      ? `Walk in and hit it. The walk in takes ${arrival(walkIn)} ticks and the enemy is open for ${windowLeft} more, so it recovers before you arrive.`
      : `Walk in and hit it. The enemy is ${enemyDoing ?? 'free'}, not reeling, so it can move, block and hit back as you come.`;
  }

  // --- what it can do with its hands, and whether anything is in reach
  // Worked out before the ranged moves, which it can take off the list.
  // A dash attack at an enemy nearer than the dash carries goes past it.
  // A melee special is named like the ranged ones, so it is grouped with them
  // and fired by their executor. Named by its frame alone it had no executor
  // and was never offered: Davis's many_punch and singlong, 2026-09-24.
  const meleeName = (m) => (m.category === 'special' ? `special_${label(m)}` : label(m));
  // The gap and the depth gap once the answer takes effect, from how fast
  // each is closing now; a gap that is opening is taken as it stands.
  // Our own walk counts only in a run, which goes on into the next answer: a
  // walk stops when the answer changes, and counted it took Firen's ball off
  // the list while close_distance walked him toward John, so he chose it
  // again (note 2026-10-04T20-44-39, tick 2019: "closing distance is
  // hindering its work").
  const gapThen = nearest - Math.max(0, myDoing === 'running' ? xClosing : xComing) * answerTicks;
  const levelThen = aligned || (zClosing > 0 && depth - zClosing * answerTicks <= BOT.AIM_MAX_Z);
  // A long leap (Deep's D^J, Davis's jump hit) was kept off the menu from
  // 2026-10-19 to 11-04; it is offered again (the user: "i'd like it added"),
  // and the model alone times it at a jumping enemy (`leapText`).
  // Any other leap (Davis's rising uppercut, Woody's tiger dash) was offered
  // only with the enemy inside its reach from 2026-10-19 to 2026-11-04; it is
  // offered at any gap again, told "closing in first" when out of reach: the
  // user wants the model to choose.
  // A jump close by reads as `targetDown` (shots arrive after the landing); a
  // leap meets the jump in the air.
  const down = (m) => targetDown && !(m.leaps && enemyDoing === 'in_the_air');
  // With the filter off (MENU_FILTERS_OFF=targetDown), a hit that cannot land now stays on the menu and says so.
  const downNote = (miss) => (miss && !filterOn('targetDown') ? DOWN_TEXT[enemyDoing] ?? DOWN_TEXT.other : '');
  // Why a melee move is kept off the list, as [rule, because], or null.
  const meleeBar = (m) => (!affordable(m) ? ['mp', `costs ${m.mp} MP, ${mp} left`]
    : filterOn('targetDown') && down(m) ? ['targetDown', 'the enemy cannot be hit now']
    : !canDo(meleeName(m)) ? ['executor', 'no way to carry it out from here'] : null);
  const melee = profile.moves.filter((m) => m.kind === 'melee' && !m.needsWeapon
    // The dash attack is offered again (the user, 2026-11-18), diagonal from
    // off the line (actions.mjs `dashMeets`). It was taken off on 2026-09-29:
    // 1 of 14 dash jumps from inside its gaps hit (2026-09-28T22-28 to 23-08),
    // 8 never pressing Attack; the press has waited for the hit's gap since
    // 9caa33a, and dash attacks whose predicted gap was 30-90 hit 37 of 46
    // (scratch/dash-press-check.mjs).
    // The jump attack is not offered. Its Attack is pressed 7 ticks into the
    // jump and the hitting frames play out near the top of it: across the
    // recorded runs 3 of 63 presses in the air landed (5%), 0 of 19 at a
    // staggered enemy, and the fighter came down open (2026-09-28T21-03-09,
    // ticks 837-862: hit on landing, 178 to 124).
    && m.name !== 'jump_attack'
    && kept(meleeName(m), meleeBar(m)));
  // Specials were held back inside a plain attack's reach unless they hit as
  // soon (2026-09-30 to 2026-11-04): the user wants the model to choose.
  // The ordinary attack always belongs on the list. It costs nothing, it is the
  // archetype in one option, and the cap would otherwise spend all four slots on
  // heavier variants and drop the one move that is always available.
  // Compared by entry frame, not by identity: the profile comes back from JSON,
  // so `basicAttack` and its twin in `moves` are separate objects.
  const plain = melee.filter((m) => m.category !== 'special');
  const shortlist = [...dedupe(plain, MAX_MELEE),
    ...melee.filter((m) => m.category === 'special')];
  const basicMove = basic ? melee.find((m) => m.entry === basic.entry) : null;
  if (basicMove && !shortlist.some((m) => m.entry === basicMove.entry)) shortlist.push(basicMove);
  for (const m of plain) if (!shortlist.some((s) => meleeName(s) === meleeName(m))) skip(meleeName(m), 'cap', `another move of the same damage and MP tier is listed, or more than ${MAX_MELEE} plain melee moves`);

  // --- what the character can throw from where it stands
  const rangedName = (m) => (basic && m.entry === basic.entry ? 'shoot' : `special_${label(m)}`);
  // Nothing is fired at an enemy off the screen: the observer saw every such
  // shot as wasted, and the log agrees (arrows fired from 700 on landed 1 in 7).
  // A short-lived shot stays on the list for as long as it still does damage
  // at the enemy's distance, which its description states. Rules that kept a
  // shot off the list although it could fire (a fan only against a crowd, a
  // steering shot only off the enemy's line) were removed 2026-11-04: the user
  // wants these to be the model's choice.
  // A blast round the fighter, a held stream or a whirlwind in front of it
  // hits only up close, like a melee special: Firen's explosion reaches about 90.
  const upClose = (m) => m.form === 'burst' || m.form === 'stream' || m.form === 'whirlwind';
  // A projectile that dies at a set distance is offered only within
  // SHOT_REACH_SHARE of it: Henry fired 13 of his 20 arrows from 400 and more
  // in one game (2026-10-04T19-52-26). Never short of the fighter's own
  // firing stand-off, where it stops to shoot: Freeze's Down_punch (band 131)
  // was not offered at his 150. Removed and restored on 2026-11-04: the user
  // keeps it for now, so the model cannot fire from the tip of the range all
  // game while the enemy walks in, and means to remove it later.
  const bandOf = (m) => Math.round(Math.max(m.range * SHOT_REACH_SHARE, Math.min(standoff ?? 0, m.range)));
  const inBand = (m) => !m.falloff || upClose(m) || nearest <= bandOf(m);
  // Why a shot is kept off the list, as [rule, because], or null.
  // MENU_FILTERS_OFF=outOfRange offers a shot past its range, told "The enemy is out of its reach now, so you walk in
  // first" (`reachText`), as the student's branch always does (the user, 2026-11-06: "i'd like it removed").
  const rangedBar = (m) => (!affordable(m) ? ['mp', `costs ${m.mp} MP, ${mp} left`]
    : filterOn('targetDown') && targetDown ? ['targetDown', 'the enemy cannot be hit now']
    : hasTarget && !targetOnScreen ? ['offScreen', 'the enemy is off the screen']
    : filterOn('outOfRange') && hasTarget && !(damageAt(m, nearest) > 0) ? ['outOfRange', `the enemy is ${away} away, past its range`]
    : filterOn('inBand') && hasTarget && !inBand(m) ? ['inBand', `the enemy is ${away} away, offered within ${bandOf(m)}`]
    : !canDo(rangedName(m)) ? ['executor', 'no way to carry it out from here'] : null);
  const ranged = profile.moves.filter((m) => m.kind === 'ranged'
    && kept(rangedName(m), rangedBar(m)));
  // Specials are never collapsed: they are asked about as a group anyway
  // (src/state/nest.mjs), and every one a fighter has should be on offer.
  const rangedList = [...dedupe(ranged.filter((m) => m.category !== 'special'), MAX_RANGED),
    ...ranged.filter((m) => m.category === 'special')];
  for (const m of ranged) if (!rangedList.some((s) => rangedName(s) === rangedName(m))) skip(rangedName(m), 'cap', `another shot of the same damage and MP tier is listed, or more than ${MAX_RANGED} plain shots`);
  if (explain) explain.gates = { ...explain.gates, runWindow };
  // A free enemy inside its own reach, once the answer takes effect, whose
  // quickest hit lands before the shot does. Henry's shots since 10-01 at a
  // free enemy within 80 were hit within 15 ticks 67% of the time (238) and
  // hit it 6%; from 120-200, 8% and 32% (scratch/shot-close-outcome.mjs). The
  // reflex that jumped him out of these was removed 2026-10-10, and his HP
  // lost while shooting went from 104 to 173 per 1000 ticks.
  const outswung = (move) => hasTarget && FREE_TO_SWING.has(enemyDoing) && levelThen && !upClose(move)
    && enemyReach != null && enemySwingTicks != null && gapThen <= enemyReach + REACH_SLACK
    && (move.hitTicks ?? move.startupTicks ?? 0) > enemySwingTicks;
  // A shot reaches the enemy after the answer's wait, the time to leave the hand and the flight (a homing ball's measured
  // time). 75% of the 12,469 shot options that said "helpless" arrived after the enemy was free (the user, 2026-11-08: agreed).
  const shotInTime = (move) => {
    const flight = move.speed ? Math.ceil(nearest / move.speed) : move.flightTicks;
    return flight == null || !Number.isFinite(nearest) || answerTicks + fireTicks(move) + flight <= windowLeft;
  };
  for (const move of rangedList) {
    const isBasic = basic && move.entry === basic.entry;
    options[rangedName(move)] = [
      ...moveFacts(move, { distance: hasTarget ? nearest : null, depth, profile, peers: rangedList, mp, hp }),
      downNote(targetDown),
      frozenNote(move.onFrozen, enemyDoing),
      cost(move),
      isBasic ? "This is this fighter's ordinary attack, so it is always available." : '',
      window && shotInTime(move) ? 'The enemy is helpless right now, so this cannot be answered or blocked.' : '',
      outswung(move)
        ? `The enemy is free and inside its own punching reach: ${exactTicks() ? `its quickest hit lands ${enemySwingTicks} ticks after it starts one, this shot ${move.hitTicks ?? move.startupTicks} ticks after your keys` : `its quickest hit lands in about ${enemySwingTicks} ticks, this shot in ${move.hitTicks ?? move.startupTicks}`}, so it hits you first. Shots fired this close at a free enemy were hit first about two times in three and almost never landed; get out of its reach or block first.`
        : '',
    ].filter(Boolean).join(' ');
  }

  for (const move of shortlist) {
    const inReach = aligned && nearest <= reachGap(move);
    // Inside the plain attack's reach a run or dash attack is keyed as the
    // plain Attack from where the fighter stands (actions.mjs), so it is
    // told that way; an archer's plain Attack is the shot and costs its MP.
    const plainHere = (move.name === 'run_attack' || move.name === 'dash_attack')
      && aligned && nearest <= meleeReach(profile) + REACH_SLACK;
    const shotHere = plainHere && basic?.kind === 'ranged';
    // With a weapon in hand the plain Attack swings it; told as a punch, the
    // ice sword read as "chip, only staggers" and was made, then barely used.
    const swung = move.name === 'punch' && held ? swing(held.id) : null;
    options[meleeName(move)] = [
      ...(swung ? [`Swing your ${plainName(held.name)} from where you stand: ${swung.damage}`
        + `${swung.freezes ? ', each hit freezes the enemy solid for a moment' : ''}.`] : moveFacts(move, { profile, mp, hp })),
      swung?.freezes ? frozenNote('plain', enemyDoing) : '',
      plainHere ? `In reach: no run, your plain attack from where you stand${shotHere ? ' (your shot, which costs its MP)' : ''}.`
        : inReach ? 'The enemy is already inside its reach.'
        : misaligned && move.name === 'dash_attack' ? dashDepthText(profile, move, depth)
        : misaligned ? 'You are not level with the enemy, so this needs you to line up first.'
        : 'The enemy is out of its reach, so this means closing in first.',
      // Only when the hit lands before the window ends, as rush_attack: told
      // "helpless" about Dennis between balls 260 away, Jev ran in and met the
      // next ball (note 2026-10-05T20-33-47, tick 1279).
      window && inTime(move) ? 'The enemy is helpless right now, so this cannot be answered or blocked.' : '',
      leapText(move, enemyDoing, enemyAirTicks, enemyLandTicks, answerTicks),
      move.name === 'run_attack' && !plainHere ? timing(move, 'Running') : '',
      // Outside a window the run attack says so, as the rush does.
      move.name === 'run_attack' && !plainHere && hasTarget && !targetDown && !(runWindow && inTime(move))
        ? (runWindow ? `The run takes ${arrival(move)} ticks and the enemy is open for ${windowLeft} more, so it recovers before you arrive.`
          : `The enemy is ${enemyDoing ?? 'free'}, not reeling, so it can move, block and hit back as you come.`) : '',
      hasTarget && !targetDown ? painText(move, exactTicks() ? arrival(move) : lateBy(move), pain, profile, answerTicks) : '',
      downNote(down(move)),
      shotHere ? '' : cost(move),
      // An archer's attack button fires an arrow that costs MP even point
      // blank, so without saying so the free melee moves read as the weaker
      // choice: offered about 110 times in one run, chosen never, while the
      // observer watched Henry spend 150 MP on blastpush at 70 away.
      !move.mp && basic?.kind === 'ranged' && !shotHere
        ? `Your ordinary attack and your specials spend MP even point blank, so this is the hit to use up close${mp < 150 ? ', especially now that MP is short' : ''}, and it saves MP for the specials.`
        : '',
    ].filter(Boolean).join(' ');
  }

  // --- specials that do something other than hit: heal, teleport, clone...
  // Each is offered while it has something to act on; one that needs an ally
  // waits for one.
  for (const move of profile.moves.filter((m) => m.kind === 'utility')) {
    if (!affordable(move)) { skip(`special_${label(move)}`, 'mp', `costs ${move.mp} MP, ${mp} left`); continue; }
    const needs = {
      heal_self: hp < hpMax,
      heal_ally: allies > 0,
      teleport_to_ally: allies > 0,
      teleport_to_enemy: hasTarget && !targetDown,
      lift: hasTarget && !targetDown,
      grab: hasTarget && !targetDown,
      // px.js refuses Louis's armour coming off at 150 HP or more, and
      // Rudolf's standing D J A does nothing before a transforming catch.
      // With the filter off (hpBelow) the armour stays on the menu at any HP and its text says the limit, for the
      // HP pairs of run F's labels (taught-ledger.md, "Louis's armour from HP").
      transform: move.becomes === 'last_caught' ? !!lastForm
        : !move.hpBelow || (hp != null && hp < move.hpBelow) || !filterOn('hpBelow'),
      // A weapon conjured into hands already holding one is wasted MP
      // (note 2026-10-04T21-37-59, tick 1883: a second ice sword).
      weapon: !held,
    }[move.effect] ?? true;
    const name = `special_${label(move)}`;
    if (!needs) { skip(name, 'needs', `nothing for its ${move.effect} to act on`); continue; }
    // A transform is offered only when its combo starts on this frame, as the
    // executor requires before pressing. Picked while held in a hit, in the
    // air or mid-punch, it was replaced by the next answer before the fighter
    // could act, 3 times in 3 games (2026-10-30, Louis v Davis, John, Deep).
    if (move.effect === 'transform' && myFrame != null && !takesCombo(framesFor(myId), myFrame, move.input)) {
      skip(name, 'cannotStart', `its ${move.input} does not start from frame ${myFrame}`); continue;
    }
    if (!canDo(name)) { skip(name, 'executor', 'no way to carry it out from here'); continue; }
    const inReach = aligned && nearest <= (move.reach ?? 0) + REACH_SLACK;
    options[name] = [
      UTILITY_TEXT[move.effect]?.(move, { profile, sameFacing, lastForm }) ?? UTILITY_TEXT.unknown(move),
      move.effect === 'teleport_to_enemy' ? teleportUse(move, { profile, nearest, mp, enemyDoing }) : '',
      move.effect === 'grab' ? (inReach ? 'The enemy is already inside its reach.' : 'The enemy is out of its reach, so this means closing in first.') : '',
      cost(move),
    ].filter(Boolean).join(' ');
  }
  // px.js turns a transformed Rudolf back on D J A, on the ground with HP
  // left (frame 245, `Mu` back to -1), at no MP.
  if (turnedFrom) {
    if (canDo('turn_back')) {
      options.turn_back = `Turn back into ${turnedFrom.name} and fight with its own moves again; it works only on the ground. Costs no MP.`
        + formText(turnedFrom, profile, { lead: `As ${turnedFrom.name}` });
    } else skip('turn_back', 'executor', 'no way to carry it out from here');
  }

  // --- the things that are always available
  // Movement is a gear as well as a direction. The game reads a run only from a
  // double-tap, so running is a separate choice: it covers ground about twice as
  // fast, but commits to the direction, where walking can be revised every tick.
  // Offered once the distance is long enough that walking would be slow, and
  // out to a run when there is ground to cover to break off.
  // `keepOut`: a fighter that can shoot, against an enemy that is not reeling,
  // dizzy, falling or helpless, is not offered the run in (the user's note,
  // 2026-10-02T18-01-00 tick 1534: "closing up into the enemy should be when
  // dazed or dance of pain"; Dennis ran in at a standing Deep from 177 and lost
  // 87 hp without attacking). The rush and the melee moves out of reach stay
  // while that is judged ("cut off run-ins, the rest stays for assessment").
  if (hasTarget && !(keepOut && filterOn('keepOut'))) {
    options.run_in = 'Run at the enemy — double-tap toward it. It closes ground about twice as fast as walking, but the direction is committed for the burst.';
  } else if (hasTarget) {
    skip('run_in', 'keepOut', `a shot is affordable (${mp} MP) and the enemy is not reeling`);
  }
  // Against an enemy knocked down the way out is a jump back, not a run: the
  // user found it the better-looking and more efficient move (2026-10-02), and
  // it lands facing the enemy as it gets up. Below, with the other jump back.
  // Only from close by: from further off (an average 150) the next attack
  // came a median 55-62 ticks later and none was hit within 20 ticks
  // (2026-10-02T21-03 to 21-24, scratch/jump-back-scenarios.mjs).
  // How far a jump back carries, from the fighter's own jump: in the air
  // 2 x jump_height / gravity ticks at jump_distance a tick. It needs that much
  // ground behind: offered with 101 behind and a carry of about 190, Rudolf
  // landed against the wall at x 0 and was cornered there until he died
  // (2026-10-30T22-20-00, tick 599).
  const header = headerFor(profile.name);
  const carry = Math.round((header.jump_distance * 2 * Math.abs(header.jump_height)) / GRAVITY / 10) * 10;
  const downJump = hasTarget && enemyDoing === 'knocked_down' && !CANNOT_EVADE.has(myDoing)
    && nearest <= JUMP_BACK_X && roomBehind >= carry;
  if (hasTarget && roomBehind >= RUN_OUT_ROOM && !(downJump && filterOn('downJump'))) {
    options.run_out = 'Run away from the enemy — double-tap away from it. It breaks off quickly to reset the distance, where walking away is slow.';
  } else if (hasTarget) {
    skip('run_out', ...(roomBehind < RUN_OUT_ROOM ? ['room', `${Math.round(roomBehind)} of ground behind, needs ${RUN_OUT_ROOM}`]
      : ['downJump', 'the enemy is down close by: the jump back is offered instead']));
  }

  // Inside the gap where it stops (stand-off or past the enemy's reach), it
  // only stands still or steps in depth, so it is listed plainly and last.
  // Its share of answers went from 12-23% (09-27 to 10-02) to 30-35% once it
  // stopped outside the enemy's reach; Firen picked it in 30 of 59 asks
  // against John and never punched (run5, 2026-10-04T20-2x).
  const closeIdle = hasTarget && targetOnScreen && atCloseStop;
  options.close_distance = hasTarget && !targetOnScreen
    ? 'The enemy is off the screen, out of reach of anything you can fire. Walk toward it until it is back on screen, then shoot from there.'
    : closeIdle
    ? (behind
      ? 'Turn to face the enemy. You are already as close as this goes, so it does not bring you closer.'
      : 'You are already as close as this goes: it does not bring you closer, an attack does more.')
    : behind
    ? (standoff
      ? 'Turn around, close on the enemy and stop at your firing range — near enough to shoot, too far to be punched.'
      : 'Turn around and move toward the enemy to get into range.')
    : (standoff
      ? 'Close on the enemy, but stop at your firing range. Once the shot reaches, hold and fire rather than walking in.'
      : 'Move toward the enemy to get into range.');
  // Run F's two walks (v7; the user, 2026-11-07: "exactly i want this detailed as much as possible"; 2026-11-08:
  // "agreed"). Where the walk would stop by itself just outside the enemy's reach (no MP for a shot, the enemy free),
  // the menu has two, each saying where it ends: there, or in to your own punch's reach. Walks to that stop lost 22.3
  // HP in the next 30 ticks against 7.1-10.0 at the other stops (2026-11-05, closing-distance-redesign.md). A walk
  // whose stop you are already at or inside is left off.
  if (twoWalks() && hasTarget && targetOnScreen && reachStop != null && plainReach != null && xGap != null && xGap > plainReach) {
    const ours = Math.round(plainReach), stop = Math.round(reachStop), walk = behind ? 'Turn around and walk' : 'Walk';
    if (xGap > reachStop) {
      options.close_distance = `${walk} toward the enemy and stop ${stop} away, just outside its punch reach (${enemyReach}). `
        + `Your own punch reaches ${ours}, so from there ${ours >= stop ? 'yours reaches it and its does not' : 'neither of you can hit with a punch'}.`;
    } else {
      delete options.close_distance;
      skip('close_distance', 'atStop', `already at its stop, ${stop} from the enemy`);
    }
    options.close_in = `${walk} toward the enemy until your punch reaches it, ${ours} away. `
      + `Its punch reaches ${enemyReach}, so there ${enemyReach >= ours ? 'it can hit you too' : 'it falls short of you'}.`;
  }
  // Blocking is only offered while a swing is live or a weapon is inbound. A
  // guard held against an idle enemy wears down for nothing (73 defend ticks
  // with the enemy more than 120 away in one run), and offered whenever the
  // enemy stood close, Henry blocked in melee range with a free melee attack
  // on the list, which the observer marked. A swing that does start is the
  // reflex's to block.
  // The two defences are described against each other, because each is right
  // where the other is wrong: the block is instant but finite and leaves you
  // where you stand, the roll takes a moment to start but nothing gets through
  // it and it ends out of reach.
  // With the filter off (noThreat), it is offered with nothing coming and says so.
  if (threatened || weaponInbound || !filterOn('noThreat')) {
    options.defend = (threatened || weaponInbound
      ? 'Block what is coming. It goes up at once, so it is the answer to something about to land, and it stops'
      : 'Block. Nothing is coming at you right now. A block goes up at once and stops')
      + ' thrown stars, arrows and most swings from the front; it drops by itself once nothing is coming. But you stay where you are, heavy hits that knock you down go through it, and it breaks after several blocked hits in a row.'
      + (guardWorn ? ' Your guard is worn from the hits just taken: the next blocked hit breaks it, and the one after that lands in full while you stagger.' : '');
  } else {
    skip('defend', 'noThreat', 'no swing is live and no weapon is coming (`threatened` looks 12 ticks ahead)');
  }
  // A roll has no hurt box for its whole length, so it is the one answer that
  // takes no damage at all. It is reached from a run, which is why it cannot
  // answer a weapon that is about to land.
  // The roll carries about 200, so against the edge of the stage it ends in
  // the corner rather than out of reach (seen by the observer on both sides).
  // Not from an enemy on the floor or in the air with nothing coming: that is
  // a window to hit it (observer: "two unnecessary rolls", one of them from a
  // knocked-down Freeze 7 away, 2026-09-25T11-59-36).
  // Also offered on proximity alone (within 220). Gating it on a threat
  // (5eb2102, 2026-09-28) took it from 82% of asks inside reach to 11%, and
  // the picks went to ranged specials fired point blank: blastpush from 7% to
  // 12% of those asks (scratch/close-ask-options.mjs), so it was put back.
  // Kept while we are staggered, blocking or down, where it cannot start: taken
  // away there (--roll-gate), 0 of 4 games won against 2 of 4 with it
  // (2026-10-01T23-54 to 10-02T00-09, evade-ab.sh).
  // v7 (run F): facts only for the two ways out. The enemy's punch reach and quickest hit are said while we are inside
  // that reach. A jump back leaves the ground 5 ticks after the jump key in 22 of 29 recorded jumps (76%) and 6 in 6
  // (21%) (scratch/jump-takeoff.mjs, 2026-11-08): the two take-off frames, each held its wait plus one tick, then the
  // tick the air frame starts.
  const inItsReach = enemyReach != null && nearest <= enemyReach + REACH_SLACK;
  const swingNote = inItsReach && enemySwingTicks != null ? `, and its quickest hit lands ${enemySwingTicks} ticks after it starts one` : '';
  const keysWait = `${answerTicks} tick${answerTicks === 1 ? '' : 's'}`;
  const takeoff = ((f) => (f?.[210] && f?.[211] ? f[210].wait + f[211].wait + 3 : 5))(framesFor(myId));
  const jumpBackFacts = () => (inItsReach || (enemyReach == null && nearest <= JUMP_BACK_X)
    ? `Jump back out of the enemy's reach${enemyReach != null ? ` (${enemyReach})` : ''}: you land about ${carry} away, facing it${profile.hasRanged ? ', where your shot reaches it and its punches do not' : ''}. `
      + `You leave the ground ${takeoff} ticks after your keys, which go in ${keysWait} from now; a punch or kick that starts after that misses${swingNote}.`
    : `Jump back: you land about ${carry} further away, facing it. The enemy is ${away} away, `
      + `${enemyReach != null ? `outside its punch reach (${enemyReach})` : 'already past punching range'}.`);
  if (hasTarget && roomBehind >= ROLL_ROOM
      && !(filterOn('targetDown') && targetDown && !threatened && !weaponInbound)) {
    // ROLL_START_TICKS (9) in actions.mjs, which imports this file.
    options.roll_away = evadeFacts() ? [
      'Roll away from the enemy: a run, then a tumble along the ground. Nothing can hit you during the tumble and nothing breaks it, and you end about 200 further away, out of its reach.',
      `The tumble starts 9 ticks after your keys, which go in ${keysWait} from now; until then you can be hit${swingNote}.`,
      'You cannot attack or block until it finishes.',
    ].join(' ') : [
      'Roll away from the enemy: a short run, then a tumble along the ground. Nothing can hit you during the tumble and nothing breaks it, and you end about 200 further away, out of its reach.',
      // ROLL_START_TICKS in actions.mjs, which imports this file.
      'It takes 9 ticks to start, so it is for an enemy that is close or pressing you, not for a weapon about to land.',
      // Inside 90, 20% of 387 rolls since 09-24 were hit before the tumble
      // began (9% at 91-160), about 8 hp a try. Still the cheaper way out:
      // over the next 1.5 s a roll lost 16.5 hp there, a block 27, a wait 24.
      // Said without the second sentence, replayed on 146 old decisions,
      // rolls fell from 31% to 9% and blocks doubled; with it, 26%.
      nearest <= 90 ? 'The enemy is inside punching range. About one roll in five is caught before the tumble starts, since its punch is quicker than the run-up, but rolling here still costs less than blocking or waiting.' : '',
      'You cannot attack or block until it finishes.',
    ].filter(Boolean).join(' ');
  } else if (hasTarget) {
    skip('roll_away', ...(roomBehind < ROLL_ROOM ? ['room', `${Math.round(roomBehind)} of ground behind, needs ${ROLL_ROOM}`]
      : ['targetDown', 'the enemy is down or in the air with nothing coming: a window to hit it']));
  }
  // A jump back against a swing up close. It is offered off the enemy's line and with a weapon in the air too, for the
  // model to judge; a regression in games would bring those limits back (the user, 2026-11-08).
  if (downJump) {
    options.jump_back = [
      `The enemy is down. Jump back out of its reach before it gets up: you land about ${carry} away, facing it${profile.hasRanged ? ', where your shot reaches it and its punches do not' : ''}.`,
      'It covers the ground quicker than walking and, unlike a run, you land turned toward it and ready.',
    ].join(' ');
  } else if (hasTarget && !(targetDown && filterOn('targetDown'))
      && !CANNOT_EVADE.has(myDoing) && (nearest <= JUMP_BACK_X || !filterOn('far'))
      && roomBehind >= carry) {
    // Benefit first, one caveat. Replayed on 40 recorded asks with the enemy
    // in punching range, the older text (direction, timing, three caveats)
    // was picked at 2, this one at 11 (scratch/jump-back-text-replay.mjs,
    // 2026-10-02); in two games the older one was picked at 0 of 18 asks.
    // Past JUMP_BACK_X only with the filter off (far): the enemy is already out of punching range.
    options.jump_back = evadeFacts() ? jumpBackFacts() : nearest > JUMP_BACK_X
      ? `Jump back: you land about ${carry} further away, facing it. The enemy is ${away} away, already past punching range.`
      : [
      `Jump back out of the enemy's reach: you land about ${carry} away, facing it${profile.hasRanged ? ', where your shot reaches it and its punches do not' : ''}.`,
      'A punch or kick that starts after you leave the ground, about 6 ticks from now, misses.',
      'It starts sooner than a roll and is the quickest way out of punching range.',
    ].join(' ');
  } else if (hasTarget) {
    skip('jump_back', ...(targetDown && filterOn('targetDown') ? ['targetDown', 'the enemy cannot be hit now and is not knocked down close by']
      : CANNOT_EVADE.has(myDoing) ? ['cannotEvade', `we are ${myDoing}`]
      : nearest > JUMP_BACK_X && filterOn('far') ? ['far', `the enemy is ${away} away, past ${JUMP_BACK_X}`]
      : ['room', `${Math.round(roomBehind)} of ground behind, needs the jump's ${carry}`]));
  }
  options.wait = 'Hold position and do nothing this instant.';

  // With an attack on the list and the enemy outside its own reach, the ways
  // out are not offered: what it can do from there is fight back (notes
  // 2026-10-04T19-28-03, ticks 918 and 1421: "he still evades more than he
  // attacks", "evading a projectile so that when he gets up he is faced with
  // the enemy's second one"; Firen's away share 37% that game). The jump back
  // from an enemy on the floor is a move into firing range, so it stays.
  const attacking = Object.keys(options).some((k) => k === 'shoot' || k === 'rush_attack'
    || (k.startsWith('special_') && !profile.moves.some((m) => m.kind === 'utility' && `special_${label(m)}` === k))
    || shortlist.some((m) => meleeName(m) === k));
  if (filterOn('fightBack') && hasTarget && attacking && enemyReach != null && nearest > enemyReach + REACH_SLACK) {
    for (const out of ['roll_away', ...(downJump ? [] : ['jump_back'])]) {
      if (out in options) skip(out, 'fightBack', `an attack is listed and the enemy is ${away} away, outside its own reach ${enemyReach}`);
      delete options[out];
    }
  }

  // An enemy drinking is the one window that pays twice: it cannot answer, and
  // every tick left alone is health back (Rudolf drank from 386 to 500 in one
  // run while Henry waited and shot from 350). With nothing coming at us, the
  // passive answers are closed so the choice is only how to hit it.
  // Gone from v7: the user, 2026-11-08: "i don't want the filter", "i want the model to act aggresively towards an
  // eenmy that's drinking".
  if (filterOn('drinking') && !drinkTaught() && enemyDoing === 'drinking' && !threatened && !weaponInbound) {
    for (const passive of ['wait', 'defend', 'roll_away', 'jump_back']) {
      if (passive in options) skip(passive, 'drinking', 'the enemy is drinking and nothing is coming');
      delete options[passive];
    }
  }

  if (closeIdle && options.close_distance) {
    const text = options.close_distance;
    delete options.close_distance;
    options.close_distance = text;
  }

  // A Defend combo is offered while blocking or with the guard broken only
  // when this frame, or the one it plays into, takes it (as the transform
  // above): Woody's teleport was picked while he blocked (frame 110) and with
  // his guard broken (112-114), where it cannot start, and sat unplayed until
  // the next answer (2026-11-07T12-41-42, ticks 1889 and 1906). Standing or
  // walking, the executor lets go and presses on a frame that takes it.
  if (myFrame != null && (myDoing === 'blocking' || myDoing === 'broken_guard')) {
    for (const m of profile.moves) {
      const name = m.kind === 'ranged' ? rangedName(m) : m.kind === 'melee' ? meleeName(m) : `special_${label(m)}`;
      if (!(name in options) || !/^([UDF][aj]|ja)$/.test(m.input ?? '') || takesCombo(framesFor(myId), myFrame, m.input)) continue;
      delete options[name];
      skip(name, 'cannotStart', `its ${m.input} does not start from frame ${myFrame}`);
    }
  }

  if (v2) {
    const done = new Set();
    for (const m of profile.moves) {
      const name = m.kind === 'ranged' ? rangedName(m) : m.kind === 'melee' ? meleeName(m) : `special_${label(m)}`;
      if (done.has(name) || !(name in options)) continue;
      done.add(name);
      const line = mpLine(m, { mp, hp, enemyHp });
      if (line) options[name] = `${line} ${options[name]}`;
    }
  }

  return options;
}

/**
 * v2's price line, at the start of the option (`prompt.mjs`): the cost and
 * the bar side by side, and when the bar is short, what picking it now does.
 * The executor does not press a special the bar cannot pay for (actions.mjs:
 * the game reads its last key as a plain move), so the fighter stands until
 * the MP is there or the next answer replaces it. No count of uses: told "you
 * can afford it 4 times", Woody teleported up to 5 times in a row
 * (2026-10-28T19-35-56).
 */
export function mpLine(move, { mp, hp = null, enemyHp = null }) {
  const parts = [];
  if (move.mp) {
    parts.push(`MP cost ${move.mp}. MP you have ${mp}.`);
    if (move.allowedWhenShort) parts.push('It still works when MP runs out.');
    else if (move.mp > mp) {
      const ticks = Math.ceil(((move.mp - mp) * 30) / mpRegenPerSecond(hp ?? 500));
      parts.push(`You are ${move.mp - mp} short, and a special does not start without its MP: picked now, nothing comes out until your MP reaches ${move.mp}, in ${exactTicks() ? '' : 'about '}${ticks} ticks.`);
    }
  }
  // The enemy's HP beside ours: the CPU fires Firen's explosion, the one move
  // of the ten that costs HP, only while it has more HP than its target (the
  // user wants the model told, 2026-11-04).
  if (move.hpCost) parts.push(`HP cost ${move.hpCost}. HP you have ${hp}${enemyHp != null ? `; the enemy has ${enemyHp}` : ''}.`);
  return parts.join(' ');
}

/** How a ball ranks when two meet (`clashOf` in profile.mjs): the higher wipes out the lower, equals cancel; 0 is no ball. */
const clashRank = (move) => (move.clash === 'all' ? 3 : move.clash === 'shots' ? 2 : !move.form && firesBall(move) ? 1 : 0);
const flyingRank = (item) => ({ 3005: 3, 3006: 2, 3000: 1 })[framesFor(item?.id)?.[item.frame]?.state] ?? 0;
/**
 * The balls Freeze's ice ball (209) takes over instead of cancelling (px.js: a
 * 209 meeting one of these sets its owner and data to its own and sends it back
 * from frame 40, rebounding): John's (200), Deep's (203), Dennis's (205) and
 * his chase ball (215), Woody's (206), Davis's (207), Jack's (216). Firen's
 * ball (210) is not among them and cancels as any two balls do.
 */
const ICE_TAKES = new Set([200, 203, 205, 206, 207, 215, 216]);

/**
 * v2's facts about what is already on the stage, written into the options they
 * bear on (`prompt.mjs`), from the same arena the state is read from. A ball
 * option says what it does to the nearest enemy ball coming at you on your
 * line from the enemy's side, and when it would land first; a ball option and
 * the moves toward the enemy say what a force field standing on your line
 * between you and the enemy does to them. In v1 the model had these only as
 * `danger` rows at the top, and picked a walk or run into a standing field in
 * 34 of 100 recorded asks (scratch/v2/ab.mjs, elephant 9b, 2026-11-01).
 */
export function inlineDanger(options, { profile, arena }) {
  const near = arena.threats?.[0];
  if (!near) return options;
  const side = Math.sign(near.dx);
  const ball = (arena.flying ?? []).find((i) => i.energy && flyingRank(i) && i.aligned && Math.sign(i.dx) === side);
  const field = (arena.walls ?? []).find((w) => w.field && Math.abs(w.dz ?? 0) <= (w.zHalf ?? BOT.AIM_MAX_Z)
    && Math.sign(w.dx) === side && w.gap < near.gap);
  const basic = profile.basicAttack;
  const nameOf = (m) => (m.kind === 'ranged' && basic && m.entry === basic.entry ? 'shoot'
    : m.category === 'special' || m.kind !== 'melee' ? `special_${label(m)}` : label(m));
  const add = (name, text) => { if (name in options && text) options[name] = `${options[name]} ${text}`; };
  const fieldAt = field && `A force field stands on your line between you and the enemy, ${Math.round(field.gap)} away:`;
  const ballWord = ball && ({ 3: 'ball-breaker', 2: 'piercing ball', 1: 'normal ball' })[flyingRank(ball)];
  // v7: walked through the ball's own frames to the near side of our body; before, its distance over its measured pace.
  const paced = ball && ball.pace > 0 ? Math.max(1, Math.round(ball.range / ball.pace)) : null;
  const eta = ball && exactTicks() ? (ticksToMeet(ball, arena.me, Math.sign(arena.me.x - ball.x) || 1) ?? paced) : paced;
  const wait = arena.answerTicks ?? 0;
  for (const m of profile.moves) {
    const name = nameOf(m);
    const rank = clashRank(m);
    if (rank && ball) {
      const theirs = flyingRank(ball);
      // From now: the answer's own wait (`answerTicks`), the wait for the MP
      // when the bar is short (`mpLine`), then the move's start-up.
      const short = !m.allowedWhenShort && m.mp > (arena.me?.mp ?? 0)
        ? Math.ceil(((m.mp - arena.me.mp) * 30) / mpRegenPerSecond(arena.me.hp ?? 500)) : 0;
      const out = (arena.answerTicks ?? 0) + short + (m.startupTicks ?? 0);
      add(name, `The enemy's ${ballWord} coming at you on your line, ${Math.round(ball.range)} away,`
        + (eta != null && eta <= out ? (exactTicks()
          ? ` reaches you in ${eta} ticks; ${keysIn(wait)} and this comes out ${out - wait} ticks after them, so it hits you before this is out.`
          : ` reaches you in about ${eta} ticks, and this comes out in about ${out} from now, so it hits you before this is out.`)
          : m.spawns?.includes(209) && ICE_TAKES.has(ball.id) ? ' is turned to ice by this one and flies back at the enemy as your ball.'
          : rank > theirs ? ' is wiped out by this one, which flies on at the enemy.'
          : rank === theirs ? ' and this one wipe each other out.'
          : ' goes through this one and keeps coming at you.'));
    }
    if (rank && field) add(name, `${fieldAt} ${rank === 3 ? 'it stops this ball.' : 'it sends this ball back at you.'}`);
    if (field && !rank && m.kind === 'melee' && (m.leaps || (m.travel ?? 0) > 60)) {
      add(name, `${fieldAt} rushing through it costs you ${field.damage}${field.knocksDown ? ' and knocks you down' : ''}, and then it is gone.`);
    }
  }
  if (field) {
    const walk = `costs you ${field.damage}${field.knocksDown ? ' and knocks you down' : ''}, and then it is gone.`;
    add('close_distance', `${fieldAt} walking into it ${walk}`);
    add('close_in', `${fieldAt} walking into it ${walk}`);
    add('run_in', `${fieldAt} running into it ${walk}`);
  }
  return options;
}

/**
 * What a move is, the same sentences wherever it is offered: the main menu and
 * the strike from the block (`if_blocked` in policies.mjs) both read its reach
 * and damage by distance, what a hit does and what sets it apart from here;
 * the block question had its own one-liners (the user, 2026-10-17). `peers`
 * are the moves offered beside it: what a blocked one does to the guard is
 * told only when it differs between them. The cost is the caller's, which
 * the main menu says before the situation.
 */
/**
 * What the dash attack does about the depth between the lines, as the executor
 * runs it (actions.mjs `dashPlan`): from off the line the dash jumps
 * diagonally, dash_distancez a tick in depth, and the longest dash from its
 * band crosses `deepest`; deeper, the fighter walks part of it first.
 */
function dashDepthText(profile, move, depth) {
  const header = headerFor(profile.name);
  const band = dashBand(profile);
  if (!header?.dash_distancez || !band) return 'You are not level with the enemy, so this needs you to line up first.';
  const deepest = header.dash_distancez * Math.ceil((band.far - (move.reach ?? 0) - REACH_SLACK) / header.dash_distance);
  const off = Math.round(depth);
  return depth <= deepest
    ? `The enemy is ${off} off your line: the dash goes diagonally and crosses it on the way in.`
    : `The enemy is ${off} off your line, more than a dash crosses (about ${deepest}): you walk part of it first, then the dash goes diagonally.`;
}

export function moveFacts(move, { distance = null, depth = 0, profile, peers = [], mp = null, hp = null }) {
  // A utility move (Henry's flute, from the block) says what it does, as on the main menu.
  if (move.kind === 'utility') return [UTILITY_TEXT[move.effect]?.(move, { profile }) ?? UTILITY_TEXT.unknown(move)];
  const ranged = move.kind === 'ranged';
  const total = move.totalDamage ?? move.damage;
  return [
    ranged ? reachText(move, distance) : `${describeMelee(move)}.`,
    fireText(move),
    runText(move, profile, mp, hp),
    ranged && distance != null ? lineText(move, depth) : '',
    ranged ? volleyText(move) : '',
    // A move that weakens has its numbers in the bands above.
    // Numbers only: the words (chip to huge) added nothing (the user, 2026-11-04).
    ranged && move.falloff && !move.area ? `Damage is ${move.damage}${peakAt(move)}${volleyDamage(move)}.`
      : ranged ? `Damage is ${move.damage}${firstTicks(move)}${volleyDamage(move)}.`
      : move.shield ? `Damage is ${move.shield.damage} from the field.`
      // A special of several hits has its sum in `describeMelee`.
      : move.category === 'special' ? (move.hits > 1 ? '' : `Damage is ${total}.`)
      : move.damage ? `Damage is ${move.damage}.` : '',
    move.shield ? '' : effects(move),
    ballClassText(move),
    ranged && move.homes && move.knocksDown && !move.volley && profile.moves.some((m) => m.kind === 'ranged' && !m.homes && m.volley)
      ? 'It lands one hit per cast: the hit knocks the enemy down, so it cannot pile up hits the way a fast chaining shot does.'
      : '',
    new Set(peers.map(guardText)).size > 1 ? guardText(move) : '',
  ].filter(Boolean);
}

/**
 * A homing ball whose first frame hits harder: Dennis's chasing ball does 65 for its first 3 ticks out and 40 after
 * (ball 215, frame 0; lf2.fandom.com/wiki/Dennis, checked 2026-11-12, the user: "go for 1").
 */
function firstTicks(move) {
  if (!move.homes || !move.spawns?.length) return '';
  const f = framesFor(move.spawns[0])?.[0];
  const hit = Math.max(0, ...(f?.itr ?? []).map((i) => i.injury ?? 0));
  return hit > move.damage ? `, or ${hit} if it hits within its first ${f.wait + 1} ticks out` : '';
}

/**
 * How soon it hits, and for a shot how fast it flies, so the distance in the
 * state gives the wait. In the texts from 09-25 to 09-30 and dropped then while
 * reply time was tested; restored in ticks for the user's "i'd want it"
 * (2026-10-18).
 */
function fireText(move) {
  if (move.kind === 'utility') return '';
  return move.kind === 'ranged' && move.speed
    ? `It leaves ${fireTicks(move)} ticks after the keys and flies ${move.speed} a tick.`
    : `It hits ${fireTicks(move)} ticks after the keys.`;
}

/**
 * Its ball's class, in the words the enemy's move list uses (`enemykit.mjs`):
 * what it does to an enemy ball it meets (`clashOf` in profile.mjs) and to a
 * punch or kick. Frame 31 is a ball's rebound: most spawn a copy of
 * themselves facing back, and Deep's ball just vanishes.
 */
const CLASH_TEXT = {
  all: 'It is a ball-breaker: it wipes out any enemy ball it meets and carries on.',
  shots: 'It is a piercing ball: it goes through normal enemy balls, wiping them out, and no punch or kick sends it back; only a ball-breaker stops it.',
};
function ballClassText(move) {
  if (CLASH_TEXT[move.clash]) return CLASH_TEXT[move.clash];
  if (move.form || !firesBall(move)) return '';
  const returns = (move.spawns ?? []).some((id) => (framesFor(id)?.[31]?.opoint ?? []).some((o) => o.oid === id));
  return `It is a normal ball: an enemy normal ball and it wipe each other out, and an enemy punch or kick ${returns ? 'sends it back at you' : 'makes it vanish'}.`;
}

/**
 * How far a projectile carries, and what it would do from here. A move with no
 * range keeps its hit at any distance; one that weakens is described band by
 * band, which is what separates Henry's blastpush (80, but only up close) from
 * his super arrow (50 at any distance) once they are side by side.
 */
function reachText(move, distance) {
  const formText = FORM_TEXT[move.form]?.(move);
  if (formText) {
    const reach = move.form === 'charge' || distance === null ? ''
      : distance <= move.range ? 'The enemy is inside its reach now.'
      : 'The enemy is out of its reach now, so you walk in first.';
    return [formText, reach].filter(Boolean).join(' ');
  }
  // Adding "an enemy free and facing you blocks it" cut Dennis's chase ball
  // from about a quarter of its offers to one in twelve, and Freeze ended at
  // 164 and 487 against 171 and 186 without it.
  if (move.homes) return 'Attack from where you stand. It flies until it hits, steers itself to the enemy so it needs no lining up, and does the same damage at any distance.';
  if (!move.falloff) return 'Attack from where you stand. It flies until it hits and does the same damage at any distance.';
  const [first, ...rest] = move.falloff;
  const bands = [`${first.injury} within about ${first.to}`, ...rest.map((b) => `${b.injury} to about ${b.to}`)].join(', ');
  const now = distance === null ? null : damageAt(move, distance);
  // A move whose bands rise and then fall reads "changes" rather than "drops".
  const most = Math.max(...move.falloff.map((b) => b.injury));
  const drops = first.injury === most;
  return [
    `Attack from where you stand. Its damage ${drops ? 'drops' : 'changes'} with distance: ${bands}, and nothing past that.`,
    now === null ? ''
      : now === most ? (drops ? `The enemy is close enough to take the full ${now}.` : `The enemy is where it does the most, ${now}.`)
      : now > 0 ? `At the enemy's distance now it hits for ${now}.`
      : 'The enemy is beyond its reach now.',
  ].filter(Boolean).join(' ');
}

/**
 * "until your MP runs out", for a move held on a loop (`heldLoop` in profile.mjs). The fixed rate it gave ("about 100
 * MP every 30 ticks") left the length to be worked out, and the refill by HP was not in it; `runText` gives the length.
 */
const heldText = (move) => (move.held ? 'it keeps going until your MP runs out' : '');

/**
 * How long a move held on an MP loop runs with the MP and HP now, and how far it carries the fighter (the user,
 * 2026-11-12: a fact worked out from the MP and HP now, with no start-up, drain or refill figures). Walks the move's
 * frames from its entry: a frame that takes MP ends the move when the MP cannot pay it, and the MP refills each tick
 * by HP (`mpRegenPerSecond`, px.js). It came within about 4 ticks of 8 of 13 recorded fire runs that ran out of MP
 * (scratch/fire-run-ends.mjs); hits that freeze the run make it last a little longer.
 */
function runText(move, profile, mp, hp) {
  if (!move.held || mp == null || mp < (move.mp ?? 0)) return '';
  const id = index.find((r) => r.type === 0 && r.character?.toLowerCase() === profile?.name?.toLowerCase())?.id;
  const frames = id == null ? null : framesFor(id);
  if (!frames?.[move.entry]) return '';
  const refill = mpRegenPerSecond(hp ?? 500) / 30;
  let left = mp - (move.mp ?? 0), ticks = 0, across = 0;
  for (let n = move.entry; frames[n] && ticks < 900;) {
    const f = frames[n];
    if (n !== move.entry && f.mp < 0) {
      if (left < -f.mp) break;
      left += f.mp;
    }
    ticks += f.wait + 1;
    across += Math.abs(f.dvx ?? 0) * (f.wait + 1);
    left = Math.min(500, left + refill * (f.wait + 1));
    const next = Math.abs(f.next ?? 0);
    if (!next || next >= 999) break;
    n = next;
  }
  const far = Math.round(across / 10) * 10;
  return `With your MP now it runs about ${ticks} ticks${far >= 30 ? ` and takes you about ${far} across` : ''}.`;
}

/**
 * A ranged special that is not a shot flying at the enemy, by its `form`
 * (profile.mjs): the ground it covers is `area`. Firen's explosion read as
 * "flies until it hits and does the same damage at any distance".
 */
const FORM_TEXT = {
  burst: (move) => `Set off a blast around you: it hits anyone within about ${move.area.front} in front of you and ${move.area.back} behind, then dies out.`,
  stream: (move) => `Pour ${move.element === 'fire' ? 'fire' : 'a stream'} out in front of you, reaching about ${move.area.front}; ${heldText(move)}.`,
  charge: (move) => `Charge forward${move.element === 'fire' ? ' on fire' : ''}, hitting anything in your way and leaving ${move.element === 'fire' ? 'fire on the ground' : 'a hurting trail'} behind you; ${heldText(move)}.`,
  whirlwind: (move) => `Raise a whirlwind in front of you that drifts forward to about ${move.area?.front ?? move.range} before it dies out: it pulls in and lifts anyone it touches, then hits them.`,
};

/**
 * Time from a move's first key to its hit: a special's combo in one tick and
 * any follow-up PRESS_EVERY apart after it, then its wind-up.
 */
function fireTicks(move) {
  const presses = move.category === 'special' ? 1 + (move.followUp?.length ?? 0) : 1;
  // A jump attack first rises for JUMP_RISE_TICKS (the executor's 220 ms).
  const rise = move.input === 'j+a' ? JUMP_RISE_TICKS : 0;
  return rise + (presses - 1) * PRESS_EVERY + (move.hitTicks ?? move.startupTicks ?? 0);
}
const JUMP_RISE_TICKS = 7;

/**
 * Ticks from asking to the answer being carried out, when the loop has not
 * timed a reply yet (it passes `answerTicks` from the measured reply time):
 * Drex's median reply over the 825 asks from 2026-09-28T22 on was 327 ms
 * (p10 299, p90 385), at about 34 ms a tick. Elephant-9b's is about 260 ms,
 * 8 ticks (2026-10-22).
 */
const ANSWER_TICKS = 10;
/** Ticks of the one-frame double-tap before a run moves (`tapStep` in actions.mjs). */
const RUN_START_TICKS = 1;

/**
 * Ticks from now until a melee move hits, walked or run in from here: the
 * answer's delay, the approach at the fighter's own speed (its data-file
 * header), then the move's wind-up. The fighter walks both ways at once, so
 * the approach is the longer of the two: along to its reach, and in depth to
 * `BOT.AIM_MAX_Z`, where the executor presses. An enemy moving away
 * (`xComing` below 0) takes its speed off ours, taken as lasting the whole
 * approach; one we cannot gain on is never reached. Null without a speed to go on.
 */
function meleeArrival(move, nearest, depth, profile, xComing = 0) {
  const header = headerFor(profile.name);
  const runs = move.name === 'run_attack' || move.name === 'dash_attack';
  const speed = runs ? header?.running_speed : header?.walking_speed;
  const speedZ = runs ? header?.running_speedz : header?.walking_speedz;
  if (!speed || !Number.isFinite(nearest)) return null;
  const gap = Math.max(0, nearest - reachGap(move));
  const closing = speed - Math.max(0, -xComing);
  if (gap > 0 && closing <= 0) return Infinity;
  const gapZ = speedZ ? Math.max(0, depth - BOT.AIM_MAX_Z) : 0;
  const walk = Math.max(gap > 0 ? Math.ceil(gap / closing) : 0, speedZ ? Math.ceil(gapZ / speedZ) : 0);
  return ANSWER_TICKS + (gap > 0 && runs ? RUN_START_TICKS : 0) + walk + fireTicks(move);
}

/**
 * Whether a melee answer lands inside the enemy's dance of pain (`painWindow`
 * in arena.mjs), the one opening long enough to walk into: 28 ticks, against 7
 * for an ordinary stagger. A plain Attack on it becomes the fighter's super
 * punch where its data has one (70 for Dennis, 10 for Firen and Rudolf, none
 * for Julian and Knight). "Knocks it down" is said only when the hit's fall is
 * more than the ticks the dance will have run when it lands: Dennis's
 * many_foot (fall 1) and Firen's super punch (fall 1) never do.
 */
function painText(move, arrive, pain, profile, wait = 0) {
  if (arrive == null || !pain) return '';
  const superPunch = move.input === 'a' && move.name !== 'super_punch'
    && profile.moves.find((m) => m.name === 'super_punch' && m.input === 'a');
  const hit = superPunch || move;
  const lands = arrive > pain.left ? 'It recovers before this lands.'
    : `${exactTicks() ? `${keysIn(wait, true)} and this lands ${Math.round(arrive) - wait} ticks after them` : `This lands in ${Math.round(arrive)} ticks`}, before it recovers, `
      + `${hit.fall > pain.gone + arrive ? 'and knocks it down' : 'but does not knock it down'}.`;
  return `The enemy is in the dance of pain for ${Math.round(pain.left)} more ticks: it cannot act or block. ${lands}`
    + (superPunch ? ` On it, this becomes the super punch (damage ${superPunch.damage}).` : '');
}
/**
 * The walk into line a straight shot needs first: the executor steps in depth
 * until the enemy is within `BOT.AIM_MAX_Z`. No recorded text said so, and an
 * energy ball picked off the line went off within 45 ticks 13 times in 39
 * (Dennis, 2026-09-27 to 09-29). The seconds it takes, the time to fire and
 * the flight time were dropped on 2026-09-30 at the user's request; replayed
 * on 90 Henry asks they cut 170 input tokens and no reply time
 * (scratch/timing-text-latency-2026-09-30.log).
 */
function lineText(move, depth) {
  if (move.homes || !(depth > BOT.AIM_MAX_Z)) return '';
  return `The enemy is ${Math.round(depth)} off your line: you walk into line first, before it goes off.`;
}

/** px.js breaks a guard when a blocked hit takes its meter over this (GUARD_BREAK in reflex.mjs). */
const GUARD_BREAK = 30;
/** What px.js sets the guard meter to on a clean hit; it drops 1 a tick. */
const GUARD_AFTER_HIT = 45;

/**
 * What blocking it does to the enemy's guard, from the hit's bdefend. A shot
 * that lands leaves the meter at 45, so a volley whose next shot follows
 * within 15 + bdefend ticks breaks a guard raised against it.
 */
function guardText(move) {
  const b = move.bdefend ?? 0;
  if (move.breaksGuard || b <= 0) return '';
  // "breaks the guard" read oddly (the user, 2026-10-18).
  if (b > GUARD_BREAK) return 'If the enemy blocks it, the block breaks and the enemy staggers.';
  // Davis's many_punch: 16 a punch, the last 60 (`breaksBlockAt` in profile.mjs).
  if (move.breaksBlockAt) return `If the enemy blocks it, the block holds until its ${move.breaksBlockAt === move.hits ? 'last' : ['first', 'second', 'third', 'fourth'][move.breaksBlockAt - 1] ?? `${move.breaksBlockAt}th`} hit, which breaks it and staggers the enemy.`;
  const ticks = (move.volley?.shots ?? []).map((s) => s.tick);
  const gaps = ticks.slice(1).map((t, i) => t - ticks[i]).filter((g) => g > 0);
  if (gaps.length && GUARD_AFTER_HIT - Math.max(...gaps) + b > GUARD_BREAK) {
    return 'If the enemy blocks it, the block holds; once a shot lands, the next blocked one breaks the block.';
  }
  return 'If the enemy blocks it, the block holds.';
}

/**
 * What pressing Attack again while it fires adds, from the move's own frames
 * (see `volleyOf` in profile.mjs): Dennis's energy ball goes on to four balls
 * for 150 MP, Henry's five arrows and Rudolf's stars repeat for as long as MP
 * lasts. Told as a single 30 that only staggers, Dennis's energy ball was
 * picked 0 times in 506 offers next to his 65 chasing ball.
 */
/**
 * Whose damage the figure is. A volley that fans out (Henry's five arrows)
 * carries the whole first press's total, 125; one that does not carries one
 * shot's. The text said "per shot" for both.
 */
function volleyDamage(move) {
  const v = move.volley;
  if (!v) return '';
  const first = v.shots.filter((s) => s.mp === move.mp);
  const most = Math.max(...v.shots.map((s) => s.damage));
  if (!(move.damage > most && first.length > 1)) return ' per shot';
  const land = Math.round(move.damage / most);
  return land >= first.length ? `, with all ${first.length} shots of one press landing (${most} each)`
    : `, with ${land} of the ${first.length} shots of one press landing at most (${most} each)`;
}

/** Where a shot with distance bands does the most: " up close", or the band. */
function peakAt(move) {
  const f = move.falloff;
  if (!f?.length) return '';
  const most = Math.max(...f.map((b) => b.injury));
  const i = f.findIndex((b) => b.injury === most);
  return i === 0 ? ' up close' : ` from about ${f[i - 1].to} to ${f[i].to}`;
}

function volleyText(move) {
  const v = move.volley;
  if (!v) return '';
  const hits = [...new Set(v.shots.map((s) => s.damage))].sort((a, b) => a - b);
  const each = hits.length === 1 ? `${hits[0]}` : `${hits[0]}-${hits.at(-1)}`;
  // Davis's and Dennis's later shots drift off the line, one up and one down (frames 50 and 60 of their balls); told
  // as a reach only, as other shots' ranges are (the user, 2026-11-11: no more detail than similar attacks get).
  const drifting = v.shots.filter((s) => s.drift);
  const near = Math.min(...drifting.map((s) => s.range ?? Infinity));
  const within = Number.isFinite(near) ? `within about ${near}` : 'up close';
  if (v.loopShots) {
    const loopDrift = v.shots.slice(-v.loopShots).filter((s) => s.drift).length;
    return `Pressing Attack again while it fires repeats it for as long as the MP lasts: each round is ${v.loopShots === 1 ? 'one more shot' : `${v.loopShots} more shots`} of ${each} for ${v.loopMp} MP and takes ${v.loopTicks} ticks.`
      + (loopDrift && !move.drifts ? ` ${loopDrift === v.loopShots ? 'They' : `${loopDrift} of each round`} ${loopDrift === 1 ? 'hits' : 'hit'} only ${within}.` : '');
  }
  const first = v.shots.filter((s) => s.mp === move.mp).length;
  const span = v.shots.at(-1).tick - v.shots[0].tick;
  const total = v.shots.reduce((s, x) => s + x.damage, 0);
  const drift = drifting.length && !move.drifts
    ? ` The ${drifting.length === v.shots.length - 1 ? 'shots after the first' : `${drifting.length} later shots`} hit only ${within}.`
    : '';
  return `Pressing Attack again while it fires keeps it going: ${v.shots.length} shots of ${each} in all (${total}), over ${span} ticks, for ${v.shots.at(-1).mp} MP (${first === 1 ? 'the first shot' : `the first ${first}`} alone ${move.mp}).${drift}`;
}

/**
 * What a hit does besides its damage. Two moves with the same damage tier read
 * identically without this, and Henry's 200 MP super arrow looked like a plain
 * shot with a price tag, so Jev never chose it.
 */
// A move of several hits says how they add up: Dennis's many_foot read
// "knocks the enemy down in one hit" where its third does (`strikeOf`).
// Ice (px.js effects 3 and 30, kind 16) freezes the one it hits.
const effects = (move) => [
  move.hits > 1
    ? (move.knocksDown ? 'Its hits add up to knock the enemy down, which stops its attack and buys time.'
      : 'Its hits stagger a fresh enemy but do not add up to knock it down.')
    : move.knocksDown ? 'Knocks the enemy down in one hit, which stops its attack and buys time.'
    : move.element === 'ice' ? ''
    : 'Only staggers a fresh enemy; it goes down after a second quick hit.',
  move.element === 'ice'
    ? (move.knocksDown ? 'It also freezes the enemy solid.' : 'A hit freezes the enemy solid for a moment: it cannot move, block or attack.')
    : '',
  move.element === 'fire' ? 'A hit sets the enemy on fire.' : '',
  move.breaksGuard ? 'Goes through a block.' : '',
].filter(Boolean).join(' ');

/**
 * What a move costs, and nothing worked out from it: the MP in hand is in the
 * state, and the model does the rest (the user, 2026-10-29). Worked out against
 * the MP in hand ("Costs 50 of your 230 MP (you can afford it 4 times),
 * leaving 180: enough to use it again"), Woody teleported up to 5 times in a
 * row (2026-10-28T19-35-56).
 */
export function mpCost(move) {
  if (!move.mp) return move.hpCost ? `Costs no MP but ${move.hpCost} HP.` : 'Costs no MP.';
  const hpPart = move.hpCost ? ` and ${move.hpCost} HP` : '';
  return `Costs ${move.mp} MP${hpPart}${move.allowedWhenShort ? ', and still works when MP runs out' : ''}.`;
}

/** The data file Louis turns into when his armour comes off (px.js state 9995: LouisEX, id 50). */
const ARMOUR_OFF_INTO = 50;

/**
 * What a transform's form can do, against the form the fighter is now: its
 * speed, and each of its moves with its damage tier, knock-down, MP and
 * whether it breaks balls. The harness switches to its moves on the change
 * (loop.mjs).
 */
function formText(form, now, { lead = 'Without it', turned = false } = {}) {
  if (!form) return '';
  const a = headerFor(form.name), b = headerFor(now?.name);
  const faster = a && b && ['walking_speed', 'running_speed', 'dash_distance'].every((k) => Math.abs(a[k]) > Math.abs(b[k]));
  const seen = new Set();
  // `turned`: a form Rudolf turned into, whose D J A only turns him back.
  const moves = form.moves.filter((m) => !m.needsWeapon && !(turned && m.input === 'ja') && !seen.has(m.name) && seen.add(m.name)).map((m) => {
    const facts = [
      m.kind === 'ranged' ? 'a shot' : m.hits > 1 ? `${m.hits} hits` : '',
      m.hits > 1 && m.totalDamage ? `${m.totalDamage} in all`
        : m.damage ? `${m.damage}${m.kind === 'ranged' ? peakAt(m) || ' up close' : ''}` : '',
      m.knocksDown ? 'knocks down' : '',
      m.clash === 'all' ? 'breaks any enemy ball' : '',
      m.mp ? `${m.mp} MP` : m.category === 'special' ? 'no MP' : '',
    ].filter(Boolean);
    return `${m.name.replace(/_/g, ' ')} (${facts.join(', ')})`;
  });
  return `${faster ? ` ${lead} you walk, run and dash faster than now.` : ''} Your moves become: ${moves.join(', ')}.`;
}

/**
 * A long leap's timing against an enemy in a plain jump: how far into the
 * jump it is, when it lands, and when the leap hits. The bot's own leap,
 * removed 2026-11-07, keyed it so it struck as the enemy came down or in its
 * landing crouch: Deep's 6 hits of 8 reached frame 266 18-21 ticks into the
 * jump; of 45 leaps at a jumping enemy, 29 of 40 within 155 hit and all 5
 * past it missed (2026-10-04 to 10-17).
 */
function leapText(move, enemyDoing, airTicks, landTicks = null, wait = 0) {
  if (!move.leaps || (move.startupTicks ?? 0) < LONG_LEAP_TICKS || enemyDoing !== 'in_the_air' || airTicks == null) return '';
  if (exactTicks()) {
    return `The enemy is ${airTicks} ticks into a jump and lands in ${landTicks ?? Math.max(0, JUMP_AIR_TICKS - airTicks)}; `
      + `${keysIn(wait)} and this leap hits ${move.hitTicks ?? move.startupTicks} ticks after them.`;
  }
  return `The enemy is ${airTicks} ticks into a jump and lands in about ${Math.max(0, JUMP_AIR_TICKS - airTicks)}; this leap hits about ${move.hitTicks ?? move.startupTicks} ticks after the keys.`;
}

/** How far from the enemy a teleport lands, along its line (px.js Y3W6: x 120 behind the way the fighter faces, z + 1). */
const TELEPORT_GAP = 120;

/** What a special that deals no measured damage does, from `effectOf` in profile.mjs. */
/**
 * When the teleport is worth its MP, said only where it is: the user (2026-11-11), "he needs to pick the teleport
 * when his ability won't reach him", the drinking enemy a good case, and a plan for after it. So: his ball special
 * cannot hit from here (short of its MP, or the enemy past its reach on his line), and the enemy is over
 * TELEPORT_FAR away, or drinking over DRINK_NEAR away. Tested with Drex Max on 96 asks (data/teleport-ab2): the
 * teleport's share rose from 15-21% to 37-38% far away and from 4-16% to 14-32% at a drinker; within 150 of the
 * drinker the teacher stayed on its punch and rush either way, so that case is left out.
 */
const TELEPORT_FAR = 340;
const DRINK_NEAR = 150;
function teleportUse(move, { profile, nearest, mp, enemyDoing }) {
  if (!Number.isFinite(nearest)) return '';
  const drinking = enemyDoing === 'drinking';
  if (!(nearest > TELEPORT_FAR || (drinking && nearest > DRINK_NEAR))) return '';
  const balls = profile.moves.filter((m) => m.category === 'special' && m.kind === 'ranged' && !m.form && !m.homes);
  if (balls.some((m) => mp >= (m.mp ?? 0) && (m.range == null || nearest <= m.range))) return '';
  const ball = balls[0];
  const why = !ball ? '' : mp < (ball.mp ?? 0) ? `you have less than the ${ball.mp} MP your ball special needs`
    // Not "its shots drift off your line": that reads as the special being poor (the user, 2026-11-11).
    : `the enemy is past your ball special's reach`;
  const gone = move.goneTicks ?? move.startupTicks;
  const walk = headerFor(profile.name)?.walking_speed;
  const away = Math.round(nearest);
  const where = drinking
    ? ` The enemy is drinking and cannot hit back until it stops (drinks last about 30 to 80 ticks)${why ? `, and ${why}` : ''}.`
    : `${why ? ` ${why[0].toUpperCase()}${why.slice(1)}, so it cannot hit the enemy from here.` : ''} This takes you across the ${away} between you in ${gone} ticks${walk ? `; walking there takes about ${Math.round(away / walk)}` : ''}.`;
  // What reaches from where it lands, in words: no option key and no MP sum, which no other option text carries
  // (the user, 2026-11-11). A melee special whose measured reach is past TELEPORT_GAP (Woody's rushing kick, 214).
  const rush = profile.moves.some((m) => m.category === 'special' && m.kind === 'melee' && reachGap(m) >= TELEPORT_GAP);
  const plan = ` You land ${TELEPORT_GAP} from it: ${rush ? 'close enough to rush in and hit it, or ' : ''}a few steps from punching it.`;
  return `${where.trim()}${plan}`;
}

const UTILITY_TEXT = {
  heal_self: () => 'Heal yourself: you stand still while it plays and get health back.',
  heal_ally: () => 'Heal an ally: it sends healing to a fighter on your side.',
  // Where it lands is set when the fighter moves (px.js Y3W6): facing the way
  // it faced, so on the enemy's side behind its back if the enemy faces the
  // same way. 63 of 63 landings matched from 2026-10-20 to 10-28.
  teleport_to_enemy: (move, { sameFacing } = {}) => {
    const gone = move.goneTicks ?? move.startupTicks;
    const side = sameFacing == null ? ''
      : sameFacing ? ' The enemy faces the way you face now, so unless it turns you land behind its back.'
      : ' The enemy faces you now, so unless it turns you land in front of it.';
    return `Vanish for ${gone} ticks, then reappear ${TELEPORT_GAP} from the nearest enemy on its line, facing it.${side}`;
  },
  teleport_to_ally: () => 'Vanish and reappear next to an ally.',
  // `becomes` in profile.mjs. Told only "a different fighter with its own
  // moves", it was offered 28 times and weighted 0.05 (2026-10-30T22-17-41),
  // so the form it turns into is described from that form's own data.
  transform: (move, { profile, lastForm } = {}) => (move.becomes === 'armour_off'
    ? `Throw off your armour and fight on without it for the rest of the fight.${move.hpBelow ? ` It only works below ${move.hpBelow} HP.` : ''}`
      + formText(profileById(ARMOUR_OFF_INTO), profile)
    : move.becomes === 'last_caught' && lastForm
    ? `Turn into ${lastForm.name} again, the fighter you last turned into, and fight with its moves until you turn back.`
      + formText(lastForm, profile, { lead: `As ${lastForm.name}`, turned: true })
    : move.becomes === 'last_caught'
    ? 'Turn into the last fighter you turned into with a catch, and fight with its moves until you turn back. It does nothing before such a catch.'
    : 'Transform into another fighter for a while.'),
  // px.js keeps a fighter hidden for `next` - 1000 ticks (Rudolf's 1280).
  invisible: (move) => `Turn invisible for ${move.hiddenTicks ?? 0} ticks; your MP does not refill meanwhile.`,
  // px.js: each flute hit (itr kind 10, or 11 on one already lifted) throws
  // the fighter up into a fall and sets 20 to lose when it lands from one.
  // Its boxes stand round the caster (`lift` in profile.mjs): the widest
  // reaches furthest along the line, the narrowest furthest off it.
  lift: (move) => {
    const l = move.lift;
    if (!l?.boxes.length) return 'Lift the enemies near you into the air and keep them up while it plays: they cannot act until they come down, and the drop costs each one 20 HP.';
    const wide = l.boxes.reduce((a, b) => (b.front > a.front ? b : a));
    const deep = l.boxes.reduce((a, b) => (b.depth > a.depth ? b : a));
    return `Lift into the air every enemy within ${wide.front} in front of you or ${l.behind} behind, up to ${wide.depth} off your line`
      + `${deep.depth > wide.depth ? ` (${deep.depth} within ${deep.front})` : ''}, ${move.hitTicks} ticks after the keys, and keep them up while it plays:`
      + ` they cannot act until they come down, and the drop costs each one 20 HP. It plays for ${l.busyTicks} ticks and you cannot move until it ends.`;
  },
  grab: () => 'Grab an enemy within reach and throw it.',
  clone: () => 'Create copies of yourself that fight on your side.',
  // What its swings do, from the weapon's own table: Freeze's ice sword was
  // offered as a bare "weapon" and never picked (note, 2026-10-02T18-07-34
  // tick 1734). Effect 3 is the game's freezing hit.
  weapon: (move) => {
    const s = swing(move.weaponId);
    if (!s) return 'Make a weapon in your hands to fight with.';
    return `Make a weapon in your hands to fight with: Attack swings it for ${s.damage}`
      + `${s.freezes ? ', and each hit freezes the enemy solid for a moment' : ''}. It stays in your hands until it breaks or you drop it;`
      + ' knocked down, you drop it, and the enemy can pick it up and use it on you.';
  },
  unknown: (move) => `The game calls this move "${move.name}"; the game data does not show what it does.`,
};

/**
 * An ice hit on an enemy already frozen (px.js; `frozenHitOf` in profile.mjs): the ice ball and the ice sword land but
 * do not freeze it again, the icicles do not hit it at all.
 */
function frozenNote(onFrozen, enemyDoing) {
  if (enemyDoing !== 'frozen') return '';
  return onFrozen === 'plain' ? 'The enemy is frozen already: a hit from this lands but does not freeze it again.'
    : onFrozen === 'misses' ? 'The enemy is frozen already, and this does not hit a frozen enemy.'
    : '';
}

/** A weapon's swing from its own table: damage, and the run swing's where it differs. */
function swing(weaponId) {
  const hit = weapons[weaponId]?.attacks;
  if (!hit?.normal) return null;
  const run = hit.run?.injury;
  return { damage: `${hit.normal.injury}${run && run !== hit.normal.injury ? ` (${run} on the run)` : ''}`,
           freezes: hit.normal.effect === 3 };
}

/**
 * Jev is documented as distracted by large irrelevant state, and most of a
 * character's move list is near-duplicates — four frames of the same ball, the
 * same punch from two stances. Options are collapsed to one per distinct
 * (damage tier, MP tier) pair, cheapest and fastest first, then capped.
 */
const MAX_RANGED = 3;
const MAX_MELEE = 4;

function dedupe(moves, limit) {
  const byShape = new Map();
  for (const m of [...moves].sort((a, b) => a.mp - b.mp || a.startupTicks - b.startupTicks)) {
    const key = `${m.damageTier}/${m.mpTier}`;
    if (!byShape.has(key)) byShape.set(key, m);
  }
  return [...byShape.values()]
    .sort((a, b) => (b.damage ?? 0) - (a.damage ?? 0))
    .slice(0, limit);
}

/** A readable option name: the frame's own name, else the input that reaches it. */
export const label = (move) => (move.name ?? `${move.input}_${move.entry}`).replace(/[^a-z0-9_]+/gi, '_');

// Every strike says how far it reaches (its travel included), so the distance
// in the state tells whether it lands: with only "the enemy is out of its
// reach" to go on, elephant 9b and mammoth 27b punched from 300 away in 85% and
// 78% of 40 asks once that sentence was taken out (scenario bench, 2026-11-01).
function describeMelee(move) {
  const reach = move.reach ? `, reaching about ${move.reach}` : '';
  if (move.name === 'dash_attack') return `Dash in and attack, which commits you to the movement${reach}`;
  if (move.name === 'run_attack') return `Run in and attack, closing distance with the hit${reach}`;
  if (move.name === 'jump_attack') return `Jump and attack on the way down${reach}`;
  if (move.name === 'super_punch') return `Throw the heavy punch${reach}`;
  if (move.name === 'punch') return `Punch from where you stand${reach}`;
  if (move.category !== 'special') return `Use ${move.name ?? 'the move'}${reach}`;
  // A special is told by what its frames do (`strikeOf` in profile.mjs): the
  // frame names ("c_foot", "Fj_247") said nothing.
  if (move.shield) {
    const push = move.hits > 1 ? `${move.hits} hits for ${move.totalDamage}` : `a hit of ${move.totalDamage}`;
    return `Push out at the enemy in front of you (${push}), then leave a force field there for ${move.shield.ticks} ticks: an enemy that walks into it is hit for ${move.shield.damage}${move.shield.knocksDown ? ' and knocked down' : ''}, an enemy normal or piercing ball that flies into it is sent back at them, and a ball-breaker is stopped`;
  }
  const far = Math.round((move.travel ?? 0) / 10) * 10;
  // Offered at any gap, so the reach is told.
  // "In the air" only for a leap that strikes on the way down (Davis's jump hit, Deep's D^J sword): in games since 10-01
  // the enemy lost HP after 68% and 60% of them at an enemy in the air, 12% and 33% at one on the ground. The dragon
  // punch, the fly crash and Rudolf's jump sword strike on the way up or across and land on the ground more (65%, 74%,
  // 46% against 29%, 40%, 12% in the air), so they say nothing about it.
  // It catches a jumper as he lands, not in the air: in 56 picks at an enemy in a jump since 10-01 the enemy had landed
  // before the strike in 55, and those hit 65% (36 of 55) against 30% at an enemy on the ground (40 of 134); "it hits
  // an enemy that is in the air" was said of almost none of them (the user, 2026-11-16: agreed).
  const how = move.leaps ? `Leap forward about ${far} and strike${move.followUp ? ' on the way down' : ''}, reaching about ${move.reach}${move.followUp ? '; it catches an enemy as he lands from a jump' : ''}`
    : move.held && far > 60 ? `Rush forward while striking${reach}`
    : far > 60 ? `Rush forward about ${far} while striking${reach}`
    : `Strike from where you stand${reach}`;
  return [how,
    move.hits > 1 ? `, hitting up to ${move.hits} times for ${move.totalDamage} in all` : '',
    move.held ? `; ${heldText(move)}` : ''].join('');
}

/** The moves of a hold (`gripOptions`), which only a catching frame offers. */
export const GRIP_ACTIONS = new Set(['punch_held', 'throw_forward', 'throw_backward', 'turn_into_held']);
/** A hold by the neck, for all ten fighters: 120 the grab, 121 the throw key's frame, 122-123 a punch. */
export const NECK_HOLD = new Set([120, 121, 122, 123]);
export const HOLD_PUNCH_FRAME = 122;
/**
 * Punches before Rudolf's D J A in a hold. The hold's timer (px.js `i3`, 300
 * at the catch) loses 61 a punch and 7 a tick on frame 121, where D J A is
 * read; it lets go below 0. After 3 punches frame 121 lasts about 13 ticks,
 * enough for the 5 ticks of D J A; after 4, about 5. In two Drex games
 * (2026-11-05T00-42-40, 00-43-39) the model picked the transform 3 times, each
 * after the 4th punch, and each answer came after the hold had ended. With
 * the answer in before the 4th punch, D J A after it turned 22 of 22 catches
 * (scratch/rudolf-transform-live.mjs --picks, 2026-11-05), so the plan takes
 * the 4th punch too (the user, 2026-11-05).
 */
export const HOLD_PUNCHES_BEFORE_TURN = 4;
/**
 * The punch that ends a hold: after it frame 121 lets go at once, so from its
 * start the throws and the transform can no longer happen and the menu leaves
 * them out (the user, 2026-11-05: a fixed rule of the menu, like the plain
 * arrow from the block). 5 punches in 116 of 119 holds since 2026-10-29.
 */
export const HOLD_LAST_PUNCH = 5;

/**
 * Holding an enemy by the neck (a catching frame): the hold's own moves, read
 * from the catcher's frames. Punching was the grip reflex's alone until
 * 2026-10-29, and no hold had ever ended in a throw; the user wanted the
 * model to choose. Across 226 holds since 2026-10-02 the reflex punched to
 * the end: a median 5 punches in 53-59 ticks and 67-68 HP lost by 30 ticks
 * after (scratch/grips.mjs). A throw is keyed on the frame between punches
 * (the cpoint's `taction`).
 *
 * Where the thrown enemy lands, from the throw's cpoint: it leaves at the
 * cpoint (x ahead of the thrower's centre, y above the ground), moves throwvx
 * a tick and starts upward at throwvy, gravity GRAVITY, until it reaches the
 * ground. Woody's throw: 45 + 13 a tick for 12 ticks = 201, as measured in
 * 61 of 66 throws (scratch/throw-test.mjs, 2026-10-30); it slides about 40 more.
 *
 * The times in the text are measured, and the same for all ten fighters' frames:
 * 5 punches in 116 of 119 holds since 2026-10-29, about 11 ticks each; the
 * enemy then falls beside us and stands up 38 ticks later; a thrown enemy stands
 * up 55 ticks after the throw, and the thrower acts again after 8. Replayed on
 * 60 recorded holds with Drex (scratch/hold-replay.mjs, 2026-11-04), the old text
 * threw in 0 and this one, with the punches so far in the state, in 13: all 12
 * asks at 4 punches and 1 of 12 at 3.
 */
export function gripOptions(frames, header = null, enemies = 1, { mp = 0, me = null, held = null, frame = null, turned = false, punches = 0 } = {}) {
  const grip = Object.values(frames ?? {}).flatMap((f) => (f.name === 'catching' ? f.cpoint ?? [] : []))
    .find((c) => c.kind === 1 && (c.aaction || c.taction));
  if (!grip) return {};
  // The first value of `key` on a held cpoint along the move a cpoint action starts.
  const along = (from, key) => {
    for (let n = Math.abs(from), hop = 0; frames[n] && hop < 6; n = frames[n].next, hop++) {
      const v = frames[n].cpoint?.find((c) => c.kind === 1)?.[key];
      if (v > 0) return v;
    }
    return null;
  };
  const lands = (from) => {
    for (let n = Math.abs(from), hop = 0; frames[n] && hop < 6; n = frames[n].next, hop++) {
      const f = frames[n];
      const c = f.cpoint?.find((p) => p.kind === 1 && p.throwvx);
      if (!c) continue;
      let y = c.y - (f.centery ?? header?.default_centery ?? 0);
      let vy = c.throwvy ?? 0, ticks = 0;
      while (y < 0 && ticks < 60) { y += vy; vy += GRAVITY; ticks++; }
      return Math.round((c.x - f.centerx + Math.abs(c.throwvx) * ticks) / 10) * 10;
    }
    return null;
  };
  const options = {};
  const punch = grip.aaction ? along(grip.aaction, 'injury') : null;
  if (grip.aaction) {
    options.punch_held = `Punch the enemy you hold,${punch ? ` ${punch} a punch,` : ''} about 11 ticks each. The 5th punch ends the hold: the enemy falls beside you and stands up about 38 ticks later.`;
  }
  const ending = punches >= HOLD_LAST_PUNCH;
  if (grip.taction && !ending) {
    const thrown = along(grip.taction, 'throwinjury');
    const far = lands(grip.taction);
    const landing = far && thrown ? `It takes ${thrown} on landing about ${far} away`
      : far ? `It lands about ${far} away` : thrown ? `It takes ${thrown} on landing` : 'It lands';
    const sums = punch && thrown ? ` Four punches and then a throw deal ${4 * punch + thrown} in all; five punches deal ${5 * punch}.` : '';
    const others = enemies > 1 ? ' On the way its body hits any other fighter it meets.' : '';
    const text = (way) => `Throw the enemy you hold ${way}, as soon as the current punch ends. ${landing} and stands up about 55 ticks after the throw; you can act again after 8 ticks.${sums}${others}`;
    options.throw_forward = text('the way you face');
    options.throw_backward = text('behind you');
  }
  // Rudolf's D J A in the hold (`holdTransform`): the enemy is thrown and he
  // plays it at once. Only on the neck-hold frames, and not while already
  // turned into another fighter, when D J A only turns him back. The plan
  // punches first, up to `HOLD_PUNCHES_BEFORE_TURN`, so it can be picked at
  // the start of the hold without giving up the punches; from v7 it goes at once, whichever punch it is picked at. Offered short of its
  // MP as well, like every special since v2, with the MP line saying so; it
  // was held back below 150 MP until the user asked for no special treatment
  // (2026-11-05). v1 still leaves an unaffordable special off.
  const into = holdTransform(frames);
  const pays = inlinesFacts() || mp >= (into?.mp ?? 0);
  if (into && held && !turned && !ending && (frame == null || NECK_HOLD.has(frame)) && pays) {
    const more = Math.max(0, HOLD_PUNCHES_BEFORE_TURN - punches);
    const first = more && grip.aaction ? `Punch the enemy you hold ${more === 1 ? 'once more' : `${more} ${punches ? 'more ' : ''}times`}${punch ? ` (${punch} a punch)` : ''}, then throw it`
      : 'Throw the enemy you hold';
    const text = (turnAtOnce() ? `Throw the enemy you hold now and turn into ${held.name} at once: you fight with its moves until you turn back.`
      : `${first} and turn into ${held.name} at once: you fight with its moves until you turn back, and later you can turn into ${held.name} again at no MP.`)
      + formText(held, me, { lead: `As ${held.name}`, turned: true });
    // v7 says first that the turn repeats at no MP (the user, 2026-11-08: "agreed").
    const again = `After this, turning into ${held.name} again costs no MP.`;
    // The generic short line says you stand and wait for the MP; in a hold the
    // frame never starts and the punches go on until the hold ends.
    const cost = mp >= into.mp ? mpLine({ mp: into.mp }, { mp })
      : `MP cost ${into.mp}. MP you have ${mp}. You are ${into.mp - mp} short, and a special does not start without its MP: picked now, you punch until the hold ends and nothing else happens.`;
    options.turn_into_held = turnAtOnce() ? `${again} ${cost} ${text}` : inlinesFacts() ? `${cost} ${text}` : `${text} ${mpCost({ mp: into.mp })}`;
  }
  return options;
}

/**
 * The falling frames on which Jump can still flip a fighter upright. px.js
 * flips on frame 182 or 188 when Jump is down and was pressed within the last
 * 5 frames, the fighter has HP left and is not rising, into a rowing frame
 * (100 or 108, by its speed against its facing). The frames before them in
 * each fall are where the press can start.
 */
const FLIP_WINDOW = new Set([180, 181, 182, 186, 187, 188]);
const ROWING = [100, 108];
/**
 * The crouch a flip lands in. px.js reads it for about 3 frames: Defend down
 * and pressed within 5 frames rolls (frame 102), Jump down and pressed within
 * 5 frames with an arrow held dashes that way (213/214).
 */
export const FLIP_LANDING = 215;
/** The roll's first frame (px.js), followed through its rowing frames. */
const ROLL_FRAME = 102;
/** The flip's rowing frames, 100 or 108 and the frame after each. */
export const rowingOf = (frames) => ROWING.flatMap((n) => [n, frames?.[n]?.next])
  .filter((n) => frames?.[n]?.name === 'rowing');

/** Whether this fighter can still flip upright on this frame. */
export const canFlip = (frames, me) => FLIP_WINDOW.has(me?.frame) && (me.hp ?? 1) > 0
  && ROWING.every((n) => frames?.[n]?.name === 'rowing');
/** Whether this fighter has flipped upright and is still in the air. */
export const flipping = (frames, me) => (me?.hp ?? 1) > 0 && rowingOf(frames).includes(me?.frame);
/**
 * Whether the landing move's keys go in on this frame: the flip's last rowing
 * frames, so the press is fresh on the crouch, and the crouch. The scripted
 * test pressed them there and rolled 16 of 16 and dashed 15 of 16
 * (scratch/flip-test.mjs, 2026-10-30).
 */
export const landingKeys = (frames, me) => (me?.hp ?? 1) > 0
  && (me?.frame === FLIP_LANDING || ROWING.map((n) => frames?.[n]?.next).includes(me?.frame));
/** The roll's frames from the landing crouch, and how much of it has no body. */
function rollOf(frames) {
  const chain = [];
  for (let n = ROLL_FRAME; frames?.[n]?.name === 'rowing' && !chain.includes(n); n = frames[n].next) chain.push(n);
  const ticks = (n) => (frames[n].wait ?? 0) + 1;
  const all = chain.reduce((s, n) => s + ticks(n), 0);
  const unhit = chain.filter((n) => !frames[n].bdy?.length).reduce((s, n) => s + ticks(n), 0);
  return { ok: chain.length > 0, all, unhit };
}

/**
 * Knocked into the air, before the flip frame has passed: flip upright or
 * fall and lie. The air recovery was a reflex from 2026-09-23 to 09-24 that
 * flipped whenever nothing was flying at us; it was taken out because Henry
 * flipped up into Rudolf's star volleys (34-112 HP per 100 ticks against
 * 27-30 before). The user brought it back as the model's choice on
 * 2026-10-30. A fall reaches the flip frame about 12 ticks after it starts
 * (median of 46 falls, scratch/fall-window.mjs), so the loop asks the tick
 * the fall starts. The move on landing is its own question (`landingOptions`).
 */
export function fallOptions(frames, me) {
  if (!canFlip(frames, me)) return {};
  const unhit = (n) => frames[n] && !frames[n].bdy?.length;
  const lying = Object.keys(frames).filter((n) => frames[n].name === 'lying');
  const down = Math.max(0, ...lying.map((n) => ticksToEnd(frames, Number(n))).filter(Number.isFinite));
  return {
    flip_up: `Flip upright in the air${ROWING.every(unhit) ? ', where nothing can hit you,' : ''} and land.`,
    stay_down: `Fall and lie on the floor${lying.length && lying.every(unhit) ? ', where nothing can hit you' : ''}${down ? `, then get up after about ${down} ticks` : ''}.`,
  };
}

/**
 * Getting up from the floor, nothing hit the fighter sooner than 16 ticks
 * after, in 380 recorded get-ups (CRAZY, 2026-10-30 to 11-01), though the
 * crouch it rises through has a body: the game's own blink after lying.
 * After a flip, 45 of 99 landings with the enemy within 80 were hit within
 * 15 ticks, at a median of 8.
 */
const GET_UP_SAFE = 15;

/**
 * v2, v3: what each way out of a fall ends in, said in both. The flip lands
 * in a crouch that can be hit; getting up from the floor is safe for a
 * while. With the back to the stage edge, the knock (away from the enemy)
 * cannot carry the fighter far. In 2 of the 3 games lost on 2026-11-01 at
 * d5936aa (Henry v John, CRAZY, one v1, one v3) Henry was knocked down
 * against the edge, flipped up 2-3 times, landed beside John and was hit
 * again: 331 and 311 HP lost there (scratch/v2/corner.mjs). The flip was
 * picked at about 0.8 on every ask, and the edge sentence alone left it
 * there (0.83 against 0.85 on 120 recorded edge falls, scratch/v2/edge-fall.mjs).
 * In v5 only the flip carries the edge sentence (`fallPlain` in prompt.mjs).
 */
export function fallFacts(options, { frames, arena }) {
  if (!('flip_up' in options)) return options;
  const near = arena.threats?.[0];
  const room = near && Math.round(Math.max(0, near.x >= arena.me.x ? arena.me.x : (arena.stageWidth ?? Infinity) - arena.me.x));
  const most = near && room <= 60 ? Math.round(near.gap) + room : null;
  const inside = most != null && most <= 80 ? ', inside punching range' : '';
  const edge = most == null ? ''
    : `${room ? `The edge of the stage is ${room} behind you` : 'Your back is against the edge of the stage'}, so`;
  const crouch = frames?.[FLIP_LANDING]?.bdy?.length ? ' You land in a crouch that can be hit.' : '';
  options.flip_up = `${options.flip_up}${crouch}${edge ? ` ${edge} you land no more than ${most} from the enemy${inside}.` : ''}`;
  if ('stay_down' in options) {
    options.stay_down = `${options.stay_down} For about ${GET_UP_SAFE} ticks after you get up, nothing can hit you.`
      + (edge && !fallPlain() ? ` ${edge} you lie and get up no more than ${most} from the enemy${inside}.` : '');
  }
  return options;
}

/**
 * The move on landing from a flip, asked beside the fall's question and kept
 * for the landing: the crouch takes it for 1-2 ticks, the flip is 5-10 ticks
 * in the air and an answer takes about 7. Asked again once in the air, the
 * answer came in time for 1 landing of 12; offered inside the fall's own
 * options, the flip with standing won 65 asks of 66 (2026-10-30, 5 CRAZY
 * games, scratch/landing-report.mjs). The model decides, the harness only
 * times the press, and with no answer nothing is pressed (the user,
 * 2026-10-30). The roll goes the way the fighter faces: toward the enemy
 * after a hit from the front, away from it after one from behind
 * (scratch/flip-test.mjs --behind, 8 of 8). Whether it ends past the enemy
 * is left out: it turns on the gap at the landing, and from a gap of 80 Davis
 * rolled past Rudolf 5 times in 8.
 *
 * Each move is offered only when the state at the ask gives it a reason, and
 * its text says the reason. Offered every fall, with the move alone, stand
 * won all 141 asks of 10 CRAZY games (2026-10-30, no other above 0.31). The
 * roll with something flying at us on our line, for a fighter whose roll
 * frames have no body (Julian's and Knight's do); the dash away from an
 * enemy attack that reaches us now and not past the dash; the dash toward
 * an enemy that is vulnerable. Stand is always there, so with nothing else
 * there is no question.
 */
export function landingOptions(frames, arena) {
  const options = {};
  const near = arena?.threats?.[0] ?? null;
  const roll = rollOf(frames);
  const shot = arena?.flying?.find((i) => i.aligned && !ballSpent(i));
  if (roll.ok && roll.unhit === roll.all && shot) {
    const way = !near ? 'the way you face' : near.infront ? 'toward the enemy, the way you face' : 'away from the enemy, the way you face';
    const what = ((shot.energy && ballNow(shot)) || plainName(shot.name)).replace(/^an? /, 'the ').replace(/^(?!the |[A-Za-z]+'s )/, 'the ');
    options.roll = `Roll ${way}. Nothing can hit you while you roll, ${what} flying at you included.`;
  }
  if (near && ['attacking', 'winding_up_attack'].includes(near.doing)) {
    const hit = nextHit(framesFor(near.id), near.frame, near.waiting ?? 0);
    const header = headerFor(arena.me?.name);
    if (hit && header) {
      // Facing us, the move's forward push counts, as in `incoming`.
      const facesUs = (near.facing === 'right') === (near.dx < 0);
      const reach = (facesUs ? Math.max(hit.reach, hit.sweep ?? 0) : hit.reach) + REACH_SLACK;
      // In the air for 2 x dash_height / gravity ticks at dash_distance a tick.
      const dash = (header.dash_distance * 2 * Math.abs(header.dash_height)) / GRAVITY;
      if (near.gap <= reach && near.gap + dash > reach) options.dash_away = 'Dash away from the enemy, out of reach of the attack it is making.';
    }
  }
  // How far the dash carries is said, not judged: the model sets it against
  // the enemy's distance in the state (the user, 2026-10-30).
  if (near?.vulnerable) {
    const header = headerFor(arena.me?.name);
    const dash = header && Math.round((header.dash_distance * 2 * Math.abs(header.dash_height)) / GRAVITY / 10) * 10;
    options.dash_toward = `Dash toward the enemy while it is vulnerable.${dash ? ` The dash carries you about ${dash}.` : ''}`;
  }
  options.stand = 'Stand and act at once.';
  return options;
}

/** `weapon5` means nothing to a reader; the registry name does (the comments in the game's data.txt). */
const FRIENDLY = {
  weapon0: 'stick', weapon1: 'stone', weapon2: 'hoe', weapon3: 'wooden box', weapon4: 'knife',
  weapon5: 'baseball bat', weapon6: 'milk', weapon7: 'ice sword', weapon8: 'beer',
  weapon9: 'blade', weapon10: 'armour', weapon11: 'armour',
  rudolf_weapon: "Rudolf's throwing star", henry_arrow1: 'arrow',
};
export const plainName = (...names) => {
  for (const n of names) if (n && FRIENDLY[n]) return FRIENDLY[n];
  for (const n of names) if (n) return n;
  return 'item';
};
