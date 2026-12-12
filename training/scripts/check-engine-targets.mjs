import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
const { engineTargets, fighterResult, groupKey, groupSplit, logTargets, observedProjection, combatMove, fighterHit, sampleOf, straightCatchWindow, foeObjects, objectThing } = await import('../engine-targets.mjs');
const { probePaths } = await import('../probe-paths.mjs');
const { pathVerdict } = await import('../probe-path-grades.mjs');
const { framesFor, profileFor } = await import('../../src/lf2data/tables.mjs');
const { meet } = await import('../../src/lf2data/interactions.mjs');

function fighter(id, name, x, fields = {}) {
  return {
    id, name, slot: id, team: id, x, y: 0, z: 0, frame: 0, waiting: 0, hp: 500, mp: 500,
    guard: 0, fall: 0, facing: x ? 'left' : 'right',
    dx: x, gap: x, dz: 0, dy: 0, zGap: 0, infront: true, aligned: true, doing: 'neutral',
    ...fields,
  };
}

function ball(id, x, fields = {}) {
  return {
    id, slot: id, energy: true, hostile: true, inFlight: true, hp: 500,
    x, y: -36, z: 0, frame: 0, dx: x, dz: 0, range: x, gap: x, zGap: 0, dy: -36,
    infront: true, closing: true, speed: 7, pace: 7, vz: 0, ...fields,
  };
}

function target(option, me, foe, energy = [], answerTicks = 0) {
  const arena = {
    me, threats: [foe], allies: [], items: [], held: null, energy,
    flying: energy.filter((object) => object.hostile), walls: [], answerTicks,
  };
  return engineTargets(arena, profileFor(me.name), { [option]: '' }, [])[option];
}

const davis = fighter(11, 'Davis', 0);
const dennis = fighter(9, 'Dennis', 280);
for (const frame of [213, 214, 216, 217]) for (const guard of [0, 1, 2]) {
  const louis = fighter(6, 'Louis', 42, { frame, guard, doing: 'dashing' });
  const hit = { injury: 20, fall: 20, bdefend: 0, effect: 0, dvx: 1 };
  const result = (h, id = 11, foe = louis) => fighterResult(h, { id, dir: 1 }, { dir: -1 }, foe, false)?.value;
  assert.equal(result(hit), guard <= 1 ? undefined : 'hit');
  assert.equal(result({ ...hit, effect: 2 }), 'burned_or_frozen');
  assert.equal(result({ ...hit, effect: 22 }), 'burned_or_frozen');
  assert.equal(result({ ...hit, effect: 23 }), 'hit');
  assert.equal(result({ ...hit, effect: 3 }), 'burned_or_frozen');
  assert.equal(result(hit, 214), 'hit');
  assert.equal(result(hit, 11, { ...louis, id: 50, name: 'LouisEX' }), 'hit');
}
assert.equal(fighterResult({ injury: 20, fall: 20, bdefend: 0, effect: 0, dvx: 1 },
  { id: 11, dir: 1 }, { dir: -1 }, fighter(6, 'Louis', 42, { frame: 19, guard: 0, doing: 'attacking' }), false), null);
const trade = target('special_energy_ball', davis, dennis, [ball(205, 190)]);
assert.deepEqual(trade?.values, { meet_ours: 'stops', meet_theirs: 'stops' });

const homing = target('punch', davis, dennis, [ball(215, 53, { speed: 3, pace: 3, y: -39 })]);
assert.deepEqual(homing?.values, { meet_ours: 'goes_on', meet_theirs: 'sent_back_homes' });

const freeze = fighter(8, 'Freeze', 0);
const turned = target('punch', freeze, dennis, [ball(207, 59)]);
assert.deepEqual(turned?.values, { meet_ours: 'goes_on', meet_theirs: 'turned_sent_back' });

const away = target('special_energy_ball', davis, dennis, [ball(205, 190, { z: 60, dz: 60, zGap: 60 })]);
assert.deepEqual(away?.values, { meet_ours: 'no_meeting', meet_theirs: 'no_meeting' });

const deep = fighter(1, 'Deep', 42, { frame: 86, doing: 'attacking' });
const through = target('defend', davis, deep);
assert.equal(through?.values.us, 'through_block');

