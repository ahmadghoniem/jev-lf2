
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planAction } from '../src/executor/actions.mjs';
import { createReceipts } from '../src/executor/receipts.mjs';
import { framesFor, profileFor } from '../src/lf2data/tables.mjs';

const profile = profileFor('firen');
const me = { slot: 0, x: 0, z: 0, y: 0, facing: 'right', hp: 400, hpMax: 500, mp: 500, frame: 0, waiting: 0, alive: true, name: 'Firen', human: true };
const keys = { up: 'KeyI', down: 'Comma', left: 'KeyJ', right: 'KeyL', attack: 'KeyK', jump: 'Space', defend: 'Period' };
const arena = (dx) => ({ me, threats: [{ slot: 11, x: dx, z: 0, y: 0, dx, dz: 0, gap: Math.abs(dx), zGap: 0, range: Math.abs(dx), infront: dx >= 0, aligned: true }], items: [], held: null, flying: [], nearest: Math.abs(dx) });

{
  const source = readFileSync('C:/LF2-Remastered/LF2-Remastered(The Game)/resources/app/px.js', 'utf8');
  const start = source.indexOf('fg(e){if(this.r3>e');
  const end = source.indexOf('eg(e){this.P3[0]', start);
  assert.ok(start >= 0 && end > start);
  const Reader = new Function(`return class { ${source.slice(start, end)} }`)();
  const make = () => {
    const r = new Reader();
    const f = framesFor(11);
    Object.assign(r, { Dh: 2, Vh: 0, Eh: 0, wh: 1, mh: 0, Sh: 0, Fh: 0, bh: 0, yh: 0,
      u3: 0, g3: 0, f3: 0, _3: 0, c3: 0, r3: 0, l3: 0, n3: 0,
      right: 0, left: 0, ce: 0, Y0: 0, ge: 0, dh: -1, Mu: -1, Iu: 0, m3: false,
      Ts: 0, qe: 500, je: 500, U3: 0, Y3: 0, As: 0,
      e0: { id: 11, f: { 0: { Is: 240, Sn: 300, bn: 270, En: 0, Fn: 290, wn: 0, yn: 0 },
        240: { je: f[240].mp }, 270: { je: f[270].mp } } } });
    return r;
  };
  const advance = (r, pressed = []) => {
    for (const key of ['u3', 'g3', 'f3', '_3', 'c3', 'r3', 'l3', 'n3']) r[key] = Math.max(0, r[key] - 1);
    for (const key of pressed) r[key] = 5;
    for (const name of ['sg', 'hg', 'ag', 'og', 'ng', 'rg', 'lg', 'cg', 'dg']) r[name]({ Ds: 1 });
  };
  const wrong = make();
  for (let i = 0; i < 6; i++) advance(wrong);
  advance(wrong, ['c3', '_3', 'r3']);
  assert.equal(wrong.Ts, 240);
  const fixed = make();
  advance(fixed, ['c3']);
  assert.equal(fixed.Dh, 0);
  assert.equal(fixed.wh, 1);
  advance(fixed, ['_3', 'r3']);
  assert.equal(fixed.Ts, 270);
  assert.equal(fixed.je, 425);

  const actual = make();
  Object.assign(actual, { Dh: 0, wh: 0, Eh: 0, Fh: 0 });
  const targetFrame = framesFor(10)[0].transitions.Uj;
  actual.e0 = { id: 10, f: { 0: { Is: 240, Sn: 300, bn: 270, En: 0, Fn: targetFrame, wn: 0, yn: 0 },
    [targetFrame]: { je: framesFor(10)[targetFrame].mp } } };
  advance(actual, ['c3']);
  advance(actual, []);
  advance(actual, ['f3']);
  assert.equal(actual.Eh, 2);
  assert.equal(actual.Fh, 2);
  const snapshot = () => ({ ...arena(200), me: { ...me, id: 10, name: 'Woody', frame: 110,
    readers: { 'up+attack': actual.Eh, 'up+jump': actual.Fh, 'down+attack': actual.wh, 'down+jump': actual.bh } } });
  const plan = planAction('special_teleport_Uj', { arena: snapshot(), profile: profileFor('woody'), keys });
  let down = [];
  let cleared = false;
  const code = { [keys.defend]: 'c3', [keys.up]: 'f3', [keys.down]: '_3', [keys.jump]: 'l3', [keys.attack]: 'r3' };
  for (let tick = 0; tick < 30 && actual.Ts === 0; tick++) {
    const output = plan.step(snapshot(), { down });
    const sent = output.tap ?? [];
    advance(actual, sent.filter((key) => !down.includes(key)).map((key) => code[key]).filter(Boolean));
    if (sent.length === 1 && sent[0] === keys.defend) cleared = actual.Eh === 0 && actual.Fh === 0;
    down = sent;
  }
  assert.equal(actual.Ts, targetFrame);
  assert.equal(cleared, true);
  assert.equal(actual.je, 500 - framesFor(10)[targetFrame].mp);
}

