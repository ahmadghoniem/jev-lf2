
import { damageAt } from '../lf2data/profile.mjs';
import { swingSpan } from '../lf2data/swing.mjs';
import { REACH_SLACK, reachGap, ticksToEnd, nextHit, holdTransform, dashBand, BODY_HALF, linkName } from '../lf2data/frames.mjs';
import { renameLink, renameMove } from '../lf2data/move-names.mjs';
import { ballNow, ballSpent, specialDesc } from './enemykit.mjs';
import { mpRegenPerSecond } from './fields.mjs';
import { standoffOf, meleeReach, PRESS_EVERY, BOT, RUN_OUT_MAX_X } from './bot.mjs';
import { framesFor, headerFor, profileById, weapons, REELING, index } from '../lf2data/tables.mjs';

const JUDGEMENT = ['targetDown', 'outOfReach'];
const filtersNamed = (names) => new Set(names.map((s) => s.trim()).filter(Boolean).flatMap((s) => (s === 'judgement' ? JUDGEMENT : [s])));
let FILTERS_OFF = filtersNamed((process.env.MENU_FILTERS_OFF ?? '').split(','));
export function setMenuFiltersOff(names) { FILTERS_OFF = filtersNamed(names); }
const filterOn = (rule) => !FILTERS_OFF.has(rule);
function downFact(enemyDoing, windowLeft, enemyLandTicks) {
  if (enemyDoing === 'knocked_down') {
    return `The enemy is lying on the ground and can be hit again in ${Number.isFinite(windowLeft) ? `${windowLeft} ticks` : 'a moment'}.`;
  }
  if (enemyDoing === 'in_the_air') {
    return `The enemy is in the air${enemyLandTicks != null ? ` and lands in ${enemyLandTicks} ticks` : ' close by'}.`;
  }
  return 'The enemy cannot be hit right now.';
}
function fallingFact(falls, enemyDoing, enemyLandTicks) {
  if (filterOn('targetDown')) return '';
  const list = (Array.isArray(falls) ? falls : [falls]).filter((f) => f != null);
  if (enemyDoing !== 'falling' || !list.length) return '';
  const lands = enemyLandTicks != null ? `, until it lands in ${enemyLandTicks} ticks` : '';
  const strong = list.filter((f) => f > 40), weak = list.filter((f) => f <= 40);
  if (!weak.length) return `The enemy is falling, and this hit is strong enough to touch a falling body (fall ${Math.max(...strong)}, over 40)${lands}.`;
  if (!strong.length) return `The enemy is falling, and this hit (fall ${Math.max(...weak)}) is too weak to touch a falling body: it passes through until the enemy is up.`;
  return `The enemy is falling: only this move's hits with fall ${Math.max(...strong)} can touch a falling body${lands}; its hits with fall ${Math.max(...weak)} pass through it.`;
}
const fallOf = (move) => (move?.hitFalls?.length ? move.hitFalls : move?.fall ?? null);

const FREE_TO_BLOCK = new Set(['neutral', 'walking', 'running', 'blocking', 'rolling']);
const FREE_TO_SWING = new Set([...FREE_TO_BLOCK, 'attacking', 'winding_up_attack']);


const FREE_DOING = new Set(['standing', 'neutral', 'walking', 'running', 'blocking', 'in_the_air', 'landing', 'dashing', 'shooting']);
const RUN_IN_WINDOW = new Set([...REELING, 'broken_guard', 'caught', 'frozen', 'drinking', 'casting']);
const JUMP_BACK_X = 120;
export const LONG_LEAP_TICKS = 10;
const JUMP_AIR_TICKS = 24;
const GRAVITY = 1.7;
export function landsIn(t) {
  if (!Number.isFinite(t?.vy) || !Number.isFinite(t?.y) || (t.y >= 0 && t.vy >= 0)) return null;
  let { y, vy } = t, n = 0;
  while (n < 120) { y += vy; n++; if (y >= -1e-4) return n; vy += GRAVITY; }
  return null;
}

export const ROLL_ROOM = 180;

const RUN_OUT_ROOM = 150;

const fighterIdOf = (profile) => index.find((r) => r.type === 0 && r.character?.toLowerCase() === profile?.name?.toLowerCase())?.id ?? null;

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
  return boxes.some((b) => depth <= b.depth && gap <= (infront ? b.front : Math.max(b.front, behind)) + REACH_SLACK);
}

