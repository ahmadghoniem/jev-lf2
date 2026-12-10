import { readFileSync } from 'node:fs';

export const MOVE_NAMES = JSON.parse(readFileSync(new URL('./move-names.json', import.meta.url), 'utf8'));

const normFighter = (fighter) => String(fighter ?? '').trim().toLowerCase();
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

export function aliasMoveName(fighter, moveName) {
  if (typeof moveName !== 'string') return moveName;
  const f = normFighter(fighter);
  const byFighter = MOVE_NAMES.specials?.[f];
  if (byFighter && moveName in byFighter) return byFighter[moveName];
  return moveName;
}
