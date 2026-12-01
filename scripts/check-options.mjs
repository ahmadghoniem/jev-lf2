/**
 * Offline check of the range and block options: the stand-off distance, when
 * run_in and run_out are offered, depth-only closing at the stand-off, and the
 * finite block — a run of blocks, then a rest, and nothing on a broken guard;
 * and the rush and run attack only into a window with a known end that the
 * hit reaches in time, counting the enemy sliding away; no follow-up question
 * after a hit, and no run in from the bot at an enemy in the dance of pain.
 *
 *   node scripts/check-options.mjs
 */

import assert from 'node:assert/strict';
import { buildOptions } from '../src/state/options.mjs';
import { executableOptions, planAction, standoffFor } from '../src/executor/actions.mjs';
import { createReflex } from '../src/executor/reflex.mjs';
import { drexPolicy } from '../src/executor/policies.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';
import { semanticState } from '../src/state/arena.mjs';
import '../src/executor/loop.mjs'; // a parse error in the loop stops every check (lf2-s10 round 2: a duplicate const went unseen)

const profile = profileFor('davis');
const me = { id: 11, frame: 0, guard: 0, x: 0, z: 0, facing: 'right', mp: 500, hp: 400, hpMax: 500 };
const foe = (x, z) => ({ slot: 1, name: 'John', x, z, facing: 'left', hp: 500, frame: 0,
  dx: x, dz: z, gap: Math.abs(x), zGap: Math.abs(z), range: Math.hypot(x, z),
  side: x >= 0 ? 'right' : 'left', infront: true, aligned: Math.abs(z) <= 13,
  doing: 'none' });

const at = (x, z) => ({ me, threats: [foe(x, z)], items: [], held: null, flying: [] });
const build = (arena, over = {}) => buildOptions({
  profile, nearest: Math.abs(arena.threats[0].dx),
  mp: 500, hp: 400, hpMax: 500, hasTarget: true,
  aligned: arena.threats[0].aligned, ...over });

const far = at(350, 0);
const mid = at(120, 0);
const optsFar = build(far);
const optsMid = build(mid);
console.log('standoffFor(davis) =', standoffFor(profile));
console.log('far(350): run_in?', 'run_in' in optsFar, ' run_out?', 'run_out' in optsFar,
  ' close?', 'close_distance' in optsFar);
console.log('mid(120): run_in?', 'run_in' in optsMid, ' run_out?', 'run_out' in optsMid);

const execFar = executableOptions(optsFar, { arena: far, profile });
const execMid = executableOptions(optsMid, { arena: mid, profile });
console.log('executable far:', Object.keys(execFar).filter((k) => k.startsWith('run')).join(','));
console.log('executable mid:', Object.keys(execMid).filter((k) => k.startsWith('run')).join(','));

// The stand-off: at x=120, well inside 150, close_distance should press NO
// sideways key, only close depth.
const off = at(120, 40);
const plan = planAction('close_distance', { arena: off, profile });
let held = [];
for (let i = 0; i < 40; i++) { const h = plan.step(off); if (h.hold.length) { held = h.hold; break; } }
console.log('close_distance at x=120,z=40 holds:', held.join('|') || '(none)', '(expect only depth)');
assert.deepStrictEqual(held, ['Comma'], 'close_distance inside standoff should hold only depth');

// Reflex: never blocks longer than its budget, then rests for the counter.
// Use John's plain punch (frame 60, bdefend 16) — frame 91 is dash_attack (bdefend 60, heavy hit).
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

// A broken guard must never block (against a blockable plain punch).
const broken = at(60, 0);
broken.me = { ...me, id: 2, frame: 112, waiting: 0, guard: 0 };
broken.threats[0].id = 2;
broken.threats[0].frame = 60;
broken.threats[0].waiting = 0;
broken.threats[0].yGap = 0;
const brokenRes = createReflex()(broken);
console.log('reflex on a broken guard:', brokenRes);
assert.strictEqual(brokenRes, null, 'broken guard must never block');

