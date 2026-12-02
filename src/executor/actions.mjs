/**
 * Turns a chosen option into keys.
 *
 * Options come out of `src/state/options.mjs` as names Jev picked between. An
 * option the executor cannot actually carry out would quietly corrupt the
 * experiment — the answer gets recorded and the action never happens — so
 * `planAction` returns `null` for anything unsupported and the loop drops those
 * options before the question is built.
 *
 * Two kinds of action come back. A **stance** is continuous and re-evaluated
 * every tick, because walking toward a target that is itself moving is not a
 * fixed key sequence. A **burst** is a timed sequence that owns the keyboard
 * until it finishes, because a special move is four presses with gaps between
 * them and re-deciding halfway would just cancel it.
 */

import { P4_KEYS } from './keyboard.mjs';
import { doing, unhittable, inSight, airborne } from '../state/arena.mjs';
import { REACH_SLACK, reachGap, BODY_HALF, dashBand, takesCombo, holdTransform, nextWindow, findLink } from '../lf2data/frames.mjs';
import { framesFor, profileFor, headerFor, REELING } from '../lf2data/tables.mjs';
import { swingSpan } from '../lf2data/swing.mjs';
import { label, LONG_LEAP_TICKS, canFlip } from '../state/options.mjs';
import { incoming, inboundWeapon, laneDanger, itemUnderHand, STANDING, upperHand, punchBack } from './reflex.mjs';
import { BOT, standoffOf, meleeReach, attackReach, DASH_MIN_GAP, PRESS_EVERY, RUN_OUT_MAX_X } from '../state/bot.mjs';

/**
 * The `hit_*` field names in the data files are the key sequence written down.
 * An uppercase direction is a Defend-prefixed special — `hit_Fa` is Defend,
 * Forward, Attack — while a lowercase letter is a plain button press from the
 * frame (`hit_a` is just Attack). `forward` means whichever way the character
 * is facing, which is why an attack faces its target before it fires.
 *
 * The Defend prefix lives in this table rather than being added by the caller,
 * because adding it to a lowercase input sends Defend+Attack and the move never
 * starts.
 */
const SPECIAL_SEQUENCE = {
  a: ['attack'],
  j: ['jump'],
  d: ['defend'],
  Fa: ['defend', 'forward', 'attack'],
  Ua: ['defend', 'up', 'attack'],
  Da: ['defend', 'down', 'attack'],
  Uj: ['defend', 'up', 'jump'],
  Fj: ['defend', 'forward', 'jump'],
  Dj: ['defend', 'down', 'jump'],
  ja: ['defend', 'jump', 'attack'],
};

/**
 * Ticks from pressing the double-tap to the first frame with no hurt box: the
 * one-frame double-tap and the run before Defend, with a margin. A weapon
 * arriving sooner than this lands during the run.
 */
export const ROLL_START_TICKS = 9;
/** Every standard fighter rolls on frames 102-107 with no hurt box. */
const hasRoll = (profile) => profile?.canRoll !== false;

/**
 * Where this fighter should stop closing.
 *
 * A fighter that can fire holds at its firing band — but only while it has the
 * MP to actually fire. A stand-off is a position to shoot from; with an empty
 * bar it is just a place to stand useless in, and the run data shows the cost:
 * 30 of 32 close_distance ticks inside melee reach were spent standing still,
 * taking 52 hp. So the hold applies only when the cheapest ranged move is
 * affordable; below that the stand-off is zero and this walks all the way in.
 */
export const standoffFor = (profile, mp = Infinity) =>
  (profile?.hasRanged && mp >= (profile.cheapestRangedMp ?? 0) ? standoffOf(profile) : 0);

/**
 * Nearest Jev stands to the enemy in x: half a body. Nearer, the enemy's x
 * crosses ours as either steps, the side to face flips each time, and a stance
 * that turns to face it presses left and right in turn. At 2026-09-29T23-27-58,
 * ticks 941-955, Henry's run attack (a plain Attack inside reach) walked in
 * place on top of Davis for 15 ticks, dx 6, 0, -3, 5, -1, 9, never pressed
 * Attack, and was hit. User: "they should always maintain a distance".
 */
const MIN_GAP = BODY_HALF;
/** Ticks a step apart may take before giving up, so a stage edge cannot hold it. */
const APART_TICKS = 10;
/**
 * How far a step off a lying enemy goes. To 20 only, the turn to face it
 * that follows walks about 20 forward, back on top of it, and the next step
 * off turned his back again: 4 times in 1.3 s (Deep v Freeze, note at 34.6 s).
 */
const LYING_GAP = 2 * MIN_GAP;

/**
 * Steps away from an enemy nearer than MIN_GAP in x, holding one direction
 * until the gap is `until`, and no turn meanwhile; null when not needed. The
 * direction is picked once per episode: read again each tick it flips with the
 * enemy's x, as the facing did.
 */
function keepApart(until = MIN_GAP) {
  let away = null;
  let ticks = 0;
  const limit = Math.round(APART_TICKS * until / MIN_GAP);
  return (a, keys, t) => {
    if (t.gap >= (away ? until : MIN_GAP)) { away = null; ticks = 0; return null; }
    if (ticks >= limit) return null;
    ticks++;
    away ??= Math.abs(t.x - a.me.x) >= 1 ? (t.x >= a.me.x ? 'left' : 'right') : opposite(a.me.facing);
    return { hold: [keys[away]] };
  };
}

/**
 * A committed attack that waits until it is worth firing.
 *
 * The old bursts pressed the sequence the moment they started, and the lane data
 * shows what that bought: 61% of the ball casts in one run were fired with the
 * enemy more than 12 units off our depth — up to 78 — every one of them a
 * missed ball and a wasted 75 MP, because the ball travels along our lane and
 * nowhere else. So the attack is a stance: hold depth until the target is in
 * the lane, turn to face, and only then play the sequence, one press every few
 * ticks so the presses stay distinct the way the tuned gap produced them.
 *
 * As a stance it re-reads the arena every tick, so an enemy that walks out of
 * the lane during the wind-up is chased before the sequence ever starts, which
 * a fixed burst frozen at plan time could not do.
 */
