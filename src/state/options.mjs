
import { damageAt } from '../lf2data/profile.mjs';
import { swingSpan } from '../lf2data/swing.mjs';
import { contactReach, ticksToEnd, nextHit, holdTransform, BODY_HALF, linkName, baseLinkName, drainFrames } from '../lf2data/frames.mjs';
import { renameLink, renameMove } from '../lf2data/move-names.mjs';
import { specialDesc } from './enemykit.mjs';
import { standoffOf, PRESS_EVERY, BOT, LINE_Z, JUMP_TO_ATTACK } from './bot.mjs';
import { twoBeat, SPECIAL_SEQUENCE } from '../executor/press-plan.mjs';
import { framesFor, headerFor, idFor, profileById, weapons, REELING, index } from '../lf2data/tables.mjs';

const JUDGEMENT = ['targetDown'];
const filtersNamed = (names) => new Set(names.map((s) => s.trim()).filter(Boolean).flatMap((s) => (s === 'judgement' ? JUDGEMENT : [s])));
let FILTERS_OFF = filtersNamed((process.env.MENU_FILTERS_OFF ?? '').split(','));
export function setMenuFiltersOff(names) { FILTERS_OFF = filtersNamed(names); }
export const filterOn = (rule) => !FILTERS_OFF.has(rule);
const FREE_TO_BLOCK = new Set(['neutral', 'walking', 'running', 'blocking', 'rolling']);
const FREE_TO_SWING = new Set([...FREE_TO_BLOCK, 'attacking', 'winding_up_attack']);


const FREE_DOING = new Set(['standing', 'neutral', 'walking', 'running', 'blocking', 'in_the_air', 'landing', 'dashing', 'shooting']);
const RUN_IN_WINDOW = new Set([...REELING, 'broken_guard', 'caught', 'frozen', 'drinking', 'casting']);
const GRAVITY = 1.7;
export function landsIn(t) {
  if (!Number.isFinite(t?.vy) || !Number.isFinite(t?.y) || (t.y >= 0 && t.vy >= 0)) return null;
  let { y, vy } = t, n = 0;
  while (n < 120) { y += vy; n++; if (y >= -1e-4) return n; vy += GRAVITY; }
  return null;
}


const fighterIdOf = (profile) => idFor(profile?.name);

const areaZCache = new Map();
export function areaZWidth(myId, move) {
  if (!move?.area || myId == null) return BOT.AIM_MAX_Z;
  const key = `${myId}:${move.entry}`;
  if (areaZCache.has(key)) return areaZCache.get(key);
  const cf = framesFor(myId);
  let maxZ = 0;
  const ops = [];
  for (let id = move.entry, seen = new Set(); cf?.[id] && !seen.has(id);) {
    seen.add(id);
    for (const o of cf[id].opoint ?? []) ops.push(o);
    const next = cf[id].next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    id = next;
  }
  const seenSpawn = new Set();
  while (ops.length && seenSpawn.size < 80) {
    const o = ops.pop();
    const pf = framesFor(o.oid);
    for (let id = o.action ?? 0, n = 0; pf?.[id] && n < 40 && !seenSpawn.has(`${o.oid}:${id}`); n++) {
      seenSpawn.add(`${o.oid}:${id}`);
      const fr = pf[id];
      for (const it of fr.itr ?? []) {
        if ((it.injury ?? 0) > 0) maxZ = Math.max(maxZ, it.zwidth ?? BOT.HIT_Z);
      }
      for (const child of fr.opoint ?? []) {
        if (child.oid === o.oid) ops.push(child);
      }
      const next = fr.next;
      if (typeof next !== 'number' || next === 0 || next > 999) break;
      id = next === 999 ? 0 : next;
    }
  }
  const z = maxZ > 0 ? maxZ : BOT.AIM_MAX_Z;
  areaZCache.set(key, z);
  return z;
}

export function liftInReach(move, gap, depth, infront = true) {
  const boxes = move?.lift?.boxes;
  if (!boxes?.length) return false;
  const behind = move.lift.behind ?? 0;
  return boxes.some((b) => depth <= b.depth && gap <= (infront ? b.front : Math.max(b.front, behind)) + BODY_HALF);
}

function shotArrival(move, nearest, depth, profile, answerTicks, myId = null) {
  const at = fireTicks(move, myId ?? fighterIdOf(profile));
  const lead = move.form === 'charge' ? 0 : (move.boxlessTicks ?? 0);
  const header = headerFor(profile.name);
  if (move.form === 'burst' || move.form === 'stream' || move.form === 'whirlwind') {
    return answerTicks + at + lead;
  }
  if (move.form === 'charge') {
    const zSpeed = header?.running_speedz ?? header?.walking_speedz;
    const zWalk = !move.homes && !move.shield && depth > BOT.AIM_MAX_Z && zSpeed
      ? Math.ceil((depth - BOT.AIM_MAX_Z) / zSpeed) : 0;
    const gap = Number.isFinite(nearest) ? Math.max(0, nearest - (move.reach ?? 0)) : 0;
    const spd = move.speed || header?.running_speed || 8;
    return answerTicks + Math.max(zWalk, Math.ceil(gap / spd)) + at;
  }
  const flight = move.speed && Number.isFinite(nearest)
    ? Math.max(lead, Math.ceil(Math.max(0, nearest - (move.spawnAhead ?? 0)) / move.speed))
    : (move.flightTicks ?? lead);
  return answerTicks + at + flight;
}

const isHeldCharge = (m) => m?.form === 'charge' || (!!m?.held && (m.travel ?? 0) > 60);

function hitBarFor({ targetDown, hittableIn, arrivalTicks }) {
  if (!filterOn('targetDown')) return null;
  if (targetDown) return ['targetDown', 'the enemy cannot be hit now'];
  if (hittableIn > 0 && arrivalTicks != null && Number.isFinite(arrivalTicks) && arrivalTicks < hittableIn) {
    return ['targetDown', `arrives in ${Math.round(arrivalTicks)} ticks, before the enemy can be hit in ${hittableIn}`];
  }
  return null;
}

