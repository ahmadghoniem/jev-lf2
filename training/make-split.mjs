/**
 * Round 5 game split (2026-11-25), one file every builder reads (export-r4.mjs, build-flips*.mjs with --split):
 *   val   about 1 game in 10 of each day, picked by a seeded hash, at least one per (fighter, enemy) matchup that has
 *         5 or more games; never a test game. Every moment of a val game is val or dev, never train.
 *   test  the games of counterfactuals-r4.jsonl, with the test moments' ticks. Their other moments may train, except
 *         those within TEST_WINDOW ticks of a test moment (the owner, 2026-11-25: the 11-22/23 games, which hold 39 of
 *         the 129 test games, go into training; Grok, round 1: keep the test-id filter).
 *   sealed (council lf2-s8 F, 2026-12-01) whole games that neither train nor pick the checkpoint: the test the report
 *         is read on. About 1 game in 10 of each day by a second seeded hash, never val or test, and at least
 *         MIN_FIGHTER games (and val games) for every fighter that has enough. Before it, holdout.jsonl was a copy of
 *         val.jsonl (rebuild-r5.sh), byte for byte, so the "held-out" score was the set that picked the checkpoint,
 *         and it had no Deep or Rudolf rows.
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
const SHARE = 0.1, MIN_MATCHUP = 5, TEST_WINDOW = 90, SEED = 'r5', SEALED_SEED = 'r8-sealed', MIN_FIGHTER = 4;
const TEN = new Set(['Henry', 'Woody', 'Davis', 'Louis', 'Firen', 'Freeze', 'Dennis', 'Deep', 'John', 'Rudolf']);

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
  // Scored at all (score-r4.mjs): CRAZY, not a forced-move test, both fighters taught, from 10-22 on.
  const scored = m.difficulty === 'crazy' && m.policy !== 'force' && TEN.has(m.character) && TEN.has(m.vs) && run.slice(0, 10) >= '2026-10-22';
  games.push({ run, day: run.slice(0, 10), me: m.character ?? '?', vs: m.vs ?? '?', scored });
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
// The sealed test: whole games, apart from val and the counterfactual test games.
const rankS = (run) => createHash('sha256').update(SEALED_SEED + run).digest('hex');
const sealed = new Set();
const free = (g) => !test[g.run] && !val.has(g.run) && !sealed.has(g.run);
for (const list of Object.values(Object.groupBy(games.filter(free), (g) => g.day))) {
  const sorted = list.sort((a, b) => rankS(a.run).localeCompare(rankS(b.run)));
  for (const g of sorted.slice(0, Math.round(sorted.length * SHARE))) sealed.add(g.run);
}
// Every fighter in both: at least MIN_FIGHTER scored sealed and val games where it has three times that many.
for (const [who, list] of Object.entries(Object.groupBy(games.filter((g) => g.scored), (g) => g.me))) {
  if (list.length < 3 * MIN_FIGHTER) continue;
  for (const set of [sealed, val]) {
    const need = MIN_FIGHTER - list.filter((g) => set.has(g.run)).length;
    const pick = list.filter(free).sort((a, b) => rankS(a.run).localeCompare(rankS(b.run))).slice(0, Math.max(0, need));
    for (const g of pick) set.add(g.run);
  }
}
const days = Object.fromEntries(Object.entries(Object.groupBy(games, (g) => g.day))
  .map(([d, l]) => [d, { games: l.length, val: l.filter((g) => val.has(g.run)).length, sealed: l.filter((g) => sealed.has(g.run)).length,
    test: l.filter((g) => test[g.run]).length }]));
const perFighter = Object.fromEntries(Object.entries(Object.groupBy(games, (g) => g.me))
  .map(([who, l]) => [who, { games: l.length, scored: l.filter((g) => g.scored).length,
    val: l.filter((g) => g.scored && val.has(g.run)).length, sealed: l.filter((g) => g.scored && sealed.has(g.run)).length }]));
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ made: new Date().toISOString(), share: SHARE, testWindow: TEST_WINDOW,
  val: [...val].sort(), sealed: [...sealed].sort(), test, days, perFighter }, null, 1));
console.log(JSON.stringify({ games: games.length, val: val.size, sealed: sealed.size, testGames: Object.keys(test).length, perFighter }, null, 1));