function aimedAttack(keys, { seq = ['attack'], entry = seq.length, needReach = false, reach = 45, startup = 5,
                             profile = null, homes = false, onLine = false, mp = 0, antiAir = false, meetBall = false,
                             inPlace = false }) {
  const groups = pressGroups(seq, entry);
  // `reach` is a number, or a function of the enemy for the plain Attack,
  // whose reach depends on the enemy's frame (`attackReach`).
  const reachTo = (t) => (typeof reach === 'function' ? reach(t) : reach);
  // Every move is aimed at the enemy's line. A ranged special is fired within
  // AIM_MIN_Z of it, anything else within AIM_MAX_Z. Freeze's ice column cast
  // from 11-16 off landed 0 of 3 (note 2026-10-02T21-24-10, tick 2458: "the
  // ice ground attack needs the same lane").
  const fireZ = onLine ? BOT.AIM_MIN_Z : BOT.AIM_MAX_Z;
  // The enemy's depth gap `ticks` from now, at its own depth speed (ours is
  // left out, we stop when keying): an on-line special starts and fires only
  // when it is within ON_LINE_Z then.
  const gapThen = (a, t, ticks) => Math.abs(t.z + (t.zSpeed ?? 0) * ticks - a.me.z);
  let step = 0;
  let calls = 0;      // ticks this stance has run
  // A special whose own combo presses Jump (Uj, ja) puts us in 'in_the_air'
  // too, the same doing() a hit produces. Only the hit should abort the
  // sequence, so a jump we pressed ourselves is not read as one: Louis's
  // transform (ja) reached Defend, Jump, went airborne and sat there with
  // Attack never pressed (2026-09-27T20-37-29, tick 1104).
  let jumped = false;
  const apart = keepApart();
  const apartLying = keepApart(LYING_GAP);
  const started = () => step > 0 && step < groups.length * PRESS_EVERY;
  const run = (a, { down = [] } = {}) => {
    calls++;
    const t = enemy(a);
    if (!t) return { hold: [] };
    // Presses made while staggered or knocked about are read by nobody, and a
    // hit mid-sequence leaves it half played. In one run 38 of 40 blastpush
    // attempts ended this way: Henry pressed Defend (a block pose on screen),
    // got hit, and started over. So the sequence starts only from a stance
    // that can act, and a hit restarts it.
    const mine = doing(a.me);
    if (HURT.has(mine) && !(mine === 'in_the_air' && jumped)) {
      if (started()) step = 0;
      jumped = false;
      return { hold: [] };
    }
    if (mine !== 'in_the_air') jumped = false;
    // Defend while running is a roll and Attack is the run attack, so a run
    // is stopped first, by pressing against it. Started from the run, one
    // super arrow rolled Henry past Rudolf into the edge of the stage.
    if (step === 0 && mine === 'running') return { hold: [keys[opposite(a.me.facing)]] };
    if (step === 0 && !canStart(a.me, mine, seq)) return { hold: [] };
    // A punch that sends the ball back swings where it stands: the ball is the target, and waiting out the
    // ball's arrival, or walking in to the enemy, walks into it. The answer is already in (`delay` 0).
    // (The wait here while a star or throw was coming, up to the move's keys and busy time, went with the early block
    // on 2026-11-30: the model's attack is carried out; lf2-s6 step b, the user.)
    const sending = () => meetBall && punchBack(a, profile, { action: 'punch', delay: 0 }).yield;
    // Out of sight nothing lands, so walk on until it is back in view.
    if (!inSight(t, profile)) {
      if (started()) step = 0;
      return { hold: toward(a, keys, t) };
    }
    // An enemy that goes down while the sequence is being played would take
    // the MP and nothing else — the observer saw blastpush fired into a
    // falling Rudolf — so the last press waits until it is up again. The same
    // for the plain shot: Henry's arrow costs 12 MP, and a shoot answer kept
    // firing at a Rudolf lying on the floor.
    // A jump coming in is not waited out once Defend is down: it crossed
    // JUMP_CLEAR_GAP mid-sequence, the reset left Henry in the block pose
    // until Davis landed, the restart lost its Defend and came out as a plain
    // shot, and Davis hit him out of it (2026-10-01T23-59-38, ticks 727-747;
    // note at tick 827, "he needs to finish his special").
    // A leap offered against an enemy in a jump (LONG_LEAP_TICKS in
    // options.mjs) is aimed at exactly that.
    // Lying underneath us, it is stepped away from first: Deep's jump sword
    // carried him over a downed Freeze, the order went on turning him to face
    // the enemy, each turn stepped him past it, and he turned 5 times in 15
    // ticks until Freeze got up and hit first (2026-10-19T19-55-20, ticks
    // 1866-1890).
    if (unhittable(t) && !((started() || antiAir) && t.doing === 'in_the_air')) {
      if (started()) step = 0;
      return (t.doing === 'knocked_down' ? apartLying : apart)(a, keys, t) ?? { hold: [] };
    }
    // And it is begun only while that jump lasts: the answer came 15 ticks
    // after the ask, Firen had landed, and jumphit leapt at him on the ground
    // (2026-10-04T20-16-52, tick 763; note at 894).
    if (antiAir && !started() && t.doing !== 'in_the_air') return { hold: [] };
    // On top of the enemy, step apart before anything else; a sequence
    // already being keyed goes on. Already facing it, the attack goes from
    // there: the step away turned his back, and of 27 back-turns within 20 in
    // 16 games, 11 (41%) were hit within 15 ticks (Deep v Freeze, note at 41.9 s).
    const apartKeys = started() || t.infront ? null : apart(a, keys, t);
    if (apartKeys) return apartKeys;
    // An obstacle before the enemy is not walked round first: the first hit
    // breaks a column, and a piercing ball flies through (the user,
    // 2026-10-20). Attack over a stone or box picks it up (`itemUnderHand`).
    const dz = t.z - a.me.z;
    // A chasing ball finds its target from any depth, so it is fired as soon
    // as the fighter faces the enemy. Held back until the enemy was busy, it
    // left the ball unfired (2 in two games against 22, Freeze at 321 and 349
    // against 171 and 186).
    // `inPlace`: cast from any depth with no line-up (John's force field, B1; sol's review 12-02: 40 off his line it
    // still held a lane key).
    const anyDepth = homes || inPlace;
    // Losing the lane mid-sequence restarts it: a half-played sequence (guard
    // and forward pressed, attack not) is neither a move nor a safe state to
    // resume from. A completed sequence is not restarted — that would be a
    // second cast paid for by the same answer.
    // Too far off the enemy's line nothing connects, so step toward it. Within
    // the firing band it presses from where it stands: stepping out first
    // (--no-step-out trial, 2026-10-02)
    // took a median 9 ticks to the press, 64 of 162 close plain shots (40%)
    // were hit before it, and Henry's arrows fired 5-13 off the line were
    // blocked no less than those fired on it (scratch/aim-stepout.mjs,
    // shot-range.mjs BY=dz). A melee move still out of reach walks along and in depth together, as
    // rush_attack does. Depth first came with the ball casts (39ccda4), which
    // must be level to fire; the punch took the same order. 233 of 1567 melee
    // answers (15%) walked only in depth for 3+ ticks with the enemy over 70
    // away, a median 7 ticks, and 68% of those never pressed Attack; 44% of a
    // punch's far ticks held only a depth key, against 0% for rush_attack
    // (Dennis v Deep, 2026-09-29).
    if (!anyDepth && Math.abs(dz) > fireZ && !sending()) {
      if (started()) step = 0;
      if (needReach && !started() && t.gap > reachTo(t) + REACH_SLACK) {
        return { hold: toward(a, keys, t) };
      }
      return { hold: depthTo(a, keys, t.z) };
    }
    if (needReach && !sending() && !started() && t.gap > reachTo(t) + REACH_SLACK) {
      return { hold: toward(a, keys, t) };
    }
    const castTicks = groups.length * PRESS_EVERY + startup;
    // Walked to the enemy's line itself, not to where it is heading: aimed
    // ahead of an enemy walking toward our line, the target fell past us and
    // we walked away from it as fast as it came.
    // Within a step of the line it fires from there: a step stopping only
    // within 1 overshot the line every tick, and Davis pressed up and down for
    // 14 ticks against Firen's fire run and never threw (2026-10-19T22-15-30,
    // ticks 998-1011; note at 1104: "kept moving in his own place").
    if (onLine && !anyDepth && step === 0 && gapThen(a, t, castTicks) > BOT.ON_LINE_Z) {
      const level = depthTo(a, keys, t.z);
      if (level.length) return { hold: level };
    }
    // A plain attack turns in the tick it presses: px.js sets the facing from
    // the direction before it reads Attack.
    const turnFirst = !t.infront && seq.length === 1 && step === 0;
    if (!t.infront && !turnFirst) return { hold: [], tap: [keys[dirTo(a.me, t)]] };
    // One group of presses every PRESS_EVERY ticks.
    if (step < groups.length * PRESS_EVERY) {
      if (step % PRESS_EVERY === 0) {
        // Not begun on a bar that cannot pay for it: the game then reads the
        // combo's last key as a plain move. An answer given at 223 MP arrived
        // after a ball had spent 100, and Freeze's 150-MP ice column came out
        // as a jump at 137 and 144 MP (2026-10-04T19-30-31, ticks 518, 1125;
        // note at 1206: "he jumps for no reason twice").
        // Short of MP: no key goes in and the answer is dropped (`short`), and the loop asks again at once. Not a
        // wait for the MP (D11, the user 2026-11-29/30: no waiting taught), and no silent substitute punch.
        if (step === 0 && a.me.mp < mp) return { hold: [], short: true };
        // (The last press no longer waits while a star would land inside the wind-up: lf2-s6 step b.)
        const last = seq.length > 1 && step / PRESS_EVERY === groups.length - 1;
        // A wait for an on-line special whose enemy would be off the
        // line when it fires; one that walks out past fireZ restarts it above.
        if (last && onLine && !homes && gapThen(a, t, startup) > BOT.ON_LINE_Z) return { hold: [] };
        const presses = step === 0 ? resumeAt(a.me, groups[0], dirTo(a.me, t)) : groups[step / PRESS_EVERY];
        // A plain Attack over an item picks it up; step off its line first.
        const item = seq.length === 1 && presses[0] === 'attack' ? itemUnderHand(a, dirTo(a.me, t)) : null;
        if (item) return { hold: [item.dz >= 0 ? keys.up : keys.down] };
        const codes = presses.map((p) => (p === 'forward' ? keys[dirTo(a.me, t)] : keys[p]));
        if (turnFirst) { step++; return { hold: [], tap: [keys[dirTo(a.me, t)], ...codes], turn: true }; }
        // A key still down is let go for a tick first: released and pressed
        // again inside one tick it never looks up to the game, and a tap of a
        // key whose tap is in flight is dropped. Either way the step is lost.
        // Over a block the reflex held, Defend was never pressed and Dennis
        // sat in the block pose (2026-09-28T20-34-26, tick 709); after a turn
        // tap, Forward was lost (2026-09-28T22-32-08, tick 1063). Across the
        // recorded runs, specials begun with Defend already down fired 155 of
        // 442 times (35%), against 1074 of 1836 (58%) with it up.
        if (seq.length > 1 && codes.some((c) => down.includes(c))) return { hold: [] };
        if (presses.includes('jump')) jumped = true;
        step++;
        return { hold: [], tap: codes, special: seq.length > 1 };
      }
      step++;
      return { hold: [] };
    }
    // Another round of a special that repeats on Attack is the model's, asked in its window (`then_*`, lf2-s7; the
    // user rejected both the bot pressing it on its own and a count picked ahead, 2026-11-30).
    return { hold: [] };
  };
  // A half-played sequence, which a repeat of the same answer should not restart.
  run.busy = started;
  // A special being keyed in or chained, which a different answer waits for.
  // The next answer used to replace it on arrival: of 47 answers for Dennis's
  // energy ball in 4 games, 22 fired nothing and 6 went past one shot, the
  // chain mostly cut by a close_distance or a rush picked 10 ticks later
  // (2026-09-27T09-28-59 to 09-36-07). Only while the keys go in: the 4 ticks
  // after the last press it also held were for a wait before the move's first
  // frame that the games never showed (it comes the next tick in 47 of 47 starts
  // of those games, 500 of 508 since 11-08, scratch/special-start-gap.mjs), and
  // the user wants no artificial delay (2026-11-12).
  run.committed = () => seq.length > 1 && started();
  return faced(keys, run);
}

/**
 * A sequence's presses grouped by the tick each group goes in: a special's
 * whole combo (its first `entry` presses) in one group and each follow-up
 * after it in its own. px.js runs each special reader (`sg` and siblings)
 * once a frame over that frame's new presses, and a stage that advances goes
 * on to the next in the same pass, so Defend, a direction and Attack landing
 * in one frame fire the move at once, and the firing clears the key counters,
 * so neither the block nor a plain attack follows (trialled as
 * --one-frame-keys, default since 2026-10-02).
 */
function pressGroups(seq, entry) {
  if (seq.length < 2) return seq.map((p) => [p]);
  return [seq.slice(0, entry), ...seq.slice(entry).map((p) => [p])];
}

/**
 * The part of a one-frame combo still to press, from the stage the game's
 * reader for it is at (fields.mjs `READERS`): at stage 2 only the last key,
 * at stage 1 the direction and the last key. Pressing Defend at stage 2
 * would reset that reader without arming it: the retry at 2026-10-01T23-59-38
 * tick 738 lost its Defend this way and came out as a plain arrow
 * (scratch/reader-replay.mjs: 20 of 260 keyed answers since 09-30).
 */
/** Whether a reader other than this combo's is past its first stage (fields.mjs `READERS`). */
function aheadReader(me, group, forward) {
  if (group.length !== 3 || group[0] !== 'defend') return false;
  const mine = `${group[1] === 'forward' ? forward : group[1]}+${group[2]}`;
  return Object.entries(me.readers ?? {}).some(([combo, stage]) => combo !== mine && stage >= 2);
}

function resumeAt(me, group, forward) {
  if (group.length !== 3 || group[0] !== 'defend') return group;
  const dir = group[1] === 'forward' ? forward : group[1];
  const stage = me.readers?.[`${dir}+${group[2]}`] ?? 0;
  if (stage === 2) return group.slice(2);
  if (stage === 1) return group.slice(1);
  return group;
}

/**
 * An attack stance turns to its target whenever the fighter could act and the
 * stance itself presses no sideways key. Stepping in depth to the enemy's line,
 * waiting out a star and the ticks after a swing hold only depth keys or none,
 * and those keep whatever facing the fighter had: Henry walked in depth for 30
 * ticks with his back to Rudolf before a blastpush (2026-09-25T13-36-37, ticks
 * 280-311). A sequence being played is left alone, since a direction between
 * its presses would be read as part of it.
 */
function faced(keys, run) {
  const step = (a, ctx) => {
    const out = run(a, ctx);
    const t = enemy(a);
    if (!t || t.infront) return out;
    if (!CAN_START.has(doing(a.me)) || Math.abs(t.x - a.me.x) <= BOT.X_DEADZONE) return out;
    // Nearer than MIN_GAP every step changes the side to face (see MIN_GAP).
    if (t.gap < MIN_GAP && !(out.tap?.includes(keys.attack))) return out;
    if (out.hold.includes(keys.left) || out.hold.includes(keys.right)) return out;
    // An Attack facing away turns in the same tick.
    if (out.tap?.length === 1 && out.tap[0] === keys.attack && !out.special) {
      return { ...out, tap: [keys[dirTo(a.me, t)], keys.attack], turn: true };
    }
    if (out.tap?.length || run.busy?.() || run.noTurn?.()) return out;
    return { ...out, tap: [keys[dirTo(a.me, t)]] };
  };
  step.busy = run.busy;
  step.committed = run.committed;
  return step;
}

/**
 * A jump attack: face the enemy, Jump, and Attack on the way down. As a timed
 * burst it turned toward where the enemy stood when the answer was chosen and
 * pressed on whether or not the fighter could act; the turn was lost inside a
 * run attack's swing and the Attack came out as a punch with Dennis's back to
 * Freeze (2026-09-25T13-35-04, ticks 830-844). So it waits until the fighter
 * can act, re-reads the enemy every tick, and attacks only while facing it.
 */
function jumpAttackStance(keys, { ranged = false } = {}) {
  let phase = 'ready';
  let ticks = 0;
  const run = (a) => {
    const t = enemy(a);
    ticks++;
    if (phase === 'ready') {
      // An enemy in the air is the jump attack's own target (lf2-s3 N3).
      if (!t || (unhittable(t) && t.doing !== 'in_the_air') || !CAN_START.has(doing(a.me))) return { hold: [] };
      if (!t.infront) return { hold: [], tap: [keys[dirTo(a.me, t)]] };
      // A shot from the air flies along the line it is fired on, so it lines up in depth first, as the menu says
      // (`lineText`) and as the ground shot does; it fired off the line on 259 of 3,181 asks (lf2-s4 bug 2).
      if (ranged && t.zGap > BOT.AIM_MAX_Z) return { hold: [t.dz > 0 ? keys.down : keys.up] };
      phase = 'air'; ticks = 0;
      return { hold: [], tap: [keys.jump] };
    }
    if (phase === 'air' && ticks >= JUMP_TO_ATTACK) {
      // Attack only from a jump frame (state 4): out of one (a hit cut the take-off short) it comes out as a standing
      // punch or shot (lf2-s4). The answer then ends there, and the idle re-ask asks again.
      if (framesFor(a.me.id)?.[a.me.frame]?.state !== JUMP_STATE) {
        phase = 'done';
        return { hold: [] };
      }
      phase = 'done';
      // Once in the air the answer is carried out: the reach, facing and hittable veto here (since 2026-09) left a
      // shot with no reach (Henry's air arrow) never fired, and the model chose the jump (lf2-s3 N3, 2026-11-29).
      return { hold: [], tap: [keys.attack] };
    }
    return { hold: [] };
  };
  run.busy = () => phase === 'air';
  return faced(keys, run);
}
/**
 * Throwing a held enemy: Attack with any arrow on the catching frame that has
 * a `taction` (px.js), which turns the catcher round when the action is
 * negative (Woody's -232); the throw's first frame has `dircontrol`, so the
 * arrow held through it sets the way the enemy flies. The way is fixed on the
 * first frame of the hold seen, before the turn.
 */
