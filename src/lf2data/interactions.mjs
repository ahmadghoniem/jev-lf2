/**
 * T2 (neon-plan/housekeeping-1202.md): what happens when two things meet, as data, from the engine rules in
 * neon-plan/clashes/engine-proofs.md (each result names its rules). The menu text (A8) and the consequence head's
 * targets (D6) read it; neither restates the rules.
 *
 * A thing is { kind, ... }:
 *   ball    { cls: 'normal' | 'piercing' | 'breaker', id }       objects in state 3000 / 3006 / 3005 (Words table)
 *   weapon  { id }                                               a thrown weapon flying in state 1002 (W1)
 *   column  {}                                                   Freeze's ice column (S1)
 *   flame   {}                                                   Firen's flame object, effect 21 (M4)
 *   strike  { effect, by, held }                                 a fighter's or held weapon's hit box: effect 0/1/3/4 is a
 *                                                                fist, kick or swing; 2 is Firen's fire run; `by` the
 *                                                                fighter's data id (Freeze 8), `held` the weapon's id (213)
 *   field   {}                                                   John's force field (kind 9, F1-F4)
 *   groundfire {}                                                the run's trail, effect 20 (G5, M4)
 * Each side's result: 'goes_on', 'stops' (destroyed, vanishes or falls), 'sent_back', 'turned_sent_back' (to ice, M3,
 * B6), 'sent_back_homes' (Dennis's chaser, B5), 'no_meeting' (they cannot touch), 'hits_fighter' (the thing's hit
 * lands on the other's fighter, M1, R3), 'unsettled' (no proof: scripted test first, T3 of housekeeping).
 */

// Ball ids (engine-proofs Words, B5, B6).
export const DEEP_BALL = 203, SUPER_ARROW = 208, CHASER = 215, BISCUIT = 214, ICE_BALL = 209, FIREN_BALL = 210;
export const FREEZE = 8, ICE_SWORD = 213;
/**
 * The balls Freeze's ice ball, fists and ice sword turn to ice (B6, M3): John, Deep, Dennis's two, Woody, Davis, Jack.
 * Dennis's chaser (215) is in all three of px.js's lists (@903738, @906252, @906705; sol's review, 12-02): turned, it
 * becomes an ice ball and no longer homes.
 */
export const ICE_TURNS = new Set([200, 203, 205, 206, 207, 215, 216]);

/** What a ball sent back (frame 30) becomes, by its own frames (B5). */
function sentBack(ball) {
  if (ball.id === DEEP_BALL || ball.id === SUPER_ARROW) return { r: 'stops', rule: 'B5' };
  if (ball.id === CHASER) return { r: 'sent_back_homes', rule: 'B5' };
  return { r: 'sent_back', rule: 'B5' };
}

const isFistLike = (s) => s.kind === 'strike' && s.effect !== 2;

