import { framesFor, headerFor } from '../lf2data/tables.mjs';
import { laneSpeed } from '../lf2data/frames.mjs';
import { BOT } from '../state/bot.mjs';

export function targetOf(arena, slot) {
  if (slot == null) return arena.threats?.[0] ?? null;
  return arena.threats?.find((t) => t.slot === slot) ?? null;
}

export function aimedArena(arena, slot) {
  const ts = arena.threats ?? [];
  if (slot == null || !ts.length || ts[0].slot === slot) return arena;
  const t = ts.find((x) => x.slot === slot);
  return t ? { ...arena, threats: [t, ...ts.filter((x) => x !== t)] } : arena;
}

export function steerLane(hold, arena, keys, slot) {
  const steers = laneSpeed(framesFor(arena.me.id)?.[arena.me.frame], headerFor(arena.me.name));
  const t = targetOf(arena, slot);
  if (!steers || !t) return hold;
  const { up, down } = keys;
  if (hold.includes(up) || hold.includes(down)) return hold;
  const dz = t.dz ?? 0;
  return dz > BOT.HIT_Z ? [...hold, down] : dz < -BOT.HIT_Z ? [...hold, up] : hold;
}
