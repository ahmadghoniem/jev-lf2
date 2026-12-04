
import assert from 'node:assert/strict';
import { createItemMotion } from '../src/state/arena.mjs';
import { planAction } from '../src/executor/actions.mjs';
import { createReflex } from '../src/executor/reflex.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';

const profile = profileFor('firen');

const motion = createItemMotion();
const mk = (range) => ({ x: range, y: 0, z: 0, range });
const seq = [188, 174, 160, 150, 46, 57, 46, 54, 58, 2, 10, 54];
const flags = seq.map((r) => { const m = motion(mk(r)); return `${m.inFlight ? 'F' : '-'}${m.closing ? 'c' : '.'}`; });
console.log('sticky flight over an oscillating weapon:', flags.join(' '));
assert.ok(flags.slice(1).every((f) => f.startsWith('F')), `no F gaps after first move: ${flags.join(' ')}`);
assert.strictEqual(flags[2], 'Fc', 'closing from the read after first movement');

{
  const m2 = createItemMotion();
  const at = (x) => ({ slot: 52, x, y: 0, z: 0, range: Math.abs(x) });
  const rows = [at(400), at(400), at(56), at(78), at(100)].map((i) => m2(i));
  const out = rows.map((m) => `${m.inFlight ? 'F' : '-'}${m.closing ? 'c' : '.'}`);
  console.log('recycled slot, our arrow leaving:', out.join(' '));
  assert.deepStrictEqual(out, ['-.', '-.', 'F.', 'F.', 'F.'], 'recycled slot must never read as closing');
}

const itemAt = (range, dz) => ({ name: 'weapon4', slot: 50, range, dz, zGap: Math.abs(dz),
  gap: range, dx: range, inFlight: true, closing: true, hostile: true, speed: 8 });
const me = { slot: 0, x: 0, z: 0, y: 0, facing: 'right', hp: 400, hpMax: 500, mp: 500, frame: 0, waiting: 0, alive: true, name: 'Firen', human: true };
const foe = { slot: 11, x: -300, z: 0, y: 0, facing: 'left', hp: 500, frame: 0, waiting: 0, alive: true, name: 'John', human: false, team: 1 };
const arenaAt = (weaponRange, weaponDz) => ({ me,
  threats: [{ ...foe, x: -300, z: 30, dx: -300, dz: 30, gap: 300, zGap: 30, range: 300, infront: false, aligned: false }],
  items: weaponRange === null ? [] : [itemAt(weaponRange, weaponDz)], held: null,
  flying: weaponRange === null ? [] : [itemAt(weaponRange, weaponDz)], nearest: 300 });
const closing = planAction('close_distance', { arena: arenaAt(120, 5), profile });
const clean = planAction('close_distance', { arena: arenaAt(null), profile });
const cleanHold = [];
for (let i = 0; i < 20; i++) { const h = clean.step(arenaAt(null)); if (h.hold.length) { cleanHold.push(...h.hold); break; } }
const wHold = [];
for (let i = 0; i < 20; i++) { const h = closing.step(arenaAt(120, 5)); if (h.hold.length) { wHold.push(...h.hold); break; } }
console.log('close_distance holds with a clean lane:', cleanHold.join(',') || '(none)', '(expect x + depth)');
console.log('close_distance holds with a weapon inbound:', wHold.join(',') || '(none)', '(expect x only, no depth)');
assert.strictEqual(cleanHold.length, 2, 'clean lane holds x + depth');
assert.strictEqual(wHold.length, 1, 'weapon inbound holds x only, no depth');

