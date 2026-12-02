/**
 * Offline check of the motion reads behind the dodge and the walk:
 *   1. an enemy's held weapon swaying must not read as a projectile
 *   2. a weapon pausing mid-flight must not release the dodge early, and one
 *      standing still is not coming however we walk
 *   3. no attack options while the enemy is down
 *   4. no left/right tap-flip when the enemy stands on top of us
 *   5. a run left going is stopped before the next stance
 *
 *   node scripts/check-motion.mjs
 */

import assert from 'node:assert/strict';
import { createItemMotion } from '../src/state/arena.mjs';
import { buildOptions } from '../src/state/options.mjs';
import { planAction } from '../src/executor/actions.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';

const profile = profileFor('firen');

// --- 1. carried weapon: sway next to its holder is not a projectile
const motion = createItemMotion();
const holder = { x: 100, z: 200 };
let r = '';
for (let t = 0; t < 8; t++) {
  // the weapon sits in the hand: same x as the holder, swaying ±3, dz 2
  const sway = [0, 3, 1, -2, 2, -1, 3, 0][t];
  const m = motion({ slot: 50, x: holder.x - 10 + sway, y: 0, z: holder.z + 2, range: 40 + sway },
                    [{ ...holder, x: holder.x + Math.round(sway / 2), z: holder.z }]);
  r += (m.carried ? 'C' : '.') + (m.inFlight ? 'F' : '-');
}
console.log('1) held weapon swaying:', r, '(expect C and no F)');
// a genuinely thrown weapon: leaves the holder fast
const flight = createItemMotion();
let r2 = '';
for (let t = 0; t < 8; t++) {
  const x = 100 - t * 12;
  const m = flight({ slot: 51, x, y: 0, z: 200, range: Math.abs(x - 0) },
                    [{ x: 100, z: 200 }]);
  r2 += (m.carried ? 'C' : '.') + (m.inFlight ? 'F' : '-') + (m.closing ? 'c' : '.');
}
console.log('   real throw:', r2, '(expect F from launch, c from the read after it)');

// --- 2. a weapon pausing mid-flight keeps closing (inclusive two-read test)
const pause = createItemMotion();
const seq = [144, 137, 132, 128, 123, 123, 123, 123, 120];
const closings = seq.map((range) => pause({ slot: 52, x: range, y: 0, z: 0, range }).closing);
console.log('2) closing across a mid-flight pause:', closings.map((c) => (c ? 'c' : '.')).join(''),
  '(expect no gap at the 123,123,123 stall)');

// --- 2b. a weapon standing still while we walk toward it is not coming
// (2026-10-17T17-24-01, ticks 591-621: shurikens stuck in their flight frame)
const stuck = createItemMotion();
const walk = [0, 0, 0, 0, 0, 4, 8, 12, 16, 20].map((meX) =>
  stuck({ slot: 53, x: 300, y: 0, z: 0, dx: 300 - meX, dz: 0, range: 300 - meX }).closing);
console.log('2b) closing on a still weapon as we walk to it:', walk.map((c) => (c ? 'c' : '.')).join(''),
  '(expect no c once it has stood still for 4 reads)');

// --- 3. no attack options while the enemy is down
const me = { slot: 0, x: 0, z: 0, y: 0, facing: 'right', hp: 400, hpMax: 500, mp: 500, frame: 0, waiting: 0, alive: true, name: 'Firen', human: true };
const optsDown = buildOptions({ profile, nearest: 300, mp: 500, hp: 400, hpMax: 500,
  hasTarget: true, aligned: true, enemyDoing: 'knocked_down', targetDown: true, canDo: () => true });
const attacks = Object.keys(optsDown).filter((k) =>
  k === 'punch' || k.startsWith('special_') || k === 'shoot' || k.endsWith('attack'));
console.log('3) attack options with the enemy down:', attacks.length ? attacks.join(',') : '(none)');

