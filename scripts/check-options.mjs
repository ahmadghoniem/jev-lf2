
import assert from 'node:assert/strict';
import { buildOptions, moveFacts, fallFacts } from '../src/state/options.mjs';
import { planAction } from '../src/executor/actions.mjs';
import { createReflex } from '../src/executor/reflex.mjs';
import { profileFor, idFor } from '../src/lf2data/tables.mjs';
import { semanticState } from '../src/state/arena.mjs';
import { enemyMoves } from '../src/state/enemykit.mjs';
import { offer } from '../src/executor/policies.mjs';
import '../src/executor/loop.mjs';

{
  const { readArena, semanticState } = await import('../src/state/arena.mjs');
  const fighter = (slot, name, id, x, group) => ({
    slot, name, id, type: 0, x, y: 0, z: 400, qe: 400, $e: 400, Ke: 500,
    je: 100, Ts: 0, waiting: 0, As: slot ? 0 : 1, group, bo: slot === 0,
  });
  const entities = [fighter(0, 'Henry', 4, 707, 10), fighter(11, 'Firen', 7, 364, 21),
    { slot: 55, name: 'henry_arrow1', id: 201, type: 1, x: 693, y: -27, z: 401, Ts: 6, group: 21 },
    { slot: 56, name: 'firen_ball', id: 210, type: 3, x: 422, y: -35, z: 400, Ts: 1, qe: 500, group: 21 }];
  const tracking = () => ({ inFlight: true, closing: true, carried: false, passed: false, speed: 23, pace: 23, vz: 0 });
  const arena = readArena(entities, { slot: 0, stageWidth: 1800, motionTracker: tracking, energyTracker: tracking });
  const danger = semanticState({ arena }).danger;
  assert.ok(danger.some((item) => item.what === 'a normal ball' && item.distance > 200), 'a fast approaching ball outside 200 is visible');
  assert.ok(!danger.some((item) => item.what === 'arrow'), 'a spent arrow is absent from danger');
  assert.ok(!arena.items.find((item) => item.id === 201)?.hostile, 'a spent arrow cannot trigger the projectile reflex');

  const entitiesArrowFar = [fighter(0, 'Firen', 7, 707, 10), fighter(11, 'Henry', 4, 364, 21),
    { slot: 57, name: 'henry_arrow1', id: 201, type: 1, x: 457, y: -35, z: 405, Ts: 40, group: 21 }];
  const arrowArena = readArena(entitiesArrowFar, { slot: 0, stageWidth: 1800, motionTracker: tracking, energyTracker: tracking });
  assert.ok(semanticState({ arena: arrowArena }).danger.some((item) => item.what === 'arrow' && item.distance > 200),
    'a live arrow beyond 200 arriving within 20 ticks inside HIT_Z is visible');

  const { readFileSync } = await import('node:fs');
  const savedAt = (run, tick) => readFileSync(`runs/${run}/judgements.jsonl`, 'utf8')
    .split('\n').filter(Boolean).map(JSON.parse).find((r) => r.tick === tick)?.arena;
  for (const [label, run, tick, expectBall, expectNoArrow] of [
    ['Q2', '2026-10-30T21-20-45', 682, true, false],
    ['Q34', '2026-11-25T23-42-18', 279, true, false],
    ['Q35', '2026-11-25T23-42-18', 1015, true, true],
  ]) {
    const saved = savedAt(run, tick);
    assert.ok(saved, `${label} saved arena missing`);
    const d = semanticState({ arena: saved }).danger;
    if (expectBall) assert.ok(d.some((x) => x.what === 'a normal ball' && x.distance > 200), `${label} exposes far Firen ball`);
    if (expectNoArrow) assert.ok(!d.some((x) => x.what === 'arrow'), `${label} drops spent arrow`);
  }
}

const profile = profileFor('davis');

{
  const text = (me) => fallFacts({ flip_up: 'flip', stay_down: 'stay' }, {
    frames: { 215: { bdy: [{}] } }, arena: { me, threats: [] },
  }).stay_down;
  assert.match(text({ thrown: true, landingLoss: 30 }), /30 base HP/);
  assert.match(text({ thrown: true, landingLoss: 50 }), /50 base HP/);
  assert.doesNotMatch(text({ thrown: false, landingLoss: 0 }), /base HP/);
  assert.doesNotMatch(text({ thrown: true, lifted: true, landingLoss: 30 }), /base HP/);
}

{
  const profile = profileFor('freeze');
  const options = buildOptions({ profile, nearest: 100, mp: 500, hasTarget: true, enemyDoing: 'frozen', myId: 8 });
  assert.doesNotMatch(options.special_icicle, /does not hit a frozen enemy/, 'no frozen-enemy verdict in the menu (kit Fact School teaches it)');
  assert.match(options.special_icicle, /Fall meter \+20\./, 'icicle still prints its raw fall');
  assert.ok(!Object.values(options).some((text) => text.includes('starts its freeze again')));
}

for (const frame of [213, 214, 216, 217]) for (const guard of [0, 1, 2]) {
  const louis = { id: 6, name: 'Louis', frame, guard, x: 200, z: 0, dx: 200, dz: 0, gap: 200,
    zGap: 0, range: 200, infront: true, facing: 'left', doing: 'dashing', hp: 400, mp: 300 };
  const a = { me: { id: 11, frame: 0, x: 0, z: 0, hp: 400, mp: 300 }, threats: [louis],
    allies: [], items: [], held: null, flying: [], energy: [], walls: [] };
  const armour = semanticState({ arena: a, profile }).threats[0].armour;
  assert.equal(armour, guard <= 1 ? 'on' : 'off (guard above 1)');
  assert.equal(semanticState({ arena: { ...a, threats: [{ ...louis, id: 50, name: 'LouisEX' }] }, profile }).threats[0].armour, undefined);
}

// Our LouisEX running reads "running"; an enemy one still reads "attacking", since his run hits (12-26).
for (const frame of [9, 10, 11]) {
  const ex = { id: 50, name: 'LouisEX', slot: 3, frame, x: 0, z: 0, hp: 400, mp: 300, dx: 200, dz: 0, gap: 200, zGap: 0, range: 200, infront: true, facing: 'left' };
  const a = { threats: [], allies: [], items: [], held: null, flying: [], energy: [], walls: [] };
  assert.equal(semanticState({ arena: { ...a, me: ex }, profile: profileFor('LouisEX') }).me.stance, 'running');
}

{
  const freeze = profileFor('freeze');
  const column = freeze.moves.find((m) => m.name === 'icicle');
  const homing = profileFor('dennis').moves.find((m) => m.name === 'chasing_ball');
  const field = profileFor('john').moves.find((m) => m.name === 'energy_shield');
  assert.doesNotMatch(moveFacts(column, { distance: 150, depth: 7, profile: freeze, myDoing: 'blocking', myFrame: 110 }).join(' '), /walk into line/);
  assert.doesNotMatch(moveFacts(column, { distance: 150, depth: 7, profile: freeze, myDoing: 'neutral', myFrame: 0 }).join(' '), /step closer|Cast the attack|Attack from where you stand/);
  assert.doesNotMatch(moveFacts(column, { distance: 150, depth: 20, profile: freeze, myDoing: 'neutral', myFrame: 0 }).join(' '), /walk into line/);
  assert.match(moveFacts(column, { distance: 150, depth: 20, profile: freeze, myDoing: 'neutral', myFrame: 0 }).join(' '), /Reaches 218\./);
  assert.doesNotMatch(moveFacts(column, { distance: 150, depth: 20, profile: freeze, myDoing: 'neutral', myFrame: 0 }).join(' '), /off your line/, 'the line fact lives in state once, not in every ranged option');
  assert.doesNotMatch(moveFacts(column, { distance: 150, depth: 20, profile: freeze, myDoing: 'blocking', myFrame: 110 }).join(' '), /walk into line/);
  for (const depth of [4, 5, 9, 10, 13, 14]) {
    assert.doesNotMatch(moveFacts(column, { distance: 150, depth, profile: freeze }).join(' '), /step closer/);
    assert.doesNotMatch(moveFacts(homing, { distance: 150, depth, profile }).join(' '), /walk into line/);
    assert.doesNotMatch(moveFacts(field, { distance: 150, depth, profile }).join(' '), /walk into line/);
  }
}

