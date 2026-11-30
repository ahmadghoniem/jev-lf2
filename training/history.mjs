/**
 * Facts about a logged moment that the judgement's arena never stored, read back from the run's tick log.
 *
 * `thrown`: live play reads it from px.js A3 > 0 (jev-harness/src/state/fields.mjs); logs before 2026-11-25 have no
 * A3. A fall counts as a throw when it starts straight out of `caught` while the holder plays a throw frame (a cpoint
 * of kind 1 with throwvx or throwinjury) on that tick or the two around it, and the moment is still inside that fall.
 * Checked on the last 700 runs (neon-plan/r4/peek/throws.mjs, 2026-11-25): 32 of 32 such falls that stayed down lost
 * 25 HP on landing, most flips none; the 5 caught-to-fall exits with no throw frame lost none.
 *
 *   import { markThrown } from './history.mjs';  markThrown(run, arena, tick);
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { index, framesFor } from '../jev-harness/src/lf2data/tables.mjs';

const RUNS = fileURLToPath(new URL('../jev-harness/runs/', import.meta.url));
const idOf = new Map(index.filter((r) => r.type === 0).map((r) => [r.character, r.id]));
const throwFrame = (name, frame) => (framesFor(idOf.get(name))?.[frame]?.cpoint ?? [])
  .some((c) => c.kind === 1 && (c.throwvx || c.throwinjury > 0));

let cached = { run: null, ticks: new Set() };
/** The ticks of a run on which our fighter was in a fall that a throw started. */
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

/** Sets arena.me.thrown from the tick log when the logged arena lacks it. Returns the arena. */
export function markThrown(run, arena, tick) {
  // Only a moment in a fall (frame state 12, arena.mjs BUSY_WORD) can be inside a throw, and only those pay for
  // reading the tick log. The state is read from the data, not `doing`, which would write the per-slot frame memory.
  if (arena?.me && arena.me.thrown == null && tick != null) {
    arena.me.thrown = framesFor(arena.me.id)?.[arena.me.frame]?.state === 12 && thrownTicks(run).has(Number(tick));
  }
  return arena;
}