// --- 4. the tap-flip: enemy wobbling ±4 on top of us must not flip the
// sideways key. One plan for the whole wobble, as the loop keeps one per
// answer; keepApart steps away in one direction, so presses are expected.
const keys = { up: 'KeyI', down: 'Comma', left: 'KeyJ', right: 'KeyL', attack: 'KeyK', jump: 'Space', defend: 'Period' };
const arena = (dx) => ({ me, threats: [{ slot: 11, x: dx, z: 0, y: 0, dx, dz: 0, gap: Math.abs(dx), zGap: 0, range: Math.abs(dx), infront: dx >= 0, aligned: true }], items: [], held: null, flying: [], nearest: Math.abs(dx) });
let flips = 0, presses = 0;
let last = null;
const plan = planAction('close_distance', { arena: arena(-4), profile, keys });
for (const dx of [-4, 1, -3, 2, -4, 1]) {
  const h = plan.step(arena(dx));
  const now = h.hold.find((k) => k === keys.left || k === keys.right) ?? null;
  if (now && last && now !== last) flips++;
  if (now) presses++;
  last = now;
}
console.log(`4) presses across the wobble: ${presses}, direction flips: ${flips} (expect 0 flips)`);
// The same over a downed enemy, under a special's order: the order waits for
// it to get up, and meanwhile steps off it in one direction rather than
// turning to face it with each step (2026-10-19T19-55-20, ticks 1866-1890).
const deepMe = { ...me, id: 1 };   // data id 1: Deep
const downAt = (dx) => { const a = arena(dx); a.me = deepMe; a.threats[0] = { ...a.threats[0], doing: 'knocked_down', frame: 230 }; return a; };
const sPlan = planAction('special_jump_sword_Da', { arena: downAt(-11), profile: profileFor('deep'), keys });
let sFlips = 0, sLast = null;
const sSeen = [-11, 6, -8, 9, -12, 7].map((dx) => {
  const h = sPlan.step(downAt(dx), { down: [] });
  const ks = [...h.hold, ...(h.tap ?? [])];
  const now = ks.find((k) => k === keys.left || k === keys.right) ?? null;
  if (now && sLast && now !== sLast) sFlips++;
  if (now) sLast = now;
  return ks.join('+') || '-';
});
console.log(`4b) special_jump_sword_Da over a downed enemy: ${sSeen.join(' ')}, direction flips: ${sFlips} (expect one direction, 0 flips)`);

// --- 5. a run left going by run_in is stopped before the next stance starts
// (2026-10-10T09-43-38, ticks 371-412: close_distance, then jump_back, ran
// Deep on into Rudolf). Running right: Left once, nothing inside the
// double-tap window, then the stance itself once the run has ended.
const deep = profileFor('deep');
const runner = (frame) => ({ ...me, id: 1, slot: 5, frame, facing: 'right' });   // data id 1: Deep
const ahead = (frame, dx) => ({ ...arena(dx), me: runner(frame) });
for (const [name, dx] of [['close_distance', 200], ['jump_back', 60]]) {
  const p = planAction(name, { arena: ahead(9, dx), profile: deep, keys });
  const seen = [9, 10, 11, 0, 0, 0, 0, 0, 0].map((f) => p.step(ahead(f, dx), { down: [] }).hold.join('+') || '-');
  console.log(`5) ${name} from a run: ${seen.join(' ')} (expect KeyJ, nothing until 7 ticks after it, then the stance's own keys)`);
}

// --- 6. a wall between us and the enemy: the special is keyed at once,
// whether or not the wooden box is on our line.
{
  const davis = profileFor('davis');
  const at = (wallDz) => ({ ...arena(60), me: { ...me, id: 11 },
    walls: [{ name: 'weapon3', x: 30, z: wallDz, dx: 30, dz: wallDz, half: 8, zHalf: 16 }] });
  for (const wallDz of [0, 60]) {
    const p = planAction('special_many_punch', { arena: at(wallDz), profile: davis, keys });
    const h = p.step(at(wallDz), { down: [] });
    console.log(`6) many_punch, wooden box at dz ${wallDz}: hold ${h.hold.join('+') || '-'}, tap ${(h.tap ?? []).join('+') || '-'}`
      + ' (expect a tap of Defend)');
  }
}
// Touching an ice column with no way round it on the stage, the walk swings
// at it, once per swing, and not with the enemy attacking close by.
{
  const boxed = (doingNow, foeDoing = 'standing') => ({ ...arena(200), me: { ...me, id: 11, frame: doingNow === 'attacking' ? 61 : 0 },
    stageDepth: { top: -10, bottom: 15 },
    walls: [{ name: 'freeze_column', x: 25, z: 0, dx: 25, dz: 0, half: 10, zHalf: 16, breaks: true }] });
  const p = planAction('close_distance', { arena: boxed('standing'), profile: profileFor('davis'), keys });
  const seen = ['standing', 'attacking', 'standing'].map((d) => p.step(boxed(d), { down: [] }).hold.join('+') || '-');
  const near = boxed('standing');
  near.threats = [{ ...near.threats[0], x: 90, dx: 90, gap: 90, range: 90, doing: 'attacking' }];
  const stone = boxed('standing');
  stone.walls = [{ ...stone.walls[0], name: 'weapon1', breaks: false }];
  const q = planAction('close_distance', { arena: stone, profile: profileFor('davis'), keys });
  console.log(`6b) boxed in by a column: ${seen.join(' ')}; enemy attacking 90 away: ${p.step(near, { down: [] }).hold.join('+') || '-'}`
    + `; by a stone: ${q.step(stone, { down: [] }).hold.join('+') || '-'} (expect KeyK - KeyK, then no KeyK, then no KeyK)`);
}

