import assert from 'node:assert/strict';
import { offer } from '../src/executor/policies.mjs';
import { semanticState, enemyHitWindow } from '../src/state/arena.mjs';
import { profileFor, framesFor, index } from '../src/lf2data/tables.mjs';

// invisible_ticks (owner ruling 12-11, council lf2-final-review round 4):
// while Rudolf's blink counter is negative his body cannot be hit (px.js
// ZLbB skips every hit except itr kinds 8 and 14 when es != 0), but the menu
// stays. The state carries the raw neutral fact `invisible_ticks` (ticks left
// until blink returns to 0), present only while blink is negative.

const meJohn = { id: 2, name: 'John', frame: 0, waiting: 0, x: 0, y: 0, z: 0, facing: 'right', mp: 400, hp: 300, hpMax: 500, team: 10 };
const foeBase = (extra) => ({
  slot: 11, id: 6, name: 'Rudolf', x: 150, y: 0, z: 0, dx: 150, dz: 0, dy: 0, gap: 150, zGap: 0, yGap: 0,
  range: 150, side: 'right', infront: true, aligned: true, onScreen: true, facing: 'left',
  hp: 400, mp: 200, doing: 'standing', waiting: 0, frame: 0, ...extra,
});
const wrap = (me, foe) => ({
  me, threats: [foe], allies: [], held: null, items: [], energy: [], ownEnergy: [],
  walls: [], flying: [], nearest: foe.gap, answerTicks: 3,
});

// 1. Synthetic blink states: negative blink renders the field, zero or
// positive blink omits it, and a legacy arena without blink omits it too.
{
  const stNeg = semanticState({ arena: wrap(meJohn, foeBase({ blink: -180 })), profile: profileFor('John') });
  assert.equal(stNeg.threats[0].invisible_ticks, 180, 'blink -180 renders invisible_ticks 180');

  const stNeg1 = semanticState({ arena: wrap(meJohn, foeBase({ blink: -1 })), profile: profileFor('John') });
  assert.equal(stNeg1.threats[0].invisible_ticks, 1, 'blink -1 renders invisible_ticks 1');

  const stZero = semanticState({ arena: wrap(meJohn, foeBase({ blink: 0 })), profile: profileFor('John') });
  assert.equal(stZero.threats[0].invisible_ticks, undefined, 'blink 0 omits invisible_ticks');

  const stPos = semanticState({ arena: wrap(meJohn, foeBase({ blink: 12 })), profile: profileFor('John') });
  assert.equal(stPos.threats[0].invisible_ticks, undefined, 'positive blink (get-up invulnerability) omits invisible_ticks');

  const stLegacy = semanticState({ arena: wrap(meJohn, foeBase({ frame: 230 })) });
  assert.equal(stLegacy.threats[0].invisible_ticks, undefined, 'legacy arena without blink omits invisible_ticks');

  // A negative blink is not a get-up blink: nothing hides, the menu stays.
  assert.equal(enemyHitWindow(foeBase({ blink: -150 })).hittableIn, 0, 'negative blink is not a get-up blink');
  assert.equal(stNeg.threats[0].hittable_in_ticks, undefined, 'invisible foe carries no hittable_in_ticks');
  const menu = offer(wrap(meJohn, foeBase({ blink: -150 })), profileFor('John'));
  assert.ok('punch' in menu, 'punch stays offered against an invisible foe');
  assert.ok(JSON.stringify(stNeg.threats[0]).includes('invisible_ticks'), 'field present in rendered threat');
}

// 2. Frame-data fixture: Rudolf frame 257 (disappear, state 15) plays
// `next 1280`, which sets blink to 1100 - 1280 = -180, i.e. 180 ticks of
// invisibility counting back up to 0 (px.js @931568).
{
  const row = index.find((r) => r.type === 0 && r.character?.toLowerCase() === 'rudolf');
  assert.ok(row, 'rudolf fighter row exists');
  const fr = framesFor(row.id)?.[257];
  assert.ok(fr, 'rudolf frame 257 exists');
  assert.equal(fr.state, 15, 'rudolf frame 257 is state 15 (disappear)');
  assert.equal(fr.next, 1280, 'rudolf frame 257 plays next 1280');
  assert.equal(1100 - fr.next, -180, 'next 1280 sets blink to -180: 180 invisible ticks');
  assert.ok((fr.bdy?.length ?? 0) > 0, 'frame 257 still has a body box (visibility, not hittability, changes)');
}

// A standing ice column reaches the danger list like the field (12-11).
{
  const col = { slot: 30, name: 'freeze_column', x: 100, y: 0, z: 0, dx: 100, dz: 0, range: 100, infront: true,
    half: 20, zHalf: 12, breaks: true };
  const st = semanticState({ arena: { ...wrap(meJohn, foeBase({ x: 300, dx: 300, gap: 300, range: 300 })), walls: [col] },
    profile: profileFor('John') });
  const d = (st.danger ?? []).find((x) => x.what === 'ice column');
  assert.ok(d && d.distance === 100 && d.side === 'front' && d.line === 'on your line', `ice column in danger: ${JSON.stringify(st.danger)}`);
}

console.log('check-invisible: ok');