{
  const louis = { id: 6, name: 'Louis', frame: 19, guard: 0, x: 200, z: 0, dx: 200, dz: 0, gap: 200,
    zGap: 0, range: 200, infront: true, facing: 'left', doing: 'attacking', hp: 400, mp: 300 };
  const a = { me: { id: 11, frame: 0, x: 0, z: 0, hp: 400, mp: 300 }, threats: [louis],
    allies: [], items: [], held: null, flying: [], energy: [], walls: [] };
  assert.equal(semanticState({ arena: a, profile }).threats[0].armour, 'on');
  assert.equal(semanticState({ arena: { ...a, threats: [{ ...louis, frame: 60 }] }, profile }).threats[0].armour, 'off (attacking)');
  const rule = enemyMoves(louis).join(' ');
  assert.match(rule, /throws off its armour for the rest of the fight, only below \d+ HP\. Until then the armour makes a hit deal a tenth/);
  assert.match(rule, /fire, ice and piercing hits get through, and the armour is off while it attacks or while its guard meter is above 1/);
}
const me = { id: 11, frame: 0, guard: 0, x: 0, z: 0, facing: 'right', mp: 500, hp: 400, hpMax: 500 };
const foe = (x, z) => ({ slot: 1, name: 'John', x, z, facing: 'left', hp: 500, frame: 0,
  dx: x, dz: z, gap: Math.abs(x), zGap: Math.abs(z), range: Math.hypot(x, z),
  side: x >= 0 ? 'right' : 'left', infront: true, aligned: Math.abs(z) <= 13,
  doing: 'none' });

const at = (x, z) => ({ me, threats: [foe(x, z)], items: [], held: null, flying: [] });

{
  const freeze = profileFor('Freeze');
  const arena = { me: { ...me, id: 8, name: 'Freeze', frame: 0 },
    threats: [{ ...foe(150, 7), id: 2, doing: 'neutral', y: 0, dy: 0 }],
    items: [], held: null, flying: [], energy: [], allies: [], walls: [] };
  const text = offer(arena, freeze).special_icicle;
  assert.doesNotMatch(text, /step closer|Cast the attack|Attack from where you stand/);
  const icicleStep = planAction('special_icicle', { arena, profile: freeze }).step(arena, { down: [] });
  assert.deepEqual(icicleStep.hold, []);
  assert.deepEqual(icicleStep.tap, ['Period', 'KeyL']);
  for (const frame of [110, 111]) {
    const blocked = { ...arena, me: { ...arena.me, frame } };
    const text = offer(blocked, freeze).special_icicle;
    assert.doesNotMatch(text, /step closer|walk into line|Attack from where you stand/);
  }
}

const off = at(120, 40);
const plan = planAction('close_distance', { arena: off, profile });
let held = [];
for (let i = 0; i < 40; i++) { const h = plan.step(off); if (h.hold.length) { held = h.hold; break; } }
console.log('close_distance at x=120,z=40 holds:', held.join('|') || '(none)', '(expect only depth)');
assert.deepStrictEqual(held, ['Comma'], 'close_distance inside standoff should hold only depth');

const reflex = createReflex();
const swing = at(60, 0);
swing.me = { ...me, id: 11, frame: 0, guard: 0 };
swing.threats[0].id = 2;
swing.threats[0].frame = 60;
swing.threats[0].waiting = 0;
swing.threats[0].yGap = 0;
let blocks = 0;
const seq = [];
for (let i = 0; i < 30; i++) { const r = reflex(swing); seq.push(r?.action === 'defend' ? 'B' : '.'); if (r?.action === 'defend') blocks++; }
console.log('reflex under a held swing (B=block, .=policy):', seq.join(''));
console.log('reflex blocks over 30 ticks:', blocks, '(expect a finite run then a rest)');
assert.ok(blocks > 0 && blocks < 30, `expected finite block run then rest, got ${blocks}`);

const broken = at(60, 0);
broken.me = { ...me, id: 2, frame: 112, waiting: 0, guard: 0 };
broken.threats[0].id = 2;
broken.threats[0].frame = 60;
broken.threats[0].waiting = 0;
broken.threats[0].yGap = 0;
const brokenRes = createReflex()(broken);
console.log('reflex on a broken guard:', brokenRes);
assert.strictEqual(brokenRes, null, 'broken guard must never block');

const henry = profileFor('henry');
const window = (o) => {
  const opts = buildOptions({ profile: henry, mp: 300, hp: 400, hpMax: 500, hasTarget: true,
    aligned: true, depth: 0, answerTicks: 10, enemyDoing: 'staggered', ...o });
  assert.ok(!('rush_attack' in opts), 'rush_attack must be removed');
  return 'run_attack' in opts ? 'run_attack' : '(none)';
};
assert.strictEqual(window({ nearest: 150, windowLeft: Infinity }), 'run_attack');
assert.strictEqual(window({ nearest: 150, windowLeft: Infinity, enemyDoing: 'walking' }), 'run_attack');
assert.strictEqual(window({ nearest: 260, windowLeft: 20, xComing: -5 }), 'run_attack');
assert.strictEqual(window({ nearest: 150, windowLeft: Infinity, enemyDoing: 'caught' }), 'run_attack');
assert.strictEqual(window({ nearest: 150, windowLeft: Infinity, enemyDoing: 'knocked_down', targetDown: true }), '(none)');
console.log('falling/walking/dance/caught/lying checks: ok');

for (const x of [60, 250]) {
  const dance = { me: { id: 4, frame: 0, waiting: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 },
    threats: [{ ...foe(x, 0), id: 11, name: 'Davis', frame: 226, waiting: 0, y: 0, dy: 0, yGap: 0, doing: 'staggered', xComing: 0 }],
    items: [], held: null, flying: [], energy: [] };
  const act = createReflex()(dance, { profile: henry })?.action ?? '-';
  console.log(`dance at ${x}: reflex ${act} (expect -: the dizzy grab is the model's menu option since 12-05)`);
  assert.strictEqual(act, '-');
}

{
  const louis = profileFor('louis');
  const t = (frame) => 'special_transform' in buildOptions({ profile: louis, nearest: 200, mp: 300, hp: 100, hpMax: 500,
    hasTarget: true, myId: 6, myFrame: frame });
  const jb = (room) => 'jump_back' in buildOptions({ profile, nearest: 60, mp: 500, hp: 400, hpMax: 500, hasTarget: true,
    roomBehind: room, myDoing: 'neutral' });
  const tRes = [0, 6, 60, 220, 215].map(t);
  const jbRes = [jb(101), jb(250)];
  console.log(`transform at standing 0, walking 6, punch 60, injured 220, crouch 215: ${tRes.join(' ')}; jump_back: ${jbRes.join(' ')}`);
  assert.deepStrictEqual(tRes, [true, true, true, true, true]);
  assert.deepStrictEqual(jbRes, [true, true]);
}

{
  const me2 = { id: 4, frame: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 };
  const field = (dz) => ({ name: 'john_ball', range: 159, dx: 159, dz, dy: -38, infront: true, aligned: false,
    zHalf: 16, field: true, damage: 40, knocksDown: true });
  const ball = { id: 200, frame: 0, name: 'john_ball', energy: true, range: 120, dx: 120, dz: 0, dy: -40, aligned: false, hostile: true };
  const { danger } = semanticState({ arena: { me: me2, threats: [], allies: [], held: null, flying: [ball], walls: [field(2)] }, profile: null });
  const off = semanticState({ arena: { me: me2, threats: [], allies: [], held: null, flying: [], walls: [field(20)] }, profile: null }).danger[0].line;
  console.log('danger:', JSON.stringify(danger), `; field 20 off: ${off}`);
  assert.strictEqual(danger.length, 2, 'expected both flying ball and standing force field');
  assert.strictEqual(danger[0].distance, 120);
  assert.strictEqual(danger[0].line, 'on your line');
  assert.strictEqual(danger[1].what, 'force field');
  assert.strictEqual(danger[1].distance, 159);
  assert.strictEqual(danger[1].line, 'on your line');
  assert.strictEqual(off, 'below you');
}

{
  const { incoming } = await import('../src/executor/reflex.mjs');
  const john = (dy) => ({ id: 2, name: 'John', frame: 81, waiting: 0, dx: 20, dz: 2, dy, gap: 20, zGap: 2, yGap: Math.abs(dy), facing: 'left' });
  const seen = [-60, 60].map((dy) => (incoming({ threats: [john(dy)] }, { within: 12 }) ? 'seen' : '-'));
  const me2 = { id: 4, frame: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 };
  const st = semanticState({ arena: { me: me2, threats: [{ ...john(-60), doing: 'attacking', hp: 400 }], allies: [], held: null, flying: [], walls: [] }, profile: null });
  console.log(`jump attack 60 above, 60 below: ${seen.join(' ')}; enemy 60 up, 2 off: ${st.threats[0].line}, move=${st.threats[0].move}, takes_effect_in=${st.threats[0].takes_effect_in}`);
  assert.deepStrictEqual(seen, ['seen', '-']);
  assert.strictEqual(st.threats[0].line, 'on your line');
  assert.strictEqual(st.threats[0].move, 'jump attack');
  assert.strictEqual(typeof st.threats[0].takes_effect_in, 'number');
}