// --- 7. close_distance from far off lines up only to a hit's reach in depth
// (2026-10-19T22-42-22, ticks 719-741: up, nothing, down from 600 away);
// near, to within a step as before.
{
  const davis = profileFor('davis');
  const at = (dx, dz) => { const a = arena(dx); a.me = { ...me, id: 11 }; a.threats[0] = { ...a.threats[0], z: dz, dz, zGap: Math.abs(dz) }; return a; };
  const keysAt = (dx, dz) => planAction('close_distance', { arena: at(dx, dz), profile: davis, keys }).step(at(dx, dz), { down: [] }).hold.join('+') || '-';
  console.log(`7) close_distance, 8 off in depth: from 600 ${keysAt(600, 8)}, from 600 at 16 off ${keysAt(600, 16)}, from 60 ${keysAt(60, 8)}`
    + ' (expect KeyL; KeyL+Comma; a depth key)');
}

// --- 7b. a punch within half a body: facing the enemy it attacks at once,
// facing away it steps off first (Deep v Freeze, note at 41.9 s).
{
  const deepP = profileFor('deep');
  const at = (dx) => { const a = arena(dx); a.me = { ...me, id: 1 }; return a; };
  const first = (dx) => { const h = planAction('punch', { arena: at(dx), profile: deepP, keys }).step(at(dx), { down: [] });
    return `${h.hold.join('+') || '-'}/${(h.tap ?? []).join('+') || '-'}`; };
  console.log(`7b) punch 10 away, facing it: ${first(10)}; with it 10 behind: ${first(-10)} (expect -/KeyK; a step away, no Attack)`);
}

// --- 7c. over a lying enemy the step off goes on to 40, not 20.
{
  const sp = planAction('special_jump_sword_Da', { arena: downAt(-5), profile: profileFor('deep'), keys });
  const seen = [-5, 8, 16, 24, 32, 41, 41].map((dx) => sp.step(downAt(dx), { down: [] }).hold.join('+') || '-');
  console.log(`7c) stepping off a lying enemy at gaps 5..41: ${seen.join(' ')} (expect one direction until 41)`);
}

// --- 8. defend while running: a hit coming is rolled under with Defend at
// once; with nothing coming the run is stopped first (2026-10-20T11-00-16,
// ticks 166 and 179: Back skidded John into Dennis's kick).
{
  const run = (foeFrame) => {
    const a = arena(60);
    a.me = { ...me, id: 1, frame: 9, facing: 'right' };
    a.threats[0] = { ...a.threats[0], id: 9, name: 'Dennis', frame: foeFrame, facing: 'left', doing: 'attacking' };
    return a;
  };
  const hot = planAction('defend', { arena: run(281), profile: profileFor('deep'), keys }).step(run(281), { down: [] });
  const calm = planAction('defend', { arena: run(0), profile: profileFor('deep'), keys }).step(run(0), { down: [] });
  console.log(`8) defend while running: kick coming ${hot.hold.join('+') || '-'}; nothing coming ${calm.hold.join('+') || '-'} (expect Period; KeyJ)`);

  // 8b. Defend held from a block into a standing frame starts no block, so it
  // is let go for one tick and pressed again (2026-10-20T16-58-22, ticks 83-88).
  const stand = run(281); stand.me = { ...stand.me, frame: 0 };
  const plan = planAction('defend', { arena: stand, profile: profileFor('deep'), keys });
  const keyed = (o) => plan.step(stand, o).hold.join('+') || '-';
  console.log(`8b) Defend held out of a block: ${keyed({ down: ['Period'], before: 'blocking' })}; next tick ${keyed({ down: [], before: 'neutral' })}; held while already standing ${keyed({ down: ['Period'], before: 'neutral' })} (expect -; Period; Period)`);
}

// --- 9. lining up in depth under a wall: Freeze below his own columns, Woody
// behind them on their depth (2026-10-20T22-42-13, ticks 1049-1092: Up held
// for 42 ticks). The column in front is broken; not with the enemy attacking
// close by; a stone is walked out from under, never into.
{
  const under = (breaks = true, foeDoing = 'frozen', foeDx = 131) => ({ ...arena(foeDx), me: { ...me, id: 8, name: 'Freeze', frame: 0 },
    threats: [{ slot: 11, id: 10, name: 'Woody', x: foeDx, z: -16, y: 0, dx: foeDx, dz: -16, gap: foeDx, zGap: 16, range: foeDx, frame: foeDoing === 'attacking' ? 70 : 201, doing: foeDoing, infront: true, aligned: false }],
    walls: [-22, 22, 92].map((dx, i) => ({ name: breaks ? 'freeze_column' : 'weapon1', x: dx, z: -15, dx, dz: -15, half: [25, 32, 31][i], zHalf: 16, breaks })) });
  const keyed = (a) => planAction('run_attack', { arena: a, profile: profileFor('freeze'), keys }).step(a, { down: [] }).hold.join('+') || '-';
  console.log(`9) run attack, Woody behind columns: ${keyed(under())}; Woody attacking 90 away: ${keyed(under(true, 'attacking', 90))}; stones: ${keyed(under(false))}`
    + ' (expect KeyK; no KeyK and no KeyI; no KeyI)');
}

