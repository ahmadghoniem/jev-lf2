/**
 * Round 5 game split (2026-11-25), one file every builder reads (export-r4.mjs, build-flips*.mjs with --split):
 *   val   about 1 game in 10 of each day, picked by a seeded hash, at least one per (fighter, enemy) matchup that has
 *         5 or more games; never a test game. Every moment of a val game is val or dev, never train.
 *   test  the games of counterfactuals-r4.jsonl, with the test moments' ticks. Their other moments may train, except
 *         those within TEST_WINDOW ticks of a test moment (the owner, 2026-11-25: the 11-22/23 games, which hold 39 of
 *         the 129 test games, go into training; Grok, round 1: keep the test-id filter).
 * Replaces the date cutoff of round 4 (VAL_FROM / TRAIN_CUTOFF 2026-11-22), which kept 43 games out of training.
 *
 *   cd C:/LF2-Remastered/jev-harness && node ../neon-plan/make-split.mjs [--out ../neon-plan/data-r5/split.json]
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const arg = (k, d) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const OUT = arg('out', here('./data-r5/split.json'));
const RUNS = here('../jev-harness/runs');
const SHARE = 0.1, MIN_MATCHUP = 5, TEST_WINDOW = 90, SEED = 'r5';

const test = {};
for (const l of readFileSync(here('./counterfactuals-r4.jsonl'), 'utf8').split('\n')) {
  if (!l) continue;
  const [run, tick] = JSON.parse(l).id.split('/');
  (test[run] ??= []).push(Number(tick));
}
const games = [];
for (const run of readdirSync(RUNS).filter((d) => /^2026-/.test(d)).sort()) {
  if (!existsSync(`${RUNS}/${run}/judgements.jsonl`) && !existsSync(`${RUNS}/${run}/ticks.jsonl`)) continue;
  let m = {}; try { m = JSON.parse(readFileSync(`${RUNS}/${run}/manifest.json`, 'utf8')); } catch {}
  games.push({ run, day: run.slice(0, 10), me: m.character ?? '?', vs: m.vs ?? '?' });
}
const rank = (run) => createHash('sha256').update(SEED + run).digest('hex');
const val = new Set();
const byDay = Object.groupBy(games.filter((g) => !test[g.run]), (g) => g.day);
for (const list of Object.values(byDay)) {
  const sorted = list.sort((a, b) => rank(a.run).localeCompare(rank(b.run)));
  for (const g of sorted.slice(0, Math.round(sorted.length * SHARE))) val.add(g.run);
}
const byMatch = Object.groupBy(games.filter((g) => !test[g.run]), (g) => `${g.me}|${g.vs}`);
for (const list of Object.values(byMatch)) {
  if (list.length < MIN_MATCHUP || list.some((g) => val.has(g.run))) continue;
  val.add(list.sort((a, b) => rank(a.run).localeCompare(rank(b.run)))[0].run);
}
const days = Object.fromEntries(Object.entries(Object.groupBy(games, (g) => g.day))
  .map(([d, l]) => [d, { games: l.length, val: l.filter((g) => val.has(g.run)).length, test: l.filter((g) => test[g.run]).length }]));
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ made: new Date().toISOString(), share: SHARE, testWindow: TEST_WINDOW,
  val: [...val].sort(), test, days }, null, 1));
console.log(JSON.stringify({ games: games.length, val: val.size, testGames: Object.keys(test).length,
  late: Object.fromEntries(Object.entries(days).filter(([d]) => d >= '2026-11-18')) }, null, 1));
