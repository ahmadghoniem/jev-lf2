
import { F, readFighter, holderOf, MP_CAP } from './fields.mjs';
import { framesFor, BUSY_STATES, weapons, index, profileById } from '../lf2data/tables.mjs';
import { renameMove } from '../lf2data/move-names.mjs';
import { ticksToHit, nextSpawn, ticksToEnd, BODY_HALF, carriedTicks, swingReach } from '../lf2data/frames.mjs';
import { plainName, rowingOf, landsIn, holdGripProgress } from './options.mjs';
import { enemyMoves, enemyMoveNow, ballNow, ballSpent, ticksToMeet } from './enemykit.mjs';
import { BOT, LINE_Z } from './bot.mjs';
import { objectMoveName, resolveMoveName, logObjectId, firedByMove } from '../executor/hitlog.mjs';

const ITEM_TYPES = new Set([1, 2, 4, 6]);
const PICK_STATES = new Set([1004, 2004]);
const ENERGY_TYPE = 3;

export const Z_TOLERANCE = 12;
export const Y_TOLERANCE = 30;


const FLIGHT_SLACK = 6;
const FLIGHT_STICKY = 10;
const PROJECTILE_RANGE = 200;
const FAR_DANGER_ETA = 20;
const RESPAWN_JUMP = 120;
const STILL_READS = 4;
const MIN_ENERGY_SPEED = 2;
export const ENERGY_SLACK = 1;

export function createItemMotion({ slack = FLIGHT_SLACK, stickyTicks = FLIGHT_STICKY } = {}) {
  const prev = new Map();
  const prev2 = new Map();
  const sticky = new Map();
  const prevOffset = new Map();
  const speeds = new Map();
  const zSpeeds = new Map();
  const stillFor = new Map();
  const gone = new Set();
  return (item, fighters = []) => {
    const now = { x: Math.round(item.x), z: Math.round(item.z), range: item.range };
    const meX = item.x - (item.dx ?? item.x);
    const meZ = item.z - (item.dz ?? item.z);
    const from = (p) => (p ? Math.hypot(p.x - meX, p.z - meZ) : undefined);
    let was = prev.get(item.slot);
    const left = sticky.get(item.slot) ?? 0;
    const jump = was ? Math.hypot(now.x - was.x, now.z - was.z) : 0;
    const launched = !!was && (jump > RESPAWN_JUMP || (left === 0 && jump > slack));
    if (launched) { was = undefined; prevOffset.delete(item.slot); speeds.delete(item.slot); zSpeeds.delete(item.slot); gone.delete(item.slot); }
    const was2 = launched ? undefined : prev2.get(item.slot);
    prev2.set(item.slot, was ?? now);
    prev.set(item.slot, now);

    const near = fighters.length
      ? fighters.reduce((best, f) => {
          const d = Math.hypot(f.x - item.x, f.z - item.z);
          return !best || d < best.d
            ? { d, dx: Math.round(item.x - f.x), dz: Math.round(item.z - f.z) } : best;
        }, null)
      : null;
    const wasOffset = prevOffset.get(item.slot);
    prevOffset.set(item.slot, near);
    const carried = item.holder !== undefined ? item.holder !== null
      : !!near && near.d < 60 && !!wasOffset
        && Math.abs(wasOffset.dx - near.dx) <= 8 && Math.abs(wasOffset.dz - near.dz) <= 8;

    if (launched) {
      sticky.set(item.slot, stickyTicks);
      return { inFlight: !carried, closing: false, speed: 0, pace: 0, vz: 0, carried };
    }
    if (!was) return { inFlight: left > 0, closing: false, speed: 0, pace: 0, vz: 0, carried };
    const fresh = jump > slack;
    sticky.set(item.slot, fresh ? stickyTicks : Math.max(0, left - 1));
    const wasRange = from(was);
    const ownRange = from(now);
    const vx = now.x - was.x;
    const away = Math.sign(vx) === Math.sign(now.x - meX);
    if (Math.abs(vx) > slack) { if (away) gone.add(item.slot); else gone.delete(item.slot); }
    const passed = gone.has(item.slot);
    const recent = [...(speeds.get(item.slot) ?? []), wasRange - ownRange].slice(-3);
    speeds.set(item.slot, recent);
    const zs = [...(zSpeeds.get(item.slot) ?? []), now.z - was.z].slice(-3);
    zSpeeds.set(item.slot, zs);
    const lastMove = recent.slice(0, -1).reverse().find((v) => v !== 0) ?? 0;
    const still = jump === 0 ? (stillFor.get(item.slot) ?? 0) + 1 : 0;
    stillFor.set(item.slot, still);
    const was2Range = from(was2);
    return { inFlight: (fresh || sticky.get(item.slot) > 0) && !carried,
             closing: still < STILL_READS && (ownRange < wasRange
               || (ownRange === wasRange && lastMove > 0)
               || (was2Range != null && ownRange <= was2Range && lastMove > 0)),
             speed: was.range - now.range,
             pace: Math.max(...recent),
             vz: zs.reduce((s, v) => s + v, 0) / zs.length,
             passed,
             carried };
  };
}

export function createHeldTracker({ move = 16, sway = 10 } = {}) {
  const anchor = new Map();
  const verdict = new Map();
  return (me, item) => {
    const mx = Math.round(me.x);
    const mz = Math.round(me.z);
    const dx = Math.round(item.x - me.x);
    const dz = Math.round(item.z - me.z);
    const was = anchor.get(item.slot);
    if (!was) { anchor.set(item.slot, { dx, dz, mx, mz }); return false; }
    const moved = Math.abs(was.mx - mx) > move || Math.abs(was.mz - mz) > move;
    if (!moved) return verdict.get(item.slot) ?? false;
    const stable = Math.abs(was.dx - dx) <= sway && Math.abs(was.dz - dz) <= sway;
    anchor.set(item.slot, { dx, dz, mx, mz });
    verdict.set(item.slot, stable);
    return stable;
  };
}

export function createLiveness({ staleMs = 1000 } = {}) {
  const seen = new Map();
  return (f) => {
    const sig = `${f.frame}:${f.waiting}:${Math.round(f.x)}:${Math.round(f.y)}:${Math.round(f.z)}:${f.hp}`;
    const prev = seen.get(f.slot);
    const now = Date.now();
    if (!prev || prev.sig !== sig) {
      seen.set(f.slot, { sig, at: now });
      return true;
    }
    return now - prev.at < staleMs;
  };
}

const VIEW_HALF = 397;

// A ball that has already burst (no hit box in any frame ahead) still flies on for a few ticks: it is no threat.
export const airborne = (arena) => [...(arena.items ?? []), ...(arena.energy ?? []).filter((e) => !ballSpent(e))];

export function arenaForLog(arena, snapshot, live = []) {
  const logged = JSON.parse(JSON.stringify(arena));
  const bySlot = new Map([...(snapshot?.items ?? []), ...(snapshot?.energy ?? [])].map((o) => [o.slot, o]));
  const raw = new Map(live.map((e) => [e.slot, e]));
  for (const o of [...(logged.energy ?? []), ...(logged.ownEnergy ?? []), ...(logged.walls ?? []), ...(logged.items ?? [])]) {
    const log = bySlot.get(o.slot);
    o.alive = log?.alive ?? ((o.hp ?? 1) > 0 && raw.get(o.slot)?.logActive !== false);
    if (log?.name) o.logName = log.name;
  }
  return logged;
}

export function logItemPhysics({ id, frame, y, vx, vy, vz, holder }) {
  const fr = framesFor(id)?.[frame];
  const thrown = fr?.state === 1002 || fr?.name === 'throwing' || fr?.name === 'super_arrow';
  const launched = thrown || (fr?.state === 2000 && (vx !== 0 || vz !== 0));
  const state = holder != null ? 'held' : y >= 0 && vy !== 0 ? 'bouncing'
    : y >= 0 ? 'lying' : launched ? 'flying' : 'falling';
  return { state, onGround: state === 'lying', inFlight: ['falling', 'flying', 'bouncing'].includes(state) };
}

