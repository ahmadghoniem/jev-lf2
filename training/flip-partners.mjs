// flip-partners.mjs — partner rotation for the flip builders (owner 12-12 partner brief).
//
// The rule the builders share: a saved moment (`<run>/<tick>`) is a real partner, and it must be
// rotated the same way everywhere — prefer a moment that has not been used yet, optionally cap how many times
// one moment may serve, and never reserve a moment for a pair that did not build (a failed render
// or audit must not spend the moment). The selector (`train/select_flips.py`) then claims both
// complete boards of every kept pair; the builders make that ownership explicit.
//
// `rotatePartners` keeps the caller's own tie-break order for equally-used partners, so a builder
// can still prefer the same foe, the nearest tick, or a different run.

export const momentKey = (m) => `${m.run}/${m.tick}`;

// The complete boards a pair rests on, in the exact shape the selector worker reads (owner 12-12:
// "keep A/B evidence run/tick explicit ... claim both complete boards"). Every flip-family builder
// carries this, so a final cross-family collision is found from the pair row alone.
export const boardRefs = (A, B) => ({ A: { run: A.run, tick: A.tick }, B: { run: B.run, tick: B.tick } });

export function createUseLedger(cap = Infinity) {
  const uses = new Map();
  return {
    cap,
    uses,
    used: (key) => uses.get(key) ?? 0,
    canUse: (key) => (uses.get(key) ?? 0) < cap,
    claim(key) { uses.set(key, (uses.get(key) ?? 0) + 1); },
    // how many distinct moments this ledger has handed out (for the build report)
    claimed: () => uses.size,
  };
}

// Capped, least-used-first. `cands` must already be in the caller's preference order; ties keep
// that order, so this only lifts unused partners ahead of used ones.
export function rotatePartners(cands, ledger, keyOf = momentKey) {
  return cands
    .filter((c) => ledger.canUse(keyOf(c)))
    .map((c, i) => [c, i])
    .sort((x, y) => ledger.used(keyOf(x[0])) - ledger.used(keyOf(y[0])) || x[1] - y[1])
    .map(([c]) => c);
}