// --- 10. the pick box measured from the standing frame: Henry's boomerang
// 45 ahead is under his hand (2026-10-20T22-35-58, tick 579), 49 is not. A
// spent arrow, an item off its pick-up frame, and a held stone are not.
{
  const { itemUnderHand } = await import('../src/executor/reflex.mjs');
  const at = (dx, item = {}) => ({ ...arena(300), me: { ...me, id: 4, name: 'Henry', frame: 0 },
    items: [{ id: 124, name: 'weapon9', dx, dz: 0, inFlight: false, pickable: true, ...item }] });
  const under = [45, 49, -35, -38].map((dx) => (itemUnderHand(at(dx)) ? 'under' : '-'));
  const never = [{ id: 201, name: 'henry_arrow1', pickable: false }, { pickable: false }, { id: 150, name: 'weapon1', holder: 3 }]
    .map((item) => (itemUnderHand(at(20, item)) ? 'under' : '-'));
  console.log(`10) boomerang at 45, 49, -35, -38: ${under.join(' ')};`
    + ` spent arrow, off its pick-up frame, held stone at 20: ${never.join(' ')}`
    + ' (expect under - under -; - - -)');
}

// --- 11. a combo is pressed only on a frame that takes it (`takesCombo` in
// actions.mjs): Woody's teleport waits out a walk (frame 6), taps a depth prep
// step on standing frame 2 to snap back to frame 0 (comboReady), and presses
// Defend on frame 0; a blocked hit (111) plays into 110, which takes Fa, so
// his ball goes from there. Mid-teleport (283, state 400) reads as part of the
// move, not neutral.
{
  const { doing } = await import('../src/state/arena.mjs');
  const woody = profileFor('woody');
  const at = (frame) => ({ ...arena(200), me: { ...me, id: 10, name: 'Woody', frame } });
  const classify = (out) => {
    const tap = out.tap ?? [];
    if (!tap.length) return 'wait';
    if (tap.includes(keys.defend)) return 'press';
    if (tap.includes(keys.up) || tap.includes(keys.down)) return 'step';
    return 'other';
  };
  const twoSteps = (name, frame) => {
    const plan = planAction(name, { arena: at(frame), profile: woody, keys });
    return [classify(plan.step(at(frame), { down: [] })), classify(plan.step(at(frame), { down: [] }))].join('->');
  };
  const tele = [6, 2, 0].map((f) => twoSteps('special_teleport_Uj', f));
  const ball = classify(planAction('special_ball1', { arena: at(111), profile: woody, keys }).step(at(111), { down: [] }));
  const mid = [282, 283].map((frame) => doing({ id: 10, frame, waiting: 0, slot: 'mid' }));
  console.log(`11) teleport walking(6), standing(2), standing(0): ${tele.join(' | ')}; ball from 111: ${ball}; frames 282, 283: ${mid.join(' ')}`);
  assert.deepStrictEqual(tele, ['wait->wait', 'step->wait', 'step->press']);
  assert.strictEqual(ball, 'press');
  assert.ok(mid.every((m) => m !== 'neutral'), `mid-teleport must not read neutral: ${mid.join(' ')}`);
}

// --- 12. holding an enemy: the hold's own moves are the only options, the
// throw text says where the enemy lands, and throw_backward holds the
// arrow behind the fighter as it presses Attack on the frame that takes a
// throw (121) and through the throw's turn (232, facing flipped by -232).
{
  const { doing } = await import('../src/state/arena.mjs');
  const { offer } = await import('../src/executor/policies.mjs');
  const woody = profileFor('woody');
  const at = (frame, facing = 'right') => ({ ...arena(40), me: { ...me, id: 10, name: 'Woody', frame, facing },
    items: [{ id: 213, name: 'weapon3', dx: 120, dz: 3, gap: 120, zGap: 3, inFlight: false, carried: false }] });
  const held = [121, 232].map((frame) => doing({ id: 10, frame, waiting: 0, slot: 'grip' }));
  const opts = offer(at(121), woody);
  const names = Object.keys(opts?.options ?? opts ?? {});
  const forward = (opts?.options ?? opts)?.throw_forward ?? '';
  const plan = planAction('throw_backward', { arena: at(120), profile: woody, keys });
  const steps = [at(120), at(121), at(232, 'left'), at(233, 'left')]
    .map((a) => { const s = plan.step(a, { down: [] }); return [...s.hold, ...(s.tap ?? []).map((k) => `tap ${k}`)].join('+') || '-'; });
  console.log(`12) frames 121, 232: ${held.join(' ')}; options: ${names.join(' ')}; ${forward};`
    + ` throw back from 120, 121, 232, 233: ${steps.join(' ')}; busy: ${plan.busy()}; arrow re-pressed at once: ${plan.runs}`
    + ' (expect holding_enemy throwing; punch_held throw_forward throw_backward; takes 30 on landing about 200 away; - KeyJ+tap KeyK KeyJ KeyJ; true; true)');
}

