// One press plan for specials and follow-ups, shared by the executor and the
// training graders (council lf2-r9 build list step 3).
//
// A key sequence types as groups of simultaneously-pressed keys. A 3-key combo
// (Defend + direction + key) types as Defend+direction, then the last key one
// tick later (the owner, 12-08), unless the fighter's block-start frame (110)
// does not take that combo (from frame data), in which case it types in one
// tick. Every press after the entry key keeps PRESS_EVERY spacing. Follow-ups
// type their link key the same way.

import { PRESS_EVERY } from '../state/bot.mjs';
import { takesCombo } from '../lf2data/frames.mjs';
import { framesFor } from '../lf2data/tables.mjs';

const BLOCK_START_FRAME = 110;

// The engine's key names for each input combo, shared by the executor's
// stances and the training graders.
export const SPECIAL_SEQUENCE = {
  a: ['attack'],
  j: ['jump'],
  d: ['defend'],
  Fa: ['defend', 'forward', 'attack'],
  Ua: ['defend', 'up', 'attack'],
  Da: ['defend', 'down', 'attack'],
  Uj: ['defend', 'up', 'jump'],
  Fj: ['defend', 'forward', 'jump'],
  Dj: ['defend', 'down', 'jump'],
  ja: ['defend', 'jump', 'attack'],
};

const DIRECTIONS = new Set(['forward', 'up', 'down']);

const COMBO_LETTER = { up: 'U', down: 'D', forward: 'F', jump: 'j', attack: 'a' };
export function comboOf(seq) {
  if (seq.length < 3 || seq[0] !== 'defend') return null;
  return `${COMBO_LETTER[seq[1]]}${COMBO_LETTER[seq[2]]}`;
}

export function twoBeat(seq, entry, id = null) {
  const combo = comboOf(seq);
  if (entry !== 3 || !combo || !DIRECTIONS.has(seq[1])) return false;
  if (id == null) return true;
  const frames = framesFor(id);
  return !frames || takesCombo(frames, BLOCK_START_FRAME, combo);
}
export const headGroups = (seq, entry, id = null) => (twoBeat(seq, entry, id) ? 2 : 1);

export function pressGroups(seq, entry, id = null) {
  if (seq.length < 2) return seq.map((p) => [p]);
  const head = twoBeat(seq, entry, id) ? [seq.slice(0, 2), [seq[2]]] : [seq.slice(0, entry)];
  return [...head, ...seq.slice(entry).map((p) => [p])];
}

// Tick of the step counter at which group i is pressed.
export const pressTick = (groups, heads, i) =>
  (heads > 1 && i > 0 ? 1 + (i - 1) * PRESS_EVERY : i * PRESS_EVERY);

// Steps from the first press until the plan is done typing.
export const pressSpan = (groups, heads) =>
  (heads > 1 ? pressTick(groups, heads, groups.length - 1) + 1 : groups.length * PRESS_EVERY);

// Which group to press at step-counter value step, or -1 on a gap tick.
export const atPress = (groups, heads, step) => {
  if (heads <= 1) return step % PRESS_EVERY === 0 ? step / PRESS_EVERY : -1;
  if (step === 0) return 0;
  return (step - 1) % PRESS_EVERY === 0 ? 1 + (step - 1) / PRESS_EVERY : -1;
};

// The full plan for one key sequence: press groups plus the timing above.
export function pressPlan(seq, entry = seq.length, id = null) {
  const groups = pressGroups(seq, entry, id);
  const heads = headGroups(seq, entry, id);
  return {
    groups,
    heads,
    span: pressSpan(groups, heads),
    tickAt: (i) => pressTick(groups, heads, i),
    at: (step) => atPress(groups, heads, step),
  };
}

// Ticks to type follow-up keys after the entry key, one key per PRESS_EVERY,
// the same rhythm the executor's follow-up stance types them.
export const followUpSpan = (followUp) => (followUp?.length ?? 0) * PRESS_EVERY;
