import { index, framesFor, profileById } from '../lf2data/tables.mjs';
import { louisArmoured } from '../state/arena.mjs';
import { renameMove, renameLink } from '../lf2data/move-names.mjs';

const byId = new Map(index.map((r) => [r.id, r]));
const fighterFrameCache = new Map();
let spawnMoveCache = null;

const WEAPON_PLAIN = {
  henry_arrow1: 'arrow',
  rudolf_weapon: 'star',
  weapon0: 'stick',
  weapon1: 'stone',
  weapon2: 'hoe',
  weapon3: 'wooden_box',
  weapon4: 'knife',
  weapon5: 'baseball',
  weapon6: 'milk',
  weapon7: 'ice_sword',
  weapon8: 'beer',
  weapon9: 'boomerang',
  weapon10: 'armour',
  weapon11: 'armour',
};

const SPECIAL_FIGHTER_FRAMES = {
  122: 'punch_held',
  180: 'falling_body', 181: 'falling_body', 182: 'falling_body', 183: 'falling_body',
  184: 'falling_body', 185: 'falling_body', 186: 'falling_body', 187: 'falling_body',
  188: 'falling_body', 189: 'falling_body', 190: 'falling_body', 191: 'falling_body',
  203: 'fire', 204: 'fire', 205: 'fire', 206: 'fire',
};

const OBJECT_DEFAULTS = {
  201: (frame) => (frame >= 140 && frame < 160 ? 'five_arrows' : 'arrow'),
  202: () => 'five_ninja_stars',
  208: () => 'super_arrow',
  214: () => 'energy_disk',
  215: () => 'chasing_ball',
  200: (frame) => (frame >= 60 && frame <= 69 ? 'energy_shield' : 'energy_blast'),
  203: () => 'sword_wave',
  205: (frame) => (frame >= 50 ? 'energy_ball_3' : 'energy_ball'),
  206: () => 'energy_ball',
  207: () => 'energy_ball',
  209: () => 'ice_blast',
  210: () => 'fire_ball',
  216: () => 'energy_blast',
  223: () => 'energy_blast',
  224: () => 'energy_blast',
  225: () => 'chasing_blast',
  226: () => 'energy_blast',
  228: () => 'energy_blast',
  229: () => 'energy_blast',
  211: (frame) => (frame >= 50 && frame < 80 ? 'fire_run' : frame >= 109 ? 'explosion' : 'inferno'),
  212: (frame) => (frame >= 150 ? 'whirlwind' : 'icicle'),
};

const KIND_MOVE = {
  burn: 'burn',
  lift_damage: 'lift_damage',
  halve: 'halve',
  heal: 'heal',
  land: 'land',
  shatter: 'shatter',
  cpoint: 'cpoint',
  leech: 'leech',
};

function fighterMoveMap(fighterId) {
  if (fighterFrameCache.has(fighterId)) return fighterFrameCache.get(fighterId);
  const row = byId.get(fighterId);
  const frames = framesFor(fighterId);
  const profile = profileById(fighterId);
  const map = new Map();
  if (row && frames && profile) {
    for (const m of profile.moves ?? []) {
      let cur = m.entry;
      const seen = new Set();
      while (cur > 0 && cur < 999 && frames[cur] && !seen.has(cur) && seen.size < 40) {
        seen.add(cur);
        if (!map.has(cur)) map.set(cur, m.name);
        cur = Math.abs(frames[cur].next ?? 0);
      }
    }
  }
  fighterFrameCache.set(fighterId, map);
  return map;
}

function getSpawnMoveMap() {
  if (spawnMoveCache) return spawnMoveCache;
  const byOwner = new Map();
  const byObj = new Map();
  const byObjNames = new Map();
  const byCasterObject = new Map();
  for (const row of index) {
    if (row.type !== 0) continue;
    const ff = framesFor(row.id);
    if (!ff) continue;
    const fMap = fighterMoveMap(row.id);
    for (const [fnum, fr] of Object.entries(ff)) {
      for (const op of fr.opoint ?? []) {
        const pf = framesFor(op.oid);
        if (!pf) continue;
        const rawName = fMap.get(Number(fnum)) ?? renameLink(row.character, fr.name, Number(fnum)) ?? renameMove(row.character, fr.name) ?? fr.name;
        const moveName = rawName === 'punch' && op.oid === 201 ? 'arrow' : rawName;
        const casterObject = `${row.id}:${op.oid}`;
        if (!byCasterObject.has(casterObject)) byCasterObject.set(casterObject, new Set());
        byCasterObject.get(casterObject).add(moveName);
        const todo = [op.action ?? 0];
        const seen = new Set();
        while (todo.length && seen.size < 80) {
          let cur = todo.pop();
          for (let step = 0; step < 60 && pf[cur] && !seen.has(cur); step++) {
            seen.add(cur);
            for (const sub of pf[cur].opoint ?? []) {
              if (sub.oid === op.oid) todo.push(sub.action ?? 0);
            }
            const oKey = `${row.id}:${op.oid}:${cur}`;
            if (!byOwner.has(oKey)) byOwner.set(oKey, moveName);
            const gKey = `${op.oid}:${cur}`;
            if (!byObj.has(gKey)) byObj.set(gKey, moveName);
            if (!byObjNames.has(gKey)) byObjNames.set(gKey, new Set());
            byObjNames.get(gKey).add(moveName);
            const nxt = pf[cur].next;
            if (typeof nxt !== 'number' || nxt <= 0 || nxt === 1000) break;
            cur = nxt === 999 ? 0 : nxt;
          }
        }
      }
    }
  }
  spawnMoveCache = { byOwner, byObj, byObjNames, byCasterObject };
  return spawnMoveCache;
}