function throwHeld(keys, forward) {
  let way = null;
  let thrown = false;
  const run = (a) => {
    const cp = framesFor(a.me.id)?.[a.me.frame]?.cpoint?.find((c) => c.kind === 1);
    if (!cp) return { hold: [] };
    if (!thrown) way ??= forward ? a.me.facing : opposite(a.me.facing);
    if (!way) return { hold: [] };
    if (cp.taction && !thrown) { thrown = true; return { hold: [keys[way]], tap: [keys.attack] }; }
    return { hold: thrown ? [keys[way]] : [] };
  };
  run.busy = () => thrown;
  return run;
}
/** The old burst's 220 ms from Jump to Attack. */
const JUMP_TO_ATTACK = 7;
/** The jump's frame state (210-212 in every fighter's data), where Attack is the jump attack. */
const JUMP_STATE = 4;
/** A dizzy fighter's frame state, the one a walk catches. */
const DIZZY_STATE = 16;
/**
 * A special that needs no target lined up — a heal, a teleport, a clone —
 * keyed as soon as the fighter can act, one press every PRESS_EVERY ticks.
 */
function keyedSpecial(keys, seq, entry = seq.length, { fromBlock: blockAsked = false, blocked = null, startWhen = null, mp = 0 } = {}) {
  const groups = pressGroups(seq, entry);
  let step = 0;
  let primed = false;
  // Keyed from the block only if still in it at the first press; a block that ended first keys it as from the ground.
  let fromBlock = false;
  const prep = { stepped: false, armed: 0 };   // `comboReady`, once per answer
  // A special whose own combo presses Jump (Uj, ja) puts us in 'in_the_air'
  // too, the same doing() a hit produces. Only the hit should abort the
  // sequence, so a jump we pressed ourselves is not read as one.
  let jumped = false;
  const run = (a, { down = [] } = {}) => {
    const mine = doing(a.me);
    if (HURT.has(mine) && !(mine === 'in_the_air' && jumped)) {
      if (step > 0 && step < groups.length * PRESS_EVERY) step = 0;
      jumped = false;
      return { hold: [] };
    }
    if (mine !== 'in_the_air') jumped = false;
    if (step === 0 && blocked?.(a)) return { hold: [] };
    // Not begun on a bar that cannot pay for it, as in `aimedAttack`: the game then reads the combo's last key as a
    // plain move, and Woody's 50-MP teleport came out as a jump at 14, 32 and 45 MP (2026-11-15T22-35-44, ticks 267,
    // 319, 356, forced; an answer can also arrive after the MP went on something else). Dropped and asked again (D11).
    if (step === 0 && a.me.mp < mp) return { hold: [], short: true };
    if (step === 0 && mine === 'running') return { hold: [keys[opposite(a.me.facing)]] };
    if (step === 0) fromBlock = blockAsked && BLOCK_FRAMES.has(a.me.frame);
    // `startWhen`: a combo the game reads outside the frames' transitions (Rudolf turning back).
    if (step === 0 && startWhen && !startWhen(a, mine)) return { hold: [] };
    if (step === 0 && !fromBlock && !startWhen) {
      const t = enemy(a);
      const wait = comboReady(a.me, mine, seq, keys, prep, t ? dirTo(a.me, t) : a.me.facing, down);
      if (wait) return wait;
    }
    if (step >= groups.length * PRESS_EVERY) return { hold: [] };
    if (step % PRESS_EVERY === 0) {
      const t = enemy(a);
      const forward = t ? dirTo(a.me, t) : a.me.facing;
      // From the block, the move must start before a follow-up is pressed: one
      // pressed while still blocking is out of order and clears the armed
      // input (Davis's jumphit never left the block, 2026-10-17T16-33-32 tick 1137).
      if (fromBlock && step > 0 && BLOCK_FRAMES.has(a.me.frame)) return { hold: [] };
      // From the block, another move's reader can sit a stage ahead (a walk
      // key pressed since the block's Defend), and our Attack then fires that
      // move: Davis's singlong and many punch came out as ball1, Dennis's
      // chase ball as his ball (2026-10-17T16-32-16 tick 178, 16-43-27 tick
      // 154, 16-22-34 tick 304). Defend, Down and Attack in one tick did not
      // stop it, so Defend goes in alone first, which sets every reader back
      // to its first stage, and the rest follows from there (`resumeAt`).
      if (fromBlock && step === 0 && !primed && aheadReader(a.me, groups[0], forward)) {
        if (down.includes(keys.defend)) return { hold: [] };
        primed = true;
        return { hold: [], tap: [keys.defend], special: true };
      }
      const presses = step === 0 ? resumeAt(a.me, groups[0], forward) : groups[step / PRESS_EVERY];
      const codes = presses.map((p) => (p === 'forward' ? keys[forward] : keys[p]));
      // A key still down (the walk before the block, the block's Defend) is
      // let go for a tick first, or its press never reaches the game.
      if (fromBlock && codes.some((c) => down.includes(c))) return { hold: [] };
      if (presses.includes('jump')) jumped = true;
      step++;
      return { hold: [], tap: codes, special: seq.length > 1 };
    }
    step++;
    return { hold: [] };
  };
  // Busy from the depth step on (`comboReady`): the same answer arriving again
  // re-planned it, and each new plan stepped again, Woody walking on the spot
  // for 40 ticks before the teleport (2026-11-07T18-11-52, ticks 807-848).
  run.busy = () => (step > 0 && step < groups.length * PRESS_EVERY) || (step === 0 && prep.stepped);
  run.committed = () => seq.length > 1 && step > 0 && step < groups.length * PRESS_EVERY;
  return run;
}

/**
 * A follow-up (`then_<frame name>`, `followUpOptions`): its keys go in only for the window ahead that leads there,
 * one press every PRESS_EVERY ticks, the last on the tick before the window opens (px.js takes a fresh Attack up to 4
 * ticks early, `ig(e)`; a Defend combo waits at its last stage till the next key, lf2-s7), or at once in a window
 * already open. Nothing goes in without that window ahead, and nothing after the keys; short of the frame's MP it is
 * dropped and asked again (D11). Forward is the way the fighter faces: a move under way can't turn.
 */
function followUp(want, keys) {
  let step = 0;
  const run = (a) => {
    const frames = framesFor(a.me.id);
    const win = nextWindow(frames, a.me.frame, a.me.waiting ?? 0);
    const link = findLink(frames, win, want);   // B3: by its opening, not only its name
    const seq = link && SPECIAL_SEQUENCE[link.key];
    if (!seq || step >= seq.length * PRESS_EVERY) return { hold: [] };
    const target = frames[link.to];
    if (step === 0 && target.mp > 0 && (a.me.mp ?? 0) < target.mp % 1000) return { hold: [], short: true };
    if (step === 0 && link.startsIn > (seq.length - 1) * PRESS_EVERY + 1) return { hold: [] };
    if (step % PRESS_EVERY === 0) {
      const key = seq[step / PRESS_EVERY];
      step++;
      return { hold: [], tap: [key === 'forward' ? keys[a.me.facing] : keys[key]], special: seq.length > 1 };
    }
    step++;
    return { hold: [] };
  };
  run.busy = () => step > 0 && step < PRESS_EVERY * 3;
  return run;
}
/** States a hit leaves a fighter in, where key presses do nothing. */
const HURT = new Set([...REELING, 'broken_guard', 'knocked_down', 'in_the_air']);
/** What an attack sequence can start from. */
const CAN_START = new Set(['neutral', 'walking']);
/**
 * A Defend combo starts where the frames take it (`takesCombo`). A plain
 * press starts standing or walking; from the block pose only what its frame
 * carries a transition for goes off: the standing block (frame 110) has no
 * plain Attack, and the frame a blocked hit holds (111) has none at all. A
 * punch pressed there is dropped and the pose runs its 13 ticks (12 ticks of
 * Dennis blocking with a punch picked, 2026-09-25T12-23-32).
 */
function canStart(me, mine, seq) {
  const combo = comboOf(seq);
  if (combo) return takesCombo(framesFor(me.id), me.frame, combo);
  return CAN_START.has(mine);
}

/** The first walking frame, the same in every fighter's data. */
const WALK_FRAME = 5;
/** Ticks a combo's frame must still have: keys sent now are read on the game's next frame. */
const FRAME_LEFT = 2;
/** The most ticks a combo waits for another reader to lapse (px.js resets one about 5 frames after its key). */
const ARMED_WAIT = 6;

/**
 * Before a keyed special's first press: null to press now, else this tick's
 * keys. Pressed where the frames refuse it, a combo's direction starts a walk
 * and its Jump comes out as a plain jump. Woody's teleport (D↑J) is taken on
 * standing frame 0 only; in run E's Woody game 7 of 14 presses teleported, 4
 * jumped and 2 came out as his D→J (2026-11-07T12-41-42), and forced to
 * teleport, 6 of 23 did and 13 jumped (2026-11-07T16-42-16): 8 of the 13
 * after the keyboard's press against a team shout walked him off frame 0
 * (team shouts are now off in the game). Read from the frames and the game's
 * own readers, so the same for every fighter:
 * - On a standing frame that refuses it, one depth step lands on standing
 *   frame 0 a tick after it is let go, instead of waiting out the standing
 *   cycle (up to 23 ticks). A frame about to end into one that refuses it
 *   counts as refusing.
 * - Another reader armed past its direction (`aheadReader`) fires first on
 *   the Jump: Woody's D→J came out instead. It lapses on its own, so this waits.
 * - A combo the walking frames refuse goes in from a frame 0 reached by a
 *   walk let go: pressed on the frame 0 a recovery or a landing plays into,
 *   its direction started a walk in 8 of 53 forced presses
 *   (2026-11-07T18-10-04, 18-10-44); from a walk let go, 4 of 68. So a fighter
 *   standing there takes the depth step first.
 */
function comboReady(me, mine, seq, keys, prep, forward, down = []) {
  const combo = comboOf(seq);
  if (!combo) return canStart(me, mine, seq) ? null : { hold: [] };
  // The step's key is up before the combo goes in: still down, it walks on
  // through frame 0 (2026-11-07T16-46-05, tick 449).
  if (prep.stepped && down.length) return { hold: [] };
  const frames = framesFor(me.id);
  const frame = frames?.[me.frame];
  const takes = (n) => combo in (frames?.[n]?.transitions ?? {});
  // A `next` of 999 is the standing pose, frame 0.
  const ending = takes(me.frame) && !takes(frame?.next === 999 ? 0 : frame?.next)
    && (frame?.wait ?? 0) - (me.waiting ?? 0) < FRAME_LEFT;
  const step = { hold: [], tap: [keys[seq[1] === 'up' ? 'down' : 'up']] };
  if (mine === 'walking') prep.walked = true;
  if (!takesCombo(frames, me.frame, combo) || ending) {
    if (mine === 'neutral' && takes(0) && !prep.stepped) { prep.stepped = true; return step; }
    return { hold: [] };
  }
  if (aheadReader(me, seq.slice(0, 3), forward) && prep.armed < ARMED_WAIT) { prep.armed++; return { hold: [] }; }
  if (!takes(WALK_FRAME) && mine === 'neutral' && !prep.stepped && !prep.walked) { prep.stepped = true; return step; }
  return null;
}

/** A Defend combo's input as the frames' transitions name it (`Uj`, `Fa`, `ja`), or null. */
const COMBO_LETTER = { up: 'U', down: 'D', forward: 'F', jump: 'j', attack: 'a' };
function comboOf(seq) {
  if (seq.length < 3 || seq[0] !== 'defend') return null;
  return `${COMBO_LETTER[seq[1]]}${COMBO_LETTER[seq[2]]}`;
}

