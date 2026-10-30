/**
 * Loads the generated tables once and caches them.
 *
 * Everything under build/ comes from `scripts/build-move-tables.mjs`, which
 * parses the game's own data files. The executor reads it on every tick, so it
 * is loaded eagerly and per-character frame data lazily — 23 characters is
 * 6000 frames and only the ones actually in the match are worth holding.
 */

import { readFileSync } from 'node:fs';

const load = (name) => JSON.parse(readFileSync(`build/${name}.json`, 'utf8'));

export const profiles = load('_profiles');
export const weapons = load('_weapons');
export const index = load('_index');

/** data-file id → its registry row, which is how a live entity finds its file. */
const byId = new Map(index.map((row) => [row.id, row]));

const frameCache = new Map();

/** The parsed frames of whatever data file this entity came from. */
export function framesFor(dataId) {
  if (frameCache.has(dataId)) return frameCache.get(dataId);
  const row = byId.get(dataId);
  const frames = row ? load(row.file).frames : null;
  frameCache.set(dataId, frames);
  return frames;
}

const headerCache = new Map();

/** A fighter's data-file header (walking, running, jump and dash speeds), by name. */
export function headerFor(name) {
  const key = name?.toLowerCase();
  if (!headerCache.has(key)) {
    const row = index.find((r) => r.type === 0 && r.character?.toLowerCase() === key);
    headerCache.set(key, row ? load(row.file).header ?? null : null);
  }
  return headerCache.get(key);
}

/**
 * The derived fighting profile for a live fighter, by name in any case. Keyed
 * as stored, 'louisEX' was never found for the live 'LouisEX', so a Louis who
 * had shed his armour had no reach, no swing and no move list.
 */
const profileKey = new Map(Object.keys(profiles).map((k) => [k.toLowerCase(), k]));
export const profileFor = (name) => profiles[profileKey.get(name?.toLowerCase())] ?? null;

/** The profile of the fighter in data file `dataId`, as `framesFor` finds the file. */
export const profileById = (dataId) => profileFor(byId.get(dataId)?.character);

/** Frame states that mean the fighter cannot act on input right now. */
export const BUSY_STATES = new Set([11, 12, 14, 16]); // injured, falling, lying, dizzy
/** What `doing` calls a fighter reeling from a hit (states 11, 12, 16). */
export const REELING = new Set(['staggered', 'falling', 'dizzy']);
