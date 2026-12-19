
import { framesFor } from '../lf2data/tables.mjs';
import { contactReach } from '../lf2data/frames.mjs';

export const BOT = {
  X_DEADZONE: 6,
  Z_DEADZONE: 3,

  HIT_Z: 16,
  AIM_MIN_Z: 9,
  AIM_MAX_Z: 13,
  ON_LINE_Z: 4,

  DODGE_X: 150,
  DODGE_Z: 25,

  RANGED_MIN_X: 100,
  MID_X: 160,

  BLOCK_COMMIT_FRAMES: 10,
  BLOCK_REST_FRAMES: 8,
};

// One number for the punch: the centre-to-centre contact of the basic punch
// (or the super punch where the fighter has no basic punch). Dash and run attacks
// keep their own travel-inclusive basis (meleeHitReach) for their swing point.
const punchOf = (profile) => {
  const moves = (profile?.moves ?? []).filter((m) => m.kind === 'melee' && !m.needsWeapon);
  return moves.find((m) => m.name === 'punch' && m.input === 'a')
      ?? moves.find((m) => m.name === 'super_punch' && m.input === 'a')
      ?? profile?.bestMelee ?? moves[0] ?? null;
};
export const meleeReach = (profile) => {
  const punch = punchOf(profile);
  return punch ? contactReach(punch) : 0;
};
export const meleeHitReach = (profile) => {
  const best = profile?.bestMelee?.hitReach ?? profile?.bestMelee?.reach;
  const basic = profile?.basicAttack?.kind === 'melee' ? profile.basicAttack.reach : null;
  return Math.max(best ?? 0, basic ?? 0);
};

const attackMove = (profile, t) => {
  const basic = profile?.basicAttack;
  if (basic?.kind !== 'melee') return null;
  const superPunch = profile.moves?.find((m) => m.name === 'super_punch' && m.input === 'a');
  const opened = t && framesFor(t.id)?.[t.frame]?.itr?.some((i) => i.kind === 6);
  return superPunch && opened ? superPunch : basic;
};

export const attackReach = (profile, t) => {
  const basic = profile?.basicAttack;
  if (basic?.kind !== 'melee') return meleeReach(profile);
  return contactReach(attackMove(profile, t) ?? basic);
};

export const RUN_SKID = 40;
export const RUN_START_ROOM = 120;

const STANDOFF_X = BOT.RANGED_MIN_X + 50;

export const PRESS_EVERY = 2;

const SHOT_REACH_SHARE = 0.6;

export function standoffOf(profile) {
  if (!profile?.hasRanged) return 0;
  const reach = profile.basicAttack?.kind === 'ranged' ? profile.basicAttack.range : null;
  return reach ? Math.max(STANDOFF_X, Math.round(reach * SHOT_REACH_SHARE)) : STANDOFF_X;
}

export const DASH_MIN_GAP = 120;

// How far off our line the state still says "on your line": the game's own hit depth, a hit needs |dz| < 16 (L19, the
// owner 12-18; was the executor's aim AIM_MAX_Z 13). The executor still aims inside AIM_MAX_Z.
export const LINE_Z = BOT.HIT_Z - 1;

// Ticks from Jump to Attack on a jump attack: the game takes Attack once the fighter is off the ground, 5 ticks after
// Jump for all ten base fighters (frames 210 and 211 wait 1 each, px.js `state == 4 && y < 0 && attack`). Was 7, the
// old burst's 220 ms (09-27); L19, the owner 12-19: "agreed". The executor and the option text share it.
export const JUMP_TO_ATTACK = 5;
