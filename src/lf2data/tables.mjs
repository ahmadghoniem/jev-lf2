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

/**
 * Data ids of the objects a fighter's own frames throw out (an `opoint` of
 * kind 1): Henry's arrows, Rudolf's stars. Kind 2 puts a weapon in the hand,
 * as Freeze's ice sword, which is a weapon like any other once dropped. Read
 * once, on first use, from every fighter file.
 */
let spawned = null;
export function spawnedByFighters() {
  if (spawned) return spawned;
  spawned = new Set(index.filter((row) => row.type === 0)
    .flatMap((row) => Object.values(load(row.file).frames))
    .flatMap((frame) => frame.opoint ?? []).filter((o) => o.kind === 1).map((o) => o.oid));
  return spawned;
}

const frameCache = new Map();

/** The parsed frames of whatever data file this entity came from. */
export function framesFor(dataId) {
  if (frameCache.has(dataId)) return frameCache.get(dataId);
  const row = byId.get(dataId);
  const frames = row ? load(row.file).frames : null;
  frameCache.set(dataId, frames);
  return frames;
}

/**
 * Where the fighter stands in a frame, in the frame's own units: its centerx,
 * or the data file's default_centerx when the frame gives none, as px.js
 * reads it (each frame starts from the default before its own fields). Most
 * walking frames give none; read as 0 there, the dizzy grab's catch box sat
 * 44 too far ahead (2026-10-13).
 */
const centreCache = new Map();
export function centreX(dataId, frame) {
  if (frame?.centerx != null) return frame.centerx;
  if (!centreCache.has(dataId)) {
    const row = byId.get(dataId);
    centreCache.set(dataId, (row ? load(row.file).header?.default_centerx : null) ?? 0);
  }
  return centreCache.get(dataId);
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

/** The derived fighting profile for a live fighter, keyed the way it is stored. */
export const profileFor = (name) => profiles[name?.toLowerCase()] ?? null;

/** Frame states that mean the fighter cannot act on input right now. */
export const BUSY_STATES = new Set([11, 12, 14, 16]); // injured, falling, lying, dizzy