export function buildOptions({ profile, held = null, nearest = Infinity, mp = 0,
                               hp = null, hpMax = null, enemyHp = null, behind = false, vulnerable = false,
                               enemyDoing = null, aligned = true, targetDown = false, enemyWindow = null,
                               hasTarget = false, threatened = false,
                               helpless = false, weaponInbound = false,
                               roomAhead = Infinity, pain = null, enemyLaysFire = false,
                               depth = 0, dz = 0, zClosing = 0, xClosing = 0, xComing = 0, myDoing = null,
                               windowLeft = Infinity, enemyReach = null,
                               atCloseStop = false, plainReach = null, reachStop = null, closeStop = null, xGap = null, myId = null, myFrame = null,
                               turnedFrom = null, lastForm = null,
                               answerTicks = ANSWER_TICKS, canDo = () => true, explain = null,
                               sameFacing = null, flying = [], walls = [] }) {
  const options = {};
  const withheld = explain ? (explain.withheld ??= []) : null;
  const skip = (option, rule, because) => withheld?.push({ option, rule, because });
  const away = Number.isFinite(nearest) ? Math.round(nearest) : null;
  const kept = (name, bar) => { if (bar) skip(name, ...bar); return !bar; };

  const basic = profile.basicAttack;
  const cost = (m) => (m.mp || m.hpCost ? '' : mpCost(m));

  const standoff = standoffOf(profile);

  const misaligned = hasTarget && !aligned;

  const window = vulnerable ? (enemyDoing ?? 'stuck') : null;
  const lateBy = (move) => (move ? meleeArrival(move, nearest, depth, profile, xComing) : null);
  const arrival = (move) => { const at = lateBy(move); return at == null ? null : at - ANSWER_TICKS + answerTicks; };
  const inTime = (move) => { const at = arrival(move); return at == null || at <= windowLeft; };
  const knownEnd = !REELING.has(enemyDoing) || Number.isFinite(windowLeft);
  const runWindow = hasTarget && RUN_IN_WINDOW.has(enemyDoing) && knownEnd;
  const isLying = enemyWindow ? enemyWindow.lying : targetDown;
  const hittableIn = enemyWindow ? enemyWindow.hittableIn : 0;
  const attackBar = ({ arrivalTicks }) => (
    hasTarget ? hitBarFor({ targetDown: isLying, hittableIn, arrivalTicks }) : null
  );
  const meleeName = (m) => (m.category === 'special' ? `special_${label(m)}` : label(m));
  const gapThen = nearest - Math.max(0, myDoing === 'running' ? xClosing : xComing) * answerTicks;
  const levelThen = aligned || (zClosing > 0 && depth - zClosing * answerTicks <= LINE_Z);
  const swungOf = (m) => {
    const mode = held && WEAPON_MODE[m.name];
    return mode ? swing(held.id, myId, mode) : null;
  };
  const meleeArrivalOf = (m) => {
    const swung = swungOf(m);
    if (swung?.hitTicks != null) {
      const reach = swung.reach ?? m.reach;
      const hitTicks = m.name === 'jump_attack' ? JUMP_TO_ATTACK + swung.hitTicks : swung.hitTicks;
      if (m.name === 'jump_attack') return answerTicks + hitTicks;
      return arrival({ ...m, reach, hitTicks: swung.hitTicks });
    }
    if (m.name === 'jump_attack') return answerTicks + fireTicks(m, myId ?? fighterIdOf(profile));
    return arrival(m);
  };
  const meleeBar = (m) => {
    if (!m.shield) {
      const at = meleeArrivalOf(m);
      const bar = attackBar({ arrivalTicks: at });
      if (bar) return bar;
    }
    return !canDo(meleeName(m)) ? ['executor', 'no way to carry it out from here'] : null;
  };
  const melee = profile.moves.filter((m) => m.kind === 'melee' && !m.needsWeapon
    && kept(meleeName(m), meleeBar(m)));
  const plain = melee.filter((m) => m.category !== 'special');
  const shortlist = [...dedupe(plain, basic?.entry),
    ...melee.filter((m) => m.category === 'special')];

  const rangedName = (m) => (basic && m.entry === basic.entry ? 'shoot'
    : m.category === 'special' ? `special_${label(m)}` : label(m));
  const upClose = (m) => m.form === 'burst' || m.form === 'stream' || m.form === 'whirlwind';
  const rangedBar = (m) => {
    const at = shotArrival(m, nearest, depth, profile, answerTicks, myId);
    const bar = attackBar({ arrivalTicks: at });
    if (bar) return bar;
    return !canDo(rangedName(m)) ? ['executor', 'no way to carry it out from here'] : null;
  };
  const ranged = profile.moves.filter((m) => m.kind === 'ranged'
    && kept(rangedName(m), rangedBar(m)));
  const rangedList = [...dedupe(ranged.filter((m) => m.category !== 'special'), basic?.entry),
    ...ranged.filter((m) => m.category === 'special')];
  if (explain) explain.gates = { ...explain.gates, runWindow };
  const shotInTime = (move) => {
    const flight = move.speed ? Math.ceil(nearest / move.speed) : move.flightTicks;
    return flight == null || !Number.isFinite(nearest) || answerTicks + fireTicks(move, myId ?? fighterIdOf(profile)) + flight <= windowLeft;
  };
  const superPunch = profile.moves.find((m) => m.name === 'super_punch' && m.input === 'a');
  const onIt = (move) => (pain && superPunch && move.input === 'a' && move.name !== 'super_punch' ? superPunch : move);
  for (const move of rangedList) {
    options[rangedName(move)] = [
      ...moveFacts(move, { distance: hasTarget ? nearest : null, depth, profile, peers: rangedList, mp, hp, myId, myDoing, myFrame, roomAhead }),
      cost(move),
    ].filter(Boolean).join(' ');
  }

  for (const move of shortlist) {
    const mode = held && WEAPON_MODE[move.name];
    const swung = swungOf(move);
    const swingIntro = swung
      ? `${mode.intro} ${plainName(held.name)}${mode.tail}: ${swung.damage}.`
        + (move.name === 'punch' && swung.hitTicks != null ? ` It hits ${swung.hitTicks} ticks after the keys.`
          : move.name === 'jump_attack' && swung.hitTicks != null ? ` It hits ${JUMP_TO_ATTACK + swung.hitTicks} ticks after the keys.`
          : '')
      : '';
    options[meleeName(move)] = [
      ...(swung ? [swingIntro, guardText({ bdefend: swung.bdefend })]
        : moveFacts(move, { profile, mp, hp, asHit: onIt(move), roomAhead })),
      move.name === 'jump_attack' ? 'It goes straight up from where you stand.'
        : move.shield ? 'It is cast where you stand.' : '',
      cost(move),
    ].filter(Boolean).join(' ');
  }

  for (const move of profile.moves.filter((m) => m.kind === 'utility')) {
    const name = `special_${label(move)}`;
    // One-on-one only (the owner, 12-14: "i want this model to be very good on 1v1 ... i'd drop the ally related
    // matters"): a move that only acts on a teammate is never offered.
    if (ALLY_ONLY.has(move.effect)) { skip(name, 'oneVsOne', 'acts only on a teammate; games are one-on-one'); continue; }
    if (move.effect === 'lift' || move.effect === 'grab') {
      const reach = (move.effect === 'lift' ? (move.reach ?? move.lift?.boxes?.[0]?.front ?? 0) : (move.reach ?? 0)) + BODY_HALF;
      const at = move.effect === 'lift' ? arrival({ ...move, reach: move.reach ?? move.lift?.boxes?.[0]?.front ?? 0 }) : arrival(move);
      const bar = attackBar({ arrivalTicks: at });
      if (bar) { skip(name, ...bar); continue; }
    }
    if (!canDo(name)) { skip(name, 'executor', 'no way to carry it out from here'); continue; }
    options[name] = [
      UTILITY_TEXT[move.effect]?.(move, { profile, sameFacing, lastForm }) ?? UTILITY_TEXT.unknown(move),
      cost(move),
    ].filter(Boolean).join(' ');
  }
  const hold = holdHits(framesFor(myId));
  const walkFrame = framesFor(myId)?.[5];
  const catchBox = walkFrame?.itr?.find((i) => i.kind === 1);
  const header = headerFor(profile.name);
  if (hasTarget && enemyDoing === 'dizzy' && hold && catchBox) {
    if (canDo('grab')) {
      const reach = contactReach({ reach: catchBox.x + catchBox.w - (walkFrame.centerx ?? 0) });
      const walk = depth < (catchBox.zwidth ?? BOT.HIT_Z) && header?.walking_speed > 0
        ? Math.ceil(Math.max(0, nearest - reach) / header.walking_speed) : null;
      options.grab = 'Walk straight toward the dizzy enemy on your current line and grab it by the neck.'
        + (Number.isFinite(walk) && Number.isFinite(windowLeft)
          ? ` Catching it takes ${walk} ticks after the keys, and it stays dizzy ${windowLeft} more.` : '');
    } else skip('grab', 'executor', 'no way to carry it out from here');
  }
  if (turnedFrom) {
    if (canDo('turn_back')) {
      options.turn_back = `Turn back into ${turnedFrom.name} and fight with its own moves again.`
        + formText(turnedFrom, profile, { lead: `As ${turnedFrom.name}` });
    } else skip('turn_back', 'executor', 'no way to carry it out from here');
  }

  if (hasTarget && misaligned) {
    const speedZ = header?.walking_speedz;
    const ticks = speedZ > 0 && Number.isFinite(depth)
      ? Math.ceil(Math.max(0, depth - LINE_Z) / speedZ) : null;
    const way = dz > 0 ? ' down' : dz < 0 ? ' up' : '';
    options.line_up = `Walk${way} into the enemy's line${ticks != null ? `: lining up takes ${ticks} ticks after the keys` : ''}.`;
  }
  if (hasTarget) {
    options.run_in = 'Double-tap toward the enemy and run straight ahead. The stage edge and walls stop the run.';
  }
  const carry = Math.round((header.jump_distance * 2 * Math.abs(header.jump_height)) / GRAVITY / 10) * 10;
  if (hasTarget) {
    // The room behind is in the state (`room_behind`), not repeated here (the owner, 12-17, F16: the sentence alone
    // told the run-out-at-the-edge training pairs apart).
    options.run_out = 'Double-tap away from the enemy and run straight. The stage edge and walls stop the run.';
  }

  const closeIdle = hasTarget && atCloseStop;
  const stopAt = Math.max(Math.round(closeStop ?? standoff), BODY_HALF);
  const stopping = `, stopping ${stopAt} away`;
  options.close_distance = closeIdle
    ? (behind
      ? 'Turn to face the enemy.'
      : 'Stay at the stop distance.')
    : `${behind ? 'Turn around and walk' : 'Walk'} toward the enemy${stopping}.`;
  if (hasTarget && plainReach != null && xGap != null && xGap > plainReach) {
    const ours = Math.round(plainReach), walk = behind ? 'Turn around and walk' : 'Walk';
    if (reachStop != null) {
      const stop = Math.round(reachStop);
      if (xGap > reachStop) {
        options.close_distance = `${walk} toward the enemy and stop ${stop} away. Its punch reaches ${enemyReach}; `
          + `your own punch reaches ${ours}.`;
      }
    }
    options.close_in = `${walk} toward the enemy until your punch reaches it, ${ours} away.`
      + (enemyReach != null ? ` Its punch reaches ${enemyReach}.` : '');
  }
  options.defend = 'Block from the front. Stops'
    + ' thrown weapons and swings while your guard meter stays at or under 30; a hit adding over 30 breaks a guard, over 60 goes through it.';
  // One description at every distance (the owner, 12-18: "I don't want to be hiding options"); neither how far the jump
  // carries nor the ground it needs is printed (L19 12-19; the ground sentence dropped 12-19 "agreed": its number came
  // from a smooth formula 10-20 short of the tick-by-tick carry, and the room behind is in the state).
  const takeoff = ((f) => (f?.[210] && f?.[211] ? f[210].wait + f[211].wait + 3 : 5))(framesFor(myId));
  if (hasTarget) {
    options.jump_back = `Jump back. You leave the ground ${takeoff} ticks after the keys.`;
  }
  if (hasTarget) {
    const air = Math.round((2 * Math.abs(header.jump_height)) / GRAVITY);
    const peak = Math.round((header.jump_height * header.jump_height) / (2 * GRAVITY));
    const leave = `You leave the ground ${takeoff} ticks after the keys.`;
    const fire = enemyLaysFire ? ' The burning run leaves fire on the ground along its path.' : '';
    if (canDo('jump_up')) {
      options.jump_up = `Jump straight up where you stand: you rise ${peak} and come down on the same spot ${air} ticks later. ${leave}${fire}`;
    }
    if (canDo('jump_over')) {
      options.jump_over = `Jump toward the enemy: you rise ${peak} and land ${carry} further on, ${air} ticks later. `
        + `${leave}${fire}`;
    }
  }
  options.wait = WAIT_TEXT;

  if (closeIdle && options.close_distance) {
    const text = options.close_distance;
    delete options.close_distance;
    options.close_distance = text;
  }


  const done = new Set();
  for (const m of profile.moves) {
    const name = m.kind === 'ranged' ? rangedName(m) : m.kind === 'melee' ? meleeName(m) : `special_${label(m)}`;
    if (done.has(name) || !(name in options)) continue;
    done.add(name);
    const line = mpLine(m, mp);
    if (line) options[name] = options[name] ? `${line} ${options[name]}` : line;
  }

  return options;
}

