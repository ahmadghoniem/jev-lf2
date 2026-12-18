// The stop distance of "close the distance" is the harness's choice (live: shooting range 150/270, or the enemy's
// punch reach + 40; src/executor/actions.mjs closeStopAt), not the game's. Every data builder draws one per board so the
// student reads the printed number instead of memorising the live one (L19, the owner 12-18: "agreed"; "for example
// 90 to 300"). The draw is fixed by the board's fighters, our position and the stage, so the two sides of a pair,
// built from one moment, get the same stop.
export const STOP_MIN = 90;
export const STOP_MAX = 300;

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function drawnStop(arena) {
  if (!arena?.me || arena.closeStop != null) return arena;
  const key = `${arena.me.name}|${arena.threats?.[0]?.name ?? ''}|${Math.round(arena.me.x ?? 0)}|${Math.round(arena.me.z ?? 0)}|${arena.stageWidth ?? ''}`;
  return { ...arena, closeStop: STOP_MIN + (hash(key) % (STOP_MAX - STOP_MIN + 1)) };
}