function shotArrival(move, nearest, depth, profile, answerTicks) {
  const at = fireTicks(move);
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

function canIntercept(move, reach, { ballBack, flying = [], walls = [], answerTicks = ANSWER_TICKS, maxZ = BOT.AIM_MAX_Z } = {}) {
  if (move.name === 'punch' && ballBack?.inTime) return true;
  for (const w of walls) {
    if (!w.breaks) continue;
    const infront = w.infront ?? true;
    if (!infront || Math.abs(w.dz ?? 0) > (w.zHalf ?? BOT.AIM_MAX_Z) + maxZ) continue;
    if (reach == null || Math.max(0, Math.abs(w.dx ?? 0) - (w.half ?? 0)) <= reach) return true;
  }
  if (move.name === 'punch') return false;
  if (move.kind === 'melee' || (move.kind === 'ranged' && move.form !== 'charge')) {
    const at = answerTicks + fireTicks(move);
    for (const i of flying) {
      if (!i.hostile || !(i.infront ?? true) || Math.abs(i.dz ?? 0) > maxZ) continue;
      const dist = Number.isFinite(i.range) ? Math.max(0, i.range - (i.speed ?? 0) * at) : Infinity;
      if (reach == null || (i.range ?? Infinity) <= reach || dist <= reach) return true;
    }
  }
  return false;
}

function hitBarFor({ targetDown, enemyFalling, enemyLandTicks, hittableIn, arrivalTicks, strongArrivalTicks = arrivalTicks, falls, exemptWeak = false }) {
  if (!filterOn('targetDown')) return null;
  if (targetDown) return ['targetDown', 'the enemy cannot be hit now'];
  if (enemyFalling) {
    const list = (Array.isArray(falls) ? falls : [falls]).filter((f) => f != null);
    if (!exemptWeak && list.length && Math.max(...list) <= 40) {
      return ['targetDown', `too weak (fall ${Math.max(...list)}) to hit a falling body`];
    }
    const checkAt = strongArrivalTicks ?? arrivalTicks;
    if (enemyLandTicks != null && checkAt != null && Number.isFinite(checkAt) && checkAt > enemyLandTicks) {
      return ['targetDown', `arrives in ${Math.round(checkAt)} ticks, after the falling enemy lands in ${enemyLandTicks}`];
    }
  }
  if (hittableIn > 0 && arrivalTicks != null && Number.isFinite(arrivalTicks) && arrivalTicks < hittableIn) {
    return ['targetDown', `arrives in ${Math.round(arrivalTicks)} ticks, before the enemy can be hit in ${hittableIn}`];
  }
  return null;
}

export function buildOptions({ profile, held = null, nearest = Infinity, mp = 0,
                               hp = null, hpMax = null, enemyHp = null, behind = false, vulnerable = false,
                               enemyDoing = null, aligned = true, targetDown = false, enemyWindow = null,
                               hasTarget = false, threatened = false, targetOnScreen = true,
                               helpless = false, weaponInbound = false,
                               roomBehind = Infinity, roomAhead = Infinity, allies = 0, pain = null, enemyFall = null, enemyLaysFire = false,
                               depth = 0, dz = 0, zClosing = 0, xClosing = 0, xComing = 0, myDoing = null,
                               windowLeft = Infinity, enemyReach = null, enemySwingTicks = null,
                               atCloseStop = false, plainReach = null, reachStop = null, closeStop = null, xGap = null, myId = null, myFrame = null,
                               turnedFrom = null, lastForm = null, enemyAirTicks = null, enemyLandTicks = null,
                               answerTicks = ANSWER_TICKS, canDo = () => true, explain = null,
                               sameFacing = null, ballBack = null, flying = [], walls = [] }) {
  const options = {};
  const withheld = explain ? (explain.withheld ??= []) : null;
  const skip = (option, rule, because) => withheld?.push({ option, rule, because });
  const away = Number.isFinite(nearest) ? Math.round(nearest) : null;
  const kept = (name, bar) => { if (bar) skip(name, ...bar); return !bar; };
  if (turnedFrom) {
    for (const m of profile.moves.filter((x) => x.category === 'special' && x.input === 'ja')) {
      skip(`special_${label(m)}`, 'turnedInto', `D J A turns you back into ${turnedFrom.name}`);
    }
    profile = { ...profile, moves: profile.moves.filter((x) => x.input !== 'ja') };
  }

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
  const timing = (move, verb) => {
    const at = arrival(move);
    if (!Number.isFinite(at)) return '';
    return (!FREE_DOING.has(enemyDoing) && Number.isFinite(windowLeft) ? `The enemy can't act for ${windowLeft} more ticks. ` : '')
      + `${verb} in and hitting takes ${at - answerTicks} ticks after the keys.`;
  };
  const isLying = enemyWindow ? enemyWindow.lying : targetDown;
  const enemyFalling = enemyWindow ? enemyWindow.falling : enemyDoing === 'falling';
  const hittableIn = enemyWindow ? enemyWindow.hittableIn : 0;
  const landTicks = enemyWindow ? enemyWindow.landsIn : enemyLandTicks;
  const strongArrivalOf = (move, baseAt) => {
    if (baseAt == null || !Number.isFinite(baseAt)) return baseAt;
    const hf = move?.hitFalls, ha = move?.hitAt;
    if (!hf?.length || !ha?.length || hf.length !== ha.length) return baseAt;
    const idx = hf.findIndex((f) => f > 40);
    if (idx <= 0) return baseAt;
    return baseAt + (ha[idx] - ha[0]);
  };
  const attackBar = ({ arrivalTicks, strongArrivalTicks = arrivalTicks, falls, exemptWeak = false }) => (
    hasTarget ? hitBarFor({ targetDown: isLying, enemyFalling, enemyLandTicks: landTicks, hittableIn, arrivalTicks, strongArrivalTicks, falls, exemptWeak }) : null
  );
  const downNote = (miss) => (miss && !filterOn('targetDown') ? downFact(enemyDoing, windowLeft, landTicks) : '');
  const meleeName = (m) => (m.category === 'special' ? `special_${label(m)}` : label(m));
  const gapThen = nearest - Math.max(0, myDoing === 'running' ? xClosing : xComing) * answerTicks;
  const levelThen = aligned || (zClosing > 0 && depth - zClosing * answerTicks <= BOT.AIM_MAX_Z);
  const down = () => isLying;
  const swungOf = (m) => {
    const mode = held && WEAPON_MODE[m.name];
    return mode ? swing(held.id, myId, mode) : null;
  };
  const meleeArrivalOf = (m) => {
    const swung = swungOf(m);
    if (swung?.hitTicks != null) {
      const reach = swung.reach ?? m.reach;
      const hitTicks = m.name === 'jump_attack' ? JUMP_RISE_TICKS + swung.hitTicks : swung.hitTicks;
      if (m.name === 'jump_attack') return answerTicks + hitTicks;
      return arrival({ ...m, reach, hitTicks: swung.hitTicks });
    }
    if (m.name === 'jump_attack') return answerTicks + fireTicks(m);
    return arrival(m);
  };
  const meleeBar = (m) => {
    if (!m.shield) {
      const swung = swungOf(m);
      const swingReach = swung?.reach ?? null;
      const reach = swingReach != null ? swingReach + REACH_SLACK
        : m.name === 'punch' && !held && plainReach != null ? plainReach + REACH_SLACK
        : m.name === 'jump_attack' ? (m.reach ?? 0) + REACH_SLACK : reachGap(m);
      const nativeMove = m.name === 'run_attack' || m.name === 'dash_attack';
      const at = meleeArrivalOf(m);
      const falls = swung ? [swung.fall] : fallOf(m);
      const bar = attackBar({ arrivalTicks: at, strongArrivalTicks: swung ? at : strongArrivalOf(m, at), falls });
      if (bar) return bar;
      if (hasTarget && filterOn('outOfReach') && !nativeMove && !isHeldCharge(m)
          && !canIntercept(m, reach, { ballBack, flying, walls, answerTicks })) {
        if (!aligned) return ['outOfReach', `enemy is off line (${Math.round(depth)} > ${BOT.AIM_MAX_Z})`];
        if (Number.isFinite(nearest) && nearest > reach) {
          return ['outOfReach', `enemy is out of reach (${Math.round(nearest)} > ${Math.round(reach)})`];
        }
      }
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
    const at = shotArrival(m, nearest, depth, profile, answerTicks);
    const bar = attackBar({ arrivalTicks: at, falls: fallOf(m), exemptWeak: m.form === 'whirlwind' });
    if (bar) return bar;
    if (hasTarget && !targetOnScreen) return ['offScreen', 'the enemy is off the screen'];
    if (hasTarget && filterOn('outOfReach') && !m.homes && !isHeldCharge(m)) {
      const hasArea = m.form === 'burst' || m.form === 'whirlwind';
      const maxZ = hasArea ? areaZWidth(myId ?? fighterIdOf(profile), m) : BOT.AIM_MAX_Z;
      const reachX = hasArea ? ((behind ? m.area?.back : m.area?.front) ?? m.range ?? null) : (m.range ?? null);
      if (!canIntercept(m, reachX, { ballBack, flying, walls, answerTicks, maxZ })) {
        if (depth > maxZ) return ['outOfReach', `enemy is off line (${Math.round(depth)} > ${maxZ})`];
        if (reachX != null && Number.isFinite(nearest) && nearest > reachX) {
          return ['outOfReach', `enemy is beyond range (${Math.round(nearest)} > ${Math.round(reachX)})`];
        }
      }
    }
    return !canDo(rangedName(m)) ? ['executor', 'no way to carry it out from here'] : null;
  };
  const ranged = profile.moves.filter((m) => m.kind === 'ranged'
    && kept(rangedName(m), rangedBar(m)));
  const rangedList = [...dedupe(ranged.filter((m) => m.category !== 'special'), basic?.entry),
    ...ranged.filter((m) => m.category === 'special')];
  if (explain) explain.gates = { ...explain.gates, runWindow };
  const shotInTime = (move) => {
    const flight = move.speed ? Math.ceil(nearest / move.speed) : move.flightTicks;
    return flight == null || !Number.isFinite(nearest) || answerTicks + fireTicks(move) + flight <= windowLeft;
  };
  const meterFor = hasTarget && !targetDown && enemyFall != null;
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
      ...moveFacts(move, { distance: hasTarget ? nearest : null, depth, profile, peers: rangedList, mp, hp, myId, myDoing, myFrame, meterAt: shotMeter(move), roomAhead }),
      downNote(targetDown),
      fallingFact(fallOf(move), enemyDoing, enemyLandTicks),
      frozenNote(move.onFrozen, enemyDoing),
      cost(move),
      isBasic ? "This is this fighter's ordinary attack." : '',
      window ? (() => {
        const at = shotArrival(move, nearest, depth, profile, answerTicks);
        return Number.isFinite(at) ? `Arrives ${Math.round(at - answerTicks)} ticks after the keys${Number.isFinite(windowLeft) ? ` (enemy open ${windowLeft} more)` : ''}.` : '';
      })() : '',
    ].filter(Boolean).join(' ');
  }

  for (const move of shortlist) {
    const mode = held && WEAPON_MODE[move.name];
    const swung = swungOf(move);
    const swingReach = swung?.reach ?? null;
    const punchReach = swingReach != null ? swingReach + REACH_SLACK
      : move.name === 'punch' && !held && plainReach != null ? plainReach + REACH_SLACK
      : reachGap(move);
    const inReach = aligned && nearest <= punchReach;
    const arr = meleeArrivalOf(move);
    const asSwungMove = swung ? { ...move, reach: swingReach ?? move.reach, hitTicks: swung.hitTicks ?? move.hitTicks } : move;
    const swingIntro = swung
      ? `${mode.intro} ${plainName(held.name)}${mode.tail}${swingReach ? `, reaching ${swingReach}` : ''}: ${swung.damage}.`
        + (move.name === 'punch' && swung.hitTicks != null ? ` It hits ${swung.hitTicks} ticks after the keys.`
          : move.name === 'jump_attack' && swung.hitTicks != null ? ` It hits ${JUMP_RISE_TICKS + swung.hitTicks} ticks after the keys.`
          : '')
      : '';
    options[meleeName(move)] = [
      ...(swung ? [swingIntro, fallingFact(swung.fall, enemyDoing, enemyLandTicks), guardText({ bdefend: swung.bdefend })]
        : moveFacts(move, { profile, mp, hp, meterAt: meleeMeter(move), asHit: onIt(move), roomAhead })),
      !swung && move.name === 'punch' ? punchBallText(move, ballBack, answerTicks) : '',
      swung?.freezes ? frozenNote('plain', enemyDoing) : '',
      move.name === 'jump_attack' ? 'It goes straight up from where you stand, with no walk in or lining up first.'
        : move.shield ? 'It is cast where you stand, with no walk in or lining up first.'
        : inReach ? 'The enemy is already inside its reach.'
        : misaligned && move.name === 'dash_attack' ? dashDepthText(profile, move, depth)
        : '',
      window && !pain && move.name !== 'run_attack' && Number.isFinite(arr)
        ? `Arrives ${Math.round(arr - answerTicks)} ticks after the keys${Number.isFinite(windowLeft) ? ` (enemy open ${windowLeft} more)` : ''}.` : '',
      leapText(move, enemyDoing, enemyAirTicks, enemyLandTicks, answerTicks),
      move.name === 'run_attack' ? timing(asSwungMove, 'Running') : '',
      move.name === 'run_attack' && hasTarget && !targetDown && !runWindow
        ? `The enemy is ${enemyDoing ?? 'free'}, not reeling, so it can move, block and hit back as you come.` : '',
      hasTarget && !targetDown ? painText(move, arr, pain, profile, answerTicks) : '',
      downNote(down(move)),
      swung ? '' : fallingFact(fallOf(onIt(move)), enemyDoing, enemyLandTicks),
      cost(move),
    ].filter(Boolean).join(' ');
  }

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
    if (move.effect === 'lift' || move.effect === 'grab') {
      const reach = (move.effect === 'lift' ? (move.reach ?? move.lift?.boxes?.[0]?.front ?? 0) : (move.reach ?? 0)) + REACH_SLACK;
      const at = move.effect === 'lift' ? arrival({ ...move, reach: move.reach ?? move.lift?.boxes?.[0]?.front ?? 0 }) : arrival(move);
      const bar = attackBar({ arrivalTicks: at, falls: move.effect === 'grab' ? [20] : null, exemptWeak: move.effect === 'lift' });
      if (bar) { skip(name, ...bar); continue; }
      if (hasTarget && filterOn('outOfReach')) {
        if (move.effect === 'lift' && move.lift?.boxes?.length) {
          if (Number.isFinite(nearest) && !liftInReach(move, nearest, depth, !behind)) {
            skip(name, 'outOfReach', `enemy is outside lift area (${Math.round(nearest)}, ${Math.round(depth)} off)`);
            continue;
          }
        } else {
          if (!aligned) { skip(name, 'outOfReach', `enemy is off line (${Math.round(depth)} > ${BOT.AIM_MAX_Z})`); continue; }
          if (Number.isFinite(nearest) && nearest > reach) { skip(name, 'outOfReach', `enemy is out of reach (${Math.round(nearest)} > ${Math.round(reach)})`); continue; }
        }
      }
    }
    if (!canDo(name)) { skip(name, 'executor', 'no way to carry it out from here'); continue; }
    const inReach = aligned && nearest <= (move.reach ?? 0) + REACH_SLACK;
    options[name] = [
      UTILITY_TEXT[move.effect]?.(move, { profile, sameFacing, lastForm }) ?? UTILITY_TEXT.unknown(move),
      move.effect === 'grab' && inReach ? 'The enemy is already inside its reach.' : '',
      (move.effect === 'lift' || move.effect === 'grab') ? downNote(targetDown) : '',
      cost(move),
    ].filter(Boolean).join(' ');
  }
  const hold = holdHits(framesFor(myId));
  const catchBox = framesFor(myId)?.[5]?.itr?.find((i) => i.kind === 1);
  if (hasTarget && enemyDoing === 'dizzy' && hold && catchBox) {
    if (canDo('grab')) {
      const at = arrival({ name: 'grab', reach: catchBox.x + catchBox.w - (framesFor(myId)[5].centerx ?? 0) });
      const walk = Number.isFinite(at)
        ? `Walking in and catching it takes ${at - answerTicks} ticks after the keys, and it stays dizzy ${windowLeft} more.`
        : '';
      options.grab = [
        'Walk into the dizzy enemy and grab it by the neck.',
        Number.isFinite(windowLeft) ? walk : '',
        hold.punch && hold.thrown ? `Holding it you then punch (${hold.punch} each, ${hold.every} ticks apart) or throw it (${hold.thrown} on landing).` : '',
      ].filter(Boolean).join(' ');
    } else skip('grab', 'executor', 'no way to carry it out from here');
  }
  if (turnedFrom) {
    if (canDo('turn_back')) {
      options.turn_back = `Turn back into ${turnedFrom.name} and fight with its own moves again; it works only on the ground.`
        + formText(turnedFrom, profile, { lead: `As ${turnedFrom.name}` });
    } else skip('turn_back', 'executor', 'no way to carry it out from here');
  }

  const header = headerFor(profile.name);
  if (hasTarget && misaligned) {
    const speedZ = header?.walking_speedz;
    const ticks = speedZ > 0 && Number.isFinite(depth)
      ? Math.ceil(Math.max(0, depth - BOT.AIM_MAX_Z) / speedZ) : null;
    const way = dz > 0 ? ' down' : dz < 0 ? ' up' : '';
    options.line_up = `Walk${way} into the enemy's line${Number.isFinite(depth) ? ` (${Math.round(depth)} off)` : ''}${ticks != null ? `: lining up takes ${ticks} ticks after the keys` : ''}.`;
  }
  if (hasTarget) {
    options.run_in = 'Run at the enemy — double-tap toward it. It closes ground about twice as fast as walking, but the direction is committed for the burst.';
  }
  const carry = Math.round((header.jump_distance * 2 * Math.abs(header.jump_height)) / GRAVITY / 10) * 10;
  const downJump = hasTarget && enemyDoing === 'knocked_down'
    && nearest <= JUMP_BACK_X && roomBehind >= carry;
  if (hasTarget && roomBehind >= RUN_OUT_ROOM) {
    options.run_out = 'Run away from the enemy — double-tap away from it. It breaks off quickly to reset the distance, where walking away is slow.';
  } else if (hasTarget) {
    skip('run_out', 'room', `${Math.round(roomBehind)} of ground behind, needs ${RUN_OUT_ROOM}`);
  }

  const closeIdle = hasTarget && targetOnScreen && atCloseStop;
  const stopAt = Math.max(Math.round(closeStop ?? standoff), BODY_HALF);
  const stopping = `, stopping ${stopAt} away`;
  options.close_distance = hasTarget && !targetOnScreen
    ? 'Walk toward the enemy until it is back on screen.'
    : closeIdle
    ? (behind
      ? 'Turn to face the enemy. Already at its stop distance.'
      : 'Already at its stop distance; does not walk closer.')
    : `${behind ? 'Turn around and walk' : 'Walk'} toward the enemy${stopping}.`;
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
  options.defend = (threatened || weaponInbound
    ? 'Block from the front. Stops'
    : 'Block from the front. Nothing is coming at you right now. Stops')
    + ' thrown weapons and swings while your guard meter stays at or under 30; heavy hits (guard cost over 30) break a guard, hits over 60 go through it, and blocking does nothing while your guard is broken.';
  const inItsReach = enemyReach != null && nearest <= enemyReach + REACH_SLACK;
  const swingNote = inItsReach && enemySwingTicks != null ? `, and its quickest hit lands ${enemySwingTicks} ticks after it starts one` : '';
  const takeoff = ((f) => (f?.[210] && f?.[211] ? f[210].wait + f[211].wait + 3 : 5))(framesFor(myId));
  const jumpBackFacts = () => (inItsReach || (enemyReach == null && nearest <= JUMP_BACK_X)
    ? `Jump back out of the enemy's reach${enemyReach != null ? ` (${enemyReach})` : ''}: you land ${carry} away, facing it${profile.hasRanged ? ', where your shot reaches it and its punches do not' : ''}. `
      + `You leave the ground ${takeoff} ticks after the keys; a punch or kick that starts after that misses${swingNote}.`
    : `Jump back: you land ${carry} further away, facing it. ${away != null ? `The enemy is ${away} away, ` : ''}`
      + `${enemyReach != null ? `outside its punch reach (${enemyReach})` : 'already past punching range'}.`);
  if (hasTarget && roomBehind >= ROLL_ROOM) {
    options.roll_away = [
      'Roll away from the enemy: a run, then a tumble along the ground. Nothing can hit you during the tumble and nothing breaks it, and you end 200 further away, out of its reach.',
      `The tumble starts 9 ticks after the keys; until then you can be hit${swingNote}.`,
      'You cannot attack or block until it finishes.',
    ].join(' ');
  } else if (hasTarget) {
    skip('roll_away', 'room', `${Math.round(roomBehind)} of ground behind, needs ${ROLL_ROOM}`);
  }
  if (downJump) {
    options.jump_back = [
      `The enemy is down. Jump back out of its reach before it gets up: you land ${carry} away, facing it${profile.hasRanged ? ', where your shot reaches it and its punches do not' : ''}.`,
      'Unlike a run, you land turned toward it and ready.',
    ].join(' ');
  } else if (hasTarget && roomBehind >= carry && nearest <= RUN_OUT_MAX_X) {
    options.jump_back = jumpBackFacts();
  } else if (hasTarget && roomBehind >= carry) {
    skip('jump_back', 'executor', `already ${Math.round(nearest)} away, past the ${RUN_OUT_MAX_X} a jump back starts from`);
  } else if (hasTarget) {
    skip('jump_back', 'room', `${Math.round(roomBehind)} of ground behind, needs the jump's ${carry}`);
  }
  if (hasTarget) {
    const air = Math.round((2 * Math.abs(header.jump_height)) / GRAVITY);
    const peak = Math.round((header.jump_height * header.jump_height) / (2 * GRAVITY));
    const leave = `You leave the ground ${takeoff} ticks after the keys.`;
    const fire = enemyLaysFire ? ' The burning run leaves fire on the ground along its path, which burns you if you land in it.' : '';
    if (canDo('jump_up')) {
      options.jump_up = `Jump straight up where you stand: you rise ${peak} and come down on the same spot ${air} ticks later. ${leave}${fire}`;
    }
    if (canDo('jump_over')) {
      options.jump_over = `Jump toward the enemy: you rise ${peak} and land ${carry} further on, ${air} ticks later. `
        + `Fighters pass through each other. ${leave}${fire}`;
    }
  }
  options.wait = 'Hold position and do nothing this instant.';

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
    parts.push(`MP cost ${move.mp}.${Number.isFinite(mp) ? ` MP you have ${Math.round(mp)}.` : ''}`);
    if (move.allowedWhenShort) parts.push('It still works when MP runs out.');
  }
  if (move.hpCost) parts.push(`HP cost ${move.hpCost}.`);
  return parts.join(' ');
}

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