function findEntityBySlot(slot, { live, arena } = {}) {
  if (slot == null) return null;
  if (arena?.me?.slot === slot) return arena.me;
  const fromThreat = arena?.threats?.find((t) => t.slot === slot);
  if (fromThreat) return fromThreat;
  const fromAlly = arena?.allies?.find((a) => a.slot === slot);
  if (fromAlly) return fromAlly;
  if (Array.isArray(live)) {
    const raw = live.find((e) => e.slot === slot);
    if (raw) return { id: raw.id, name: raw.name, frame: raw.Ts ?? raw.frame };
  }
  return null;
}

export function resolveMoveName({ id, frame, owner, hitter, live, arena } = {}) {
  if (id == null) return 'unknown';
  const row = byId.get(id);
  if (!row) return 'unknown';
  if (row.type === 0) {
    if (frame != null && SPECIAL_FIGHTER_FRAMES[frame]) return SPECIAL_FIGHTER_FRAMES[frame];
    const fMap = fighterMoveMap(id);
    if (frame != null && fMap.has(frame)) return fMap.get(frame);
    const fr = frame != null ? framesFor(id)?.[frame] : null;
    if (fr?.name) {
      const renamedLink = renameLink(row.character, fr.name, frame);
      if (renamedLink && renamedLink !== fr.name) return renamedLink;
      const renamedMove = renameMove(row.character, fr.name);
      if (renamedMove && renamedMove !== fr.name) return renamedMove;
      return fr.name;
    }
    return 'attack';
  }
  const ownerEnt = findEntityBySlot(owner, { live, arena });
  const ownerId = ownerEnt?.id ?? null;
  // Held weapon swing (states 1001, frames 20..39 on non-arrow/non-star weapons)
  if ([1, 2, 4, 6].includes(row.type) && id !== 201 && id !== 202) {
    if (frame != null && frame >= 20 && frame < 40) {
      if (ownerId != null && ownerEnt?.frame != null) {
        return resolveMoveName({ id: ownerId, frame: ownerEnt.frame, owner, hitter: owner, live, arena });
      }
      return `${WEAPON_PLAIN[row.character] ?? row.character}_swing`;
    }
    return WEAPON_PLAIN[row.character] ?? row.character;
  }
  if (id === 204) return objectMoveName({ id, frame, casterId: ownerId });
  if (id === 200 && framesFor(id)?.[frame]?.name?.startsWith('forcefield')) return 'force_field';
  if (OBJECT_DEFAULTS[id]) return OBJECT_DEFAULTS[id](frame ?? 0, ownerId);
  const { byOwner, byObj } = getSpawnMoveMap();
  if (ownerId != null && frame != null && byOwner.has(`${ownerId}:${id}:${frame}`)) {
    return byOwner.get(`${ownerId}:${id}:${frame}`);
  }
  if (frame != null && byObj.has(`${id}:${frame}`)) {
    return byObj.get(`${id}:${frame}`);
  }
  return row.character ?? 'unknown';
}

export function objectMoveName({ id, frame, casterId, casterFrame }) {
  const row = byId.get(id);
  const fr = framesFor(id)?.[frame];
  if (fr?.itr?.some((b) => b.kind === 9) || fr?.name?.startsWith('forcefield')) return 'force_field';
  if (fr?.name?.startsWith('healball')) return 'heal_orb';
  if (fr?.name === 'ground_fire') return 'ground_fire';
  if (row && [1, 2, 4, 6].includes(row.type) && WEAPON_PLAIN[row.character]) return WEAPON_PLAIN[row.character];
  const caster = byId.get(casterId);
  if (caster && casterFrame != null && framesFor(casterId)?.[casterFrame]?.opoint?.some((op) => op.oid === id)) {
    const spawned = framesFor(casterId)[casterFrame].opoint.filter((o) => o.oid === id);
    if (spawned.some((o) => framesFor(id)?.[o.action]?.itr?.some((b) => b.kind === 9) || framesFor(id)?.[o.action]?.name?.startsWith('forcefield'))) return 'force_field';
    return resolveMoveName({ id: casterId, frame: casterFrame });
  }
  const fromCaster = getSpawnMoveMap().byOwner.get(`${casterId}:${id}:${frame}`);
  if (fromCaster) return fromCaster;
  const names = getSpawnMoveMap().byObjNames.get(`${id}:${frame}`);
  if (id === 204) {
    const candidates = casterId == null ? names : getSpawnMoveMap().byCasterObject.get(`${casterId}:${id}`);
    return candidates?.size === 1 ? [...candidates][0] : 'wind_object';
  }
  if (casterId == null && names?.size > 1) return row?.character ?? 'unknown';
  return OBJECT_DEFAULTS[id]?.(frame ?? 0, casterId) ?? row?.character ?? 'unknown';
}

