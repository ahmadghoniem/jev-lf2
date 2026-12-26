// Games no training row, pair or quiz question may come from: the sealed holdout, and `excluded` in the split, the
// games the t9 model played on 12-19 and 12-20 with the harness bugs of findings F41-F42 (the owner, daaa290f:6720
// note 17, "agreed"). The 15 l20-train games of 12-19 stay in: the owner approved them for training.
export const keptOut = (split) => new Set([...(split?.sealed ?? []), ...(split?.excluded ?? [])]);

// The 90 overnight games of 12-23 (the owner, 12-26: "treat them like any other games", with limits). Most builders read the
// newest games first and stop when full, so one of these is read after every four others, and select_flips.py keeps at
// most 2 pairs per game and family (3 stop pairs) and a fifth of a family from them.
export const overnight = (run) => run >= '2026-12-23T00-10' && run < '2026-12-23T03';
export function runOrder(runs) {
  const newest = [...runs].sort().reverse(), night = newest.filter(overnight), rest = newest.filter((r) => !overnight(r));
  const out = [];
  rest.forEach((r, i) => { out.push(r); if (i % 4 === 3 && night.length) out.push(night.shift()); });
  return [...out, ...night];
}
