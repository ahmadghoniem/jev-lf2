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
import { meet, DEEP_BALL, CHASER, FIREN_BALL, ICE_BALL, ICE_TURNS } from '../lf2data/interactions.mjs';
import { swingSpan } from '../lf2data/swing.mjs';
import { REACH_SLACK, reachGap, ticksToEnd, nextHit, holdTransform, dashBand, BODY_HALF, linkName } from '../lf2data/frames.mjs';
import { ballNow, ballSpent } from './enemykit.mjs';
import { mpRegenPerSecond } from './fields.mjs';
import { standoffOf, meleeReach, PRESS_EVERY, BOT, RUN_OUT_MAX_X } from './bot.mjs';
import { framesFor, headerFor, profileById, weapons, REELING, index } from '../lf2data/tables.mjs';

/**
 * Menu filters switched off by rule name (MENU_FILTERS_OFF=targetDown,inBand), all on by default. `judgement`
 * switches off every filter that is a judgement the model is to learn rather than a limit of the game or the executor;
 * the teacher's labels are made with all of them off (the user, 2026-11-07).
 *
 * Two are left. The rest went on 2026-11-19, each hiding about one option where it fired (2,709 asks of the students'
 * games of 2026-11-18, 8.9 options shown on average): no threat (the block, in 73% of asks), keep out (the run in,
 * 67%), fight back (the roll and jump back, 38%, 1.2 options), too far (the jump back, 30%), and before them out of
 * range, the drinking cut, the down jump and Louis's armour by HP. The user, 2026-11-19: "agreed remove those and see
 * how we could replace them now and later on the next run on a cloud": now by the facts in each option's own text,
 * later by the next round's labels. The enemy-down rule hides about 11.7 options where it fires (20% of asks), and the
 * shots' band is the user's long-shot ruling; both stay.
 */
const JUDGEMENT = ['targetDown'];
const filtersNamed = (names) => new Set(names.map((s) => s.trim()).filter(Boolean).flatMap((s) => (s === 'judgement' ? JUDGEMENT : [s])));
let FILTERS_OFF = filtersNamed((process.env.MENU_FILTERS_OFF ?? '').split(','));
/** Sets the filters that are off, as MENU_FILTERS_OFF names them; the labeller builds each ask with them on and off. */
export function setMenuFiltersOff(names) { FILTERS_OFF = filtersNamed(names); }
const filterOn = (rule) => !FILTERS_OFF.has(rule);
/** Plain facts when the enemy cannot be hit right now (`unhittable` in arena.mjs), without pre-solving a verdict. */
function downFact(enemyDoing, windowLeft, enemyLandTicks) {
  if (enemyDoing === 'knocked_down') {
    return `The enemy is lying on the ground and can be hit again in ${Number.isFinite(windowLeft) ? `${windowLeft} ticks` : 'a moment'}.`;
  }
  if (enemyDoing === 'in_the_air') {
    return `The enemy is in the air${enemyLandTicks != null ? ` and lands in ${enemyLandTicks} ticks` : ' close by'}.`;
  }
  return 'The enemy cannot be hit right now.';
}
/**
 * Whether this move's hit can land on an enemy falling after a hit (state 12). The game skips a hit whose fall is 40
 * or less on a falling body, except kinds 10 and 11 (px.js @895685, ZLbB); a burning body (state 18) has no such gate,
 * and its doing is not 'falling'. Juggles follow from it: Firen's three balls, Woody's balls, Deep's dash sword
 * (council lf2-s8 B). Said as a fact on every attack while the enemy falls, instead of hiding them.
 */
function fallingFact(falls, enemyDoing, enemyLandTicks) {
  const list = (Array.isArray(falls) ? falls : [falls]).filter((f) => f != null);
  if (enemyDoing !== 'falling' || !list.length) return '';
  const lands = enemyLandTicks != null ? `, until it lands in ${enemyLandTicks} ticks` : '';
  const strong = list.filter((f) => f > 40), weak = list.filter((f) => f <= 40);
  if (!weak.length) return `The enemy is falling, and this hit is strong enough to touch a falling body (fall ${Math.max(...strong)}, over 40)${lands}.`;
  if (!strong.length) return `The enemy is falling, and this hit (fall ${Math.max(...weak)}) is too weak to touch a falling body: it passes through until the enemy is up.`;
  // The gate is per hit (lf2-s10, Seat C): Davis's many punch hits with fall 1, 1, 1 and 70, so only its last can touch.
  return `The enemy is falling: only this move's hits with fall ${Math.max(...strong)} can touch a falling body${lands}; its hits with fall ${Math.max(...weak)} pass through it.`;
}
const fallOf = (move) => (move?.hitFalls?.length ? move.hitFalls : move?.fall ?? null);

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

/**
 * What the enemy is doing when a run in at it cannot be answered: reeling
 * from a hit or locked (arena.mjs HELPLESS) apart from a weapon throw. It
 * picks the rush's text; it no longer keeps the rush or the run attack off.
 */