{
  const oBroken = buildOptions({ profile, nearest: 80, mp: 10, hp: 400, hpMax: 500, hasTarget: true,
    myDoing: 'broken_guard', plainReach: 60, xGap: 150, reachStop: null });
  assert.ok('defend' in oBroken, 'defend must stay on menu while guard is broken');
  assert.ok('close_in' in oBroken, 'close_in offered under Stop A (reachStop == null)');
  const me2 = { id: 4, frame: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 };
  const johnCast = { id: 2, name: 'John', frame: 270, waiting: 0, x: 240, z: 0, dx: 240, dz: 0, dy: 0,
    gap: 240, zGap: 0, yGap: 0, infront: true, facing: 'left', doing: 'casting', hp: 500, mp: 200 };
  const stCast = semanticState({ arena: { me: me2, threats: [johnCast], allies: [], held: null, flying: [], walls: [] }, profile: null });
  assert.strictEqual(stCast.threats[0].move, 'casts a force field');
  assert.strictEqual(stCast.threats[0].takes_effect_in, 12);
  console.log('round 3 invariants: ok');
}
{
  const davis = { id: 11, frame: 0, guard: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 500, hp: 400, hpMax: 500 };
  const arena = { me: davis, threats: [foe(30, 0)], items: [], held: null, flying: [] };
  const plan = planAction('jump_attack', { arena, profile });
  const taps = [];
  for (let i = 0; i < 12; i++) taps.push(...(plan.step(arena).tap ?? []));
  const attackKey = 'KeyK';
  const grounded = taps.filter((k) => k === attackKey).length;
  const ended = [];
  for (let i = 0; i < 10; i++) ended.push(...(plan.step({ ...arena, me: { ...davis, frame: 212 } }).tap ?? []));
  assert.strictEqual(ended.length, 0, 'the plan ends after a take-off that never happened');
  const airPlan = planAction('jump_attack', { arena, profile });
  airPlan.step(arena);
  arena.me = { ...davis, frame: 212 };
  const airTaps = [];
  for (let i = 0; i < 10; i++) airTaps.push(...(airPlan.step(arena).tap ?? []));
  console.log('jump attack: Attack taps on the ground', grounded, '(expect 0), in the air', airTaps.filter((k) => k === attackKey).length, '(expect 1)');
  assert.strictEqual(grounded, 0, 'no Attack while the jump has not taken off');
  assert.strictEqual(airTaps.filter((k) => k === attackKey).length, 1, 'one Attack once airborne');
}
{
  const henryProfile = profileFor('henry');
  const air = henryProfile.moves.find((m) => m.name === 'jump_attack');
  console.log('henry air arrow range', air.range, '(expect about 150)');
  assert.ok(air.kind === 'ranged' && air.range > 100 && air.range < 200, 'air arrow reach from the fall');
  const henry = { id: 4, frame: 0, guard: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 };
  const off = { ...foe(120, 40), zGap: 40, dz: 40, aligned: false };
  const arena = { me: henry, threats: [off], items: [], held: null, flying: [] };
  const plan = planAction('jump_attack', { arena, profile: henryProfile });
  const first = plan.step(arena);
  console.log('henry air arrow 40 off the line: holds', first.hold.join('|'), 'taps', (first.tap ?? []).join('|'));
  assert.deepStrictEqual(first.hold, ['Comma'], 'steps down onto his line before jump_attack (line hold, owner 12-13)');
  assert.ok(!(first.tap ?? []).includes('Space'), 'no jump while off the line (line hold back, owner 12-13)');
}
{
  const davis = { id: 11, frame: 0, guard: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 };
  const dizzy = { ...foe(60, 30), id: 11, frame: 226 };
  const arena = { me: davis, threats: [dizzy], items: [], held: null, flying: [] };
  const plan = planAction('grab', { arena, profile });
  const walking = plan.step(arena).hold;
  const recovered = { ...arena, threats: [{ ...dizzy, frame: 0 }] };
  const other = { ...arena, threats: [{ ...dizzy, slot: 2 }] };
  console.log('grab: dizzy holds', walking.join('|'), '; recovered', plan.step(recovered).hold.join('|') || '(none)',
    '; another enemy', plan.step(other).hold.join('|') || '(none)');
  assert.deepEqual(walking, ['KeyL'], 'grab walks straight even when off the line');
  const turned = { ...arena, threats: [{ ...dizzy, x: -60 }] };
  const walk = planAction('grab', { arena, profile });
  assert.deepEqual(walk.step(turned).hold, ['KeyL'], 'grab uses the picked direction even if the target crosses');
  assert.deepEqual(walk.step(recovered).hold, [], 'grab stops when its target recovers');
  assert.deepEqual(walk.step(arena).hold, [], 'an expired grab never starts another pursuit');
  assert.strictEqual(plan.step(recovered).hold.length, 0, 'stops once it recovers');
  assert.strictEqual(plan.step(other).hold.length, 0, 'never walks to another enemy');
  const textAt = (depth) => buildOptions({ profile: profileFor('Davis'), myId: 11, hasTarget: true,
    enemyDoing: 'dizzy', nearest: 120, windowLeft: 30, depth }).grab;
  assert.match(textAt(0), /takes \d+ ticks after the keys/);
  assert.doesNotMatch(textAt(30), /ticks after the keys/);
}
{
  const opts = (name, id) => buildOptions({ profile: profileFor(name), myId: id, nearest: 60, mp: 200, hp: 450,
    hpMax: 500, hasTarget: true, plainReach: 60, xGap: 60, answerTicks: 3 });
  const henry = opts('Henry', 4).shoot;
  const davis = opts('Davis', 11).punch;
  console.log(`hit fall: Henry's arrow "${/Fall meter \+[0-9]+\./.exec(henry)?.[0]}"; Davis's punch "${/Fall meter \+[0-9]+\./.exec(davis)?.[0]}"`);
  assert.match(henry, /Fall meter \+60\./);
  assert.match(davis, /Fall meter \+20\./);
  assert.doesNotMatch(henry, /knocks it down|dizzies it|only staggers it/i);
  assert.doesNotMatch(davis, /knocks it down|dizzies it|only staggers it/i);
}
{
  const o = buildOptions({ profile: profileFor('Davis'), myId: 11, nearest: 40, mp: 300, hp: 450, hpMax: 500, hasTarget: true,
    plainReach: 60, xGap: 40, pain: { left: 20, gone: 8 }, enemyDoing: 'dizzy', windowLeft: 20, answerTicks: 3 });
  const t = o.special_many_punch ?? '';
  console.log('many_punch on a dizzy enemy:', (t.match(/Fall meter [0-9+, ]+\./) ?? ['-'])[0]);
  assert.ok(/Fall meter \+1, \+1, \+1, \+70\./.test(t));
}
{
  const { offer } = await import('../src/executor/policies.mjs');
  const keys = { up: 'KeyI', down: 'Comma', left: 'KeyJ', right: 'KeyL', attack: 'KeyK', jump: 'Space', defend: 'Period' };
  const me = (id, name, frame, mp = 300, waiting = 0) => ({ id, name, frame, waiting, x: 0, z: 0, y: 0, facing: 'right', mp, hp: 400, hpMax: 500 });
  const arenaAt = (m) => ({ me: m, threats: [foe(120, 0)], items: [], held: null, flying: [], allies: [], walls: [], answerTicks: 3 });
  const menu = (m) => Object.keys(offer(arenaAt(m), profileFor(m.name)));
  const ball = menu(me(11, 'Davis', 240));
  const early = menu(me(11, 'Davis', 270));
  const hold = menu(me(11, 'Davis', 121));
  const rudolfHold = menu(me(5, 'Rudolf', 121));
  const plan = planAction('then_energy_ball_2', { arena: arenaAt(me(11, 'Davis', 240)), profile: profileFor('Davis'), keys });
  const davis = profileFor('Davis');
  const frames = (await import('../src/lf2data/tables.mjs')).framesFor(11);
  const taps = [];
  let f = 240, w = 0;
  for (let t = 0; t < 14; t++) {
    const s = plan.step(arenaAt(me(11, 'Davis', f, 300, w)), { down: [] });
    if (s.tap?.length) taps.push(`${t}:${s.tap.join('+')}`);
    w++; if (w > frames[f].wait) { f = frames[f].next; w = 0; }
  }
  const short = planAction('then_energy_ball_2', { arena: arenaAt(me(11, 'Davis', 240, 10)), profile: davis, keys }).step(arenaAt(me(11, 'Davis', 244, 10)), { down: [] });
  console.log(`follow-ups: Davis's ball at 240 ${ball.filter((k) => k.startsWith('then_')).join(' ')}, at many_punch's start ${early.filter((k) => k.startsWith('then_')).join(' ') || '-'};`
    + ` hold ${hold.filter((k) => k.startsWith('then_')).join(' ')}; Rudolf's hold ${rudolfHold.filter((k) => k.startsWith('then_')).join(' ') || '-'};`
    + ` energy_blast_2 keys ${taps.join(' ')}; short of MP ${!!short.short}`);
  assert.ok(ball.includes('then_energy_ball_2'));
  assert.ok(early.includes('then_dragon_punch') && early.includes('then_leap_attack'), 'offered from the move start, however far off the window is (L19)');
  assert.ok(hold.includes('then_dragon_punch') && hold.includes('then_many_punch'));
  assert.ok(!rudolfHold.some((k) => k.startsWith('then_')), "Rudolf's turn covers his hold's D J A");
  assert.deepStrictEqual(taps, ['9:KeyK'], 'Attack once, the tick before the window');
  assert.ok(short.short);
}
{
  // Every special out of a neck hold and out of a ground roll shows its own price and damage, for every fighter (the
  // owner, 12-23: Deep's dash sword and Davis's many punch showed only their MP). The numbers are read off the frames
  // by hand: [price, damage].
  const { offer } = await import('../src/executor/policies.mjs');
  const { framesFor, idFor, profiles } = await import('../src/lf2data/tables.mjs');
  const { doing } = await import('../src/state/arena.mjs');
  const menu = (name, frame, more = {}) => {
    const me = { id: idFor(name), name: profileFor(name).name, frame, waiting: 0, x: 0, z: 0, y: 0, vy: 0, facing: 'right', mp: 400, hp: 400, hpMax: 500, ...more };
    return Object.fromEntries(Object.entries(offer({ me, threats: [foe(40, 0)], items: [], held: null, flying: [], allies: [], walls: [], answerTicks: 3, nearest: 40 }, profileFor(name)))
      .filter(([k]) => k.startsWith('then_') || k === 'turn_into_held'));
  };
  const seen = (texts) => Object.fromEntries(Object.entries(texts).map(([k, t]) =>
    [k, [Number(/MP cost (\d+)/.exec(t)?.[1] ?? 0), Number(/Damage is (\d+)\./.exec(t)?.[1] ?? NaN)]]));
  const HOLD = {
    bat: { then_punch: [0, 60] },
    davis: { then_dragon_punch: [225, 85], then_many_punch: [75, 50] },
    deep: { then_dash_sword: [75, 42] },
    dennis: { then_chasing_ball: [100, 40], then_many_foot: [75, 108], then_whirlwind_kick: [75, 140] },
    jack: { then_singlong: [125, 70] },
    louis: { then_whirlwind_throw: [75, 50] },
    louisEX: { then_air_push: [100, 80] },
  };
  const ROLL = {
    davis: { then_dragon_punch: [225, 85], then_leap_attack: [25, 50] },
    deep: { then_leap_attack: [75, 78], then_dash_sword: [150, 54] },
    rudolf: { then_leap_attack: [0, 35] },
    // The tiger dash starts from the crouch the roll ends in, not from the roll itself.
    woody: { then_turning_kick: [50, 60], then_tiger_dash: [200, 85] },
  };
  let holds = 0;
  for (const name of Object.keys(profiles)) {
    if (!framesFor(idFor(name))?.[121]) continue;
    assert.deepEqual(seen(name === 'rudolf' ? {} : menu(name, 121)), HOLD[name] ?? {}, `${name}: specials out of a hold`);
    holds += Object.keys(HOLD[name] ?? {}).length;
  }
  for (const name of Object.keys(ROLL)) assert.deepEqual(seen(menu(name, 102)), ROLL[name], `${name}: moves out of a ground roll`);
  // Played frame by frame, no game: the keys of each roll move land on a frame that takes them, and the leap attacks
  // of Davis and Deep get the second Attack they swing on (24 of 26 never did, scratch/then-leap.mjs).
  const play = (name, action) => {
    const id = idFor(name), frames = framesFor(id);
    const snap = (frame, waiting) => ({ me: { id, name: profileFor(name).name, frame, waiting, x: 0, z: 0, y: 0, vy: 0, facing: 'right', mp: 400, hp: 400, hpMax: 500 },
      threats: [foe(40, 0)], items: [], held: null, flying: [], allies: [], walls: [], nearest: 40 });
    const KEYS = { up: 'U', down: 'D', left: 'L', right: 'R', attack: 'A', jump: 'J', defend: 'B' };
    const plan = planAction(action, { arena: snap(102, 0), profile: profileFor(name), keys: KEYS });
    let frame = 102, waiting = 0;
    const seenFrames = [], pressed = [];
    let key = null; // counts from the tick after it is sent, and a finished combo waits until a frame takes it (px.js sg..dg have no timeout)
    for (let t = 0; t < 60; t++) {
      const out = plan.step(snap(frame, waiting), { down: [] });
      const f = frames[frame];
      const to = key && f.transitions?.[key];
      for (const k of out.tap ?? []) pressed.push(k);
      const combo = { BRJ: 'Fj', BRA: 'Fa', BUJ: 'Uj', BUA: 'Ua', BDA: 'Da', BDJ: 'Dj' }[pressed.slice(-3).join('')];
      if (to) key = null;
      if (out.tap?.length) key = combo ?? (out.tap.at(-1) === 'A' ? 'a' : null);
      if (combo) pressed.push('.');
      if (to) { frame = Math.abs(to); waiting = 0; }
      else if (++waiting > (f.wait ?? 0)) { waiting = 0; if (f.next === 999 || f.next <= 0) break; frame = Math.abs(f.next); }
      seenFrames.push(frame);
    }
    return { frames: seenFrames, pressed: pressed.join('') };
  };
  const STARTS = { davis: { then_dragon_punch: null, then_leap_attack: 293 }, deep: { then_leap_attack: 268, then_dash_sword: 290 }, rudolf: { then_leap_attack: 274 }, woody: { then_turning_kick: 260, then_tiger_dash: 252 } };
  for (const [name, moves] of Object.entries(STARTS)) {
    for (const [action, want] of Object.entries(moves)) {
      const at = want ?? profileFor(name).moves.find((m) => m.name === action.slice(5)).entry;
      const got = play(name, action);
      assert.ok(got.frames.includes(at), `${name} ${action} out of a roll reaches frame ${at}: ${got.pressed} ${[...new Set(got.frames)].join(' ')}`);
    }
  }
  assert.doesNotMatch(Object.values(menu('louis', 121)).join(' '), /first round again/, 'his throw carries its price on two frames; it is one round');
  // A Rudolf turned into another fighter gets that fighter's specials out of a hold, and no second transform (12-23).
  for (const name of Object.keys(HOLD)) {
    const turned = menu(name, 121, { turnedFrom: idFor('rudolf') });
    assert.deepEqual(turned, menu(name, 121), `turned into ${name}`);
  }
  assert.ok('turn_into_held' in menu('rudolf', 121));
  // Only a neck hold is a hold: no other frame of any fighter gives the hold menu (12-23: LouisEX's air push did).
  for (const name of Object.keys(profiles)) {
    for (const [i, f] of Object.entries(framesFor(idFor(name)) ?? {})) {
      if (f.name === 'catching' && f.state === 9) continue;
      assert.notEqual(doing({ id: idFor(name), slot: 90, frame: Number(i), waiting: 0 }), 'holding_enemy', `${name} frame ${i} ${f.name}`);
    }
  }
  assert.equal(doing({ id: idFor('louis'), slot: 90, frame: 276, waiting: 0 }), 'attacking', "Louis's running grab");
  assert.equal(menu('louisEX', 264).then_air_push, 'Another round of air push. Damage is 80. MP cost 100.');
  console.log(`specials out of a hold: ${holds}, each with its price and damage; the same after Rudolf turns`);
}
{
  const { offer } = await import('../src/executor/policies.mjs');
  const me = (id, name, frame) => ({ id, name, frame, waiting: 0, x: 0, z: 0, y: -60, vy: 2, facing: 'right', mp: 300, hp: 400, hpMax: 500 });
  const at = (m) => ({ me: m, threats: [foe(120, 0)], items: [], held: null, flying: [], allies: [], walls: [], answerTicks: 3 });
  const then = (id, name, frame) => Object.entries(offer(at(me(id, name, frame)), profileFor(name))).filter(([k]) => k.startsWith('then_'));
  const rudolf = then(5, 'Rudolf', 108).map(([k]) => k), rudolfBack = then(5, 'Rudolf', 100).map(([k]) => k);
  const davis = then(11, 'Davis', 102).map(([k]) => k);
  const dennis = Object.fromEntries(then(9, 'Dennis', 261));
  console.log(`rowing links: Rudolf mid-flip ${rudolf.join(' ')}, his other flip ${rudolfBack.join(' ') || '-'}; Davis's roll ${davis.join(' ')}; Dennis's loop: ${dennis.then_energy_ball_4 ?? '-'}`);
  assert.deepStrictEqual(rudolf, ['then_leap_attack']);
  assert.deepStrictEqual(rudolfBack, []);
  assert.deepStrictEqual(davis.sort(), ['then_dragon_punch', 'then_leap_attack']);
  assert.ok(/first round again, at no MP/.test(dennis.then_energy_ball_4 ?? ''));
}
{
  const { offer } = await import('../src/executor/policies.mjs');
  const { framesFor } = await import('../src/lf2data/tables.mjs');
  const keys = { up: 'KeyI', down: 'Comma', left: 'KeyJ', right: 'KeyL', attack: 'KeyK', jump: 'Space', defend: 'Period' };
  const me = (id, name, frame, waiting = 0, y = 0) => ({ id, name, frame, waiting, x: 0, z: 0, y, vy: 0, facing: 'right', mp: 400, hp: 400, hpMax: 500 });
  const at = (m) => ({ me: m, threats: [foe(60, 0)], items: [], held: null, flying: [], allies: [], walls: [], answerTicks: 3 });
  const then = (m) => Object.keys(offer(at(m), profileFor(m.name))).filter((k) => k.startsWith('then_'));
  const deep = then(me(1, 'Deep', 275)), woody = then(me(10, 'Woody', 212, 0, -60));
  const frames = framesFor(1);
  const plan = planAction('then_strike_2', { arena: at(me(1, 'Deep', 275)), profile: profileFor('Deep'), keys });
  const taps = [];
  let f = 275, w = 0;
  for (let t = 0; t < 6; t++) {
    const s = plan.step(at(me(1, 'Deep', f, w)), { down: [] });
    if (s.tap?.length) taps.push(`${t}@${f}:${s.tap.join('+')}`);
    w++; if (w > frames[f].wait) { f = frames[f].next; w = 0; }
  }
  console.log(`#20: Deep at 275 ${deep.join(' ')}; Woody's jump ${woody.join(' ')}; round 2 keys ${taps.join(' ')}`);
  assert.ok(deep.includes('then_strike_2'), "Deep's Attack link on 276 is offered from 275");
  assert.deepStrictEqual(taps, ['1@275:KeyK'], 'Attack once, the tick before 276');
  assert.ok(woody.includes('then_teleport_to_enemy') && !woody.includes('then_teleport_to_friend'), "Woody's teleport to the enemy; never the one to an ally (12-14, one-on-one)");
}
{
  const { offer } = await import('../src/executor/policies.mjs');
  const me = (id, name, frame) => ({ id, name, frame, waiting: 0, x: 0, z: 0, y: 0, vy: 0, facing: 'right', mp: 400, hp: 400, hpMax: 500 });
  const falling = { ...foe(200, 0), frame: 182, doing: 'falling', dy: -40 };
  const at = (m, t) => ({ me: m, threats: [t], items: [], held: null, flying: [], allies: [], walls: [], answerTicks: 3, nearest: t.gap });
  const { setMenuFiltersOff } = await import('../src/state/options.mjs');
  const firen = offer(at(me(7, 'Firen', 0), falling), profileFor('Firen'));
  assert.ok(Object.values(firen).every((text) => !/\babout \d/.test(text)), 'menu numbers omit about');
  const davisExplain = {};
  const davis = offer(at(me(11, 'Davis', 0), falling), profileFor('Davis'), davisExplain);
  assert.ok('special_energy_ball' in davis, 'a fall-20 ball is offered against a falling body');
  assert.ok(!(davisExplain.withheld ?? []).some((w) => /too weak|after the falling enemy lands/.test(w.because ?? '')),
    'no falling-enemy hide reason withholds anything');
  const firenBall = firen.special_fire_ball ?? '';
  const davisBall = davis.special_energy_ball ?? '';
  const deep = offer(at(me(1, 'Deep', 276), { ...foe(60, 0), frame: 181, doing: 'falling', dy: -80 }), profileFor('Deep'));
  console.log(`falling enemy 200 away: Firen's ball "${/Fall meter \+[0-9]+\./.exec(firenBall)?.[0]}"; Davis's ball "${/Fall meter \+[0-9]+\./.exec(davisBall)?.[0]}"; Deep's round 2: ${deep.then_strike_2 ?? '-'}`);
  assert.match(firenBall, /Fall meter \+70\./);
  assert.match(davisBall, /Fall meter \+20\./);
  assert.ok(!/falling body|lands in \d+ ticks/.test(`${firenBall} ${davisBall}`.replace(/lands in \d+ ticks after the keys/g, '')), 'no falling-body verdict sentences');
  assert.ok(/The enemy is 80 up; this round's strike reaches \d+\./.test(deep.then_strike_2 ?? ''), "Deep's round 2 under an enemy 80 up");
}
{
  const { semanticState } = await import('../src/state/arena.mjs');
  const me = { id: 11, name: 'Davis', frame: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 200, hp: 400, hpMax: 500 };
  const run = { ...foe(200, 20), id: 7, name: 'Firen', frame: 258, doing: 'attacking', mp: 200 };
  const s = semanticState({ arena: { me, threats: [run], allies: [], held: null, flying: [], items: [], walls: [] }, profile: profileFor('Davis') });
  const still = semanticState({ arena: { me, threats: [{ ...run, frame: 0, doing: 'neutral' }], allies: [], held: null, flying: [], items: [], walls: [] }, profile: profileFor('Davis') });
  console.log(`enemy move: ${s.threats[0].move}; steering omitted`);
  assert.strictEqual(s.threats[0].move, 'charges forward on fire');
  assert.strictEqual(s.threats[0].steers, undefined);
  assert.strictEqual(s.me.edge_behind, undefined);
  assert.strictEqual(s.threats[0].edge_behind, undefined);
  assert.strictEqual(still.threats[0].steers, undefined);
}
{
  const { readFileSync } = await import('node:fs');
  const t34 = readFileSync('runs/2026-12-05T08-51-44/ticks.jsonl', 'utf8')
    .split('\n').filter(Boolean).map(JSON.parse).find((r) => r.tick === 34);
  assert.ok(t34, 'tick 34 of 08-51-44 missing');
  const t = t34.threats[0];
  const arena34 = {
    me: { ...t34.me, id: 10, name: 'Woody', hpMax: 500, y: 0 },
    threats: [{ ...t, id: 9, gap: Math.abs(t.dx), zGap: Math.abs(t.dz), yGap: Math.abs(t.dy),
      range: Math.hypot(t.dx, t.dz), y: t.dy, infront: (t.dx >= 0) === (t34.me.facing === 'right'),
      aligned: Math.abs(t.dz) <= 13 }],
    items: [], held: null, flying: [], energy: [], ownEnergy: [], allies: [], walls: [],
    nearest: Math.abs(t.dx), answerTicks: 3,
  };
  const woodyOpts = offer(arena34, profileFor('Woody'));
  assert.ok('line_up' in woodyOpts, 'Woody at 08-51-44 tick 34 (dz 79) must be offered line_up');
  assert.match(woodyOpts.line_up, /\d+ ticks after the keys/, 'line_up shows lining-up time');
  assert.ok('punch' in woodyOpts, 'off-line punch stays offered at dz 79 (no outOfReach hide, the owner 12-08)');

  const firenOpts = buildOptions({ profile: profileFor('Firen'), myId: 7, nearest: 200, mp: 400, hp: 400, hpMax: 500,
    hasTarget: true, aligned: true, depth: 0 });
  assert.ok('special_fire_run' in firenOpts, 'fire_run stays offered at gap 200');
  assert.ok('punch' in firenOpts, 'out-of-reach punch stays offered at gap 200');
  const dennisOpts = buildOptions({ profile: profileFor('Dennis'), myId: 9, nearest: 200, mp: 400, hp: 400, hpMax: 500,
    hasTarget: true, aligned: true, depth: 0 });
  assert.ok('special_whirlwind_kick' in dennisOpts, 'whirlwind_kick stays offered at gap 200');
  assert.ok('punch' in dennisOpts, 'out-of-reach punch stays offered at gap 200');

  const davisOpts = buildOptions({ profile: profileFor('Davis'), myId: 11, nearest: 50, mp: 400, hp: 400, hpMax: 500,
    hasTarget: true, aligned: true, depth: 0, enemyDoing: 'dizzy', vulnerable: true, windowLeft: 20,
    pain: { left: 20, gone: 10 }, answerTicks: 3 });
  assert.match(davisOpts.special_dragon_punch, /It hits 3 ticks after the keys/, '3-key special fireTicks is 1 higher (two-beat gap, 12-08)');
  assert.match(davisOpts.special_energy_ball, /leaves 11 ticks after the keys|gets there/, '3-key ranged special includes 1-tick lead');
  const receding = buildOptions({ profile: profileFor('Davis'), myId: 11, nearest: 200, mp: 400, hp: 400, hpMax: 500,
    hasTarget: true, aligned: true, depth: 0, xComing: -20, enemyDoing: 'dizzy', vulnerable: true, windowLeft: 5,
    pain: { left: 5, gone: 25 }, answerTicks: 3 });
  const badRe = /Infinity|recovers before you arrive|cannot be answered|cannot move or block before this arrives/;
  for (const [k, text] of [...Object.entries(davisOpts), ...Object.entries(receding)]) {
    assert.doesNotMatch(text, badRe, `forbidden text in ${k}: ${text}`);
  }

  const jumpFoe = { slot: 11, id: 9, name: 'Dennis', frame: 212, waiting: 0, x: 100, y: -50, vy: 0, z: 0,
    dx: 100, dz: 0, dy: -50, gap: 100, zGap: 0, yGap: 50, range: 100, side: 'right', infront: true,
    aligned: true, onScreen: true, facing: 'left', doing: 'in_the_air', hp: 500, mp: 200, vulnerable: false, helpless: false };
  const jumpArena = { me: { ...me, id: 10, name: 'Woody', frame: 0 }, threats: [jumpFoe],
    allies: [], held: null, items: [], flying: [], energy: [], ownEnergy: [], walls: [], nearest: 100 };
  const jumpState = semanticState({ arena: jumpArena, profile: profileFor('Woody') });
  assert.ok(!('height' in jumpState.threats[0]), 'no height in the state (the owner, 12-08: not worth adding)');
  assert.strictEqual(typeof jumpState.threats[0].lands_in_ticks, 'number');
  assert.ok('special_tiger_dash' in offer(jumpArena, profileFor('Woody')));

  const j50 = readFileSync('runs/2026-12-05T08-51-44/judgements.jsonl', 'utf8')
    .split('\n').filter(Boolean).map(JSON.parse).find((r) => r.tick === 50);
  assert.ok(j50?.arena, 'tick 50 of 08-51-44 missing');
  const st50 = semanticState({ arena: j50.arena, profile: profileFor('Woody') });
  assert.strictEqual(st50.danger[0].side, 'behind');
  assert.match(st50.danger[0].what, /chases/);

  // 1. Off-line held charges stay offered at gap=250, dz=30
  const offCharge = (name, id) => offer({
    me: { ...me, id, name, frame: 0 },
    threats: [{ ...foe(250, 30), id: 2, doing: 'neutral', y: 0, dy: 0 }],
    items: [], held: null, flying: [], energy: [], ownEnergy: [], allies: [], walls: [], nearest: 250, answerTicks: 3,
  }, profileFor(name));
  assert.ok('special_fire_run' in offCharge('Firen', 7), 'fire_run offered off-line (gap 250, dz 30)');
  assert.ok('special_whirlwind_kick' in offCharge('Dennis', 9), 'whirlwind_kick offered off-line (gap 250, dz 30)');

  // 2. Dizzy punch prints the super_punch contact reach (one number, 12-08); no binary reach verdicts.
  for (const [name, id, gap, contact] of [['Davis', 11, 65, 67], ['Deep', 1, 80, 82], ['Dennis', 9, 82, 84]]) {
    const dizzyOpts = offer({
      me: { ...me, id, name, frame: 0 },
      threats: [{ ...foe(gap, 0), id: 11, frame: 226, doing: 'dizzy', vulnerable: true, helpless: true, y: 0, dy: 0 }],
      items: [], held: null, flying: [], energy: [], ownEnergy: [], allies: [], walls: [], nearest: gap, answerTicks: 3,
    }, profileFor(name));
    assert.ok('punch' in dizzyOpts, `${name} punch offered on dizzy enemy at gap ${gap}`);
    assert.doesNotMatch(dizzyOpts.punch, /reaching/, `${name} dizzy punch prints no reach (L19)`);
    assert.doesNotMatch(dizzyOpts.punch, /already inside its reach|out of its reach|beyond its reach/, 'no binary reach verdict');
  }

  // 3. Lift and burst/whirlwind wide-area hitboxes
  const areaOffer = (name, id, gap, dz, infront = true) => offer({
    me: { ...me, id, name, frame: 0 },
    threats: [{ ...foe(infront ? gap : -gap, dz), id: 2, doing: 'neutral', infront, side: infront ? 'right' : 'left', y: 0, dy: 0 }],
    items: [], held: null, flying: [], energy: [], ownEnergy: [], allies: [], walls: [], nearest: gap, answerTicks: 3,
  }, profileFor(name));
  assert.ok('special_sonata_of_the_death' in areaOffer('Henry', 4, 60, 50), 'sonata_of_the_death offered at gap 60, dz 50');
  assert.ok('special_sonata_of_the_death' in areaOffer('Henry', 4, 120, 50, false), 'sonata_of_the_death offered behind at gap 120, dz 50');
  assert.ok('special_sonata_of_the_death' in areaOffer('Henry', 4, 140, 70), 'sonata_of_the_death stays offered outside box depth');
  assert.ok('special_explosion' in areaOffer('Firen', 7, 60, 25), 'explosion offered at gap 60, dz 25');
  assert.ok('special_explosion' in areaOffer('Firen', 7, 60, 25, false), 'explosion offered behind at gap 60, dz 25');
  assert.ok('special_whirlwind' in areaOffer('Freeze', 8, 100, 20), 'whirlwind offered at gap 100, dz 20');

  // 4. Interceptable objects: projected ball arrival and stream/burst/whirlwind forms
  const ball180 = { slot: 51, id: 207, name: 'davis_ball', energy: true, frame: 0, x: 180, z: 0, dx: 180, dz: 0,
    range: 180, speed: 14, infront: true, hostile: true, closing: true };
  const dragonIntercept = offer({
    me: { ...me, id: 11, name: 'Davis', frame: 0 },
    threats: [{ ...foe(300, 0), id: 2, doing: 'neutral', y: 0, dy: 0 }],
    items: [], held: null, flying: [ball180], energy: [ball180], ownEnergy: [], allies: [], walls: [], nearest: 300, answerTicks: 3,
  }, profileFor('Davis'));
  assert.ok('special_dragon_punch' in dragonIntercept, 'dragon_punch offered to intercept ball at range 180 speed 14');

  const ball120 = { ...ball180, x: 120, dx: 120, range: 120 };
  for (const [name, id, key] of [['Firen', 7, 'special_inferno'], ['Freeze', 8, 'special_whirlwind']]) {
    const o = offer({
      me: { ...me, id, name, frame: 0 },
      threats: [{ ...foe(300, 0), id: 2, doing: 'neutral', y: 0, dy: 0 }],
      items: [], held: null, flying: [ball120], energy: [ball120], ownEnergy: [], allies: [], walls: [], nearest: 300, answerTicks: 3,
    }, profileFor(name));
    assert.ok(key in o, `${key} stays offered to intercept ball at range 120`);
  }

  // 6. falling enemies no longer hide anything: fire_run is offered with its raw fall,
  // even though it arrives after the falling enemy lands.
  const falling30 = { ...foe(40, 30), id: 2, frame: 181, doing: 'falling', y: -195, vy: -4, dy: -195 };
  const exCharge = {};
  const firenFall = offer({
    me: { ...me, id: 7, name: 'Firen', frame: 0 },
    threats: [falling30],
    items: [], held: null, flying: [], energy: [], ownEnergy: [], allies: [], walls: [], nearest: 40, answerTicks: 3,
  }, profileFor('Firen'), exCharge);
  assert.ok('special_fire_run' in firenFall, 'fire_run stays offered against a falling enemy');
  assert.match(firenFall.special_fire_run ?? '', /Fall meter \+[0-9]+\./);
  assert.ok(!(exCharge.withheld ?? []).some((w) => /after the falling enemy lands|too weak/.test(w.because ?? '')),
    'no falling-enemy hide reason withholds anything');

  // C7: held weapon modes (punch: standing 30; run_attack: running 40; summon_sword keeps both)
  const iceHeld = { id: 213, name: 'weapon7' };
  const freezeSwordOpts = buildOptions({ profile: profileFor('Freeze'), myId: 8, nearest: 50, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true, held: iceHeld });
  assert.match(freezeSwordOpts.punch, /Swing your ice sword from where you stand: 30\./);
  assert.doesNotMatch(freezeSwordOpts.punch, /on the run|\b40\b/);
  assert.match(freezeSwordOpts.run_attack, /Run in and swing your ice sword: 40\./);
  assert.doesNotMatch(freezeSwordOpts.run_attack, /\b30\b/);
  const summonOpts = buildOptions({ profile: profileFor('Freeze'), myId: 8, nearest: 50, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true });
  assert.match(summonOpts.special_summon_sword, /Swing damage 30\./);

  // C7 + 12-14 (the owner: "you give the model the knowledge that if he steps in he can deal more damage ... it needs to
  // be generalized for all the other options"): phoenix_palm at 200 prints the damage here and the best band closer
  // in; at 100, inside the best band, only the one number.
  const louis200 = buildOptions({ profile: profileFor('Louis'), myId: 6, nearest: 200, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true });
  assert.match(louis200.special_phoenix_palm, /Reaches 495\. .*Damage is 55 here; 60 within 110\./);
  assert.doesNotMatch(louis200.special_phoenix_palm, /up close/);
  const louis100 = buildOptions({ profile: profileFor('Louis'), myId: 6, nearest: 100, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true });
  assert.match(louis100.special_phoenix_palm, /Damage is 60\./);
  const rudolf120 = buildOptions({ profile: profileFor('Rudolf'), myId: 5, nearest: 120, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true });
  assert.match(rudolf120.special_five_ninja_stars ?? '', /Damage is 22 per shot here; 25 within 51\./);

  // C7: single-band shots print "Reaches R." and "Damage is D." without duplicate
  const henry200 = buildOptions({ profile: profileFor('Henry'), myId: 4, nearest: 200, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true });
  assert.match(henry200.shoot, /Reaches 450\. .*Damage is 40\./);
  assert.doesNotMatch(henry200.shoot, /up close|Damage drops with distance/);
  assert.match(henry200.special_five_arrows, /Fires a fan of 5\./);

  // C7: early phases & chasing & fan drift qualifiers
  const rudolf50 = buildOptions({ profile: profileFor('Rudolf'), myId: 5, nearest: 50, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true });
  const rudolf200 = buildOptions({ profile: profileFor('Rudolf'), myId: 5, nearest: 200, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true });
  assert.match(rudolf50.special_five_ninja_stars, /Damage is 25 per shot\./);
  assert.match(rudolf200.special_five_ninja_stars, /Damage is 22 per shot here; 25 within 51\./);
  assert.doesNotMatch(rudolf200.special_five_ninja_stars, /in its first 2 ticks out/);
  const dennis200 = buildOptions({ profile: profileFor('Dennis'), myId: 9, nearest: 200, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true });
  assert.match(dennis200.special_chasing_ball, /Damage is 40\.\s/);
  assert.doesNotMatch(dennis200.special_chasing_ball, /in its first/, 'no non-current damage band, only the current damage');
  assert.match(dennis200.special_energy_ball, /hit within 264\./);
  assert.doesNotMatch(dennis200.special_energy_ball, /hit only|only within/, 'no only verdict on the drift range');

  // C7: held moves drop "keeps going until your MP runs out" and cap travel at stage roomAhead
  const firenHeld = buildOptions({ profile: profileFor('Firen'), myId: 7, nearest: 150, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true, roomAhead: 200 });
  assert.doesNotMatch(firenHeld.special_fire_run, /keeps going until your MP runs out/);
  assert.match(firenHeld.special_fire_run, /Held on, it takes 40 MP every 12 ticks/);
  const firenLow = buildOptions({ profile: profileFor('Firen'), myId: 7, nearest: 150, mp: 90, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true, roomAhead: 200 });
  assert.equal(firenLow.special_fire_run, firenHeld.special_fire_run, 'a held move reads the same at any MP (12-16)');
  assert.doesNotMatch(firenHeld.special_inferno, /keeps going until your MP runs out/);
  assert.match(firenHeld.special_inferno, /Held on, it takes 32 MP every 12 ticks/);
  const dennisHeld = buildOptions({ profile: profileFor('Dennis'), myId: 9, nearest: 150, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true, roomAhead: 200 });
  assert.doesNotMatch(dennisHeld.special_whirlwind_kick, /keeps going until your MP runs out/);
  assert.match(dennisHeld.special_whirlwind_kick, /Held on, it takes 34 MP every 8 ticks/);

  // C7: flip_up prints both bodyless and crouch tick counts
  const flipArena = {
    me: { slot: 0, id: 11, name: 'Davis', frame: 180, waiting: 0, x: 300, y: -40, z: 400, hp: 400, hpMax: 500, mp: 200, facing: 'right', guard: 0 },
    threats: [{ ...foe(100, 0), id: 2, doing: 'neutral', y: 0, dy: 0 }],
    items: [], held: null, flying: [], energy: [], ownEnergy: [], allies: [], walls: [], nearest: 100, answerTicks: 7,
  };
  const flip180 = offer(flipArena, profileFor('Davis')).flip_up;
  const flip186 = offer({ ...flipArena, me: { ...flipArena.me, frame: 186 } }, profileFor('Davis')).flip_up;
  assert.match(flip180, /The flip lasts 10 ticks.*crouch for 3 ticks/);
  assert.match(flip186, /The flip lasts 11 ticks.*crouch for 3 ticks/);
  assert.doesNotMatch(`${flip180} ${flip186}`, /nothing can hit you|can be hit/);

  // C8 & C9: no special has empty description; D7 wording shared in menu and enemykit while state look stays short
  const d7Clause = 'casts a force field in front that reflects most balls back, stops the rest, and hurts anyone who walks into it (40, knocks down unblocked)';
  const d7Menu = 'Cast a force field in front that reflects most balls back, stops the rest, and hurts anyone who walks into it (40, knocks down unblocked)';
  const johnOpts = buildOptions({ profile: profileFor('John'), myId: 2, nearest: 50, mp: 500, hp: 200, hpMax: 500, hasTarget: true, aligned: true });
  assert.ok(johnOpts.special_energy_shield.includes(d7Menu), 'John menu line uses D7 clause');
  assert.match(johnOpts.special_heal_self, /100 HP over 100 ticks.*does not stop it/);
  assert.ok(!('special_heal_other' in johnOpts), 'the heal orb is a teammate move: not on the one-on-one menu (12-15)');
  const woody1v1 = buildOptions({ profile: profileFor('Woody'), myId: idFor('Woody'), nearest: 200, mp: 500, hp: 400, hasTarget: true, aligned: true });
  assert.ok('special_teleport_to_enemy' in woody1v1 && !('special_teleport_to_friend' in woody1v1), 'no ally-only move on the menu (12-14)');
  assert.ok(enemyMoves({ id: 2, name: 'John' }).some((l) => l.includes(d7Clause)), 'John enemyMoves shares D7 clause');
  const { enemyMoveNow } = await import('../src/state/enemykit.mjs');
  assert.strictEqual(enemyMoveNow({ id: 2, name: 'John', frame: 270 }), 'casts a force field');
  const rudolfOpts = buildOptions({ profile: profileFor('Rudolf'), myId: 5, nearest: 50, mp: 500, hp: 200, hpMax: 500, hasTarget: true, aligned: true });
  assert.match(rudolfOpts.special_shadow_clones, /2 copies.*10 HP each/);
  assert.match(rudolfOpts.special_invisibility, /180 ticks.*nothing can hit you.*MP does not refill/);
  const louisGrab = buildOptions({ profile: profileFor('Louis'), myId: 6, nearest: 15, mp: 500, hp: 200, hpMax: 500, hasTarget: true, aligned: true });
  assert.match(louisGrab.special_whirlwind_throw, /65 if you are close, 50 from a spin/);
  const henry100 = buildOptions({ profile: profileFor('Henry'), myId: 4, nearest: 100, mp: 500, hp: 500, hpMax: 500,
    hasTarget: true, aligned: true });
  assert.match(henry100.special_sonata_of_the_death, /loses 20 HP when it lands/);

  // C10: state.me.keys_in_ticks equals answerTicks, instructions drop delay and drink sentence, drinking has open_ticks
  const { buildAsk } = await import('../src/executor/policies.mjs');
  const drinkArena = {
    me: { slot: 0, id: 11, name: 'Davis', frame: 0, waiting: 0, x: 300, y: 0, z: 400, hp: 400, hpMax: 500, mp: 200, facing: 'right', guard: 0 },
    threats: [{ ...foe(100, 0), id: 2, frame: 56, doing: 'drinking', vulnerable: true, helpless: true, y: 0, dy: 0, weaponId: 122 }],
    items: [{ slot: 50, id: 122, name: 'weapon6', holder: 1, hp: 310 }],
    held: null, flying: [], energy: [], ownEnergy: [], allies: [], walls: [], nearest: 100, answerTicks: 7,
  };
  const ask = buildAsk({ arena: drinkArena, options: offer(drinkArena, profileFor('Davis')), profile: profileFor('Davis'), audience: 'student' });
  assert.strictEqual(ask.state.me.keys_in_ticks, 7);
  assert.strictEqual(ask.state.threats[0].open_ticks, 155); // milk drains 2 a tick
  assert.doesNotMatch(ask.questions.action.instructions, /Your keys go in|is drinking and cannot/);
  const beerAsk = buildAsk({ arena: { ...drinkArena, threats: [{ ...drinkArena.threats[0], weaponId: 123 }], items: [{ slot: 50, id: 123, name: 'weapon8', holder: 1, hp: 201 }] },
    options: offer(drinkArena, profileFor('Davis')), profile: profileFor('Davis'), audience: 'student' });
  assert.strictEqual(beerAsk.state.threats[0].open_ticks, 51); // beer drains 4 a tick
  console.log('C7-C10 option/state checks: ok');
}
{
  const firen = profileFor('Firen');
  const menuAt = (gap, roomAhead, roomBehind = 500) => buildOptions({ profile: firen, nearest: gap, mp: 400,
    hp: 400, hpMax: 500, hasTarget: true, aligned: true, roomAhead, roomBehind });
  assert.equal(menuAt(20, 0).run_in, 'Run toward the enemy to close the distance. Running covers 9.6 a tick, walking 5.', 'run in remains offered nearby and at the edge (12-30)');
  assert.doesNotMatch(menuAt(100, 100, 0).run_out, /stage edge is/, 'the room behind is in the state, not on run out (12-17, F16)');
  assert.ok(!('roll_away' in menuAt(100, 100)), 'no roll-away option (the owner, 12-16: "agreed we remove it")');
  assert.doesNotMatch(menuAt(100, 100).jump_back, /Needs \d+ of ground behind you/, 'jump_back prints no ground number (12-19)');
  // L19 (12-19): jump back at every distance with one description; no distance-covered numbers.
  assert.equal(menuAt(400, 100).jump_back, menuAt(60, 100).jump_back, 'jump_back offered at 400 with the same text as at 60');
  assert.doesNotMatch(menuAt(60, 100).jump_back, /further away|out of the enemy's reach/);
  const board = (extra = {}, foeAt = {}) => ({ me: { ...me, id: 7, name: 'Firen', x: 300, z: 300 },
    threats: [{ ...foe(700, 300), id: 11, name: 'Davis', dx: 400, gap: 400, range: 400, zGap: 0, dz: 0, infront: true, aligned: true, onScreen: true, doing: 'neutral', waiting: 0, ...foeAt }],
    allies: [], held: null, items: [], flying: [], energy: [], ownEnergy: [], walls: [], nearest: 400, stageWidth: 1600, answerTicks: 3, ...extra });
  assert.match(offer(board(), profileFor('Firen')).close_distance, /stopping 150 away/, 'live stop: shooting range');
  assert.match(offer(board({ closeStop: 230 }), profileFor('Firen')).close_distance, /stopping 230 away/, "a board's own stop is printed (data builders)");
  assert.ok('close_in' in offer(board({}, { onScreen: false }), profileFor('Firen')), 'close in offered with the enemy off screen');

  // No wall hide (the owner, 12-11): both retreats stay on the menu with 50 behind, their room need in the text.
  const short = (extra = {}) => buildOptions({ profile: firen, nearest: 100, mp: 400, hp: 400, hpMax: 500,
    hasTarget: true, aligned: true, roomAhead: 500, roomBehind: 50, ...extra });
  const atWall = short();
  assert.ok('run_out' in atWall && 'jump_back' in atWall, 'retreats offered with 50 behind');

  // room_behind is a number on state.me only.
  const { semanticState } = await import('../src/state/arena.mjs');
  const st = semanticState({ arena: { me: { ...me, id: 11, name: 'Davis', x: 300 }, threats: [{ ...foe(450, 0), id: 2, x: 450, dx: 450 }],
    allies: [], held: null, flying: [], energy: [], ownEnergy: [], walls: [], nearest: 150, stageWidth: 1800 }, profile });
  assert.strictEqual(st.me.room_behind, 300);
  const lineAt = (dz) => semanticState({ arena: board({}, { z: 300 + dz, dz, zGap: Math.abs(dz) }), profile: profileFor('Firen') }).threats[0].line;
  assert.equal(lineAt(15), 'on your line', '15 off is on the line: the game hits under 16');
  assert.equal(lineAt(16), 'below you');
  assert.ok(!('room_behind' in st.threats[0]), 'no room_behind on threats');
  const noWidth = semanticState({ arena: { me: { ...me, id: 11, name: 'Davis', x: 300 }, threats: [{ ...foe(150, 0), id: 2 }],
    allies: [], held: null, flying: [], energy: [], ownEnergy: [], walls: [], nearest: 150 }, profile });
  assert.ok(!('room_behind' in noWidth.me), 'no room_behind without a stage width');

  // Freeze ice_blast counts the caster's forward step: the miss zone lives on the
  // move (move.spawnDeadzone, computed once and shared), not in the menu text
  // (the owner, 12-09: the miss zone leaves the menu).
  const freeze = profileFor('Freeze');
  assert.equal(freeze.moves.find((m) => m.name === 'ice_blast')?.spawnDeadzone, 19,
    'ice_blast miss zone counts the caster step');
  const iceText = buildOptions({ profile: freeze, myId: 8, nearest: 60, mp: 300, hp: 400, hpMax: 500,
    hasTarget: true, aligned: true }).special_ice_blast;
  assert.doesNotMatch(iceText, /Misses if overlapping/, 'no miss-zone clause in the menu');

  // Area moves print their up/down reach; no binary reach verdicts anywhere.
  const firenArea = buildOptions({ profile: firen, myId: 7, nearest: 60, mp: 300, hp: 400, hpMax: 500,
    hasTarget: true, aligned: true }).special_explosion;
  assert.match(firenArea, /37 off line/, 'explosion prints its up/down reach');
  const freezeArea = buildOptions({ profile: freeze, myId: 8, nearest: 100, mp: 300, hp: 400, hpMax: 500,
    hasTarget: true, aligned: true }).special_whirlwind;
  assert.match(freezeArea, /30 off line/, 'whirlwind prints its up/down reach');
  const { index } = await import('../src/lf2data/tables.mjs');
  const badReach = /already inside its reach|inside its reach now|out of its reach now|beyond its reach now|short of reach/;
  for (const name of ['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf']) {
    const id = index.find((r) => r.type === 0 && r.character?.toLowerCase() === name.toLowerCase())?.id;
    for (const aligned of [true, false]) {
      const opts = buildOptions({ profile: profileFor(name), myId: id, nearest: 150, mp: 400, hp: 400,
        hpMax: 500, hasTarget: true, aligned, depth: 30 });
      for (const [k, text] of Object.entries(opts)) assert.doesNotMatch(text, badReach, `${name} ${k} has no reach verdict`);
    }
  }
  console.log('reach, room and walk-in checks: ok');
}