export function createLogObservation() {
  let sequence = 0;
  let previous = new Map();
  const known = new Map();
  const bySlot = new Map();
  const fromEngine = (e) => e.objectTelemetry ?? null;
  const objectOf = (slot, id) => {
    const current = bySlot.get(slot);
    if (current?.id === id) return current;
    const prev = previous.get(slot);
    return prev?.id === id ? prev : null;
  };
  const observe = (arena, live = [], tick, castTracker = null) => {
    const raw = new Map(live.map((e) => [e.slot, e]));
    const game = live.observation ?? {};
    const me = arena.me;
    const half = VIEW_HALF;
    const center = Math.min(Math.max(me.x, half), Number.isFinite(arena.stageWidth) ? Math.max(half, arena.stageWidth - half) : Infinity);
    const camera = { ...(game.camera ?? { left: center - half, right: center + half }), measured: !!game.camera };
    camera.x = (camera.right + camera.left) / 2;
    const fighter = (f) => {
      const e = raw.get(f.slot);
      const victim = raw.get(e?.[F.caughtSlot]);
      const catcher = raw.get(e?.[F.catcherSlot]);
      const grip = victim?.type === 0 && victim[F.catcherSlot] === f.slot
        && framesFor(f.id)?.[f.frame]?.cpoint?.some((p) => p.kind === 1)
        && framesFor(victim.id)?.[victim[F.frame]]?.cpoint?.some((p) => p.kind === 2);
      const caught = catcher?.type === 0 && catcher[F.caughtSlot] === f.slot
        && framesFor(f.id)?.[f.frame]?.cpoint?.some((p) => p.kind === 2)
        && framesFor(catcher.id)?.[catcher[F.frame]]?.cpoint?.some((p) => p.kind === 1);
      const held = [arena.held, ...(arena.items ?? [])].find((i) => i?.holder === f.slot);
      const pose = f.doing ?? doing(f);
      return { ...f, doing: pose === 'holding_enemy' && !grip && e ? 'catch_attempt' : pose,
        holding: grip ? victim.name : held ? objectMoveName(held) : null, caughtSlot: grip ? victim.slot : null,
        caughtId: grip ? victim.id : null, caughtBy: caught ? catcher.slot : null,
        gripTimer: grip ? e[F.holdTimer] ?? null : null, rawHoldTimer: grip ? f.holdTimer ?? null : null,
        holdTimer: grip ? e[F.holdTimer] ?? null : null,
        activeMove: resolveMoveName({ id: f.id, frame: f.frame }), onScreen: f.x >= camera.left && f.x <= camera.right,
        clipped: f.x - BODY_HALF < camera.left || f.x + BODY_HALF > camera.right };
    };
    const current = new Map();
    const makeObject = (i, isEnergy) => {
      const e = raw.get(i.slot), engine = e && fromEngine(e);
      const before = previous.get(i.slot);
      const rawOwner = engine ? engine.owner : e?.[F.owner] ?? i.owner ?? null;
      const owner = Number.isInteger(rawOwner) && rawOwner >= 0 && rawOwner !== 99 ? rawOwner : null;
      const same = before && before.id === i.id;
      const continuations = !engine && !same ? [...previous.values()].filter((p) => p.frame === 31 || p.frame === 30)
        .filter((p) => p.id === i.id && p.currentOwner === owner && Math.hypot(p.x - i.x, p.z - i.z) <= 80 && !raw.has(p.slot)) : [];
      const objectId = engine ? logObjectId(engine.objectId) : same ? before.objectId : continuations.length === 1 ? continuations[0].objectId : `observed:${++sequence}`;
      const old = known.get(objectId);
      const origin = engine ? engine.originalOwner : old?.originalOwner ?? null;
      const casterId = engine ? engine.casterId ?? null : old?.casterId ?? (isEnergy ? raw.get(owner)?.id ?? null : null);
      const casterFrame = engine?.casterFrame ?? old?.casterFrame ?? null;
      const fr = framesFor(i.id)?.[i.frame];
      const move = i.name === 'broken_weapon' ? i.name : objectMoveName({ id: i.id, frame: i.frame, casterId, casterFrame });
      const velocities = [e?.[F.vx] ?? i.vx, e?.[F.vy] ?? i.vy, e?.[F.vz] ?? i.vz];
      const moving = velocities.some(Number.isFinite) ? velocities.some((v) => Number.isFinite(v) && v !== 0) : i.inFlight;
      const physics = isEnergy ? { state: moving ? 'flying' : 'stationary', onGround: i.y === 0 }
        : logItemPhysics({ ...i, vx: velocities[0], vy: velocities[1] ?? 0, vz: velocities[2] });
      const persistent = fr?.itr?.some((b) => [8, 9, 14].includes(b.kind)) || fr?.name === 'ground_fire';
      const activeTicks = persistent ? (fr?.name === 'ground_fire' ? fireTicksLeft(i) : drainTicksLeft(i, fr) ?? columnTicksLeft(i)) : null;
      const cast = castTracker?.objectCast(engine);
      const spawnExecution = cast?.exec ?? null;
      const alive = e?.logActive !== false && (!isEnergy || (i.hp ?? 1) > 0);
      const record = { ...i, objectId, generationId: engine ? logObjectId(engine.generationId ?? engine.objectId) : objectId, originObserved: engine?.originObserved ?? false,
        spawnTick: engine?.spawnTick ?? null, firstObservedTick: old?.firstObservedTick ?? tick,
        originalOwner: origin, owner, currentOwner: owner, engineOwner: engine ? engine.engineOwner : owner,
        deflectedBy: engine?.deflectedBy ?? null, reflectedFrom: engine?.reflectedFrom ?? (origin !== owner ? origin : null),
        heldBy: i.holder ?? null, lastHitBy: engine?.lastHitBy ?? null,
        deflectorId: engine?.deflectorId ?? null, deflectorFrame: engine?.deflectorFrame ?? null,
        deflectorOwner: engine?.deflectorOwner ?? null, deflectorObjectId: logObjectId(engine?.deflectorObjectId),
        casterId, casterSlot: engine?.casterSlot ?? null, casterFrame, spawnExecution, castStartTick: cast?.tick ?? null, spawnExecutionInferred: spawnExecution != null, alive,
        parentObjectId: logObjectId(engine?.parentObjectId),
        dataName: i.name, name: move, move, kind: move, firedBy: firedByMove({ casterId, casterFrame }), ...physics,
        vx: e?.[F.vx] ?? i.vx ?? null, vy: e?.[F.vy] ?? i.vy ?? null, vz: e?.[F.vz] ?? i.vz ?? null,
        weaponHp: e?.[F.weaponHp] ?? i.weaponHp ?? null, effect: [...new Set((fr?.itr ?? []).map((b) => b.effect))].filter((v) => v != null),
        activeTicks, onScreen: i.x >= camera.left && i.x <= camera.right };
      known.set(objectId, record);
      current.set(i.slot, record);
      return record;
    };
    bySlot.clear();
    const result = { camera, observation: game, me: fighter(me),
      threats: (arena.threats ?? []).map(fighter), allies: (arena.allies ?? []).map(fighter),
      fighters: live.filter((e) => e.type === 0 && e.logActive !== false).map((e) => fighter(readFighter(e))),
      items: [...(arena.items ?? []), ...(arena.held ? [arena.held] : []), ...live.filter((e) => e.name === 'broken_weapon' && e.logActive !== false && /\d$/.test(framesFor(e.id)?.[e[F.frame]]?.name ?? '')).map((e) => ({
        slot: e.slot, id: e.id, type: e.type, name: e.name, frame: e[F.frame], hp: e[F.hp], x: e.x, y: e.y, z: e.z, dx: e.x - me.x, dy: e.y - me.y, dz: e.z - me.z, group: e.group, holder: null,
      }))].filter((i) => raw.get(i.slot)?.logActive !== false).map((i) => makeObject(i, false)),
      energy: [...(arena.energy ?? []), ...(arena.ownEnergy ?? [])].filter((i) => raw.get(i.slot)?.logActive !== false).map((i) => makeObject(i, true)) };
    for (const [slot, obj] of current) bySlot.set(slot, obj);
    const lookup = (slot, id) => objectOf(slot, id);
    return { ...result, objectOf: lookup, finish: () => { previous = current; } };
  };
  return observe;
}