export function mpLine(move, mp = null) {
  const parts = [];
  if (move.mp) {
    parts.push(`MP cost ${move.mp}.`);
    if (move.allowedWhenShort) parts.push('It still works when MP runs out.');
  }
  if (move.hpCost) parts.push(`HP cost ${move.hpCost}.`);
  return parts.join(' ');
}

export function moveFacts(move, { distance = null, depth = 0, profile, peers = [], mp = null, hp = null, myId = null, myDoing = null, myFrame = null, asHit = move, roomAhead = Infinity, inAir = false }) {
  if (move.kind === 'utility') return [UTILITY_TEXT[move.effect]?.(move, { profile }) ?? UTILITY_TEXT.unknown(move)];
  // Pressed in the air (the air menu, `airAttackOptions`): Attack alone, no take-off before it.
  if (inAir) move = { ...move, input: 'air' };
  const ranged = move.kind === 'ranged';
  const total = move.totalDamage ?? move.damage;
  const band = ranged && move.falloff && Number.isFinite(distance) ? move.falloff.find((b) => distance <= b.to) : null;
  if (band && band.fall != null && asHit === move) asHit = { ...move, fall: band.fall, damage: band.injury, knocksDown: band.fall > 60 };
  const guardMove = band?.bdefend != null ? { ...move, bdefend: band.bdefend, breaksGuard: band.bdefend > 60 } : move;
  const ph = ranged ? (move.phases ?? []).filter((p) => p.injury > 0) : [];
  // A move whose damage changes with its flight time (Dennis's chasing ball 65 then 40, Rudolf's star 25 then 22) is
  // told the damage for the enemy's distance now (the owner, 12-13), plus its best damage closer in (`closer` below,
  // 12-14). For a homing ball the straight-line flight is the shortest it can take.
  const arrivalPhase = ranged && !move.falloff && ph.length > 1 && Number.isFinite(distance) && move.speed
    ? (() => {
        const flight = Math.max(move.boxlessTicks ?? 0, Math.ceil(Math.max(0, distance - (move.spawnAhead ?? 0)) / move.speed));
        return ph.find((p) => flight < p.until) ?? ph.at(-1);
      })()
    : null;
  const currentDamage = (move.falloff && !move.area && band) ? band.injury : arrivalPhase ? arrivalPhase.injury : move.damage;
  // The damage here, plus the best damage this move does closer in, when that is higher (the owner, 12-14: "you give
  // the model the knowledge that if he steps in he can deal more damage ... it needs to be generalized for all the
  // other options we need consistency"). One rule for every move whose damage depends on the distance: a distance
  // table (Henry's dragon palm "55 here; 80 within 220") or a flight-time table (Rudolf's star "22 here; 25 within 51",
  // from where the shot appears plus its speed). A first phase that ends before the shot can hit (Dennis's chaser)
  // adds nothing.
  const closer = (() => {
    if (!Number.isFinite(distance) || currentDamage == null) return '';
    if (move.falloff && !move.area && band) {
      const best = move.falloff.reduce((x, y) => (y.injury > x.injury ? y : x));
      return best.injury > currentDamage ? ` here; ${best.injury} within ${best.to}` : '';
    }
    if (arrivalPhase && ph[0].injury > currentDamage && ph[0].until - 1 >= (move.boxlessTicks ?? 0)) {
      return ` here; ${ph[0].injury} within ${Math.floor((move.spawnAhead ?? 0) + (ph[0].until - 1) * move.speed)}`;
    }
    return '';
  })();
  const damageLine = ranged
    ? (move.falloff && !move.area && Number.isFinite(distance) && !band && move.falloff.length !== 1 ? ''
      : `Damage is ${currentDamage}${volleyDamage(move)}${closer}.`)
    : move.shield ? ''
    : move.category === 'special' ? (move.hits > 1 ? `Damage is ${total} in all.` : `Damage is ${total}.`)
    : move.damage ? (move.hits > 1 && total ? `Damage is ${total} in all.` : `Damage is ${move.damage}.`) : '';
  return [
    ranged ? reachText(move, distance, myDoing, myFrame, myId, inAir) : `${describeMelee(move, asHit, inAir)}.`,
    fireText(move, myId ?? fighterIdOf(profile), distance),
    runText(move, profile),
    ranged ? fanText(move, distance) : '',
    ranged ? volleyText(move) : '',
    damageLine,
    move.shield ? '' : effects(move, asHit),
    ranged && move.homes && move.knocksDown && !move.volley && profile.moves.some((m) => m.kind === 'ranged' && !m.homes && m.volley)
      ? 'It lands one hit per cast.'
      : '',
    guardText(guardMove),
  ].filter(Boolean);
}

function fireText(move, myId = null, distance = null) {
  if (move.kind === 'utility') return '';
  if (move.shield) return '';
  if (move.kind !== 'ranged' && move.hits > 1 && impactsText(move)) return '';
  const at = fireTicks(move, myId);
  if (move.kind !== 'ranged') return `It hits ${at} ticks after the keys.`;
  const lead = move.form === 'charge' ? 0 : move.boxlessTicks ?? 0;
  const live = lead > 0 ? `; its hit is live from ${at + lead} ticks` : '';
  const there = Number.isFinite(distance) && move.speed && !move.homes && !move.area && !move.form && (!move.range || distance <= move.range)
    ? `At the enemy's distance now it gets there ${at + Math.max(lead, Math.ceil(Math.max(0, distance - (move.spawnAhead ?? 0)) / move.speed))} ticks after the keys.` : '';
  if (move.form === 'charge') return `Its hit is live from ${at} ticks after the keys.`;
  if (there) return there;
  return move.speed
    ? `It leaves ${at} ticks after the keys${live}, and flies ${move.speed} a tick.`
    : `It ${move.homes ? 'leaves' : 'appears'} ${at} ticks after the keys${live}.`;
}