// --- 13. knocked into the air: while the flip can still be pressed (falling
// frames up to 182 or 188) the fall's two options are the only ones, flip_up
// taps Jump there and nothing once the fall is past it, and neither is
// planned after the window or with no HP left. The move on landing is its own
// question beside the fall's, with each move only when the state gives it a
// reason: the roll with a star flying at us on our line (toward the enemy
// facing it, away with it behind), the dash away from a Davis punch that
// reaches us now (40 away, not 100), the dash toward a vulnerable enemy; with
// none of them, stand alone and no question. Its keys: Defend for the roll,
// the arrow away from or toward the enemy with Jump for a dash, nothing to stand.
{
  const { offer, drexPolicy } = await import('../src/executor/policies.mjs');
  const { landingStep } = await import('../src/executor/actions.mjs');
  const woody = profileFor('woody');
  const star = { name: 'rudolf_weapon', aligned: true };
  const at = (frame, hp = 300, dx = 80, foe = {}, flying = []) => {
    const a = arena(dx);
    return { ...a, flying, threats: [{ ...a.threats[0], ...foe }], me: { ...me, id: 10, name: 'Woody', frame, hp } };
  };
  const opts = (a) => { const o = offer(a, woody); return o?.options ?? o ?? {}; };
  const names = (frame) => Object.keys(opts(at(frame))).join(' ') || '-';
  // While the flip rows (frame 100): the normal menu and the crouch's own moves, every one on every flip (lf2-s7).
  const landingQ = (a) => ({ criteria: opts({ ...a, me: { ...a.me, frame: 100 } }) });
  const asked = (a) => Object.keys(landingQ(a)?.criteria ?? {}).filter((k) => k.startsWith('land_')).join(' ') || '-';
  const normal = (a) => Object.keys(landingQ(a)?.criteria ?? {}).some((k) => !k.startsWith('land_'));
  const punch = (dx) => ({ id: 11, name: 'Davis', frame: 60, waiting: 0, facing: dx > 0 ? 'left' : 'right', doing: 'winding_up_attack' });
  const plan = planAction('flip_up', { arena: at(180), profile: woody, keys });
  const taps = [180, 182, 188, 183, 100].map((f) => (plan.step(at(f), { down: [] }).tap ?? []).join('+') || '-');
  const late = planAction('flip_up', { arena: at(183), profile: woody, keys });
  const dead = planAction('stay_down', { arena: at(181, 0), profile: woody, keys });
  const show = (s) => [...s.hold, ...(s.tap ?? []).map((k) => `tap ${k}`)].join('+') || '-';
  const lk = ['land_roll', 'land_dash_away', 'land_dash_toward', 'wait'].map((c) => show(landingStep(c, at(215), keys)));
  const rollText = (dx) => landingQ(at(181, 300, dx, {}, [star]))?.criteria.land_roll ?? '';
  const way = (dx) => (/toward the enemy/.test(rollText(dx)) ? 'toward' : /away from the enemy/.test(rollText(dx)) ? 'away' : '?');
  console.log(`13) options at 181: ${names(181)}; at 186: ${names(186)}; at 183 first: ${names(183).split(' ')[0]}; flip_up taps at 180, 182, 188, 183, 100: ${taps.join(' ')};`
    + ` planned after the window: ${late !== null}, with no HP: ${dead !== null};`
    + ` landing moves with nothing: ${asked(at(181))}, with a star: ${asked(at(181, 300, 80, {}, [star]))}; normal menu too: ${normal(at(181))};`
    + ` dash away says out of reach at 40: ${/out of reach/.test(landingQ(at(181, 300, 40, punch(40)))?.criteria.land_dash_away ?? '')};`
    + ` landing keys roll, dash away, dash toward, other: ${lk.join(' ')}; roll facing it / behind: ${way(80)} ${way(-80)}; star named: ${/throwing star/.test(rollText(80))}`
    + '\n    (expect flip_up stay_down; flip_up stay_down; not flip_up; Space Space Space - -; false, false; land_roll land_dash_away land_dash_toward twice; true; false (no reach verdict since lf2-s10);'
    + ' tap Period KeyJ+tap Space KeyL+tap Space -; toward away; true)');
  console.log(`    ${JSON.stringify(opts(at(181)))}\n    ${rollText(80)}`);
}