function dashDepthText(profile, move, depth) {
  const header = headerFor(profile.name);
  const band = dashBand(profile);
  if (!header?.dash_distancez || !band) return 'You are not level with the enemy, so this needs you to line up first.';
  const deepest = header.dash_distancez * Math.ceil((band.far - (move.reach ?? 0) - REACH_SLACK) / header.dash_distance);
  const off = Math.round(depth);
  return depth <= deepest
    ? `The enemy is ${off} off your line: the dash goes diagonally and crosses it on the way in.`
    : `The enemy is ${off} off your line, more than a dash crosses (${deepest}): you walk part of it first, then the dash goes diagonally.`;
}

export function moveFacts(move, { distance = null, depth = 0, profile, peers = [], mp = null, hp = null, myId = null, myDoing = null, myFrame = null, meterAt = null, asHit = move, roomAhead = Infinity }) {
  if (move.kind === 'utility') return [UTILITY_TEXT[move.effect]?.(move, { profile }) ?? UTILITY_TEXT.unknown(move)];
  const ranged = move.kind === 'ranged';
  const total = move.totalDamage ?? move.damage;
  const band = ranged && move.falloff && Number.isFinite(distance) ? move.falloff.find((b) => distance <= b.to) : null;
  if (band && band.fall != null && asHit === move) asHit = { ...move, fall: band.fall, damage: band.injury, knocksDown: band.fall > 60 };
  const beyond = ranged && move.falloff && Number.isFinite(distance) && !band;
  const guardMove = band?.bdefend != null ? { ...move, bdefend: band.bdefend, breaksGuard: band.bdefend > 60 } : move;
  const ph = ranged ? (move.phases ?? []).filter((p) => p.injury > 0) : [];
  const arrivalPhase = ranged && !move.falloff && !move.homes && ph.length > 1 && Number.isFinite(distance) && move.speed
    ? (() => {
        const flight = Math.max(move.boxlessTicks ?? 0, Math.ceil(Math.max(0, distance - (move.spawnAhead ?? 0)) / move.speed));
        return ph.find((p) => flight < p.until) ?? ph.at(-1);
      })()
    : null;
  const damageLine = ranged
    ? (move.falloff && !move.area
        ? (Number.isFinite(distance)
            ? (band ? `Damage is ${band.injury}${volleyDamage(move)}.`
              : move.falloff.length === 1 ? `Damage is ${move.damage}${volleyDamage(move)}.` : '')
            : `Damage is ${move.damage}${peakAt(move)}${volleyDamage(move)}.`)
      : arrivalPhase ? `Damage is ${arrivalPhase.injury}${volleyDamage(move)}.`
      : `Damage is ${move.damage}${firstTicks(move)}${volleyDamage(move)}.`)
    : move.shield ? ''
    : move.category === 'special' ? (move.hits > 1 ? `Damage is ${total} in all.` : `Damage is ${total}.`)
    : move.damage ? (move.hits > 1 && total ? `Damage is ${total} in all.` : `Damage is ${move.damage}.`) : '';
  return [
    ranged ? reachText(move, distance, myDoing, myFrame) : `${describeMelee(move)}.`,
    fireText(move, myId, distance),
    runText(move, profile, mp, hp, roomAhead),
    ranged && distance != null ? lineText(move, depth, myDoing, myFrame) : '',
    ranged ? fanText(move, distance) : '',
    ranged ? volleyText(move) : '',
    damageLine,
    move.shield ? '' : effects(move, beyond ? null : meterAt, asHit),
    ranged && move.homes && move.knocksDown && !move.volley && profile.moves.some((m) => m.kind === 'ranged' && !m.homes && m.volley)
      ? 'It lands one hit per cast: the hit knocks the enemy down, so it cannot pile up hits the way a fast chaining shot does.'
      : '',
    guardText(guardMove),
  ].filter(Boolean);
}

