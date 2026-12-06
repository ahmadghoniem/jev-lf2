
import assert from 'node:assert/strict';
import { buildOptions, moveFacts, fallFacts } from '../src/state/options.mjs';
import { planAction } from '../src/executor/actions.mjs';
import { createReflex } from '../src/executor/reflex.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';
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
  assert.ok(options.special_icicle.includes('does not hit a frozen enemy'));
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

{
  const freeze = profileFor('freeze');
  const column = freeze.moves.find((m) => m.name === 'icicle');
  const homing = profileFor('dennis').moves.find((m) => m.name === 'chasing_blast');
  const field = profileFor('john').moves.find((m) => m.name === 'energy_shield');
  assert.doesNotMatch(moveFacts(column, { distance: 150, depth: 7, profile: freeze, myDoing: 'blocking', myFrame: 110 }).join(' '), /walk into line/);
  assert.doesNotMatch(moveFacts(column, { distance: 150, depth: 7, profile: freeze, myDoing: 'neutral', myFrame: 0 }).join(' '), /step closer|Cast the attack|Attack from where you stand/);
  assert.match(moveFacts(column, { distance: 150, depth: 20, profile: freeze, myDoing: 'neutral', myFrame: 0 }).join(' '), /walk into line/);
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
  assert.deepEqual(planAction('special_icicle', { arena, profile: freeze }).step(arena, { down: [] }).hold, ['Comma']);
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
  return ['rush_attack', 'run_attack'].filter((k) => k in opts).join(',') || '(none)';
};
const all = '(expect rush_attack,run_attack)';
assert.strictEqual(window({ nearest: 150, windowLeft: Infinity }), 'rush_attack,run_attack');
assert.strictEqual(window({ nearest: 150, windowLeft: Infinity, enemyDoing: 'walking' }), 'rush_attack,run_attack');
assert.strictEqual(window({ nearest: 260, windowLeft: 20, xComing: -5 }), 'rush_attack,run_attack');
assert.strictEqual(window({ nearest: 150, windowLeft: Infinity, enemyDoing: 'caught' }), 'rush_attack,run_attack');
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
  assert.deepStrictEqual(jbRes, [false, true]);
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
  assert.deepStrictEqual(first.hold, ['Comma'], 'steps down into line before the jump');
  assert.ok(!(first.tap ?? []).includes('Space'), 'no jump while off the line');
}
{
  const davis = { id: 11, frame: 0, guard: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 };
  const dizzy = { ...foe(60, 0), id: 11, frame: 226 };
  const arena = { me: davis, threats: [dizzy], items: [], held: null, flying: [] };
  const plan = planAction('grab', { arena, profile });
  const walking = plan.step(arena).hold;
  const recovered = { ...arena, threats: [{ ...dizzy, frame: 0 }] };
  const other = { ...arena, threats: [{ ...dizzy, slot: 2 }] };
  console.log('grab: dizzy holds', walking.join('|'), '; recovered', plan.step(recovered).hold.join('|') || '(none)',
    '; another enemy', plan.step(other).hold.join('|') || '(none)');
  assert.ok(walking.length > 0, 'walks into the dizzy enemy');
  assert.strictEqual(plan.step(recovered).hold.length, 0, 'stops once it recovers');
  assert.strictEqual(plan.step(other).hold.length, 0, 'never walks to another enemy');
}
{
  const opts = (name, id, enemyFall) => buildOptions({ profile: profileFor(name), myId: id, nearest: 70, mp: 200, hp: 450,
    hpMax: 500, hasTarget: true, plainReach: 60, xGap: 70, enemyFall, answerTicks: 3 });
  const said = (text) => (/its hit (knocks it down|dizzies it|only staggers it)/.exec(text) ?? [])[1] ?? '-';
  const henry0 = said(opts('Henry', 4, 0).shoot);
  const henry35 = said(opts('Henry', 4, 35).shoot);
  const davis30 = said(opts('Davis', 11, 30).punch);
  const fresh = opts('Davis', 11, null).punch;
  console.log(`hit outcome: Henry's arrow at meter 0 ${henry0}, at 35 ${henry35}; Davis's punch at 30 ${davis30}; no meter: ${/third quick hit dizzies it/.test(fresh)}`);
  assert.strictEqual(henry0, 'dizzies it');
  assert.strictEqual(henry35, 'knocks it down');
  assert.strictEqual(davis30, 'dizzies it');
  assert.ok(/third quick hit dizzies it/.test(fresh));
}
{
  const o = buildOptions({ profile: profileFor('Davis'), myId: 11, nearest: 40, mp: 300, hp: 450, hpMax: 500, hasTarget: true,
    plainReach: 60, xGap: 40, enemyFall: 52, pain: { left: 20, gone: 8 }, enemyDoing: 'dizzy', windowLeft: 20, answerTicks: 3 });
  const t = o.special_many_punch ?? '';
  console.log('many_punch on a dizzy enemy:', (t.match(/On the enemy as it is now[^.]*\./) ?? ['-'])[0]);
  assert.ok(/its 4 hits knock it down with the last/.test(t));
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
  const plan = planAction('then_energy_blast_2', { arena: arenaAt(me(11, 'Davis', 240)), profile: profileFor('Davis'), keys });
  const davis = profileFor('Davis');
  const frames = (await import('../src/lf2data/tables.mjs')).framesFor(11);
  const taps = [];
  let f = 240, w = 0;
  for (let t = 0; t < 14; t++) {
    const s = plan.step(arenaAt(me(11, 'Davis', f, 300, w)), { down: [] });
    if (s.tap?.length) taps.push(`${t}:${s.tap.join('+')}`);
    w++; if (w > frames[f].wait) { f = frames[f].next; w = 0; }
  }
  const short = planAction('then_energy_blast_2', { arena: arenaAt(me(11, 'Davis', 240, 10)), profile: davis, keys }).step(arenaAt(me(11, 'Davis', 244, 10)), { down: [] });
  console.log(`follow-ups: Davis's ball at 240 ${ball.filter((k) => k.startsWith('then_')).join(' ')}, at many_punch's start ${early.filter((k) => k.startsWith('then_')).join(' ') || '-'};`
    + ` hold ${hold.filter((k) => k.startsWith('then_')).join(' ')}; Rudolf's hold ${rudolfHold.filter((k) => k.startsWith('then_')).join(' ') || '-'};`
    + ` energy_blast_2 keys ${taps.join(' ')}; short of MP ${!!short.short}`);
  assert.ok(ball.includes('then_energy_blast_2'));
  assert.ok(!early.some((k) => k.startsWith('then_')), 'not offered while the window is far');
  assert.ok(hold.includes('then_dragon_punch') && hold.includes('then_many_punch'));
  assert.ok(!rudolfHold.some((k) => k.startsWith('then_')), "Rudolf's turn covers his hold's D J A");
  assert.deepStrictEqual(taps, ['9:KeyK'], 'Attack once, the tick before the window');
  assert.ok(short.short);
}
{
  const { offer } = await import('../src/executor/policies.mjs');
  const me = (id, name, frame) => ({ id, name, frame, waiting: 0, x: 0, z: 0, y: -60, vy: 2, facing: 'right', mp: 300, hp: 400, hpMax: 500 });
  const at = (m) => ({ me: m, threats: [foe(120, 0)], items: [], held: null, flying: [], allies: [], walls: [], answerTicks: 3 });
  const then = (id, name, frame) => Object.entries(offer(at(me(id, name, frame)), profileFor(name))).filter(([k]) => k.startsWith('then_'));
  const rudolf = then(5, 'Rudolf', 108).map(([k]) => k), rudolfBack = then(5, 'Rudolf', 100).map(([k]) => k);
  const davis = then(11, 'Davis', 102).map(([k]) => k);
  const dennis = Object.fromEntries(then(9, 'Dennis', 261));
  console.log(`rowing links: Rudolf mid-flip ${rudolf.join(' ')}, his other flip ${rudolfBack.join(' ') || '-'}; Davis's roll ${davis.join(' ')}; Dennis's loop: ${dennis.then_energy_blast_4 ?? '-'}`);
  assert.deepStrictEqual(rudolf, ['then_leap_attack']);
  assert.deepStrictEqual(rudolfBack, []);
  assert.deepStrictEqual(davis.sort(), ['then_dragon_punch', 'then_leap_attack']);
  assert.ok(/first round again, at no MP/.test(dennis.then_energy_blast_4 ?? ''));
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
  assert.ok(woody.includes('then_teleport_to_enemy') && woody.includes('then_teleport_to_friend'), "both of Woody's teleports");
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
  assert.ok(!('special_energy_blast' in davis), 'a fall-20 ball is hidden against a falling body');
  assert.ok(davisExplain.withheld.some((w) => w.option === 'special_energy_blast' && w.rule === 'targetDown' && /too weak/.test(w.because)),
    'fall-20 ball withheld reason cites weak fall');
  setMenuFiltersOff(['targetDown']);
  const davisUnfiltered = offer(at(me(11, 'Davis', 0), falling), profileFor('Davis'));
  setMenuFiltersOff([]);
  const firenBall = firen.special_fire_ball ?? '';
  const davisBall = davisUnfiltered.special_energy_blast ?? '';
  const deep = offer(at(me(1, 'Deep', 276), { ...foe(60, 0), frame: 181, doing: 'falling', dy: -80 }), profileFor('Deep'));
  console.log(`falling enemy 200 away: Firen's ball "${firenBall.match(/The enemy is falling[^.]*\./)?.[0]}"; Davis's ball (hidden by default, unfiltered): "${davisBall.match(/The enemy is falling[^.]*\./)?.[0]}"; Deep's round 2: ${deep.then_strike_2 ?? '-'}`);
  assert.ok(!/strong enough to touch a falling body/.test(firenBall), 'moot falling-body sentence omitted when targetDown filter is on');
  assert.ok(/too weak to touch a falling body/.test(davisBall), 'a fall-20 ball passes through when filter is off');
  assert.ok(/above the \d+ this round's strike reaches/.test(deep.then_strike_2 ?? ''), "Deep's round 2 under an enemy 80 up");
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