/** One direction: what `a` does to `b` and what happens to each, or null when this table has no row for the pair. */
function oneWay(a, b) {
  // Balls against balls (B1-B4, B6, B7).
  if (a.kind === 'ball' && b.kind === 'ball') {
    if (a.cls === b.cls && a.cls !== 'normal') return { a: 'stops', b: 'stops', rules: ['B4'] };
    if (a.cls === 'normal' && b.cls === 'normal') {
      if (a.id === ICE_BALL && ICE_TURNS.has(b.id)) return { a: 'goes_on', b: 'turned_sent_back', rules: ['B6'] };
      if (b.id === ICE_BALL && ICE_TURNS.has(a.id)) return null; // the mirror of the row above
      return { a: 'stops', b: 'stops', rules: ['B1', 'B3', ...(a.id === ICE_BALL && b.id === FIREN_BALL ? ['B7'] : [])] };
    }
    const rank = { normal: 0, piercing: 1, breaker: 2 };
    if (rank[a.cls] > rank[b.cls]) return { a: 'goes_on', b: 'stops', rules: ['B1', 'B2'] };
    return null;
  }
  // Balls against thrown weapons (W4): a normal ball and the weapon both stop; a strong ball goes on.
  if (a.kind === 'ball' && b.kind === 'weapon') {
    return a.cls === 'normal' ? { a: 'stops', b: 'stops', rules: ['W4'] } : { a: 'goes_on', b: 'stops', rules: ['W4', 'B2'] };
  }
  if (a.kind === 'weapon' && b.kind === 'weapon') return { a: 'stops', b: 'stops', rules: ['W2'] };
  // The ice column (S1): any ball breaks it; a normal ball stops with it, a strong one goes on. A weapon falls.
  if (a.kind === 'ball' && b.kind === 'column') {
    return a.cls === 'normal' ? { a: 'stops', b: 'stops', rules: ['B1', 'S1'] } : { a: 'goes_on', b: 'stops', rules: ['S1', 'B2'] };
  }
  if (a.kind === 'weapon' && b.kind === 'column') return { a: 'stops', b: 'stops', rules: ['W2', 'S1'] };
  // Firen's flame (M4): burns a normal ball, knocks a weapon down, passes strong balls; nothing can hit it.
  if (a.kind === 'ball' && b.kind === 'flame') {
    return a.cls === 'normal' ? { a: 'stops', b: 'goes_on', rules: ['M4'] } : { a: 'goes_on', b: 'goes_on', rules: ['M4', 'B2'] };
  }
  if (a.kind === 'weapon' && b.kind === 'flame') return { a: 'stops', b: 'goes_on', rules: ['M4', 'W3'] };
  // Ground fire never touches a ball or a weapon (M4).
  if ((a.kind === 'ball' || a.kind === 'weapon') && b.kind === 'groundfire') return { a: 'no_meeting', b: 'no_meeting', rules: ['M4'] };
  // A fist, kick or swing (B3, M1-M3, W6): a normal ball is sent back (Freeze turns the B6 list to ice); a strong
  // ball cannot be touched and hits the fighter; a weapon falls; a column breaks; the flame has no body.
  if (isFistLike(a) && b.kind === 'ball') {
    if (b.cls !== 'normal') return { a: 'no_meeting', b: 'hits_fighter', rules: ['M1', 'B2'] };
    const freeze = a.by === FREEZE || a.held === ICE_SWORD;
    if (freeze && ICE_TURNS.has(b.id)) return { a: 'goes_on', b: 'turned_sent_back', rules: ['M3'] };
    const back = sentBack(b);
    return { a: 'goes_on', b: back.r, rules: ['B3', back.rule, ...(a.held != null ? ['M2'] : [])] };
  }
  if (isFistLike(a) && b.kind === 'weapon') return { a: 'goes_on', b: 'stops', rules: ['W6', 'T3'] };
  if (isFistLike(a) && b.kind === 'column') return { a: 'goes_on', b: 'stops', rules: ['S1'] };
  if (a.kind === 'strike' && b.kind === 'flame') return { a: 'no_meeting', b: 'goes_on', rules: ['M4'] };
  // Firen's fire run (effect 2): destroys a normal ball, knocks a weapon down; strong balls pass and hit him (R3, R4).
  if (a.kind === 'strike' && a.effect === 2 && b.kind === 'ball') {
    return b.cls === 'normal' ? { a: 'goes_on', b: 'stops', rules: ['M4', 'R4', 'B3'] } : { a: 'no_meeting', b: 'hits_fighter', rules: ['R3', 'B2'] };
  }
  if (a.kind === 'strike' && a.effect === 2 && b.kind === 'weapon') return { a: 'goes_on', b: 'stops', rules: ['R4', 'W3'] };
  if (a.kind === 'strike' && a.effect === 2 && b.kind === 'column') return { a: 'unsettled', b: 'unsettled', rules: ['S1', 'R1'] };
  // John's force field (F1, F2, W5): no class gate for balls; a breaker vanishes; a weapon falls; nothing hits it.
  if (a.kind === 'field' && b.kind === 'ball') {
    if (b.cls === 'breaker') return { a: 'goes_on', b: 'stops', rules: ['F2'] };
    const back = sentBack(b);
    return { a: 'goes_on', b: back.r, rules: ['F1', back.rule] };
  }
  if (a.kind === 'field' && b.kind === 'weapon') return { a: 'goes_on', b: 'stops', rules: ['W5'] };
  if (a.kind === 'field' && b.kind === 'column') return { a: 'goes_on', b: 'stops', rules: ['F1'] };
  if (a.kind === 'field' && (b.kind === 'flame' || b.kind === 'groundfire')) return { a: 'no_meeting', b: 'no_meeting', rules: ['F4', 'M4'] };
  if (a.kind === 'field' && b.kind === 'field') return { a: 'no_meeting', b: 'no_meeting', rules: ['F4'] };
  // The field against Firen's run: he runs into it and is hit (F3: 40, fall 70), which ends the run (R2); the field
  // is spent. His fire cannot touch the field (F4).
  if (a.kind === 'field' && a.kind !== b.kind && b.kind === 'strike' && b.effect === 2) return { a: 'stops', b: 'stops', rules: ['R5', 'F3', 'R2'] };
  // Two fighters' hits: no hit between fighters is skipped (T3), so both land, a trade (R6 against the run). Which
  // lands first under hit freeze, and Woody's knee over the fire's box, need a scripted test (T3 of housekeeping).
  if (a.kind === 'strike' && b.kind === 'strike') return { a: 'hits_fighter', b: 'hits_fighter', rules: ['T3', ...(a.effect === 2 || b.effect === 2 ? ['R6'] : [])] };
  return null;
}

