// Which saved moments a price pair may use (the lead, 12-30, from Neon's review). A price pair changes one number of a real moment and RAISES the
// move on the board that can pay, so the moment itself must be one the move suits; the 12-28 draft praised heals at 500 of 500 HP, swings far out
// of reach and shots at an enemy on the floor. One test for the four families: mp_unaffordable_special, heal_full_hp, louis_armour_hp,
// explosion_low_hp. `unsuited` returns why the moment does not suit the move, or null.
import { carriedPath, touches } from './carried-moves.mjs';
import { framesFor } from '../src/lf2data/tables.mjs';
import { BODY_HALF } from '../src/lf2data/frames.mjs';
import { doing } from '../src/state/arena.mjs';
import { BOT, LINE_Z } from '../src/state/bot.mjs';
import { incoming } from '../src/executor/reflex.mjs';

const DOWN = new Set(['falling', 'knocked_down', 'flipping', 'in_the_air', 'burning', 'dashing', 'caught']);
export const SHOT_NEAR = 80;      // closer, a shot does worse than his other picks (Davis's ball lost 49 HP there, his other picks 32)
export const HEAL_HP_MOST = 420;  // the heal gives back up to 100 HP
const CAST_ROOM = 150;            // the slow casts that do not hit (12-29 ticks, 0.4-1 s): sword, clones, invisibility, heal
const TELEPORT_FROM = 200;        // it lands 120 in front of him
const FIELD = 200, FIRE_RUN = 19;
const SWING_SOON = 8;             // a swing of his that lands within 8 ticks (0.3 s) comes before most moves are out
const ourField = (e) => e.id === FIELD && framesFor(FIELD)?.[e.frame]?.itr?.some((i) => i.kind === 9);

// Moves for several enemies: their price is taught by lowering them short of it, never by praise against one (the owner, 12-25).
export const forSeveral = (move) => move.fan > 1 || ['five_arrows', 'five_ninja_stars'].includes(move.name);

// Nothing of his is about to hit us, and he is on camera, visible and on his feet or helpless.
function calmEnough(a) {
  const foe = a.threats[0];
  if (foe.onScreen === false) return 'enemy off camera';
  if ((foe.blink ?? 0) < 0) return 'enemy invisible';
  const now = doing(foe);
  if (DOWN.has(now) || (foe.y ?? 0) < 0) return 'enemy falling, lying or in the air';
  if ([...(a.energy ?? []), ...(a.flying ?? []), ...(a.items ?? [])].some((o) => o.hostile && (o.closing || o.inFlight) && !o.passed)) return 'a shot of his is coming';
  if (incoming(a, { within: SWING_SOON })) return 'his swing is about to hit';
  return null;
}

// The move touches him where he stands: inside its reach plus his half width, on the line, and its own boxes meet his body on the way, so a leap
// that carries over him from too near does not count.
function swingTouches(move, a) {
  const { me, threats: [foe] } = a;
  if (foe.zGap >= BOT.HIT_Z || foe.gap > (move.reach ?? 0) + BODY_HALF) return false;
  if (move.form === 'shield' || move.effect === 'grab') return true;
  const dir = Math.sign(foe.dx) || (me.facing === 'right' ? 1 : -1);
  const { hitters } = carriedPath(me.id, move.entry, { x: me.x, z: me.z, dir, stageWidth: a.stageWidth ?? Infinity });
  const body = framesFor(foe.id)?.[foe.frame];
  if (!body?.bdy?.length) return false;
  const him = { id: foe.id, frame: body, dir: foe.facing === 'right' ? 1 : -1, x: foe.x, y: foe.y ?? 0, z: foe.z };
  return touches(hitters, () => him).length > 0;
}

// Louis's transform: his HP limit is what the pair tests, so only the enemy is checked here.
export function unsuited(move, a) {
  const { me, threats: [foe] } = a, calm = calmEnough(a);
  if (calm) return calm;
  if (move.effect === 'heal_self') {
    if (me.hp > HEAL_HP_MOST) return `our HP over ${HEAL_HP_MOST}`;
    return foe.gap < CAST_ROOM ? 'enemy too near for a slow cast' : null;
  }
  if (move.effect === 'transform') return null;   // nothing can hit him during its 73 ticks
  if (move.effect === 'teleport_to_enemy') return foe.gap < TELEPORT_FROM ? 'enemy near already' : null;
  if (['weapon', 'invisible', 'clone'].includes(move.effect)) return foe.gap < CAST_ROOM ? 'enemy too near for a slow cast' : null;
  // A field or ice column before him, or on him, stops a shot and hits or holds a fighter whose move carries him there (follow-ups too).
  const inTheWay = (o) => Math.sign(o.dx) === Math.sign(foe.dx) && Math.abs(o.dx) < foe.gap + BODY_HALF && Math.abs(o.dz ?? 0) < BOT.HIT_Z;
  if ([...(a.walls ?? []), ...(a.ownEnergy ?? []).filter(ourField)].some(inTheWay)) return 'a field or ice column in the way';
  if (move.kind === 'melee' || move.effect === 'grab') {
    if (move.form === 'shield' && (a.ownEnergy ?? []).some(ourField)) return 'a field of ours stands already';
    return swingTouches(move, a) ? null : 'enemy out of the swing';
  }
  if (move.kind !== 'ranged') return 'no rule for this move';
  if (foe.zGap > LINE_Z) return 'enemy off the line';
  // Fire, wind and blasts that stay near him: inside their area, no nearest distance.
  if (move.area) return foe.gap > move.area.front ? 'enemy out of its area' : null;
  if (move.form === 'charge') return foe.gap > SHOT_NEAR ? 'enemy too far for the fire run' : null;   // dealt 20 within 80, 4-9 farther (t9 games)
  if (foe.gap < SHOT_NEAR) return `a shot under ${SHOT_NEAR}`;
  if (move.range && foe.gap > move.range) return 'enemy out of range';
  if (doing(foe) === 'frozen' && move.name === 'icicle') return 'icicle at a frozen enemy';
  if (framesFor(foe.id)?.[foe.frame]?.state === FIRE_RUN) return 'a shot into his fire run';
  return null;
}