const guard = target('defend', { ...davis, guard: 25 }, dennis, [ball(205, 38)]);
assert.equal(guard?.values.us, 'block_breaks');
assert.equal(target('defend', davis, deep, [], 5), undefined);
assert.equal(target('wait', { ...davis, frame: 5, doing: 'walking' }, dennis, [ball(205, 38)]), undefined);
const jumpingDeep = fighter(1, 'Deep', 42, { frame: 86, doing: 'in_the_air', dy: -20 });
assert.equal(target('defend', davis, jumpingDeep), undefined);

const overlapping = fighter(9, 'Dennis', 5, { frame: 110, doing: 'blocking' });
const deadZone = target('special_energy_ball', davis, overlapping);
assert.equal(deadZone, undefined);

// Attack geometry comes from the objects and bodies, not the distance to
// the primary target. An off-line foe does not prevent a same-line clash.
const farFoe = fighter(9, 'Dennis', 400, { z: 80, zGap: 80, aligned: false });
const farArena = { me: davis, threats: [farFoe], held: null, answerTicks: 0, energy: [], flying: [] };
const davisProfile = profileFor('Davis');
const farBody = sampleOf(farFoe, framesFor(farFoe.id)[0]);
const swingParts = combatMove('punch', farArena, davisProfile);
assert.ok(swingParts.length > 0);
assert.ok(swingParts.every((part) => part.samples.every((sample) => !fighterHit(sample, farBody))));
assert.deepEqual(target('special_energy_ball', davis, farFoe, [ball(205, 190)])?.values, trade.values);
assert.equal(combatMove('run_attack', farArena, davisProfile), null);
assert.equal(combatMove('dash_attack', farArena, davisProfile), null);

// The original cast grader leaves locomotion's own links to the path replay.
// Check both boundaries of the double tap, then check a real projectile's
// boxes against the standing, crouching, airborne and advancing bodies.
const pathArena = {
  ...farArena, me: { ...davis, x: 150 }, threats: [{ ...dennis, x: 330, gap: 180 }],
  stageWidth: 700, stageDepth: { top: -40, bottom: 50 }, answerTicks: 2,
};
const paths = (option, arena = pathArena) => probePaths(option, arena, davisProfile, 40);
assert.equal(paths('run_in').length, 2);
for (const p of paths('run_in')) {
  assert.equal(p.samples[2].x, 150);
  assert.ok(p.samples[4].x > 150 && p.samples[4].frame.state === 2);
}
assert.ok(paths('close_in')[0].samples[25].x > paths('close_distance')[0].samples[25].x);
assert.ok(paths('jump_up')[0].samples[10].y < 0);
assert.equal(paths('jump_up')[0].samples[10].x, 150);
assert.ok(paths('jump_over')[0].samples[10].x > 150);
for (const [option, entry, air] of [['run_attack', 85, false], ['dash_attack', 90, true], ['jump_attack', 80, true]]) {
  for (const p of paths(option)) {
    const attack = p.parts[0].samples[0];
    assert.ok(p.samples.some((s) => s.frame.id === entry));
    assert.equal(attack.y < 0, air);
    assert.equal(attack.x > 150, option !== 'jump_attack');
  }
}
assert.deepEqual(paths('punch').map((p) => p.samples[3].frame.id), [60, 65]);
const airborneAvoid = ball(205, 390, { group: dennis.team, facing: 'left', y: -38, speed: 20 });
const [incomingBall] = foeObjects({ ...pathArena, energy: [airborneAvoid] });
const track = { ...incomingBall, type: 'ball', entity: incomingBall.object, thing: objectThing };
const gradePath = (option) => pathVerdict(option, { arena: pathArena, profile: davisProfile }, track);
assert.equal(gradePath('jump_up').value, 'pass');
assert.equal(gradePath('run_in').value, 'fail');
assert.equal(gradePath('close_in').value, 'fail');
assert.equal(gradePath('punch').value, 'fail');

// The reflecting strike cannot reach Davis, but it can meet the ball several
// ticks later. A fighter-to-fighter reach prefilter would discard this strike.
const reflector = fighter(1, 'Deep', 140, { frame: 260, doing: 'attacking' });
const reflection = target('special_energy_ball', davis, reflector);
assert.equal(reflection?.values.meet_ours, 'sent_back');
assert.equal(reflection?.tick, 9);

const dizzy = fighter(9, 'Dennis', 55, { frame: 226, doing: 'dizzy' });
const grabProof = straightCatchWindow({ ...farArena, threats: [dizzy] });
assert.ok(grabProof?.earliest >= 0 && grabProof?.latest >= grabProof.earliest);
assert.equal(straightCatchWindow({ ...farArena, threats: [{ ...dizzy, z: 30 }] })?.earliest, null);