// A shot fired from the air leaves angled down when its spawn falls as it flies forward (Henry's jump arrow, frame 84;
// the owner, 12-19: "he shots angled down"; the slope numbers left out: "This piece of information is not going to be
// used"). Read from the move's own frames.
function downAngle(move, myId) {
  const frames = myId != null ? framesFor(myId) : null;
  for (let n = move.entry, hop = 0; frames?.[n] && hop < 20; hop++) {
    const o = (frames[n].opoint ?? []).find((p) => (p.dvx ?? 0) > 0);
    if (o) return (o.dvy ?? 0) > 0 ? ', angled down' : '';
    const next = Math.abs(frames[n].next ?? 0);
    if (!next || next >= 999 || next === n) break;
    n = next;
  }
  return '';
}

function reachText(move, distance, myDoing, myFrame, myId = null, inAir = false) {
  const angle = inAir || move.input === 'j+a' ? downAngle(move, myId) : '';
  // From the air the shot's reach depends on the height it leaves from, so no number is given there.
  if (inAir && move.falloff && !move.homes) return `Fire from the air${angle}.`;
  const from = inAir ? `Fire from the air${angle}. ` : move.input === 'j+a' ? `Jump and fire from the air${angle}. ` : '';
  const formText = FORM_TEXT[move.form]?.(move, myId);
  if (move.form && formText !== undefined) return formText;
  const sameDamage = (move.phases ?? []).filter((p) => p.injury > 0).length <= 1;
  if (move.homes) return `${from}Flies until it hits${sameDamage ? ', chases the enemy, and does the same damage at any distance' : ' and chases the enemy'}.`;
  if (!move.falloff) return `${from}Flies until it hits${sameDamage ? ' and does the same damage at any distance' : ''}.`;
  const maxReach = move.falloff.length === 1 ? move.falloff[0].to : move.range ?? Math.max(...move.falloff.map((b) => b.to));
  return `${from}Reaches ${maxReach}.`;
}

// A held move's upkeep, the same words whatever MP you have (the owner, 12-16: "i want consistency"): the loop its
// frames repeat while held, what that loop takes in MP and how far it carries you. Text that changed with the
// current MP kept Firen and Dennis out of the MP pairs.
function runText(move, profile) {
  if (!move.held) return '';
  const id = index.find((r) => r.type === 0 && r.character?.toLowerCase() === profile?.name?.toLowerCase())?.id;
  const frames = id == null ? null : framesFor(id);
  if (!frames?.[move.entry]) return '';
  const at = new Map();
  const path = [];
  let n = move.entry;
  while (frames[n] && !at.has(n) && path.length < 60) {
    at.set(n, path.length);
    path.push(n);
    const next = Math.abs(frames[n].next ?? 0);
    if (!next || next >= 999) return '';
    n = next;
  }
  if (!at.has(n)) return '';
  const loop = path.slice(at.get(n)).map((k) => frames[k]);
  const drain = loop.reduce((s, f) => s + Math.max(0, -(f.mp ?? 0)), 0);
  if (!drain) return '';
  const ticks = loop.reduce((s, f) => s + f.wait + 1, 0);
  const across = Math.round(loop.reduce((s, f) => s + Math.abs(f.dvx ?? 0) * (f.wait + 1), 0) / 10) * 10;
  return `Held on, it takes ${drain} MP every ${ticks} ticks; it stops when your MP can't pay.`;
}

const areaLine = (myId, move) => (myId != null ? `, ${areaZWidth(myId, move)} off line` : '');
// The owner's wording for the four form moves (12-06): the description
// carries the per-moment reach, so no separate reach line is printed for them.
// burst is only the two explosions, whirlwind only Freeze's, charge only fire_run;
// stream is also Firzen's ball, which keeps the generic reach line.
const FORM_TEXT = {
  burst: (move, myId) => `Set off a blast around you once: it hits anyone within ${move.area.front === move.area.back ? `${move.area.front} around you` : `${move.area.front} in front and ${move.area.back} behind you`}${areaLine(myId, move)}.`,
  stream: (move, myId) => move.name === 'inferno'
    ? `Pour fire out in front of you, reaching ${move.area?.front ?? move.range}${areaLine(myId, move)}.`
    : (move.area?.front ?? move.range) != null
    ? `Reaches ${move.area?.front ?? move.range}${areaLine(myId, move)}.`
    : `Keeps firing while held${areaLine(myId, move)}.`,
  charge: () => 'Charge forward on fire, hitting anything in your way and leaving fire on the ground behind you.',
  whirlwind: (move, myId) => `Raise a whirlwind that drifts ${move.area?.front ?? move.range} forward, pulling in and lifting anyone it touches, then hitting and freezing them. It reaches ${move.area?.back ?? move.range} behind${areaLine(myId, move)}.`,
};

export function fireTicks(move, fighterId = null) {
  const seq = SPECIAL_SEQUENCE[move.input];
  const split = move.category === 'special' && !!seq && twoBeat(seq, seq.length, fighterId);
  const presses = split ? 2 : 1;   // a second Attack (the leap) is inside the move's own hitTicks
  const rise = move.input === 'j+a' ? JUMP_TO_ATTACK : 0;
  // A 3-key special types as Defend+direction, then the last key one tick later
  // (the owner, 12-08), unless frame 110 does not take that combo; every press
  // after the entry key keeps PRESS_EVERY spacing.
  const span = presses <= 1 ? 0 : split ? 1 + (presses - 2) * PRESS_EVERY : (presses - 1) * PRESS_EVERY;
  return rise + span + (move.hitTicks ?? move.startupTicks ?? 0);
}

const ANSWER_TICKS = 10;
const RUN_START_TICKS = 1;

function meleeArrival(move, nearest, depth, profile, xComing = 0) {
  const id = fighterIdOf(profile);
  const header = headerFor(profile.name);
  const runs = move.name === 'run_attack' || move.name === 'dash_attack';
  const walks = isHeldCharge(move);
  if (!runs && !walks) return ANSWER_TICKS + fireTicks(move, id);
  const speed = runs || isHeldCharge(move) ? header?.running_speed : header?.walking_speed;
  const speedZ = runs || isHeldCharge(move) ? header?.running_speedz : header?.walking_speedz;
  if (!speed || !Number.isFinite(nearest)) return null;
  const gap = Math.max(0, nearest - contactReach(move));
  const closing = speed - Math.max(0, -xComing);
  if (gap > 0 && closing <= 0) return null;
  const gapZ = speedZ ? Math.max(0, depth - BOT.AIM_MAX_Z) : 0;
  const walk = Math.max(gap > 0 ? Math.ceil(gap / closing) : 0, speedZ ? Math.ceil(gapZ / speedZ) : 0);
  return ANSWER_TICKS + (gap > 0 && runs ? RUN_START_TICKS : 0) + walk + fireTicks(move, id);
}

function guardText(move) {
  const b = move.bdefend ?? 0;
  const per = move.hits > 1 && move.hitGuard?.length === move.hits ? move.hitGuard : null;
  if (per) {
    const through = per.findIndex((g) => g > 60) + 1;
    const nth = (k) => (k === per.length ? 'last' : ORDINAL[k - 1] ?? `${k}th`);
    return `Guard meter per hit when blocked +${per.slice(0, -1).join(', +')} and +${per.at(-1)} (+${per.reduce((x, y) => x + y, 0)} in all)${through ? `; its ${nth(through)} hit goes through a block` : ''}.`;
  }
  // "Guard meter +N", matching the state's "guard meter X of 30" (L16, the owner 12-18: "agreed"). The game adds it
  // only to a blocked hit (px.js @909352 `h3+=d.Uo` in the blocked branch; an unblocked hit sets the meter to 45,
  // @901520), so the text says "when blocked".
  return (move.volley?.shots?.length ?? 0) > 1 && b > 0 ? `Guard meter +${b} a shot when blocked.` : `Guard meter +${b} when blocked.`;
}

function volleyDamage(move) {
  return move.volley ? ' per shot' : '';
}

