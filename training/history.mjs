import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { index, framesFor } from '../src/lf2data/tables.mjs';
import { cameraAt, outsideBy } from './camera.mjs';

const RUNS = fileURLToPath(new URL('../runs/', import.meta.url));
const idOf = new Map(index.filter((r) => r.type === 0).map((r) => [r.character, r.id]));
const throwFrame = (name, frame) => (framesFor(idOf.get(name))?.[frame]?.cpoint ?? [])
  .some((c) => c.kind === 1 && (c.throwvx || c.throwinjury > 0));

let cached = { run: null, ticks: new Set() };
export function thrownTicks(run) {
  if (cached.run === run) return cached.ticks;
  const out = new Set(); const p = `${RUNS}/${run}/ticks.jsonl`;
  if (existsSync(p)) {
    const ts = [];
    for (const l of readFileSync(p, 'utf8').split('\n')) { if (!l) continue; try { ts.push(JSON.parse(l)); } catch {} }
    for (let i = 1; i < ts.length; i++) {
      if (ts[i - 1].me?.doing !== 'caught' || ts[i].me?.doing !== 'falling') continue;
      if (![ts[i - 2], ts[i - 1], ts[i]].some((t) => (t?.threats ?? []).some((e) => throwFrame(e.name, e.frame)))) continue;
      for (let j = i; j < ts.length && ts[j].me?.doing === 'falling'; j++) out.add(ts[j].tick);
    }
  }
  cached = { run, ticks: out };
  return out;
}

// The live balls of each tick, as the tick log lists them. Only ticks that were logged are in the map.
let balls = { run: null, ticks: new Map() };
function liveBalls(run) {
  if (balls.run === run) return balls.ticks;
  const out = new Map(); const p = `${RUNS}/${run}/ticks.jsonl`;
  if (existsSync(p)) {
    for (const l of readFileSync(p, 'utf8').split('\n')) {
      if (!l) continue;
      let t; try { t = JSON.parse(l); } catch { continue; }
      if (t.tick != null) out.set(t.tick, new Set((t.energy ?? []).map((e) => e.slot)));
    }
  }
  balls = { run, ticks: out };
  return out;
}

// Balls the game had already finished stayed in the asks: ours until 12-22 (findings.md F32), the enemy's until 12-28. One sits at
// frame 0 and is missing from the tick log; in 1,087 saved games such a ball was still finished at the next ask in
// 268,145 of 269,790 cases (99.4%), and the rest are new balls in the same slot (scratch/gone-rule5.mjs).
// The saved on-camera flag was a guess that was wrong in a quarter of its "off" cases (F62), so it is read again here.
// Nearer than 250 he is always on it: the camera's near edge is never closer than 267 to us once it has settled.
// Without a tick the arena is a builder's own edit and keeps the flag it was given.
function markCamera(run, arena, tick) {
  if (tick == null) return;
  for (const t of arena?.threats ?? []) {
    const out = Math.abs(t.x - arena.me.x) < 250 ? null : outsideBy(cameraAt(run, tick, arena.stageWidth), t.x);
    t.onScreen = !(out > 0);
  }
}

export function dropGone(run, arena, tick) {
  if (arena?.me) markCamera(run, arena, tick);
  const lists = ['ownEnergy', 'energy'].filter((k) => arena?.[k]?.some((e) => e.frame === 0));
  if (!lists.length) return arena;
  const live = liveBalls(run).get(Number(tick));
  if (live) for (const k of lists) arena[k] = arena[k].filter((e) => e.frame !== 0 || live.has(e.slot));
  return arena;
}

// A logged arena as today's code would read it: marks a thrown fall and leaves out our finished balls.
export function savedArena(run, arena, tick) {
  dropGone(run, arena, tick);
  if (arena?.me && arena.me.thrown == null && tick != null) {
    arena.me.thrown = framesFor(arena.me.id)?.[arena.me.frame]?.state === 12 && thrownTicks(run).has(Number(tick));
  }
  return arena;
}
