import { framesFor, headerFor } from '../src/lf2data/tables.mjs';

export const RUN_EDGE_SOURCE = [
  'px.js J6av @883505: stage width from the background and ordinary fighter x clamped to [0, width]',
  'px.js @820380 and @872386: running_speed sets each straight running step',
  '_res_bg/lf/bg_x3.txt: Lion Forest width 3200, an example of the background width stored as stageWidth',
];

// For an ordinary grounded fighter pressing straight away. Measure the
// step in world x as the game reports it (J6av floors its internal position).
// `nearRoom`: the most room behind him that still counts as the edge (0: right at the wall). `farRoom`: the least that counts as room.
export function runEdgeProof(arena, nearRoom = 0, farRoom = 200) {
  const { me, threats: [foe], stageWidth: width } = arena;
  if (!foe || arena.threats.length !== 1 || arena.held || arena.grip || arena.walls?.length
      || !me.alive || !foe.alive || me.blink || !Number.isInteger(me.slot)
      || me.slot < 0 || me.slot >= 20 || !Number.isInteger(me.team) || me.team === 5
      || me.y !== 0 || ![0, 1].includes(framesFor(me.id)?.[me.frame]?.state)
      || !Number.isInteger(width) || width <= 0 || !Number.isInteger(me.x)
      || me.x < 0 || me.x > width || !Number.isFinite(foe.x)) return null;
  const toward = Math.sign(foe.x - me.x);
  if (!toward || me.facing !== (toward > 0 ? 'right' : 'left')) return null;
  const dir = -toward;
  const step = headerFor(me.name)?.running_speed;
  if (!(step >= 1)) return null;
  const edge = dir > 0 ? width : 0;
  const room = Math.abs(edge - me.x);
  const atEdge = room <= nearRoom;
  if (!atEdge && Math.min(me.x, width - me.x) < Math.max(farRoom, step)) return null;
  const next = Math.max(0, Math.min(width, me.x + dir * step));
  return {
    atEdge, width, x: me.x, foeX: foe.x, edge, room, step, direction: dir > 0 ? 'right' : 'left',
    afterStepX: next, pixelsGainedAtLeast: Math.floor(Math.abs(next - me.x)),
  };
}
