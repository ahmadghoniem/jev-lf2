/**
 * Offline check of the range and block options: the stand-off distance, when
 * run_in and run_out are offered, depth-only closing at the stand-off, and the
 * finite block — a run of blocks, then a rest, and nothing on a broken guard;
 * and the rush and run attack only into a window with a known end that the
 * hit reaches in time, counting the enemy sliding away; the follow-up question
 * asked only beyond the super punch's reach, and "hold range" switching off
 * the pain rush alone.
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
const me = { x: 0, z: 0, facing: 'right', mp: 500, hp: 400, hpMax: 500 };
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

// Reflex: never blocks longer than its budget, then rests for the counter.
const reflex = createReflex();
const swing = at(60, 0);
swing.threats[0].id = 2;
swing.threats[0].frame = 91;
swing.threats[0].waiting = 0;
swing.threats[0].yGap = 0;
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
broken.threats[0].frame = 91;
broken.threats[0].waiting = 0;
broken.threats[0].yGap = 0;
console.log('reflex on a broken guard:', createReflex()(broken));

// The rush and the run attack (Henry): never at a falling enemy (no end in
// its frames), and not when the enemy's slide makes the hit arrive late.
const henry = profileFor('henry');
const window = (o) => {
  const opts = buildOptions({ profile: henry, mp: 300, hp: 400, hpMax: 500, hasTarget: true,
    aligned: true, depth: 0, answerTicks: 10, enemyDoing: 'staggered', ...o });
  return ['rush_attack', 'run_attack'].filter((k) => k in opts).join(',') || '(none)';
};
console.log('falling at 150:', window({ nearest: 150, windowLeft: Infinity }), '(expect none)');
console.log('dance at 150, 28 left:', window({ nearest: 150, windowLeft: 28 }), '(expect run_attack)');
console.log('dance at 260, 28 left, still:', window({ nearest: 260, windowLeft: 28 }), '(expect run_attack)');
console.log('dance at 260, 28 left, sliding 5 away:', window({ nearest: 260, windowLeft: 28, xComing: -5 }), '(expect none)');
console.log('dance at 260, 20 left, sliding 5 away:', window({ nearest: 260, windowLeft: 20, xComing: -5 }), '(expect none)');
console.log('caught at 150:', window({ nearest: 150, windowLeft: Infinity, enemyDoing: 'caught' }), '(expect rush_attack,run_attack)');

// The follow-up (Henry v Davis in a dance of pain, frame 226): the grab up
// close either way; beyond the super punch, the run in, or nothing on "hold".
for (const x of [60, 250]) {
  const dance = { me: { id: 4, frame: 0, waiting: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 },
    threats: [{ ...foe(x, 0), id: 11, name: 'Davis', frame: 226, waiting: 0, y: 0, dy: 0, yGap: 0, doing: 'staggered', xComing: 0 }],
    items: [], held: null, flying: [], energy: [] };
  const asked = 'after_hit' in drexPolicy({ model: 'drex-v1.5' }, henry).questions({ wait: 'Hold position.' }, dance);
  console.log(`dance at ${x}: asked ${asked}, reflex ${createReflex()(dance, { profile: henry })?.action},`,
    `on hold ${createReflex()(dance, { profile: henry, hold: true })?.action ?? '-'}`,
    x === 60 ? '(expect false, grab, grab)' : '(expect true, pain_rush, -)');
}

// Louis's transform is offered only on a frame its combo (ja) starts from,
// and below 150 HP; the jump back only with the jump's carry behind.
{
  const louis = profileFor('louis');
  const t = (frame) => 'special_transform' in buildOptions({ profile: louis, nearest: 200, mp: 300, hp: 100, hpMax: 500,
    hasTarget: true, myId: 6, myFrame: frame });
  const jb = (room) => 'jump_back' in buildOptions({ profile, nearest: 60, mp: 500, hp: 400, hpMax: 500, hasTarget: true,
    roomBehind: room, myDoing: 'neutral' });
  console.log(`transform at standing 0, walking 6, punch 60, injured 220, crouch 215: ${[0, 6, 60, 220, 215].map(t).join(' ')}`
    + ` (expect true true false false false); jump_back with 101, 250 behind: ${jb(101)} ${jb(250)} (expect false true)`);
}

// An enemy's force field standing 159 in front, on our line, is in the
// state's danger list with what it does.
{
  const me = { id: 4, frame: 0, x: 0, z: 0, y: 0, facing: 'right', mp: 300, hp: 400, hpMax: 500 };
  const field = { name: 'john_ball', range: 159, dx: 159, dz: 0, infront: true, aligned: true,
    field: true, damage: 40, knocksDown: true };
  const { danger } = semanticState({ arena: { me, threats: [], allies: [], held: null, flying: [], walls: [field] }, profile: null });
  console.log('field entry:', JSON.stringify(danger), '(expect one force field at 159, front, on your line, with what it does)');
}
