import { lines } from './replay-incoming.mjs';
import { eventsInRun, mean, median, r1, mergedLoss } from './analyze.mjs';
import { ARMS } from './arms.mjs';
console.log('arm | games | breaks | breaks/game | unblk | unblk/game | hp30_break_mean | hp30_break_med | hp30_unblk_mean | hp30_unblk_med | MERGED_break | MERGED_unblk | MERGED_delta | games_where_break_cheaper | mean_delta/game');
for (const [arm, list] of Object.entries(ARMS)) {
  const runs = lines(list).map((d) => eventsInRun(d));
  const rowsOf = new Map(runs.map((r) => [r.dir, r.rows]));
  const all = runs.flatMap((r) => r.events);
  const B = all.filter((e) => e.kind === 'break'), U = all.filter((e) => e.kind === 'unblocked');
  const bM = mergedLoss(all, rowsOf, { includeEvent: true, kinds: ['break'] });
  const uM = mergedLoss(all, rowsOf, { includeEvent: true, kinds: ['unblocked'] });
  let cheaper = 0; const deltas = [];
  for (const { dir } of runs) {
    const es = all.filter((e) => e.run === dir);
    const b = mergedLoss(es, rowsOf, { includeEvent: true, kinds: ['break'] });
    const u = mergedLoss(es, rowsOf, { includeEvent: true, kinds: ['unblocked'] });
    if (b < u) cheaper++; deltas.push(b - u);
  }
  console.log([arm, runs.length, B.length, r1(B.length / runs.length), U.length, r1(U.length / runs.length),
    r1(mean(B.map((e) => e.hp30))), r1(median(B.map((e) => e.hp30))), r1(mean(U.map((e) => e.hp30))), r1(median(U.map((e) => e.hp30))),
    r1(bM), r1(uM), r1(bM - uM), `${cheaper}/${runs.length}`, r1(deltas.reduce((a, b) => a + b, 0) / deltas.length)].join(' | '));
}
