import { framesFor } from '../lf2data/tables.mjs';
import { damagingItr } from '../lf2data/frames.mjs';
import { F } from '../state/fields.mjs';

const MOVED = 0.5;

const harmCache = new Map();
function canHurt(id) {
  if (!harmCache.has(id)) {
    harmCache.set(id, Object.values(framesFor(id) ?? {}).some((f) => damagingItr(f).length > 0));
  }
  return harmCache.get(id);
}

export function createCoverage() {
  const kinds = new Map();
  const last = new Map();
  return {
    observe(live, arena, tick) {
      if (!arena) return;
      const read = new Set([arena.me, arena.held, ...arena.threats, ...arena.allies,
        ...(arena.items ?? []), ...(arena.energy ?? [])].filter(Boolean).map((e) => e.slot));
      for (const e of live) {
        const key = `${e.type}/${e.name}`;
        const was = last.get(e.slot);
        last.set(e.slot, { key, x: e.x, y: e.y, z: e.z });
        const moved = was?.key === key && Math.hypot(e.x - was.x, e.y - was.y, e.z - was.z) > MOVED;
        if (!moved || read.has(e.slot) || (e.type === 0 && e[F.hp] <= 0)) continue;
        let k = kinds.get(key);
        if (!k) {
          k = { type: e.type, name: e.name, id: e.id, hurts: canHurt(e.id), ticks: 0, ours: 0, firstTick: tick };
          kinds.set(key, k);
        }
        k.ticks++;
        if (e[F.team] === arena.me.team) k.ours++;
      }
    },
    report() {
      const blind = [];
      const ignored = [];
      for (const k of kinds.values()) {
        const row = { type: k.type, name: k.name, id: k.id, ticks: k.ticks, firstTick: k.firstTick };
        if (k.hurts && k.ours < k.ticks) blind.push({ ...row, notOurs: k.ticks - k.ours });
        else ignored.push({ ...row, why: !k.hurts ? 'no damaging hitbox' : 'our own' });
      }
      return { blind: blind.sort((a, b) => b.ticks - a.ticks), ignored };
    },
  };
}