function fanText(move, distance) {
  const n = move.fan, v = move.speed;
  if (!(n > 1) || !v) return '';
  return `Fires a fan of ${n}.`;
}

function volleyText(move) {
  const v = move.volley;
  if (!v || move.category !== 'special') return '';
  const hits = [...new Set(v.shots.map((s) => s.damage))].sort((a, b) => a - b);
  const each = hits.length === 1 ? `${hits[0]}` : `${hits[0]}-${hits.at(-1)}`;
  const drifting = v.shots.filter((s) => s.drift);
  const near = Math.min(...drifting.map((s) => s.range ?? Infinity));
  const within = Number.isFinite(near) ? `within ${near}` : 'up close';
  const drift = drifting.length && !move.drifts
    ? ` The ${drifting.length === v.shots.length - 1 ? 'shots after the first' : `${drifting.length} later shots`} hit ${within}.`
    : '';
  if (v.loopShots) {
    return `Pressing Attack again while it fires adds a round: ${v.loopShots === 1 ? 'one more shot' : `${v.loopShots} more shots`} of ${each} for ${v.loopMp} MP, taking ${v.loopTicks} ticks.${drift}`;
  }
  const span = v.shots.at(-1).tick - v.shots[0].tick;
  const total = v.shots.reduce((s, x) => s + x.damage, 0);
  return `Fires ${v.shots.length} shots of ${each} in all (${total}), over ${span} ticks, for ${v.shots.at(-1).mp} MP.${drift}`;
}

const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
function hitFallText(move) {
  const falls = move.hitFalls?.length ? move.hitFalls : [move.fall ?? 20];
  // "Fall meter +N", matching the state's "fall meter X of 70" (L16, 12-18 "agreed").
  return falls.length > 1 ? `Fall meter +${falls.join(', +')}.` : `Fall meter +${falls[0]}.`;
}
const effects = (move, asHit = move) => [
  hitFallText(asHit),
  move.breaksGuard ? 'Goes through a block.' : '',
].filter(Boolean).join(' ');

export function mpCost(move) {
  if (!move.mp) return move.hpCost ? `HP cost ${move.hpCost}.` : '';
  const hpPart = move.hpCost ? ` and ${move.hpCost} HP` : '';
  return `Costs ${move.mp} MP${hpPart}${move.allowedWhenShort ? ', and still works when MP runs out' : ''}.`;
}

const ARMOUR_OFF_INTO = 50;

function formText(form, now, { lead = 'Without it', turned = false } = {}) {
  if (!form) return '';
  const seen = new Set();
  const moves = form.moves.filter((m) => !m.needsWeapon && !(turned && m.input === 'ja') && !seen.has(m.name) && seen.add(m.name)).map((m) => {
    const facts = [
      m.kind === 'ranged' ? 'a shot' : m.hits > 1 ? `${m.hits} hits` : '',
      m.hits > 1 && m.totalDamage ? `${m.totalDamage} in all`
        : m.damage ? `${m.damage}` : '',
      m.mp ? `${m.mp} MP` : '',
    ].filter(Boolean);
    return `${m.name.replace(/_/g, ' ')} (${facts.join(', ')})`;
  });
  return ` Your moves become: ${moves.join(', ')}.`;
}

const TELEPORT_GAP = 120;


// Moves made for a teammate: Woody's teleport to an ally, and John's heal orb, which he leaves 42 in front of his centre
// (john-r.txt frame 265: spawned at x 83 with centerx 41; 2026-12-12T19-09-50 t4679 logs dx -42) for a teammate to walk into (the owner, 12-15: "there is heal an ally and heal myself. There is no more to think
// about"). In one-on-one the orb heals nobody or the enemy: both casts in John's 82 games of 12-12/12-13 healed no one,
// the orb fading where it was left (fair test 2026-12-13T20-13-37 t3675, 12-12 2026-12-12T19-09-50 t4665).
export const ALLY_ONLY = new Set(['teleport_to_ally', 'heal_ally']);
const UTILITY_TEXT = Object.fromEntries(
  ['heal_self', 'heal_ally', 'teleport_to_enemy', 'transform', 'invisible', 'lift', 'grab', 'clone', 'weapon', 'unknown']
    .map((k) => [k, (move, ctx = {}) => specialDesc(move, { ...ctx, formText, swing }).menu])
);

const WEAPON_MODE = {
  punch: { key: 'normal', entry: 20, intro: 'Swing your', tail: ' from where you stand' },
  run_attack: { key: 'run', entry: 35, intro: 'Run in and swing your', tail: '' },
  jump_attack: { key: 'jump', entry: 30, intro: 'Jump straight up and swing your', tail: '' },
  dash_attack: { key: 'dash', entry: 40, intro: 'Dash in and swing your', tail: '' },
};

function swing(weaponId, myId = null, mode = null) {
  const hit = weapons[weaponId]?.attacks;
  if (!hit?.normal) return null;
  if (mode) {
    const atk = hit[mode.key];
    if (!atk) return null;
    const span = myId != null ? swingSpan(myId, weaponId, mode.entry) : null;
    return { damage: `${atk.injury}`, freezes: atk.effect === 3,
             fall: atk.fall ?? 20, bdefend: atk.bdefend ?? 0, hitTicks: span?.hit ?? null, reach: span?.reach ?? null };
  }
  const span = myId != null ? swingSpan(myId, weaponId) : null;
  // The summoned weapon's own line gives the standing swing only (the owner, 12-09 #16: "keep only 30"); once it is
  // in hand, each weapon attack's own line gives its damage.
  return { damage: `${hit.normal.injury}`,
           freezes: hit.normal.effect === 3, fall: hit.normal.fall ?? 20, bdefend: hit.normal.bdefend ?? 0, hitTicks: span?.hit ?? null, reach: span?.reach ?? null };
}

function dedupe(moves, basicEntry) {
  const byMove = new Map();
  const first = (m) => (m.entry === basicEntry ? 0 : 1);
  for (const m of [...moves].sort((a, b) => first(a) - first(b) || a.mp - b.mp || a.startupTicks - b.startupTicks)) {
    const key = `${m.name}/${m.input}`;
    if (!byMove.has(key)) byMove.set(key, m);
  }
  return [...byMove.values()].sort((a, b) => (b.damage ?? 0) - (a.damage ?? 0));
}

export const label = (move) => (move.name ?? `${move.input}_${move.entry}`).replace(/[^a-z0-9_]+/gi, '_');

// No reach or travel distance is printed for a strike (L19, 12-19: with the reach numbers removed, cut to a third or
// tripled, the 12-12 student's picks of those strikes did not move the way the number said, while tripling MP costs
// moved them; the owner: "if it isn't something that is useful, remove it ... and similar ones").
function describeMelee(move, asHit = move, inAir = false) {
  const plain = `${move.hits > 1 ? impactsText(move) ?? '' : ''}`;
  if (move.name === 'dash_attack') return `Run, jump into a dash and attack${plain}`;
  if (move.name === 'run_attack') return `Run in and attack at once${plain}`;
  if (move.name === 'jump_attack') return inAir ? `Attack in the air${plain}` : `Jump straight up and attack on the way down${plain}`;
  if (move.name === 'super_punch') return `Throw the heavy punch${plain}`;
  if (move.name === 'punch') return `Punch from where you stand${plain}`;
  if (move.category !== 'special') return `Use ${move.name ?? 'the move'}${plain}`;
  if (move.shield) {
    const sh = move.shield;
    const each = [...new Set(move.hitDamages ?? [])].length === 1 ? `${move.hits} hits of ${move.hitDamages[0]}` : `${move.hits} hits for ${move.totalDamage}`;
    const push = move.hits > 1 ? each : `a hit of ${move.totalDamage}`;
    const forms = sh.formsAt != null ? `Field forms ${sh.formsAt} ticks after the keys${sh.ahead ? `, ${sh.ahead} ahead` : ''}` : 'Field forms in front';
    return `${specialDesc(move).menu}. Push ${push}, ${move.hitTicks} ticks after the keys. ${forms}, stays ${sh.ticks} ticks`;
  }
  const far = Math.round((move.travel ?? 0) / 10) * 10;
  const how = move.leaps ? 'Leap forward and strike'
    : far > 60 ? 'Rush forward while striking'
    : 'Strike from where you stand';
  return [how,
    move.hits > 1 ? (impactsText(move) ?? `, hitting up to ${move.hits} times for ${move.totalDamage} in all`) : ''].join('');
}