// --- 13b. a plain jump lands on the same crouch as a flip, so it gets the flip's landing moves once off the ground
// (frame 212), not on its take-off frames (council lf2-s8 E, the user 2026-12-01); the menu has a jump straight up
// and a jump toward the enemy.
{
  const { offer } = await import('../src/executor/policies.mjs');
  const woody = profileFor('woody');
  const at = (frame) => ({ ...arena(120), me: { ...me, id: 10, name: 'Woody', frame } });
  const land = (frame) => Object.keys(offer(at(frame), woody)).filter((k) => k.startsWith('land_')).join(' ') || '-';
  const standing = Object.keys(offer(at(0), woody)).filter((k) => /^jump_(up|over)$/.test(k)).join(' ') || '-';
  console.log(`13b) plain jump landing moves at 210: ${land(210)}; at 212: ${land(212)}; standing jumps: ${standing}`
    + ' (expect -; land_roll land_dash_away land_dash_toward; jump_up jump_over)');
}

// --- 14. a star flying through us at 19 a read, 4 off our line: passed from
// the first read past our x, and not before (we stand at x 0).
{
  const star = createItemMotion();
  const out = [76, 57, 38, 19, 0, -19, -38, -57].map((x) => {
    const m = star({ slot: 54, x, y: 0, z: 4, dx: x, dz: 4, range: Math.hypot(x, 4) });
    return m.passed ? 'p' : '.';
  });
  console.log(`14) passed as a star flies through us: ${out.join('')} (expect .....ppp)`);
}

// --- 14b. a steering ball flies past us at 12 a read, turns back, and closes
// again: passed only while it travels away (energy slack, as the loop uses).
{
  const ball = createItemMotion({ slack: 1 });
  const xs = [36, 24, 12, 0, -12, -24, -30, -32, -26, -14, -2];
  const out = xs.map((x) => (ball({ slot: 70, x, y: 0, z: 3, dx: x, dz: 3, range: Math.hypot(x, 3) }).passed ? 'p' : '.'));
  console.log(`14b) passed as a ball goes by and turns back: ${out.join('')} (expect ....pppp...)`);
}

// --- 14c. a star flies past, stops on the floor 60 beyond us and slides 5
// back: still passed (2026-10-30T21-18-33, tick 1494).
{
  const star = createItemMotion();
  const xs = [38, 19, 0, -19, -38, -57, -60, -60, -55, -55];
  const out = xs.map((x) => (star({ slot: 55, x, y: 0, z: 4, dx: x, dz: 4, range: Math.hypot(x, 4) }).passed ? 'p' : '.'));
  console.log(`14c) passed as a star stops past us and slides back: ${out.join('')} (expect ...ppppppp)`);
}

// --- 15. John's force field is cast where he stands (housekeeping A2+B1): at gaps 260 and 340, no left or right key
// before Defend goes in (it walked in to its push's reach before).
{
  const john = profileFor('john');
  // Off his line too (sol's review: 40 off, it held a lane key): no key but the combo's.
  const at = (dx, dz = 0) => { const a = arena(dx); a.threats[0] = { ...a.threats[0], dz, z: dz, zGap: Math.abs(dz), aligned: !dz };
    return { ...a, me: { ...me, id: 2, name: 'John', frame: 0 } }; };
  const walkIn = [[260, 0], [340, 0], [260, 40]].map(([dx, dz]) => {
    const plan = planAction('special_force_field', { arena: at(dx, dz), profile: john, keys });
    let walked = 0, pressed = false;
    for (let i = 0; i < 8 && !pressed; i++) {
      const out = plan.step(at(dx, dz), { down: [] });
      // Its keys are Defend, forward, Jump (Fj): a forward key on or after the Defend press is the combo, not a walk.
      if ((out.tap ?? []).includes(keys.defend)) { pressed = true; continue; }
      if ([...(out.hold ?? []), ...(out.tap ?? [])].some((k) => [keys.left, keys.right, keys.up, keys.down].includes(k))) walked++;
    }
    return { dx: `${dx}${dz ? ` (${dz} off)` : ''}`, walked, pressed };
  });
  console.log(`15) force field at gaps 260, 340, 260 and 40 off: ${walkIn.map((w) => `${w.dx}: ${w.walked} steps, ${w.pressed ? 'cast' : 'not cast'}`).join('; ')} (expect 0 steps, cast)`);
  assert.ok(walkIn.every((w) => w.walked === 0 && w.pressed), 'the force field walks in or is not cast');
}