/** Our open block frame and the frame a blocked hit holds us in: the open one's transitions start specials. */
const BLOCK_FRAMES = new Set([110, 111]);

export function planAction(name, ctx = {}) {
  const plan = planFor(name, ctx);
  return plan?.kind === 'stance' && plan.stop ? { ...plan, step: stopRunFirst(plan.step, ctx.keys ?? P4_KEYS) } : plan;
}
function planFor(name, { arena, profile, keys = P4_KEYS } = {}) {
  const { threats } = arena;
  const target = threats[0];
  if (name.startsWith('then_')) return stance(followUp(name.slice(5), keys));

  // Waiting faces the enemy. A block and a special cover only the side faced,
  // and after a roll away Henry waited with his back to Rudolf until a star
  // turned him (2026-09-24T21-05-38, ticks 1376-1410).
  if (name === 'wait') {
    return stance((a) => {
      const t = enemy(a);
      return t && !t.infront && ['neutral', 'walking'].includes(doing(a.me))
        ? { hold: [], tap: [keys[dirTo(a.me, t)]] } : { hold: [] };
    });
  }
  if (name === 'defend') {
    // Blocking only covers the side you face, so turning is part of blocking.
    // It lasts only while something is coming, by the same test that offers
    // the option: held until the next decision, a block against a star went on
    // 0.5-1 s after the star had passed, which read as blocking at nothing.
    // An enemy merely standing close is not something coming; held on that,
    // Henry blocked in punching range with nothing on its way.
    const block = (a, { down = [], before = null } = {}) => {
      const t = enemy(a);
      const weapon = inboundWeapon(a);
      if (!incoming(a, { within: 12 }) && !weapon) return { hold: [] };
      // Face what is arriving: a weapon thrown from the other side is blocked
      // only by turning to it.
      // One level with us says nothing about its side, so keep the side we
      // face: turning to the enemy there put Dennis's back to a biscuit at -11
      // closing 9 a tick, hit for 50 (2026-10-16T00-49-36, ticks 1712-1713).
      const side = weapon ? (Math.abs(weapon.dx) > PASSING_DX ? (weapon.dx > 0 ? 'right' : 'left') : a.me.facing)
        : t ? dirTo(a.me, t) : a.me.facing;
      const turn = side !== a.me.facing ? [keys[side]] : [];
      // The game starts a block only on a new press of Defend. Held through a
      // block, a stagger or a roll into a standing frame, it starts none and the
      // fighter stands unguarded: Henry for 5 ticks before a star hit him for 22
      // (2026-10-20T16-58-22, ticks 83-88), and 59 times in 113 games of
      // 2026-10-19/20, 19 ending in a hit. So it is let go for that one tick
      // and pressed again on the next.
      if (down.includes(keys.defend) && CAN_START.has(doing(a.me)) && before && !CAN_START.has(before)) return { hold: turn };
      return { hold: [...turn, keys.defend] };
    };
    // Running, a hit coming is rolled under: Defend there is a roll, whose
    // frames (102-107) have no body. Stopping the run first skidded, which
    // cannot block, and Dennis's kicks landed both times (2026-10-20T11-00-16,
    // ticks 166 and 179). With nothing coming the run is stopped as before.
    const stopped = stopRunFirst(block, keys);
    return stance((a, o) => (doing(a.me) === 'running' && (incoming(a, { within: 12 }) || inboundWeapon(a))
      ? { hold: [keys.defend] } : stopped(a, o)), { stop: false });
  }

  // Closing is range-relative, not "walk at the enemy until you are touching
  // it". A fighter that can shoot stops at its firing band and only corrects
  // depth from there, which is how the game's own CPU fights: it answers the
  // lane question without walking into the melee.
  // `close_in`, v7's second walk where close_distance stops outside the enemy's reach (`reachStopAt`), walks in to our
  // own punch's reach instead, lining up in depth on the way.
  if (name === 'close_distance' || name === 'close_in') {
    if (!target) return null;
    const apart = keepApart();
    return stance((a) => {
      const t = enemy(a);
      if (!t) return { hold: [] };
      const apartKeys = apart(a, keys, t);
      if (apartKeys) return apartKeys;
      // While a weapon is inbound through our lane, depth is not corrected: the
      // enemy's projectile travels along the enemy's lane, so aligning with the
      // enemy is walking into its fire. The CPU suppresses lane-following while
      // a projectile is inbound for exactly this reason. The dodge stance owns
      // depth until the lane is clear; this holds only the sideways keys.
      // A throw still in its wind-up counts too: after the lane dodge gave up
      // on Deep's ball, close_distance pressed back toward his line and the
      // dash that followed jumped into it (2026-09-28T20-52-43, ticks 1073-1081).
      const w = weaponOnLane(a) ?? laneDanger(a);
      // Stopped outside the enemy's own reach unless it cannot act: walked in
      // to the stand-off and leveled with, it swung first (notes "leveling
      // relentlessly", 2026-10-02T21-06-33 and 21-09-06). Attacks walk in
      // to their own reach when chosen.
      const theirs = upperHand(t) ? 0 : meleeReach(profileFor(t.name)) + CLOSE_SLACK;
      const standoff = standoffFor(profile, a.me.mp);
      const ownPunch = name === 'close_in' ? attackReach(profile, t) : null;
      const stopAt = ownPunch ?? closeStopAt(profile, a.me, t);
      // Held there by the enemy's reach, it stops lining up in depth as well
      // and waits for the next answer: Firen walked 50 in depth at John's
      // reach for 16 ticks (note 2026-10-04T18-37-11, tick 612), and since
      // the stop came in close_distance went from 20% of the game to 25-30%.
      // At its own firing stand-off it still corrects depth for the shot.
      const held = ownPunch == null && theirs > standoff && Math.abs(t.x - a.me.x) <= stopAt;
      // Far off, depth is lined up only to within a hit's reach (AIM_MAX_Z).
      // To within a step, Davis and Firen, the CPU lining up with him at the
      // same time, crossed each other's line every tick and he pressed up,
      // nothing, down for 23 ticks from 600 away (2026-10-19T22-42-22, ticks
      // 719-741; note at 987: "we zigzaged"). Near, it is the step as before.
      const far = Math.abs(t.x - a.me.x) > Math.max(stopAt, meleeReach(profile)) + LINE_UP_GAP;
      const hold = toward(a, keys, t, { stopAt, noDepth: !!w || held, ...(far ? { zDead: BOT.AIM_MAX_Z } : {}) });
      // Facing is not free: it only changes with a direction press, and a
      // stance that has stopped walking at the stand-off never presses one,
      // so Jev keeps whatever facing he had, often
      // with his back to the enemy. A short tap toward the enemy turns him
      // where he stands without walking anywhere measurable.
      if (!hold.length && !t.infront) return { hold: [], tap: [keys[dirTo(a.me, t)]] };
      // A walk in depth alone does not turn him either: 56 of the 105 ticks
      // close_distance spent with its back to the enemy in the run4 games held
      // only up or down (note 2026-10-04T19-56-10, tick 799: "always facing
      // the enemy"; scratch/facing-away.mjs).
      if (!t.infront && !hold.includes(keys.left) && !hold.includes(keys.right)) {
        return { hold, tap: [keys[dirTo(a.me, t)]] };
      }
      return { hold };
    });
  }

  // A roll is the one move with no hurt box: frames 102-107, reached by
  // pressing Defend while running. Measured on Henry: about 450 ms and 190
  // units of travel with nothing to hit. It goes away from the enemy.
  // A stance, not a fixed burst, because each step depends on what the fighter
  // is doing. As a blind burst it fired from the floor: the double-tap was lost
  // while Henry was knocked down, and the Defend press that should have turned
  // a run into a roll became a block facing away from the enemy.
  if (name === 'roll_away') {
    if (!target || !hasRoll(profile)) return null;
    // Faced back at the enemy once the roll is over: left as it was, the
    // fighter stood with its back turned for the rest of the answer, 834
    // ticks in 20 games (note, 2026-10-02T14-14-16 tick 1223).
    return stance(faced(keys, rollAway(keys)), { runs: true });
  }
  if (name === 'jump_back') return target ? stance(jumpBack(keys), { runs: true, stop: true }) : null;
  if (name === 'jump_up' || name === 'jump_over') return target ? stance(jumpWith(keys, name === 'jump_over'), { runs: true, stop: true }) : null;

  // The game only reads a run from a double-tap, and a run goes on after the
  // key is let go, so it is a stance that also stops it (see `runStance`).
  if (name === 'run_in' || name === 'run_out') {
    if (!target) return null;
    const stopGap = (a) => Math.max(standoffFor(profile, a.me.mp), meleeReach(profile)) + RUN_SKID;
    return stance(runStance(keys, { toward: name === 'run_in', stopGap }), { runs: true });
  }

  // Leaving a thrown weapon's line, chosen by the reflex: the side is its call,
  // since it sees the stage edge; this only holds the key. Always the step,
  // never the jump: Rudolf's shuriken hits an airborne body, and in three runs
  // 45 of 65 jump dodges were hit within 25 ticks against 34 of 77 steps.
  // Walk into a dizzy enemy, level with its line; the catch box
  // in the walking frames grabs it (`grabDizzy` in reflex.mjs).
  if (name === 'grab') {
    // The enemy it was asked about, and only while it is dizzy (state 16, where walking into it catches it): it
    // walked on into a recovered enemy, or toward a new nearest one (lf2-s4 bug 4). Pressing nothing then lets the
    // idle re-ask ask again.
    const slot = target?.slot;
    return target ? stance((a) => {
      const t = a.threats.find((x) => x.slot === slot);
      if (!t || framesFor(t.id)?.[t.frame]?.state !== DIZZY_STATE) return { hold: [] };
      const hold = toward(a, keys, t, { xDead: 0 });
      return { hold: hold.length ? hold : [keys[dirTo(a.me, t)]] };
    }) : null;
  }
  // A fall (`fallOptions`), only while the flip can still be pressed: an answer
  // that lands after it plans nothing. The game wants Jump down and pressed
  // within 5 frames on the flip frame, so it is tapped afresh through the fall.
  // The move on landing is pressed by the loop (`landingStep`).
  if (name === 'flip_up' || name === 'stay_down') {
    const open = (a) => canFlip(framesFor(a.me.id), a.me);
    if (!arena || !open(arena)) return null;
    return stance((a) => ({ hold: [], tap: name === 'flip_up' && open(a) ? [keys.jump] : [] }));
  }
  // No arrow held: a direction with Attack throws the held enemy instead.
  if (name === 'punch_held') return stance(() => ({ hold: [], tap: [keys.attack] }));
  // `runs`: the arrow and Attack go in one tick, and an arrow let go inside the
  // double-tap window (the walk into the grab) was held back, so the Attack
  // alone punched (scratch/throw-test.mjs, 2026-10-30). A held fighter's
  // frames take no run, so the re-press is safe.
  if (name === 'throw_forward' || name === 'throw_backward') return stance(throwHeld(keys, name === 'throw_forward'), { runs: true });
  // Rudolf's D J A in a hold by the neck, on the frame that takes it (121),
  // and never once turned: then the same keys would turn him back. The keys go in at once, on the next frame that
  // takes them (the user, 2026-11-07: offered at every punch, "less deterministic but more fun").
  // Short of its MP (it is offered anyway, like every special) the frame
  // would not start, so it goes on punching until the hold ends.
  if (name === 'turn_into_held') {
    const short = (a) => (a.me.mp ?? 0) < (holdTransform(framesFor(a.me.id))?.mp ?? 0);
    const turn = keyedSpecial(keys, SPECIAL_SEQUENCE.ja, 3, { startWhen: (a, mine) => mine === 'holding_enemy'
      && a.me.turnedFrom == null && !short(a) && 'ja' in (framesFor(a.me.id)?.[a.me.frame]?.transitions ?? {}) });
    // Short of its MP it is dropped and asked again, as every special is (D11), where a punch went in instead: the
    // code's pick, not the model's (lf2-s3 D8, part 3; the user, 2026-11-30).
    const step = (a, opts) => (doing(a.me) === 'holding_enemy' && a.me.turnedFrom == null && short(a)
      ? { hold: [], short: true } : turn(a, opts));
    step.busy = turn.busy;
    step.committed = turn.committed;
    return stance(step);
  }
  // Turned into another fighter, D J A from standing or walking turns back
  // (px.js reads it on the ground whatever the frame's transitions).
  if (name === 'turn_back') {
    if (arena && arena.me.turnedFrom == null) return null;
    return stance(keyedSpecial(keys, SPECIAL_SEQUENCE.ja, 3, { startWhen: (a, mine) => a.me.turnedFrom != null && CAN_START.has(mine) }));
  }
  if (name === 'hold_grip') return stance(() => ({ hold: [] }));
  if (name === 'dodge_up' || name === 'dodge_down') {
    const key = name === 'dodge_up' ? keys.up : keys.down;
    return stance(() => ({ hold: [key] }));
  }

  // An enemy that is down, and a weapon on our lane, are both waited out by
  // the attack itself, tick by tick. Checked once here instead, a special
  // planned while Rudolf was in a jump stayed a do-nothing until the next
  // different answer, and every attack was dropped from the offer whenever
  // one of his stars was in the air, which against a steady thrower is often.

  // plain attacks: step to the aiming depth beside the enemy's line, face the
  // target, then one tap. The punch only taps when the target is inside its
  // reach, so it stops whiffing from out of range.
  if (name === 'shoot' || name === 'punch') {
    // Over a lying item the stance steps off its line before the Attack
    // (aimedAttack), so the option stays: with the pick box read from the
    // item's own width it covers 40 either side.
    const melee = name !== 'shoot';
    // A shot with a measured reach walks in until it is inside it, like the
    // blastpush does with its full-damage band.
    const shotRange = !melee ? profile?.basicAttack?.range : null;
    // B5: a weapon in hand swings it, so the walk in stops at the swing's reach (the ice sword about 68), not the
    // bare punch's (sol's review, 12-02: at gap 75 it walked in).
    const sw = melee && arena?.held?.id != null ? swingSpan(arena.me?.id, arena.held.id) : null;
    return stance(aimedAttack(keys, { profile, meetBall: melee,
                                       needReach: melee || !!shotRange,
                                       reach: sw ? sw.reach : melee ? (t) => attackReach(profile, t) : (shotRange ?? 0) - REACH_SLACK }));
  }

  if (name === 'jump_attack') {
    // Straight up, so only at an enemy level with us and inside the jump
    // attack's reach (options.mjs offers it only then; this covers an answer
    // that arrives after the enemy has moved).
    const jump = profile?.moves?.find((m) => m.name === 'jump_attack');
    if (jump?.kind === 'melee' && (!target || target.zGap > BOT.HIT_Z
        || target.gap > (jump.reach ?? 0) + REACH_SLACK)) return null;
    return stance(jumpAttackStance(keys, { ranged: jump?.kind === 'ranged' }));
  }

  // A CHARGE INSIDE REACH IS THE PLAIN ATTACK, never a run: this stays. Run
  // and dash attacks started within 50 of the enemy landed 17-18% of the time
  // (1686 answers), where a plain Attack pressed from there landed 58-74%, and
  // at a gap of a few units the run's direction flipped back and forth as the
  // enemy's x crossed ours (2026-09-28T20-48-22, tick 1209). The option text
  // tells Jev the same, from the same meleeReach (options.mjs).
  if (name === 'run_attack' || name === 'dash_attack') {
    if (!target) return null;
    if (target.gap <= meleeReach(profile) + REACH_SLACK && target.zGap <= BOT.AIM_MAX_Z && !itemUnderHand(arena)) {
      // Logged as `as: 'punch'`, so the runs tell these apart from real charges.
      return { ...stance(aimedAttack(keys, { profile, needReach: true, reach: (t) => attackReach(profile, t) })), as: 'punch' };
    }
    return stance(chargeStance(keys, { dash: name === 'dash_attack', reach: meleeReach(profile),
                                       header: headerFor(profile?.name),
                                       skid: helpless(target) ? HELPLESS_SKID : RUN_SKID,
                                       swing: profile.moves?.find((m) => m.name === 'run_attack')?.startupTicks ?? 0,
                                       band: name === 'dash_attack' ? dashBand(profile) : null,
                                       dashMove: profile.moves?.find((m) => m.name === 'dash_attack') ?? null }), { runs: true });
  }

  // specials, and the ranged basic attack of an archer, both come from hit_*
  if (name.startsWith('special_')) {
    const move = findSpecial(profile, name);
    if (!move || !SPECIAL_SEQUENCE[move.input]) return null;
    // Some specials go on to their hit only on a further Attack (Davis's and
    // Deep's jump into a hit).
    const entry = SPECIAL_SEQUENCE[move.input].length;
    const seq = [...SPECIAL_SEQUENCE[move.input], ...(move.followUp ?? [])];
    // Chosen while our block is up (asked as the block takes a hit, loop.mjs): keyed from the block's armed input, as
    // the strike from the block was (if_blocked, removed 2026-11-30): Defend alone first when another move's reader is
    // a stage ahead, a held key let go first, follow-ups only once the move has left the block.
    if (arena && BLOCK_FRAMES.has(arena.me.frame)) return stance(keyedSpecial(keys, seq, entry, { fromBlock: true, mp: move.mp ?? 0 }));
    if (move.kind === 'utility') {
      // A grab and a lift walk in to their reach, like an attack; a heal,
      // teleport, clone or the like is simply keyed.
      if (move.effect === 'grab' || move.effect === 'lift') {
        return stance(aimedAttack(keys, { seq, entry, profile, startup: move.startupTicks,
                                          needReach: true, reach: move.reach ?? 0,
                                          mp: move.allowedWhenShort ? 0 : move.mp }));
      }
      // A weapon is not made into hands already holding one: an answer asked
      // before the first one was out made a second ice sword, and the first
      // fell for Woody to take (2026-10-20T13-27-03, ticks 944-1074).
      return stance(keyedSpecial(keys, seq, entry, { blocked: move.effect === 'weapon' ? (a) => !!a.held : null,
                                                    mp: move.allowedWhenShort ? 0 : move.mp }));
    }
    // A projectile that weakens with distance fires only inside its full-damage
    // band. The answer is chosen against where the enemy was half a second ago;
    // in one run Rudolf had backed off to 280 by the time Henry pressed, and two
    // 150-MP blastpushes did 13 and 7.
    // A melee special walks in to its own reach first, as the punch does.
    // A short-lived projectile is offered for as long as it still does damage
    // (its option states how much at the enemy's distance), so it fires from
    // where the fighter stands and only walks in once the enemy is past its end.
    // John's force field is cast where he stands (B1, housekeeping-1202.md): the field forms ahead of him on his own
    // line, so neither a walk in to the push's reach nor a line-up comes first.
    const field = !!move.shield;
    const melee = move.kind === 'melee' && !field;
    return stance(aimedAttack(keys, { seq, entry, profile, homes: !!move.homes, onLine: !melee && !field, inPlace: field,
                                      // Timed at a jump only when the enemy is in one as it is planned
                                      // (the model times it from leapText); picked at an enemy on the ground, it goes.
                                      antiAir: melee && !!move.leaps && (move.startupTicks ?? 0) >= LONG_LEAP_TICKS
                                        && target?.doing === 'in_the_air',
                                      startup: move.startupTicks, mp: move.allowedWhenShort ? 0 : move.mp,
                                      needReach: !field && (melee || !!move.range),
                                      // The walk in stops where the option text says "inside its reach".
                                      reach: melee ? reachGap(move) - REACH_SLACK : (move.range ?? 0) - REACH_SLACK }));
  }

  // punish a helpless enemy: close the distance, then hit once in range
  if (name === 'rush_attack') {
    if (!target) return null;
    let closing = false;
    const step = (a) => {
      const t = enemy(a);
      closing = false;
      // An answer can arrive after the enemy has fallen: the rush pressed on
      // a downed enemy in three games of 2026-10-02 (21-03-15 t408,
      // 21-06-33 t1926, 21-24-10 t2178).
      if (!t || unhittable(t)) return { hold: [] };
      if (t.gap <= attackReach(profile, t) + REACH_SLACK && t.zGap <= BOT.AIM_MAX_Z) {
        // A plain Attack over an item picks it up: a rush pressed over a
        // lying weapon did (2026-09-25T04-27-43, tick 1385). Step off its line first.
        const item = itemUnderHand(a, dirTo(a.me, t));
        if (item) return { hold: [item.dz >= 0 ? keys.up : keys.down] };
        return { hold: [], tap: [keys.attack] };
      }
      closing = helpless(t);
      return { hold: toward(a, keys, t) };
    };
    // No other answer cuts in while walking in on a helpless enemy, until the
    // swing (`helpless`).
    step.committed = () => closing;
    return stance(step);
  }

  return null; // anything unrecognised is not executable
}