function impactsText(move) {
  const d = move.hitDamages ?? [], f = move.hitFalls ?? [], at = move.hitAt ?? [];
  if (d.length !== move.hits || f.length !== d.length || at.length !== d.length) return null;
  const groups = [];
  d.forEach((dmg, i) => {
    const last = groups.at(-1);
    if (last && last.dmg === dmg) last.ticks.push(at[i]);
    else groups.push({ dmg, ticks: [at[i]] });
  });
  const list = (t) => (t.length === 1 ? `tick ${t[0]}` : `ticks ${t.slice(0, -1).join(', ')} and ${t.at(-1)}`);
  const parts = groups.map((g) => `${g.dmg} at ${list(g.ticks)}`);
  return `, hitting up to ${move.hits} times if each connects: ${parts.join(', then ')}, counted from the keys`;
}

export const GRIP_ACTIONS = new Set(['punch_held', 'throw_forward', 'throw_backward', 'turn_into_held']);
export const NECK_HOLD = new Set([120, 121, 122, 123]);
export const HOLD_PUNCH_FRAME = 122;
const HOLD_LAST_PUNCH = 5;

// Timer drain until the next idle grip. The injury frame can spend one
// extra tick in hitstop: Rqv3 advances waiting from 0 to 1 and stalls q3
// for two updates. At waiting 1 it can still have one update left to stall.
export function holdGripProgress(frames, frame, waiting) {
  if (!Number.isInteger(waiting) || waiting < 0) return null;
  let ticks = 0, cost = 0, hitstopTicks = 0, hitstopCost = 0;
  for (let hop = 0; hop < NECK_HOLD.size; hop++) {
    const f = frames?.[frame];
    const cp = f?.cpoint?.find((c) => c.kind === 1);
    if (cp?.decrease < 0 && cp.aaction && cp.taction) {
      return { ticks, cost, hitstopTicks, hitstopCost, grip: cp };
    }
    if (!cp || !(cp.decrease > 0) || !Number.isInteger(f.wait) || waiting > f.wait) return null;
    const remaining = f.wait + 1 - waiting;
    ticks += remaining;
    cost += remaining * cp.decrease;
    if (cp.injury > 0 && waiting <= 1) {
      hitstopTicks++;
      hitstopCost += cp.decrease;
    }
    frame = f.next;
    waiting = 0;
  }
  return null;
}

function holdHits(frames) {
  const grip = Object.values(frames ?? {}).flatMap((f) => (f.name === 'catching' ? f.cpoint ?? [] : []))
    .find((c) => c.kind === 1 && (c.aaction || c.taction));
  if (!grip) return null;
  const along = (from, key) => {
    for (let n = Math.abs(from), hop = 0; frames[n] && hop < 6; n = frames[n].next, hop++) {
      const v = frames[n].cpoint?.find((c) => c.kind === 1)?.[key];
      if (v > 0) return v;
    }
    return null;
  };
  return { grip, punch: grip.aaction ? along(grip.aaction, 'injury') : null,
           thrown: grip.taction ? along(grip.taction, 'throwinjury') : null };
}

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
  const { punch } = hits;
  if (grip.aaction) {
    // No "10 ticks each" (the owner, 12-25: no other move says it). That a punch keeps the hold is taught in the quiz.
    options.punch_held = `Punch the enemy you hold${punch ? `, ${punch} a punch` : ''}.`;
  }
  const throwOk = holdAllows(frames, { timer, frame, waiting }, 1) ?? punches < HOLD_LAST_PUNCH;
  if (grip.taction && throwOk) {
    const { thrown } = hits;
    const far = lands(grip.taction);
    const landing = far && thrown ? `It takes ${thrown} on landing ${far} away`
      : far ? `It lands ${far} away` : thrown ? `It takes ${thrown} on landing` : 'It lands';
    const text = (way) => `Throw the enemy you hold ${way}, as soon as the current punch ends. ${landing} and stands up 55 ticks after the throw; you can act again after 8 ticks.`;
    options.throw_forward = text('the way you face');
    options.throw_backward = text('behind you');
  }
  // The transform is offered on the throws' own test: the game could still take it (the owner, 12-22, daaa290f:4370
  // note 1: "Don't hide Rudolf's transform because of our key speed ... I'd rather see it fail").
  const into = holdTransform(frames);
  if (into && held && !turned && throwOk && (frame == null || NECK_HOLD.has(frame))) {
    const text = `Throw the enemy you hold now and turn into ${held.name} at once: you fight with its moves until you turn back.`
      + formText(held, me, { lead: `As ${held.name}`, turned: true });
    const again = `After this, turning into ${held.name} again costs no MP.`;
    const cost = mpLine({ mp: into.mp }, mp);
    options.turn_into_held = `${again} ${cost} ${text}`;
  }
  return options;
}

const FLIP_WINDOW = new Set([180, 181, 182, 186, 187, 188]);
const ROWING = [100, 108];
export const FLIP_LANDING = 215;
const ROLL_FRAME = 102;
export const rowingOf = (frames) => ROWING.flatMap((n) => [n, frames?.[n]?.next])
  .filter((n) => frames?.[n]?.name === 'rowing');

export const canFlip = (frames, me) => FLIP_WINDOW.has(me?.frame) && (me.hp ?? 1) > 0
  && ROWING.every((n) => frames?.[n]?.name === 'rowing');
export const flipping = (frames, me) => (me?.hp ?? 1) > 0 && rowingOf(frames).includes(me?.frame);
// The landing keys go in the tick before touchdown or on the crouch itself, for a flip and a plain jump alike (Neon
// a7a3dc46, ledger L23): a tap holds its key about 3 ticks and the game keeps a press for 5 (`this.c3=5`, `this.l3=5`,
// px.js @866625), so the
// old start, the whole second flip frame, sent them 5-10 ticks early on 39% of step 160's flips, where they ran out.
export const landingKeys = (frames, me) => (me?.hp ?? 1) > 0
  && (me?.frame === FLIP_LANDING
    || ((flipping(frames, me) || me?.frame === JUMP_AIR_FRAME) && (landsIn(me) ?? Infinity) <= 1));
// The landing question of a jump or a flip is due a reply's time plus 2 ticks before touchdown (ledger L23); the menu
// in the air (`offer`, policies.mjs) reads the same test, so a jump's question before it is about the air moves and
// the one at it about the landing moves.
export const LANDING_ASK_SLACK = 2;
export const landingDue = (me, answerTicks = 0) => {
  const n = landsIn(me);
  return n != null && n <= answerTicks + LANDING_ASK_SLACK;
};
// Ticks until the game starts taking the flip in a fall: it picks the falling frame from the fall speed after gravity,
// 182/188 once it reaches 1 (`this.Xs<-8?this.Ts=180:this.Xs<1?this.Ts=181:this.Xs<8?this.Ts=182`, px.js @863187), and
// takes Jump only on 182/188 (`(182==this.Ts||188==this.Ts)&&0<=this.A3`, @874206). Unknown (null) while the hit's
// pause holds the speed at 0.
export function ticksToFlip(me) {
  if (me?.frame === 182 || me?.frame === 188) return 0;
  if (![180, 181, 186, 187].includes(me?.frame) || !Number.isFinite(me?.vy) || me.vy === 0) return null;
  return Math.max(0, Math.ceil((1 - me.vy) / GRAVITY));
}
// Whether the enemy held can still be thrown when the current punch ends (the same test as the throw option).
export const gripThrowOpen = (frames, me, punches = 0) =>
  holdAllows(frames, { timer: me?.holdTimer, frame: me?.frame, waiting: me?.waiting ?? 0 }, 1) ?? punches < HOLD_LAST_PUNCH;
function rollOf(frames) {
  const chain = [];
  for (let n = ROLL_FRAME; frames?.[n]?.name === 'rowing' && !chain.includes(n); n = frames[n].next) chain.push(n);
  const ticks = (n) => (frames[n].wait ?? 0) + 1;
  const all = chain.reduce((s, n) => s + ticks(n), 0);
  const unhit = chain.filter((n) => !frames[n].bdy?.length).reduce((s, n) => s + ticks(n), 0);
  return { ok: chain.length > 0, all, unhit };
}

