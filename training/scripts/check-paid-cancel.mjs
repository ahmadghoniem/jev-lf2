// Unit checks for neon-plan/paid-cancel.mjs: verifies reflex/roll free-defence proofs, pure-cancel meet() checks,
// and strict negative-control exclusions (group b, emergencies, broken/worn guard, homing, unblockable, damage-dealing).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../../jev-harness/', import.meta.url)));
const { profileFor } = await import('../../jev-harness/src/lf2data/tables.mjs');
const { offer } = await import('../../jev-harness/src/executor/policies.mjs');
const { resetFrameMemory } = await import('../../jev-harness/src/state/arena.mjs');
const {
  classifyPaidCancelWaste, freeDefencesFor, isEmergencyProjectile, isPurePaidCancel,
  optionKeyForMove, probeReflexFor, purePaidCancelOptions, resolvesFirstSameTick, rollAvoidsProjectile,
} = await import('../paid-cancel.mjs');

function fighter(id, name, x, fields = {}) {
  return {
    id, name, slot: id, team: id, x, y: 0, z: 360, frame: 0, waiting: 0, hp: 500, mp: 500,
    guard: 0, fall: 0, facing: x ? 'left' : 'right',
    dx: x, gap: x, dz: 0, dy: 0, zGap: 0, infront: true, aligned: true, doing: 'neutral',
    ...fields,
  };
}

function proj(id, name, x, fields = {}) {
  return {
    id, name, slot: 50, energy: true, hostile: true, inFlight: true, closing: true, hp: 500,
    x, y: -36, z: 360, frame: 0, dx: x, dz: 0, range: x, gap: x, zGap: 0, dy: -36,
    infront: true, speed: 12, pace: 12, vz: 0, ...fields,
  };
}

function arenaOf(me, foe, energy = [], items = []) {
  return {
    me, threats: [foe], allies: [], items, held: null, energy,
    flying: [...energy, ...items].filter((o) => o.hostile), walls: [],
    stageDepth: { top: 280, bottom: 520 }, answerTicks: 3, nearest: foe.gap,
  };
}

// 1. Positive case: John vs Davis normal ball at gap 160 (lane_dodge or intact block) -> energy_blast is pure cancel,
//    energy_disk (piercing, group b) and energy_shield (field, returns ball, group b) are NOT pure cancels.
{
  const me = fighter(2, 'John', 0, { mp: 500, guard: 0 });
  const foe = fighter(11, 'Davis', 320);
  const ball = proj(207, 'davis_ball', 160, { speed: 10, pace: 10 });
  const a = arenaOf(me, foe, [ball]);
  const prof = profileFor('John');
  resetFrameMemory();
  const opts = Object.keys(offer(a, prof));
  const freeDef = freeDefencesFor(a, prof, ball, null);
  assert.ok(freeDef.length > 0, `Expected free defence, got ${JSON.stringify(freeDef)}`);
  const pure = purePaidCancelOptions(a, prof, opts, ball).map((x) => x.key);
  assert.ok(pure.includes('special_energy_blast'), `Expected special_energy_blast in ${pure}`);
  assert.ok(!pure.includes('special_energy_disk'), `Group b energy_disk must never be pure cancel: ${pure}`);
  assert.ok(!pure.includes('special_energy_shield'), `Group b energy_shield must never be pure cancel: ${pure}`);
}

// 2. Negative control (group b): Freeze ice_blast vs Davis normal ball (turned_sent_back) must NOT be pure cancel!
//    Whereas Freeze ice_blast vs Firen fire_ball (both stop) IS a pure cancel!
{
  const me = fighter(8, 'Freeze', 0, { mp: 500, guard: 0 });
  const prof = profileFor('Freeze');
  const davisBall = proj(207, 'davis_ball', 160, { speed: 10, pace: 10 });
  const aDavis = arenaOf(me, fighter(11, 'Davis', 320), [davisBall]);
  resetFrameMemory();
  const pureDavis = purePaidCancelOptions(aDavis, prof, Object.keys(offer(aDavis, prof)), davisBall).map((x) => x.key);
  assert.ok(!pureDavis.includes('special_ice_blast'), `Freeze ice_blast turns Davis ball (group b), got ${pureDavis}`);

  const firenBall = proj(210, 'firen_ball', 280, { speed: 23, pace: 23 });
  const aFiren = arenaOf(me, fighter(7, 'Firen', 420), [firenBall]);
  resetFrameMemory();
  const pureFiren = purePaidCancelOptions(aFiren, prof, Object.keys(offer(aFiren, prof)), firenBall).map((x) => x.key);
  assert.ok(pureFiren.includes('special_ice_blast'), `Freeze ice_blast vs Firen fire_ball should be pure cancel, got ${pureFiren}`);
}

