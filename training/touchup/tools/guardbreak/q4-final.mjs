// Q4 final: the 12-05 runs (refusal era). For each reading of "an enemy swing was coming within reach on our line
// while our guard meter was 15 or more and the reflex did NOT take the keys":
//   - one episode = the same target slot not seen on the previous tick,
//   - source/action/idle reasons on the moment tick,
//   - HP lost to us and HP dealt to enemies over the next 30 ticks (per-episode; they can overlap),
// plus the per-horizon sensitivity table. The reflex's own horizon was 6 ticks (src/executor/reflex.mjs:10).
import { lines, incomingAt } from './replay-incoming.mjs';
import { eventsInRun, landingThreats, mean, median, r1 } from './analyze.mjs';

const runs = lines('training/touchup/runs/loop-head.txt').map((d) => eventsInRun(d));

function at(row, within) {
  if (within === 6) return incomingAt(row);                 // the reflex's own view
  const c = landingThreats(row, within);
  return c.length ? { slot: c[0].slot, ticks: c[0].ticks, bdefend: c[0].bdefend } : null;
}
function window30(rows, i) {
  const to = Math.min(rows.length - 1, i + 30);
  let lost = 0, dealt = 0;
  for (let j = i + 1; j <= to; j++) {
    if (rows[j].me && rows[j - 1].me) lost += Math.max(0, rows[j - 1].me.hp - rows[j].me.hp);
    const prev = new Map((rows[j - 1].threats ?? []).map((t) => [t.slot, t.hp]));
    for (const t of rows[j].threats ?? []) { const w = prev.get(t.slot); if (w != null && t.hp != null) dealt += Math.max(0, w - t.hp); }
  }
  return { lost, dealt };
}

for (const within of [0, 2, 3, 6]) {
  const src = {}, idle = {}, acts = {}; const losses = [], dealts = [];
  let moments = 0;
  for (const { dir, rows } of runs) {
    let prevSlot = null;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]; if (!row.me) { prevSlot = null; continue; }
      const inc = at(row, within);
      const newEp = inc && inc.slot !== prevSlot;
      prevSlot = inc?.slot ?? null;
      if (!newEp) continue;
      if ((row.me.guard ?? 0) < 15) continue;
      if (String(row.source).startsWith('reflex')) continue;
      moments++;
      const s = row.source ?? 'none'; src[s] = (src[s] ?? 0) + 1;
      acts[row.action ?? 'none'] = (acts[row.action ?? 'none'] ?? 0) + 1;
      if (row.source === 'idle') idle[row.idle] = (idle[row.idle] ?? 0) + 1;
      const w = window30(rows, i); losses.push(w.lost); dealts.push(w.dealt);
    }
  }
  console.log(`\n-------- within=${within} ticks`);
  console.log(`moments ${moments}`);
  console.log('  source:', src);
  console.log('  idle reasons:', idle);
  console.log('  actions:', acts);
  console.log(`  HP lost to us in 30t: sum ${losses.reduce((a, b) => a + b, 0)} mean ${r1(mean(losses))} median ${r1(median(losses))}`);
  console.log(`  HP dealt in 30t:      sum ${dealts.reduce((a, b) => a + b, 0)} mean ${r1(mean(dealts))} median ${r1(median(dealts))}`);
}