// --- 16. Firen's fire run seen 250 away in frame 257 (housekeeping A7): its live box reaches us in about
// (250 - reach) / 10 ticks, not 0; point-blank it is still 0, so the block reflex still fires.
{
  const { incoming } = await import('../src/executor/reflex.mjs');
  const { semanticState } = await import('../src/state/arena.mjs');
  const run = (dx) => ({ ...arena(dx), allies: [], energy: [], threats: [{ slot: 11, id: 7, name: 'Firen', frame: 257, waiting: 0, x: dx, z: 0, y: 0, dx, dz: 0,
    gap: Math.abs(dx), zGap: 0, dy: 0, range: Math.abs(dx), facing: 'left', infront: true, aligned: true, doing: 'attacking', hp: 500, hpMax: 500 }] });
  const far = incoming(run(250), { within: 30 }), near = incoming(run(40), { within: 12 });
  let effect = null;
  try { effect = semanticState({ arena: run(250), profile }).threats?.[0]?.takes_effect_in ?? null; } catch (e) { effect = `error ${e.stack.split("\n").slice(0, 3).join(" | ")}`; }
  console.log(`16) fire run at 250: incoming ${far?.ticks} ticks (carried ${!!far?.carried}), takes_effect_in ${effect}; at 40: ${near?.ticks} ticks (expect about 20-22 twice; 0)`);
  assert.ok(far?.carried && far.ticks >= 15 && far.ticks <= 25, 'the fire run at 250 reads as a contact window');
  assert.strictEqual(near?.ticks, 0);
  assert.ok(typeof effect === 'number' && Math.abs(effect - far.ticks) <= 1, `takes_effect_in agrees: ${effect}`);
  // At 40, 60, 100 and 250 the warning and takes_effect_in give the same tick (sol's review: at 60, 0 against 3).
  const both = [40, 60, 100, 250].map((dx) => {
    const w = incoming(run(dx), { within: 40 })?.ticks ?? null;
    const s = semanticState({ arena: run(dx), profile }).threats?.[0]?.takes_effect_in ?? null;
    return `${dx}: ${w}/${s}`;
  });
  console.log(`16b) fire run, warning/takes_effect_in: ${both.join(', ')} (expect each pair equal)`);
  assert.ok(both.every((b) => { const [w, s] = b.split(': ')[1].split('/'); return w === s; }), both.join(', '));
}

// --- 17. The hold's menu follows its timer (housekeeping A11, engine-proofs H1-H3): Davis holding Henry on the grip
// (121) after an early 5th punch can still throw; a slow 4th that left the timer low cannot; Rudolf's turn is offered
// while the grip has its 5 ticks. With no timer read, the punch count decides as before.
{
  const { gripOptions } = await import('../src/state/options.mjs');
  const { framesFor, headerFor, profileById } = await import('../src/lf2data/tables.mjs');
  const keysOf = (o) => Object.keys(o).filter((k) => k !== 'punch_held').sort().join(',') || '-';
  const davis = framesFor(11);
  const early5 = keysOf(gripOptions(davis, headerFor('Davis'), 1, { frame: 121, punches: 5, timer: 30 }));
  const slow4 = keysOf(gripOptions(davis, headerFor('Davis'), 1, { frame: 121, punches: 4, timer: 5 }));
  const count5 = keysOf(gripOptions(davis, headerFor('Davis'), 1, { frame: 121, punches: 5 }));
  const rudolfId = 5;
  const rudolf = framesFor(rudolfId);
  const held = profileFor('henry');
  const turnLive = keysOf(gripOptions(rudolf, headerFor('Rudolf'), 1, { frame: 121, punches: 5, timer: 40, mp: 500, me: profileFor('rudolf'), held }));
  const turnLate = keysOf(gripOptions(rudolf, headerFor('Rudolf'), 1, { frame: 121, punches: 3, timer: 10, mp: 500, me: profileFor('rudolf'), held }));
  console.log(`17) hold: early 5th (timer 30) ${early5}; slow 4th (timer 5) ${slow4}; 5 punches, no timer ${count5};`
    + ` Rudolf timer 40 ${turnLive}; timer 10 ${turnLate}`);
  assert.ok(early5.includes('throw_forward') && slow4 === '-' && count5 === '-');
  assert.ok(turnLive.includes('turn_into_held') && !turnLate.includes('turn_into_held') && turnLate.includes('throw_forward'));
}

// --- 18. A guard cost of 0 reads 0 (housekeeping B7): John's force field (john_ball frame 60, kind 9, bdefend 0)
// read 16, the default for a thing with no hit box.
{
  const { bdefendOf } = await import('../src/executor/reflex.mjs');
  const field = bdefendOf(200, 60), ball = bdefendOf(200, 0);
  console.log(`18) guard cost: the field ${field}, John's ball ${ball} (expect 0, 16)`);
  assert.deepStrictEqual([field, ball], [0, 16]);
}