// 3. Negative control (group b): Henry blastpush (breaker) and super_arrow (piercing) vs Rudolf star are NOT pure cancels;
//    Henry shoot (12 MP arrow) IS a pure cancel!
{
  const me = fighter(4, 'Henry', 0, { mp: 500, guard: 0 });
  const foe = fighter(5, 'Rudolf', 400);
  const star = proj(202, 'rudolf_weapon', 240, { energy: false, frame: 40, speed: 17, pace: 17 });
  const a = arenaOf(me, foe, [], [star]);
  const prof = profileFor('Henry');
  resetFrameMemory();
  const pure = purePaidCancelOptions(a, prof, Object.keys(offer(a, prof)), star).map((x) => x.key);
  assert.ok(pure.includes('shoot'), `Henry 12-MP shoot vs star should be pure cancel: ${pure}`);
  assert.ok(!pure.includes('jump_attack'), `jump_attack must not be pure cancel: ${pure}`);
  assert.ok(!pure.includes('special_multiple_shot'), `fan volley multiple_shot must not be pure cancel: ${pure}`);
  assert.ok(!pure.includes('special_blastpush'), `Henry blastpush (group b) must not be pure cancel: ${pure}`);
  assert.ok(!pure.includes('special_super_arrow'), `Henry super_arrow (group b) must not be pure cancel: ${pure}`);
}

// 4. Negative controls (emergencies): broken guard, homing ball (dennis_chase 215, john_biscuit 214),
//    unblockable (bdefend > 60), and guard-would-break close block!
{
  const foe = fighter(9, 'Dennis', 300);
  const prof = profileFor('John');
  // 4a. Broken guard
  const brokenMe = fighter(2, 'John', 0, { frame: 112, doing: 'broken_guard', guard: 31 });
  const ball = proj(205, 'dennis_ball', 120, { speed: 10, pace: 10 });
  assert.equal(isEmergencyProjectile(arenaOf(brokenMe, foe, [ball]), ball), true, 'broken_guard must be emergency');
  assert.deepEqual(freeDefencesFor(arenaOf(brokenMe, foe, [ball]), prof, ball), []);

  // 4b. Homing Dennis chaser (id 215) & John energy disk (id 214)
  const okMe = fighter(2, 'John', 0, { guard: 0 });
  const chaser = proj(215, 'dennis_chase', 150, { speed: 8, pace: 8 });
  assert.equal(isEmergencyProjectile(arenaOf(okMe, foe, [chaser]), chaser), true, 'homing chaser must be emergency');
  const disk = proj(214, 'john_biscuit', 150, { frame: 44, speed: 14, pace: 14 });
  assert.equal(isEmergencyProjectile(arenaOf(okMe, fighter(2, 'John', 300), [disk]), disk), true, 'homing disk must be emergency');

  // 4c. Worn guard too close to lane_dodge: guard=26 + bdefend=10 > 30 -> reflex worn=true -> freeDefencesFor is empty!
  const wornMe = fighter(2, 'John', 0, { guard: 26 });
  const closeBall = proj(205, 'dennis_ball', 45, { speed: 14, pace: 14 });
  const aWorn = arenaOf(wornMe, foe, [closeBall]);
  const rWorn = probeReflexFor(aWorn, closeBall);
  assert.ok(!rWorn || rWorn.worn, `Expected worn or null reflex at close range with guard=26, got ${JSON.stringify(rWorn)}`);
  assert.deepEqual(freeDefencesFor(aWorn, prof, closeBall), [], 'worn guard at close range must have no free defence');

  // Same ask with guard=0 -> intact block holds!
  const freshMe = fighter(2, 'John', 0, { guard: 0 });
  const aFresh = arenaOf(freshMe, foe, [closeBall]);
  assert.ok(freeDefencesFor(aFresh, prof, closeBall).includes('block_thrown'), 'intact guard at close range should have block_thrown');
}

