// mirrored.mjs: a saved moment seen from the other side. The enemy becomes "me" and our fighter the enemy, with the same places, frames, HP
// and MP. The owner, 12-30: "you use the enemy examples towards us as a refernce doesn't need to be us who's doing the move".
// Clean the arena first (history.mjs savedArena) and ask with `tick: null`, so the camera and the thrown mark are not read again for
// the wrong fighter. His speed trends are not logged for our side, so they read 0; keep him nearer than 250, where both are on camera.
import { doing } from '../src/state/arena.mjs';
import { LINE_Z } from '../src/state/bot.mjs';

const RELATIVE = ['dx', 'dz', 'dy', 'gap', 'zGap', 'yGap', 'range', 'side', 'infront', 'aligned', 'onScreen', 'doing', 'vulnerable', 'helpless', 'zClosing', 'xClosing', 'xComing', 'zSpeed'];
const HELPLESS = new Set(['broken_guard', 'caught', 'frozen', 'drinking', 'throwing', 'casting']);

// Null with a shot in play, a weapon in a hand or a third fighter. Weapons lying on the ground come along, seen from his place.
export function mirrored(arena) {
  if (arena.threats.length !== 1 || arena.allies?.length || arena.energy?.length || arena.ownEnergy?.length || arena.held || arena.threats[0].held
    || arena.items?.some((i) => i.inFlight || i.carried || i.hostile)) return null;
  const me = { ...arena.threats[0], thrown: false }; for (const k of RELATIVE) delete me[k];
  const him = arena.me, dx = him.x - me.x, dz = him.z - me.z, dy = him.y - me.y, his = doing(him);
  const foe = { ...him, dx, dz, dy, gap: Math.abs(dx), zGap: Math.abs(dz), yGap: Math.abs(dy), range: Math.hypot(dx, dz), side: dx >= 0 ? 'right' : 'left',
    infront: (dx >= 0) === (me.facing === 'right'), aligned: Math.abs(dz) <= LINE_Z, onScreen: true, doing: his,
    vulnerable: HELPLESS.has(his) || his === 'recovering', helpless: HELPLESS.has(his), zClosing: 0, xClosing: 0, xComing: 0, zSpeed: 0 };
  const items = (arena.items ?? []).map((i) => { const x = i.x - me.x, z = i.z - me.z, y = i.y - me.y;
    return { ...i, dx: x, dz: z, dy: y, gap: Math.abs(x), zGap: Math.abs(z), yGap: Math.abs(y), range: Math.hypot(x, z), side: x >= 0 ? 'right' : 'left', infront: (x >= 0) === (me.facing === 'right'), aligned: Math.abs(z) <= LINE_Z }; });
  return { ...arena, me, threats: [foe], items, flying: [], nearest: foe.gap };
}