/**
 * The roll, one tick at a time: wait until the fighter can act, double-tap away
 * from the enemy, hold the run until the game shows running, then Defend.
 * A run that never starts within the budget gives up rather than pressing
 * Defend into a standing block.
 */
/**
 * Up or down to hold through a roll. Held, it carries the roll about 30 in
 * depth (measured: z 323 -> 352 and 359 -> 388 over the roll, none without),
 * which takes it off the enemy's line where a straight roll landed back on
 * it. Away from the enemy's line, unless the stage edge is nearer than that.
 * Only a roll whose frames carry a `dvz` is steered (Henry's 2, Julian's 3);
 * for the rest the held key moves only the run-up, 1-2 in the Dennis games.
 */
const ROLL_DZ = 30;
/** A roll's length in ticks (frames 102-107, about 13). */
const ROLL_TICKS = 14;
function rollSide(a) {
  const t = enemy(a);
  const { top = -Infinity, bottom = Infinity } = a.stageDepth ?? {};
  const room = { up: a.me.z - top, down: bottom - a.me.z };
  const away = !t ? null : t.z > a.me.z + 1 ? 'up' : t.z < a.me.z - 1 ? 'down' : null;
  if (away && room[away] >= ROLL_DZ) return away;
  return room.up >= room.down ? 'up' : 'down';
}
/**
 * The double-tap that starts a run: press, release and press in one tick
 * (`kb.quickDouble`, which lets go of a key already down first), then held
 * into the run. Null once the tap is done.
 */
function tapStep(ticks, key) {
  return ticks === 0 ? { hold: [key], run: key } : null;
}
function rollAway(keys) {
  let phase = 'ready';
  let dir = null;
  let side = null;
  let ticks = 0;
  const step = (a) => {
    const t = enemy(a);
    const now = doing(a.me);
    ticks++;
    if (phase === 'ready') {
      if (!t || !ACTIONABLE.has(now)) return { hold: [] };
      dir = dirTo(a.me, t) === 'right' ? 'left' : 'right';
      side = rollSide(a);
      phase = 'tap'; ticks = 0;
    }
    if (phase === 'tap') {
      const tap = tapStep(ticks, keys[dir]);
      if (tap) return tap;
      phase = 'run'; ticks = 0;
      return { hold: [keys[dir]] };
    }
    if (phase === 'run') {
      if (now === 'running') { phase = 'roll'; ticks = 0; return { hold: [keys[side]], tap: [keys.defend], special: true }; }
      if (ticks > RUN_START_TICKS) { phase = 'done'; return { hold: [] }; }
      return { hold: [keys[dir]] };
    }
    // Up or down held through the roll steers it off the line.
    if (phase === 'roll' && ticks <= ROLL_TICKS) return { hold: [keys[side]] };
    return { hold: [] };
  };
  // No turn toward the enemy until the roll is over: a turn tap between the
  // two taps of the run broke the double-tap, and 14 of 70 rolls went back
  // and forth instead (2026-10-02T14-45-30, ticks 506-524).
  step.noTurn = () => phase === 'tap' || phase === 'run' || (phase === 'roll' && ticks <= ROLL_TICKS);
  return step;
}
/**
 * A jump away from the enemy. The direction is read as
 * the fighter leaves the ground (frames 210-212, about 6 ticks for every
 * fighter), so it is held until then; once in the air a tap toward the enemy
 * turns to face it for the landing. Committed while in the air, so a new
 * answer does not drop the turn.
 *
 * It waits while a key toward the enemy is still down (a turn tap lasts about
 * 3 ticks), and its away key may be pressed inside the double-tap window: with
 * the away key held back and the turn tap still down, Henry jumped into Davis
 * and lost 56 hp (2026-10-02T17-58-16, tick 1205).
 */