function firstTicks(move) {
  if (!move.homes || !move.spawns?.length) return '';
  const f = framesFor(move.spawns[0])?.[0];
  const hit = Math.max(0, ...(f?.itr ?? []).map((i) => i.injury ?? 0));
  return hit > move.damage ? `, or ${hit} if it hits within its first ${f.wait + 1} ticks out` : '';
}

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
  if (move.shield) return '';
  if (move.kind !== 'ranged' && move.hits > 1 && impactsText(move)) return '';
  const dead = spawnDeadzone(move, myId);
  const away = Number.isFinite(distance) ? `; the enemy is ${Math.round(distance)} away` : '';
  const minNote = dead ? ` Misses if overlapping (under ${dead} away${away}).` : '';
  const at = fireTicks(move);
  if (move.kind !== 'ranged') return `It hits ${at} ticks after the keys.${minNote}`;
  const lead = move.form === 'charge' ? 0 : move.boxlessTicks ?? 0;
  const live = lead > 0 ? `; its hit is live from ${at + lead} ticks` : '';
  const there = Number.isFinite(distance) && move.speed && !move.homes && !move.area && !move.form && (!move.range || distance <= move.range)
    ? `At the enemy's distance now it gets there ${at + Math.max(lead, Math.ceil(Math.max(0, distance - (move.spawnAhead ?? 0)) / move.speed))} ticks after the keys.` : '';
  if (move.form === 'charge') return `Its hit is live from ${at} ticks after the keys.${minNote}`;
  if (there) return `${there}${minNote}`;
  return move.speed
    ? `It leaves ${at} ticks after the keys${live}, and flies ${move.speed} a tick.${minNote}`
    : `It ${move.homes ? 'leaves' : 'appears'} ${at} ticks after the keys${live}.${minNote}`;
}