const firen = fighter(7, 'Firen', 0);
const column = ball(212, 57, { frame: 0, y: 0, closing: false, hostile: false, speed: 0 });
const unsettled = target('special_fire_run', firen, dennis, [column]);
assert.deepEqual(unsettled?.values, {});

const first = { kind: 'ball', cls: 'normal', id: 207, phase: 0 };
const second = { kind: 'ball', cls: 'normal', id: 205, phase: 1 };
const forward = groupKey(first, second, meet(first, second).rules);
const reverse = groupKey(second, first, meet(second, first).rules);
assert.equal(forward, reverse);
assert.equal(groupSplit(forward), groupSplit(reverse));
assert.notEqual(groupKey(first, { ...second, phase: 2 }, meet(first, second).rules), forward);

const row = { attributed: true, ownDmg: 30, appliedAfter: 0, cleanTicks: 2, cleanEnd: 'move' };
const frames = new Map([
  [10, { me: { hp: 500, frame: 0 }, threats: [{ slot: 9, hp: 500, frame: 0 }] }],
  [11, { me: { hp: 500, frame: 0 }, threats: [{ slot: 9, hp: 500, frame: 0 }] }],
  [12, { me: { hp: 480, frame: 180 }, threats: [{ slot: 9, hp: 470, frame: 181 }] }],
]);
const receipts = { ownDmg: new Map([[10, 30]]), hits: new Map([[12, { slot: 9, owner: 10 }]]) };
assert.deepEqual(logTargets(row, 10, frames, receipts), { us: 'no_contact', enemy: 'no_contact' });
assert.deepEqual(logTargets({ ...row, cleanEnd: 'cap' }, 10, frames, receipts),
  { us: 'knocked_down', enemy: 'knocked_down' });
assert.deepEqual(logTargets({ ...row, cleanEnd: 'reflex' }, 10, frames, receipts), {});

const observedTicks = new Map([
  [20, { me: { hp: 500, frame: 0, guard: 0 }, threats: [{ slot: 9, hp: 500, frame: 0 }] }],
  [21, { me: { hp: 480, frame: 220, guard: 45 }, threats: [{ slot: 9, hp: 500, frame: 0 }] }],
  [22, { me: { hp: 480, frame: 220, guard: 44 }, threats: [{ slot: 9, hp: 500, frame: 0 }] }],
]);
const unattributed = { attributed: false, ownDmg: 0, appliedAfter: 0, cleanTicks: 2, cleanEnd: 'cap' };
const noReceipts = { ownDmg: new Map(), hits: new Map() };
assert.deepEqual(logTargets(unattributed, 20, observedTicks, noReceipts), { us: 'hit', enemy: 'no_contact' });
observedTicks.get(20).me = { hp: 500, frame: 110, guard: 0 };
observedTicks.get(21).me = { hp: 500, frame: 111, guard: 10 };
observedTicks.get(22).me = { hp: 500, frame: 110, guard: 9 };
assert.equal(logTargets(unattributed, 20, observedTicks, noReceipts).us, 'block_holds');
observedTicks.get(21).me = { hp: 498, frame: 112, guard: 35 };
assert.equal(logTargets(unattributed, 20, observedTicks, noReceipts).us, 'block_breaks');
observedTicks.get(21).threats[0].hp = 470;
observedTicks.get(22).threats[0].hp = 470;
assert.equal(logTargets(unattributed, 20, observedTicks, noReceipts).enemy, undefined);
delete observedTicks.get(20).me.guard;
assert.equal(logTargets(unattributed, 20, observedTicks, noReceipts).us, undefined);
const predictedGuard = {
  tick: 1, values: { us: 'block_holds' },
  group: groupKey({ kind: 'defend', id: 11, phase: 'blocking' },
    { kind: 'strike', by: 1, entry: 60, phase: [0, 30, 20, 10, 0] }, ['G1', 'G2', 'G6']),
};
const guardTicks = new Map([
  [20, { me: { frame: 110, hp: 500, guard: 9 } }],
  [21, { me: { frame: 112, hp: 497, guard: 69 } }],
  [22, { me: { frame: 112, hp: 497, guard: 69 } }],
]);
assert.deepEqual(observedProjection(predictedGuard, unattributed, 20, guardTicks).values, {});
console.log('engine-target fixtures passed');
