/**
 * B2 (housekeeping-1202.md): steering and the held-loop stop follow the enemy the move was started at, by slot, not
 * whichever enemy is nearest now (`threats[0]`): with two enemies swapping order mid-run, the run, the dash sword, the
 * whirlwind kick and the fly crash turned to the other one. When that enemy is gone, nothing steers.
 */
import { framesFor, headerFor } from '../lf2data/tables.mjs';
import { laneSpeed } from '../lf2data/frames.mjs';
import { BOT } from '../state/bot.mjs';

/** The enemy at `slot`; with no slot recorded, the nearest; null when the slot's enemy is gone. */
export function targetOf(arena, slot) {
  if (slot == null) return arena.threats?.[0] ?? null;
  return arena.threats?.find((t) => t.slot === slot) ?? null;
}

/** The arena with the enemy at `slot` first among the threats (unchanged when it is first already, or gone). */
export function aimedArena(arena, slot) {
  const ts = arena.threats ?? [];
  if (slot == null || !ts.length || ts[0].slot === slot) return arena;
  const t = ts.find((x) => x.slot === slot);
  return t ? { ...arena, threats: [t, ...ts.filter((x) => x !== t)] } : arena;
}

/** Up or Down added toward the target's lane, for a move that steers along the lanes while it is held. */
export function steerLane(hold, arena, keys, slot) {
  const steers = laneSpeed(framesFor(arena.me.id)?.[arena.me.frame], headerFor(arena.me.name));
  const t = targetOf(arena, slot);
  if (!steers || !t) return hold;
  const { up, down } = keys;
  if (hold.includes(up) || hold.includes(down)) return hold;
  const dz = t.dz ?? 0;
  return dz > BOT.HIT_Z ? [...hold, down] : dz < -BOT.HIT_Z ? [...hold, up] : hold;
}
