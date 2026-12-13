// Reconstruct the reflex's own view of a logged tick, so a guard-refusal rule can be re-evaluated offline.
// `incoming` from src/executor/reflex.mjs is the exact function the reflex used (src/executor/reflex.mjs:10-29);
// feeding it a tick rebuilt from ticks.jsonl reproduces the swing target it saw. Read-only.
import { readFileSync } from 'node:fs';
import { framesFor, idFor, index } from '../../../../src/lf2data/tables.mjs';
import { incoming, GUARD_BREAK } from '../../../../src/executor/reflex.mjs';

const byName = new Map(index.map((r) => [r.character, r.id]));
export const lines = (f) => readFileSync(f, 'utf8').split('\n').filter(Boolean);
export const loadRuns = (list) => lines(list).map((d) => {
  let rows;
  try { rows = lines(`${d}/ticks.jsonl`).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); }
  catch { return { dir: d, rows: [] }; }
  return { dir: d, rows };
});

// rows: ticks.jsonl records. The logged threat already carries dx/dz/dy/frame/waiting/facing; add id and the
// derived gap/zGap `incoming` reads. The held-weapon lookup needs the item's data id (tables.mjs `idFor`).
export const arenaAt = (row) => ({
  me: { ...row.me, id: row.me?.id ?? idFor('John') },
  threats: (row.threats ?? []).map((t) => ({
    ...t, id: t.id ?? idFor(t.name), gap: Math.abs(t.dx ?? 0), zGap: Math.abs(t.dz ?? 0), dy: t.dy ?? 0,
  })),
  items: (row.items ?? []).map((it) => ({ ...it, id: it.id ?? byName.get(it.name) ?? null }))
    .filter((it) => it.id != null),
});

export function incomingAt(row) {
  try { return incoming(arenaAt(row)); } catch { return null; }
}

// The pre-142c3d6 guard test for swings: blockable guard cost (<=60) and the worn-guard sum still at or below 30
// after the ticks until contact (src/executor/reflex.mjs swingBlockWorks, before commit 142c3d6).
export function oldSwingBlockWorks(me, threat) {
  const bdefend = threat?.bdefend ?? 0;
  return bdefend <= 60 && Math.max(0, (me.guard ?? 0) - threat.ticks) + bdefend <= GUARD_BREAK;
}

// bdefend of a move's current frame, the way the reflex's `bdefendOf` computes it (max over the itr boxes the swing
// runs into, from this frame along `next`). Used to test a hit receipt's move directly.
export function bdefendFromFrames(dataId, frame) {
  const frames = framesFor(dataId) ?? {};
  const boxes = (f) => (f?.itr ?? []).filter((i) => i.kind === 0 || i.kind === 9);
  let most = 0, found = false;
  const take = (f) => { for (const i of boxes(f)) { found = true; most = Math.max(most, i.bdefend ?? 0); } };
  if (frame == null) for (const f of Object.values(frames)) take(f);
  else for (let k = frame, seen = new Set(); frames[k] && !seen.has(k); k = Math.abs(frames[k].next)) { seen.add(k); take(frames[k]); }
  return found ? most : 16;
}
