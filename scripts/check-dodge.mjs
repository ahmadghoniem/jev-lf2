import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createItemMotion, doing, readArena, semanticState } from '../src/state/arena.mjs';
import { planAction } from '../src/executor/actions.mjs';
import { createReflex, incoming } from '../src/executor/reflex.mjs';
import { profileFor, framesFor } from '../src/lf2data/tables.mjs';
import { nextHit, BODY_HALF } from '../src/lf2data/frames.mjs';
import { buildAsk } from '../src/executor/policies.mjs';

const profile = profileFor('firen');

{
  const rows = readFileSync(`${REPO}/runs/2026-12-02T02-50-45/judgements.jsonl`, 'utf8').trim().split('\n').map(JSON.parse);
  const arena = rows.find((row) => row.tick === 746).arena;
  assert.equal(arena.me.weaponId, undefined);
  assert.equal(semanticState({ arena, profile: profileFor('Freeze') }).me.stance, 'attacking');
  assert.equal(buildAsk({ arena, options: {}, questions: {}, profile: profileFor('Freeze') }).state.me.stance, 'attacking');
}

{
  const raw = [
    { slot: 0, type: 0, id: 1, name: 'Deep', x: 0, y: 0, z: 0, Ts: 0, qe: 500, je: 500, As: 0, group: 0, bo: true, _h: -1 },
    { slot: 1, type: 0, id: 11, name: 'Davis', x: 60, y: 0, z: 0, Ts: 27, waiting: 0, qe: 500, je: 500, As: 1, group: 1, _h: 50 },
    { slot: 50, type: 1, id: 100, name: 'weapon0', x: 60, y: 0, z: 0, Ts: 24, dh: -1, e3: 1, group: 1 },
  ];
  const held = readArena(raw, { slot: 0 });
  assert.equal(held.threats[0].doing, 'attacking');
  assert.equal(doing(held.threats[0]), 'attacking');
  assert.equal(incoming(held)?.bdefend, 16);
  const stale = readArena(raw.map((e) => e.slot === 1 ? { ...e, _h: -1 } : e), { slot: 0 });
  assert.equal(stale.items[0].holder, null);
  assert.equal(incoming(stale), null);
  const released = readArena(raw.map((e) => e.slot === 50 ? { ...e, dh: 0 } : e), { slot: 0 });
  assert.equal(released.items[0].holder, null);
  assert.equal(incoming(released), null);
}

for (const frame of [50, 52]) for (const dz of [-16, -15, -13, -12.5, -12, 12, 12.5, 13, 15, 16]) {
  for (const blocking of [false, true]) {
    const a = { me: { id: 11, frame: blocking ? 110 : 0, x: 0, y: 0, z: 0, hp: 400, mp: 300 },
      threats: [], allies: [], items: [], held: null, flying: [], walls: [],
      energy: [{ id: 211, frame, x: 0, z: dz }] };
    // The fire is listed wherever it is (12-12); `under_you` marks the patch we stand in.
    const fires = semanticState({ arena: a, profile }).danger.filter((d) => d.what === "enemy's ground fire");
    assert.equal(fires.length, 1);
    assert.equal(!!fires[0].under_you, Math.abs(dz) < 16);
    assert.equal(createReflex()(a)?.kind === 'fire_step', !blocking && Math.abs(dz) < 16);
  }
}

