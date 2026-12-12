
import { readFileSync } from 'node:fs';

const BUILD = new URL('../../build/', import.meta.url);
const load = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, BUILD), 'utf8'));

export const profiles = load('_profiles');
export const weapons = load('_weapons');
export const index = load('_index');

const byId = new Map(index.map((row) => [row.id, row]));
const byName = new Map(index.filter((r) => r.type === 0 && r.character).map((r) => [r.character.toLowerCase(), r]));
export const idFor = (name) => byName.get(name?.toLowerCase())?.id ?? null;

const frameCache = new Map();

export function framesFor(dataId) {
  if (frameCache.has(dataId)) return frameCache.get(dataId);
  const row = byId.get(dataId);
  const frames = row ? load(row.file).frames : null;
  frameCache.set(dataId, frames);
  return frames;
}

const headerCache = new Map();

export function headerFor(name) {
  const key = name?.toLowerCase();
  if (!headerCache.has(key)) {
    const row = index.find((r) => r.type === 0 && r.character?.toLowerCase() === key);
    headerCache.set(key, row ? load(row.file).header ?? null : null);
  }
  return headerCache.get(key);
}

const profileKey = new Map(Object.keys(profiles).map((k) => [k.toLowerCase(), k]));
export const profileFor = (name) => profiles[profileKey.get(name?.toLowerCase())] ?? null;

export const profileById = (dataId) => profileFor(byId.get(dataId)?.character);

export const BUSY_STATES = new Set([11, 12, 14, 16]);
export const REELING = new Set(['staggered', 'falling', 'dizzy']);