export function readArena(entities, { slot, name, isLive, heldTracker, motionTracker, energyTracker,
                                      ownEnergyTracker, stageWidth = Infinity, stageDepth = null } = {}) {
  if (!entities || (entities.screen != null && entities.screen !== 0)) return null;
  const fighters = entities.filter((e) => e.type === 0).map(readFighter);
  const rawFighters = new Map(entities.filter((e) => e.type === 0).map((e) => [e.slot, e]));
  const itemHolder = (e) => {
    const holder = holderOf(e);
    return holder != null && rawFighters.get(holder)?.[F.heldSlot] !== e.slot ? null : holder;
  };
  for (const fighter of fighters) {
    const item = entities.find((e) => ITEM_TYPES.has(e.type) && itemHolder(e) === fighter.slot);
    if (item) fighter.weaponId = item.id;
  }
  const me = (slot !== undefined && fighters.find((f) => f.slot === slot))
    || fighters.find((f) => f.human)
    || (name && fighters.find((f) => f.name?.toLowerCase() === name.toLowerCase()));
  if (!me) return null;

  const others = fighters.filter((f) => f !== me && f.alive && (!isLive || isLive(f)));
  // The game's own camera, and off it only when the whole body is outside (F59, F62: the old guess from our own place was
  // wrong in a quarter of its "off" cases). Without a camera reading nobody is called off.
  const camera = entities.observation?.camera;
  const geo = (e) => {
    const dx = e.x - me.x;
    const dz = e.z - me.z;
    const dy = e.y - me.y;
    return { ...e, dx, dz, dy, gap: Math.abs(dx), zGap: Math.abs(dz), yGap: Math.abs(dy),
             range: Math.hypot(dx, dz),
             side: dx >= 0 ? 'right' : 'left',
             infront: (dx >= 0) === (me.facing === 'right'),
             aligned: Math.abs(dz) <= LINE_Z,
             onScreen: !camera || (e.x + BODY_HALF >= camera.left && e.x - BODY_HALF <= camera.right) };
  };

  const threats = others.filter((f) => f.team !== me.team).map(geo)
    .sort((a, b) => a.range - b.range);
  for (const t of threats) {
    t.doing = doing(t);
    t.vulnerable = VULNERABLE.has(t.doing);
    t.helpless = HELPLESS.has(t.doing);
  }
  const allies = others.filter((f) => f.team === me.team).map(geo);

  const liveEnergyVz = (e) => {
    if (!Number.isFinite(e[F.vz])) return null;
    const j = framesFor(e.id)?.[e[F.frame]]?.transitions?.j ?? 0;
    return e[F.vz] + (j > 0 ? j - 50 : 0);
  };
  const items = entities.filter((e) => ITEM_TYPES.has(e.type) && e.name !== 'broken_weapon')
    .map((e) => geo({ slot: e.slot, name: e.name, id: e.id, type: e.type, x: e.x, y: e.y, z: e.z, frame: e[F.frame],
                      ...(e[F.facing] != null ? { facing: e[F.facing] === 0 ? 'right' : 'left' } : {}),
                      hp: e[F.hp],
                      ...(Number.isFinite(e[F.weaponHp]) && { weaponHp: e[F.weaponHp] }),
                      ...(Number.isFinite(e[F.vx]) ? { vx: e[F.vx] } : {}),
                      ...(Number.isFinite(e[F.vz]) ? { _liveVz: e[F.vz] } : {}),
                      group: e.group, holder: itemHolder(e),
                      hurts: itemHurts({ id: e.id, frame: e[F.frame] }),
                      pickable: PICK_STATES.has(framesFor(e.id)?.[e[F.frame]]?.state) }))
    .map((i) => {
      const { _liveVz, ...rest } = i;
      const m = motionTracker ? motionTracker(rest, [me, ...others]) : { inFlight: false, closing: false, carried: false };
      return { ...rest, ...m, ...(_liveVz != null ? { vz: _liveVz } : {}) };
    })
    .map((i) => (i.hurts && !i.carried ? { ...i, inFlight: true } : i))
    .map((i) => ({ ...i, hostile: i.inFlight && !i.carried && i.closing && !i.passed && i.group !== me.team
      && i.hurts }));

  const held = items.find((i) => i.holder != null && i.holder === me.slot) ?? null;
  const ground = items.filter((i) => i !== held)
    .map((i) => ({ ...i, contested: others.some((o) => Math.hypot(o.x - i.x, o.z - i.z) < i.range) }))
    .sort((a, b) => a.range - b.range);

  // The game keeps a finished ball in its list and only clears its exists flag (findings.md F32).
  const energy = entities.filter((e) => e.type === ENERGY_TYPE && e.group !== me.team && e.logActive !== false)
    .map((e) => {
      const lvz = liveEnergyVz(e);
      return geo({ slot: e.slot, name: e.name, id: e.id, type: e.type, x: e.x, y: e.y, z: e.z, frame: e[F.frame],
                   ...(Number.isFinite(e[F.waiting]) ? { waiting: e[F.waiting] } : {}),
                   ...(e[F.facing] != null ? { facing: e[F.facing] === 0 ? 'right' : 'left' } : {}),
                   hp: e[F.hp], group: e.group,
                   ...(Number.isFinite(e[F.vx]) ? { vx: e[F.vx] } : {}),
                   ...(lvz != null ? { _liveVz: lvz } : {}) });
    })
    .map((i) => {
      const { _liveVz, ...rest } = i;
      const m = (energyTracker ?? motionTracker)
        ? (energyTracker ?? motionTracker)(rest, [])
        : { inFlight: false, closing: false, carried: false };
      return { ...rest, energy: true, ...m, ...(_liveVz != null ? { vz: _liveVz } : {}) };
    })
    .map((i) => ({ ...i, hostile: i.inFlight && i.closing && !i.passed && (i.pace ?? 0) >= MIN_ENERGY_SPEED }))
    .sort((a, b) => a.range - b.range);
  const ownEnergy = entities.filter((e) => e.type === ENERGY_TYPE && e.group === me.team && e.logActive !== false)
    .map((e) => {
      const lvz = liveEnergyVz(e);
      return geo({ slot: e.slot, name: e.name, id: e.id, type: e.type, x: e.x, y: e.y, z: e.z, frame: e[F.frame],
                   ...(Number.isFinite(e[F.waiting]) ? { waiting: e[F.waiting] } : {}),
                   ...(e[F.facing] != null ? { facing: e[F.facing] === 0 ? 'right' : 'left' } : {}),
                   hp: e[F.hp], group: e.group,
                   ...(Number.isFinite(e[F.vx]) ? { vx: e[F.vx] } : {}),
                   ...(lvz != null ? { _liveVz: lvz } : {}) });
    })
    .map((i) => {
      const { _liveVz, ...rest } = i;
      const m = ownEnergyTracker
        ? ownEnergyTracker(rest, [])
        : { inFlight: false, closing: false, carried: false };
      return { ...rest, energy: true, hostile: false, ...m, ...(_liveVz != null ? { vz: _liveVz } : {}) };
    })
    .sort((a, b) => a.range - b.range);

  const walls = entities.filter((e) => e.type !== 0).map((e) => {
    const itr = framesFor(e.id)?.[e[F.frame]]?.itr ?? [];
    const field = e.group !== me.team && itr.find((i) => i.kind === 9);
    const box = field || itr.find((i) => i.kind === 14);
    return box ? { ...geo({ slot: e.slot, name: e.name, id: e.id, x: e.x, y: e.y, z: e.z }),
                   frame: e[F.frame],
                   ...(Number.isFinite(e[F.waiting]) && { waiting: e[F.waiting] }),
                   ...(Number.isFinite(e[F.hp]) && { hp: e[F.hp] }),
                   ours: e.group === me.team,
                   half: box.w / 2, zHalf: box.zwidth ?? BOT.HIT_Z, breaks: !field && e.type === 3,
                   ...(field && { field: true, damage: field.injury, knocksDown: field.fall > 60 }) } : null;
  }).filter(Boolean);

  const flying = relevantFlying([...ground, ...energy], me);

  const foes = fighters.filter((f) => f !== me && f.team !== me.team);
  const foesDown = foes.length > 0 && foes.every((f) => f.hp <= 0);
  return { me, threats, allies, held, items: ground, energy, ownEnergy, walls, flying, stageWidth, stageDepth,
           nearest: threats[0]?.gap ?? Infinity, foesDown };
}

const LOCKED_STATES = {
  8: 'broken_guard',
  10: 'caught',
  13: 'frozen',
  17: 'drinking',
  18: 'burning',
};

function otherState(frames, n, from) {
  if (from != null && frames[from]?.next === n && !frames[from]?.name?.startsWith('picking') && frames[n]?.state !== 15) return 'recovering';
  const name = frames[n]?.name;
  if (!name) return 'casting';
  if (name === 'crouch' || name === 'crouch2') return 'landing';
  if (name === 'dash_attack') return 'recovering';
  if (name === 'stop_running' || name === 'heavy_stop_run') return 'skidding';
  if (name.startsWith('picking')) return 'picking_up';
  if (name.endsWith('_thw')) return 'throwing';
  return 'casting';
}

const HELPLESS = new Set([...Object.values(LOCKED_STATES).filter((s) => s !== 'burning'), 'throwing', 'casting']);

const VULNERABLE = new Set([...HELPLESS, 'recovering']);

export function painWindow(t) {
  const frames = t && framesFor(t.id);
  if (frames?.[t.frame]?.state !== 16) return null;
  const left = ticksToEnd(frames, t.frame, t.waiting ?? 0);
  const whole = ticksToEnd(frames, 226, 0);
  return Number.isFinite(left) && Number.isFinite(whole) ? { left, gone: Math.max(0, whole - left) } : null;
}

export function createDepthTrend(reads = 3) {
  const seen = new Map();
  const trend = (gaps) => (gaps.length > 1 ? (gaps[0] - gaps.at(-1)) / (gaps.length - 1) : 0);
  return (arena) => {
    for (const t of arena?.threats ?? []) {
      const s = seen.get(t.slot) ?? { z: [], x: [], own: [], ownZ: [] };
      s.z.push(t.zGap);
      s.x.push(t.gap);
      s.own.push(t.x);
      s.ownZ.push(t.z);
      if (s.z.length > reads + 1) { s.z.shift(); s.x.shift(); s.own.shift(); s.ownZ.shift(); }
      seen.set(t.slot, s);
      t.zClosing = trend(s.z);
      t.xClosing = trend(s.x);
      const toUs = Math.sign((arena.me?.x ?? t.x) - t.x);
      t.xComing = s.own.length > 1 ? -trend(s.own) * toUs : 0;
      t.zSpeed = s.ownZ.length > 1 ? -trend(s.ownZ) : 0;
    }
  };
}

export const unhittable = (t) => !!t && t.doing === 'knocked_down';


const BUSY_WORD = { 11: 'staggered', 12: 'falling', 14: 'knocked_down', 16: 'dizzy' };
const CAST_STATES = new Set([500, 501, 1700, 9995, 9996]);

const curFrame = new Map(), prevFrame = new Map();
export function resetFrameMemory() { curFrame.clear(); prevFrame.clear(); }

