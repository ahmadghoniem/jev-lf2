/**
 * Offline check of the drink options and the drink stance, on a toy stage:
 * which drinks are offered by HP, MP and what is in hand, and the stance's
 * keys from a bottle on the ground to the far corner and the drink.
 *
 *   node scripts/check-drink.mjs
 */

import { buildOptions } from '../src/state/options.mjs';
import { planAction } from '../src/executor/actions.mjs';
import { P4_KEYS as K } from '../src/executor/keyboard.mjs';
import { framesFor, profileFor } from '../src/lf2data/tables.mjs';

const profile = profileFor('davis');
const DAVIS = 1;
console.log('frame 55 of id 1:', framesFor(DAVIS)[55]?.name, '(expect weapon_drink)');

const milk = { name: 'weapon6', type: 6, x: 290, z: 430 };
const beer = { name: 'weapon8', type: 6, x: 340, z: 400 };
const offered = (over) => Object.keys(buildOptions({ profile, nearest: 200, mp: 500, hp: 500, hpMax: 500,
  hasTarget: true, nearby: [milk, beer].map((i) => ({ ...i, distance: 60, zGap: 0 })), ...over }))
  .filter((k) => k.startsWith('drink_'));
console.log('full HP and MP:', offered({}).join(',') || '(none)', '(expect none)');
console.log('HP 300/500:', offered({ hp: 300 }).join(','), '(expect drink_milk)');
console.log('MP 200:', offered({ mp: 200 }).join(','), '(expect drink_beer)');
console.log('holding beer, full:', offered({ held: beer }).join(',') || '(none)', '(expect none)');
console.log('holding beer, MP 200:', offered({ held: beer, mp: 200 }).join(','), '(expect drink_beer only)');
const text = buildOptions({ profile, nearest: 200, mp: 500, hp: 300, hpMax: 500, hasTarget: true,
  nearby: [{ ...milk, distance: 60, zGap: 20 }] }).drink_milk;
console.log(`text: ${text}`);

// A toy stage 800 wide, depth 300-500: walking 4 a tick, running 10, depth 2.
// Frames: 0 standing, 5 walking, 9 running, 55 drinking, 115 picking up.
// As in play, the arena never reads the bottle as held while it rides along
// at dx -8 (it does once it has moved with us; the worst case is never).
const me = { id: DAVIS, x: 300, z: 400, frame: 0, waiting: 0, mp: 500, hp: 300, hpMax: 500 };
const foe = { slot: 1, name: 'John', x: 500, z: 330, frame: 0 };
let items = [{ ...milk }];
let held = null;
const arena = () => {
  const ground = items.map((i) => ({ ...i, range: Math.hypot(i.x - me.x, i.z - me.z), inFlight: false }));
  const t = { ...foe, gap: Math.abs(foe.x - me.x), zGap: Math.abs(foe.z - me.z), infront: true };
  return { me, threats: [t], items: ground, held: null, flying: [], stageWidth: 800, stageDepth: { top: 300, bottom: 500 } };
};
const plan = planAction('drink_milk', { arena: arena(), profile });
let skid = 0;
let picking = 0;
const log = [];
for (let tick = 0; tick < 200 && me.frame !== 55; tick++) {
  const step = plan.step(arena(), { down: [] });
  const hold = new Set(step.hold ?? []);
  const tap = step.tap ?? [];
  const lr = hold.has(K.left) ? -1 : hold.has(K.right) ? 1 : 0;
  // Picking up is locked: no movement, no keys read.
  if (picking > 0) { if (--picking === 0) me.frame = 0; log.push(`${tick}: picking`); continue; }
  if (step.run) { me.frame = 9; me.dir = step.run === K.left ? -1 : 1; }
  if (me.frame === 9 && lr === -me.dir) { me.frame = 0; skid = 4; }
  if (me.frame === 9) me.x += 10 * me.dir;
  else if (skid > 0) { me.x += 10 * me.dir; skid--; }
  else if (lr) { me.x += 4 * lr; me.frame = 5; } else me.frame = 0;
  if (hold.has(K.up)) me.z -= 2;
  if (hold.has(K.down)) me.z += 2;
  me.x = Math.max(0, Math.min(800, me.x)); me.z = Math.max(300, Math.min(500, me.z));
  if (held) { held.x = me.x - 8; held.z = me.z + 1; }
  if (tap.includes(K.attack)) {
    const near = items.find((i) => Math.hypot(i.x - me.x, i.z - me.z) <= 40);
    if (!held && near) { held = near; held.x = me.x - 8; held.z = me.z + 1; me.frame = 115; picking = 4; log.push(`${tick}:PICKED`); }
    else if (held && !lr && !hold.has(K.up) && !hold.has(K.down) && me.frame === 0) me.frame = 55;
    else if (held) log.push(`${tick}:THROW`);
  }
  const keys = [...hold].map((c) => Object.keys(K).find((k) => K[k] === c)).join('+');
  log.push(`${tick}:${step.run ? 'RUN ' : ''}${keys}${tap.length ? ' tap' : ''} x${me.x} z${me.z}${held ? ' H' : ''}${me.frame === 55 ? ' DRINK' : ''}`);
}
console.log(log.filter((l, i) => i % 5 === 0 || /tap|RUN|DRINK|THROW|PICKED/.test(l)).join('\n'));
console.log('ended drinking at x', me.x, 'z', me.z, '(expect drinking near x 0, z 500, no THROW)');