/** What a free enemy is doing: it can move, block or hit at once, so it has no "can't act" window. */
const FREE_DOING = new Set(['standing', 'neutral', 'walking', 'running', 'blocking', 'in_the_air', 'landing', 'dashing', 'shooting']);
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
const JUMP_AIR_TICKS = 24;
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
                               helpless = false, weaponInbound = false,
                               roomBehind = Infinity, allies = 0, pain = null, enemyFall = null, enemyLaysFire = false,
                               depth = 0, zClosing = 0, xClosing = 0, xComing = 0, myDoing = null,
                               windowLeft = Infinity, enemyReach = null, enemySwingTicks = null,
                               atCloseStop = false, plainReach = null, reachStop = null, closeStop = null, xGap = null, myId = null, myFrame = null,
                               turnedFrom = null, lastForm = null, enemyAirTicks = null, enemyLandTicks = null,
                               answerTicks = ANSWER_TICKS, canDo = () => true, explain = null,
                               sameFacing = null, ballBack = null }) {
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

  // Every special stays on the menu, and each paid option starts with its MP line (`mpLine`, added at the end).
  const basic = profile.basicAttack;
  const cost = (m) => (m.mp || m.hpCost ? '' : mpCost(m));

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
      + `${keysIn(answerTicks, true)}; ${verb.toLowerCase()} in and hitting takes ${at - answerTicks} ticks after them.`;
  };
  const downNote = (miss) => (miss && !filterOn('targetDown') ? downFact(enemyDoing, windowLeft, enemyLandTicks) : '');
  // Plain factual rush_attack text (one sentence), respecting filterOn('targetDown').
  // An archer's rush inside its plain reach is the shot from where it stands (actions.mjs rush_attack taps Attack once
  // the gap is within attackReach + REACH_SLACK, and attackReach is the melee reach for a ranged basic, bot.mjs): told
  // as "walk in" it was false at point blank (council s1-lessons, 2026-11-25).
  const shotRush = hasTarget && basic?.kind === 'ranged' && aligned && nearest <= meleeReach(profile) + REACH_SLACK;
  if (hasTarget && targetDown && filterOn('targetDown')) {
    skip('rush_attack', 'targetDown', 'the enemy cannot be hit now');
  } else if (shotRush) {
    options.rush_attack = `In reach: no walk, your plain attack (your shot) from where you stand. ${fireText(basic, myId, nearest)}`.trim();
  } else if (hasTarget && runWindow && inTime(walkIn) && pain) {
    options.rush_attack = `Walk in and hit it. ${painText(walkIn, arrival(walkIn), pain, profile, answerTicks)}`;
  } else if (hasTarget) {
    const waitInfo = timing(walkIn, 'Walking');
    const stateNote = targetDown ? downFact(enemyDoing, windowLeft, enemyLandTicks)
      : runWindow && !inTime(walkIn) ? `Walking in takes ${arrival(walkIn)} ticks; enemy is open for ${windowLeft}.`
      : waitInfo || `The enemy is ${enemyDoing ?? 'free'}.`;
    options.rush_attack = `Walk in and hit it. ${stateNote}`.trim();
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
  // leap meets the jump in the air, and so does our own jump attack (lf2-s3 N3, the user, 2026-11-27).
  const meetsJump = (m) => (m.leaps || m.name === 'jump_attack') && enemyDoing === 'in_the_air';
  const down = (m) => targetDown && !meetsJump(m);
  // Why a melee move is kept off the list, as [rule, because], or null.
  const meleeBar = (m) => (filterOn('targetDown') && down(m) ? ['targetDown', 'the enemy cannot be hit now']
    : !canDo(meleeName(m)) ? ['executor', 'no way to carry it out from here'] : null);
  const melee = profile.moves.filter((m) => m.kind === 'melee' && !m.needsWeapon
    // The dash attack is offered again (the user, 2026-11-18), diagonal from
    // off the line (actions.mjs `dashMeets`). It was taken off on 2026-09-29:
    // 1 of 14 dash jumps from inside its gaps hit (2026-09-28T22-28 to 23-08),
    // 8 never pressing Attack; the press has waited for the hit's gap since
    // 9caa33a, and dash attacks whose predicted gap was 30-90 hit 37 of 46
    // (scratch/dash-press-check.mjs).
    // The jump attack is offered again (the user, 2026-11-27: no move hidden for its hit rate). It was kept off
    // from 2026-09-28: 3 of 63 presses in the air landed (5%), 0 of 19 at a staggered enemy, and the fighter came
    // down open (2026-09-28T21-03-09, ticks 837-862: hit on landing, 178 to 124).
    && kept(meleeName(m), meleeBar(m)));
  // Specials were held back inside a plain attack's reach unless they hit as
  // soon (2026-09-30 to 2026-11-04): the user wants the model to choose.
  // The ordinary attack always belongs on the list. It costs nothing, it is the
  // archetype in one option, and the cap would otherwise spend all four slots on
  // heavier variants and drop the one move that is always available.
  // Compared by entry frame, not by identity: the profile comes back from JSON,
  // so `basicAttack` and its twin in `moves` are separate objects.
  const plain = melee.filter((m) => m.category !== 'special');
  const shortlist = [...dedupe(plain, basic?.entry),
    ...melee.filter((m) => m.category === 'special')];

  // --- what the character can throw from where it stands
  // A plain shot that is not the ordinary attack keeps its own frame name: Henry's air arrow is the game's
  // `jump_attack` (henry-r.txt frame 80), the same name every fighter's jump attack has (lf2-s3 N3, D12).
  const rangedName = (m) => (basic && m.entry === basic.entry ? 'shoot'
    : m.category === 'special' ? `special_${label(m)}` : label(m));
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
  // inBand removed (only saved 0.18 options/ask); only targetDown (speed) and physical/screen rules stay.
  const rangedBar = (m) => (filterOn('targetDown') && down(m) ? ['targetDown', 'the enemy cannot be hit now']
    : hasTarget && !targetOnScreen ? ['offScreen', 'the enemy is off the screen']
    : !canDo(rangedName(m)) ? ['executor', 'no way to carry it out from here'] : null);
  const ranged = profile.moves.filter((m) => m.kind === 'ranged'
    && kept(rangedName(m), rangedBar(m)));
  // Specials are never collapsed: every one a fighter has should be on offer.
  const rangedList = [...dedupe(ranged.filter((m) => m.category !== 'special'), basic?.entry),
    ...ranged.filter((m) => m.category === 'special')];
  if (explain) explain.gates = { ...explain.gates, runWindow };
  const shotInTime = (move) => {
    const flight = move.speed ? Math.ceil(nearest / move.speed) : move.flightTicks;
    return flight == null || !Number.isFinite(nearest) || answerTicks + fireTicks(move) + flight <= windowLeft;
  };
  // The enemy's fall meter as the hit lands (its meter now, less 1 a tick until then), for what the hit does to it
  // (`effects`). Not on a body down or in the air. In the dance of pain too, where `painText` said it before and, for a
  // move of several hits, contradicted `effects` (lf2-s7 D4).
  const meterFor = hasTarget && !targetDown && enemyFall != null;
  // On a dizzy enemy a plain Attack comes out as the fighter's super punch (px.js), so that is the hit told.
  const superPunch = profile.moves.find((m) => m.name === 'super_punch' && m.input === 'a');
  const onIt = (move) => (pain && superPunch && move.input === 'a' && move.name !== 'super_punch' ? superPunch : move);
  const shotMeter = (move) => {
    const flight = move.speed ? Math.ceil(nearest / move.speed) : move.flightTicks;
    return meterFor && flight != null && Number.isFinite(nearest)
      ? Math.max(0, enemyFall - (answerTicks + fireTicks(move) + flight)) : null;
  };
  const meleeMeter = (move) => {
    const at = meterFor ? arrival(move) : null;
    return at == null || !Number.isFinite(at) ? null : Math.max(0, enemyFall - at);
  };
  for (const move of rangedList) {
    const isBasic = basic && move.entry === basic.entry;
    options[rangedName(move)] = [
      ...moveFacts(move, { distance: hasTarget ? nearest : null, depth, profile, peers: rangedList, mp, hp, myId, meterAt: shotMeter(move) }),
      downNote(targetDown),
      fallingFact(fallOf(move), enemyDoing, enemyLandTicks),
      frozenNote(move.onFrozen, enemyDoing),
      cost(move),
      isBasic ? "This is this fighter's ordinary attack." : '',
      window && shotInTime(move) ? 'The enemy cannot move or block before this arrives.' : '',
    ].filter(Boolean).join(' ');
  }

  for (const move of shortlist) {
    // B5: with a weapon in hand the plain Attack swings it, so its reach is the swing's (sol's review, 12-02).
    const swingReach = move.name === 'punch' && held ? swingSpan(myId, held.id)?.reach ?? null : null;
    const inReach = aligned && nearest <= (swingReach != null ? swingReach + REACH_SLACK : reachGap(move));
    // Inside the plain attack's reach a run or dash attack is keyed as the
    // plain Attack from where the fighter stands (actions.mjs), so it is
    // told that way; an archer's plain Attack is the shot and costs its MP.
    const plainHere = (move.name === 'run_attack' || move.name === 'dash_attack')
      && aligned && nearest <= meleeReach(profile) + REACH_SLACK;
    const shotHere = plainHere && basic?.kind === 'ranged';
    // With a weapon in hand the plain Attack swings it; told as a punch, the
    // ice sword read as "chip, only staggers" and was made, then barely used.
    const swung = move.name === 'punch' && held ? swing(held.id, myId) : null;
    options[meleeName(move)] = [
      ...(swung ? [`Swing your ${plainName(held.name)} from where you stand${swingReach ? `, reaching about ${swingReach}` : ''}: ${swung.damage}`
        + `${swung.freezes ? ', each hit freezes the enemy solid for a moment' : ''}.`
        + (swung.hitTicks != null ? ` It hits ${swung.hitTicks} ticks after the keys.` : ''),
        fallingFact(swung.fall, enemyDoing, enemyLandTicks), guardText({ bdefend: swung.bdefend })] : moveFacts(move, { profile, mp, hp, meterAt: meleeMeter(move), asHit: onIt(move) })),
      // A normal ball a punch sends back, and only that: the timing against its arrival (the user, 2026-11-24).
      !swung && move.name === 'punch' ? punchBallText(move, ballBack, answerTicks) : '',
      // #15 (engine-proofs M2-M3): a held weapon's swing sends a normal ball back like a fist; the ice sword's as ice.
      // M3: the ice sword turns the balls it can to ice; Firen's comes back as fire. B5: Deep's ball vanishes.
      swung ? ballBackText('swing', { by: myId, held: held?.id }) : '',
      swung?.freezes ? frozenNote('plain', enemyDoing) : '',
      // The jump attack first: behind the reach sentences it showed on 1.3% of its offers (lf2-s4 bug 2).
      move.name === 'jump_attack' ? 'It goes straight up from where you stand, with no walk in or lining up first.'
        // A2+B1: the field is cast where you stand, with no walk in (actions.mjs), so no reach sentence.
        : move.shield ? 'It is cast where you stand, with no walk in or lining up first.'
        : plainHere ? `In reach: no run, your plain attack from where you stand${shotHere ? ' (your shot, which costs its MP)' : ''}.`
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
      hasTarget && !targetDown ? painText(move, arrival(move), pain, profile, answerTicks) : '',
      downNote(down(move)),
      swung ? '' : fallingFact(fallOf(onIt(move)), enemyDoing, enemyLandTicks),
      shotHere ? '' : cost(move),
    ].filter(Boolean).join(' ');
  }

  // --- specials that do something other than hit: heal, teleport, clone...
  // Each is offered while it has something to act on; one that needs an ally
  // waits for one.
  for (const move of profile.moves.filter((m) => m.kind === 'utility')) {
    const needs = {
      heal_self: hp < hpMax,
      heal_ally: allies > 0,
      teleport_to_ally: allies > 0,
      teleport_to_enemy: hasTarget,
      lift: hasTarget,
      grab: hasTarget,
      transform: move.becomes === 'last_caught' ? !!lastForm : true,
      weapon: !held,
    }[move.effect] ?? true;
    const name = `special_${label(move)}`;
    if (!needs) { skip(name, 'needs', `nothing for its ${move.effect} to act on`); continue; }
    if ((move.effect === 'lift' || move.effect === 'grab') && filterOn('targetDown') && targetDown) {
      skip(name, 'targetDown', 'the enemy cannot be hit now'); continue;
    }
    if (!canDo(name)) { skip(name, 'executor', 'no way to carry it out from here'); continue; }
    const inReach = aligned && nearest <= (move.reach ?? 0) + REACH_SLACK;
    options[name] = [
      UTILITY_TEXT[move.effect]?.(move, { profile, sameFacing, lastForm }) ?? UTILITY_TEXT.unknown(move),
      move.effect === 'grab' ? (inReach ? 'The enemy is already inside its reach.' : 'The enemy is out of its reach, so this means closing in first.') : '',
      (move.effect === 'lift' || move.effect === 'grab') ? downNote(targetDown) : '',
      cost(move),
    ].filter(Boolean).join(' ');
  }
  // The plain grab (lf2-s3 D8, the user 2026-11-28/29): only a dizzy enemy (state 16) can be caught, by walking into
  // it, with the catch box every fighter's walking frame carries (frame 5, itr kind 1). Until now only the grab_dizzy
  // reflex did it. The hold's moves (`gripOptions`) come after the catch.
  const hold = holdHits(framesFor(myId));
  // The walk in is timed like a melee move's (`meleeArrival`): along and across the stage at the walking speeds, to
  // the catch box's front. Of 107 dizzy starts in the 82 games of 11-22..26, 76 began past 80 away, and a walk got
  // there before the dizzy ended for 53 of the 107 (the user, 2026-11-30: not a fixed 80).
  const catchBox = framesFor(myId)?.[5]?.itr?.find((i) => i.kind === 1);
  if (hasTarget && enemyDoing === 'dizzy' && hold && catchBox) {
    if (canDo('grab')) {
      const at = arrival({ name: 'grab', reach: catchBox.x + catchBox.w - (framesFor(myId)[5].centerx ?? 0) });
      const walk = at == null ? '' : at > windowLeft
        ? `It recovers before you get there: walking in takes ${at - answerTicks} ticks after your keys, and it stays dizzy ${windowLeft} more.`
        : `${keysIn(answerTicks, true)}; walking in and catching it takes ${at - answerTicks} ticks after them, and it stays dizzy ${windowLeft} more.`;
      options.grab = [
        'Walk into the dizzy enemy and grab it by the neck.',
        Number.isFinite(windowLeft) ? walk : '',
        // Components only, no worked total (lf2-s10, Seat C; the owner's "full summation" rule, 11-30).
        hold.punch && hold.thrown ? `Holding it you then punch (${hold.punch} each, about ${hold.every} ticks apart) or throw it (${hold.thrown} on landing).` : '',
        'Costs no MP.',
      ].filter(Boolean).join(' ');
    } else skip('grab', 'executor', 'no way to carry it out from here');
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
  // Offered to a fighter that can shoot too: it was kept off against an enemy that was not reeling (the user's note,
  // 2026-10-02T18-01-00 tick 1534: "closing up into the enemy should be when dazed or dance of pain") until the user
  // lifted the judgement filters, 2026-11-19.
  if (hasTarget) {
    options.run_in = 'Run at the enemy — double-tap toward it. It closes ground about twice as fast as walking, but the direction is committed for the burst.';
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
  // Offered while we are reeling, blocking, guard-broken or down too (cannotEvade removed, the user, 2026-11-28):
  // the ask is timed so its answer arrives as we can move, and the executor presses on a frame that takes the jump.
  const downJump = hasTarget && enemyDoing === 'knocked_down'
    && nearest <= JUMP_BACK_X && roomBehind >= carry;
  if (hasTarget && roomBehind >= RUN_OUT_ROOM) {
    options.run_out = 'Run away from the enemy — double-tap away from it. It breaks off quickly to reset the distance, where walking away is slow.';
  } else if (hasTarget) {
    skip('run_out', 'room', `${Math.round(roomBehind)} of ground behind, needs ${RUN_OUT_ROOM}`);
  }

  // Inside the gap where it stops (stand-off or past the enemy's reach), it
  // only stands still or steps in depth, so it is listed plainly and last.
  // Its share of answers went from 12-23% (09-27 to 10-02) to 30-35% once it
  // stopped outside the enemy's reach; Firen picked it in 30 of 59 asks
  // against John and never punched (run5, 2026-10-04T20-2x).
  const closeIdle = hasTarget && targetOnScreen && atCloseStop;
  // Where the walk stops, as the executor stops it (`closeStopAt`: our stand-off for the MP we have, or past the
  // enemy's reach unless it cannot act): the fixed stand-off said "about 150/270" on 467 asks where it walked to 20
  // (lf2-s3 D8).
  // Never nearer than a body apart: the executor steps back to BODY_HALF (`keepApart`), so a zero stop said "up to it"
  // while the plan pressed away (lf2-s4 bug 7).
  const stopAt = Math.max(Math.round(closeStop ?? standoff), BODY_HALF);
  const stopping = `, stopping about ${stopAt} away`;
  options.close_distance = hasTarget && !targetOnScreen
    ? 'Walk toward the enemy until it is back on screen.'
    : closeIdle
    ? (behind
      ? 'Turn to face the enemy. Already at its stop distance.'
      : 'Already at its stop distance; does not walk closer.')
    : `${behind ? 'Turn around and walk' : 'Walk'} toward the enemy${stopping}.`;
  // Run F's two walks (v7; the user, 2026-11-07: "exactly i want this detailed as much as possible"; 2026-11-08:
  // "agreed"). Where the walk would stop by itself just outside the enemy's reach (no MP for a shot, the enemy free),
  // the menu has two, each saying where it ends: there, or in to your own punch's reach. Walks to that stop lost 22.3
  // HP in the next 30 ticks against 7.1-10.0 at the other stops (2026-11-05, closing-distance-redesign.md). A walk
  // whose stop you are already at or inside is left off.
  if (hasTarget && targetOnScreen && plainReach != null && xGap != null && xGap > plainReach) {
    const ours = Math.round(plainReach), walk = behind ? 'Turn around and walk' : 'Walk';
    if (reachStop != null) {
      const stop = Math.round(reachStop);
      if (xGap > reachStop) {
        options.close_distance = `${walk} toward the enemy and stop ${stop} away, just outside its punch reach (${enemyReach}). `
          + `Your own punch reaches ${ours}, so from there ${ours >= stop ? 'yours reaches it and its does not' : 'neither of you can hit with a punch'}.`;
      } else {
        delete options.close_distance;
        skip('close_distance', 'atStop', `already at its stop, ${stop} from the enemy`);
      }
    }
    options.close_in = `${walk} toward the enemy until your punch reaches it, ${ours} away.`
      + (enemyReach != null ? ` Its punch reaches ${enemyReach}, so there ${enemyReach >= ours ? 'it can hit you too' : 'it falls short of you'}.` : '');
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
  // Fixed factual rule of blocking (no per-ask heavy/worn verdict; broken guard stays on menu and is taught as a fact).
  options.defend = (threatened || weaponInbound
    ? 'Block from the front. Stops'
    : 'Block from the front. Nothing is coming at you right now. Stops')
    + ' thrown weapons and swings while your guard meter stays at or under 30; heavy hits (guard cost over 30) break a guard, hits over 60 go through it, and blocking does nothing while your guard is broken.';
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
  // Offered with the enemy down or in the air too: hiding it there was tactical, not for speed (lf2-s3 D5, the user
  // 2026-11-28: "yes those i'd like removing them").
  if (hasTarget && roomBehind >= ROLL_ROOM) {
    // ROLL_START_TICKS (9) in actions.mjs, which imports this file.
    options.roll_away = [
      'Roll away from the enemy: a run, then a tumble along the ground. Nothing can hit you during the tumble and nothing breaks it, and you end about 200 further away, out of its reach.',
      `The tumble starts 9 ticks after your keys, which go in ${keysWait} from now; until then you can be hit${swingNote}.`,
      'You cannot attack or block until it finishes.',
    ].join(' ');
  } else if (hasTarget) {
    skip('roll_away', 'room', `${Math.round(roomBehind)} of ground behind, needs ${ROLL_ROOM}`);
  }
  // A jump back against a swing up close. It is offered off the enemy's line and with a weapon in the air too, for the
  // model to judge; a regression in games would bring those limits back (the user, 2026-11-08).
  if (downJump) {
    options.jump_back = [
      `The enemy is down. Jump back out of its reach before it gets up: you land about ${carry} away, facing it${profile.hasRanged ? ', where your shot reaches it and its punches do not' : ''}.`,
      'Unlike a run, you land turned toward it and ready.',
    ].join(' ');
  } else if (hasTarget && roomBehind >= carry && nearest <= RUN_OUT_MAX_X) {
    // Benefit first, one caveat. Replayed on 40 recorded asks with the enemy
    // in punching range, the older text (direction, timing, three caveats)
    // was picked at 2, this one at 11 (scratch/jump-back-text-replay.mjs,
    // 2026-10-02); in two games the older one was picked at 0 of 18 asks.
    // Past JUMP_BACK_X too, saying the enemy is already out of punching range.
    options.jump_back = jumpBackFacts();
  } else if (hasTarget && roomBehind >= carry) {
    // The plan jumps only from within RUN_OUT_MAX_X (`jumpBack` in actions.mjs): beyond it the option pressed nothing,
    // 3,618 offers at a downed or airborne enemy once the targetDown hide went (lf2-s4 bug 5).
    skip('jump_back', 'executor', `already ${Math.round(nearest)} away, past the ${RUN_OUT_MAX_X} a jump back starts from`);
  } else if (hasTarget) {
    skip('jump_back', 'room', `${Math.round(roomBehind)} of ground behind, needs the jump's ${carry}`);
  }
  // A plain jump in place and one toward the enemy (council lf2-s8 D7; the user, 2026-11-30, at Firen's fire run against
  // the stage edge: "we should have jumped over fire"). Only jump_back and jump_attack jumped before. Height and time in
  // the air from the fighter's own jump (jump_height, jump_distance, gravity 1.7). A straight-up jump clears the run's
  // body but comes down where the run's ground fire lies (firen_flame frames 50-59 loop for over 100 ticks, Seat C).
  if (hasTarget) {
    const air = Math.round((2 * Math.abs(header.jump_height)) / GRAVITY);
    const peak = Math.round((header.jump_height * header.jump_height) / (2 * GRAVITY));
    const leave = `You leave the ground ${takeoff} ticks after your keys, which go in ${keysWait} from now.`;
    const fire = enemyLaysFire ? ' The burning run leaves fire on the ground along its path, which burns you if you land in it.' : '';
    if (canDo('jump_up')) {
      options.jump_up = `Jump straight up where you stand: you rise about ${peak} and come down on the same spot ${air} ticks later. ${leave}${fire}`;
    }
    if (canDo('jump_over')) {
      options.jump_over = `Jump toward the enemy: you rise about ${peak} and land about ${carry} further on, ${air} ticks later. `
        + `Fighters pass through each other. ${leave}${fire}`;
    }
  }
  options.wait = 'Hold position and do nothing this instant.';

  // An enemy drinking is the one window that pays twice: it cannot answer, and
  // every tick left alone is health back (Rudolf drank from 386 to 500 in one
  // run while Henry waited and shot from 350). With nothing coming at us, the
  // passive answers are closed so the choice is only how to hit it.
  // Gone from v7: the user, 2026-11-08: "i don't want the filter", "i want the model to act aggresively towards an
  // eenmy that's drinking".
  if (closeIdle && options.close_distance) {
    const text = options.close_distance;
    delete options.close_distance;
    options.close_distance = text;
  }

  // Every Defend combo stays on the menu while blocking or with the guard broken, and so does a transform on any
  // frame (cannotStart removed, the user, 2026-11-28/29): the model is told how long its pose lasts
  // (`pose_ticks_left`), and the executor presses on a frame that takes the combo (actions.mjs `comboReady`). The
  // broken-guard case hid 1,033 options in 82 games, none of which could start before the stagger ended (lf2-s3 D4).

  const done = new Set();
  for (const m of profile.moves) {
    const name = m.kind === 'ranged' ? rangedName(m) : m.kind === 'melee' ? meleeName(m) : `special_${label(m)}`;
    if (done.has(name) || !(name in options)) continue;
    done.add(name);
    const line = mpLine(m, mp);
    if (line) options[name] = `${line} ${options[name]}`;
  }

  return options;
}

/**
 * Price line at the start of a paid option: the MP and HP cost, and the MP you have beside the cost (2026-11-25, for
 * the cloud teacher and the "said" student; the "calc" student's copy cuts it, student.mjs). No "MP arrives in T
 * ticks" hint (removed 2026-11-22).
 */
export function mpLine(move, mp = null) {
  const parts = [];
  if (move.mp) {
    parts.push(`MP cost ${move.mp}.${Number.isFinite(mp) ? ` MP you have ${Math.round(mp)}.` : ''}`);
    if (move.allowedWhenShort) parts.push('It still works when MP runs out.');
  }
  if (move.hpCost) parts.push(`HP cost ${move.hpCost}.`);
  return parts.join(' ');
}

/**
 * Point-blank minimum range for projectiles whose first hitting frame spawns strictly
 * ahead of an overlapping enemy's body (~BODY_HALF = 20). Returns rounded gap or null.
 */
function spawnDeadzone(move, myId) {
  if (myId == null || move.kind !== 'ranged' || move.form || !move.spawns?.length) return null;
  const fdata = framesFor(myId);
  if (!fdata?.[move.entry]) return null;
  let f = move.entry;
  const seen = new Set();
  for (let hop = 0; hop < 20 && fdata[f] && !seen.has(f); hop++) {
    seen.add(f);
    const fr = fdata[f];
    for (const op of fr.opoint ?? []) {
      if (!move.spawns.includes(op.oid)) continue;
      const pf = framesFor(op.oid)?.[op.action ?? 0];
      const pit = pf?.itr?.find((i) => i.kind === 0 && (i.injury ?? 0) > 0);
      if (!pit) continue;
      const pLeft = (op.x - (fr.centerx ?? 0)) + (pit.x - (pf.centerx ?? 0));
      const dead = Math.round(pLeft - BODY_HALF);
      return dead >= 10 ? dead : null;
    }
    const next = fr.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    f = next;
  }
  return null;
}

/**
 * What a move is, the same sentences wherever it is offered: its reach and
 * damage by distance, what a hit does and what sets it apart from here (the
 * block question, removed 2026-11-30, had its own one-liners before 2026-10-17). `peers`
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

export function moveFacts(move, { distance = null, depth = 0, profile, peers = [], mp = null, hp = null, myId = null, meterAt = null, asHit = move }) {
  // A utility move (Henry's flute, from the block) says what it does, as on the main menu.
  if (move.kind === 'utility') return [UTILITY_TEXT[move.effect]?.(move, { profile }) ?? UTILITY_TEXT.unknown(move)];
  const ranged = move.kind === 'ranged';
  const total = move.totalDamage ?? move.damage;
  // A3 (housekeeping-1202.md): a shot that weakens hits with the phase it reaches the enemy in, its fall too, so the
  // wind's 55 (fall 60) at mid range reads as a stagger, not the knock-down of its first phase (engine-proofs table).
  const band = ranged && move.falloff && Number.isFinite(distance) ? move.falloff.find((b) => distance <= b.to) : null;
  if (band && band.fall != null && asHit === move) asHit = { ...move, fall: band.fall, damage: band.injury, knocksDown: band.fall > 60 };
  // Past its last band it does not reach the enemy, so nothing is said about this hit on it now (sol's review, 12-02:
  // at 700 the wind said both "beyond its reach" and "knocks it down as it is now"); and the guard cost is the band's
  // (the wind's 20 band costs 16, not the first band's 60).
  const beyond = ranged && move.falloff && Number.isFinite(distance) && !band;
  const guardMove = band?.bdefend != null ? { ...move, bdefend: band.bdefend, breaksGuard: band.bdefend > 60 } : move;
  return [
    ranged ? reachText(move, distance) : `${describeMelee(move)}.`,
    fireText(move, myId, distance),
    runText(move, profile, mp, hp),
    ranged && distance != null ? lineText(move, depth) : '',
    ranged ? fanText(move, distance) : '',
    ranged ? volleyText(move) : '',
    // A move that weakens has its numbers in the bands above.
    // Numbers only: the words (chip to huge) added nothing (the user, 2026-11-04).
    ranged && move.falloff && !move.area ? `Damage is ${move.damage}${peakAt(move)}${volleyDamage(move)}.`
      : ranged ? `Damage is ${move.damage}${firstTicks(move)}${volleyDamage(move)}.`
      // A special of several hits has its sum in `describeMelee`, which the student copy cuts; its own "Damage is N in
      // all." keeps it in the shown copy (legacy and learned cut "Damage is"; lf2-s10 round 2, Seat A).
      : move.shield ? '' // the push's and the field's hits are in its description (A2)
      : move.category === 'special' ? (move.hits > 1 ? `Damage is ${total} in all.` : `Damage is ${total}.`)
      : move.damage ? (move.hits > 1 && total ? `Damage is ${total} in all.` : `Damage is ${move.damage}.`) : '',
    move.shield ? '' : effects(move, beyond ? null : meterAt, asHit),
    // #7 (engine-proofs R3, px.js @906096): a fighter's strike sends a normal ball it touches back at its thrower, unless
    // the hit burns or freezes (effect 2/20); homing, piercing and ball-breaker balls are not sent back. Said on the
    // special's own text, not only the punch's (Woody's cleg sent John's ball back for 55, 22-48-13 tick 955). Last, so
    // the student copy's cut of the move's description (student.mjs LEARNED) still finds "It hits N ticks" after it.
    !ranged && move.category === 'special' && !move.shield && ![2, 20].includes(move.effect)
      ? ballBackText('strike', { by: myId }) : '',
    ballClassText(move),
    ranged && move.homes && move.knocksDown && !move.volley && profile.moves.some((m) => m.kind === 'ranged' && !m.homes && m.volley)
      ? 'It lands one hit per cast: the hit knocks the enemy down, so it cannot pile up hits the way a fast chaining shot does.'
      : '',
    guardText(guardMove),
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
/**
 * The punch against a normal ball that a punch sends back (`ballBack`, from `punchBack`). The hit counts the reply
 * still to come, the same sum the yield uses, so the two numbers compare. Too early, the ball is here before the
 * box; too late, the box is already gone. The verdict is `punchBack`'s, which also knows how long the box stays up.
 */
function punchBallText(move, ball, answerTicks) {
  if (!ball || !Number.isFinite(ball.eta)) return '';
  const hitTicks = ball.hit ?? move.hitTicks ?? move.startupTicks ?? 0;
  const hits = answerTicks + hitTicks;
  const eta = Math.round(ball.eta);
  const when = `It hits in ${hits} ticks; the ball arrives in ${eta}`;
  if (ball.reason === 'too_late') return `${when}, and the punch is over before the ball arrives.`;
  if (ball.reason === 'too_early') return `${when}, and the ball arrives before your punch lands.`;
  if (ball.inTime || ball.reason === 'yield' || ball.reason === 'guard_and_mp') return `${when}, so a punch now sends it back.`;
  return ball.eta >= answerTicks + hitTicks + 1
    ? `${when}, so a punch now sends it back.`
    : `${when}, and the ball arrives before your punch lands.`;
}

function fireText(move, myId = null, distance = null) {
  if (move.kind === 'utility') return '';
  if (move.shield) return ''; // the push's and the field's timings are in its description (A2)
  if (move.kind !== 'ranged' && move.hits > 1 && impactsText(move)) return ''; // each impact's tick is in its description (A4)
  const dead = spawnDeadzone(move, myId);
  // The enemy's distance beside the dead zone, so the two numbers sit in one sentence (2026-11-25; cut from the "calc"
  // student's copy, student.mjs).
  const away = Number.isFinite(distance) ? `; the enemy is ${Math.round(distance)} away` : '';
  const minNote = dead ? ` Misses if overlapping (under about ${dead} away${away}).` : '';
  // A6 (housekeeping-1202.md): a shot's three times from the keys: it leaves (its spawn), its hit is live (the
  // spawn plus the frames it flies with no hit box: John's biscuit 8, Louis's blastpush 6, Freeze's column 16), and,
  // with the enemy in view, about when it gets there (scripts/check-fire-timing.py checks the first two).
  const at = fireTicks(move);
  if (move.kind !== 'ranged') return `It hits ${at} ticks after the keys.${minNote}`;
  // The fire run's hit is Firen's own box, live as the run starts (frame 257); the 4 ticks of lead were the ground
  // fire's. A move with an area (the whirlwind, the explosion, the flame) reaches over its area, not as a point flying
  // at its speed, so no arrival time is given for it (sol's review, 12-02).
  const lead = move.form === 'charge' ? 0 : move.boxlessTicks ?? 0;
  const live = lead > 0 ? `; its hit is live from ${at + lead} ticks` : '';
  const there = Number.isFinite(distance) && move.speed && !move.homes && !move.area && !move.form && (!move.range || distance <= move.range)
    ? ` At the enemy's distance now it gets there about ${at + Math.max(lead, Math.ceil(Math.max(0, distance - (move.spawnAhead ?? 0)) / move.speed))} ticks after the keys.` : '';
  if (move.form === 'charge') return `Its hit is live from ${at} ticks after the keys.${minNote}`;
  return move.speed
    ? `It leaves ${at} ticks after the keys${live}, and flies ${move.speed} a tick.${there}${minNote}`
    : `It ${move.homes ? 'leaves' : 'appears'} ${at} ticks after the keys${live}.${minNote}`;
}

/**
 * Its ball's class, in the words the enemy's move list uses (`enemykit.mjs`):
 * what it does to an enemy ball it meets (`clashOf` in profile.mjs) and to a
 * punch or kick. Frame 31 is a ball's rebound: most spawn a copy of
 * themselves facing back, and Deep's ball just vanishes.
 */
// A8: each class with what it does to the others, as the enemy's lines say (interaction table, engine-proofs B1-B4, S1).
// The tag ends in a full stop: neon-plan's data builders match "Normal ball.", "Piercing ball.", "Ball-breaker.".
const CLASH_TEXT = {
  all: 'Ball-breaker. It wipes out any ball or thrown weapon it meets and flies on, except another ball-breaker, which vanishes with it; it breaks an ice column and flies on.',
  shots: 'Piercing ball. It goes through normal balls and thrown weapons, wiping them out; a ball-breaker wipes it out, and another piercing ball vanishes with it; it breaks an ice column and flies on.',
};
/**
 * A8 (housekeeping-1202.md): what a strike or a held weapon's swing does to a normal ball it touches, read from the
 * interaction table (interactions.mjs `meet`, engine-proofs B5, M2, M3) rather than written per case: a fist sends it
 * back and Deep's vanishes; Freeze's fist and the ice sword send it back as ice, Deep's included, and Firen's as fire;
 * Dennis's chasing ball comes back and homes in on the thrower.
 */
function ballBackText(what, { by = null, held = null } = {}) {
  const ours = { kind: 'strike', effect: 0, by, ...(held != null ? { held } : {}) };
  const on = (id) => meet(ours, { kind: 'ball', cls: 'normal', id }).theirs;
  const turned = on(207) === 'turned_sent_back';
  const deep = on(DEEP_BALL), firen = on(FIREN_BALL), chaser = on(CHASER);
  const but = [
    deep === 'stops' ? "Deep's vanishes" : deep === 'turned_sent_back' && !turned ? "Deep's comes back as ice" : deep === 'turned_sent_back' ? "Deep's too" : '',
    turned && firen === 'sent_back' ? "Firen's comes back as fire" : '',
    chaser === 'sent_back_homes' ? "Dennis's chasing ball comes back and homes in on the thrower" : '',
  ].filter(Boolean);
  return `Its ${what} sends a normal ball it touches back at the thrower${turned ? ', turned to ice' : ''}${but.length ? ` (${but.join('; ')})` : ''}.`;
}

function ballClassText(move) {
  if (CLASH_TEXT[move.clash]) return CLASH_TEXT[move.clash];
  if (move.form || !firesBall(move)) return '';
  // The ice exceptions (B6, B7; sol's review, 12-02): Freeze's ice ball flies on through the balls it turns to ice,
  // and an enemy ice ball turns ours to ice and sends it back.
  const id = move.spawns?.[0];
  if (id === ICE_BALL) return 'Normal ball. It flies on through an enemy normal ball, which turns to ice and flies back at its thrower (Firen\'s fire ball and it wipe each other out); a thrown weapon and it wipe each other out; a piercing ball or a ball-breaker wipes it out and flies on.';
  return 'Normal ball. It and an enemy normal ball or thrown weapon wipe each other out; a piercing ball or a ball-breaker wipes it out and flies on.'
    + (ICE_TURNS.has(id) ? ' An enemy ice ball flies on through it and turns it to ice, sending it back at you.' : '');
}

/**
 * How far a projectile carries, and what it would do from here. A move with no
 * range keeps its hit at any distance; one that weakens is described band by
 * band, which is what separates Henry's blastpush (80, but only up close) from
 * his super arrow (50 at any distance) once they are side by side.
 */
function reachText(move, distance) {
  // A jump attack that fires (Henry's air arrow, `j+a`) is fired from the air, not from where you stand.
  const from = move.input === 'j+a' ? 'Jump and fire from the air' : 'Attack from where you stand';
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
  // A3: a shot whose hit changes in flight with no distance bands (Rudolf's star: 25 for its first 2 ticks, then 22;
  // Dennis's chaser 65 for 3, then 40: sol's review, 12-02, it said "the same damage at any distance").
  const ph = (move.phases ?? []).filter((p) => p.injury > 0);
  const phased = ph.length > 1 ? `: ${ph[0].injury} in its first ${ph[0].until - ph[0].from} ticks out, then ${ph.slice(1).map((p) => p.injury).join(', then ')}` : '';
  if (move.homes) {
    return phased ? `${from}. It flies until it hits and steers itself to the enemy so it needs no lining up${phased}.`
      : `${from}. It flies until it hits, steers itself to the enemy so it needs no lining up, and does the same damage at any distance.`;
  }
  if (!move.falloff && ph.length > 1) {
    return `${from}. It flies until it hits: ${ph[0].injury} in its first ${ph[0].until - ph[0].from} ticks out, then ${ph.slice(1).map((p) => p.injury).join(', then ')}.`;
  }
  if (!move.falloff) return `${from}. It flies until it hits and does the same damage at any distance.`;
  const [first, ...rest] = move.falloff;
  // A3: each band's fall too, since the fall decides knock-down, dizzy or stagger (Henry's wind: 80 fall 70, then 55
  // fall 60, 20 fall 40, 5 fall 20).
  const fallOf = (b) => (b.fall != null && new Set(move.falloff.map((x) => x.fall)).size > 1 ? ` (fall ${b.fall})` : '');
  const bands = [`${first.injury}${fallOf(first)} within about ${first.to}`, ...rest.map((b) => `${b.injury}${fallOf(b)} to about ${b.to}`)].join(', ');
  const now = distance === null ? null : damageAt(move, distance);
  // A move whose bands rise and then fall reads "changes" rather than "drops".
  const most = Math.max(...move.falloff.map((b) => b.injury));
  const drops = first.injury === most;
  return [
    `${from}. Its damage ${drops ? 'drops' : 'changes'} with distance: ${bands}, and nothing past that.`,
    now === null ? ''
      : now > 0 && now !== most ? `At the enemy's distance now it hits for ${now}.`
      : now === 0 ? 'The enemy is beyond its reach now.'
      : '',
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
 * for Julian and Knight). Whether it knocks the enemy down is said once, by
 * `effects` from the fall meter as the hit lands; said here as well from the
 * first hit's fall, it contradicted a move of several hits: Davis's many_punch,
 * Dennis's many_foot and Louis's 1000foot read "Its hits add up to knock the
 * enemy down" and "but does not knock it down" side by side (lf2-s7 D4).
 */
function painText(move, arrive, pain, profile, wait = 0) {
  if (arrive == null || !pain) return '';
  const superPunch = move.input === 'a' && move.name !== 'super_punch'
    && profile.moves.find((m) => m.name === 'super_punch' && m.input === 'a');
  const lands = arrive > pain.left ? 'It recovers before this lands.'
    : `${keysIn(wait, true)} and this lands ${Math.round(arrive) - wait} ticks after them, before it recovers.`;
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
  // A5 (housekeeping-1202.md): every move says its guard cost, 0 included (it printed only where a fighter's moves
  // differed, so Louis's blastpush, Freeze's ball and John's biscuit said nothing), per hit for a multi-hit move, and
  // what a block of a fresh guard does: px.js adds each blocked hit's cost to the meter, which drops 1 a tick, and
  // breaks the block once it is over 30; a hit over 60 goes through; a blocked hit does a tenth of its damage, the one
  // that breaks the block too (engine-proofs G1, G2, G6).
  const b = move.bdefend ?? 0;
  const per = move.hits > 1 && move.hitGuard?.length === move.hits ? move.hitGuard : null;
  if (per) {
    const at = move.hitAt?.length === per.length ? move.hitAt : per.map(() => 0);
    let meter = 0, broke = 0, through = 0;
    for (let i = 0; i < per.length && !broke && !through; i++) {
      if (per[i] > 60) { through = i + 1; break; }
      // It falls 1 a tick, not during the 5 ticks the blocker is frozen after each blocked hit (LEDGER).
      if (i > 0) meter = Math.max(0, meter - Math.max(0, at[i] - at[i - 1] - 5));
      meter += per[i];
      if (meter > GUARD_BREAK) broke = i + 1;
    }
    const nth = (k) => (k === per.length ? 'last' : ORDINAL[k - 1] ?? `${k}th`);
    const list = `${per.slice(0, -1).join(', ')} and ${per.at(-1)}`;
    const then = through ? `its ${nth(through)} hit goes through a block`
      : broke ? `a fresh block holds until its ${nth(broke)} hit, which breaks it and staggers the enemy`
      : 'a fresh block holds through all of them';
    return `Guard cost per hit ${list} (${per.reduce((x, y) => x + y, 0)} in all): ${then}; a blocked hit does a tenth of its damage.`;
  }
  if (move.breaksGuard) return `Guard cost ${b}.`; // "Goes through a block." is in its effects
  if (b > GUARD_BREAK) return `Guard cost ${b}: if the enemy blocks it with a fresh guard, the block breaks and the enemy staggers; the blocked hit still does a tenth of its damage.`;
  const ticks = (move.volley?.shots ?? []).map((s) => s.tick);
  const gaps = ticks.slice(1).map((t, i) => t - ticks[i]).filter((g) => g > 0);
  if (b > 0 && gaps.length && GUARD_AFTER_HIT - Math.max(...gaps) + b > GUARD_BREAK) {
    return `Guard cost ${b} a shot: a fresh block holds; once a shot lands, the next blocked one breaks the block. A blocked shot does a tenth of its damage.`;
  }
  return b > 0 ? `Guard cost ${b}: a fresh block holds, and the blocked hit does a tenth of its damage.`
    : 'Guard cost 0: a block costs the guard nothing, and the blocked hit does a tenth of its damage.';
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

/**
 * A9 (housekeeping-1202.md): a fan of copies from one press (Henry's five arrows, Rudolf's five stars), from px.js's
 * spawn loop: copy u of S drifts off the line at 10u/(S-1) - 5 a tick and flies that much slower. With the enemy in
 * view, how far off the line the drifting ones are when they have come as far as the enemy. Text only; teaching it
 * waits for games with two enemies (the owner, 12-02: "Text only, test later").
 */
function fanText(move, distance) {
  const n = move.fan, v = move.speed;
  if (!(n > 1) || !v) return '';
  const drifts = [...new Set(Array.from({ length: n }, (_, u) => Math.abs(10 * u / (n - 1) - 5)))].sort((a, b) => a - b);
  const fmt = (x) => String(Math.round(x * 10) / 10);
  const side = drifts.filter((d) => d > 0).map((d) => `two drifting ${fmt(d)} a tick off it, one each way, at ${fmt(v - d)} forward`);
  // Counted from where the arrows appear (`spawnAhead`), not from the fighter's centre.
  const run = Number.isFinite(distance) ? Math.max(0, distance - (move.spawnAhead ?? 0)) : 0;
  const off = run > 0
    ? ` As they come level with the enemy now, those are about ${drifts.filter((d) => d > 0).map((d) => Math.round(d * run / (v - d))).join(' and ')} off your line.` : '';
  return `Each press fires a fan of ${n}: ${drifts[0] === 0 ? `one straight along your line at ${fmt(v)} a tick, ` : ''}${side.join(', and ')}.${off}`;
}

function volleyText(move) {
  const v = move.volley;
  // Only for a special, which the executor repeats (`repeats` in actions.mjs). A plain attack's chain (Rudolf's 2nd
  // and 3rd stars) is never pressed: its text promised 3 stars that never came (lf2-s5). The model's own choice of
  // how many waits for the repeat design (lf2-s6 D1/D5).
  if (!v || move.category !== 'special') return '';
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
// One hit's result by the game's fall rule (px.js): its fall (20 when the data has none) goes on the enemy's fall
// meter, which drops 1 a tick; over 60 knocks down, over 40 dizzies, less staggers. With the enemy in view, `meterAt`
// is its meter as the hit lands and the sentence is about this hit now (the user, 2026-11-30: how a dizzy comes
// about); without it, about a fresh enemy. "Only staggers a fresh enemy; it goes down after a second quick hit" was
// on every single-hit move under fall 61: Henry's arrows (fall 60) dizzy a fresh enemy, a punch (20) takes three.
const KNOCKS = 'which stops its attack and buys time';
/**
 * Several hits in turn on the meter (px.js): each adds its fall; over 60 knocks down and the rest miss; otherwise the
 * meter is set to the band it reached (60 dizzy, 40 or 20 staggered) and drops 1 a tick to the next hit.
 */
function hitsOnMeter(move, meter) {
  const falls = move.hitFalls ?? [];
  let m = meter;
  for (let i = 0; i < falls.length; i++) {
    if (i > 0) m = Math.max(0, m - ((move.hitAt?.[i] ?? 0) - (move.hitAt?.[i - 1] ?? 0)));
    m += falls[i];
    if (m > 60) return { down: i + 1 };
    m = m > 40 ? 60 : m > 20 ? 40 : 20;
  }
  return { down: 0, dizzy: m === 60 };
}
const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
function hitOutcome(move, meterAt) {
  const fall = move.fall || 20;
  if (meterAt != null && move.hits > 1 && move.hitFalls?.length) {
    const r = hitsOnMeter(move, meterAt);
    // "Its 4 hits knock it down with the last": the frames don't say whether a hit is a punch or a kick, so hits.
    const n = move.hitFalls.length;
    return `On the enemy as it is now, its ${n} hits ${r.down ? `knock it down with the ${r.down === n ? 'last' : ORDINAL[r.down - 1] ?? `${r.down}th`}, ${KNOCKS}`
      : r.dizzy ? 'leave it dizzy' : 'only stagger it'}.`;
  }
  if (meterAt != null && !(move.hits > 1)) {
    const m = meterAt + fall;
    return `On the enemy as it is now, its hit ${m > 60 ? `knocks it down, ${KNOCKS}` : m > 40 ? 'dizzies it' : 'only staggers it'}.`;
  }
  if (fall > 60) return `Knocks the enemy down in one hit, ${KNOCKS}.`;
  if (fall > 40) return 'Dizzies a fresh enemy in one hit; another quick hit knocks it down.';
  if (fall > 20) return 'Staggers a fresh enemy; a second quick hit dizzies it.';
  if (fall >= 14) return 'Staggers a fresh enemy; a third quick hit dizzies it.';
  return 'Staggers, and adds little toward a dizzy or a knock-down.';
}
const effects = (move, meterAt = null, asHit = move) => [
  meterAt != null && (asHit.hits > 1 ? asHit.hitFalls?.length : true) && !(asHit.element === 'ice' && !asHit.knocksDown)
    ? hitOutcome(asHit, meterAt)
    : move.hits > 1
    ? (move.knocksDown ? 'Its hits add up to knock the enemy down, which stops its attack and buys time.'
      : 'Its hits stagger a fresh enemy but do not add up to knock it down.')
    : move.element === 'ice' && !move.knocksDown ? ''
    : hitOutcome(move, meterAt),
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
  return `The enemy is ${airTicks} ticks into a jump and lands in ${landTicks ?? Math.max(0, JUMP_AIR_TICKS - airTicks)}; `
    + `${keysIn(wait)} and this leap hits ${move.hitTicks ?? move.startupTicks} ticks after them.`;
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
function swing(weaponId, myId = null) {
  const hit = weapons[weaponId]?.attacks;
  if (!hit?.normal) return null;
  const run = hit.run?.injury;
  // B5: its own frames' timing and its hit's fall and guard cost (the weapon's strength entry), not the punch's.
  const span = myId != null ? swingSpan(myId, weaponId) : null;
  return { damage: `${hit.normal.injury}${run && run !== hit.normal.injury ? ` (${run} on the run)` : ''}`,
           freezes: hit.normal.effect === 3, fall: hit.normal.fall ?? 20, bdefend: hit.normal.bdefend ?? 0, hitTicks: span?.hit ?? null };
}

/**
 * One option per move: a move listed twice under the same name and keys (the punch's two frames, 60 and 65) is
 * listed once, the ordinary attack's frame first, else the cheapest and fastest. Until 2026-11-29 moves were collapsed
 * to one per (damage tier, MP tier) and capped at 4 melee and 3 shots, which dropped different moves that shared a
 * tier: LouisEX's dash attack in all 21 cases, Henry's air arrow under his shot (lf2-s3 D6).
 */
function dedupe(moves, basicEntry) {
  const byMove = new Map();
  const first = (m) => (m.entry === basicEntry ? 0 : 1);
  for (const m of [...moves].sort((a, b) => first(a) - first(b) || a.mp - b.mp || a.startupTicks - b.startupTicks)) {
    const key = `${m.name}/${m.input}`;
    if (!byMove.has(key)) byMove.set(key, m);
  }
  return [...byMove.values()].sort((a, b) => (b.damage ?? 0) - (a.damage ?? 0));
}

/** A readable option name: the frame's own name, else the input that reaches it. */
export const label = (move) => (move.name ?? `${move.input}_${move.entry}`).replace(/[^a-z0-9_]+/gi, '_');

// Every strike says how far it reaches (its travel included), so the distance
// in the state tells whether it lands: with only "the enemy is out of its
// reach" to go on, elephant 9b and mammoth 27b punched from 300 away in 85% and
// 78% of 40 asks once that sentence was taken out (scenario bench, 2026-11-01).
function describeMelee(move) {
  // A4: a plain attack of several hits gives each impact too (Rudolf's heavy punch: 10, 10, then 65; sol's review, 12-02:
  // it said "Damage is 10" and lost its timing).
  const reach = move.reach ? `, reaching about ${move.reach}` : '';
  const plain = `${reach}${move.hits > 1 ? impactsText(move) ?? '' : ''}`;
  if (move.name === 'dash_attack') return `Dash in and attack, which commits you to the movement${plain}`;
  if (move.name === 'run_attack') return `Run in and attack, closing distance with the hit${plain}`;
  if (move.name === 'jump_attack') return `Jump straight up and attack on the way down${plain}`;
  if (move.name === 'super_punch') return `Throw the heavy punch${plain}`;
  if (move.name === 'punch') return `Punch from where you stand${plain}`;
  if (move.category !== 'special') return `Use ${move.name ?? 'the move'}${plain}`;
  // A special is told by what its frames do (`strikeOf` in profile.mjs): the
  // frame names ("c_foot", "Fj_247") said nothing.
  if (move.shield) {
    // A2 (housekeeping-1202.md): the push and the field are two events with their own timing and hit (engine-proofs
    // F1-F4; `framechain.py john 270`): the push lands 4 ticks after the keys, the field forms at 12 (frame 278).
    const sh = move.shield;
    const each = [...new Set(move.hitDamages ?? [])].length === 1 ? `${move.hits} hits of ${move.hitDamages[0]}` : `${move.hits} hits for ${move.totalDamage}`;
    const push = move.hits > 1 ? each : `a hit of ${move.totalDamage}`;
    const pushFall = move.hitFalls?.length ? ` (fall ${Math.max(...move.hitFalls.map((f) => f || 20))})` : '';
    const forms = sh.formsAt != null ? `${sh.formsAt} ticks after the keys a force field forms${sh.ahead ? ` about ${sh.ahead} ahead of where you stand` : ''}` : 'Then a force field forms in front of you';
    return `Push out at the enemy in front of you: ${push}${pushFall}, the first ${move.hitTicks} ticks after the keys. `
      + `${forms} and stays ${sh.ticks} ticks: an enemy that walks into it is hit for ${sh.damage}${sh.fall ? ` (fall ${sh.fall})` : ''}`
      + `${sh.knocksDown ? ' and knocked down' : ''}, and a block takes that hit at a tenth with no guard cost; an enemy ball that flies into it is`
      + ` sent back at them (Dennis's chaser comes back and homes in on them), except Deep's ball and Henry's super arrow, which vanish in it;`
      + ' a ball-breaker vanishes; a thrown weapon is knocked out of the air and falls harmless';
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
    move.hits > 1 ? (impactsText(move) ?? `, hitting up to ${move.hits} times for ${move.totalDamage} in all`) : '',
    move.held ? `; ${heldText(move)}` : ''].join('');
}

/**
 * A4 (housekeeping-1202.md): each impact of a multi-hit move, its damage, fall and tick from the keys, runs of equal
 * hits grouped: Davis's many_punch "25 at ticks 2, 9 and 18 (fall 1 each), then 25 at tick 29 (fall 70)". They land
 * only while contact holds, hence "if each connects". The total alone ("4 times for 100") hid that the knock-down is
 * the last hit's.
 */
function impactsText(move) {
  const d = move.hitDamages ?? [], f = move.hitFalls ?? [], at = move.hitAt ?? [];
  if (d.length !== move.hits || f.length !== d.length || at.length !== d.length) return null;
  const groups = [];
  d.forEach((dmg, i) => {
    const fall = f[i] || 20, last = groups.at(-1);
    if (last && last.dmg === dmg && last.fall === fall) last.ticks.push(at[i]);
    else groups.push({ dmg, fall, ticks: [at[i]] });
  });
  const list = (t) => (t.length === 1 ? `tick ${t[0]}` : `ticks ${t.slice(0, -1).join(', ')} and ${t.at(-1)}`);
  const parts = groups.map((g) => `${g.dmg} at ${list(g.ticks)} (fall ${g.fall}${g.ticks.length > 1 ? ' each' : ''})`);
  return `, hitting up to ${move.hits} times if each connects: ${parts.join(', then ')}, counted from the keys`;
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
/**
 * The punch that ends a hold: after it frame 121 lets go at once, so from its
 * start the throws and the transform can no longer happen and the menu leaves
 * them out (the user, 2026-11-05: a fixed rule of the menu, like the plain
 * arrow from the block). 5 punches in 116 of 119 holds since 2026-10-29.
 */
const HOLD_LAST_PUNCH = 5;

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
/** A hold's catch cpoint and its punch and throw damage, from the catcher's frames; null for a fighter with no hold. */
function holdHits(frames) {
  const grip = Object.values(frames ?? {}).flatMap((f) => (f.name === 'catching' ? f.cpoint ?? [] : []))
    .find((c) => c.kind === 1 && (c.aaction || c.taction));
  if (!grip) return null;
  // The first value of `key` on a held cpoint along the move a cpoint action starts.
  const along = (from, key) => {
    for (let n = Math.abs(from), hop = 0; frames[n] && hop < 6; n = frames[n].next, hop++) {
      const v = frames[n].cpoint?.find((c) => c.kind === 1)?.[key];
      if (v > 0) return v;
    }
    return null;
  };
  // Ticks a punch takes, from its first frame back to the frame that takes the next one (Davis 11, Henry 10): the
  // menu said "about 11" for everyone (lf2-s4 bug 9).
  let every = 0;
  for (let n = Math.abs(grip.aaction ?? 0), hop = 0; grip.aaction && frames[n] && hop < 6; hop++) {
    every += (frames[n].wait ?? 0) + 1;
    n = frames[n].next;
    if (frames[n]?.cpoint?.some((c) => c.kind === 1 && c.aaction)) break;
  }
  return { grip, punch: grip.aaction ? along(grip.aaction, 'injury') : null,
           thrown: grip.taction ? along(grip.taction, 'throwinjury') : null, every: every || null };
}

/**
 * A11 (housekeeping-1202.md): whether the hold still allows a move that is keyed on the idle grip (frame 121) for
 * `ticks` ticks, by the hold's timer (engine-proofs H1-H3): the current punch's frames take their decrease each tick
 * until the grip, and each tick on the grip takes its own; under 0 on the grip lets go. A throw needs 1 tick there,
 * Rudolf's D J A about 5. Null when the timer is not read (a recorded ask), and the punch count decides as before.
 */
export function holdAllows(frames, { timer, frame, waiting = 0 }, ticks) {
  if (timer == null || frame == null || !frames?.[frame]) return null;
  const dec = (f) => Math.abs(f?.cpoint?.find((c) => c.kind === 1)?.decrease ?? 0);
  const idle = Object.values(frames).find((f) => f.cpoint?.some((c) => c.kind === 1 && c.decrease < 0 && (c.aaction || c.taction)));
  if (!idle) return null;
  let left = timer, n = frame;
  for (let hop = 0; frames[n] && frames[n] !== idle && hop < 6; hop++) {
    const f = frames[n];
    left -= dec(f) * Math.max(0, (f.wait ?? 0) + 1 - (hop === 0 ? waiting : 0));
    n = f.next;
  }
  return left - dec(idle) * ticks >= 0;
}

export function gripOptions(frames, header = null, enemies = 1, { mp = 0, me = null, held = null, frame = null, turned = false, punches = 0, timer = null, waiting = 0 } = {}) {
  const hits = holdHits(frames);
  if (!hits) return {};
  const { grip } = hits;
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
  const { punch, every } = hits;
  if (grip.aaction) {
    options.punch_held = `Punch the enemy you hold,${punch ? ` ${punch} a punch,` : ''} about ${every} ticks each.`;
    // A1 (housekeeping-1202.md): the hold ends on its timer, not on a punch count (engine-proofs H1-H3), so "the 5th
    // punch ends the hold" went; the timer is a Fact School fact (D13).
  }
  // A11: by the timer when it is read (an early 5th punch can still be followed by a throw; a slow 4th may not), else
  // by the punch count.
  const throwOk = holdAllows(frames, { timer, frame, waiting }, 1) ?? punches < HOLD_LAST_PUNCH;
  const turnOk = holdAllows(frames, { timer, frame, waiting }, 5) ?? punches < HOLD_LAST_PUNCH;
  if (grip.taction && throwOk) {
    const { thrown } = hits;
    const far = lands(grip.taction);
    const landing = far && thrown ? `It takes ${thrown} on landing about ${far} away`
      : far ? `It lands about ${far} away` : thrown ? `It takes ${thrown} on landing` : 'It lands';
    // A1: no worked-out totals ("four punches and then a throw deal 90"): the numbers are the punch's and the throw's,
    // and the model adds them up (the owner, 12-02: facts, not answers).
    const others = enemies > 1 ? ' On the way its body hits any other fighter it meets.' : '';
    const text = (way) => `Throw the enemy you hold ${way}, as soon as the current punch ends. ${landing} and stands up about 55 ticks after the throw; you can act again after 8 ticks.${others}`;
    options.throw_forward = text('the way you face');
    options.throw_backward = text('behind you');
  }
  // Rudolf's D J A in the hold (`holdTransform`): the enemy is thrown and he
  // plays it at once. Only on the neck-hold frames, and not while already
  // turned into another fighter, when D J A only turns him back. It goes at
  // once, whichever punch it is picked at. Offered short of its MP as well,
  // like every special, with the MP line saying so; it was held back below
  // 150 MP until the user asked for no special treatment (2026-11-05).
  const into = holdTransform(frames);
  if (into && held && !turned && turnOk && (frame == null || NECK_HOLD.has(frame))) {
    const text = `Throw the enemy you hold now and turn into ${held.name} at once: you fight with its moves until you turn back.`
      + formText(held, me, { lead: `As ${held.name}`, turned: true });
    // v7 says first that the turn repeats at no MP (the user, 2026-11-08: "agreed").
    const again = `After this, turning into ${held.name} again costs no MP.`;
    // The generic short line says you stand and wait for the MP; in a hold the
    // frame never starts and the punches go on until the hold ends.
    const cost = mpLine({ mp: into.mp }, mp);
    options.turn_into_held = `${again} ${cost} ${text}`;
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
  && (me?.frame === FLIP_LANDING || ROWING.map((n) => frames?.[n]?.next).includes(me?.frame)
    // A plain jump's air frame lasts the whole jump: its keys go in only in the last 3 ticks before the crouch, inside
    // the engine's key buffer, not as soon as the answer lands mid-air (lf2-s10 round 2, Seat A).
    || (me?.frame === 212 && (landsIn(me) ?? Infinity) <= 3));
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
 * Since v5 only the flip carries the edge sentence.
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
    options.stay_down = `${options.stay_down} For about ${GET_UP_SAFE} ticks after you get up, nothing can hit you.`;
  }
  return options;
}

/**
 * The landing crouch's own moves after a flip (frame 215): Defend there rolls and an arrow with Jump dashes (px.js
 * reads both on the crouch), the only moves that start before the crouch ends. Offered beside the normal menu while
 * the flip rows, asked mid-air so the answer lands before the crouch (lf2-s7; the user, 2026-11-30: the crouch is a
 * follow-up window like a ball chain's). A normal answer starts once the crouch is over.
 *
 * Every one is offered on every flip, with its facts; until 11-30 each needed a reason in the state (a shot on our
 * line, an attack in reach, a vulnerable enemy), from an older model that stood on all 141 asks offered all three
 * alone (2026-10-30), when the landing menu was the whole question. Menu filters hide only what cannot be done (the
 * user, 2026-11-29). 20 of 267 flips in the 82 games of 11-22..26 were hit in the crouch by a ball or weapon, which
 * only these moves could have avoided.
 *
 * The roll goes the way the fighter faces: toward the enemy after a hit from the front, away from it after one from
 * behind (scratch/flip-test.mjs --behind, 8 of 8). Julian's and Knight's roll frames have a body, so theirs can be hit.
 */
export function landingOptions(frames, arena) {
  const options = {};
  const near = arena?.threats?.[0] ?? null;
  const roll = rollOf(frames);
  const shot = arena?.flying?.find((i) => i.aligned && !ballSpent(i));
  if (roll.ok) {
    const way = !near ? 'the way you face' : near.infront ? 'toward the enemy, the way you face' : 'away from the enemy, the way you face';
    const what = shot && ((shot.energy && ballNow(shot)) || plainName(shot.name)).replace(/^an? /, 'the ').replace(/^(?!the |[A-Za-z]+'s )/, 'the ');
    options.land_roll = roll.unhit === roll.all
      ? `Roll ${way} as you land. Nothing can hit you while you roll${what ? `, ${what} flying at you included` : ''}.`
      : `Roll ${way} as you land. You can be hit while you roll.`;
  }
  const header = headerFor(arena.me?.name);
  const dash = header && Math.round((header.dash_distance * 2 * Math.abs(header.dash_height)) / GRAVITY / 10) * 10;
  if (dash) {
    // No "out of reach of the attack" verdict: it ignored when the hit lands and the stage edge (lf2-s10, Seat C). The
    // dash's carry is the fact; the enemy's attack and reach are in the state.
    options.land_dash_away = `Dash away from the enemy as you land. The dash carries you about ${dash}.`;
    options.land_dash_toward = `Dash toward the enemy as you land. The dash carries you about ${dash}.`;
  }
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

/** A move's family by its frames' name: Davis's ball1 to ball4 and Deep's blast to blast3 are rounds of one move. */
const family = (name) => String(name ?? '').replace(/\d+$/, '');
/**
 * The follow-ups of the window ahead (`nextWindow` in frames.mjs), one option each, `then_<frame name>`: another round
 * of a ball chain, many_punch into singlong, a hold's specials (lf2-s7; the user, 2026-11-30: "an attack in that
 * window is a follow up rather than a regular attack"). Each says when its window opens and how long it stays, what
 * it goes into and what it costs; the executor presses its keys only inside the window, on this answer
 * (actions.mjs). `skip` drops links another option already covers (Rudolf's turn in a hold).
 */
/**
 * What a follow-up round's strike can reach, from its frames: the most fall among its hits and how high its hit boxes
 * go above the ground (default_centery less the box's top). Null for a round with no hit of its own (a ball round's
 * hit is its ball's).
 */
function roundStrike(frames, to, centery) {
  // Per hit box: its fall and how high it reaches. The height said against a falling enemy is that of the hits strong
  // enough to touch it (fall over 40), not of the round's highest box whatever its fall (lf2-s10, Seat C).
  const hits = [];
  for (let id = to, n = 0; frames[id] && n < 12; n++) {
    const f = frames[id];
    // One hit per frame with a strike box (several boxes on a frame are one hit), its strongest fall and highest reach.
    const boxes = (f.itr ?? []).filter((it) => it.kind === 0);
    if (boxes.length) hits.push({ fall: Math.max(...boxes.map((it) => it.fall ?? 20)), top: Math.max(...boxes.map((it) => centery - (it.y ?? 0))) });
    // A round that throws: its hit is its ball's. The ball's own strike boxes give the fall (lf2-s10 round 2, Seat A:
    // ball rounds said nothing to a falling enemy, and Davis's fall-20 balls were offered as if they could touch it).
    if (f.opoint?.length) {
      const falls = [];
      for (const o of f.opoint) {
        const of = framesFor(o.oid);
        for (let a = o.action ?? 0, n = 0; of?.[a] && n < 20; n++) {
          for (const it of of[a].itr ?? []) if (it.kind === 0) falls.push(it.fall ?? 20);
          const next = of[a].next;
          if (typeof next !== 'number' || next <= 0 || next >= 999 || next === a) break;
          a = next;
        }
      }
      return falls.length ? { falls: [Math.max(...falls)], fall: Math.max(...falls), top: null, ball: true } : null;
    }
    if (f.next === 999 || f.next <= 0) break;
    id = Math.abs(f.next);
  }
  if (!hits.length) return null;
  const strong = hits.filter((h) => h.fall > 40);
  return { falls: hits.map((h) => h.fall), fall: Math.max(...hits.map((h) => h.fall)),
    top: Math.max(...(strong.length ? strong : hits).map((h) => h.top)) };
}

export function followUpOptions(frames, win, { profile = null, skip = new Set(), enemy = null, centery = 79 } = {}) {
  const options = {};
  if (!win) return options;
  for (const link of win.links) {
    const { key, to } = link;
    // Each link by its own frame and timing (lf2-s9): a later link is not timed by an earlier one's frames.
    const here = frames[link.frame ?? win.frame];
    const startsIn = link.startsIn ?? win.startsIn, lasts = link.lasts ?? win.lasts;
    const hold = here?.state === 9;
    const target = frames[to];
    if (!target || skip.has(key)) continue;
    const name = `then_${linkName(frames, link, win.all ?? win.links)}`;
    if (name in options) continue;
    const again = family(target.name) === family(here.name);
    const move = profile?.moves?.find((m) => m.entry === to);
    const what = again ? `Another round of ${plainMove(family(here.name))}` : `Go on into ${plainMove(target.name)}`;
    const when = hold ? 'while you hold the enemy'
      : startsIn > 0 ? `as its follow-up frames come up, in ${startsIn} ticks for ${lasts}`
        : `while its follow-up frames are up, ${lasts} more tick${lasts === 1 ? '' : 's'}`;
    const cost = target.mp > 0 ? `MP cost ${target.mp % 1000}.` : target.mp < 0 ? `MP cost ${-target.mp % 1000}, taken as it plays.` : 'Costs no MP.';
    // A round that runs on by itself into a paid frame (Dennis's last ball, 262, goes back to 235): px.js charges a
    // frame's MP when a key leads there and only a negative MP when `next` does, so that round comes at no MP.
    const loops = runsIntoPaid(frames, to);
    // A strike round against an enemy in the air from the last hit: whether its hit can touch a falling body, and
    // how high it reaches against how high the enemy is (Deep's D>A rounds after the first swing under a body the
    // first launched with dvy -17: 4 hits in 84 later rounds, scratch/deep-sword-repeats.mjs; council lf2-s8 B).
    const strike = enemy && (enemy.doing === 'falling' || enemy.doing === 'in_the_air') ? roundStrike(frames, to, centery) : null;
    const above = strike && strike.top != null && enemy.height != null && enemy.height > strike.top
      ? `The enemy is about ${Math.round(enemy.height)} up, above the ${Math.round(strike.top)} this round's strike reaches.` : '';
    options[name] = [`${what}, ${when}.`, move?.damage ? `Damage is ${move.totalDamage ?? move.damage}.` : '', cost,
      loops ? `It then runs on by itself into ${plainMove(family(loops.name))}'s first round again, at no MP.` : '',
      strike ? fallingFact(strike.falls, enemy.doing, enemy.landsIn) : '', above].filter(Boolean).join(' ');
  }
  return options;
}
const plainMove = (name) => String(name).replace(/_/g, ' ');
/** The first frame past `from`, along `next` alone, that costs MP: reached that way the game doesn't charge it. */
function runsIntoPaid(frames, from) {
  for (let id = frames[from]?.next, hop = 0; frames[Math.abs(id)] && id !== 999 && id > 0 && hop < 30; hop++) {
    const f = frames[id];
    if (f.mp > 0) return f;
    id = f.next;
  }
  return null;
}