// --- 19. Steering follows the enemy the move was started at (housekeeping B2): Firen's burning run (frame 257) aimed
// at slot 11, with slot 12 now nearer and on the other side: the key goes toward 11; with 11 gone, no key.
{
  const { steerLane } = await import('../src/executor/steer.mjs');
  const firen = { ...me, id: 7, name: 'Firen', frame: 257 };
  const two = (aFirst) => {
    const a = { slot: 11, dz: 40, gap: 200 }, b = { slot: 12, dz: -40, gap: 120 };
    return { me: firen, threats: aFirst ? [a, b] : [b, a] };
  };
  const swapped = steerLane([], two(false), keys, 11).join('+') || '-';
  const gone = steerLane([], { me: firen, threats: [{ slot: 12, dz: -40, gap: 120 }] }, keys, 11).join('+') || '-';
  console.log(`19) run steering at slot 11 with slot 12 nearer: ${swapped}; slot 11 gone: ${gone} (expect ${keys.down}; -)`);
  assert.deepStrictEqual([swapped, gone], [keys.down, '-']);
  // The plan is shown its target first (aimedArena), so it lines up on slot 11, not the nearer slot 12.
  const { aimedArena } = await import('../src/executor/steer.mjs');
  const a = { me: { ...me, id: 7, name: 'Firen', frame: 0, z: 0 }, threats: [{ slot: 12, dz: -40, z: -40, gap: 120 }, { slot: 11, dz: 40, z: 40, gap: 200 }] };
  const order = aimedArena(a, 11).threats.map((t) => t.slot).join(',');
  console.log(`19b) threats as the plan reads them, aimed at slot 11: ${order} (expect 11,12)`);
  assert.strictEqual(order, '11,12');
}

// --- 20. A link that opens twice (housekeeping B3): a>30 on frames 10-11 and 13-14 gives two follow-ups with their
// own names; read from inside the first opening the first resolves, from the gap only the second, and the first is
// not pressed into the second.
{
  const { nextWindow, linkName, findLink } = await import('../src/lf2data/frames.mjs');
  const fr = (next, a) => ({ state: 3, wait: 1, next, name: 'swing', transitions: a ? { a: 30 } : {} });
  const frames = { 10: fr(11, true), 11: fr(12, true), 12: fr(13, false), 13: fr(14, true), 14: fr(999, true), 30: { state: 3, wait: 1, next: 999, name: 'x', transitions: {} } };
  const w10 = nextWindow(frames, 10, 0);
  const names = w10.links.map((l) => linkName(frames, l, w10.links));
  const at = (frame, want) => findLink(frames, nextWindow(frames, frame, 0), want)?.frame ?? '-';
  const got = [at(11, names[0]), at(12, names[0]), at(12, names[1]), at(13, names[1])];
  console.log(`20) a>30 on 10-11 and 13-14: ${names.join(', ')}; first from 11: ${got[0]}, from 12: ${got[1]}; second from 12: ${got[2]}, from 13: ${got[3]} (expect x_from10, x_from13; 11, -; 13, 13)`);
  assert.deepStrictEqual(names, ['x_from10', 'x_from13']);
  assert.deepStrictEqual(got, [11, '-', 13, 13]);
  // sol's review: with uj->31 on frame 13 only (31 also named x) the name carries the key, x_a_from13; on frame 14,
  // where uj is gone, it still resolves to the a->30 opening.
  const f2 = { ...frames, 13: { ...frames[13], transitions: { a: 30, uj: 31 } }, 31: { ...frames[30] } };
  const w2 = nextWindow(f2, 10, 0);
  const second = w2.links.filter((l) => l.key === 'a').map((l) => linkName(f2, l, w2.links)).at(-1);
  const on14 = findLink(f2, nextWindow(f2, 14, 0), second);
  console.log(`20b) ${second} read on frame 14: ${on14 ? `${on14.key}>${on14.to}` : 'nothing'} (expect a>30)`);
  assert.strictEqual(on14 && `${on14.key}>${on14.to}`, 'a>30');
}

// --- 21. Freeze's held ice sword times its swing from its own frames (housekeeping B5, open-issues #15): frames 20-23,
// the wpoint attacking on 22, 4 ticks after the keys, for 2, reaching about 68 (the wpoint 31 ahead, the blade 37).
{
  const { swingSpan } = await import('../src/lf2data/swing.mjs');
  const s = swingSpan(8, 213);
  console.log(`21) ice sword swing: hits at ${s?.hit}, open ${s?.openTicks}, reach ${s?.reach} (expect 4, 2, 68)`);
  assert.deepStrictEqual([s?.hit, s?.openTicks, s?.reach], [4, 2, 68]);
  // At gap 75, on his line, Freeze with the sword swings from where he stands; with an empty hand he walks in.
  const freeze = profileFor('freeze');
  const at = (held) => ({ ...arena(75), held, me: { ...me, id: 8, name: 'Freeze', frame: 0 } });
  const first = (held) => { const out = planAction('punch', { arena: at(held), profile: freeze, keys }).step(at(held), { down: [] });
    return (out.tap ?? []).includes(keys.attack) ? 'swing' : (out.hold ?? []).some((k) => k === keys.left || k === keys.right) ? 'walk' : 'other'; };
  const sword = first({ id: 213, name: 'ice_sword' }), bare = first(null);
  console.log(`21b) gap 75: with the ice sword ${sword}, empty-handed ${bare} (expect swing, walk)`);
  assert.deepStrictEqual([sword, bare], ['swing', 'walk']);
}