/**
 * What happens when `ours` meets `theirs`: { ours, theirs, rules }. Looked up both ways, so each pair has one row and
 * its mirror is the same row read from the other side. An unknown pair is 'unsettled'.
 */
export function meet(ours, theirs) {
  const fwd = oneWay(ours, theirs);
  if (fwd) return { ours: fwd.a, theirs: fwd.b, rules: fwd.rules };
  const back = oneWay(theirs, ours);
  if (back) return { ours: back.b, theirs: back.a, rules: back.rules };
  return { ours: 'unsettled', theirs: 'unsettled', rules: [] };
}

/**
 * A hit on a fighter (G1-G6, R1, the fall meter): what the victim gets. `hit` { injury, fall, bdefend, effect,
 * fromBehind }; `victim` { blocking, guardBroken, guard (meter), fallMeter, falling, burning, frozen }.
 * Returns { result, damage, guardAfter, rules }: result one of 'block_holds', 'block_breaks', 'through_block', 'hit',
 * 'dizzied', 'knocked_down', 'burned', 'frozen', 'missed'. The fall meter's ladder (px.js @903666): the hit's fall
 * (0 counts as 20) is added; over 60 knocks down, over 40 dizzies, otherwise it staggers ('hit').
 */
export function onFighter(hit, victim) {
  const fall = hit.fall || 20; // a fall of 0 adds 20 (px.js; profile.mjs playStrike)
  if (victim.falling && !victim.burning && fall <= 40 && ![10, 11].includes(hit.kind ?? 0)) {
    return { result: 'missed', damage: 0, rules: ['LEDGER falling body'] };
  }
  if (victim.blocking && !victim.guardBroken && (hit.bdefend ?? 0) <= 60 && !hit.fromBehind) {
    const guardAfter = (victim.guard ?? 0) + (hit.bdefend ?? 0);
    return { result: guardAfter > 30 ? 'block_breaks' : 'block_holds', damage: Math.floor((hit.injury ?? 0) / 10), guardAfter, rules: ['G1', 'G2', 'G6'] };
  }
  const through = victim.blocking && !victim.guardBroken;
  const rules = through ? ['G1'] : victim.guardBroken ? ['G3'] : [];
  if (hit.effect === 2 || hit.effect === 20 || hit.effect === 21) return { result: 'burned', damage: hit.injury ?? 0, rules: [...rules, 'R1'] };
  // Effect 3 (ice) and 30 (Freeze's column, frame 0) freeze the fighter they hit (sol's review, 12-02).
  if (hit.effect === 3 || hit.effect === 30) return { result: 'frozen', damage: hit.injury ?? 0, rules: [...rules, 'M2b'] };
  const meter = (victim.fallMeter ?? 0) + fall;
  return { result: through ? 'through_block' : meter > 60 ? 'knocked_down' : meter > 40 ? 'dizzied' : 'hit', damage: hit.injury ?? 0, rules: [...rules, 'LEDGER fall meter'] };
}
