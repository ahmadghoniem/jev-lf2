
import assert from 'node:assert/strict';
import { planAction } from '../src/executor/actions.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';

const profile = profileFor('firen');
const me = { slot: 0, x: 0, z: 0, y: 0, facing: 'right', hp: 400, hpMax: 500, mp: 500, frame: 0, waiting: 0, alive: true, name: 'Firen', human: true };
const keys = { up: 'KeyI', down: 'Comma', left: 'KeyJ', right: 'KeyL', attack: 'KeyK', jump: 'Space', defend: 'Period' };
const arena = (dx) => ({ me, threats: [{ slot: 11, x: dx, z: 0, y: 0, dx, dz: 0, gap: Math.abs(dx), zGap: 0, range: Math.abs(dx), infront: dx >= 0, aligned: true }], items: [], held: null, flying: [], nearest: Math.abs(dx) });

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
