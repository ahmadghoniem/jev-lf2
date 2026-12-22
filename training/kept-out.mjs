// Games no training row, pair or quiz question may come from: the sealed holdout, and `excluded` in the split, the
// games the t9 model played on 12-19 and 12-20 with the harness bugs of findings F41-F42 (the owner, daaa290f:6720
// note 17, "agreed"). The 15 l20-train games of 12-19 stay in: the owner approved them for training.
export const keptOut = (split) => new Set([...(split?.sealed ?? []), ...(split?.excluded ?? [])]);
