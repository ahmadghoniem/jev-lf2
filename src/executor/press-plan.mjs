// One press plan for specials and follow-ups, shared by the executor and the
// training graders (council lf2-r9 build list step 3).
//
// A key sequence types as groups of simultaneously-pressed keys. A 3-key combo
// (Defend + direction + key) types as Defend+direction, then the last key one
// tick later (the owner, 12-08); every press after the entry key keeps the old
// PRESS_EVERY spacing. Follow-ups type their link key the same way.

import { PRESS_EVERY } from '../state/bot.mjs';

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

export const twoBeat = (seq, entry) => entry === 3 && !!comboOf(seq) && DIRECTIONS.has(seq[1]);
export const headGroups = (seq, entry) => (twoBeat(seq, entry) ? 2 : 1);

export function pressGroups(seq, entry) {
  if (seq.length < 2) return seq.map((p) => [p]);
  const head = twoBeat(seq, entry) ? [seq.slice(0, 2), [seq[2]]] : [seq.slice(0, entry)];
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
export function pressPlan(seq, entry = seq.length) {
  const groups = pressGroups(seq, entry);
  const heads = headGroups(seq, entry);
  return {
    groups,
    heads,
    span: pressSpan(groups, heads),
    tickAt: (i) => pressTick(groups, heads, i),
    at: (step) => atPress(groups, heads, step),
  };
}

// Ticks from the first key press until the entry key lands.
// A 3-key combo types as Defend+direction, then the last key one tick later
// (the owner, 12-08); every press after the entry key keeps PRESS_EVERY spacing.
// Graders use the same count as the executor's first trigger press.
export function entrySpan(seq, entry = seq.length) {
  const plan = pressPlan(seq, entry);
  return plan.tickAt(Math.min(entry, plan.groups.length) - 1) + 1;
}

// Ticks to type follow-up keys after the entry key, one key per PRESS_EVERY,
// the same rhythm the executor's follow-up stance types them.
export const followUpSpan = (followUp) => (followUp?.length ?? 0) * PRESS_EVERY;