{
  const frames = framesFor(11);
  const bat = nextHit(frames, 27, 0, 0, 100);
  const heavy = nextHit(frames, 27, 0, 0, 101);
  const ice = nextHit(frames, 27, 0, 0, 213);
  assert.equal(bat.bdefend, 16);
  assert.equal(heavy.bdefend, 60);
  assert.equal(ice.bdefend, 16);
  assert.notEqual(bat.reach, heavy.reach);
  const fighter = { id: 11, slot: 1, frame: 27, waiting: 0, facing: 'left', dx: 60, gap: 60, zGap: 0, dy: 0 };
  const a = { me: { id: 11, frame: 0, x: 0, y: 0, z: 0, guard: 14 }, threats: [fighter],
    items: [{ id: 100, holder: 1 }], flying: [], energy: [], walls: [] };
  assert.equal(incoming(a).bdefend, 16);
  assert.equal(createReflex()(a)?.kind, 'block_swing');
  assert.equal(createReflex()({ ...a, me: { ...a.me, guard: 15 } })?.kind, 'block_swing');
  assert.equal(incoming({ ...a, items: [{ id: 100, holder: null }] }), null);
  // One contact basis: just past raw reach plus half a body width is out of
  // reach for the reflex block check.
  const between = heavy.reach + BODY_HALF + 1;
  assert.equal(incoming({ ...a, threats: [{ ...fighter, dx: between, gap: between }], items: [{ id: 101, holder: 1 }] }), null);
  assert.ok(incoming({ ...a, threats: [{ ...fighter, dx: between, gap: between }], items: [{ id: 100, holder: 1 }] }));
}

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
console.log('close_distance holds with a weapon inbound:', wHold.join(',') || '(none)', '(expect x + depth)');
assert.strictEqual(cleanHold.length, 2, 'clean lane holds x + depth');
assert.deepEqual(wHold, cleanHold, 'inbound weapon does not change the chosen close walk');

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
    // The balls are watched from their spawn: the reflex sees them at once (C18, 12-19).
    const reflex = createReflex();
    const board = { me: { id: 4, frame: 0, z, x: 0, y: 0, guard: 0, hp: 400 }, threats: [], items: [], energy, walls };
    const r = reflex(board);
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
  const soon = ['left', 'right'].map((f) => incoming(woody(f), { within: 6 }));
  const seen = ['left', 'right'].map((f) => incoming(woody(f), { within: 15 }));
  console.log(`5) rushing kick from 150: within 6 facing us ${soon[0] ? 'seen' : 'none'}; within 15 facing us ${seen[0] ? `tick ${seen[0].ticks}` : 'none'}, facing away ${seen[1] ? 'seen' : 'none'}`);
  assert.strictEqual(soon[0], null, 'rushing kick from 150 cannot reach within 6 ticks');
  assert.ok(seen[0] && seen[0].ticks === 12, 'rushing kick facing us reaches at tick 12');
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

{
  const { laneDanger } = await import('../src/executor/reflex.mjs');
  const dennisAt = (frame, gap = 280) => ({
    me: { id: 4, frame: 0, x: 0, y: 0, z: 300, guard: 0, hp: 400 },
    threats: [{ slot: 1, id: 9, name: 'Dennis', frame, waiting: 0,
      x: gap, y: 0, z: 300, dx: gap, dy: 0, dz: 0, gap, zGap: 0, yGap: 0, facing: 'left' }],
    items: [], energy: [], walls: [],
  });
  const chaseArena = dennisAt(298, 160);
  const straightArena = dennisAt(239, 280);
  assert.equal(laneDanger(chaseArena)?.homes, true, 'projected Dennis 215 chasing ball must carry homes: true');
  assert.equal(createReflex()(chaseArena), null, 'projected Dennis 215 chasing ball must not trigger a lane dodge');
  assert.equal(laneDanger(straightArena)?.homes, false, 'projected Dennis 205 straight ball must carry homes: false');
  // Since 12-19 (C18) a shot is foreseen from the caster's windup again: the lane reader and the reflex both project it.
  assert.equal(createReflex()(straightArena)?.kind, 'lane_dodge', 'projected Dennis 205 straight ball triggers lane dodge');
  console.log('C14 projected Dennis 215 no lane dodge, 205 lane_dodge: ok');
}

// C15 (12-12): after a sidestep, Louis's gust passing 21 off our line is not blocked (a hit needs |dz| < 16); a
// ball arriving on our line still is (Davis v Louis, 2026-12-11T22-08-30: ticks 432 and 1430 passed off line).
{
  const rows = readFileSync(`${REPO}/runs/2026-12-11T22-08-30/judgements.jsonl`, 'utf8').trim().split('\n').map(JSON.parse);
  for (const tick of [432, 1430]) {
    const a = rows.find((r) => r.tick === tick).arena;
    assert.notEqual(createReflex()(a)?.kind, 'block_thrown', `tick ${tick}: the gust passes off our line`);
    // Frame 1: the saved gust of tick 432 has already burst (frame 27), and a burst shot is left alone (12-28).
    const onLine = { ...a, energy: a.energy.map((e) => ({ ...e, frame: 1, dz: 0, z: a.me.z })) };
    assert.equal(createReflex()(onLine)?.kind, 'block_thrown', `tick ${tick}: the same gust on our line is blocked`);
  }
  console.log('C15 a gust passing off our line is not blocked; on our line it is: ok');
}