function reachText(move, distance, myDoing, myFrame) {
  const from = move.input === 'j+a' ? 'Jump and fire from the air. ' : '';
  const formText = FORM_TEXT[move.form]?.(move);
  if (move.form && formText !== undefined) {
    const reach = move.form === 'charge' || !Number.isFinite(distance) ? ''
      : distance <= move.range ? 'The enemy is inside its reach now.'
      : 'The enemy is out of its reach now.';
    return [formText, reach].filter(Boolean).join(' ');
  }
  const ph = (move.phases ?? []).filter((p) => p.injury > 0);
  const phased = ph.length > 1 ? `: ${ph[0].injury} in its first ${ph[0].until - ph[0].from} ticks out, then ${ph.slice(1).map((p) => p.injury).join(', then ')}` : '';
  if (move.homes) {
    return phased ? `${from}Flies until it hits and steers itself to the enemy so it needs no lining up${phased}.`
      : `${from}Flies until it hits, steers itself to the enemy so it needs no lining up, and does the same damage at any distance.`;
  }
  if (!move.falloff && ph.length > 1) {
    if (Number.isFinite(distance) && move.speed) return `${from}Flies until it hits.`;
    return `${from}Flies until it hits: ${ph[0].injury} in its first ${ph[0].until - ph[0].from} ticks out, then ${ph.slice(1).map((p) => p.injury).join(', then ')}.`;
  }
  if (!move.falloff) return `${from}Flies until it hits and does the same damage at any distance.`;
  if (move.falloff.length === 1 || Number.isFinite(distance)) {
    const maxReach = move.falloff.length === 1 ? move.falloff[0].to : move.range;
    const beyond = Number.isFinite(distance) && distance > maxReach;
    return `${from}Reaches ${maxReach}.${beyond ? ' The enemy is beyond its reach now.' : ''}`;
  }
  const [first, ...rest] = move.falloff;
  const bands = [`${first.injury} within ${first.to}`, ...rest.map((b) => `${b.injury} to ${b.to}`)].join(', ');
  const most = Math.max(...move.falloff.map((b) => b.injury));
  const drops = first.injury === most;
  return `${from}Damage ${drops ? 'drops' : 'changes'} with distance: ${bands}, and nothing past that.`;
}

