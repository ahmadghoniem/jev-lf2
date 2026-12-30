// A question built from a logged tick (training/tick-arena.mjs) against the question the game really asked at that tick, both by today's code: same
// keys, same text, same values. And a mirrored board has the keys of a real one. Reads up to 40 saved games.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { studentAsk } from '../training/engine-targets.mjs';
import { tickArena, tickGame } from '../training/tick-arena.mjs';
const paths = (x, y, at = '') => (JSON.stringify(x) === JSON.stringify(y) ? [] : x && y && typeof x === 'object' && typeof y === 'object'
  ? [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap((k) => paths(x[k], y[k], `${at}.${k}`)) : [`${at}${x === undefined ? ' missing in the rebuilt one' : y === undefined ? ' only in the rebuilt one' : ''}`]);
const runs = readdirSync('runs').filter((d) => d >= (process.argv[2] ?? '2026-11-22T20-40') && d < (process.argv[3] ?? '2026-12-28') && existsSync(`runs/${d}/judgements.jsonl`) && existsSync(`runs/${d}/ticks.jsonl`));
let n = 0, same = 0; const off = {}, ex = {}, land = {};
for (const run of runs.filter((_, i) => i % Math.ceil(runs.length / 40) === 0)) {
  const game = tickGame(run); if (!game) continue;
  const place = new Map(game.ticks.map((t, i) => [t.tick, i]));
  for (const l of readFileSync(`runs/${run}/judgements.jsonl`, 'utf8').split('\n')) {
    let j; try { j = JSON.parse(l); } catch { continue; }
    if (!j.arena?.threats?.length || !place.has(j.tick)) continue;
    const arena = tickArena(game, place.get(j.tick), j.arena.answerTicks); if (!arena) continue;
    const real = studentAsk({ run, fighter: game.me }, { ...j, arena: structuredClone(j.arena) }), made = studentAsk({ run, fighter: game.me }, { tick: j.tick, arena });
    if (!real || !made) continue;
    const d = paths({ state: made.state, options: made.options, instructions: made.instructions }, { state: real.state, options: real.options, instructions: real.instructions });
    n++; if (!d.length) same++;
    for (const p of d) { off[p] = (off[p] ?? 0) + 1; ex[p] ??= `${run}/${j.tick}`; if (/lands_in_ticks$/.test(p)) { const q = (o) => (/threats/.test(p) ? o.state.threats[0] : o.state.me).lands_in_ticks; land[q(made) - q(real)] = (land[q(made) - q(real)] ?? 0) + 1; } }
  }
}
console.log(`${n} questions, ${same} the same to the letter (${(100 * same / n).toFixed(1)}%)`);
for (const [p, c] of Object.entries(off).sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${c} ${p}  ${ex[p]}`);
console.log('landing time off by', land);
assert.ok(n > 300 && same / n > 0.9, 'the rebuilt questions differ from the real ones');
