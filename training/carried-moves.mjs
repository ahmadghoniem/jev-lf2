// carried-moves.mjs: where a move that carries the fighter puts him, tick by tick, and whether its hit boxes touch an enemy on the way.
// Used by build-flips-reach.mjs (`move_never_touches`, `leap_at_jumper`). Checked against the saved games by scratch/final-1230/reach-proof*.mjs
// and reach-leaphits.mjs.
//
// One game tick, as the logged positions show it: the frame's dvx and dvy are applied, he moves, gravity (1.7) or ground friction (1) follows,
// then the frame's clock advances. So a frame's dvy counts once for every tick the frame lasts, and its dvx is a speed he is brought up to. The move's
// first tick already moves him. The stage ends stop him. A strike that stays in the air waits there for its second Attack (Davis's
// and Deep's leap), which our executor presses on the first tick it can. `hold` presses it that many ticks later.
import { framesFor } from '../src/lf2data/tables.mjs';
import { contacts, flight, spawnOf } from './engine-targets.mjs';

const strikesOnAttack = (f) => f.wait >= 10 && f.transitions?.a > 0;
const FLAME = 211;
// A move that runs for as long as he has MP (Firen's fire run, Dennis's whirlwind kick) has no fixed path and is not for this.
const GRAVITY = 1.7, MAX_TICKS = 150;

// `path`: the ticks of the move from its first one on, [{ tick, id, frame, dir, x, y, z }], tick 0 the first one the log shows. `hitters`: the
// same with the fire he lays. `slide` is the speed he still has along the move from walking or blocking.
export function carriedPath(id, entry, { x = 0, y = 0, z = 0, dir = 1, slide = 0, hold = 0, stageWidth = Infinity } = {}) {
  const frames = framesFor(id), out = [];
  let at = entry, waited = 0, vx = slide, vy = 0;
  for (let tick = 0; tick < MAX_TICKS && frames[at]; tick++) {
    if (tick && strikesOnAttack(frames[at]) && waited >= hold) { at = frames[at].transitions.a; waited = 0; }
    const f = frames[at];
    if (f.dvx > 0 && f.dvx < 500) vx = Math.max(vx, f.dvx);
    else if (f.dvx < 0) vx = Math.min(vx, f.dvx);
    vy += f.dvy ?? 0;
    x = Math.min(Math.max(x + dir * vx, 0), stageWidth); y = Math.min(0, y + vy);
    if (y < 0) vy += GRAVITY; else { vy = 0; vx = Math.sign(vx) * Math.max(0, Math.abs(vx) - 1); }
    if (y === 0 && out.at(-1)?.y < 0) break;
    if (++waited > f.wait) {
      if (!(f.next > 0 && f.next < 999) || !frames[f.next]) break;
      at = f.next; waited = 0;
    }
    out.push({ tick, id, frame: frames[at], waited, dir, x, y, z });
  }
  // The fire he sets off or leaves behind (Firen's explosion) stands where it was laid and hits from there.
  const laid = out.flatMap((s, i) => (s.frame === out[i - 1]?.frame ? [] : s.frame.opoint ?? []).filter((op) => op.oid === FLAME && op.kind !== 2)
    .flatMap((op) => flight(spawnOf(s, op), s.tick, 0, stageWidth)));
  return { path: out, hitters: [...out, ...laid].sort((a, b) => a.tick - b.tick) };
}

// The ticks on which a hit box of the move touches the enemy. `foeAt(tick)` gives his { id, frame, dir, x, y, z } on that tick, or null.
// `spare` widens every hit box by that much along the stage and up and down, so an empty answer means he was missed by at least that.
// With his height unknown (y null) only the place along the stage counts.
export function touches(hitters, foeAt, spare = 0) {
  const wide = (f) => (spare ? { ...f, itr: (f.itr ?? []).map((b) => ({ ...b, x: b.x - spare, y: b.y - spare, w: b.w + 2 * spare, h: b.h + 2 * spare })) } : f);
  return hitters.filter((s) => { const foe = foeAt(s.tick); return foe?.frame && contacts({ ...s, frame: wide(s.frame) }, foe, foe.y == null).length > 0; }).map((s) => s.tick);
}