/**
 * A plain jump: straight up (no direction held) or toward the enemy (council lf2-s8 D7). Pressed from a standing or
 * walking frame like the jump back; turned to face the enemy once in the air if it ended up behind.
 */
function jumpWith(keys, toward) {
  let phase = 'ready';
  let dir = null;
  let ticks = 0;
  const run = (a, { down = [] } = {}) => {
    const t = enemy(a);
    ticks++;
    if (phase === 'ready') {
      if (!t || !CAN_START.has(doing(a.me))
          || !STANDING.has(framesFor(a.me.id)?.[a.me.frame]?.state ?? 0)) return { hold: [] };
      dir = toward ? dirTo(a.me, t) : null;
      if (dir && down.includes(keys[opposite(dir)])) return { hold: [] };
      phase = 'takeoff'; ticks = 0;
      return { hold: dir ? [keys[dir]] : [], tap: [keys.jump] };
    }
    if (phase === 'takeoff') {
      if (ticks < JUMP_TAKEOFF) return { hold: dir ? [keys[dir]] : [] };
      phase = 'air'; ticks = 0;
    }
    if (phase === 'air') {
      if (doing(a.me) !== 'in_the_air' && ticks > 2) { phase = 'done'; return { hold: [] }; }
      if (t && !t.infront && ticks > 2) return { hold: [], tap: [keys[dirTo(a.me, t)]] };
    }
    return { hold: [] };
  };
  run.busy = () => phase === 'takeoff' || phase === 'air';
  run.committed = run.busy;
  return run;
}

function jumpBack(keys) {
  let phase = 'ready';
  let dir = null;
  let ticks = 0;
  const run = (a, { down = [] } = {}) => {
    const t = enemy(a);
    ticks++;
    if (phase === 'ready') {
      if (!t || !CAN_START.has(doing(a.me))
          || !STANDING.has(framesFor(a.me.id)?.[a.me.frame]?.state ?? 0)) return { hold: [] };
      // An answer asked for up close can arrive after a jump back already
      // happened: Freeze jumped from 43 to 247, then again to 372 on
      // Jev's answer (2026-10-02T18-07-34, ticks 771-823; note "jumping back
      // twice is redundant"). Out of reach already, there is nothing to jump from.
      if (t.gap > RUN_OUT_MAX_X) { phase = 'done'; return { hold: [] }; }
      dir = dirTo(a.me, t) === 'right' ? 'left' : 'right';
      if (down.includes(keys[opposite(dir)])) return { hold: [] };
      phase = 'takeoff'; ticks = 0;
      return { hold: [keys[dir]], tap: [keys.jump] };
    }
    if (phase === 'takeoff') {
      if (ticks < JUMP_TAKEOFF) return { hold: [keys[dir]] };
      phase = 'air'; ticks = 0;
    }
    if (phase === 'air') {
      if (doing(a.me) !== 'in_the_air' && ticks > 2) { phase = 'done'; return { hold: [] }; }
      if (t && !t.infront) return { hold: [], tap: [keys[dirTo(a.me, t)]] };
    }
    return { hold: [] };
  };
  run.busy = () => phase === 'takeoff' || phase === 'air';
  run.committed = run.busy;
  return run;
}
/** Ticks the jump's direction is held: frames 210-212 and one to spare. */
const JUMP_TAKEOFF = 8;

/**
 * A run at the enemy or away from it, ended by a press the other way.
 *
 * LF2 keeps a run going after the key is let go; only the opposite direction,
 * an attack, a jump or Defend ends it. The old burst double-tapped, held for
 * 520 ms and let go, and the run went on: in one run Henry ran in from x 56,
 * past Rudolf and into the right edge of the stage, then spent his last 250 hp
 * there, every run away pressing into the edge with his back to Rudolf. So
 * the run is held while it has somewhere to go, stopped, and then he turns to
 * face the enemy.
 */
function runStance(keys, { toward, stopGap }) {
  let phase = 'ready';
  let dir = null;
  let ticks = 0;
  return (a) => {
    const t = enemy(a);
    const now = doing(a.me);
    ticks++;
    if (phase === 'ready') {
      if (!t || !ACTIONABLE.has(now)) return { hold: [] };
      dir = toward ? dirTo(a.me, t) : opposite(dirTo(a.me, t));
      // Already inside the stop gap: a run would start and brake on its first tick, a 5-tick skid (Neon's video
      // trial, 2026-11-22T20-30-38 t600-606 and t610-615).
      phase = roomTo(a, dir) < RUN_START_ROOM || (toward && t.gap <= stopGap(a)) ? 'done' : 'tap';
      ticks = 0;
    }
    if (phase === 'tap') {
      const tap = tapStep(ticks, keys[dir]);
      if (tap) return tap;
      phase = 'run'; ticks = 0;
    }
    if (phase === 'run') {
      const there = !t || roomTo(a, dir) < RUN_EDGE || inLane(wallAhead(a, t, dir === 'right' ? 1 : -1))
        || (toward ? dirTo(a.me, t) !== dir || t.gap <= stopGap(a) : ticks > RUN_TICKS);
      const never = now !== 'running' && ticks > RUN_START_TICKS;
      if (!there && !never) return { hold: [keys[dir]] };
      phase = 'stop'; ticks = 0;
    }
    if (phase === 'stop') {
      // Pressed on every other read, since held on it would walk back.
      if (now === 'running' && ticks <= 6) return ticks % 2 ? { hold: [] } : { hold: [keys[opposite(dir)]] };
      phase = 'done';
    }
    if (t && !t.infront && ACTIONABLE.has(now)) return { hold: [], tap: [keys[dirTo(a.me, t)]] };
    return { hold: [] };
  };
}
/**
 * A run attack, or a dash attack (a jump from the run, then Attack), one tick
 * at a time.
 *
 * As a timed burst it pressed from wherever the fighter was. Started while
 * Henry was down or crouching, the double-tap was lost, the Jump became a
 * plain jump and the Attack his 20-MP arrow from the air, fired at a Rudolf
 * lying on the floor. So it starts only from a stance that can run, at an
 * enemy that can be hit, and gives up without jumping if the run never shows.
 */