export function doing(f, held = null) {
  const frames = framesFor(f.id);
  const frame = frames?.[f.frame];
  if (!frame) return 'unknown';
  const key = f.slot ?? f.id;
  if (curFrame.get(key) !== f.frame) { prevFrame.set(key, curFrame.get(key)); curFrame.set(key, f.frame); }
  if (BUSY_STATES.has(frame.state)) return BUSY_WORD[frame.state];
  if (frame.state === 7) return 'blocking';
  if (frame.state === 9 && frame.name === 'catching') return 'holding_enemy';
  if (frame.state === 9 && frame.name === 'throw_lying_man') return 'throwing';
  if (LOCKED_STATES[frame.state]) return LOCKED_STATES[frame.state];
  if (frame.name === 'ice') return 'frozen';
  if (frame.state === 6) return rowingOf(frames).includes(f.frame) ? 'flipping' : 'rolling';
  if (CAST_STATES.has(frame.state)) return 'casting';
  const hit = ticksToHit(frames, f.frame, f.waiting, 12, f.weaponId ?? held?.id);
  if (hit === 0) return 'attacking';
  if (hit !== null) return 'winding_up_attack';
  if (nextSpawn(frames, f.frame, f.waiting) !== null) return 'shooting';
  if (frame.state === 3 || frame.state === 301) return chainsOn(frames, f.frame) ?? 'recovering';
  // Only the `catching` frames above are a neck hold. The other state-9 frames are moves out of one or their tail
  // (LouisEX's air push, Louis's throw, Rudolf's transform): read as a hold, they gave the hold menu with nobody held.
  // A running grab that has not caught anyone yet (Louis's 275-278, itr kind 3) is an attack.
  if (frame.state === 9) {
    if (frame.cpoint?.some((c) => c.kind === 1)) return 'throwing';
    for (let id = f.frame, hop = 0; frames[id]?.state === 9 && hop < 12; id = frames[id].next, hop++) {
      if (frames[id].itr?.some((i) => i.kind === 3)) return id === f.frame ? 'attacking' : 'winding_up_attack';
    }
    return chainsOn(frames, f.frame) ?? 'recovering';
  }
  if (frame.state === 15 || frame.state === 400 || frame.state === 401) return otherState(frames, f.frame, prevFrame.get(key));
  if (frame.state === 2) return 'running';
  if (frame.state === 5) return 'dashing';
  if (frame.state === 1) return 'walking';
  if (frame.state === 4) return 'in_the_air';
  return 'neutral';
}

function chainsOn(frames, frameId) {
  let id = frameId;
  for (let hop = 0; hop < 12; hop++) {
    const frame = frames[id];
    if (!frame) return null;
    for (const to of Object.values(frame.transitions ?? {})) {
      if (typeof to !== 'number' || to === 0 || Math.abs(to) === 999) continue;
      if (nextSpawn(frames, Math.abs(to), 0) !== null) return 'shooting';
    }
    const next = frame.next;
    if (typeof next !== 'number' || next <= 0 || next === 999 || next === id) return null;
    id = next;
  }
  return null;
}

const lineOf = (e, within = LINE_Z) => (Math.abs(e.dz ?? 0) <= within ? 'on your line' : e.dz > 0 ? 'below you' : 'above you');
const lineGap = (e) => Math.round(Math.abs(e.dz ?? 0));

const health = (f) => `${Math.max(0, f.hp)} of ${f.hpMax || 500}`;

const mana = (f) => `${Math.min(f.mp, MP_CAP)} of ${MP_CAP}`;

const told = (d) => (d === 'neutral' ? 'standing' : d);

const FIGHTER_NAME_BY_ID = new Map(index.filter((r) => r.type === 0 && r.character).map((r) => [r.id, r.character]));
const ITEM_NAME_BY_ID = new Map(index.filter((r) => ITEM_TYPES.has(r.type) && r.file).map((r) => [r.id, r.file]));
const fighterNameById = (id) => (id != null ? FIGHTER_NAME_BY_ID.get(id) ?? null : null);

// Heal-over-time counters verified in px.js:
// - John heal_self (f255 state 1700) & heal_other orb (itr kind 8): S3 = 1100, counts down 1099..1000 (+8 HP every %8===0 up to darkHp; @939851, @914705)
// - Jan's heal angel (hit_Fa 4): Gs = 100, counts down 99..0 (+8 HP every %8===0 up to darkHp; @700403, @940158)
// - Milk bottle drinking (state 17, weapon6 id 122): EAyD runs twice per tick (@928013 & @929206),
//   decrementing bottle qe by 2/tick (+4 HP / +2 darkHp every %5===0; @898233), so ceil(qe / 2) ticks remain.
function healingTicks(f, fDoing, items = [], held = null) {
  if (!f) return null;
  const s3 = Number.isFinite(f.heal) && Math.floor(f.heal / 1000) === 1 ? Math.round(f.heal % 1000) : 0;
  const gs = Number.isFinite(f.healTick) && f.healTick > 0 ? Math.round(f.healTick) : 0;
  let milk = 0;
  if (fDoing === 'drinking') {
    const b = held ?? items.find((i) => i.holder != null && i.holder === f.slot && (i.id === 122 || i.name === 'weapon6'));
    if (b && (b.id === 122 || b.name === 'weapon6') && Number.isFinite(b.hp) && b.hp > 0) {
      milk = Math.ceil(b.hp / 2);
    }
  }
  const left = Math.max(s3, gs, milk);
  return left > 0 ? left : null;
}

// Frozen frames across all fighters: f200 (state 15, wait 2 -> 201), f201 (state 13, wait 90 -> 202),
// f202 (state 15, wait 1 -> 182 falling, sets es=20 thaw blink @861652). Because f202 chains into the
// falling loop 182, ticksToEnd returns Infinity; walk until f202 (thaw) instead.
function frozenTicksLeft(f) {
  const frames = f && framesFor(f.id);
  const fr = frames?.[f.frame];
  if (!fr || (fr.state !== 13 && fr.name !== 'ice')) return null;
  if (f.frame === 202) return null;
  if (!Number.isFinite(f.waiting)) return null;
  let id = f.frame;
  let left = -f.waiting;
  for (let hop = 0; hop < 6 && frames[id]; hop++) {
    const cur = frames[id];
    left += (cur.wait ?? 0) + 1;
    if (cur.state === 13 || cur.next === 202) return Math.max(0, left);
    id = cur.next;
  }
  return null;
}

function finitePoseEnd(frames, frameId, waiting) {
  let id = frameId;
  let left = -waiting;
  for (let hop = 0; hop < 12; hop++) {
    const frame = frames?.[id];
    if (!frame) return null;
    left += (frame.wait ?? 0) + 1;
    const next = frame.next;
    // next 999 returns to neutral; next >= 1000 (e.g. Rudolf f257 next 1280 -> es=-180, frame 0) also ends the pose.
    if (next === 999 || next >= 1000) return Math.max(0, left);
    if (typeof next !== 'number' || next <= 0 || next === id) return null;
    id = next;
  }
  return null;
}

const OPEN_STATES = new Set(['staggered', 'dizzy', 'recovering', 'broken_guard', 'throwing', 'casting', 'drinking', 'frozen']);
function openTicks(t, items = []) {
  if (!t || !OPEN_STATES.has(t.doing)) return null;
  if (t.doing === 'frozen') return frozenTicksLeft(t);
  if (t.doing === 'drinking') {
    const b = items.find((i) => i.holder === t.slot && BOTTLES.has(i.name));
    const id = b?.id ?? t.weaponId ?? (b?.name === 'weapon6' ? 122 : b?.name === 'weapon8' ? 123 : null);
    if (id !== 122 && id !== 123) return null;
    const hp = Number.isFinite(b?.hp) ? b.hp : (weapons[id]?.weaponHp ?? 450);
    // EAyD runs twice per tick (@928013 & @929206): milk drains 2/tick, beer 4/tick (saved games 12-10 agree).
    return Math.max(1, id === 123 ? Math.ceil(hp / 4) : Math.ceil(hp / 2));
  }
  const pain = painWindow(t);
  if (pain) return pain.left;
  const frames = framesFor(t.id);
  if (!frames?.[t.frame]) return null;
  const left = ticksToEnd(frames, t.frame, t.waiting ?? 0);
  return Number.isFinite(left) ? left : null;
}
const POSE_TIMED_STATES = new Set([
  'blocking', 'broken_guard', 'staggered', 'dizzy', 'frozen',
  'recovering', 'casting', 'throwing', 'drinking',
  'rolling', 'landing', 'skidding', 'picking_up', 'knocked_down',
]);
function poseTicksLeft(me, myDoing, held = null) {
  if (!POSE_TIMED_STATES.has(myDoing)) return null;
  if (myDoing === 'frozen') return frozenTicksLeft(me);
  if (myDoing === 'drinking') {
    const id = held?.id ?? me.weaponId ?? (held?.name === 'weapon6' ? 122 : held?.name === 'weapon8' ? 123 : null);
    if ((id !== 122 && id !== 123) || !Number.isFinite(held?.hp)) return null;
    // EAyD runs twice per tick (@928013 & @929206): milk drains 2/tick, beer drains 4/tick.
    return Math.max(1, id === 123 ? Math.ceil(held.hp / 4) : Math.ceil(held.hp / 2));
  }
  const pain = painWindow(me);
  if (pain) return pain.left;
  const frames = framesFor(me.id);
  if (!frames?.[me.frame]) return null;
  const left = finitePoseEnd(frames, me.frame, me.waiting ?? 0);
  return Number.isFinite(left) ? left : null;
}
const BOTTLES = new Set(['weapon6', 'weapon8']);
function heldByThreat(t, items = []) {
  const item = items.find((i) => i.holder != null && i.holder === t.slot);
  if (item) {
    return {
      name: plainName(item.name),
      weaponHp: Number.isFinite(item.weaponHp) ? Math.max(0, Math.round(item.weaponHp)) : null,
    };
  }
  if (t.weaponId != null) {
    const raw = weapons[t.weaponId]?.name ?? ITEM_NAME_BY_ID.get(t.weaponId);
    if (raw) return { name: plainName(raw), weaponHp: null };
  }
  return null;
}
const HURT_METER = { 220: 20, 221: 20, 222: 40, 223: 40, 224: 40, 225: 40 };
export function fallMeter(t) {
  if (Number.isFinite(t.fall)) return t.fall;
  const pain = painWindow(t);
  if (pain) return Math.max(0, 60 - pain.gone);
  const set = HURT_METER[t.frame];
  return set != null ? Math.max(0, set - (t.waiting ?? 0)) : 0;
}
const GET_UP_BLINK = 15;
const THAW_BLINK = 20;
const GUARD_CAP = 30;
const FALL_CAP = 70;
const guardMeter = (f) => `${Math.max(0, Math.round(f.guard ?? 0))} of ${GUARD_CAP}`;
const fallMeterStr = (f) => `${Math.max(0, Math.round(fallMeter(f)))} of ${FALL_CAP}`;
const guardStateOf = (d) => (d === 'blocking' ? 'blocking' : d === 'broken_guard' ? 'broken' : 'none');