{
  const woody = profileFor('woody');
  const at = (frame, readers) => ({ ...arena(200), me: { ...me, id: 10, name: 'Woody', frame, readers } });
  const armed = { 'right+attack': 2, 'up+jump': 2 };
  const p = planAction('special_teleport_Uj', { arena: at(0, armed), profile: woody, keys });
  assert.deepEqual(p.step(at(0, armed), { down: [] }).tap, [keys.down]);
  assert.deepEqual(p.step(at(0, armed), { down: [keys.defend] }).hold, []);
  const prime = p.step(at(0, armed), { down: [] });
  assert.deepEqual(prime.tap, [keys.defend]);
  const receipt = createReceipts().step({ action: 'special_teleport_Uj', by: 'model', fresh: true, keys: prime.tap });
  assert.equal(receipt.exec.action, 'special_teleport_Uj');
  assert.deepEqual(receipt.pressed, [keys.defend]);
  assert.deepEqual(p.step(at(0, armed), { down: [] }).hold, []);
  assert.deepEqual(p.step(at(0, { 'right+attack': 1, 'up+jump': 1 }), { down: [] }).tap, [keys.up, keys.jump]);
  const block = planAction('special_teleport_Uj', { arena: at(110, armed), profile: woody, keys });
  assert.deepEqual(block.step(at(110, armed), { down: [keys.defend] }).hold, []);
  assert.deepEqual(block.step(at(110, armed), { down: [] }).tap, [keys.defend]);
  assert.deepEqual(block.step(at(110, armed), { down: [] }).hold, []);
  assert.deepEqual(block.step(at(110, { 'right+attack': 1, 'up+jump': 1 }), { down: [] }).tap, [keys.up, keys.jump]);
  const ready = planAction('special_teleport_Uj', { arena: at(110, { 'up+jump': 2 }), profile: woody, keys });
  assert.deepEqual(ready.step(at(110, { 'up+jump': 2 }), { down: [] }).tap, [keys.jump]);
  const stuck = planAction('special_teleport_Uj', { arena: at(110, armed), profile: woody, keys });
  let abandoned = false;
  for (let tick = 0; tick < 20; tick++) abandoned ||= !!stuck.step(at(110, armed), { down: [] }).abandon;
  assert.equal(abandoned, true);
  assert.equal(stuck.busy(), false);
}

{
  const freeze = profileFor('freeze');
  for (const speed of [0, 1]) for (const z of [4, 5, 9, 10, 13, 14]) {
    const a = { ...arena(150), me: { ...me, id: 8, name: 'Freeze' },
      threats: [{ ...arena(150).threats[0], z, dz: z, zGap: z, zSpeed: speed, doing: 'neutral' }] };
    const cast = planAction('special_Down_punch', { arena: a, profile: freeze, keys });
    const result = cast.step(a, { down: [] });
    if (speed === 0 && z === 4) assert.deepEqual(result.tap, [keys.defend, keys.right, keys.jump]);
    else assert.deepEqual(result.hold, [keys.down]);
    for (let tick = 1; tick < 12; tick++) {
      assert.deepEqual(cast.step(a, { down: [] }).hold, speed === 0 && z === 4 ? [] : [keys.down]);
    }
    for (const [name, id, action, expected] of [
      ['John', 2, 'special_force_field', [keys.defend, keys.right, keys.jump]],
      ['Dennis', 9, 'special_chase_ball', [keys.defend, keys.up, keys.attack]],
    ]) {
      const control = { ...a, me: { ...a.me, id, name } };
      const cast = planAction(action, { arena: control, profile: profileFor(name), keys });
      assert.deepEqual(cast.step(control, { down: [] }).tap, expected);
      for (let tick = 1; tick < 12; tick++) assert.deepEqual(cast.step(control, { down: [] }).hold, []);
    }
  }
}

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

