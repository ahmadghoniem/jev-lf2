/**
 * Judges a paired series (paired-series.mjs; council lf2-s10): per game, HP dealt and taken (from the first and last
 * ticks), net HP (dealt - taken), both per 1,000 ticks, and the result. Per fixture and repetition, the challenger's
 * net HP minus the baseline's; the mean difference with a 95% interval from a bootstrap that resamples whole matchups
 * (fighter v enemy, all their repetitions together). Wins and timeouts as counts and percentages, per arm and fighter.
 *
 *   node scripts/paired-report.mjs --label p2-final [--challenger challenger] [--baseline r7Y]
 */
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { arg } from '../src/cli.mjs';

const label = arg('label', 'paired');
const C = arg('challenger', 'challenger'), B = arg('baseline', 'r7Y');
const rows = readFileSync(`runs/paired-${label}.jsonl`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.run && !r.key.endsWith('#failed'));

function game(run) {
  const ticks = readFileSync(`runs/${run}/ticks.jsonl`, 'utf8').split('\n').filter(Boolean);
  const first = JSON.parse(ticks[0]), last = JSON.parse(ticks.at(-1));
  const foe0 = first.threats?.[0], foe1 = last.threats?.find((t) => t.slot === foe0?.slot) ?? last.threats?.[0];
  const taken = (first.me?.hp ?? 0) - (last.me?.hp ?? 0), dealt = (foe0?.hp ?? 0) - (foe1?.hp ?? 0);
  const m = existsSync(`runs/${run}/manifest.json`) ? JSON.parse(readFileSync(`runs/${run}/manifest.json`, 'utf8')) : {};
  const n = ticks.length;
  return { dealt, taken, net: dealt - taken, ticks: n, dealtPerK: (1000 * dealt) / n, takenPerK: (1000 * taken) / n, outcome: m.loop?.outcome ?? '?' };
}
const g = rows.map((r) => ({ ...r, ...game(r.run) }));
const by = new Map();
for (const r of g) { const k = `${r.rep}|${r.fighter}|${r.vs}`; const e = by.get(k) ?? {}; e[r.arm] = r; by.set(k, e); }
const pairs = [...by.entries()].filter(([, e]) => e[C] && e[B]).map(([k, e]) => ({ k, matchup: k.split('|').slice(1).join(' v '), d: e[C].net - e[B].net, dk: (1000 * e[C].net) / e[C].ticks - (1000 * e[B].net) / e[B].ticks }));
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
let seed = 1; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const matchups = [...new Set(pairs.map((p) => p.matchup))];
const boot = (f) => {
  const out = [];
  for (let b = 0; b < 4000; b++) {
    const pick = matchups.map(() => matchups[Math.floor(rnd() * matchups.length)]);
    out.push(mean(pick.flatMap((m) => pairs.filter((p) => p.matchup === m).map(f))));
  }
  out.sort((a, b) => a - b);
  return [out[Math.floor(0.025 * out.length)], out[Math.floor(0.975 * out.length)]];
};
const arm = (name) => { const xs = g.filter((r) => r.arm === name); const c = (o) => xs.filter((r) => r.outcome === o).length;
  return { games: xs.length, won: c('won'), lost: c('lost'), other: xs.length - c('won') - c('lost'), winPct: +(100 * c('won') / Math.max(1, xs.length)).toFixed(1),
    dealtPerK: +mean(xs.map((r) => r.dealtPerK)).toFixed(1), takenPerK: +mean(xs.map((r) => r.takenPerK)).toFixed(1), netHp: +mean(xs.map((r) => r.net)).toFixed(1) }; };
const fighterNet = {};
for (const p of pairs) { const f = p.matchup.split(' v ')[0]; (fighterNet[f] ??= []).push(p.d); }
const report = {
  label, pairs: pairs.length, matchups: matchups.length,
  netHpDiff: { mean: +mean(pairs.map((p) => p.d)).toFixed(1), ci95: boot((p) => p.d).map((x) => +x.toFixed(1)) },
  netHpPerKDiff: { mean: +mean(pairs.map((p) => p.dk)).toFixed(1), ci95: boot((p) => p.dk).map((x) => +x.toFixed(1)) },
  arms: { [C]: arm(C), [B]: arm(B) },
  byFighter: Object.fromEntries(Object.entries(fighterNet).map(([f, ds]) => [f, { pairs: ds.length, meanNetHpDiff: +mean(ds).toFixed(1) }])),
};
writeFileSync(`runs/paired-${label}-report.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