// Engine-grounded hittability window for an enemy fighter, derived from real frame boxes (bdy),
// state (14 lying, 12 falling), and blink invulnerability (es !== 0: 15 ticks on state 14 -> 219,
// 20 ticks on thaw frame 202, -180..0 on Rudolf invisibility; px.js ZLbB skips all attack itrs when es !== 0).
export function enemyHitWindow(t) {
  if (!t) return { lying: false, falling: false, rising: false, hittableIn: 0, landsIn: null, hasBdy: true };
  const frames = framesFor(t.id);
  const fr = frames?.[t.frame];
  if (!fr) {
    const lying = t.doing === 'knocked_down';
    const falling = t.doing === 'falling';
    const lands = falling && Number.isFinite(t.y) && Number.isFinite(t.vy)
      ? (t.y >= 0 && t.vy >= 0 ? 0 : landsIn(t)) : null;
    return { lying, falling, rising: false, hittableIn: 0, landsIn: lands, hasBdy: !lying };
  }
  const hasBdy = (fr.bdy?.length ?? 0) > 0;
  let blinkLeft = 0;
  if (Number.isFinite(t.blink)) {
    blinkLeft = Math.max(0, t.blink);
  } else if (t.frame === 219) {
    // Legacy saved arenas predate reading `blink` (`es`). On frame 219 (crouch2, wait 2)
    // rising from lying (230/231 -> 219), es starts at 15 and decrements each tick.
    blinkLeft = Math.max(1, GET_UP_BLINK - (t.waiting ?? 0));
  } else if (t.frame === 202) {
    blinkLeft = Math.max(1, THAW_BLINK - (t.waiting ?? 0));
  }

  let firstBdyAt = hasBdy ? 0 : null;
  let blinkAt = blinkLeft;
  let entersLying = fr.state === 14;
  if (!hasBdy && fr.state !== 12) {
    let id = t.frame;
    let elapsed = -(t.waiting ?? 0);
    let sawLying = fr.state === 14;
    const seen = new Set();
    for (let hop = 0; hop < 30 && frames[id] && !seen.has(id); hop++) {
      seen.add(id);
      const cur = frames[id];
      if (cur.state === 14) { sawLying = true; entersLying = true; }
      elapsed += (cur.wait ?? 0) + 1;
      const next = cur.next;
      if (typeof next !== 'number' || next <= 0 || next >= 999) {
        if (firstBdyAt == null) firstBdyAt = Math.max(0, elapsed);
        if (sawLying) blinkAt = Math.max(blinkAt, Math.max(0, elapsed) + GET_UP_BLINK);
        break;
      }
      const nfr = frames[next];
      if (!nfr) break;
      if (sawLying && nfr.state !== 14 && nfr.state !== 13) {
        blinkAt = Math.max(blinkAt, Math.max(0, elapsed) + GET_UP_BLINK);
        sawLying = false;
      }
      if (next === 202) blinkAt = Math.max(blinkAt, Math.max(0, elapsed) + THAW_BLINK);
      if (firstBdyAt == null && (nfr.bdy?.length ?? 0) > 0) firstBdyAt = Math.max(0, elapsed);
      id = next;
    }
  }
  const hittableIn = Math.max(firstBdyAt ?? 0, blinkAt);
  const lying = fr.state === 14;
  const falling = fr.state === 12;
  const rising = !lying && !falling && hittableIn > 0;
  const lands = falling && Number.isFinite(t.y) && Number.isFinite(t.vy)
    ? (t.y >= 0 && t.vy >= 0 ? 0 : landsIn(t)) : null;
  return { lying, falling, rising, hittableIn, landsIn: lands, hasBdy };
}

function hittableInTicks(t) {
  const win = enemyHitWindow(t);
  return win.hittableIn > 0 ? win.hittableIn : null;
}

const spawnSpeedCache = new Map();
function spawnSpeedOf(projId, casterId) {
  const key = `${casterId ?? ''}:${projId}`;
  if (spawnSpeedCache.has(key)) return spawnSpeedCache.get(key);
  let speed = 0;
  if (casterId != null) {
    const cf = framesFor(casterId);
    for (const f of Object.values(cf ?? {})) {
      for (const op of f.opoint ?? []) {
        if (op.oid === projId && Math.abs(op.dvx ?? 0) > speed && Math.abs(op.dvx ?? 0) < 500) {
          speed = Math.abs(op.dvx);
        }
      }
    }
  }
  if (!speed) {
    const pf = framesFor(projId);
    for (const f of Object.values(pf ?? {})) {
      if (Math.abs(f.dvx ?? 0) > speed && Math.abs(f.dvx ?? 0) < 500) speed = Math.abs(f.dvx);
    }
  }
  spawnSpeedCache.set(key, speed);
  return speed;
}

const liveEnergyCache = new Map();
function isLiveOwnEnergy(i) {
  if (ballSpent(i)) return false;
  const frames = framesFor(i.id);
  const fr = frames?.[i.frame];
  if (!fr) return !!i.inFlight;
  if (fr.name === 'ground_fire' || (fr.itr ?? []).some((b) => b.kind === 9)) return false;
  const key = `${i.id}:${i.frame}`;
  if (liveEnergyCache.has(key)) return liveEnergyCache.get(key);
  let live = false;
  let id = i.frame;
  const seen = new Set();
  for (let hop = 0; hop < 12 && frames[id] && !seen.has(id); hop++) {
    seen.add(id);
    const cur = frames[id];
    if ((cur.itr ?? []).some((b) => (b.kind === 0 && (b.injury ?? 0) > 0) || [10, 11, 15, 16].includes(b.kind))) {
      live = true;
      break;
    }
    const next = cur.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    id = next;
  }
  liveEnergyCache.set(key, live);
  return live;
}

const OWN_LOOKAHEAD = 120;

