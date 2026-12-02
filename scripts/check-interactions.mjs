/**
 * T2 check (neon-plan/housekeeping-1202.md): src/lf2data/interactions.mjs against the class table in
 * neon-plan/clashes/engine-proofs.md ("What each class does against each", ours by row, theirs by column), the named
 * exceptions (B5, B6, B7, F1, F2, M3, W5, R3, R4) and the guard rules (G1-G6); every pair read both ways agrees.
 *   node scripts/check-interactions.mjs
 */
import { meet, onFighter, ICE_BALL, DEEP_BALL, SUPER_ARROW, CHASER, BISCUIT, FIREN_BALL, FREEZE, ICE_SWORD } from '../src/lf2data/interactions.mjs';

let bad = 0;
const eq = (got, want, what) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'ok ' : 'BAD'} ${what}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`);
  if (!ok) bad++;
};
const pick = (r) => [r.ours, r.theirs];
const normal = { kind: 'ball', cls: 'normal', id: 207 }, piercing = { kind: 'ball', cls: 'piercing', id: BISCUIT };
const breaker = { kind: 'ball', cls: 'breaker', id: 204 }, weapon = { kind: 'weapon', id: 201 };
const column = { kind: 'column' }, flame = { kind: 'flame' }, fist = { kind: 'strike', effect: 0, by: 1 };
const field = { kind: 'field' }, run = { kind: 'strike', effect: 2, by: 7 }, ground = { kind: 'groundfire' };

// The class table, row by row (ours \ theirs).
const table = [
  ['normal', normal, [['normal', normal, ['stops', 'stops']], ['piercing', piercing, ['stops', 'goes_on']], ['breaker', breaker, ['stops', 'goes_on']],
    ['weapon', weapon, ['stops', 'stops']], ['column', column, ['stops', 'stops']], ['flame', flame, ['stops', 'goes_on']]]],
  ['piercing', piercing, [['normal', normal, ['goes_on', 'stops']], ['piercing', { ...piercing, id: SUPER_ARROW }, ['stops', 'stops']], ['breaker', breaker, ['stops', 'goes_on']],
    ['weapon', weapon, ['goes_on', 'stops']], ['column', column, ['goes_on', 'stops']], ['flame', flame, ['goes_on', 'goes_on']]]],
  ['breaker', breaker, [['normal', normal, ['goes_on', 'stops']], ['piercing', piercing, ['goes_on', 'stops']], ['breaker', { ...breaker }, ['stops', 'stops']],
    ['weapon', weapon, ['goes_on', 'stops']], ['column', column, ['goes_on', 'stops']], ['flame', flame, ['goes_on', 'goes_on']]]],
  ['weapon', weapon, [['normal', normal, ['stops', 'stops']], ['piercing', piercing, ['stops', 'goes_on']], ['breaker', breaker, ['stops', 'goes_on']],
    ['weapon', weapon, ['stops', 'stops']], ['column', column, ['stops', 'stops']], ['flame', flame, ['stops', 'goes_on']]]],
  ['fist', fist, [['normal', normal, ['goes_on', 'sent_back']], ['piercing', piercing, ['no_meeting', 'hits_fighter']], ['breaker', breaker, ['no_meeting', 'hits_fighter']],
    ['weapon', weapon, ['goes_on', 'stops']], ['column', column, ['goes_on', 'stops']], ['flame', flame, ['no_meeting', 'goes_on']]]],
  ['field', field, [['normal', normal, ['goes_on', 'sent_back']], ['biscuit', piercing, ['goes_on', 'sent_back']], ['breaker', breaker, ['goes_on', 'stops']],
    ['weapon', weapon, ['goes_on', 'stops']], ['column', column, ['goes_on', 'stops']], ['flame', flame, ['no_meeting', 'no_meeting']]]],
];
for (const [rn, ours, cells] of table) for (const [cn, theirs, want] of cells) {
  eq(pick(meet(ours, theirs)), want, `${rn} v ${cn}`);
  eq(pick(meet(theirs, ours)), [...want].reverse(), `${cn} v ${rn} (the same row read the other way)`);
}

// Named exceptions.
eq(pick(meet({ kind: 'ball', cls: 'normal', id: ICE_BALL }, { kind: 'ball', cls: 'normal', id: 200 })), ['goes_on', 'turned_sent_back'], "Freeze's ice ball v John's ball (B6)");
eq(pick(meet({ kind: 'ball', cls: 'normal', id: 200 }, { kind: 'ball', cls: 'normal', id: ICE_BALL })), ['turned_sent_back', 'goes_on'], "John's ball v Freeze's ice ball (B6, other way)");
eq(pick(meet({ kind: 'ball', cls: 'normal', id: ICE_BALL }, { kind: 'ball', cls: 'normal', id: FIREN_BALL })), ['stops', 'stops'], 'ice v fire (B7)');
eq(pick(meet(fist, { kind: 'ball', cls: 'normal', id: DEEP_BALL })), ['goes_on', 'stops'], "a fist v Deep's ball: it vanishes (B5)");
eq(pick(meet(fist, { kind: 'ball', cls: 'normal', id: CHASER })), ['goes_on', 'sent_back_homes'], "a fist v Dennis's chaser: back and homing again (B5)");
eq(pick(meet({ kind: 'strike', effect: 0, by: FREEZE }, { kind: 'ball', cls: 'normal', id: 206 })), ['goes_on', 'turned_sent_back'], "Freeze's fist v Woody's ball (M3)");
eq(pick(meet({ kind: 'strike', effect: 0, by: 1, held: ICE_SWORD }, { kind: 'ball', cls: 'normal', id: DEEP_BALL })), ['goes_on', 'turned_sent_back'], "the ice sword v Deep's ball: back as ice, not gone (M3)");
eq(pick(meet({ kind: 'strike', effect: 0, by: FREEZE }, { kind: 'ball', cls: 'normal', id: FIREN_BALL })), ['goes_on', 'sent_back'], "Freeze's fist v Firen's ball: back as fire (M3)");
eq(pick(meet({ kind: 'strike', effect: 0, by: FREEZE }, { kind: 'ball', cls: 'normal', id: CHASER })), ['goes_on', 'turned_sent_back'], "Freeze's fist v Dennis's chaser: back as ice, no longer homing (px.js @906252)");
eq(pick(meet({ kind: 'ball', cls: 'normal', id: ICE_BALL }, { kind: 'ball', cls: 'normal', id: CHASER })), ['goes_on', 'turned_sent_back'], "Freeze's ice ball v Dennis's chaser (px.js @903738)");
eq(onFighter({ injury: 60, fall: 70, bdefend: 16, effect: 30 }, {}).result, 'frozen', "Freeze's column (effect 30) freezes");
eq(pick(meet(field, { kind: 'ball', cls: 'piercing', id: SUPER_ARROW })), ['goes_on', 'stops'], 'the field v the super arrow: it vanishes (F1)');
eq(pick(meet(field, { kind: 'ball', cls: 'normal', id: DEEP_BALL })), ['goes_on', 'stops'], "the field v Deep's ball: it vanishes (F1)");
eq(pick(meet(field, { kind: 'ball', cls: 'normal', id: CHASER })), ['goes_on', 'sent_back_homes'], "the field v Dennis's chaser (B5)");
eq(pick(meet(run, normal)), ['goes_on', 'stops'], 'the fire run v a normal ball (R4)');
eq(pick(meet(run, { kind: 'ball', cls: 'piercing', id: SUPER_ARROW })), ['no_meeting', 'hits_fighter'], 'the fire run v the super arrow: it hits Firen (R3)');
eq(pick(meet(run, weapon)), ['goes_on', 'stops'], 'the fire run v an arrow (R4)');
eq(pick(meet(run, column)), ['unsettled', 'unsettled'], 'the fire run v the column: unsettled (engine-proofs R-notes)');
eq(pick(meet(normal, ground)), ['no_meeting', 'no_meeting'], 'ground fire never touches a ball (M4)');

eq(pick(meet(field, run)), ['stops', 'stops'], 'the field v the fire run: Firen is hit and the run ends; the field is spent (R5)');
eq(pick(meet(fist, run)), ['hits_fighter', 'hits_fighter'], 'a fist v the fire run: a trade (R6)');
eq(pick(meet(fist, { ...fist, by: 2 })), ['hits_fighter', 'hits_fighter'], 'melee v melee: both land (T3)');

// Guard and hits (G1-G6).
eq(onFighter({ injury: 110, fall: 70, bdefend: 16 }, { blocking: true, guard: 0 }).result, 'block_holds', 'a blocked 16-guard hit on a fresh guard');
eq(onFighter({ injury: 30, fall: 70, bdefend: 60 }, { blocking: true, guard: 0 }), { result: 'block_breaks', damage: 3, guardAfter: 60, rules: ['G1', 'G2', 'G6'] }, 'a 60-guard hit breaks the block and still chips a tenth (G6)');
eq(onFighter({ injury: 80, fall: 70, bdefend: 61 }, { blocking: true, guard: 0 }).result, 'through_block', 'over 60 goes through (G1)');
eq(onFighter({ injury: 45, fall: 70, bdefend: 16, effect: 2 }, {}).result, 'burned', 'the fire run burns (R1)');
eq(onFighter({ injury: 20, fall: 40, bdefend: 16 }, { falling: true }).result, 'missed', 'fall 40 on a falling body misses');
eq(onFighter({ injury: 55, fall: 60, bdefend: 36 }, { fallMeter: 0 }).result, 'dizzied', "the wind's second phase dizzies a fresh enemy (fall 60, over 40: ladder @903666)");
eq(onFighter({ injury: 20, fall: 40, bdefend: 16 }, { fallMeter: 0 }).result, 'hit', 'fall 40 on a fresh enemy only staggers');
eq(onFighter({ injury: 80, fall: 70, bdefend: 60 }, { fallMeter: 0 }).result, 'knocked_down', "the wind's first phase knocks down");
eq(onFighter({ injury: 20, fall: 20, bdefend: 5 }, { blocking: true, guardBroken: true }).result, 'hit', 'a broken guard is always hit (G3)');

console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
