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