// Shared helper used by live play and data builders replaying saved asks: returns our own
// live projectiles (energy balls/winds/flames/whirlwinds and thrown weapons) heading toward
// an enemy, with geometry matching danger flying rows and no verdict text.
// Note: Louis's transform armour pieces (weapon10/11) spawn with group = 0 (px.js @930499),
// which ZLbB (@894700) does not exempt from same-team hits — they hit everyone after their
// 6-tick y3 warmup, so they are intentionally not counted as own projectiles.
export function ownProjectiles(arena) {
  const { me, threats = [], ownEnergy = [], items = [] } = arena ?? {};
  if (!me || !threats.length) return [];
  const liveOwn = ownEnergy.filter((i) => isLiveOwnEnergy(i));
  const whirlParents = liveOwn.filter((i) => i.id === 212 && i.frame >= 150 && i.frame <= 157);
  const dedupEnergy = liveOwn.filter((i) => !(i.id === 212 && i.frame === 170
    && whirlParents.some((p) => Math.abs((p.x ?? 0) - (i.x ?? 0)) <= 8 && Math.abs((p.z ?? 0) - (i.z ?? 0)) <= 4)));
  const shots = [
    ...dedupEnergy.map((i) => ({ ...i, energy: true })),
    ...items.filter((i) => i.group === me.team && !i.carried && i.holder == null && itemHurts(i)),
  ];
  const out = [];
  for (const shot of shots) {
    const fr = framesFor(shot.id)?.[shot.frame];
    const hasEnergyFrame = !!(shot.energy && fr);
    // Live vx gives exact travel direction; otherwise shot.facing is flipped when frame dvx < 0
    // (Freeze's whirlwind spawns reversed with dvx = -2, px.js @875368). Legacy arenas lacking
    // facing fall back to world offset from me (already travel direction, not flipped).
    const dir = Number.isFinite(shot.vx) && Math.abs(shot.vx) > 0.1
      ? Math.sign(shot.vx)
      : shot.facing
        ? (shot.facing === 'right' ? 1 : -1) * (hasEnergyFrame && (fr.dvx ?? 0) < 0 ? -1 : 1)
        : (Math.abs((shot.x ?? 0) - (me.x ?? 0)) > 1 ? Math.sign(shot.x - me.x) : (me.facing === 'right' ? 1 : -1));
    let best = null;
    for (const t of threats.slice(0, 3)) {
      let eta = null;
      if (hasEnergyFrame) {
        eta = ticksToMeet(shot, t, dir, OWN_LOOKAHEAD, { checkZ: true });
      } else {
        const rawGap = (t.x - shot.x) * dir;
        if (rawGap < -BODY_HALF) continue;
        const spd = Number.isFinite(shot.vx)
          ? (Math.abs(shot.vx) >= 0.5 ? Math.abs(shot.vx) : 0)
          : (Math.abs(shot.speed ?? 0) >= 2 ? Math.abs(shot.speed) : spawnSpeedOf(shot.id, me.id));
        const gap = Math.max(0, rawGap - BODY_HALF);
        if (gap > 0 && spd <= 0) continue;
        eta = gap === 0 ? 0 : Math.max(1, Math.round(gap / spd));
        if (eta > OWN_LOOKAHEAD) continue;
        const zHalf = fr?.itr?.find((b) => b.kind === 0 && (b.injury ?? 0) > 0)?.zwidth || BOT.HIT_Z;
        if (Number.isFinite(shot.z) && Number.isFinite(t.z)) {
          const arrZ = shot.z + (shot.vz ?? 0) * eta;
          if (Math.abs(arrZ - t.z) >= zHalf) continue;
        }
      }
      if (eta != null && eta <= OWN_LOOKAHEAD && (!best || eta < best.eta)) {
        best = { eta, t };
      }
    }
    if (!best) continue;
    const what = shot.energy ? (ballNow(shot) ?? plainName(shot.name)) : plainName(shot.name);
    const dx = Number.isFinite(shot.dx) ? shot.dx
      : (Number.isFinite(shot.x) && Number.isFinite(me.x) ? shot.x - me.x : null);
    const dz = Number.isFinite(shot.dz) ? shot.dz
      : (Number.isFinite(shot.z) && Number.isFinite(me.z) ? shot.z - me.z : null);
    const range = Number.isFinite(shot.range) ? shot.range
      : (dx != null && dz != null ? Math.hypot(dx, dz) : null);
    const side = shot.infront != null ? (shot.infront ? 'front' : 'behind')
      : (dx != null && me.facing ? (((dx >= 0) === (me.facing === 'right')) ? 'front' : 'behind') : null);
    out.push({
      what,
      ...(range != null && { distance: Math.round(range) }),
      ...(side != null && { side }),
      ...(dz != null && { line: lineOf({ dz }), line_gap: lineGap({ dz }) }),
      ...(threats.length > 1 ? { target: `e${best.t.slot}` } : {}),
      arrives_in_ticks: best.eta,
    });
  }
  return out.sort((a, b) => a.arrives_in_ticks - b.arrives_in_ticks);
}

const spawnLiveCache = new Map();
function isLiveSpawn(oid, action = 0) {
  const key = `${oid}:${action}`;
  if (spawnLiveCache.has(key)) return spawnLiveCache.get(key);
  const frames = framesFor(oid);
  let live = false;
  if (frames) {
    let f = action;
    const seen = new Set();
    for (let i = 0; i < 20 && frames[f] && !seen.has(f); i++) {
      seen.add(f);
      if ((frames[f].itr ?? []).length || (frames[f].bdy ?? []).length) { live = true; break; }
      const next = frames[f].next;
      if (typeof next !== 'number' || next <= 0 || next >= 999) break;
      f = next;
    }
  }
  spawnLiveCache.set(key, live);
  return live;
}

const EFFECT_ITR = new Set([0, 10, 11, 15, 16]);
const EFFECT_STATES = new Set([400, 1700, 9995, 9996]);

function takesEffectIn(t, me = null) {
  const frames = t && framesFor(t.id);
  if (!frames?.[t.frame]) return null;
  let id = t.frame;
  let elapsed = -(t.waiting ?? 0);
  const seen = new Set();
  let firstHit = null;
  let firstSpawn = null;
  for (let hop = 0; hop < 20 && frames[id] && !seen.has(id) && elapsed <= 60; hop++) {
    seen.add(id);
    const fr = frames[id];
    const ticks = Math.max(0, elapsed);
    if (!firstHit) {
      const hits = (fr.itr ?? []).filter((it) => EFFECT_ITR.has(it.kind));
      const weapon = (fr.wpoint ?? []).some((w) => w.kind === 1 && (w.attacking ?? 0) > 0);
      if (hits.length || weapon || EFFECT_STATES.has(fr.state)) {
        const reach = hits.length
          ? Math.max(0, ...hits.map((it) => (it.x + it.w) - (fr.centerx ?? 0)))
          : null;
        firstHit = { ticks, reach, speed: Math.abs(fr.dvx ?? 0) < 500 ? Math.max(0, fr.dvx ?? 0) : 0 };
      }
    }
    if (!firstSpawn && (fr.opoint ?? []).some((op) => isLiveSpawn(op.oid, op.action ?? 0))) {
      firstSpawn = { ticks };
    }
    if (firstHit && firstSpawn) break;
    elapsed += (fr.wait ?? 0) + 1;
    const next = fr.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    id = next;
  }
  const carried = firstHit?.ticks === 0
    ? (me ? (() => { const r = swingReach(me, t, { horizon: 80 }); return r.reachable ? r.hitTick : null; })() : carriedTicks(frames, t))
    : null;
  if (carried != null) return carried;
  if (firstSpawn && (!firstHit
      || (firstHit.reach != null && (t.gap ?? Infinity) > firstHit.reach + 20)
      || (firstHit.ticks === 0 && firstSpawn.ticks > 0))) {
    return firstSpawn.ticks;
  }
  return firstHit ? firstHit.ticks : null;
}

function liftedBy(arena) {
  const { me, threats = [] } = arena;
  for (const t of threats) {
    const f = framesFor(t.id)?.[t.frame];
    if (!f?.itr?.some((i) => i.kind === 10 || i.kind === 11)) continue;
    if (me?.lifted || doing(me) === 'falling' || me.frame === 182) {
      const moveName = (renameMove(t.name, f.name) ?? 'lift').replace(/_/g, ' ');
      return `${t.name}'s ${moveName}`;
    }
  }
  if (me?.lifted) return "Henry's sonata of the death";
  return null;
}

export function groundFireUnder(arena) {
  const me = arena.me;
  for (const e of arena.energy ?? []) {
    if (framesFor(e.id)?.[e.frame]?.name !== 'ground_fire' || e.x == null || e.z == null) continue;
    const box = Object.values(framesFor(e.id) ?? {}).filter((f) => f.name === 'ground_fire')
      .flatMap((f) => f.itr ?? []).find((it) => it.effect === 20);
    if (box && Math.abs(e.x - me.x) <= 18 + BODY_HALF && Math.abs(e.z - me.z) < (box.zwidth ?? BOT.HIT_Z)) return e;
  }
  return null;
}

// Enemy ground fire the model can see before it stands in it (the owner, 12-12: Deep leapt into fire Firen's run left
// behind; "it should be in the danger list"). A flame burns while its hp lasts: each tick of a frame with hit_a its hp
// drops by hit_a and at 0 it goes to hit_d, the burnout frames with no hit box (px.js @859485 q3). Flames whose boxes
// leave no room for a body between them on one line are one patch. No verdict, like the other danger rows.
function fireTicksLeft(e) {
  const frames = framesFor(e.id);
  if (!frames || !Number.isFinite(e.hp)) return null;
  let hp = e.hp;
  let id = e.frame;
  let ticks = 0;
  while (frames[id]?.name === 'ground_fire' && ticks < 1000) {
    const f = frames[id];
    for (let w = 0; w <= (f.wait ?? 0); w++) {
      ticks += 1;
      const cost = f.transitions?.a ?? 0;
      if (cost > 0 && (hp -= cost) <= 0) return ticks;
    }
    id = f.next;
  }
  return ticks;
}
function fireBox(e) {
  const frames = framesFor(e.id) ?? {};
  for (const f of Object.values(frames)) {
    if (f.name !== 'ground_fire') continue;
    const it = (f.itr ?? []).find((b) => b.kind === 0 && (b.injury ?? 0) > 0);
    if (!it) continue;
    const cx = f.centerx ?? 0;
    // Saved arenas before 12-11 lack an energy object's facing: take both sides' box then (4 wider for flame 211).
    const left = [cx - it.x - it.w, cx - it.x];
    const right = [it.x - cx, it.x + it.w - cx];
    const [a, b] = e.facing === 'left' ? left : e.facing === 'right' ? right
      : [Math.min(left[0], right[0]), Math.max(left[1], right[1])];
    return { x0: e.x + a, x1: e.x + b, zw: it.zwidth ?? BOT.HIT_Z };
  }
  return null;
}
export function groundFirePatches(arena, team = 'enemy') {
  const me = arena.me;
  const src = team === 'own' ? (arena.ownEnergy ?? []) : (arena.energy ?? []);
  const flames = src
    .filter((e) => framesFor(e.id)?.[e.frame]?.name === 'ground_fire' && e.x != null && e.z != null && (e.hp ?? 1) > 0)
    .map((e) => ({ e, box: fireBox(e), left: fireTicksLeft(e) }))
    .filter((f) => f.box)
    .sort((p, q) => p.box.x0 - q.box.x0);
  const patches = [];
  for (const f of flames) {
    const p = patches.find((q) => Math.abs(q.z - f.e.z) < f.box.zw && f.box.x0 - q.x1 < 2 * BODY_HALF);
    if (p) {
      p.x1 = Math.max(p.x1, f.box.x1);
      p.zs.push(f.e.z);
      p.z = p.zs.reduce((s, z) => s + z, 0) / p.zs.length;
      p.zw = Math.max(p.zw, f.box.zw);
      p.left = f.left == null || p.left == null ? null : Math.max(p.left, f.left);
      p.slots.push(f.e.slot);
    } else {
      patches.push({ x0: f.box.x0, x1: f.box.x1, z: f.e.z, zs: [f.e.z], zw: f.box.zw, left: f.left, slots: [f.e.slot] });
    }
  }
  return patches.map((p) => {
    const near = me.x < p.x0 ? p.x0 - (me.x + BODY_HALF) : me.x > p.x1 ? (me.x - BODY_HALF) - p.x1 : 0;
    const mid = (p.x0 + p.x1) / 2;
    return { ...p, gap: Math.max(0, near), dz: p.z - me.z,
             infront: (mid >= me.x) === (me.facing !== 'left') };
  }).sort((p, q) => p.gap - q.gap || Math.abs(p.dz) - Math.abs(q.dz));
}