function runText(move, profile, mp, hp, roomAhead = Infinity) {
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
  const capped = Math.min(across, Math.max(0, roomAhead));
  const far = Math.round(capped / 10) * 10;
  return `With your MP now it runs ${ticks} ticks${far >= 30 ? ` and takes you ${far} across` : ''}.`;
}

const FORM_TEXT = {
  burst: (move) => `Reaches ${move.area.front} in front and ${move.area.back} behind.`,
  stream: (move) => `Reaches ${move.area.front}.`,
  charge: () => '',
  whirlwind: (move) => `Reaches ${move.area?.front ?? move.range}.`,
};

export function fireTicks(move) {
  const twoBeat = move.category === 'special' && /^[FUD][aj]$/.test(move.input ?? '');
  const presses = (twoBeat ? 2 : 1) + (move.followUp?.length ?? 0);
  const rise = move.input === 'j+a' ? JUMP_RISE_TICKS : 0;
  return rise + (presses - 1) * PRESS_EVERY + (move.hitTicks ?? move.startupTicks ?? 0);
}
const JUMP_RISE_TICKS = 7;

const ANSWER_TICKS = 10;
const RUN_START_TICKS = 1;

function meleeArrival(move, nearest, depth, profile, xComing = 0) {
  const header = headerFor(profile.name);
  const runs = move.name === 'run_attack' || move.name === 'dash_attack';
  const walks = move.name === 'grab' || isHeldCharge(move);
  if (!runs && !walks) return ANSWER_TICKS + fireTicks(move);
  const speed = runs || isHeldCharge(move) ? header?.running_speed : header?.walking_speed;
  const speedZ = runs || isHeldCharge(move) ? header?.running_speedz : header?.walking_speedz;
  if (!speed || !Number.isFinite(nearest)) return null;
  const gap = Math.max(0, nearest - reachGap(move));
  const closing = speed - Math.max(0, -xComing);
  if (gap > 0 && closing <= 0) return null;
  const gapZ = speedZ ? Math.max(0, depth - BOT.AIM_MAX_Z) : 0;
  const walk = Math.max(gap > 0 ? Math.ceil(gap / closing) : 0, speedZ ? Math.ceil(gapZ / speedZ) : 0);
  return ANSWER_TICKS + (gap > 0 && runs ? RUN_START_TICKS : 0) + walk + fireTicks(move);
}

function painText(move, arrive, pain, profile, wait = 0) {
  if (!Number.isFinite(arrive) || !pain) return '';
  const superPunch = move.input === 'a' && move.name !== 'super_punch'
    && profile.moves.find((m) => m.name === 'super_punch' && m.input === 'a');
  const lands = `This lands ${Math.round(arrive) - wait} ticks after the keys.`;
  return `The enemy is in the dance of pain for ${Math.round(pain.left)} more ticks: it cannot act or block. ${lands}`
    + (superPunch ? ` On it, this becomes the super punch (damage ${superPunch.damage}).` : '');
}
function lineText(move, depth, myDoing, myFrame) {
  if (move.homes || move.shield) return '';
  if (move.category === 'special' && (myFrame == null ? myDoing === 'blocking' : [110, 111].includes(myFrame))) return '';
  if (!Number.isFinite(depth) || !(depth > BOT.AIM_MAX_Z)) return '';
  return `The enemy is ${Math.round(depth)} off your line.`;
}

function guardText(move) {
  const b = move.bdefend ?? 0;
  const per = move.hits > 1 && move.hitGuard?.length === move.hits ? move.hitGuard : null;
  if (per) {
    const through = per.findIndex((g) => g > 60) + 1;
    const nth = (k) => (k === per.length ? 'last' : ORDINAL[k - 1] ?? `${k}th`);
    const list = `${per.slice(0, -1).join(', ')} and ${per.at(-1)}`;
    return `Guard cost per hit ${list} (${per.reduce((x, y) => x + y, 0)} in all)${through ? `; its ${nth(through)} hit goes through a block` : ''}.`;
  }
  return (move.volley?.shots?.length ?? 0) > 1 && b > 0 ? `Guard cost ${b} a shot.` : `Guard cost ${b}.`;
}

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

function peakAt(move) {
  const f = move.falloff;
  if (!f || f.length <= 1) return '';
  const most = Math.max(...f.map((b) => b.injury));
  const i = f.findIndex((b) => b.injury === most);
  return i === 0 ? ' up close' : ` from ${f[i - 1].to} to ${f[i].to}`;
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
    const n = move.hitFalls.length;
    return `On the enemy as it is now, its ${n} hits ${r.down ? `knock it down with the ${r.down === n ? 'last' : ORDINAL[r.down - 1] ?? `${r.down}th`}`
      : r.dizzy ? 'leave it dizzy' : 'only stagger it'}.`;
  }
  if (meterAt != null && !(move.hits > 1)) {
    const m = meterAt + fall;
    return `On the enemy as it is now, its hit ${m > 60 ? 'knocks it down' : m > 40 ? 'dizzies it' : 'only staggers it'}.`;
  }
  if (fall > 60) return 'Knocks the enemy down in one hit.';
  if (fall > 40) return 'Dizzies a fresh enemy in one hit; another quick hit knocks it down.';
  if (fall > 20) return 'Staggers a fresh enemy; a second quick hit dizzies it.';
  if (fall >= 14) return 'Staggers a fresh enemy; a third quick hit dizzies it.';
  return 'Staggers, and adds little toward a dizzy or a knock-down.';
}
const effects = (move, meterAt = null, asHit = move) => [
  meterAt != null && (asHit.hits > 1 ? asHit.hitFalls?.length : true) && !(asHit.element === 'ice' && !asHit.knocksDown)
    ? hitOutcome(asHit, meterAt)
    : move.hits > 1
    ? (move.knocksDown ? 'Its hits add up to knock the enemy down.'
      : 'Its hits stagger a fresh enemy but do not add up to knock it down.')
    : asHit.element === 'ice' && !asHit.knocksDown ? ''
    : hitOutcome(asHit, meterAt),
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
  const a = headerFor(form.name), b = headerFor(now?.name);
  const faster = a && b && ['walking_speed', 'running_speed', 'dash_distance'].every((k) => Math.abs(a[k]) > Math.abs(b[k]));
  const seen = new Set();
  const moves = form.moves.filter((m) => !m.needsWeapon && !(turned && m.input === 'ja') && !seen.has(m.name) && seen.add(m.name)).map((m) => {
    const facts = [
      m.kind === 'ranged' ? 'a shot' : m.hits > 1 ? `${m.hits} hits` : '',
      m.hits > 1 && m.totalDamage ? `${m.totalDamage} in all`
        : m.damage ? `${m.damage}${m.kind === 'ranged' ? peakAt(m) || ' up close' : ''}` : '',
      m.knocksDown ? 'knocks down' : '',
      m.mp ? `${m.mp} MP` : '',
    ].filter(Boolean);
    return `${m.name.replace(/_/g, ' ')} (${facts.join(', ')})`;
  });
  return `${faster ? ` ${lead} you walk, run and dash faster than now.` : ''} Your moves become: ${moves.join(', ')}.`;
}

