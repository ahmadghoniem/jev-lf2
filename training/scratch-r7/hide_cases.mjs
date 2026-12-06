// node neon-plan/scratch-r7/hide_cases.mjs  (run from jev-harness/) -> local-results/hide-cases.json
// Re-offers saved asks through today's code and keeps, per case, what round 3's hide removed and what stayed.
import { readFileSync, writeFileSync } from 'node:fs';
import { offer } from '../../jev-harness/src/executor/policies.mjs';
import { enemyHitWindow, semanticState } from '../../jev-harness/src/state/arena.mjs';
import { profileFor } from '../../jev-harness/src/lf2data/tables.mjs';

const R = 'C:/LF2-Remastered/jev-harness/runs';
const asks = (run) => readFileSync(`${R}/${run}/judgements.jsonl`, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
const games = readFileSync(`${R}/paired-t5-loop.jsonl`, 'utf8').split('\n').filter(Boolean).map(JSON.parse)
  .filter((g) => g.run && g.arm === 'loop-head');
const ATTACK = /^(shoot|punch|jump_attack|dash_attack|run_attack|rush_attack|then_|special_)/;

function card(label, why, run, tick, fighter, row) {
  const ex = {};
  const opts = offer(row.arena, profileFor(fighter), ex);
  const foe = row.arena.threats[0];
  const st = semanticState({ arena: row.arena, profile: profileFor(fighter) });
  return {
    label, why, run, tick, fighter, foe: foe.name, foeFrame: foe.frame, foeDoing: foe.doing, myFrame: row.arena.me.frame,
    gap: Math.round(foe.gap), foeY: Math.round(foe.y ?? 0), window: enemyHitWindow(foe), threat: st.threats[0],
    picked: row.action, hidden: (ex.withheld ?? []).filter((w) => w.rule === 'targetDown'),
    kept: Object.fromEntries(Object.entries(opts).filter(([k]) => ATTACK.test(k))),
  };
}

const at = (run, tick) => asks(run).find((r) => r.tick === tick);
const cases = [
  ['Arrives after the body lands', 'falling_arrives_after_land', '2026-12-05T00-46-57', 258, 'Henry'],
  ['Too weak to touch a falling body', 'falling_weak_fall', '2026-12-05T00-57-11', 380, 'Rudolf'],
  ['Lying down: no body box', 'lying_or_boxless', '2026-12-05T00-57-11', 390, 'Rudolf'],
  ['Getting up: the get-up blink', 'rising_arrives_before_hittable', '2026-12-05T08-49-09', 542, 'John'],
].map(([l, w, run, tick, f]) => card(l, w, run, tick, f, at(run, tick)));

// Kept: an attack still offered into a falling body (a juggle that arrives in time and is strong enough).
const kept = [];
for (const g of games) {
  for (const row of asks(g.run)) {
    const foe = row.arena?.threats?.[0];
    if (!foe || foe.doing !== 'falling') continue;
    const c = card('Kept: a juggle that lands in time', 'kept', g.run, row.tick, g.fighter, row);
    if (Object.keys(c.kept).some((k) => k !== 'rush_attack')) kept.push(c);
  }
}
const STRIKE = /^(shoot|punch|jump_attack|dash_attack|run_attack|then_|special_(fire_ball|energy_blast|dash_sword|leap_attack|strike|flip_kick|turning_kick))/;
const juggle = kept.find((c) => c.run === '2026-12-05T08-51-44' && c.tick === 200);
juggle.kept = Object.fromEntries(Object.entries(juggle.kept).filter(([k]) => STRIKE.test(k)));
cases.push(juggle);
console.log('falling asks with an attack kept:', kept.length, 'by fighter', JSON.stringify(kept.reduce((m, c) => (m[c.fighter] = (m[c.fighter] ?? 0) + 1, m), {})));
writeFileSync('C:/LF2-Remastered/neon-plan/scratch-r7/local-results/hide-cases.json', JSON.stringify(cases, null, 1));
for (const c of cases) console.log(c.label, c.run, c.tick, c.fighter, 'v', c.foe, 'frame', c.foeFrame, 'hidden', c.hidden.length, 'kept', Object.keys(c.kept).join(','));