// The rush and the run attack (Henry): offered whatever the enemy is doing
// (the run-in window filter is gone, 2026-11-11), kept off only where nothing
// can hit it; told the window when the hit arrives inside it.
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
const rushText = (o) => buildOptions({ profile: henry, mp: 300, hp: 400, hpMax: 500, hasTarget: true,
  aligned: true, depth: 0, answerTicks: 10, enemyDoing: 'staggered', ...o }).rush_attack;
console.log('rush text, walking at 150:', rushText({ nearest: 150, enemyDoing: 'walking' }));
console.log('rush text, staggered at 150, 28 left:', rushText({ nearest: 150, windowLeft: 28 }));

// After a hit (Henry v Davis in a dance of pain, frame 226): no follow-up
// question; the grab up close, and beyond it the model's pick from the menu.
for (const x of [60, 250]) {
  const dance = { me: { id: 4, frame: 0, waiting: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 },
    threats: [{ ...foe(x, 0), id: 11, name: 'Davis', frame: 226, waiting: 0, y: 0, dy: 0, yGap: 0, doing: 'staggered', xComing: 0 }],
    items: [], held: null, flying: [], energy: [] };
  const asked = 'after_hit' in drexPolicy({ model: 'drex-v1.5' }, henry).questions({ wait: 'Hold position.' }, dance);
  const act = createReflex()(dance, { profile: henry })?.action ?? '-';
  console.log(`dance at ${x}: asked ${asked}, reflex ${act}`,
    x === 60 ? '(expect false, grab)' : '(expect false, -)');
  assert.strictEqual(asked, false);
  assert.strictEqual(act, x === 60 ? 'grab' : '-');
}

// Louis's transform is offered on every frame (cannotStart removed 2026-11-29: the executor presses it on a frame
// that takes it); the jump back only with the jump's carry behind.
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

// An enemy's force field standing 159 in front, 2 off our line, is in the
// state's danger list (what it does is in John's move list, not the entry), alongside a live flying ball (id 200, frame 0).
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
  assert.ok(!('does' in danger[1]), 'danger entries carry no per-entry "does" text');
  assert.strictEqual(off, 'below you');
}

// John's jump attack (frame 81) 20 away on our line, 60 above us, is seen
// coming; with us 60 above him (in the air) it is not. In the state an enemy
// 60 up and 2 off our depth is on our line.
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