{
  // C17 (the owner, 12-19: "remove any kind of artificial delay, even the one that we've I have asked about for the gust
  // wind ... Remove everything that has to do with, artificial. Stuff remove it"; "Remove all of that. That is how it
  // was meant"): the reflex sees a foe gust from its first frame, with no window, and foresees it from the caster's
  // windup again (the 12-13, 12-14 and 12-17 windows are gone).
  const rows = readFileSync(`${REPO}/runs/2026-12-11T22-08-30/judgements.jsonl`, 'utf8').trim().split('\n').map(JSON.parse);
  const a = rows.find((r) => r.tick === 432).arena;
  const gustAt = (frame, waiting) => ({ ...a, energy: [{ ...a.energy[0], slot: 77, frame, waiting, dz: 0, z: a.me.z }],
                                        flying: [] });
  const reflex = createReflex();
  const kinds = [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [1, 0], [1, 1]].map(([f, w]) => reflex(gustAt(f, w))?.kind ?? null);
  assert.deepEqual(kinds.filter((k) => k !== 'block_thrown'), [], `blocked on every tick of the gust: ${kinds}`);
  assert.equal(createReflex()(gustAt(1, 0))?.kind, 'block_thrown', 'a gust first seen mid-flight is blocked too');
  // The gust is foreseen from the caster's windup again (as before 12-14): Louis's phoenix palm and Henry's dragon palm
  // on their first windup frame draw a lane dodge 8-9 ticks before the gust exists.
  const { laneLines } = await import('../src/executor/reflex.mjs');
  for (const [name, id] of [['Louis', 6], ['Henry', 4]]) {
    const caster = { me: { id: 1, frame: 0, x: 0, y: 0, z: 300, guard: 0, hp: 400, facing: 'right' },
      threats: [{ slot: 1, id, name, frame: 235, waiting: 0, x: 130, y: 0, z: 300, dx: 130, dy: 0, dz: 0, gap: 130,
        zGap: 0, yGap: 0, facing: 'left' }], items: [], energy: [], walls: [], flying: [] };
    const foreseen = laneLines(caster).some((l) => l.what === 'throw');
    assert.ok(foreseen, `${name}'s windup is read as a coming throw by the telemetry lane reader`);
    assert.equal(createReflex()(caster)?.kind, 'lane_dodge', `${name}'s gust windup draws a reflex dodge`);
  }
  console.log('C17 the reflex sees a foe gust from its first frame and foresees it from the windup: ok');

  // C18 (the owner, 12-19, undoing the 12-14 and 12-17 windows): every shot a move spawns - Rudolf's plain star,
  // Henry's plain arrow, the gusts, the balls, the ice columns, the flames, the disk, the chasing ball - is seen by the
  // reflex from its first frame, with no window, and is foreseen from the caster's windup.
  for (const [id, name] of [[207, 'davis_ball'], [202, 'rudolf_weapon'], [201, 'henry_arrow1'], [209, 'freeze_iceblast'],
                           [211, 'firen_flame'], [214, 'john_disk'], [215, 'dennis_chaser'], [204, 'henry_wind']]) {
    // The star and the arrow are weapons, so the game reader lists them under items.
    const shotAt = (id, name) => {
      const weapon = id === 201 || id === 202;
      const shot = { ...a.energy[0], id, name, slot: 78, frame: 0, waiting: 0, dz: 0, z: a.me.z, energy: !weapon };
      return { ...a, energy: weapon ? [] : [shot], ...(weapon && { items: [shot] }), flying: [] };
    };
    const watch = createReflex();
    watch({ ...a, energy: [], flying: [] }); // running before the shot spawned
    const seen = Array.from({ length: 4 }, () => watch(shotAt(id, name))?.kind ?? null);
    assert.deepEqual(seen.filter((k) => k !== 'block_thrown'), [], `${name}: blocked on its first tick: ${seen}`);
    assert.equal(createReflex()(shotAt(id, name))?.kind, 'block_thrown', `${name}: blocked at once, as before`);
  }
  const windup = (id, name, frame) => ({ me: { id: 1, frame: 0, x: 0, y: 0, z: 300, guard: 0, hp: 400, facing: 'right' },
    threats: [{ slot: 1, id, name, frame, waiting: 0, x: 130, y: 0, z: 300, dx: 130, dy: 0, dz: 0, gap: 130,
      zGap: 0, yGap: 0, facing: 'left' }], items: [], energy: [], walls: [], flying: [] });
  for (const [id, name, frame] of [[11, 'Davis', 240], [4, 'Henry', 60], [6, 'Louis', 235], [5, 'Rudolf', 285]]) {
    const caster = windup(id, name, frame);
    assert.ok(laneLines(caster).some((l) => l.what === 'throw'), `${name}'s windup (frame ${frame}) is read as a coming throw`);
    assert.equal(createReflex()(caster)?.kind, 'lane_dodge', `${name}'s windup (frame ${frame}) draws a reflex dodge`);
  }
  console.log('C18 every shot a move spawns is seen from its first frame and foreseen from the windup: ok');
}

