/**
 * The obfuscated field names, in one place.
 *
 * Every one of these was settled from a recorded match rather than guessed
 * (scripts/classify-fields.mjs, scripts/watch-fields.mjs). They are behind a normaliser so a
 * rebuild of the game that renames them costs one edit here and nothing else.
 */

export const F = {
  hp: 'qe',       // falls on a hit, regrows toward darkHp, negative once knocked out
  darkHp: '$e',   // the ceiling hp regrows toward; never rises
  mp: 'je',       // rises on its own, spent in chunks
  hpMax: 'Ke',    // a constant 500
  frame: 'Ts',    // current frame id
  waiting: 'waiting', // ticks elapsed in that frame
  facing: 'As',   // flips with direction of travel
  team: 'group',
  human: 'bo',
  // The guard meter, px.js `h3`: a blocked hit adds its bdefend, a clean hit
  // sets it to 45, and it falls by one a tick. A blocked hit that takes it over
  // 30 breaks the guard (frame 112).
  guard: 'h3',
  // The hold's timer, px.js `i3`: 300 at the catch, less each catching frame's decrease a tick; on the idle grip (121)
  // a timer under 0 ends the hold (engine-proofs H1; housekeeping A11).
  holdTimer: 'i3',
  // The fall meter, px.js `Xo`: a hit adds its fall value (20 if none), and past 60 the fighter falls, past 40 it is
  // dizzy (set to 60), past 20 hurt 2 (set to 40), else hurt 1 (set to 20). It falls by one a tick outside hit freeze.
  fall: 'Xo',
  // The height speed, px.js `Xs`: each tick the height (below 0 in the air) moves by it, then 1.7 is added to it
  // while the fighter is still off the ground. Read since 2026-11-08, for when a fighter in the air lands.
  vy: 'Xs',
  // The game's own record of the last five presses (px.js `P3`, pushed by
  // `eg` once per new press): 9 Defend, 0 Jump, 5 Attack, 8 Up, 2 Down,
  // 4 Left, 6 Right. The team shouts were read from its last four (off in the game since 2026-11-07).
  keyHistory: 'P3',
  // Who holds a weapon, as the game itself records it (px.js, the pick-up and
  // drop code): on a pick-up the weapon's `dh` goes negative (-1, -4 for a
  // heavy one) and its `e3` is set to the holder's pool index; a throw, drop
  // or hit sets `dh` back to 0. `e3` is not cleared on release, so it only
  // means something while `dh` is negative.
  held: 'dh',
  holder: 'e3',
  // Landing HP loss owed on a fall (px.js `A3`): +30 from a throw (saved by a
  // flip), -20 from Henry's flute lift (no flip can start while `A3 < 0`).
  landingLoss: 'A3',
  // Rudolf's transform (px.js): `Mu` is his own data id while he plays the
  // fighter he caught, -1 otherwise; `ts` is the data id of the last fighter
  // he turned into, -1 before any such catch.
  turnedFrom: 'Mu',
  lastForm: 'ts',
};

/** The pool index of the fighter holding this weapon, null if loose, undefined if the build lacks the field. */
export const holderOf = (e) => (typeof e[F.held] !== 'number' ? undefined : e[F.held] < 0 ? e[F.holder] : null);

/**
 * The game's special-move readers (px.js `sg`, `hg`, `ag`, `og`, `ng`, `rg`,
 * `lg`, `cg`, `dg`), one per combo, by their direction and last key. Each
 * holds a stage: 0 idle, 1 after Defend, 2 after the direction, 3 after the
 * last key, waiting for a frame that has the move.
 */
const READERS = {
  Dh: 'right+attack', Vh: 'left+attack', Eh: 'up+attack', wh: 'down+attack',
  mh: 'right+jump', Sh: 'left+jump', Fh: 'up+jump', bh: 'down+jump', yh: 'jump+attack',
};

/** MP has no max field in the pool; `je` was seen at 505 while `Ke` is 500. */
export const MP_CAP = 500;

/**
 * MP refill per second at a given HP. px.js adds `1 + floor((500 - hp) / 100)`
 * per refill step, about ten steps a second: measured 10/s above 400 HP, 20/s
 * at 301-400, 30/s at 201-300. A hurt fighter refills faster.
 */
export const mpRegenPerSecond = (hp) => 10 * (1 + Math.floor((500 - Math.min(500, Math.max(0, hp))) / 100));

/** A fighter in our own vocabulary, with the raw entity kept for the log. */
export const readFighter = (e) => ({
  slot: e.slot,
  name: e.name,
  id: e.id,
  x: e.x, y: e.y, z: e.z,
  hp: e[F.hp],
  darkHp: e[F.darkHp],
  hpMax: e[F.hpMax],
  mp: e[F.mp],
  frame: e[F.frame],
  waiting: e[F.waiting],
  facing: e[F.facing] === 0 ? 'right' : 'left',
  team: e[F.team],
  human: e[F.human] === true,
  alive: e[F.hp] > 0,
  guard: e[F.guard] ?? 0,
  holdTimer: e[F.holdTimer] ?? null,
  fall: e[F.fall] ?? null,
  vy: e[F.vy] ?? null,
  keyHistory: e[F.keyHistory] ?? null,
  lifted: (e[F.landingLoss] ?? 0) < 0,
  // Thrown: px.js sets A3 to +30 on a throw and takes it on landing unless the fighter flips (scratch/throw-flip-test.mjs,
  // 2026-11-11). In the logs, 32 of 32 thrown falls that stayed down lost 25 HP; most flips lost none (2026-11-25).
  thrown: (e[F.landingLoss] ?? 0) > 0,
  turnedFrom: e[F.turnedFrom] >= 0 ? e[F.turnedFrom] : null,
  lastForm: e[F.lastForm] >= 0 ? e[F.lastForm] : null,
  readers: Object.fromEntries(Object.entries(READERS).map(([k, combo]) => [combo, e[k] ?? 0])),
});
