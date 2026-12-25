// build-flips-count.mjs: five arrows (Henry) and five ninja stars (Rudolf) are good against several enemies (the owner, 12-25,
// daaa290f:13277 "go", note 7 "yes" to teaching only that).
// DRAFT: not called by build-data.sh and not in select_flips.py KEEP until the owner has seen the pairs.
//
// A: a real moment with Rudolf's clones alive, where the fan's five paths meet at least two enemies who are on their feet.
// B: the same moment with only the real Rudolf. The move still works there, so `good_only: true`: training raises it on A and
// leaves B alone (`training/train/train.py`). `ruled_out` names the taught move; on B it is not wrong.
// Only 3 usable games have living clones, so there is no checking set. Rudolf as our fighter is an edit: the one exception to no
// same-fighter boards ("we can make an exception because rudolf has both the disease and the cure", 12-22).
// Run: node training/build-flips-count.mjs --out <dir>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { studentAsk } from './engine-targets.mjs';
import { framesFor } from '../src/lf2data/tables.mjs';
import { doing } from '../src/state/arena.mjs';
import { boardRefs } from './flip-partners.mjs';

const OUT = process.argv[process.argv.indexOf('--out') + 1]; mkdirSync(OUT, { recursive: true });
const RUNS = [['2026-11-19T03-24-35', 'Henry'], ['2026-10-28T16-34-47', 'Woody'], ['2026-10-28T19-45-56', 'Woody']];
// The five leave at z speeds 0, +-2.5 and +-5 a tick, at 22 (arrows) or 17 (stars) a tick forward; a body within 15 in depth is met.
const FAN = { Henry: { key: 'special_five_arrows', cost: 150, v: 22 }, Rudolf: { key: 'special_five_ninja_stars', cost: 100, v: 17 } };
const VZ = [0, 2.5, -2.5, 5, -5], HIT_Z = 15, GAP = 20, PER_FIGHTER = 15;
const met = (a, t, v) => (t.x - a.me.x) * (a.me.facing === 'right' ? 1 : -1) > 0 && VZ.some((vz) => Math.abs((t.z - a.me.z) - (vz * Math.abs(t.x - a.me.x)) / v) <= HIT_Z);
const up = (t) => ![12, 14].includes(framesFor(t.id)?.[t.frame]?.state) && !['knocked_down', 'falling', 'getting_up'].includes(doing(t));
const rows = [], n = {}, count = (k) => { n[k] = (n[k] ?? 0) + 1; };
for (const [who, { key, cost, v }] of Object.entries(FAN)) {
  let kept = 0;
  for (const [run, me] of RUNS) {
    if (who === 'Henry' && me !== 'Henry') continue;
    let last = -99;
    for (const l of readFileSync(`runs/${run}/judgements.jsonl`, 'utf8').split('\n')) {
      if (!l || kept >= PER_FIGHTER) continue; const j = JSON.parse(l); if ((j.arena?.threats?.length ?? 0) < 2 || j.tick - last < GAP) continue;
      const a = structuredClone(j.arena); a.held = null; if (who !== me) a.me = { ...a.me, id: 5, name: 'Rudolf', frame: 0, waiting: 0, turnedFrom: null, lastForm: null };
      if (!['neutral', 'walking', 'running'].includes(doing(a.me))) continue;
      const reached = a.threats.filter((t) => up(t) && met(a, t, v)); if (reached.length < 2) { count(`${who}: under two on their feet and in the fan`); continue; }
      a.me.mp = Math.max(a.me.mp, cost + 25 + (j.tick % 60)); const main = a.threats.reduce((x, y) => (y.hp > x.hp ? y : x));
      if (!reached.includes(main)) { count(`${who}: the real Rudolf is out of the fan`); continue; }
      const A = studentAsk({ run, fighter: who }, { ...j, arena: a }), B = studentAsk({ run, fighter: who }, { ...j, arena: { ...structuredClone(a), threats: [structuredClone(main)] } });
      if (!A?.options?.[key] || !B?.options?.[key]) { count(`${who}: not offered`); continue; }
      const shared = Object.keys(A.options).filter((k) => k in B.options), m = { run, tick: j.tick }; last = j.tick; kept++; count(`${who}: kept`);
      const b = (q) => ({ state: q.state, instructions: q.instructions, options: q.options });
      rows.push({ family: 'fan_enemy_count', id: `fan_enemy_count:${who}:${run}/${j.tick}`, run, names: { me: who, threats: a.threats.map((t) => t.name) }, ruled_out: [key], bad_side: 'B', good_only: true,
        shared_options: shared, verification: 'fan paths', diff: ['state.threats'], boards: boardRefs(m, m), evidence: { reached: reached.length, enemies: a.threats.length, fighter_swapped: who !== me },
        why: `The fan meets ${reached.length} enemies here and one there. It still works on one, so nothing is wrong on that side.`, A: b(A), B: b(B) });
    }
  }
}
writeFileSync(`${OUT}/flips-train-count.jsonl`, rows.map((r) => `${JSON.stringify(r)}\n`).join('')); console.log(n, rows.length);