function flipChainTicks(frames, entry) {
  let ticks = 0, bodyless = 0;
  for (let n = entry, hop = 0; frames?.[n]?.name === 'rowing' && hop < 12; hop++) {
    const dur = (frames[n].wait ?? 0) + 1;
    ticks += dur;
    if (!frames[n].bdy?.length) bodyless += dur;
    const next = frames[n].next;
    if (typeof next !== 'number' || next <= 0 || next >= 999 || next === n) break;
    n = next;
  }
  return { ticks, bodyless };
}

function crouchChainTicks(frames, entry = FLIP_LANDING) {
  let ticks = 0;
  for (let n = entry, hop = 0; frames?.[n] && hop < 12; hop++) {
    if (frames[n].bdy?.length) ticks += (frames[n].wait ?? 0) + 1;
    const next = frames[n].next;
    if (typeof next !== 'number' || next <= 0 || next >= 999 || next === n) break;
    n = next;
  }
  return ticks;
}

export function fallOptions(frames, me) {
  if (!canFlip(frames, me)) return {};
  const flipEntry = [186, 187, 188].includes(me?.frame) ? 108 : 100;
  const flip = flipChainTicks(frames, flipEntry);
  const lying = Object.keys(frames).filter((n) => frames[n].name === 'lying');
  const down = Math.max(0, ...lying.map((n) => ticksToEnd(frames, Number(n))).filter(Number.isFinite));
  return {
    flip_up: `Flip upright in the air and land. The flip lasts ${flip.ticks} ticks${flip.bodyless > 0 ? `, ${flip.bodyless} of them without a body` : ''}.`,
    stay_down: `Fall and lie on the floor${down ? `, then get up after ${down} ticks` : ''}.`,
  };
}

const GET_UP_SAFE = 15;

export function fallFacts(options, { frames, arena }) {
  if (!('flip_up' in options)) return options;
  const near = arena.threats?.[0];
  const room = near && Math.round(Math.max(0, near.x >= arena.me.x ? arena.me.x : (arena.stageWidth ?? Infinity) - arena.me.x));
  const crouchTicks = frames?.[FLIP_LANDING]?.bdy?.length ? crouchChainTicks(frames, FLIP_LANDING) : 0;
  const crouch = crouchTicks ? ` You land in a crouch for ${crouchTicks} ticks.` : '';
  options.flip_up = `${options.flip_up}${crouch}`;
  if ('stay_down' in options) {
    if (arena.me?.thrown && !arena.me?.lifted && arena.me.landingLoss > 0) {
      options.stay_down += ` The throw charges ${arena.me.landingLoss} base HP when you land.`;
    }
    options.stay_down = `${options.stay_down} For ${GET_UP_SAFE} ticks after you get up, nothing can hit you.`;
  }
  return options;
}

export function landingOptions(frames, arena) {
  const options = {};
  const near = arena?.threats?.[0] ?? null;
  const roll = rollOf(frames);
  if (roll.ok) {
    const way = !near ? 'the way you face' : near.infront ? 'toward the enemy, the way you face' : 'away from the enemy, the way you face';
    options.land_roll = `Roll ${way} as you land. The roll lasts ${roll.all} ticks.`;
  }
  const header = headerFor(arena.me?.name);
  const dash = header && Math.round((header.dash_distance * 2 * Math.abs(header.dash_height)) / GRAVITY / 10) * 10;
  if (dash) {
    options.land_dash_away = `Dash away from the enemy as you land. The dash carries you ${dash}.`;
    options.land_dash_toward = `Dash toward the enemy as you land. The dash carries you ${dash}.`;
  }
  return options;
}

// The menu in the air (the owner, 12-18: "during a flip we only care about what can happen during the flip window ...
// same goes for jump's way down (like henry's attack that can be angled down)"; 12-19 "go ahead"). During a flip and
// a plain jump's time in the air, the menu holds only what can still be started there: the landing moves above, wait
// (landing normally; no option of its own, 12-18 note 19), the moves the current frame opens (follow-ups: Rudolf's leap
// attack mid-flip, Woody's teleports in a jump, Woody's tiger dash from the landing crouch), and in a jump the jump
// attack, pressed at once (`airAttackOptions`). Built in `offer` (policies.mjs).
export const JUMP_AIR_FRAME = 212;
const JUMP_STATE = 4;
export const WAIT_TEXT = 'Hold position and do nothing this instant.';

// During a move that takes MP as it plays (Firen's fire run and fire breath, Dennis's whirlwind kick) only two things
// can be done: let it go on, or end it. Block is the same key as the stop, and nothing else can start before the move
// ends (the owner, 12-23 "it shouldn't be having both of them to pick from"; 12-25 "I like that, carry on and stop. And
// we should also hide block"). The stop text is the owner's wording (12-23 "agreed"). Carrying on says what the move
// does: with only "keep this move going" the t9 model never carried on, even with the enemy right in front (0 of 45
// saved questions); with what it hits, 27 of 45, and still 0 of 45 with him on the floor (scratch/wording-1225.mjs).
const CARRY_ON = {
  burn_run: ['fire_run', (hit) => `Keep running on fire, hitting anything in your way for ${hit}.`],
  flame: ['inferno', () => 'Keep pouring fire out in front of you.'],
  c_foot: ['whirlwind_kick', (hit) => `Keep kicking forward, ${hit} a hit.`],
};
export const STOP_TEXT = 'End this move now and save its MP. Nothing else can start until it ends.';
export function drainOptions(frames, me, win, profile = null) {
  if (!drainFrames(frames).has(me.frame)) return null;
  const stops = (win?.links ?? []).filter((l) => endsMove(frames, l.to)).sort((a, b) => a.startsIn - b.startsIn);
  if (!stops.length) return null;
  // The same number per hit as the move's own menu line.
  const [name, say] = CARRY_ON[frames[me.frame].name] ?? [];
  const move = profile?.moves?.find((m) => m.name === name);
  const hit = move?.hitDamages?.[0] ?? move?.damage;
  const going = say && (hit || name === 'inferno') ? say(hit) : 'Keep this move going.';
  return { carry_on: `${going} It keeps taking MP.`, [`then_${baseLinkName(frames, stops[0], win.links, profile?.name ?? null)}`]: STOP_TEXT };
}
export const inTheAir = (frames, me) => flipping(frames, me) || me?.frame === JUMP_AIR_FRAME;
export function airAttackOptions(profile, frames, me, { held = null, mp = 0, hp = null, enemyWindow = null, nearest = Infinity,
                                                         answerTicks = 0, explain = null } = {}) {
  const move = profile?.moves?.find((m) => m.name === 'jump_attack');
  if (!move || frames?.[me?.frame]?.state !== JUMP_STATE || !((me.y ?? 0) < 0)) return {};
  const swung = held ? swing(held.id, me.id, WEAPON_MODE.jump_attack) : null;
  // The same bar as every attack: not while the enemy lies down, nor arriving before it can be hit.
  const now = { ...move, input: 'air' };
  const flight = move.kind === 'ranged' && move.speed > 0 && Number.isFinite(nearest)
    ? Math.ceil(Math.max(0, nearest - (move.spawnAhead ?? 0)) / move.speed) : 0;
  const arrival = answerTicks + (swung?.hitTicks ?? fireTicks(now, me.id)) + flight;
  const bar = enemyWindow ? hitBarFor({ targetDown: enemyWindow.lying, hittableIn: enemyWindow.hittableIn, arrivalTicks: arrival }) : null;
  if (bar) {
    if (explain) (explain.withheld ??= []).push({ option: 'jump_attack', rule: bar[0], because: bar[1] });
    return {};
  }
  if (swung) {
    return { jump_attack: [`Swing your ${plainName(held.name)} in the air: ${swung.damage}.`,
      guardText({ bdefend: swung.bdefend }), swung.hitTicks != null ? `It hits ${swung.hitTicks} ticks after the keys.` : '']
      .filter(Boolean).join(' ') };
  }
  return { jump_attack: [mpLine(move, mp), ...moveFacts(move, { profile, mp, hp, myId: me.id, inAir: true })].filter(Boolean).join(' ') };
}

const FRIENDLY = {
  weapon0: 'stick', weapon1: 'stone', weapon2: 'hoe', weapon3: 'wooden box', weapon4: 'knife',
  weapon5: 'baseball bat', weapon6: 'milk', weapon7: 'ice sword', weapon8: 'beer',
  weapon9: 'blade', weapon10: 'armour', weapon11: 'armour',
  rudolf_weapon: "Rudolf's throwing star", henry_arrow1: 'arrow', freeze_column: 'ice column',
};
export const plainName = (...names) => {
  for (const n of names) if (n && FRIENDLY[n]) return FRIENDLY[n];
  for (const n of names) if (n) return n;
  return 'item';
};