function chargeStance(keys, { dash, reach, band = null, dashMove = null, swing = 0, skid = RUN_SKID, header = null }) {
  const near = band?.near ?? DASH_MIN_GAP, far = band?.far ?? Infinity;
  const dashReach = (dashMove?.reach ?? reach) + REACH_SLACK;
  const startup = dashMove?.startupTicks ?? 0;
  let phase = 'ready';
  let dir = null;
  let ticks = 0;
  // How far ahead of us the enemy was on the last tick, for the dash's closing speed.
  let lastAhead = null;
  // Our depth on the last tick, for the dash's speed in depth.
  let lastZ = null;
  // The smallest gap seen in the run, and the tick it was seen.
  let closest = Infinity;
  let closestAt = 0;
  let atHelpless = false;
  const run = (a) => {
    const t = enemy(a);
    atHelpless = !!t && helpless(t);
    const now = doing(a.me);
    ticks++;
    // (A charge no longer waits or stops while something comes down our line: the model sees it in the state and
    // chose the charge; lf2-s6 step b, with the early block and the attack freezes.)
    if (phase === 'ready') {
      if (!t || unhittable(t) || !ACTIONABLE.has(now)) return { hold: [] };
      closest = Infinity;
      // The run starts off the enemy's line and runs diagonally, steering in
      // depth on the way, whenever that steering gets it in line by the swing
      // (`runLevels`). A run moves only 1.6 a tick in depth (running_speedz),
      // so from farther off it walks in depth and toward the enemy at once
      // until the run can take the rest. Lined up first by walking straight up, Davis
      // stood 30 ticks with x unchanged while Firen drank 385 away and 82 off
      // his line, and the drink was over before the run reached him
      // (2026-11-17T18-03-21, ticks 1036-1075; the user, 2026-11-18). Run
      // attacks started 111 off the line swung past Firen (2026-09-24T20-28-06,
      // ticks 1652-1705), and a run ended off the line before the super punch
      // (note 2026-10-02T17-58-16, tick 1264): the swing below waits until level.
      // Nor with a wall in the way, which stops the run: the walk goes round
      // it. Checked before lining up, which would walk into a wall on the
      // enemy's depth: Freeze held Up for 42 ticks under his own columns with
      // Woody behind them (note 2026-10-20T22-42-13, tick 1148).
      if (wallBetween(a, t)) return { hold: toward(a, keys, t) };
      // A dash attack runs whenever a dash jumped on the run's way in meets
      // the enemy's depth as it hits (`dashPlan`); too deep for that, or
      // deeper than the longest dash from the band carries, it walks in depth
      // first, toward the enemy as well while it is past the band.
      // Inside the band no dash is left, and the run's own attack is used.
      if (dash && Math.abs(t.z - a.me.z) > BOT.AIM_MAX_Z && !(t.gap < near && runLevels(a, t, header, reach + skid))) {
        const along = t.gap > far ? [keys[dirTo(a.me, t)]] : [];
        const plan = dashPlan(a, t, header, near, far, dashReach);
        if (!plan.ahead || Math.abs(t.z - a.me.z) > plan.deepest) return { hold: [...depthTo(a, keys, t.z), ...along] };
      }
      if (!dash && Math.abs(t.z - a.me.z) > BOT.AIM_MAX_Z && !runLevels(a, t, header, reach + skid)) {
        const along = t.gap > reach + skid ? [keys[dirTo(a.me, t)]] : [];
        return { hold: [...depthTo(a, keys, t.z), ...along] };
      }
      dir = dirTo(a.me, t);
      phase = now === 'running' && a.me.facing === dir ? 'run' : 'tap';
      ticks = 0;
    }
    // An enemy that crosses over before the run is under way is run at from
    // where it is now. Held to the first side, Dennis ran and swung away from a
    // Freeze that had slid past him (2026-09-25T13-35-04, ticks 825-829).
    const behind = t && dirTo(a.me, t) !== dir && Math.abs(t.x - a.me.x) > BOT.X_DEADZONE;
    if (behind && (phase === 'tap' || (phase === 'run' && now !== 'running'))) {
      phase = 'ready';
      return { hold: [] };
    }
    // Run past the enemy, the swing goes the other way, so the run is stopped
    // instead, which also turns the fighter back to it.
    if (behind && phase === 'run') { phase = 'stop'; ticks = 0; }
    // An enemy running away as fast as the fighter is never reached, so a run
    // that stops gaining on it is stopped and the choice goes back to Jev.
    // Swung on a timer instead, Henry's run attacks went off from 139-207
    // away at a Rudolf running from him (2026-09-27T18-19-13, ticks 233-706).
    if (phase === 'run' && now === 'running' && t) {
      if (t.gap < closest - CLOSING_MIN) { closest = t.gap; closestAt = ticks; }
      if (ticks - closestAt > NOT_CLOSING_TICKS) { phase = 'stop'; ticks = 0; }
    }
    if (phase === 'tap') {
      const tap = tapStep(ticks, keys[dir]);
      if (tap) return tap;
      phase = 'run'; ticks = 0;
    }
    // A wall come into our lane ahead stops the run, as it does run_in's.
    if (phase === 'run' && t && inLane(wallAhead(a, t, dir === 'right' ? 1 : -1))) { phase = 'stop'; ticks = 0; }
    if (phase === 'run') {
      if (now !== 'running') {
        if (ticks > RUN_START_TICKS) { phase = 'done'; return { hold: [] }; }
        return { hold: [keys[dir]] };
      }
      // Closer than a dash carries, the dash goes past the enemy (Henry ended
      // 166 behind Rudolf that way), so the run's own attack is used instead.
      // Depth is steered during the run, and the swing waits until it is level.
      const steer = t ? depthTo(a, keys, t.z) : [];
      const level = t && Math.abs(t.z - a.me.z) < BOT.HIT_Z;
      if (!level && ticks >= CHARGE_GIVE_UP && !runLevels(a, t, header, reach + skid)
          && !(dash && dashPlan(a, t, header, near, far, dashReach).ahead)) { phase = 'done'; return { hold: [] }; }
      // The dash jumps only from inside the gaps it hits from (`dashBand`),
      // and runs on until then. It jumped as soon as it was running and level,
      // from 242 into Deep's ball (2026-09-28T20-52-43, tick 1081), and 18% of
      // the recorded jumps from beyond the band hit.
      // Off the line, the dash goes diagonally: the depth key held as it jumps
      // gives it dash_distancez a tick in depth for the whole flight (px.js
      // sets the dash's speed in depth once, at the jump), against
      // running_speedz 1.6 for the run, and the CPU sees little off its own
      // line (lf2.fandom.com/wiki/Bot_behavior; diagonal dash attacks are the
      // guides' answer to a CPU hero, lfcg.forumotion.net/t180). It jumps on
      // the tick the depth it carries meets the enemy's as it hits. Until
      // then the run goes straight, so the gap along closes on the depth.
      const plan = dash && t ? dashPlan(a, t, header, near, far, dashReach) : null;
      const angled = !!plan && !level && plan.now;
      // Steered only while no dash from the band would meet it, or to stay level.
      const keepZ = level || !plan?.ahead ? steer : [];
      if (dash && t && t.gap > far) return { hold: [keys[dir], ...keepZ] };
      if (dash && t && t.gap >= near) {
        if (!level && !angled) return { hold: [keys[dir], ...keepZ] };
        phase = 'dash'; ticks = 0; lastAhead = aheadOf(a, t); lastZ = a.me.z;
        return { hold: [keys[dir], ...(angled ? steer : [])], tap: [keys.jump] };
      }
      if (dash) {
        if (!level) return { hold: [keys[dir], ...steer] };
        phase = 'done'; return { hold: [keys[dir]], tap: [keys.attack] };
      }
      // Swung once in reach, with the ground the run slides on during the swing,
      // less what an enemy moving away covers meanwhile: swung from over 40
      // past reach, 13 of 27 run attacks landed (48%), against 138 of 190
      // (73%) from 1-40 past it (runs since 09-28); the first of three in
      // 2026-10-02T21-03-15 (tick 330) went at a Davis sliding away.
      const receding = t ? Math.max(0, -(t.xComing ?? 0)) * swing : 0;
      const there = !t || t.gap + receding <= reach + skid;
      if (!there || !level) return { hold: [keys[dir], ...steer] };
      phase = 'done';
      return { hold: [keys[dir]], tap: [keys.attack] };
    }
    if (phase === 'stop') {
      // Pressed on every other read, since held on it would walk back.
      if (now === 'running' && ticks <= 6) return ticks % 2 ? { hold: [] } : { hold: [keys[opposite(dir)]] };
      phase = 'done';
    }
    if (phase === 'dash') {
      // Attack is pressed during the forward dash frame (state 5, facing the
      // way it dashes; the backward one takes no Attack) on the first tick the
      // hit would land in reach: the gap 1 + startup ticks on, at the speed it
      // is closing now. Pressed 5 ticks in only if the gap was within 99 then,
      // 8 of 14 dash jumps from inside the band never pressed, the gap still
      // 102-152 and closing about 20 a tick, and flew past the enemy
      // (2026-09-28T22-28 to 23-08, 1 hit). Across all runs, dash attacks
      // whose predicted gap was 30-90 hit 37 of 46 times (80%), under 0 hit 0 of 54,
      // over 90 hit 15 of 89 (17%) (scratch/dash-press-check.mjs).
      const frame = framesFor(a.me.id)?.[a.me.frame];
      if (frame?.state !== 5 || a.me.facing !== dir) {
        // Kept current while the dash has not left the ground, so its first airborne read measures one tick of
        // closing, not two (a stale value aborted the dash before Attack: 2026-11-22T20-28-05 t945).
        if (t) lastAhead = aheadOf(a, t);
        if (ticks <= DASH_START_TICKS) return { hold: [keys[dir]] };
        phase = 'done'; return { hold: [] };
      }
      const ahead = t ? aheadOf(a, t) : null;
      const closing = ahead !== null && lastAhead !== null ? lastAhead - ahead : 0;
      lastAhead = ahead;
      const atHit = ahead === null ? -1 : ahead - closing * (1 + startup);
      // Where the dash will be in depth when the hit lands: a diagonal dash
      // is still moving in depth when Attack is pressed.
      const zSpeed = lastZ === null ? 0 : a.me.z - lastZ;
      lastZ = a.me.z;
      const zAtHit = t ? Math.abs(t.z - (a.me.z + zSpeed * (1 + startup))) : Infinity;
      // Down, in the air, or passed: the swing would be wasted.
      if (!t || unhittable(t) || atHit < 0) { phase = 'done'; return { hold: [] }; }
      if (zAtHit < BOT.HIT_Z && atHit <= dashReach) { phase = 'done'; return { hold: [], tap: [keys.attack] }; }
      return { hold: [keys[dir]] };
    }
    return { hold: [] };
  };
  run.busy = () => phase !== 'ready' && phase !== 'done';
  // In the air on a dash the swing is still to be pressed, and nothing else can be done until the landing, so a new
  // answer waits for it. Without this a late answer replaced the dash before Attack (elephant, 2026-11-18T23-08-58
  // tick 1157: Davis flew past a guard-broken Firen; student Fx, 2026-11-18T22-51-01 tick 199).
  run.committed = () => run.busy() && (atHelpless || phase === 'dash');
  return faced(keys, run);
}
/**
 * An enemy in the dance of pain or a broken guard (a frame with an itr kind
 * 6): it cannot act or block, and Attack on it is the super punch. A run or
 * walk in at one is committed until the swing, so no other answer cuts in:
 * when the pain rush was the bot's (2026-10-02 to 11-04), runs cut by an
 * answer before the swing (Oct 2-4, difficult) cost the enemy 16.1 HP and
 * dropped it 6 of 12 times, against 35.6 HP and 39 of 40 for runs let go on
 * (scratch/rush-cut-outcome.mjs).
 */
const helpless = (t) => !!framesFor(t.id)?.[t.frame]?.itr?.some((i) => i.kind === 6);
/** Ticks into a run after which a charge that never got level gives up, unless its steering still gets it there. */
const CHARGE_GIVE_UP = 16;
/**
 * Whether a run started (or going on) now gets in line with the enemy
 * (AIM_MAX_Z, as every melee aim) before it is in reach to swing: the depth it
 * steers in the ticks the run takes along, running_speedz a tick, with the
 * run at 1/1.2 of its speed while a depth key is held (px.js divides the
 * run's speed along by 1.2 that tick). False without the header's speeds,
 * which keeps the old line-up-first.
 */
function runLevels(a, t, header, swingAt) {
  if (!t || !header?.running_speed || !header?.running_speedz) return false;
  const closing = header.running_speed / 1.2 - Math.max(0, -(t.xComing ?? 0));
  if (closing <= 0) return false;
  const ticks = Math.max(0, t.gap - swingAt) / closing;
  return Math.abs(t.z - a.me.z) - BOT.AIM_MAX_Z <= header.running_speedz * ticks;
}
/**
 * A diagonal dash, jumped from inside the band (`near` to `far` along): the
 * depth key held at the jump moves it dash_distancez a tick in depth for the
 * whole flight, as dash_distance along (px.js sets both once, at the jump).
 * Attack goes in on the first tick its hit lands within `reach` (the dash
 * stance's press), so the hit comes ceil((gap - reach) / closing) ticks after
 * the jump, and the depth left then is what it covered less the gap in depth.
 * A jump fits when that is within AIM_MAX_Z, as every melee aim. The run to
 * the jump goes straight, running_speed a tick, so the depth stays as it is.
 * `ahead`: a jump fits on some tick of the run from here. `now`: it fits
 * from here, and no later tick's would come out nearer the line.
 * Neither without the header's speeds.
 */
function dashPlan(a, t, header, near, far, reach) {
  const none = { now: false, ahead: false, deepest: 0 };
  if (!t || !header?.dash_distance || !header?.dash_distancez || !header?.running_speed) return none;
  const away = Math.max(0, -(t.xComing ?? 0));
  const dashClosing = header.dash_distance - away;
  const runClosing = header.running_speed - away;
  if (dashClosing <= 0 || runClosing <= 0) return none;
  const dz = Math.abs(t.z - a.me.z);
  const miss = (g) => Math.abs(dz - header.dash_distancez * Math.max(0, Math.ceil((g - reach) / dashClosing)));
  const fits = (g) => g >= near && g <= far && miss(g) <= BOT.AIM_MAX_Z;
  let best = Infinity;
  for (let g = t.gap - runClosing; g >= near; g -= runClosing) if (fits(g)) best = Math.min(best, miss(g));
  const now = fits(t.gap) && miss(t.gap) <= best;
  // The depth the longest dash from the band carries.
  const deepest = header.dash_distancez * Math.ceil((far - reach) / dashClosing);
  return { now, ahead: now || best < Infinity, deepest };
}
/** Ticks after the dash's Jump that the crouch may take before the dash shows. */
const DASH_START_TICKS = 4;
/** How far ahead of the fighter the enemy is, along the way it runs. */
const aheadOf = (a, t) => (a.me.facing === 'left' ? -t.dx : t.dx);
/** A run that has not closed the gap by CLOSING_MIN in NOT_CLOSING_TICKS is stopped. */
const CLOSING_MIN = 8;
const NOT_CLOSING_TICKS = 6;
/** A weapon closer than this sideways is passing through, not coming from a side. */
const PASSING_DX = 12;
/** Ticks a run away is held once running, about half a second. */
const RUN_TICKS = 16;
/** Ground a run needs ahead to start, and the ground at which it is stopped. */
const RUN_START_ROOM = 120;
const RUN_EDGE = 80;
/** A run stopped by the opposite key still slides on. */
const RUN_SKID = 40;
/**
 * The allowance for a run at a helpless enemy, still sliding from the hit
 * that put it there: Henry swung from 116 at a Davis sliding away and missed,
 * then again from 86 and hit (note 2026-10-04T18-30-32, tick 549); the pain
 * rush's runs since 09-28 landed 19 of 20 swung within reach + 19, 11 of 19
 * from 20-49 past it (scratch/pain-rush-swing.mjs).
 */
const HELPLESS_SKID = 20;
/** Ground past the enemy's reach where close_distance stops: what it covers while we react. */
const CLOSE_SLACK = 40;
/** Gap in x at which close_distance stops: our stand-off, or past the enemy's reach. */
export const closeStopAt = (profile, me, t) =>
  Math.max(standoffFor(profile, me.mp), upperHand(t) ? 0 : meleeReach(profileFor(t.name)) + CLOSE_SLACK);
/** The stop just outside the enemy's reach, where v7's menu has two walks; null where another stop is in force. */
export const reachStopAt = (profile, me, t) =>
  (!upperHand(t) && !standoffFor(profile, me.mp) ? meleeReach(profileFor(t.name)) + CLOSE_SLACK : null);
/** Ground between the fighter and the stage edge in a direction. */
const roomTo = (a, dir) => (dir === 'left' ? a.me.x : (a.stageWidth ?? Infinity) - a.me.x);
const opposite = (dir) => (dir === 'right' ? 'left' : 'right');
/** What a fighter can start a run from. */
const ACTIONABLE = new Set(['neutral', 'walking', 'running']);
/** The one-frame double-tap shows the run on the next frame; given up after this. */
const RUN_START_TICKS = 6;