export const firedByMove = ({ casterId, casterFrame }) =>
  casterId != null && casterFrame != null ? resolveMoveName({ id: casterId, frame: casterFrame }) : null;

export const logObjectId = (id) => id == null ? null : String(id).startsWith('engine:') ? id : `engine:${id}`;

export function logObjectTelemetry(o) {
  if (!o) return null;
  return { ...o, objectId: logObjectId(o.objectId), generationId: logObjectId(o.generationId ?? o.objectId),
    ...(o.parentObjectId != null && { parentObjectId: logObjectId(o.parentObjectId) }),
    ...(o.deflectorObjectId != null && { deflectorObjectId: logObjectId(o.deflectorObjectId) }) };
}

export function enrichHitReceipts(rawHits, { live, arena, castOf, objectOf, castTracker, previousMe, previousKeys = [], defendKey } = {}) {
  if (!Array.isArray(rawHits) || !rawHits.length) return [];
  return rawHits.map((h) => {
    const row = byId.get(h.id);
    const move = h.id != null ? resolveMoveName({ id: h.id, frame: h.frame, owner: h.owner, hitter: h.hitter, live, arena }) : (KIND_MOVE[h.kind] ?? h.kind ?? 'unknown');
    const fromRead = typeof objectOf === 'function' ? objectOf(h.hitter, h.id) : null;
    const object = h.objectTelemetry ? { ...logObjectTelemetry(h.objectTelemetry), move: objectMoveName({ ...h.objectTelemetry, frame: h.frame }),
      spawnExecution: castTracker?.objectCast(h.objectTelemetry)?.exec ?? (fromRead?.objectId === logObjectId(h.objectTelemetry.objectId) ? fromRead.spawnExecution : null) } : castTracker ? null : fromRead;
    const attribution = castTracker?.hitCast(h, arena?.me);
    const reflected = object?.reflectedFrom != null && object.currentOwner !== object.originalOwner;
    const cast = castTracker ? attribution?.exec ?? (reflected ? null : object?.spawnExecution) ?? null : typeof castOf === 'function' ? castOf(h.hitter) : null;
    const victimBefore = h.victimBefore ?? previousMe;
    const armor = h.blocked && h.victim === arena?.me?.slot && !previousKeys.includes(defendKey)
      && louisArmoured(victimBefore) && framesFor(victimBefore.id)?.[victimBefore.frame]?.state !== 7;

    return {
      tick: h.tick,
      victim: h.victim,
      hitter: h.hitter,
      id: h.id,
      frame: h.frame,
      owner: h.owner,
      hp: h.hp,
      blocked: !!h.blocked,
      ...(armor && { blockedBy: 'armor' }),
      guardBroken: !!h.guardBroken,
      ...(h.grab ? { grab: true } : {}),
      ...(h.kind ? { kind: h.kind } : {}),
      move: object && (row?.type === 3 || [201, 202].includes(h.id)) ? object.move : move,
      ...(object && { objectMove: object.move, firedBy: firedByMove(object) }),
      ...(object && { objectId: object.objectId, originalOwner: object.originalOwner, currentOwner: h.owner ?? object.currentOwner,
        reflectedFrom: object.reflectedFrom, deflectedBy: object.deflectedBy ?? null, spawnExecution: object.spawnExecution,
        deflectorId: object.deflectorId ?? null, deflectorFrame: object.deflectorFrame ?? null,
        deflectorOwner: object.deflectorOwner ?? null, deflectorObjectId: object.deflectorObjectId ?? null,
        ...(object.deflectorId != null && { deflectionMove: resolveMoveName({ id: object.deflectorId, frame: object.deflectorFrame }) }),
        ...(reflected && attribution?.exec != null && { deflectionExecution: attribution.exec }) }),
      ...(h.cloneParent != null && { cloneParent: h.cloneParent }),
      ...(h.src ? { source: h.src } : row?.character ? { source: row.type === 3 ? object?.move ?? move : object?.originObserved && object.move ? object.move : row.character } : {}),
      ...(cast != null ? { cast, ...(attribution?.tick != null && { castStartTick: attribution.tick }) } : {}),
    };
  });
}

export function formatHit(h) {
  if (!h) return 'unknown';
  const tags = [];
  if (h.blocked) tags.push('blk');
  if (h.guardBroken) tags.push('gb');
  if (h.grab) tags.push('grab');
  if (h.cast != null) tags.push(`cast=${h.cast}`);
  const meta = tags.length ? `,${tags.join(',')}` : '';
  return `${h.move ?? 'unknown'}(id=${h.id ?? '?'}@${h.frame ?? '?'},o=${h.owner ?? '?'},hp=${h.hp ?? '?'}${meta})`;
}

export function hitsText(row) {
  if (!Array.isArray(row?.hits)) return 'unknown';
  return row.hits.map(formatHit).join('+');
}
