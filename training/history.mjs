import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { index, framesFor } from '../jev-harness/src/lf2data/tables.mjs';

const RUNS = fileURLToPath(new URL('../jev-harness/runs/', import.meta.url));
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

export function markThrown(run, arena, tick) {
  if (arena?.me && arena.me.thrown == null && tick != null) {
    arena.me.thrown = framesFor(arena.me.id)?.[arena.me.frame]?.state === 12 && thrownTicks(run).has(Number(tick));
  }
  return arena;
}