// 5. Negative control (damage-dealing): projectile BEHIND the enemy -> our shot hits enemy first, NOT a pure cancel!
{
  const me = fighter(2, 'John', 0, { mp: 500, guard: 0 });
  const closeFoe = fighter(11, 'Davis', 70);
  const farBall = proj(207, 'davis_ball', 180, { speed: 10, pace: 10 });
  const a = arenaOf(me, closeFoe, [farBall]);
  const prof = profileFor('John');
  resetFrameMemory();
  const pure = purePaidCancelOptions(a, prof, Object.keys(offer(a, prof)), farBall);
  assert.deepEqual(pure, [], `Projectile behind enemy should yield no pure cancels, got ${JSON.stringify(pure)}`);
}

// 6. Probe helper isPurePaidCancel checks
assert.equal(isPurePaidCancel('special_energy_blast', { mp: 75 }, { value: 'pass', reason: 'incoming_stopped_or_returned', meeting: { ours: 'stops', theirs: 'stops' } }), true);
assert.equal(isPurePaidCancel('punch', { mp: 0 }, { value: 'pass', reason: 'incoming_stopped_or_returned', meeting: { ours: 'stops', theirs: 'stops' } }), false);
assert.equal(isPurePaidCancel('special_blastpush', { mp: 150 }, { value: 'pass', reason: 'incoming_stopped_or_returned', meeting: { ours: 'goes_on', theirs: 'stops' } }), false);
assert.equal(isPurePaidCancel('special_ice_blast', { mp: 100 }, { value: 'pass', reason: 'incoming_stopped_or_returned', meeting: { ours: 'goes_on', theirs: 'turned_sent_back' } }), false);

// 7. Off-lane and too-close John-vs-Davis balls are not paid cancels
{
  const me = fighter(2, 'John', 0, { mp: 500, guard: 0 });
  const foe = fighter(11, 'Davis', 320);
  const prof = profileFor('John');

  const offLane = proj(207, 'davis_ball', 160, { z: 395, dz: 35, zGap: 35, speed: 10, pace: 10 });
  const aOff = arenaOf(me, foe, [offLane]);
  resetFrameMemory();
  assert.deepEqual(purePaidCancelOptions(aOff, prof, Object.keys(offer(aOff, prof)), offLane), [],
    'off-lane John-vs-Davis ball must not be a paid cancel');

  const tooClose = proj(207, 'davis_ball', 45, { speed: 14, pace: 14 });
  const aClose = arenaOf(me, foe, [tooClose]);
  resetFrameMemory();
  assert.deepEqual(purePaidCancelOptions(aClose, prof, Object.keys(offer(aClose, prof)), tooClose), [],
    'too-close John-vs-Davis ball must not be a paid cancel');
}

// 8. Same-tick order per engine order (T2): fighter strike resolves before object; object vs object is ungraded/unproven
assert.equal(resolvesFirstSameTick('strike', 'ball'), true);
assert.equal(resolvesFirstSameTick('ball', 'ball'), false);

// 9. Two Rudolf-John high-MP cases (2026-12-05T09-13-14 ticks 1005 and 1019) stay wasteful under D8
{
  const jLines = readFileSync('runs/2026-12-05T09-13-14/judgements.jsonl', 'utf8').trim().split('\n');
  const arenas = new Map();
  for (const line of jLines) {
    const j = JSON.parse(line);
    if (j.tick === 1005 || j.tick === 1019) arenas.set(j.tick, j.arena);
  }
  const prof = profileFor('Rudolf');
  const shootMove = prof.moves.find((m) => optionKeyForMove(prof, m) === 'shoot');
  for (const tick of [1005, 1019]) {
    const a0 = arenas.get(tick);
    assert.ok(a0, `missing 2026-12-05T09-13-14 tick ${tick}`);
    const a = { ...a0, nearest: a0.threats[0].gap ?? Infinity };
    const P = { ...a.energy[0], energy: true };
    resetFrameMemory();
    const opts = Object.keys(offer(a, prof));
    const freeDef = freeDefencesFor(a, prof, P, null);
    assert.ok(freeDef.includes('lane_dodge'), `expected lane_dodge on tick ${tick}, got ${freeDef}`);
    const pure = purePaidCancelOptions(a, prof, opts, P);
    assert.ok(pure.some((x) => x.key === 'shoot'), `expected shoot pure cancel on tick ${tick}`);
    const d8 = classifyPaidCancelWaste(a, prof, P, shootMove, freeDef);
    assert.equal(d8.wasteful, true, `tick ${tick} must stay wasteful under D8, got ${JSON.stringify(d8)}`);
    assert.ok(d8.winningDefences.includes('lane_dodge'));
  }

  // Contrast: if MP refills back to the 500 cap on both paths before contact, not strictly more MP -> ungraded
  const a1005 = arenas.get(1005);
  const aCap = { ...a1005, nearest: a1005.threats[0].gap, me: { ...a1005.me, hp: 100, mp: 498 } };
  const pCap = { ...aCap.energy[0], energy: true };
  const d8Cap = classifyPaidCancelWaste(aCap, prof, pCap, shootMove, ['lane_dodge']);
  assert.equal(d8Cap.wasteful, false, `refill-to-500 tie must not be wasteful: ${JSON.stringify(d8Cap)}`);
  assert.equal(d8Cap.reason, 'free_defence_no_mp_gain');
}