const family = (name) => String(name ?? '').replace(/_?\d+$/, '');
// An exit can share the attack's name and take several recovery frames. Require a
// return to idle (999), not a cycle or the start of a jump that can still attack.
function endsMove(frames, to) {
  const seen = new Set();
  for (let id = to; id > 0 && frames[id] && !seen.has(id); id = Math.abs(frames[id].next)) {
    seen.add(id);
    const f = frames[id];
    if (f.itr?.length || f.opoint?.length || f.mp) return false;
    if (f.next === 999) return true;
  }
  return false;
}

function roundStrike(frames, to, centery) {
  const hits = [];
  let elapsed = 0;
  for (let id = to, n = 0; frames[id] && n < 16; n++) {
    const f = frames[id];
    const boxes = (f.itr ?? []).filter((it) => it.kind === 0 || it.kind === 10 || it.kind === 11);
    if (boxes.length) {
      hits.push({
        fall: Math.max(...boxes.map((it) => it.fall ?? 20)),
        top: Math.max(...boxes.map((it) => centery - (it.y ?? 0))),
        at: elapsed,
      });
    }
    if (f.opoint?.length) {
      const falls = [];
      let speed = 0;
      for (const o of f.opoint) {
        if (Math.abs(o.dvx ?? 0) > speed && Math.abs(o.dvx ?? 0) < 500) speed = Math.abs(o.dvx);
        const of = framesFor(o.oid);
        for (let a = o.action ?? 0, k = 0; of?.[a] && k < 20; k++) {
          const cur = of[a];
          if (Math.abs(cur.dvx ?? 0) > speed && Math.abs(cur.dvx ?? 0) < 500) speed = Math.abs(cur.dvx);
          for (const it of cur.itr ?? []) {
            if (it.kind === 0 && (it.injury ?? 0) > 0) falls.push(it.fall ?? 20);
            if (it.kind === 10 || it.kind === 11) falls.push(it.fall ?? 70);
          }
          const next = cur.next;
          if (typeof next !== 'number' || next <= 0 || next >= 999 || next === a) break;
          a = next;
        }
      }
      return falls.length
        ? { fall: Math.max(...falls), top: null, ball: true, hitTicks: elapsed, speed }
        : null;
    }
    elapsed += (f.wait ?? 0) + 1;
    if (f.next === 999 || f.next <= 0) break;
    id = Math.abs(f.next);
  }
  if (!hits.length) return null;
  const strong = hits.filter((h) => h.fall > 40);
  return {
    fall: Math.max(...hits.map((h) => h.fall)),
    top: Math.max(...(strong.length ? strong : hits).map((h) => h.top)),
    hitTicks: hits[0].at,
  };
}

export function followUpOptions(frames, win, { profile = null, skip = new Set(), enemy = null, centery = 79,
                                               enemyWindow = null, nearest = Infinity, answerTicks = 0, explain = null } = {}) {
  const options = {};
  if (!win) return options;
  const withheld = explain ? (explain.withheld ??= []) : null;
  for (const link of win.links) {
    const { key, to } = link;
    const here = frames[link.frame ?? win.frame];
    const startsIn = link.startsIn ?? win.startsIn;
    // The enemy is held only while the frame carries it; LouisEX's air push shares the state number and holds nobody.
    const hold = here?.state === 9 && !!here.cpoint?.some((c) => c.kind === 1);
    const target = frames[to];
    if (!target || skip.has(key)) continue;
    if (ALLY_ONLY.has(profile?.moves?.find((m) => m.entry === to)?.effect)) {
      withheld?.push({ option: `then_${linkName(frames, link, win.all ?? win.links, profile?.name ?? null)}`, rule: 'oneVsOne', because: 'acts only on a teammate; games are one-on-one' });
      continue;
    }
    const fighter = profile?.name ?? null;
    const targetName = fighter ? renameLink(fighter, target.name, to, key) : target.name;
    const hereName = fighter ? renameLink(fighter, here?.name, link.frame ?? win.frame) : here?.name;
    const name = `then_${linkName(frames, link, win.all ?? win.links, fighter)}`;
    if (name in options) continue;
    if (endsMove(frames, to)) {
      const stopped = targetName.startsWith('stop_') ? targetName.slice(5) : family(hereName);
      options[name] = `Stop ${plainMove(stopped)}.`;
      continue;
    }
    const strike = roundStrike(frames, to, centery);
    // Davis's and Deep's leap attack hits only on its second Attack, so its own frames show no strike. It stays on the
    // menu against a man on the floor and the model leaves it alone by itself (the owner, 12-28: "it should offer them
    // as a follow up but the model should know"; picked 0 of 12 times there in the t9 games). `strikes` is for the loop.
    if (explain && (strike || profile?.moves?.some((m) => m.entry === to && m.followUp?.length))) (explain.strikes ??= []).push(name);
    if (strike && enemy && !hold) {
      const targetDown = enemyWindow ? enemyWindow.lying : enemy.doing === 'knocked_down';
      const hittableIn = enemyWindow ? enemyWindow.hittableIn : 0;
      const startAt = Math.max(answerTicks, startsIn);
      const flight = strike.ball && strike.speed > 0 && Number.isFinite(nearest)
        ? Math.ceil(Math.max(0, nearest - BODY_HALF) / strike.speed) : 0;
      const arr = startAt + (strike.hitTicks ?? 0) + flight;
      const bar = hitBarFor({ targetDown, hittableIn, arrivalTicks: arr });
      if (bar) {
        withheld?.push({ option: name, rule: bar[0], because: bar[1] });
        continue;
      }
    }
    const again = family(targetName) === family(hereName);
    const move = profile?.moves?.find((m) => m.entry === to) ?? profile?.linkMoves?.find((m) => m.entry === to);
    const what = again ? `Another round of ${plainMove(family(hereName))}` : `Go on into ${plainMove(targetName)}`;
    // No window timing in the text (the owner, 12-15: keep only what the follow-up does and its MP cost; landing it in
    // its window is the harness's job, and timing the model cannot act on only clouds its choice).
    const when = hold ? ', while you hold the enemy' : '';
    // Deep's leap attack rises for free and pays on its Attack, which is part of the option (`followUp` in actions.mjs).
    const cost = target.mp > 0 ? `MP cost ${target.mp % 1000}.` : target.mp < 0 ? `MP cost ${-target.mp % 1000}, taken as it plays.`
      : move?.followUp?.length && move.mp > 0 ? `MP cost ${move.mp}.` : '';
    const ahead = runsIntoPaid(frames, to);
    // A priced frame further on is the first round again only when it is one a stance opens (Dennis's ball 4 into ball
    // 1); Louis's throw carries the same price on its first two frames.
    const loops = ahead && profile?.moves?.some((m) => m.entry === ahead.id) ? ahead : null;
    const loopsName = loops ? (fighter ? renameMove(fighter, loops.name) : loops.name) : null;
    // The leap attack strikes in the air, so how high he is decides it: out of the heavy punch he is 24-57 up and the CPU's own leaps hit 136
    // of 153, out of the many punch he is 15 up and they hit 2 of 48, at the same distance and landing time (12-30, links.py).
    const airborne = enemy && (enemy.doing === 'falling' || enemy.doing === 'in_the_air') && enemy.height != null;
    const above = airborne && strike && strike.top != null && enemy.height > strike.top
      ? `The enemy is ${Math.round(enemy.height)} up; this round's strike reaches ${Math.round(strike.top)}.`
      : airborne && !strike && move?.leaps ? `The enemy is ${Math.round(enemy.height)} up.` : '';
    options[name] = [`${what}${when}.`, move?.damage ? `Damage is ${move.totalDamage ?? move.damage}.` : '', cost,
      loopsName ? `It then runs on by itself into ${plainMove(family(loopsName))}'s first round again, at no MP.` : '',
      above].filter(Boolean).join(' ');
  }
  return options;
}
const plainMove = (name) => String(name).replace(/_/g, ' ');
function runsIntoPaid(frames, from) {
  for (let id = frames[from]?.next, hop = 0; frames[Math.abs(id)] && id !== 999 && id > 0 && hop < 30; hop++) {
    const f = frames[id];
    if (f.mp > 0) return f;
    id = f.next;
  }
  return null;
}
