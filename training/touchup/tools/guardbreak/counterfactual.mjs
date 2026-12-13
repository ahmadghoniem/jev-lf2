// The blocks the pre-12-10 rule would have refused (reflex-held guard-breaking blocks) and what they cost,
// against the same moves' unblocked cost (the counterfactual if the model then ate the hit).
import { lines } from './replay-incoming.mjs';
import { eventsInRun, mean, median, r1 } from './analyze.mjs';
import { ARMS } from './arms.mjs';

for (const [arm, list] of Object.entries(ARMS)) {
  const all = lines(list).map((d) => eventsInRun(d)).flatMap((r) => r.events);
  const refused = all.filter((e) => e.kind === 'break' && String(e.who).startsWith('reflex'));
  const U = all.filter((e) => e.kind === 'unblocked');
  console.log(`\n== ${arm}`);
  console.log(`  reflex-held guard breaks (the blocks the old rule refused): n=${refused.length}`);
  if (!refused.length) continue;
  console.log(`  their own 30t cost: mean ${r1(mean(refused.map((e) => e.hp30)))} med ${r1(median(refused.map((e) => e.hp30)))}`);
  // match by move key to that move's unblocked mean; weight by the break count
  let projected = 0, matched = 0, unmatched = 0;
  const perKey = {};
  for (const e of refused) {
    const u = U.filter((x) => x.moveKey === e.moveKey).map((x) => x.hp30);
    if (u.length) { projected += mean(u); matched++; perKey[e.moveKey] = { n: (perKey[e.moveKey]?.n ?? 0) + 1, unblk_mean: r1(mean(u)) }; }
    else { projected += e.hp30; unmatched++; perKey[e.moveKey] = { n: (perKey[e.moveKey]?.n ?? 0) + 1, unblk_mean: null }; }
  }
  const actual = refused.reduce((a, e) => a + e.hp30, 0);
  console.log(`  if instead each ate that move's average unblocked hit: ${r1(projected)} HP vs actual ${r1(actual)} HP -> ${r1(actual - projected)} HP (negative = the break cost less)`);
  console.log(`  matched to a same-move unblocked sample ${matched}, unmatched (kept own cost) ${unmatched}`);
  console.log('  per move:', JSON.stringify(perKey));
}