// L29 (12-19): swing blocks only when the swing's hit box can actually reach our body box
// in x, y, and z (facing and travel applied, held weapon box included).
{
  const snap = (me, t, items = []) => ({
    me: { id: me.id, name: me.name, frame: me.frame, x: me.x, y: 0, z: me.z, facing: me.facing, guard: 0, hp: 500 },
    threats: [{
      slot: 11, id: t.id, name: t.name, frame: t.frame, waiting: t.waiting,
      x: me.x + t.dx, y: t.dy, z: me.z + t.dz, dx: t.dx, dy: t.dy, dz: t.dz,
      gap: Math.abs(t.dx), zGap: Math.abs(t.dz), yGap: Math.abs(t.dy), facing: t.facing,
    }],
    items, energy: [], walls: [], flying: [],
  });
  const far = snap(
    { id: 6, name: 'Louis', frame: 110, x: 1051, z: 394, facing: 'left' },
    { id: 1, name: 'Deep', frame: 60, waiting: 2, dx: 73, dz: 0, dy: 0, facing: 'left' },
  );
  const high = snap(
    { id: 4, name: 'Henry', frame: 2, x: 773, z: 363, facing: 'right' },
    { id: 2, name: 'John', frame: 80, waiting: 1, dx: 53, dz: 1, dy: -85, facing: 'left' },
  );
  const away = snap(
    { id: 4, name: 'Henry', frame: 7, x: 695, z: 358, facing: 'right' },
    { id: 2, name: 'John', frame: 292, waiting: 1, dx: 10, dz: 1, dy: -74, facing: 'right' },
  );
  const reach = snap(
    { id: 4, name: 'Henry', frame: 0, x: 775, z: 363, facing: 'right' },
    { id: 2, name: 'John', frame: 60, waiting: 1, dx: 56, dz: 1, dy: 0, facing: 'left' },
  );
  const knifeWhiff = snap(
    { id: 4, name: 'Henry', frame: 3, x: 0, z: 404, facing: 'right' },
    { id: 10, name: 'Woody', frame: 20, waiting: 1, dx: 0, dz: 1, dy: 0, facing: 'left' },
    [{ slot: 52, id: 120, name: 'weapon4', holder: 11 }],
  );
  assert.equal(createReflex()(far), null, 'L29 far: 2026-12-11T00-51-41 t713 Deep punch at dx=73 must not block');
  assert.equal(createReflex()(high), null, 'L29 height: 2026-12-10T23-20-19 t86 John jump_attack at dy=-85 must not block');
  assert.equal(createReflex()(away), null, 'L29 facing away: 2026-12-10T23-20-19 t883 John jumphit facing right must not block');
  assert.equal(createReflex()(knifeWhiff), null, 'L29 knife whiff: 2026-12-12T20-29-04 t282 Woody weapon4 at dx=0 must not block');
  assert.equal(createReflex()(reach)?.kind, 'block_swing', 'L29 reach: 2026-12-10T23-20-19 t43 John punch at dx=56 must block');
  console.log('L29 swing reachability (far, height, facing_away, knife whiff = no block; reachable = block): ok');

  // The block faces against the swing when the enemy overlaps or has passed us (blockFace in reflex.mjs). Each
  // case is a saved tick where blocking toward the enemy let the hit through; [fighter's side, keys now].
  const { P4_KEYS: K } = await import('../src/executor/keyboard.mjs');
  const { profileFor } = await import('../src/lf2data/tables.mjs');
  const blockKeys = (a) => {
    const r = createReflex()(a);
    return [r?.kind, r?.face ?? null, planAction('defend', { arena: a, profile: profileFor('Henry'), blockSide: r?.face }).step(a, {}).hold];
  };
  const me = (frame, facing) => ({ id: 4, name: 'Henry', frame, x: 700, z: 300, facing });
  const dennis = { id: 9, name: 'Dennis', frame: 72, waiting: 1, dx: -3, dz: 0, dy: 0, facing: 'left' };
  assert.deepEqual(blockKeys(snap(me(110, 'right'), dennis)), ['block_swing', 'right', [K.defend]], '2026-12-20T05-11-26 t230: already right, hold the block, no turn');
  const freeze = { id: 8, name: 'Freeze', frame: 65, waiting: 2, dx: 0, dz: 0, dy: 0, facing: 'right' };
  assert.deepEqual(blockKeys(snap(me(0, 'right'), freeze)), ['block_swing', 'left', [K.left]], '2026-12-20T06-16-09 t1443: turn first, then block');
  assert.deepEqual(blockKeys(reach), ['block_swing', null, [K.defend]], 'a swing from the front still blocks toward the enemy');
  console.log('block faces against a swing from an overlapping enemy: ok');
}

