// Where the two values of a price or HP-limit pair sit (the owner, 12-28: few pairs at the right spots, not "drawing a line by dots").
// The student reads a number digit by digit, and data-t9 taught it the last two digits (F66: 375 is enough for the heal, so 75 and 175
// looked good). So nearly every "works" value has a "fails" value with the same last two digits, and only the hundreds decide.
// Both values are real ones of that fighter; they may come from two games of the same split (the owner's "do all", 12-28).
import { MP_MARGIN } from './pair-margins.mjs';

// John's heal, 350 MP: [fails, works]. Ten of its own, about 11 with the odd pair of a cheaper special that crosses its price too (the owner's
// "fewer dots", 12-28 and 12-30, down from 18). Since the moment must suit the heal, few pairs of the others show it any more.
const HEAL_DEV = [[75, 475], [175, 475], [250, 450], [291, 391]];
const HEAL = [[175, 375], [200, 500], [275, 375], [325, 425], [75, 375], [125, 425], [260, 460], [38, 438], [190, 490], [300, 400]];
// Louis's transform works below 150 HP: [fails, works]. Six, down from 12, every hundred above the limit among them, full HP too: 153
// of his 177 wrong picks were at 300 HP or more (F64).
export const TRANSFORM = {
  train: [[155, 145], [225, 125], [245, 145], [345, 145], [400, 100], [500, 100]],
  dev: [[185, 85], [195, 95], [215, 115], [240, 140], [330, 130], [410, 110], [460, 60], [475, 75]],
};

// `n` pairs for a move of `cost` MP: one just past the margin on both sides, the rest twins. The works values run evenly from the price
// to 500; the hundreds between the two sides take turns, so the fails values cover the range below the price as well.
export function mpTwins(cost, n, split = 'train') {
  if (cost === 350) return split === 'train' ? HEAL : HEAL_DEV;
  const top = cost - MP_MARGIN, low = cost + MP_MARGIN;
  if (top < 0 || low > 500) return [];
  const hundreds = (works) => {
    const out = [];
    for (let h = Math.max(1, Math.ceil((works - top) / 100)); h * 100 <= works; h++) out.push(h);
    return out;
  };
  const twins = [], count = split === 'train' ? n - 1 : n;
  for (let j = 0; j < count; j++) {
    const at = Math.round(low + (500 - low) * (split === 'train' ? j / Math.max(1, count - 1) : (j + 0.5) / count));
    let works = null;
    for (let d = 0; d <= 500 && works == null; d++) {
      for (const v of [at + d, at - d]) if (works == null && v >= low && v <= 500 && hundreds(v).length) works = v;
    }
    if (works == null) continue;
    const hs = hundreds(works), key = (h) => `${works - 100 * h}/${works}`;
    const h = hs.map((_, i) => hs[(i + j) % hs.length]).find((x) => !twins.some((t) => `${t[0]}/${t[1]}` === key(x)));
    if (h != null) twins.push([works - 100 * h, works]);
  }
  return split === 'train' ? [[top, low], ...twins] : twins;
}

// The real values of one fighter seen so far in one split, first receipt each: values.add(split, name, value, receipt).
export function valueStore() {
  const seen = new Map();
  const of = (split, name) => { const k = `${split}:${name}`; if (!seen.has(k)) seen.set(k, new Map()); return seen.get(k); };
  return {
    // The game refills MP a little past 500 (501, 502) and shows 500, so those are left out.
    add(split, name, value, receipt) { if (value >= 0 && value <= 500 && !of(split, name).has(value)) of(split, name).set(value, receipt); },
    // The two real values of a target, both moved by the same 0 to 2 so the last two digits still match; null when not seen yet.
    find(split, name, [fails, works], ok = () => true) {
      const has = of(split, name);
      for (const d of [0, 1, -1, 2, -2]) {
        if (has.has(fails + d) && has.has(works + d) && ok(fails + d, works + d)) {
          return { fails: fails + d, works: works + d, failsAt: has.get(fails + d), worksAt: has.get(works + d) };
        }
      }
      return null;
    },
  };
}