function leapText(move, enemyDoing, airTicks, landTicks = null, wait = 0) {
  if (!move.leaps || (move.startupTicks ?? 0) < LONG_LEAP_TICKS || enemyDoing !== 'in_the_air' || airTicks == null) return '';
  return `The enemy is ${airTicks} ticks into a jump and lands in ${landTicks ?? Math.max(0, JUMP_AIR_TICKS - airTicks)}; `
    + `this leap hits ${move.hitTicks ?? move.startupTicks} ticks after the keys.`;
}

const TELEPORT_GAP = 120;


const UTILITY_TEXT = Object.fromEntries(
  ['heal_self', 'heal_ally', 'teleport_to_enemy', 'teleport_to_ally', 'transform', 'invisible', 'lift', 'grab', 'clone', 'weapon', 'unknown']
    .map((k) => [k, (move, ctx = {}) => specialDesc(move, { ...ctx, formText, swing }).menu])
);

function frozenNote(onFrozen, enemyDoing) {
  if (enemyDoing !== 'frozen') return '';
  return onFrozen === 'misses' ? 'The enemy is frozen already, and this does not hit a frozen enemy.' : '';
}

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
  const run = hit.run?.injury;
  const span = myId != null ? swingSpan(myId, weaponId) : null;
  return { damage: `${hit.normal.injury}${run && run !== hit.normal.injury ? ` (${run} on the run)` : ''}`,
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

function describeMelee(move) {
  const reach = move.reach ? `, reaching ${move.reach}` : '';
  const plain = `${reach}${move.hits > 1 ? impactsText(move) ?? '' : ''}`;
  if (move.name === 'dash_attack') return `Dash in and attack, which commits you to the movement${plain}`;
  if (move.name === 'run_attack') return `Run in and attack, closing distance with the hit${plain}`;
  if (move.name === 'jump_attack') return `Jump straight up and attack on the way down${plain}`;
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
  const how = move.leaps ? `Leap forward ${far} and strike${move.followUp ? ' on the way down' : ''}, reaching ${move.reach}${move.followUp ? '; it catches an enemy as he lands from a jump' : ''}`
    : move.held && far > 60 ? `Rush forward while striking${reach}`
    : far > 60 ? `Rush forward ${far} while striking${reach}`
    : `Strike from where you stand${reach}`;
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
  let every = 0;
  for (let n = Math.abs(grip.aaction ?? 0), hop = 0; grip.aaction && frames[n] && hop < 6; hop++) {
    every += (frames[n].wait ?? 0) + 1;
    n = frames[n].next;
    if (frames[n]?.cpoint?.some((c) => c.kind === 1 && c.aaction)) break;
  }
  return { grip, punch: grip.aaction ? along(grip.aaction, 'injury') : null,
           thrown: grip.taction ? along(grip.taction, 'throwinjury') : null, every: every || null };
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
  const { punch, every } = hits;
  if (grip.aaction) {
    options.punch_held = `Punch the enemy you hold,${punch ? ` ${punch} a punch,` : ''} ${every} ticks each.`;
  }
  const throwOk = holdAllows(frames, { timer, frame, waiting }, 1) ?? punches < HOLD_LAST_PUNCH;
  const turnOk = holdAllows(frames, { timer, frame, waiting }, 5) ?? punches < HOLD_LAST_PUNCH;
  if (grip.taction && throwOk) {
    const { thrown } = hits;
    const far = lands(grip.taction);
    const landing = far && thrown ? `It takes ${thrown} on landing ${far} away`
      : far ? `It lands ${far} away` : thrown ? `It takes ${thrown} on landing` : 'It lands';
    const others = enemies > 1 ? ' On the way its body hits any other fighter it meets.' : '';
    const text = (way) => `Throw the enemy you hold ${way}, as soon as the current punch ends. ${landing} and stands up 55 ticks after the throw; you can act again after 8 ticks.${others}`;
    options.throw_forward = text('the way you face');
    options.throw_backward = text('behind you');
  }
  const into = holdTransform(frames);
  if (into && held && !turned && turnOk && (frame == null || NECK_HOLD.has(frame))) {
    const text = `Throw the enemy you hold now and turn into ${held.name} at once: you fight with its moves until you turn back.`
      + formText(held, me, { lead: `As ${held.name}`, turned: true });
    const again = `After this, turning into ${held.name} again is free.`;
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
export const landingKeys = (frames, me) => (me?.hp ?? 1) > 0
  && (me?.frame === FLIP_LANDING || ROWING.map((n) => frames?.[n]?.next).includes(me?.frame)
    || (me?.frame === 212 && (landsIn(me) ?? Infinity) <= 3));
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
  const unhit = (n) => frames[n] && !frames[n].bdy?.length;
  const flipEntry = [186, 187, 188].includes(me?.frame) ? 108 : 100;
  const flip = flipChainTicks(frames, flipEntry);
  const flipInvuln = flip.bodyless > 0 && flip.bodyless === flip.ticks
    ? `, where nothing can hit you for ${flip.bodyless} ticks,`
    : ROWING.every(unhit) ? ', where nothing can hit you,' : '';
  const lying = Object.keys(frames).filter((n) => frames[n].name === 'lying');
  const down = Math.max(0, ...lying.map((n) => ticksToEnd(frames, Number(n))).filter(Number.isFinite));
  return {
    flip_up: `Flip upright in the air${flipInvuln} and land.`,
    stay_down: `Fall and lie on the floor${lying.length && lying.every(unhit) ? ', where nothing can hit you' : ''}${down ? `, then get up after ${down} ticks` : ''}.`,
  };
}

const GET_UP_SAFE = 15;

export function fallFacts(options, { frames, arena }) {
  if (!('flip_up' in options)) return options;
  const near = arena.threats?.[0];
  const room = near && Math.round(Math.max(0, near.x >= arena.me.x ? arena.me.x : (arena.stageWidth ?? Infinity) - arena.me.x));
  const most = near && room <= 60 ? Math.round(near.gap) + room : null;
  const inside = most != null && most <= 80 ? ', inside punching range' : '';
  const edge = most == null ? ''
    : `${room ? `The edge of the stage is ${room} behind you` : 'Your back is against the edge of the stage'}, so`;
  const crouchTicks = frames?.[FLIP_LANDING]?.bdy?.length ? crouchChainTicks(frames, FLIP_LANDING) : 0;
  const crouch = crouchTicks ? ` You land in a crouch that can be hit for ${crouchTicks} ticks.` : '';
  options.flip_up = `${options.flip_up}${crouch}${edge ? ` ${edge} you land no more than ${most} from the enemy${inside}.` : ''}`;
  if ('stay_down' in options) {
    if (arena.me?.thrown && !arena.me?.lifted && arena.me.landingLoss > 0) {
      options.stay_down += ` The throw charges ${arena.me.landingLoss} base HP when you land; flipping upright avoids that landing charge.`;
    }
    options.stay_down = `${options.stay_down} For ${GET_UP_SAFE} ticks after you get up, nothing can hit you.`;
  }
  return options;
}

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
    options.land_dash_away = `Dash away from the enemy as you land. The dash carries you ${dash}.`;
    options.land_dash_toward = `Dash toward the enemy as you land. The dash carries you ${dash}.`;
  }
  return options;
}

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

