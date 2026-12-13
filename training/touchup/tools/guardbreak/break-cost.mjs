// What a guard break actually costs: the chip damage of the blocked hit, the HP lost while stuck in the break
// stun, and the HP lost in the 20 ticks after recovery. Compared against an unblocked hit's own tick damage and
// the same three-part split, per arm.
import { lines } from './replay-incoming.mjs';
import { eventsInRun, mean, median, r1 } from './analyze.mjs';
import { ARMS } from './arms.mjs';

for (const [arm, list] of Object.entries(ARMS)) {
  const runs = lines(list).map((d) => eventsInRun(d));
  const all = runs.flatMap((r) => r.events);
  const B = all.filter((e) => e.kind === 'break');
  const U = all.filter((e) => e.kind === 'unblocked');
  const f = (es, k) => es.map((e) => e[k]);
  console.log(`\n== ${arm} (${runs.length} games)`);
  console.log(`  breaks n=${B.length}: tick damage mean ${r1(mean(f(B, 'drop')))} | while broken mean ${r1(mean(f(B, 'hpWhileBroken')))} med ${r1(median(f(B, 'hpWhileBroken')))} | 20t after recovery mean ${r1(mean(f(B, 'hpAfterRecovery')))} med ${r1(median(f(B, 'hpAfterRecovery')))} | broken ticks mean ${r1(mean(f(B, 'brokenTicks')))}`);
  console.log(`  unblocked n=${U.length}: tick damage mean ${r1(mean(f(U, 'drop')))} | next 30t mean ${r1(mean(f(U, 'hp30After')))} med ${r1(median(f(U, 'hp30After')))}`);
  console.log(`  break: hits landing on us inside the 30t window mean ${r1(mean(f(B, 'hitsInWindow')))}, of them unblocked mean ${r1(mean(f(B, 'hitsInWindowUnblocked')))}`);
  // guard-break frequency
  const games = runs.length;
  console.log(`  breaks per game ${r1(B.length / games)}; breaks per 1000 ticks ${r1(B.length / (runs.reduce((a, r) => a + r.rows.filter((x) => x.me).length, 0) / 1000))}`);
}
