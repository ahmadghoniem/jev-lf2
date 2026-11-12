/**
 * Offline check of the range and block options: the stand-off distance, when
 * run_in and run_out are offered, depth-only closing at the stand-off, and the
 * finite block — a run of blocks, then a rest, and nothing on a broken guard;
 * and the rush and run attack offered whenever the enemy can be hit, telling
 * the window when the hit arrives in time (counting the enemy sliding away);
 * no follow-up question after a hit, and no run in from the bot at an enemy in
 * the dance of pain.
 *
 *   node scripts/check-options.mjs
 */

import { buildOptions } from '../src/state/options.mjs';
import { executableOptions, planAction, standoffFor } from '../src/executor/actions.mjs';
import { createReflex } from '../src/executor/reflex.mjs';
import { drexPolicy } from '../src/executor/policies.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';
import { semanticState } from '../src/state/arena.mjs';

const profile = profileFor('davis');
const me = { id: 11, frame: 0, waiting: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 500, hp: 400, hpMax: 500 };
const foe = (x, z) => ({ slot: 1, name: 'John', x, z, y: 0, facing: 'left', hp: 500, frame: 0,
  dx: x, dz: z, dy: 0, gap: Math.abs(x), zGap: Math.abs(z), yGap: 0, range: Math.hypot(x, z),
  side: x >= 0 ? 'right' : 'left', infront: true, aligned: Math.abs(z) <= 13,
  doing: 'none' });

const at = (x, z) => ({ me: { ...me }, threats: [foe(x, z)], items: [], held: null, flying: [] });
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

// Reflex: never blocks longer than its budget, then rests for the counter.
const reflex = createReflex();
const swing = at(60, 0);
swing.threats[0].id = 2;
swing.threats[0].frame = 61;
swing.threats[0].waiting = 0;
let blocks = 0;
const seq = [];
for (let i = 0; i < 30; i++) { const r = reflex(swing); seq.push(r?.action === 'defend' ? 'B' : '.'); if (r?.action === 'defend') blocks++; }
console.log('reflex under a held swing (B=block, .=policy):', seq.join(''));
console.log('reflex blocks over 30 ticks:', blocks, '(expect a finite run then a rest)');

// A broken guard must never block.
const broken = at(60, 0);
broken.me.id = 2;
broken.me.frame = 112;
broken.me.waiting = 0;
broken.threats[0].id = 2;
broken.threats[0].frame = 61;
broken.threats[0].waiting = 0;
console.log('reflex on a broken guard:', createReflex()(broken));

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
console.log('falling at 150:', window({ nearest: 150, windowLeft: Infinity }), all);
console.log('walking at 150:', window({ nearest: 150, windowLeft: Infinity, enemyDoing: 'walking' }), all);
console.log('dance at 260, 20 left, sliding 5 away:', window({ nearest: 260, windowLeft: 20, xComing: -5 }), all);
console.log('caught at 150:', window({ nearest: 150, windowLeft: Infinity, enemyDoing: 'caught' }), all);
console.log('lying at 150:', window({ nearest: 150, windowLeft: Infinity, enemyDoing: 'knocked_down', targetDown: true }), '(expect none)');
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
  console.log(`dance at ${x}: asked ${asked}, reflex ${createReflex()(dance, { profile: henry })?.action ?? '-'}`,
    x === 60 ? '(expect false, grab)' : '(expect false, -)');
}

// Louis's transform is offered only on a frame its combo (ja) starts from;
// the jump back only with the jump's carry behind.
{
  const louis = profileFor('louis');
  const t = (frame) => 'special_transform' in buildOptions({ profile: louis, nearest: 200, mp: 300, hp: 100, hpMax: 500,
    hasTarget: true, myId: 6, myFrame: frame });
  const jb = (room) => 'jump_back' in buildOptions({ profile, nearest: 60, mp: 500, hp: 400, hpMax: 500, hasTarget: true,
    roomBehind: room, myDoing: 'neutral' });
  console.log(`transform at standing 0, walking 6, punch 60, injured 220, crouch 215: ${[0, 6, 60, 220, 215].map(t).join(' ')}`
    + ` (expect true true false false false); jump_back with 101, 250 behind: ${jb(101)} ${jb(250)} (expect false true)`);
}

// An enemy's force field standing 159 in front, 2 off our line, is in the
// state's danger list with what it does. It stands 38 off the ground, so it is
// not `aligned` (depth and height), and a ball flying 40 up is not either;
// both are on our line by depth (2026-10-31T17-56-56, tick 362: "below you,
// line gap 2"). A field 20 off is below us.
{
  const me = { id: 4, frame: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 };
  const field = (dz) => ({ name: 'john_ball', range: 159, dx: 159, dz, dy: -38, infront: true, aligned: false,
    zHalf: 16, field: true, damage: 40, knocksDown: true });
  const ball = { id: 200, frame: 0, name: 'john_ball', energy: true, range: 120, dx: 120, dz: 0, dy: -40, aligned: false, hostile: true };
  const { danger } = semanticState({ arena: { me, threats: [], allies: [], held: null, flying: [ball], walls: [field(2)] }, profile: null });
  const off = semanticState({ arena: { me, threats: [], allies: [], held: null, flying: [], walls: [field(20)] }, profile: null }).danger[0].line;
  console.log('danger:', JSON.stringify(danger), `; field 20 off: ${off}`,
    '(expect the ball at 120 on your line, one force field at 159, front, on your line, with what it does; below you)');
}

// John's jump attack (frame 81) 20 away on our line, 60 above us, is seen
// coming; with us 60 above him (in the air) it is not. In the state an enemy
// 60 up and 2 off our depth is on our line.
{
  const { incoming } = await import('../src/executor/reflex.mjs');
  const john = (dy) => ({ id: 2, name: 'John', frame: 81, waiting: 0, dx: 20, dz: 2, dy, gap: 20, zGap: 2, yGap: Math.abs(dy), facing: 'left' });
  const seen = [-60, 60].map((dy) => (incoming({ threats: [john(dy)] }, { within: 12 }) ? 'seen' : '-'));
  const me = { id: 4, frame: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 };
  const line = semanticState({ arena: { me, threats: [{ ...john(-60), doing: 'attacking', hp: 400 }], allies: [], held: null, flying: [], walls: [] }, profile: null }).threats[0].line;
  console.log(`jump attack 60 above, 60 below: ${seen.join(' ')}; enemy 60 up, 2 off: ${line} (expect seen -; on your line)`);
}
