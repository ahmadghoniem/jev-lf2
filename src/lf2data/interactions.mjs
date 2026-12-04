
export const DEEP_BALL = 203, SUPER_ARROW = 208, CHASER = 215, BISCUIT = 214, ICE_BALL = 209, FIREN_BALL = 210;
export const FREEZE = 8, ICE_SWORD = 213;
export const ICE_TURNS = new Set([200, 203, 205, 206, 207, 215, 216]);

function sentBack(ball) {
  if (ball.id === DEEP_BALL || ball.id === SUPER_ARROW) return { r: 'stops', rule: 'B5' };
  if (ball.id === CHASER) return { r: 'sent_back_homes', rule: 'B5' };
  return { r: 'sent_back', rule: 'B5' };
}

const isFistLike = (s) => s.kind === 'strike' && s.effect !== 2;

function oneWay(a, b) {
  if (a.kind === 'ball' && b.kind === 'ball') {
    if (a.cls === b.cls && a.cls !== 'normal') return { a: 'stops', b: 'stops', rules: ['B4'] };
    if (a.cls === 'normal' && b.cls === 'normal') {
      if (a.id === ICE_BALL && ICE_TURNS.has(b.id)) return { a: 'goes_on', b: 'turned_sent_back', rules: ['B6'] };
      if (b.id === ICE_BALL && ICE_TURNS.has(a.id)) return null;
      return { a: 'stops', b: 'stops', rules: ['B1', 'B3', ...(a.id === ICE_BALL && b.id === FIREN_BALL ? ['B7'] : [])] };
    }
    const rank = { normal: 0, piercing: 1, breaker: 2 };
    if (rank[a.cls] > rank[b.cls]) return { a: 'goes_on', b: 'stops', rules: ['B1', 'B2'] };
    return null;
  }
  if (a.kind === 'ball' && b.kind === 'weapon') {
    return a.cls === 'normal' ? { a: 'stops', b: 'stops', rules: ['W4'] } : { a: 'goes_on', b: 'stops', rules: ['W4', 'B2'] };
  }
  if (a.kind === 'weapon' && b.kind === 'weapon') return { a: 'stops', b: 'stops', rules: ['W2'] };
  if (a.kind === 'ball' && b.kind === 'column') {
    return a.cls === 'normal' ? { a: 'stops', b: 'stops', rules: ['B1', 'S1'] } : { a: 'goes_on', b: 'stops', rules: ['S1', 'B2'] };
  }
  if (a.kind === 'weapon' && b.kind === 'column') return { a: 'stops', b: 'stops', rules: ['W2', 'S1'] };
  if (a.kind === 'ball' && b.kind === 'flame') {
    return a.cls === 'normal' ? { a: 'stops', b: 'goes_on', rules: ['M4'] } : { a: 'goes_on', b: 'goes_on', rules: ['M4', 'B2'] };
  }
  if (a.kind === 'weapon' && b.kind === 'flame') return { a: 'stops', b: 'goes_on', rules: ['M4', 'W3'] };
  if ((a.kind === 'ball' || a.kind === 'weapon') && b.kind === 'groundfire') return { a: 'no_meeting', b: 'no_meeting', rules: ['M4'] };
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
  if (a.kind === 'strike' && a.effect === 2 && b.kind === 'ball') {
    return b.cls === 'normal' ? { a: 'goes_on', b: 'stops', rules: ['M4', 'R4', 'B3'] } : { a: 'no_meeting', b: 'hits_fighter', rules: ['R3', 'B2'] };
  }
  if (a.kind === 'strike' && a.effect === 2 && b.kind === 'weapon') return { a: 'goes_on', b: 'stops', rules: ['R4', 'W3'] };
  if (a.kind === 'strike' && a.effect === 2 && b.kind === 'column') return { a: 'unsettled', b: 'unsettled', rules: ['S1', 'R1'] };
  if (a.kind === 'field' && b.kind === 'ball') {
    if (b.cls === 'breaker') return { a: 'goes_on', b: 'stops', rules: ['F2'] };
    const back = sentBack(b);
    return { a: 'goes_on', b: back.r, rules: ['F1', back.rule] };
  }
  if (a.kind === 'field' && b.kind === 'weapon') return { a: 'goes_on', b: 'stops', rules: ['W5'] };
  if (a.kind === 'field' && b.kind === 'column') return { a: 'goes_on', b: 'stops', rules: ['F1'] };
  if (a.kind === 'field' && (b.kind === 'flame' || b.kind === 'groundfire')) return { a: 'no_meeting', b: 'no_meeting', rules: ['F4', 'M4'] };
  if (a.kind === 'field' && b.kind === 'field') return { a: 'no_meeting', b: 'no_meeting', rules: ['F4'] };
  if (a.kind === 'field' && a.kind !== b.kind && b.kind === 'strike' && b.effect === 2) return { a: 'stops', b: 'stops', rules: ['R5', 'F3', 'R2'] };
  if (a.kind === 'strike' && b.kind === 'strike') return { a: 'hits_fighter', b: 'hits_fighter', rules: ['T3', ...(a.effect === 2 || b.effect === 2 ? ['R6'] : [])] };
  return null;
}

export function meet(ours, theirs) {
  const fwd = oneWay(ours, theirs);
  if (fwd) return { ours: fwd.a, theirs: fwd.b, rules: fwd.rules };
  const back = oneWay(theirs, ours);
  if (back) return { ours: back.b, theirs: back.a, rules: back.rules };
  return { ours: 'unsettled', theirs: 'unsettled', rules: [] };
}

export function onFighter(hit, victim) {
  const fall = hit.fall || 20;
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
  if (hit.effect === 3 || hit.effect === 30) return { result: 'frozen', damage: hit.injury ?? 0, rules: [...rules, 'M2b'] };
  const meter = (victim.fallMeter ?? 0) + fall;
  return { result: through ? 'through_block' : meter > 60 ? 'knocked_down' : meter > 40 ? 'dizzied' : 'hit', damage: hit.injury ?? 0, rules: [...rules, 'LEDGER fall meter'] };
}