function projectileEta(i, me) {
  const paced = i.pace > 0 ? Math.max(1, Math.round(i.range / i.pace))
    : i.speed > 0 ? Math.max(1, Math.round(i.range / i.speed)) : null;
  if (i.energy && me?.x != null && i.x != null) {
    return ticksToMeet(i, me, Math.sign(me.x - i.x) || 1) ?? paced;
  }
  return paced;
}

const itemHurts = (i) => {
  const fr = framesFor(i.id)?.[i.frame];
  return fr
    ? fr.state !== 1003 && fr.state !== 9998 && !!(fr.itr ?? []).some((b) => b.kind === 0 && (b.injury ?? 0) > 0)
    : !!i.hurts;
};

export function relevantFlying(list, me) {
  return (list ?? []).filter((i) => {
    if (!i?.hostile) return false;
    if (i.energy ? ballSpent(i) : !itemHurts(i)) return false;
    if ((i.range ?? Infinity) <= PROJECTILE_RANGE) return true;
    const eta = projectileEta(i, me);
    if (eta == null || eta > FAR_DANGER_ETA) return false;
    const arrDz = (i.dz ?? 0) + (i.vz ?? 0) * eta;
    return Math.abs(arrDz) <= BOT.HIT_Z;
  }).sort((a, b) => (a.range ?? Infinity) - (b.range ?? Infinity));
}

export function dangerFlying(arena) {
  const itemsSrc = arena.items ?? (arena.flying ?? []).filter((i) => !i.energy);
  const energySrc = arena.energy ?? (arena.flying ?? []).filter((i) => i.energy);
  return relevantFlying([...itemsSrc, ...energySrc], arena.me);
}

// Remaining solid ticks for a standing ice column (itr kind 14, e.g. freeze_column f4/5, f54/55, f64/65).
// Requires finite waiting because f5/55/65 have wait=175 and no hit_a drain; omit ticks_left if missing.
function columnTicksLeft(e) {
  const frames = e && framesFor(e.id);
  if (!frames?.[e.frame] || !Number.isFinite(e.waiting)) return null;
  let id = e.frame;
  let left = -e.waiting;
  const seen = new Set();
  for (let hop = 0; hop < 8 && frames[id] && !seen.has(id); hop++) {
    seen.add(id);
    const fr = frames[id];
    if (!(fr.itr ?? []).some((b) => b.kind === 14)) break;
    left += (fr.wait ?? 0) + 1;
    const next = fr.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    id = next;
  }
  return Math.max(0, left);
}

// Remaining active ticks for hit_a-drained standing objects (force field hit_a=3, heal orb hit_a=9; px.js @859492).
function drainTicksLeft(e, fr) {
  const cost = fr?.transitions?.a ?? 0;
  if (!Number.isFinite(e?.hp) || e.hp <= 0 || cost <= 0) return null;
  return Math.ceil(e.hp / cost);
}

// Our own lasting non-shot objects on stage: force field (itr kind 9), heal orb (itr kind 8),
// standing ice columns (itr kind 14), and merged ground fire patches.
export function ownObjects(arena) {
  const me = arena?.me;
  if (!me) return [];
  const out = [];
  const seenSlots = new Set();
  const rel = (e, zw) => {
    const dx = e.dx ?? ((e.x ?? 0) - (me.x ?? 0));
    const dz = e.dz ?? ((e.z ?? 0) - (me.z ?? 0));
    const dist = e.range ?? Math.hypot(dx, dz);
    const infront = e.infront ?? ((dx >= 0) === (me.facing === 'right'));
    return { distance: Math.round(dist), side: infront ? 'front' : 'behind', line: lineOf({ dz }, zw) };
  };
  for (const e of arena.ownEnergy ?? []) {
    const fr = framesFor(e.id)?.[e.frame];
    if (!fr) continue;
    const itr = fr.itr ?? [];
    const fieldBox = itr.find((b) => b.kind === 9);
    if (fieldBox && (e.hp ?? 1) > 0) {
      const left = drainTicksLeft(e, fr);
      out.push({ what: 'force field', ...rel(e, fieldBox.zwidth ?? BOT.HIT_Z), ...(left != null && { ticks_left: left }) });
      if (e.slot != null) seenSlots.add(e.slot);
      continue;
    }
    const healBox = itr.find((b) => b.kind === 8);
    if (healBox && (e.hp ?? 1) > 0) {
      const left = drainTicksLeft(e, fr);
      out.push({ what: 'heal orb', ...rel(e, healBox.zwidth ?? BOT.HIT_Z), ...(left != null && { ticks_left: left }) });
      if (e.slot != null) seenSlots.add(e.slot);
      continue;
    }
    const colBox = itr.find((b) => b.kind === 14);
    if (colBox) {
      const left = columnTicksLeft(e);
      out.push({ what: plainName(e.name), ...rel(e, colBox.zwidth ?? BOT.HIT_Z), ...(left != null && { ticks_left: left }) });
      if (e.slot != null) seenSlots.add(e.slot);
    }
  }
  for (const w of arena.walls ?? []) {
    if (!w.breaks || w.ours !== true || (w.slot != null && seenSlots.has(w.slot))) continue;
    const left = columnTicksLeft(w);
    out.push({ what: plainName(w.name), ...rel(w, w.zHalf ?? BOT.HIT_Z), ...(left != null && { ticks_left: left }) });
  }
  for (const p of groundFirePatches(arena, 'own').slice(0, 2)) {
    out.push({
      what: 'ground fire',
      distance: Math.round(p.gap),
      side: p.infront ? 'front' : 'behind',
      length: Math.round(p.x1 - p.x0),
      line: lineOf(p, p.zw),
      ...(p.left != null && { ticks_left: p.left }),
    });
  }
  return out.sort((a, b) => a.distance - b.distance);
}

const ARMOUR_ON = new Set(['neutral', 'walking', 'running', 'in_the_air', 'blocking', 'dashing']);
const ARMOUR_OFF = new Set(['attacking', 'winding_up_attack', 'casting', 'shooting']);
export const louisArmoured = (t) => t?.id === 6 && (t.guard ?? 0) <= 1
  && (t.frame < 20 || [4, 5, 7].includes(framesFor(t.id)?.[t.frame]?.state));
function louisArmour(t, d = t?.doing) {
  if (t?.id !== 6) return null;
  if (louisArmoured(t)) return 'on';
  if (framesFor(t.id)?.[t.frame]?.state === 5 && (t.guard ?? 0) > 1) return 'off (guard above 1)';
  if (ARMOUR_OFF.has(d)) return 'off (attacking)';
  if (!ARMOUR_ON.has(d)) return null;
  if ((t.guard ?? 0) > 1) return d === 'blocking' ? null : 'off (guard above 1)';
  return null;
}