// 10. Non-lethal block that costs HP while the cast saves it is ungraded (not wasteful)
{
  const me = fighter(2, 'John', 0, { frame: 110, doing: 'blocking', hp: 500, mp: 200, guard: 0 });
  const foe = fighter(11, 'Davis', 320);
  const ball = proj(207, 'davis_ball', 160, { speed: 10, pace: 10 });
  const a = arenaOf(me, foe, [ball]);
  const prof = profileFor('John');
  const blastMove = prof.moves.find((m) => optionKeyForMove(prof, m) === 'special_energy_blast');
  resetFrameMemory();
  const freeDef = freeDefencesFor(a, prof, ball, null);
  assert.deepEqual(freeDef, ['block_thrown'], `expected only block_thrown from blocking pose, got ${freeDef}`);
  const d8 = classifyPaidCancelWaste(a, prof, ball, blastMove, freeDef);
  assert.equal(d8.wasteful, false, `non-lethal chip block must not mark cast wasteful: ${JSON.stringify(d8)}`);
  assert.equal(d8.reason, 'free_defence_costs_hp');
}

// 11. Two-beat Fj/Uj/Dj specials count PRESS_EVERY in D8 castTimingTicks (Henry super_arrow input='Fj')
{
  const me = fighter(4, 'Henry', 0, { hp: 100, mp: 498, guard: 0 });
  const foe = fighter(4, 'Henry', 400);
  const arrow2 = proj(208, 'henry_arrow2', 300, { speed: 25, pace: 25 });
  const a = arenaOf(me, foe, [arrow2]);
  const prof = profileFor('Henry');
  const superArrow = prof.moves.find((m) => optionKeyForMove(prof, m) === 'special_super_arrow');
  assert.equal(superArrow?.input, 'Fj');
  // With pArrival = 12, delay = 3, PRESS_EVERY = 2, refillPerTick = 50/30 = 5/3:
  // If castTick were wrongly 3 instead of 5, mpCast at 15 MP cost would refill to 500 and tie mpDef=500.
  // With Fj two-beat castTick = 5, mpCast = 485 + 7 * (5/3) = 496.6667 < 500 -> strictly less MP.
  const d8 = classifyPaidCancelWaste(a, prof, arrow2, { ...superArrow, mp: 15 }, ['lane_dodge']);
  assert.equal(d8.wasteful, true, `Fj two-beat special must deduct MP at delay+PRESS_EVERY: ${JSON.stringify(d8)}`);
  assert.ok(Math.abs(d8.mpCast - (485 + (7 * 50) / 30)) < 1e-6 && Math.abs(d8.mpDef - 500) < 1e-6, `got ${JSON.stringify(d8)}`);
}

// 12. rollAvoidsProjectile must not credit a roll when roomBehind < 180 and stageWidth is known
{
  const foe = fighter(11, 'Davis', 500);
  const ball = proj(207, 'davis_ball', 180, { speed: 10, pace: 10 });
  const roomOkMe = fighter(2, 'John', 200, { mp: 500, guard: 0 });
  const aOk = { ...arenaOf(roomOkMe, { ...foe, x: 700 }, [ { ...ball, x: 380 } ]), stageWidth: 1000 };
  assert.equal(rollAvoidsProjectile(aOk, { ...ball, x: 380 }), true, 'rollAvoidsProjectile should pass with roomBehind=200 >= 180');

  const cornerMe = fighter(2, 'John', 100, { mp: 500, guard: 0 });
  const aCorner = { ...arenaOf(cornerMe, { ...foe, x: 600 }, [ { ...ball, x: 280 } ]), stageWidth: 1000 };
  assert.equal(rollAvoidsProjectile(aCorner, { ...ball, x: 280 }), false, 'rollAvoidsProjectile must reject when roomBehind=100 < 180');
}

console.log('paid-cancel checks: ok');