const family = (name) => String(name ?? '').replace(/_?\d+$/, '');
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
        exemptWeak: boxes.some((it) => it.kind === 10 || it.kind === 11),
      });
    }
    if (f.opoint?.length) {
      const falls = [];
      let speed = 0;
      let exemptWeak = false;
      for (const o of f.opoint) {
        if (Math.abs(o.dvx ?? 0) > speed && Math.abs(o.dvx ?? 0) < 500) speed = Math.abs(o.dvx);
        const of = framesFor(o.oid);
        for (let a = o.action ?? 0, k = 0; of?.[a] && k < 20; k++) {
          const cur = of[a];
          if (Math.abs(cur.dvx ?? 0) > speed && Math.abs(cur.dvx ?? 0) < 500) speed = Math.abs(cur.dvx);
          for (const it of cur.itr ?? []) {
            if (it.kind === 0 && (it.injury ?? 0) > 0) falls.push(it.fall ?? 20);
            if (it.kind === 10 || it.kind === 11) { falls.push(it.fall ?? 70); exemptWeak = true; }
          }
          const next = cur.next;
          if (typeof next !== 'number' || next <= 0 || next >= 999 || next === a) break;
          a = next;
        }
      }
      return falls.length
        ? { falls: [Math.max(...falls)], fall: Math.max(...falls), top: null, ball: true, hitTicks: elapsed, speed, exemptWeak }
        : null;
    }
    elapsed += (f.wait ?? 0) + 1;
    if (f.next === 999 || f.next <= 0) break;
    id = Math.abs(f.next);
  }
  if (!hits.length) return null;
  const strong = hits.filter((h) => h.fall > 40);
  return {
    falls: hits.map((h) => h.fall),
    fall: Math.max(...hits.map((h) => h.fall)),
    top: Math.max(...(strong.length ? strong : hits).map((h) => h.top)),
    hitTicks: hits[0].at,
    strongHitTicks: (strong[0] ?? hits[0]).at,
    exemptWeak: hits.some((h) => h.exemptWeak),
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
    const startsIn = link.startsIn ?? win.startsIn, lasts = link.lasts ?? win.lasts;
    const hold = here?.state === 9;
    const target = frames[to];
    if (!target || skip.has(key)) continue;
    const fighter = profile?.name ?? null;
    const targetName = fighter ? renameLink(fighter, target.name, to, key) : target.name;
    const hereName = fighter ? renameLink(fighter, here?.name, link.frame ?? win.frame) : here?.name;
    const name = `then_${linkName(frames, link, win.all ?? win.links, fighter)}`;
    if (name in options) continue;
    const strike = roundStrike(frames, to, centery);
    if (strike && enemy && !hold) {
      const targetDown = enemyWindow ? enemyWindow.lying : enemy.doing === 'knocked_down';
      const enemyFalling = enemyWindow ? enemyWindow.falling : enemy.doing === 'falling';
      const enemyLandTicks = enemyWindow ? enemyWindow.landsIn : enemy.landsIn;
      const hittableIn = enemyWindow ? enemyWindow.hittableIn : 0;
      const startAt = Math.max(answerTicks, startsIn);
      const flight = strike.ball && strike.speed > 0 && Number.isFinite(nearest)
        ? Math.ceil(Math.max(0, nearest - BODY_HALF) / strike.speed) : 0;
      const arr = startAt + (strike.hitTicks ?? 0) + flight;
      const strongArr = startAt + (strike.strongHitTicks ?? strike.hitTicks ?? 0) + flight;
      const bar = hitBarFor({
        targetDown, enemyFalling, enemyLandTicks, hittableIn,
        arrivalTicks: arr, strongArrivalTicks: strongArr,
        falls: strike.falls, exemptWeak: strike.exemptWeak,
      });
      if (bar) {
        withheld?.push({ option: name, rule: bar[0], because: bar[1] });
        continue;
      }
    }
    const again = family(targetName) === family(hereName);
    const move = profile?.moves?.find((m) => m.entry === to);
    const what = again ? `Another round of ${plainMove(family(hereName))}` : `Go on into ${plainMove(targetName)}`;
    const when = hold ? 'while you hold the enemy'
      : startsIn > 0 ? `as its follow-up frames come up, in ${startsIn} ticks for ${lasts}`
        : `while its follow-up frames are up, ${lasts} more tick${lasts === 1 ? '' : 's'}`;
    const cost = target.mp > 0 ? `MP cost ${target.mp % 1000}.` : target.mp < 0 ? `MP cost ${-target.mp % 1000}, taken as it plays.` : '';
    const loops = runsIntoPaid(frames, to);
    const loopsName = loops ? (fighter ? renameMove(fighter, loops.name) : loops.name) : null;
    const fallInfo = enemy && (enemy.doing === 'falling' || enemy.doing === 'in_the_air') ? strike : null;
    const above = fallInfo && fallInfo.top != null && enemy.height != null && enemy.height > fallInfo.top
      ? `The enemy is ${Math.round(enemy.height)} up, above the ${Math.round(fallInfo.top)} this round's strike reaches.` : '';
    options[name] = [`${what}, ${when}.`, move?.damage ? `Damage is ${move.totalDamage ?? move.damage}.` : '', cost,
      loopsName ? `It then runs on by itself into ${plainMove(family(loopsName))}'s first round again, at no MP.` : '',
      fallInfo ? fallingFact(fallInfo.falls, enemy.doing, enemy.landsIn) : '', above].filter(Boolean).join(' ');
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
