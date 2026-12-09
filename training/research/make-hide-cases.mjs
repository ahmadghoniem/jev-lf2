// node neon-plan/research/make-hide-cases.mjs -> neon-plan/research/hide-cases-timeline.json
// Step 1 of rebuilding neon-plan/research/hide-cases.html (step 2: make-hide-cases.py).
// For each case in scratch-r7/local-results/hide-cases.json, takes the saved game ticks
// around the hidden ask (20 before, 60 after) and, for every ask in that window,
// re-offers it through today's code so the panel can show what each tick's menu hid.
import { readFileSync, writeFileSync } from 'node:fs';
import { offer } from '../../jev-harness/src/executor/policies.mjs';
import { enemyHitWindow } from '../../jev-harness/src/state/arena.mjs';
import { profileFor } from '../../jev-harness/src/lf2data/tables.mjs';

const ROOT = 'C:/LF2-Remastered';
const R = `${ROOT}/jev-harness/runs`;
const OUT = `${ROOT}/neon-plan/research/hide-cases-timeline.json`;
const PRE = 20, POST = 60;
const ATTACK = /^(shoot|punch|jump_attack|dash_attack|run_attack|rush_attack|then_|special_)/;

const cases = JSON.parse(readFileSync(`${ROOT}/neon-plan/scratch-r7/local-results/hide-cases.json`, 'utf8'));

function ballRow(b, kind) {
  return { name: b.name, dx: b.dx, dy: b.dy ?? 0, side: b.side ?? null, kind };
}

const out = cases.map((c) => {
  const ticks = readFileSync(`${R}/${c.run}/ticks.jsonl`, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  const asks = readFileSync(`${R}/${c.run}/judgements.jsonl`, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  const byTick = new Map(asks.map((a) => [a.tick, a]));
  const lo = Math.max(ticks[0].tick, c.tick - PRE), hi = Math.min(ticks[ticks.length - 1].tick, c.tick + POST);
  const frame = ticks.filter((t) => t.tick >= lo && t.tick <= hi).map((t) => {
    const foe = (t.threats ?? [])[0] ?? {};
    return {
      t: t.tick,
      me: { x: t.me.x, frame: t.me.frame, doing: t.me.doing, facing: t.me.facing },
      foe: { name: foe.name ?? c.foe, dx: foe.dx ?? 0, dy: foe.dy ?? 0, frame: foe.frame, doing: foe.doing, facing: foe.facing },
      balls: [
        ...(t.items ?? []).filter((b) => b.inFlight).map((b) => ballRow(b, 'item')),
        ...(t.energy ?? []).filter((b) => b.state === 'flying').map((b) => ballRow(b, 'energy')),
      ],
    };
  });
  const askData = {};
  for (const [tick, row] of byTick) {
    if (tick < lo || tick > hi) continue;
    const ex = {};
    const opts = offer(row.arena, profileFor(c.fighter), ex);
    const withheld = ex.withheld ?? [];
    askData[tick] = {
      action: row.action,
      menu: opts,
      hidden: withheld.filter((w) => w.rule === 'targetDown'),
      other: withheld.filter((w) => w.rule !== 'targetDown'),
      kept: Object.fromEntries(Object.entries(opts).filter(([k]) => ATTACK.test(k))),
      window: enemyHitWindow(row.arena.threats[0]),
    };
  }
  return {
    label: c.label, why: c.why, run: c.run, tick: c.tick,
    fighter: c.fighter, foe: c.foe, window: c.window, picked: c.picked,
    ticks: frame, asks: askData,
  };
});

writeFileSync(OUT, JSON.stringify(out));
console.log('wrote', OUT, OUT.length / 1024 | 0, 'KB;',
  out.map((c) => `${c.label}: ${c.ticks.length} ticks, ${Object.keys(c.asks).length} asks`).join(' | '));
