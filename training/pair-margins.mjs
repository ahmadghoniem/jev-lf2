// Shared HP/MP margin checks (AGENTS.md rule 2, owner 12-11 criterion 2c):
// every threshold-decided pair is built on a real game moment, and the values
// on both sides sit at least HP_MARGIN (5 HP) / MP_MARGIN (25 MP) from the line
// the pair tests — "no flipping at 41 to teach 40, no heal at 499 of 500".
// Every builder calls the same check; the receipt goes on the pair as
// `margin` and check-data.py fails any pair inside the margin (proved with a
// planted 41-HP explosion pair).
export const HP_MARGIN = 5;
// How far Firen's explosion hits (its hit box on firen.json's explosion frames, F62).
export const EXPLOSION_REACH = 93;
export const MP_MARGIN = 25;

// Council lf2-final-review round 6 (Neon item 2, rule 2): threshold families
// with an MP cost line must clear the cost by a full MP margin on BOTH
// boards, and John's heal must restore a real amount, not 6 HP for 350 MP.
// Firen's explosion costs 300 MP, John's heal 350 MP (move costs, not lines).
export const EXPLOSION_MP_MIN = 300 + MP_MARGIN; // 325 on both boards
export const HEAL_MP_MIN = 350 + MP_MARGIN; // 375 on both boards
export const HEAL_GAIN_MIN = 40; // works side sits 40+ HP below the ceiling

// Both boards must afford the move with a full margin to spare (rule 2
// applies to the edited side too, never only the base moment).
export function mpBothOk(mpA, mpB, floor) {
  return Number.isFinite(mpA) && Number.isFinite(mpB) && mpA >= floor && mpB >= floor;
}

// John's heal fails exactly at the HP ceiling; the works side must sit a
// real heal below it.
export function healGainOk(worksHp, ceiling) {
  return Number.isFinite(worksHp) && Number.isFinite(ceiling) && ceiling - worksHp >= HEAL_GAIN_MIN;
}

export const marginFor = (kind) => (kind === 'mp' ? MP_MARGIN : HP_MARGIN);

// works: the side where the move works; fails: the side where it cannot.
// The works value must clear the line by a full margin (a real difference).
// The fails value must sit a full margin beyond the line on the failing side,
// except heal_full_hp where failing means exactly full HP (failsExact).
export function marginOk(kind, works, line, fails, { failsExact = false } = {}) {
  if (![works, fails, line].every(Number.isFinite)) return false;
  const m = marginFor(kind);
  const worksSide = works < line ? -1 : works > line ? 1 : 0;
  if (worksSide === 0 || Math.abs(works - line) < m) return false;
  if (failsExact) return fails === line;
  const failsSide = fails < line ? -1 : fails > line ? 1 : 0;
  return failsSide === -worksSide && Math.abs(fails - line) >= m;
}

// Receipt recorded on each threshold pair so check-data.py can re-check it.
export function marginReceipt(kind, line, works, fails) {
  return { kind, line, works, fails };
}
