import { readFileSync } from 'node:fs';

export const MOVE_NAMES = JSON.parse(readFileSync(new URL('./move-names.json', import.meta.url), 'utf8'));

const normFighter = (fighter) => String(fighter ?? '').trim().toLowerCase();
const sanitize = (name) => String(name ?? '').replace(/[^a-z0-9_]+/gi, '_');

// Precompute per-fighter action aliases (special_<old> -> special_<new>, then_<old> -> then_<new>)
// and unique global fallbacks for saved rows whose starting fighter transformed mid-fight (e.g. Rudolf -> Deep).
const actionAliases = new Map();
const globalActionCandidates = new Map();

function registerAlias(fighter, oldAct, newAct) {
  let map = actionAliases.get(fighter);
  if (!map) { map = new Map(); actionAliases.set(fighter, map); }
  if (!map.has(oldAct)) map.set(oldAct, newAct);
  let set = globalActionCandidates.get(oldAct);
  if (!set) { set = new Set(); globalActionCandidates.set(oldAct, set); }
  set.add(newAct);
}

for (const [fighter, pairs] of Object.entries(MOVE_NAMES.specials ?? {})) {
  for (const [oldName, newName] of Object.entries(pairs)) {
    registerAlias(fighter, `special_${sanitize(oldName)}`, `special_${sanitize(newName)}`);
  }
}
for (const [fighter, pairs] of Object.entries(MOVE_NAMES.followups ?? {})) {
  for (const [rawKey, newName] of Object.entries(pairs)) {
    if (rawKey.includes('@')) continue;
    registerAlias(fighter, `then_${sanitize(rawKey)}`, `then_${sanitize(newName)}`);
  }
}
// Past display names from earlier rename rounds, so saved runs still read: the menu
// shows only the newest name, but aliasAction maps what a saved pick used to be called.
for (const [fighter, pairs] of Object.entries(MOVE_NAMES.aliases?.specials ?? {})) {
  for (const [oldName, newName] of Object.entries(pairs)) {
    registerAlias(fighter, `special_${sanitize(oldName)}`, `special_${sanitize(newName)}`);
  }
}
for (const [fighter, pairs] of Object.entries(MOVE_NAMES.aliases?.followups ?? {})) {
  for (const [oldName, newName] of Object.entries(pairs)) {
    registerAlias(fighter, `then_${sanitize(oldName)}`, `then_${sanitize(newName)}`);
  }
}
// Old names claimed by two fighters at once (Henry blastpush -> dragon_palm, Louis
// blastpush -> phoenix_palm) must never be remapped by a fighter-agnostic fallback.
const KEPT_CANONICAL_ELSEWHERE = new Set(['special_blastpush', 'then_blastpush']);
const uniqueGlobalAction = new Map();
for (const [oldAct, targets] of globalActionCandidates) {
  if (targets.size === 1 && !KEPT_CANONICAL_ELSEWHERE.has(oldAct)) uniqueGlobalAction.set(oldAct, [...targets][0]);
}

export function renameMove(fighter, oldName) {
  if (!oldName) return oldName;
  const f = normFighter(fighter);
  const byFighter = MOVE_NAMES.specials?.[f];
  if (byFighter && oldName in byFighter) return byFighter[oldName];
  return oldName;
}

export function renameLink(fighter, rawName, toFrame = null, key = null) {
  if (!rawName) return rawName;
  const f = normFighter(fighter);
  const fMap = MOVE_NAMES.followups?.[f];
  if (fMap) {
    if (toFrame != null && `${rawName}@${toFrame}` in fMap) return fMap[`${rawName}@${toFrame}`];
    if (key != null && `${rawName}_${key}` in fMap) return fMap[`${rawName}_${key}`];
    if (rawName in fMap) return fMap[rawName];
  }
  const sMap = MOVE_NAMES.specials?.[f];
  if (sMap) {
    if (key != null && `${rawName}_${key}` in sMap) return sMap[`${rawName}_${key}`];
    if (rawName in sMap) return sMap[rawName];
  }
  return rawName;
}

export function aliasAction(fighter, action) {
  if (typeof action !== 'string') return action;
  const f = normFighter(fighter);
  const byFighter = actionAliases.get(f);
  if (byFighter?.has(action)) return byFighter.get(action);
  // Handle then_<old>_from<N> suffix if present in saved logs.
  const fromMatch = /^(then_.*?)(_from\d+)$/.exec(action);
  if (fromMatch) {
    const mapped = byFighter?.get(fromMatch[1]) ?? uniqueGlobalAction.get(fromMatch[1]);
    if (mapped) return `${mapped}${fromMatch[2]}`;
  }
  if (uniqueGlobalAction.has(action)) return uniqueGlobalAction.get(action);
  return action;
}

export function aliasMoveName(fighter, moveName) {
  if (typeof moveName !== 'string') return moveName;
  const f = normFighter(fighter);
  const byFighter = MOVE_NAMES.specials?.[f];
  if (byFighter && moveName in byFighter) return byFighter[moveName];
  return moveName;
}