function behindRoom(arena, me) {
  const near = arena?.threats?.[0];
  if (!near || !Number.isFinite(arena?.stageWidth)) return NaN;
  return near.x >= me.x ? me.x : arena.stageWidth - me.x;
}
export function semanticState({ arena, profile = null }) {
  const { me, threats, allies = [], held, flying, walls = [] } = arena;
  const myDoing = doing(me, held);
  const lifted = liftedBy(arena);
  const fire = groundFireUnder(arena);
  const ownShots = ownProjectiles(arena);
  const ownObjs = ownObjects(arena);
  const ownEnergySlots = new Set((arena.ownEnergy ?? []).map((e) => e.slot).filter((s) => s != null));
  const isOwnWall = (w) => w.ours === true || (w.ours == null && w.slot != null && ownEnergySlots.has(w.slot));
  const isOwnClone = (a) => a.parent != null && me.slot != null && a.parent === me.slot;
  const ownClones = allies.filter(isOwnClone);

  const myY = Number.isFinite(me.y) ? me.y : 0;
  const myAirborne = myDoing === 'in_the_air' || myDoing === 'falling' || myY < 0;
  const myLand = myAirborne ? landsIn({ y: myY, vy: me.vy }) : null;
  const myPoseLeft = poseTicksLeft(me, myDoing, held);
  const grip = myDoing === 'holding_enemy' && Number.isFinite(me.holdTimer)
    ? holdGripProgress(framesFor(me.id), me.frame, me.waiting) : null;
  const myHitIn = hittableInTicks(me);
  const myHeal = healingTicks(me, myDoing, arena.items, held);
  const myArmour = louisArmour(me, myDoing);
  const turnedFrom = fighterNameById(me.turnedFrom);
  // A fighter with a turn-into-the-last-caught special always sees what it has stored, 'none' before a catch, so the
  // model can tie the menu's "Needs a prior catch." to its own state (the owner, 12-14: "keep it so that the state
  // would show it and we teach the model not to pick it ... for consistency"). Keyed on the move data, not the name.
  const canStore = Object.values(profileById(me.id)?.moves ?? {}).some((m) => m.becomes === 'last_caught');
  const storedForm = me.lastForm != null && me.lastForm !== me.id ? fighterNameById(me.lastForm) : canStore ? 'none' : null;

  return {
    me: {
      hp: health(me),
      ...(myHeal != null && { healing_ticks: myHeal }),
      mp: mana(me),
      guard_meter: guardMeter(me),
      guard_state: guardStateOf(myDoing),
      fall_meter: fallMeterStr(me),
      holding: held ? plainName(held.name) : 'none',
      ...(held && Number.isFinite(held.weaponHp) && { holding_hp: Math.max(0, Math.round(held.weaponHp)) }),
      // LouisEX's run carries a hit box, so `doing` calls it an attack; to his own player it is a run, with a run's keys (12-26).
      stance: myDoing === 'attacking' && framesFor(me.id)?.[me.frame]?.state === 2 ? 'running' : told(myDoing),
      ...(myLand != null && { lands_in_ticks: myLand }),
      ...(myPoseLeft != null && { pose_ticks_left: myPoseLeft }),
      ...(myHitIn != null && { hittable_in_ticks: myHitIn }),
      ...(Number.isFinite(me.blink) && me.blink < 0
        ? { invisible_ticks: Math.abs(Math.round(me.blink)) } : {}),
      ...(myArmour && { armour: myArmour }),
      ...(turnedFrom && { turned_from: turnedFrom }),
      ...(storedForm && { stored_form: storedForm }),
      ...(lifted && { lifted_by: lifted }),
      ...(me.thrown && !lifted && { thrown: true }),
      ...(me.holdPunches != null && { punches_this_hold: me.holdPunches }),
      ...(grip && { hold_timer_at_grip: me.holdTimer - grip.cost - grip.hitstopCost }),
      facing: me.facing,
      keys_in_ticks: Number.isFinite(arena?.answerTicks) ? arena.answerTicks : 10,
      // Ground behind you in the retreat direction (a number the model reads against
      // each retreat move's stated room need); omitted with no enemy or no stage width.
      ...(Number.isFinite(behindRoom(arena, me)) ? { room_behind: Math.round(behindRoom(arena, me)) } : {}),
    },
    threats: threats.slice(0, 3).map((t, i, near) => {
      const move = enemyMoveNow(t);
      const effectIn = takesEffectIn(t, me);
      const hitIn = hittableInTicks(t);
      const y = Number.isFinite(t.y) ? t.y : Number.isFinite(t.dy) ? (me.y ?? 0) + t.dy : 0;
      const airborneNow = t.doing === 'in_the_air' || t.doing === 'falling' || y < 0;
      const land = airborneNow ? landsIn({ y, vy: t.vy }) : null;
      const open = openTicks(t, arena.items);
      const tHeld = heldByThreat(t, arena.items);
      const tHeal = healingTicks(t, t.doing, arena.items);
      return {
        ...(threats.length > 1 ? { id: `e${t.slot}` } : {}),
        distance: Math.round(t.gap),
        side: t.infront ? 'front' : 'behind',
        facing: t.facing ?? 'unknown',
        line: lineOf(t),
        line_gap: lineGap(t),
        doing: told(t.doing),
        ...(land != null && { lands_in_ticks: land }),
        ...(t.lifted && { lifted: true }),
        ...(move && { move }),
        ...(effectIn != null && { takes_effect_in: effectIn }),
        // Back on 12-26 with the pairs that teach it (attacks and running away down, closing in up); it must be the same
        // on both boards of every other pair, or it teaches "run away" again (findings.md F46).
        ...(t.onScreen === false ? { on_screen: false } : {}),
        guard_meter: guardMeter(t),
        guard_state: guardStateOf(t.doing),
        fall_meter: fallMeterStr(t),
        vulnerable: t.vulnerable,
        ...(open != null && { open_ticks: open }),
        ...(hitIn != null && { hittable_in_ticks: hitIn }),
        // Rudolf's invisibility: frame 257 plays `next 1280`, which sets the
        // blink counter to 1100 - 1280 = -180, counting back up to 0 over 6 s
        // (px.js a.Je[J].es=1100-a.Je[J].Ts). While it is negative every hit
        // except itr kinds 8 and 14 passes through him. Raw neutral fact like
        // the other enemy fields: present only while invisible, no verdict.
        ...(Number.isFinite(t.blink) && t.blink < 0
          ? { invisible_ticks: Math.abs(Math.round(t.blink)) } : {}),
        ...(tHeld && { holding: tHeld.name }),
        ...(tHeld?.weaponHp != null && { holding_hp: tHeld.weaponHp }),
        ...(louisArmour(t) && { armour: louisArmour(t) }),
        hp: health(t),
        ...(tHeal != null && { healing_ticks: tHeal }),
        mp: `${Math.min(t.mp ?? 0, MP_CAP)} of ${MP_CAP}`,
        ...(enemyMoves(t) && !near.slice(0, i).some((o) => o.id === t.id) && { special_moves: enemyMoves(t) }),
      };
    }),
    ...(ownObjs.length && { own_objects: ownObjs }),
    ...(ownClones.length && {
      own_clones: ownClones.map((c) => {
        const cDoing = c.doing ?? doing(c);
        const dx = c.dx ?? ((c.x ?? 0) - (me.x ?? 0));
        const dz = c.dz ?? ((c.z ?? 0) - (me.z ?? 0));
        const infront = c.infront ?? ((dx >= 0) === (me.facing === 'right'));
        return {
          distance: Math.round(c.gap ?? Math.abs(dx)),
          side: infront ? 'front' : 'behind',
          line: lineOf({ dz }),
          hp: health(c),
          doing: told(cDoing),
          ...(Number.isFinite(c.blink) && c.blink < 0
            ? { invisible_ticks: Math.abs(Math.round(c.blink)) } : {}),
        };
      }),
    }),
    ...(ownShots.length && { own_projectiles: ownShots }),
    danger: [
      ...dangerFlying(arena).slice(0, 2).map((i) => {
        const eta = projectileEta(i, me);
        return {
          what: (i.energy && ballNow(i)) || plainName(i.name),
          distance: Math.round(i.range),
          side: (i.infront ?? ((i.dx ?? 0) >= 0) === (me?.facing === 'right')) ? 'front' : 'behind',
          ...(eta != null && { arrives_in_ticks: eta }),
          line: lineOf(i),
          line_gap: lineGap(i),
        };
      }),
      ...walls.filter((w) => w.field).map((w) => ({
        what: 'force field',
        distance: Math.round(w.range),
        side: w.infront ? 'front' : 'behind',
        line: lineOf(w, w.zHalf),
        line_gap: lineGap(w),
      })),
      // A standing ice column (a solid object that breaks) stops balls and thrown weapons on its line, so the model
      // must see it like the field (council lf2-worker-review, 12-11: it was missing from the state). Our own columns
      // live in `own_objects`; only enemy columns stay in `danger`. No verdict.
      ...walls.filter((w) => w.breaks && !isOwnWall(w)).map((w) => ({
        what: plainName(w.name),
        distance: Math.round(w.range),
        side: w.infront ? 'front' : 'behind',
        line: lineOf(w, w.zHalf),
        line_gap: lineGap(w),
      })),
      ...groundFirePatches(arena).slice(0, 2).map((p) => {
        const under = fire && p.slots.includes(fire.slot);
        return {
          what: "enemy's ground fire",
          ...(under ? { under_you: true } : { distance: Math.round(p.gap), side: p.infront ? 'front' : 'behind' }),
          length: Math.round(p.x1 - p.x0),
          // `line` already uses the fire's own touch width, so no line_gap (owner 12-12: "could be made slightly smaller")
          line: lineOf(p, p.zw),
          ...(p.left != null && { burns_for_ticks: p.left }),
          // Shortened (L4, the owner 12-17 note 5: "we can keep only a special that starts from defense ... it's too long").
          ...(under && doing(me) === 'blocking' ? { in_your_block: 'locks your block; only a Defend special escapes' } : {}),
        };
      }),
    ],
    // No ally fields (the owner, 12-14: one-on-one only, "make sure you are not leaving traces for it").
    phase: {
      enemies_left: threats.length,
    },
  };
}

const JUMP_FRAMES = new Set([210, 211, 212]);
export function createJumpClock() {
  const since = new Map();
  return (arena, tick) => {
    for (const t of arena.threats) {
      if (!JUMP_FRAMES.has(t.frame)) since.delete(t.slot);
      else if (!since.has(t.slot)) since.set(t.slot, tick);
    }
    return (slot) => (since.has(slot) ? tick - since.get(slot) : null);
  };
}