{
  const john = profileFor('john');
  const at = (dx, dz = 0) => { const a = arena(dx); a.threats[0] = { ...a.threats[0], dz, z: dz, zGap: Math.abs(dz), aligned: !dz };
    return { ...a, me: { ...me, id: 2, name: 'John', frame: 0 } }; };
  const walkIn = [[260, 0], [340, 0], [260, 40]].map(([dx, dz]) => {
    const plan = planAction('special_force_field', { arena: at(dx, dz), profile: john, keys });
    let walked = 0, pressed = false;
    for (let i = 0; i < 8 && !pressed; i++) {
      const out = plan.step(at(dx, dz), { down: [] });
      if ((out.tap ?? []).includes(keys.defend)) { pressed = true; continue; }
      if ([...(out.hold ?? []), ...(out.tap ?? [])].some((k) => [keys.left, keys.right, keys.up, keys.down].includes(k))) walked++;
    }
    return { dx: `${dx}${dz ? ` (${dz} off)` : ''}`, walked, pressed };
  });
  console.log(`15) force field at gaps 260, 340, 260 and 40 off: ${walkIn.map((w) => `${w.dx}: ${w.walked} steps, ${w.pressed ? 'cast' : 'not cast'}`).join('; ')} (expect 0 steps, cast)`);
  assert.ok(walkIn.every((w) => w.walked === 0 && w.pressed), 'the force field walks in or is not cast');
}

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
  const both = [40, 60, 100, 250].map((dx) => {
    const w = incoming(run(dx), { within: 40 })?.ticks ?? null;
    const s = semanticState({ arena: run(dx), profile }).threats?.[0]?.takes_effect_in ?? null;
    return `${dx}: ${w}/${s}`;
  });
  console.log(`16b) fire run, warning/takes_effect_in: ${both.join(', ')} (expect each pair equal)`);
  assert.ok(both.every((b) => { const [w, s] = b.split(': ')[1].split('/'); return w === s; }), both.join(', '));
}

{
  const { gripOptions } = await import('../src/state/options.mjs');
  const { framesFor, headerFor } = await import('../src/lf2data/tables.mjs');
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
  const { aimedArena } = await import('../src/executor/steer.mjs');
  const a = { me: { ...me, id: 7, name: 'Firen', frame: 0, z: 0 }, threats: [{ slot: 12, dz: -40, z: -40, gap: 120 }, { slot: 11, dz: 40, z: 40, gap: 200 }] };
  const order = aimedArena(a, 11).threats.map((t) => t.slot).join(',');
  console.log(`19b) threats as the plan reads them, aimed at slot 11: ${order} (expect 11,12)`);
  assert.strictEqual(order, '11,12');
}

{
  const freeze = profileFor('freeze');
  const at = (held) => ({ ...arena(75), held, me: { ...me, id: 8, name: 'Freeze', frame: 0 } });
  const first = (held) => { const out = planAction('punch', { arena: at(held), profile: freeze, keys }).step(at(held), { down: [] });
    return (out.tap ?? []).includes(keys.attack) ? 'swing' : (out.hold ?? []).some((k) => k === keys.left || k === keys.right) ? 'walk' : 'other'; };
  const sword = first({ id: 213, name: 'ice_sword' }), bare = first(null);
  console.log(`21b) gap 75: with the ice sword ${sword}, empty-handed ${bare} (expect swing, walk)`);
  assert.deepStrictEqual([sword, bare], ['swing', 'walk']);
}
