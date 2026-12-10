import { MOVE_NAMES } from './move-names.mjs';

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
// shows only the newest name, but the saved-run reader converts what a saved pick used to be called.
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

function convertAction(fighter, action) {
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


// Convert structured fields at the boundary where historical rows are read.
// Leave free text untouched: the same word may refer to a different fighter's move.
export function readSavedRow(row, fallbackFighter = null) {
  if (!row || typeof row !== 'object') return row;
  const fighter = row.arena?.me?.name ?? row.me?.name ?? row.fighter ?? fallbackFighter;
  function walk(value, key = '', parent = '') {
    if (Array.isArray(value)) return value.map(v => walk(v, key, parent));
    if (!value || typeof value !== 'object') {
      return typeof value === 'string' && ['action', 'choice', 'option', 'last_action', 'waiting', 'deferred'].includes(key)
        ? convertAction(fighter, value) : value;
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const mapKeys = key === 'probabilities' || key === 'criteria' || key === 'target' || (key === 'action' && parent === 'criteria');
      const nk = mapKeys ? convertAction(fighter, k) : k;
      const nv = walk(v, k, key);
      if (mapKeys && typeof nv === 'number' && typeof out[nk] === 'number') out[nk] += nv;
      else out[nk] = nv;
    }
    return out;
  }
  return walk(row);
}
