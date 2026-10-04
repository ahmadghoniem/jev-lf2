/**
 * The game's own CPU, written down.
 *
 * Everything here was read out of `px.js` rather than guessed. `TI2f(manager,
 * fighter)` is the per-frame CPU decision, `Cr0f(...)` is its move chooser, and
 * `we(tag, n)` is the deterministic noise it uses in place of `Math.random`, so
 * a CPU plays the same fight twice. The numbers below are the thresholds those
 * functions use, which makes them the game's own definition of "level with the
 * enemy", "close enough to hit" and "time to step off the line" — a better base
 * than anything tuned by eye against a handful of runs.
 *
 * They are kept here, next to the provenance, so a re-tune is one edit and the
 * reasoning does not have to be re-derived from a minified bundle.
 */

export const BOT = {
  // --- walking to a destination (TI2f)
  // The two axes are corrected independently and each has a dead zone: the
  // sideways key stops within X_DEADZONE of the target x, the depth key within
  // Z_DEADZONE of the target z.
  X_DEADZONE: 6,
  Z_DEADZONE: 3,

  // --- where to stand to hit without being hit (px.js TI2f)
  // A hit connects while the depth gap is under the attack's zwidth, 16 when
  // the data leaves it unset (px.js). The CPU starts its own attacks only
  // within 5 of depth and blocks only within 9. So Jev aims
  // AIM_Z off the enemy's line: his hits land, and the CPU neither swings,
  // throws nor blocks. In the Henry v Rudolf runs, 170-300 away cost 39 hp
  // per 100 ticks on Rudolf's line and 11 when 5 or more off it.
  HIT_Z: 16,
  AIM_Z: 11,
  AIM_MIN_Z: 9,
  AIM_MAX_Z: 13,
  // A ranged special aimed on the enemy's line (actions.mjs `aimedAttack`)
  // starts, and its last key is pressed, only when the enemy will still be
  // this near our depth when the move fires. Freeze's ice column at the cast
  // frame, games 2026-10-02T21 to 10-04: 0-4 off the line landed 6 of 10,
  // 5-9 off 1 of 3, 10+ off 1 of 6; with only AIM_MIN_Z checked, the enemy
  // walked to 11-16 off during the keys (note 2026-10-04: "keeps firing it
  // off by a few pixels from the enemy's lane").
  ON_LINE_Z: 4,

  // --- a weapon worth answering (TI2f)
  // The CPU steps off the line of a projectile inside DODGE_X of it and DODGE_Z
  // of its depth. It does so for only three objects (John's ball, Firen's
  // ground flame, Freeze's column); we use the same box for every thrown weapon.
  DODGE_X: 150,
  DODGE_Z: 25,

  // --- firing bands (Cr0f)
  // The CPU's ranged moves start at 100 away; its mid-range ones reach 160.
  RANGED_MIN_X: 100,
  MID_X: 160,

  // --- blocking (TI2f)
  // The block holds for BLOCK_COMMIT_FRAMES and re-decides after a rest. It is
  // a parry with a cooldown, never a wall.
  BLOCK_COMMIT_FRAMES: 10,
  BLOCK_REST_FRAMES: 8,

  // --- difficulty and flinches (TI2f)
  // `J` is the CPU's difficulty and these terms scale with it. The movement
  // flinches are `1/(35+d)`: a direction key dropped for a tick now and then so
  // the walk is not a metronome. Ours uses the same shape at level 1.
  HESITATION_BASE: 35,
  HESITATION_PER_LEVEL: 20,
};

/**
 * How far a bare-handed hit reaches, for deciding when to press attack: the
 * best melee move's reach, or the plain attack's when that is further. Deep's
 * best melee is a jump into a hit measured at 3, which would have held his
 * punch until he touched the enemy (its punch reaches 28). Shared by the
 * executor and the option text, so what Jev is told a run attack does inside
 * this reach is what the executor does. A special's first hit counts
 * (`hitReach`), not the ground it covers while hitting: Woody's tiger dash
 * sweeps 272 but reaches 31 from where it starts to swing.
 */
export const meleeReach = (profile) => {
  const best = profile?.bestMelee?.hitReach ?? profile?.bestMelee?.reach;
  const basic = profile?.basicAttack?.kind === 'melee' ? profile.basicAttack.reach : null;
  return (best == null && basic == null) ? 45 : Math.max(best ?? 0, basic ?? 0);
};

/** Where a fighter that can shoot wants to stand: just inside its firing band. */
export const STANDOFF_X = BOT.RANGED_MIN_X + 50;

/**
 * Ticks between the presses of a sequence. The game's special reader goes by
 * the order of presses and has no timeout (see `comboReader`), so presses only
 * need to land in different frames. At 5 a three-press special took 11 ticks,
 * and in the 2026-09-24 on/off games a quarter of the ticks spent on specials
 * that never fired were a sequence cut off partway.
 */
export const PRESS_EVERY = 2;

/**
 * The share of a shot's reach it is fired within. Henry's arrows (reach 450)
 * hit 35-45% of the time from under 270 and 0-30% from further out in most
 * series; fired at 400 and more they reach an enemy that has time to step
 * off (notes 2026-09-23T18-38-06 tick 417, 2026-10-04T19-52-26 tick 527:
 * "shouldn't fire at the tip of his arrow range"; scratch/arrow-distance.mjs).
 */
export const SHOT_REACH_SHARE = 0.6;

/**
 * The stand-off for a fighter whose ordinary attack is a shot with a measured
 * reach: well inside that reach rather than the generic 150, where Henry,
 * whose arrow carries 450, walked in to within a few ticks of Rudolf's stars.
 */
export function standoffOf(profile) {
  if (!profile?.hasRanged) return 0;
  const reach = profile.basicAttack?.kind === 'ranged' ? profile.basicAttack.range : null;
  return reach ? Math.max(STANDOFF_X, Math.round(reach * SHOT_REACH_SHARE)) : STANDOFF_X;
}

/** A run is only worth offering once walking would be slow: beyond the band. */
export const RUN_IN_MIN_X = 200;

/** Nearer than this a dash overshoots: it carries about 150 before the swing lands. */
export const DASH_MIN_GAP = 120;

/** Walking away is worth upgrading to a run inside melee range. */
export const RUN_OUT_MAX_X = BOT.MID_X;

/** The divisor of the "drop the key for a tick" flinch, as the CPU computes it. */
export const hesitation = (level = 1) => BOT.HESITATION_BASE + BOT.HESITATION_PER_LEVEL * level;

/**
 * The CPU's noise generator, copied so our flinches are deterministic too.
 * `we(tag, n)` returns a number in `[0, n)`; `0` is the branch the CPU treats as
 * "flinch now". The real one keeps a noise table and two counters and mixes
 * them, which is reproduced here.
 */
export function createNoise(seed = 1) {
  const table = new Int32Array(3000);
  let x = seed >>> 0;
  for (let i = 0; i < table.length; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    table[i] = x >>> 5;
  }
  let el = 0;
  let bl = 0;
  return (n) => {
    if (n <= 0) return 0;
    el = (el + 1) % 1234;
    bl = (bl + 1) % 3000;
    return (table[bl] + el) % n;
  };
}