// Round 3 invariants: defend kept while guard broken, no "MP arrives in T ticks",
// dodge_up/dodge_down off the menu (reflex keys only, the user 2026-11-22), close_in under Stop A, universal move + takes_effect_in.
{
  const oBroken = buildOptions({ profile, nearest: 80, mp: 10, hp: 400, hpMax: 500, hasTarget: true,
    myDoing: 'broken_guard', plainReach: 60, xGap: 150, reachStop: null });
  assert.ok('defend' in oBroken, 'defend must stay on menu while guard is broken');
  assert.ok(!('dodge_up' in oBroken) && !('dodge_down' in oBroken), 'dodge_up/dodge_down are not menu options');
  assert.ok('close_in' in oBroken, 'close_in offered under Stop A (reachStop == null)');
  for (const [k, v] of Object.entries(oBroken)) {
    assert.ok(!/reaches \d+, in \d+ ticks/.test(v), `no MP arrival hint allowed on ${k}: ${v}`);
  }
  const me2 = { id: 4, frame: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 };
  const johnCast = { id: 2, name: 'John', frame: 270, waiting: 0, x: 240, z: 0, dx: 240, dz: 0, dy: 0,
    gap: 240, zGap: 0, yGap: 0, infront: true, facing: 'left', doing: 'casting', hp: 500, mp: 200 };
  const stCast = semanticState({ arena: { me: me2, threats: [johnCast], allies: [], held: null, flying: [], walls: [] }, profile: null });
  assert.strictEqual(stCast.threats[0].move, 'casts a force field');
  assert.strictEqual(stCast.threats[0].takes_effect_in, 12);
  assert.strictEqual(stCast.danger.length, 0, 'no special forming force-field row in danger');
  console.log('round 3 invariants: ok');
}
{
  // The jump attack presses Attack only from a jump frame: a Jump that never took off (the fighter still on frame 0)
  // gets no Attack, and the plan ends there (lf2-s4 bug 1); a new plan from the air presses Attack once.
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
  // Henry's air arrow: its reach is the fall from the jump's top (about 150), not the flat arrow's 450, and the jump
  // lines up in depth first (lf2-s4 bug 2).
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
  // The grab walks only into the enemy it was asked about, and only while that enemy is dizzy (lf2-s4 bug 4).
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
  // What a hit does, by the game's fall rule: Henry's arrow (fall 60) dizzies a fresh enemy and knocks down one whose
  // meter is still up; Davis's punch (fall 20) takes three quick hits. With the enemy's meter, about this hit now.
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
  // A move of several hits on a dizzy enemy says once whether it knocks it down, from the meter hit by hit (lf2-s7 D4):
  // Davis's many_punch read "Its hits add up to knock the enemy down" and "but does not knock it down" side by side.
  const o = buildOptions({ profile: profileFor('Davis'), myId: 11, nearest: 40, mp: 300, hp: 450, hpMax: 500, hasTarget: true,
    plainReach: 60, xGap: 40, enemyFall: 52, pain: { left: 20, gone: 8 }, enemyDoing: 'dizzy', windowLeft: 20, answerTicks: 3 });
  const t = o.special_many_punch ?? '';
  console.log('many_punch on a dizzy enemy:', (t.match(/On the enemy as it is now[^.]*\./) ?? ['-'])[0]);
  assert.ok(/its 4 hits knock it down with the last/.test(t));
  assert.ok(!/does not knock it down|add up to knock/.test(t));
}
{
  // Follow-up windows (lf2-s7): offered when the window is near, pressed only in it, one rule from the frames.
  const { offer } = await import('../src/executor/policies.mjs');
  const keys = { up: 'KeyI', down: 'Comma', left: 'KeyJ', right: 'KeyL', attack: 'KeyK', jump: 'Space', defend: 'Period' };
  const me = (id, name, frame, mp = 300, waiting = 0) => ({ id, name, frame, waiting, x: 0, z: 0, y: 0, facing: 'right', mp, hp: 400, hpMax: 500 });
  const arenaAt = (m) => ({ me: m, threats: [foe(120, 0)], items: [], held: null, flying: [], allies: [], walls: [], answerTicks: 3 });
  const menu = (m) => Object.keys(offer(arenaAt(m), profileFor(m.name)));
  const ball = menu(me(11, 'Davis', 240));
  const early = menu(me(11, 'Davis', 270));
  const hold = menu(me(11, 'Davis', 121));
  const rudolfHold = menu(me(5, 'Rudolf', 121));
  // Davis's ball: keyed from frame 240, its window (246) opens 10 ticks on; Attack goes in the tick before.
  const plan = planAction('then_ball2', { arena: arenaAt(me(11, 'Davis', 240)), profile: profileFor('Davis'), keys });
  const davis = profileFor('Davis');
  const frames = (await import('../src/lf2data/tables.mjs')).framesFor(11);
  const taps = [];
  let f = 240, w = 0;
  for (let t = 0; t < 14; t++) {
    const s = plan.step(arenaAt(me(11, 'Davis', f, 300, w)), { down: [] });
    if (s.tap?.length) taps.push(`${t}:${s.tap.join('+')}`);
    w++; if (w > frames[f].wait) { f = frames[f].next; w = 0; }
  }
  const short = planAction('then_ball2', { arena: arenaAt(me(11, 'Davis', 240, 10)), profile: davis, keys }).step(arenaAt(me(11, 'Davis', 244, 10)), { down: [] });
  console.log(`follow-ups: Davis's ball at 240 ${ball.filter((k) => k.startsWith('then_')).join(' ')}, at many_punch's start ${early.filter((k) => k.startsWith('then_')).join(' ') || '-'};`
    + ` hold ${hold.filter((k) => k.startsWith('then_')).join(' ')}; Rudolf's hold ${rudolfHold.filter((k) => k.startsWith('then_')).join(' ') || '-'};`
    + ` ball2 keys ${taps.join(' ')}; short of MP ${!!short.short}`);
  assert.ok(ball.includes('then_ball2'));
  assert.ok(!early.some((k) => k.startsWith('then_')), 'not offered while the window is far');
  assert.ok(hold.includes('then_singlong') && hold.includes('then_many_punch'));
  assert.ok(!rudolfHold.some((k) => k.startsWith('then_')), "Rudolf's turn covers his hold's D J A");
  assert.deepStrictEqual(taps, ['9:KeyK'], 'Attack once, the tick before the window');
  assert.ok(short.short);
}
{
  // The rowing frames' links (the user, 2026-11-30): Rudolf's jump sword mid-flip, Davis's specials out of the roll; and
  // Dennis's last round running back into the first at no MP.
  const { offer } = await import('../src/executor/policies.mjs');
  const me = (id, name, frame) => ({ id, name, frame, waiting: 0, x: 0, z: 0, y: -60, vy: 2, facing: 'right', mp: 300, hp: 400, hpMax: 500 });
  const at = (m) => ({ me: m, threats: [foe(120, 0)], items: [], held: null, flying: [], allies: [], walls: [], answerTicks: 3 });
  const then = (id, name, frame) => Object.entries(offer(at(me(id, name, frame)), profileFor(name))).filter(([k]) => k.startsWith('then_'));
  const rudolf = then(5, 'Rudolf', 108).map(([k]) => k), rudolfBack = then(5, 'Rudolf', 100).map(([k]) => k);
  const davis = then(11, 'Davis', 102).map(([k]) => k);
  const dennis = Object.fromEntries(then(9, 'Dennis', 261));
  console.log(`rowing links: Rudolf mid-flip ${rudolf.join(' ')}, his other flip ${rudolfBack.join(' ') || '-'}; Davis's roll ${davis.join(' ')}; Dennis's loop: ${dennis.then_ball34 ?? '-'}`);
  assert.deepStrictEqual(rudolf, ['then_jump_sword']);
  assert.deepStrictEqual(rudolfBack, []);
  assert.deepStrictEqual(davis.sort(), ['then_jumphit', 'then_singlong']);
  assert.ok(/first round again, at no MP/.test(dennis.then_ball34 ?? ''));
}
{
  // #20 (council lf2-s9): a link that opens after an earlier one is offered and timed by its own start. Deep's 275 takes
  // only Jump and 276 adds Attack into jump_sword2; Woody's two teleports out of a jump both show; the executor presses
  // Attack for round 2 the tick before 276.
  const { offer } = await import('../src/executor/policies.mjs');
  const { framesFor } = await import('../src/lf2data/tables.mjs');
  const keys = { up: 'KeyI', down: 'Comma', left: 'KeyJ', right: 'KeyL', attack: 'KeyK', jump: 'Space', defend: 'Period' };
  const me = (id, name, frame, waiting = 0, y = 0) => ({ id, name, frame, waiting, x: 0, z: 0, y, vy: 0, facing: 'right', mp: 400, hp: 400, hpMax: 500 });
  const at = (m) => ({ me: m, threats: [foe(60, 0)], items: [], held: null, flying: [], allies: [], walls: [], answerTicks: 3 });
  const then = (m) => Object.keys(offer(at(m), profileFor(m.name))).filter((k) => k.startsWith('then_'));
  const deep = then(me(1, 'Deep', 275)), woody = then(me(10, 'Woody', 212, 0, -60));
  const frames = framesFor(1);
  const plan = planAction('then_jump_sword2', { arena: at(me(1, 'Deep', 275)), profile: profileFor('Deep'), keys });
  const taps = [];
  let f = 275, w = 0;
  for (let t = 0; t < 6; t++) {
    const s = plan.step(at(me(1, 'Deep', f, w)), { down: [] });
    if (s.tap?.length) taps.push(`${t}@${f}:${s.tap.join('+')}`);
    w++; if (w > frames[f].wait) { f = frames[f].next; w = 0; }
  }
  console.log(`#20: Deep at 275 ${deep.join(' ')}; Woody's jump ${woody.join(' ')}; round 2 keys ${taps.join(' ')}`);
  assert.ok(deep.includes('then_jump_sword2'), "Deep's Attack link on 276 is offered from 275");
  assert.deepStrictEqual(taps, ['1@275:KeyK'], 'Attack once, the tick before 276');
  assert.ok(woody.includes('then_teleport_Uj') && woody.includes('then_teleport_Dj'), "both of Woody's teleports");
}
{
  // A falling enemy is no longer hidden from attacks (council lf2-s8 D6, the user 2026-12-01: "remove it"): each attack
  // says whether its hit can touch a falling body (fall over 40, px.js @895685). Deep's D>A rounds after the first say
  // when the enemy is above the round's strike.
  const { offer } = await import('../src/executor/policies.mjs');
  const me = (id, name, frame) => ({ id, name, frame, waiting: 0, x: 0, z: 0, y: 0, vy: 0, facing: 'right', mp: 400, hp: 400, hpMax: 500 });
  const falling = { ...foe(200, 0), frame: 182, doing: 'falling', dy: -40 };
  const at = (m, t) => ({ me: m, threats: [t], items: [], held: null, flying: [], allies: [], walls: [], answerTicks: 3, nearest: t.gap });
  const firen = offer(at(me(7, 'Firen', 0), falling), profileFor('Firen'));
  const davis = offer(at(me(11, 'Davis', 0), falling), profileFor('Davis'));
  const firenBall = Object.entries(firen).find(([k]) => /ball/.test(k))?.[1] ?? '';
  const davisBall = Object.entries(davis).find(([k]) => /ball/.test(k))?.[1] ?? '';
  const deep = offer(at(me(1, 'Deep', 276), { ...foe(60, 0), frame: 181, doing: 'falling', dy: -80 }), profileFor('Deep'));
  console.log(`falling enemy 200 away: Firen's ball "${firenBall.match(/The enemy is falling[^.]*\./)?.[0]}"; Davis's ball "${davisBall.match(/The enemy is falling[^.]*\./)?.[0]}"; Deep's round 2: ${deep.then_jump_sword2 ?? '-'}`);
  assert.ok(/strong enough to touch a falling body/.test(firenBall), 'a fall-70 ball can hit a falling body');
  assert.ok(/too weak to touch a falling body/.test(davisBall), 'a fall-20 ball passes through');
  assert.ok(/above the \d+ this round's strike reaches/.test(deep.then_jump_sword2 ?? ''), "Deep's round 2 under an enemy 80 up");
}
{
  // An enemy move that steers along the lanes says so in the state (council lf2-s8 E; the user, 2026-12-01).
  const { semanticState } = await import('../src/state/arena.mjs');
  const me = { id: 11, name: 'Davis', frame: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 200, hp: 400, hpMax: 500 };
  const run = { ...foe(200, 20), id: 7, name: 'Firen', frame: 258, doing: 'attacking', mp: 200 };
  const s = semanticState({ arena: { me, threats: [run], allies: [], held: null, flying: [], items: [], walls: [] }, profile: profileFor('Davis') });
  const still = semanticState({ arena: { me, threats: [{ ...run, frame: 0, doing: 'neutral' }], allies: [], held: null, flying: [], items: [], walls: [] }, profile: profileFor('Davis') });
  console.log(`lane steer: Firen's burning run "${s.threats[0].steers}"; standing ${still.threats[0].steers ?? '-'}`);
  assert.ok(/1\.58 a tick; you walk up or down at 2\.5/.test(s.threats[0].steers ?? ''));
  assert.strictEqual(still.threats[0].steers, undefined);
}