/** The move an option name refers to, matched the way the name was built. */
export const findSpecial = (profile, name) =>
  profile?.moves?.find((m) => `special_${label(m)}` === name) ?? null;

/** The nearest threat, re-read each tick because it moves and can die. */
const enemy = (arena) => arena.threats[0] ?? null;

const dirTo = (me, t) => (t && t.x >= me.x ? 'right' : 'left');

/**
 * Walk at something, correcting depth as well as distance. A target that is
 * level in `x` but a long way off in `z` is the common case for an item lying
 * just above or below us, and pressing a sideways key at it only walks past —
 * so the sideways key is dropped once the horizontal gap is closed and the
 * depth keys do the rest.
 *
 * `stopAt` is the range to hold: past it the sideways key is dropped even
 * though the gap is still real, which is what keeps a ranged fighter from
 * walking into the melee. Depth is still corrected, because depth is what makes
 * a fired move connect. The depth dead zone is the CPU's own 3.
 */
function toward(arena, keys, t, { stopAt = 0, xDead = BOT.X_DEADZONE, zDead = BOT.Z_DEADZONE,
                             noDepth = false } = {}) {
  if (!t) return [];
  const out = [];
  const dx = t.x - arena.me.x;
  const dz = onStage(arena, t.z) - arena.me.z;
  const wall = Math.abs(dx) > xDead && Math.abs(dx) > stopAt ? wallAhead(arena, t, Math.sign(dx)) : null;
  if (wall) {
    const clear = wall.zHalf + WALL_Z_MARGIN;
    // In its lane: round it in depth, on the side nearer the target's depth
    // unless that is off the stage. Touching it, the game refuses every move
    // toward it, depth too (Louis held Right and Up for 130 ticks), so step
    // back from it at the same time.
    if (inLane(wall)) {
      const near = t.z >= wall.z ? 1 : -1;
      // Over it in x, only its depth edge is in the way: the step round it
      // would walk into it.
      if (depthBlock(arena, near)) return depthStep(arena, keys, near);
      const fits = (s) => onStage(arena, wall.z + s * clear) === wall.z + s * clear
        && !(arena.walls ?? []).some((o) => o !== wall && Math.abs(o.dx - wall.dx) < o.half + wall.half + BODY_HALF
          && Math.abs(o.z - (wall.z + s * clear)) < o.zHalf + WALL_Z_MARGIN);
      // No way round on the stage, and touching an ice column: Attack breaks
      // it, only with nothing coming at us. Let go during the swing, so the
      // next press is a new one. A stone or box is left alone: Attack beside
      // it would pick it up, and the fighters don't carry things.
      if (!fits(near) && !fits(-near) && wall.breaks && Math.abs(wall.dx) <= wall.half + BODY_HALF + WALL_CONTACT
          && breakSafe(arena)) {
        return ['neutral', 'walking', 'running'].includes(doing(arena.me)) ? [keys.attack] : [];
      }
      const side = fits(near) || !fits(-near) ? near : -near;
      out.push(keys[side > 0 ? 'down' : 'up']);
      if (Math.abs(wall.dx) <= wall.half + BODY_HALF + WALL_CONTACT) out.push(keys[dx >= 0 ? 'left' : 'right']);
      return out;
    }
    // Beside it: pass it without stepping back into its lane.
    out.push(keys[dx >= 0 ? 'right' : 'left']);
    const into = (wall.z - arena.me.z) * dz > 0;
    if (!noDepth && !into) {
      if (dz < -zDead) out.push(keys.up);
      if (dz > zDead) out.push(keys.down);
    }
    return out;
  }
  // The x dead zone is the CPU's own 6, not the tighter depth one. At 3 the key
  // flickered on and off — and flipped sides — as dx wobbled ±4 around zero with
  // the enemy standing on top of us, which read as the fighter tapping left and
  // right in place.
  if (Math.abs(dx) > xDead && Math.abs(dx) > stopAt) out.push(keys[dx >= 0 ? 'right' : 'left']);
  if (!noDepth) {
    if (dz < -zDead) out.push(keys.up);
    if (dz > zDead) out.push(keys.down);
  }
  return out;
}

/**
 * Beyond this past the stop, close_distance lines depth up only loosely: about
 * the x two fighters close in the 5 ticks a 13 depth step takes.
 */
const LINE_UP_GAP = 60;

/** Room kept from a wall's depth edge when going round it. */
const WALL_Z_MARGIN = 6;
/** Gap to a wall's body edge within which we count as touching it. */
const WALL_CONTACT = 6;
/** How far beyond a wall's edge one ahead starts to count. */
const WALL_LOOK = 40;

/**
 * A wall (`arena.walls`) ahead in direction `sign`, before the target and
 * within WALL_LOOK of our body: one that would stop the walk or the run.
 */
function wallAhead(arena, t, sign) {
  const gap = Math.abs(t.x - arena.me.x);
  return (arena.walls ?? []).find((w) => Math.sign(w.dx) === sign
    && Math.abs(w.dx) - w.half - BODY_HALF <= WALL_LOOK && Math.abs(w.dx) - w.half < gap
    && Math.abs(w.dz) < w.zHalf + WALL_Z_MARGIN + WALL_LOOK) ?? null;
}

/** A wall on our depth, which walking or running straight would hit. */
const inLane = (w) => !!w && Math.abs(w.dz) < w.zHalf + WALL_Z_MARGIN;

/**
 * A wall between us and the enemy that a move along our line would meet: on
 * our depth, or on the enemy's, where lining up with it would put us. A run
 * attack is not started with one there, as it stops the run.
 */
function wallBetween(arena, t) {
  const sign = Math.sign(t.x - arena.me.x);
  const gap = Math.abs(t.x - arena.me.x);
  return (arena.walls ?? []).find((w) => Math.sign(w.dx) === sign && Math.abs(w.dx) - w.half < gap
    && (inLane(w) || Math.abs(t.z - w.z) < w.zHalf + WALL_Z_MARGIN)) ?? null;
}

/** An enemy this near and attacking counts as a hit coming. */
const BREAK_CLEAR_GAP = 100;
/** Nothing on its way to us: no weapon on our line, and no enemy attacking within BREAK_CLEAR_GAP. */
const breakSafe = (arena) => !laneDanger(arena)
  && !arena.threats.some((e) => e.doing === 'attacking' && e.gap <= BREAK_CLEAR_GAP);

/** Depth `z` moved inside the stage's depth limits, where the fighter can stand. */
function onStage(arena, z) {
  const { top = -Infinity, bottom = Infinity } = arena.stageDepth ?? {};
  return Math.min(bottom, Math.max(top, z));
}

/** The depth keys that walk toward depth `z`, stopping within a step of it (the walk's own dead zone). */
function depthTo(arena, keys, z) {
  const dz = onStage(arena, z) - arena.me.z;
  return dz < -BOT.Z_DEADZONE ? depthStep(arena, keys, -1) : dz > BOT.Z_DEADZONE ? depthStep(arena, keys, 1) : [];
}

/**
 * A wall that a depth step `step` (-1 up, 1 down) walks into: over our x and
 * at its depth edge on that side, where the game refuses the step. Freeze
 * held Up for 42 ticks under his own columns, 15 below them
 * (2026-10-20T22-42-13, ticks 1049-1092). The one in front first, since
 * Attack goes out that way.
 */
function depthBlock(arena, step) {
  const ahead = arena.me.facing === 'right' ? 1 : -1;
  return (arena.walls ?? []).filter((w) => Math.abs(w.dx) < w.half + BODY_HALF && Math.sign(w.dz) === step
    && Math.abs(w.dz) < w.zHalf + WALL_Z_MARGIN)
    .sort((p, q) => (Math.sign(q.dx) === ahead) - (Math.sign(p.dx) === ahead) || Math.abs(p.dx) - Math.abs(q.dx))[0] ?? null;
}

/**
 * The keys for a depth step, or the way past a wall that refuses it: an ice
 * column is broken with one Attack, turning to it first, with nothing coming
 * at us; anything else is walked out from under, away from its middle.
 * Running, a press would be the run attack, so the step is dropped.
 */
function depthStep(arena, keys, step) {
  const wall = depthBlock(arena, step);
  if (!wall) return [keys[step < 0 ? 'up' : 'down']];
  const side = wall.dx >= 0 ? 'right' : 'left';
  if (wall.breaks && breakSafe(arena)) {
    if (!['neutral', 'walking'].includes(doing(arena.me))) return [];
    return arena.me.facing === side ? [keys.attack] : [keys[side], keys.attack];
  }
  return doing(arena.me) === 'running' ? [] : [keys[side === 'right' ? 'left' : 'right']];
}

/**
 * A weapon that is going to pass through our lane: in the air, inside the
 * CPU's own dodge range and depth. While one is, closing in does not follow
 * the enemy's depth, which would walk into the weapon's line.
 */
const weaponOnLane = (arena) =>
  airborne(arena).find((i) => i.hostile
    && i.zGap <= BOT.DODGE_Z && i.range <= BOT.DODGE_X) ?? null;

/** Options that press attack and cannot be cancelled once started. */
export const isAttackOption = (name) => name === 'shoot' || name === 'punch'
  || name === 'jump_attack' || name === 'run_attack' || name === 'dash_attack'
  || name.startsWith('special_') || name === 'rush_attack';

/**
 * The keys of the landing move the model chose (`landingOptions`), for the
 * flip's last rowing frame and the crouch (`landingKeys`): Defend rolls, an
 * arrow with Jump dashes that way; anything else presses nothing.
 */
export function landingStep(choice, arena, keys) {
  if (choice === 'land_roll') return { hold: [], tap: [keys.defend] };
  const t = enemy(arena);
  if (!t || (choice !== 'land_dash_away' && choice !== 'land_dash_toward')) return { hold: [] };
  const to = dirTo(arena.me, t);
  return { hold: [keys[choice === 'land_dash_toward' ? to : to === 'right' ? 'left' : 'right']], tap: [keys.jump] };
}

/** `runs`: the stance double-taps on purpose, or a re-press cannot start a run, so the keyboard lets it re-press a direction at once. */
/** `stop`: a run already going is stopped first (`stopRunFirst`, applied in `planAction`). */
const stance = (step, { runs = false, stop = !runs } = {}) => ({ kind: 'stance', step, busy: step.busy ?? (() => false),
                            committed: step.committed ?? (() => false), runs, stop });

/**
 * A run left going by an earlier answer, stopped before the stance starts.
 * A run goes on with no key held, so a stance that took over from run_in
 * mid-run carried the fighter on into the enemy: Louis twice into Freeze's
 * ice under close_distance (2026-10-10T09-39-07, ticks 325-351 and
 * 1085-1124), Deep into a Rudolf getting up under close_distance, then
 * jump_back, which cannot start from a run (2026-10-10T09-43-38, ticks
 * 371-412; notes "why did he run into the enemy?", "drex ran into the
 * enemy"). One press the other way stops it; the next press of that key,
 * the stop's second or the stance's own (jump_back holds the same key), comes
 * after the double-tap window, so it cannot start a run back.
 */
const STOP_REPRESS_TICKS = 7;
const STOP_GIVE_UP_TICKS = 14;
function stopRunFirst(step, keys) {
  let ticks = 0;
  let dir = null;
  let done = false;
  return (a, o) => {
    if (!done && ticks < STOP_GIVE_UP_TICKS && (doing(a.me) === 'running' || (dir && ticks % STOP_REPRESS_TICKS))) {
      dir ??= opposite(a.me.facing);
      return ticks++ % STOP_REPRESS_TICKS === 0 ? { hold: [keys[dir]] } : { hold: [] };
    }
    done = true;
    return step(a, o);
  };
}

/** Which of the offered options the executor can actually carry out. */
export function executableOptions(options, ctx) {
  const out = {};
  for (const [name, description] of Object.entries(options)) {
    if (planAction(name, ctx)) out[name] = description;
  }
  return out;
}
