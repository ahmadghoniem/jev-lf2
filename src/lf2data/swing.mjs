import { framesFor } from './tables.mjs';

/**
 * B5 (housekeeping-1202.md, open-issues #15): a held weapon's swing from the fighter's weapon-attack frames (20 on,
 * normal_weapon_atck): the tick its wpoint starts attacking, how long it attacks, and its reach, the wpoint ahead of
 * the centre plus the weapon frame's own box. Freeze's ice sword hits on frame 22, 4 ticks after the keys, for 2.
 */
export function swingSpan(id, weaponId, entry = 20) {
  const frames = framesFor(id), wf = framesFor(weaponId) ?? {};
  if (!frames?.[entry]) return null;
  let tick = 0, start = null, end = null, reach = 0;
  const seen = new Set();
  for (let f = entry, n = 0; n < 24 && frames[f] && !seen.has(f); n++) {
    seen.add(f);
    const frame = frames[f];
    const dur = (typeof frame.wait === 'number' ? frame.wait : 0) + 1;
    const wp = (frame.wpoint ?? []).find((w) => w.kind === 1 && (w.attacking ?? 0) > 0);
    if (wp) {
      if (start == null) start = tick;
      end = tick + dur;
      const box = Math.max(0, ...(wf[wp.weaponact]?.itr ?? []).map((it) => (it.x ?? 0) + (it.w ?? 0) - (wf[wp.weaponact].centerx ?? 0)));
      reach = Math.max(reach, Math.round((wp.x ?? 0) - (frame.centerx ?? 0) + box));
    } else if (start != null) break;
    tick += dur;
    const next = frame.next;
    if (typeof next !== 'number' || next <= 0 || next >= 999) break;
    f = next;
  }
  return start == null ? null : { hit: start, openTicks: end - start, reach };
}