{
  const reflex = createReflex();
  let z = 351;
  const balls = [{ z: 325, vz: 0, speed: 16, range: 46 }, { z: 330, vz: 0, speed: 18, range: 204 },
    { z: 338, vz: 1, speed: 10, range: 285 }];
  const steps = [];
  const hits = [];
  for (let tick = 947; tick < 975; tick++) {
    const energy = balls.filter((b) => b.range > 0).map((b, i) => ({ id: 207, slot: 54 + i, frame: 0,
      name: 'davis_ball', range: b.range, dx: b.range, dz: b.z - z, zGap: Math.abs(b.z - z), vz: b.vz,
      speed: b.speed, closing: true, hostile: true, energy: true }));
    const r = reflex({ me: { id: 4, frame: 0, z, x: 0, y: 0, guard: 0, hp: 400 }, threats: [], items: [], energy });
    const a = r?.action === 'dodge_up' ? 'u' : r?.action === 'dodge_down' ? 'd' : r?.action === 'defend' ? 'B' : '.';
    steps.push(a);
    if (a === 'u') z -= 2.5;
    if (a === 'd') z += 2.5;
    for (const b of balls) {
      const before = b.range;
      b.range -= b.speed; b.z += b.vz;
      if (before > 44 && b.range <= 44 && Math.abs(b.z - z) < 20) hits.push(`${tick}: ${(b.z - z).toFixed(0)} off`);
    }
  }
  console.log('Davis volley, per tick (u/d step, B block, . policy):', steps.join(''));
  console.log('  balls reaching us within 20:', hits.join(', ') || 'none');
  assert.ok(!steps.includes('u') && steps.includes('d'), 'volley dodge must stay one direction (down)');
  assert.strictEqual(hits.length, 0, `expected no ball within 20, got ${hits.join(', ')}`);
}

{
  const z = 351;
  const energy = [{ id: 207, slot: 54, frame: 0, name: 'davis_ball', range: 120, dx: 120, dz: -26, zGap: 26, vz: 0,
    speed: 16, closing: true, hostile: true, energy: true },
  { id: 207, slot: 55, frame: 0, name: 'davis_ball', range: 150, dx: 150, dz: -13, zGap: 13, vz: 1,
    speed: 10, closing: true, hostile: true, energy: true }];
  const seen = [];
  for (const walls of [[], [{ name: 'weapon1', dx: 4, dz: 25, z: z + 25, half: 8, zHalf: 16 }]]) {
    const r = createReflex()({ me: { id: 4, frame: 0, z, x: 0, y: 0, guard: 0, hp: 400 }, threats: [], items: [], energy, walls });
    seen.push(r?.action ?? 'none');
  }
  console.log(`4b) volley above us, no wall: ${seen[0]}; stone 25 below us: ${seen[1]}`);
  assert.strictEqual(seen[0], 'dodge_down');
  assert.notStrictEqual(seen[1], 'dodge_down');
}

{
  const { incoming } = await import('../src/executor/reflex.mjs');
  const woody = (facing) => ({ me: { id: 11, x: 0, z: 0, y: 0, facing: 'left' }, threats: [{ slot: 1, id: 10, name: 'woody',
    frame: 260, waiting: 0, x: 150, dx: 150, z: 0, dz: 0, gap: 150, zGap: 0, yGap: 0, facing }] });
  const seen = ['left', 'right'].map((f) => incoming(woody(f), { within: 6 }));
  console.log(`5) rushing kick from 150: facing us ${seen[0] ? `reach ${seen[0].reach}` : 'none'}; facing away ${seen[1] ? 'seen' : 'none'}`);
  assert.ok(seen[0] && seen[0].reach > 150, 'rushing kick facing us must reach past 150');
  assert.strictEqual(seen[1], null, 'rushing kick facing away must not count as incoming');
}

{
  const energy = [{ id: 211, slot: 60, frame: 50, name: 'firen_flame', x: 0, z: 300, y: 0, dx: 0, dz: 0, range: 0, energy: true, hostile: true }];
  const at = (frame) => createReflex()({ me: { id: 4, frame, x: 0, z: 300, y: 0, guard: 10, hp: 400 }, threats: [], items: [], energy, walls: [] });
  const free = at(0), block = at(110);
  console.log(`B4) ground fire under us: free ${free?.kind ?? 'none'}; in the block pose ${block?.kind ?? 'none'} (expect fire_step; not fire_step)`);
  assert.strictEqual(free?.kind, 'fire_step');
  assert.notStrictEqual(block?.kind, 'fire_step');
}
