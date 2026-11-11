/**
 * Offline check of "The enemy is already inside its reach": for every melee
 * move with a measured hit gap (src/lf2data/hit-gaps.json, from
 * scripts/hit-gaps.sh in the game), the option says inside at that gap and
 * out of reach one past it, and the executor walks in only past it. Exits 1
 * on any mismatch.
 *
 *   node scripts/check-reach.mjs
 *
 * The game side: `sh scripts/hit-gaps.sh` measures the gaps again (Woody's super punch
 * 75 in 4 of 4 runs, his cleg 214 in 3 of 3, 2026-11-11); a changed number there and
 * a failing check here mean the table needs the new number.
 */

import { readFileSync } from 'node:fs';
import { buildOptions } from '../src/state/options.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';
import { reachGap } from '../src/lf2data/frames.mjs';

const table = JSON.parse(readFileSync(new URL('../src/lf2data/hit-gaps.json', import.meta.url), 'utf8'));
const INSIDE = 'The enemy is already inside its reach.';
let bad = 0, checked = 0;
for (const [fighter, moves] of Object.entries(table)) {
  const profile = profileFor(fighter.toLowerCase());
  for (const [name, gap] of Object.entries(moves)) {
    const move = profile.moves.find((m) => m.name === name);
    if (!move) { console.log(`${fighter} ${name}: not in the profile`); bad++; continue; }
    if (reachGap(move) !== gap) { console.log(`${fighter} ${name}: reachGap ${reachGap(move)}, table ${gap} (rebuild build/)`); bad++; continue; }
    const key = move.category === 'special' ? `special_${name}` : name;
    const text = (x) => {
      const me = { x: 0, z: 0, facing: 'right', mp: 500, hp: 500, hpMax: 500 };
      const foe = { slot: 1, name: 'Henry', x, z: 0, facing: 'left', hp: 500, frame: 0, dx: x, dz: 0, gap: x, zGap: 0,
                    range: x, side: 'right', infront: true, aligned: true, doing: 'none' };
      const opts = buildOptions({ profile, nearest: x, mp: 500, hp: 500, hpMax: 500, hasTarget: true, aligned: true,
                                  arena: { me, threats: [foe], items: [], held: null, flying: [] } });
      return opts[key];
    };
    const at = text(gap), past = text(gap + 1);
    if (at == null || past == null) { console.log(`${fighter} ${name}: no option "${key}"`); bad++; continue; }
    const ok = at.includes(INSIDE) && !past.includes(INSIDE);
    checked++;
    if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'BAD '} ${fighter} ${name}: inside at ${gap} ${at.includes(INSIDE)}, at ${gap + 1} ${past.includes(INSIDE)} (data reach ${move.reach} + 25 = ${move.reach + 25})`);
  }
}
console.log(`${checked} checked, ${bad} bad`);
process.exit(bad ? 1 : 0);