// The owner, 12-28 ("do fix that small bug"): a ball that has burst flies on for a few ticks without a hit box; nothing to block.
// Deep's energy blast in 2026-12-23T00-21-12, frame 4 (live) and frame 41 (burst).
{
  const at = (frame, hp) => ({ me: { id: 4, name: 'Henry', frame: 0, x: 700, z: 300, facing: 'right', team: 1 }, threats: [], allies: [], items: [], walls: [], ownEnergy: [],
    energy: [{ slot: 50, id: 203, name: 'deep_ball', frame, hp, energy: true, hostile: true, infront: true, range: 63, dx: 63, dz: 0, vz: 0, speed: 15, pace: 15 }] });
  assert.equal(createReflex()(at(4, 100))?.action, 'defend', 'the live ball is blocked');
  assert.equal(createReflex()(at(41, 0)), null, 'the burst ball is left alone');
  console.log('a ball that has already burst is not blocked: ok');
}

// Council lf2-final-data and the owner, 12-26: two saved moments, played again tick by tick from the log.
{
  const ticks = (run, lo, hi) => readFileSync(`${REPO}/runs/${run}/ticks.jsonl`, 'utf8').split('\n').filter(Boolean)
    .map((l) => JSON.parse(l)).filter((t) => t.me && t.tick >= lo && t.tick <= hi)
    .map((t) => ({ tick: t.tick, arena: { me: t.me, threats: t.threats, allies: [], held: null, flying: [], walls: t.walls ?? [],
      items: t.items, energy: t.energy.filter((e) => e.group !== t.me.team),
      ownEnergy: t.energy.filter((e) => e.group === t.me.team).map((e) => ({ ...e, dx: e.x - t.me.x, dz: e.z - t.me.z })) } }));
  const play = (run, lo, hi) => { const reflex = createReflex(); return new Map(ticks(run, lo, hi).map(({ tick, arena }) => [tick, reflex(arena)?.action ?? null])); };
  const davis = play('2026-12-23T00-57-24', 1470, 1487);
  assert.equal(davis.get(1475), 'dodge_up', 'the first fire ball is stepped off');
  for (const [tick, action] of davis) assert.notEqual(action, 'dodge_down', `tick ${tick}: never back toward the ball just cleared`);
  // John behind his own field, a ball on its way to it: nothing to block, nothing to step off.
  for (const [run, tick] of [['2026-12-23T00-34-48', 928], ['2026-12-23T00-34-48', 1387], ['2026-12-23T01-53-22', 149], ['2026-12-20T06-16-09', 915]]) {
    const near = ticks(run, tick - 1, tick + 1).map((t) => t.arena);
    assert.ok(near.every((a) => createReflex()(a) === null), `${run} ${tick}: his field stops the shot`);
    assert.ok(near.some((a) => createReflex()({ ...a, ownEnergy: [] })), `${run} ${tick}: without the field he answers it`);
  }
  console.log('a step never goes back toward a cleared shot, and a shot our own field stops is left alone: ok');
}
