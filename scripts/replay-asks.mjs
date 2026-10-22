/**
 * Replays recorded asks through today's code: rebuilds the state, the options
 * and the questions from the arena logged with each ask (logged since
 * 2026-10-22), asks the model, and reports how often it picks what was picked
 * then, which picks moved, and which options came or went. Run it after a
 * change to an option, a note or a rule, before spending games on it: a change
 * whose picks do not move here will not move them in a game either.
 *
 *   node scripts/replay-asks.mjs runs/<id> [runs/<id>...] [--n 200]
 *
 * With the code unchanged, the rebuilt state and options are the logged ones;
 * the first line says how many differ. The provider's request budget paces the
 * calls (DREX_PROVIDER, DREX_MODEL as in a game).
 */

import { existsSync, readFileSync } from 'node:fs';
import { arg, readJsonl, loadApiKey } from '../src/cli.mjs';
import { createClient } from '../src/drex/client.mjs';
import { offer, drexPolicy } from '../src/executor/policies.mjs';
import { semanticState } from '../src/state/arena.mjs';
import { nestOptions, resolveChoice } from '../src/state/nest.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';

loadApiKey();
const N = Number(arg('n', 200));
const dirs = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--n');

const rows = [];
for (const dir of dirs) {
  const m = `${dir}/manifest.json`;
  if (!existsSync(m)) { console.error(`${dir}: no manifest`); continue; }
  const { character } = JSON.parse(readFileSync(m, 'utf8'));
  for (const j of readJsonl(`${dir}/judgements.jsonl`)) if (j.arena && j.action) rows.push({ j, character });
}
const step = Math.max(1, Math.floor(rows.length / N));
const sample = rows.filter((_, i) => i % step === 0).slice(0, N);
if (!sample.length) { console.log('no recorded asks with an arena'); process.exit(0); }

const client = createClient();
let same = 0, done = 0, failed = 0, stateDiffers = 0, optionsDiffer = 0;
const shifts = {}, came = {}, went = {};
const count = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
await Promise.all(sample.map(async ({ j, character }) => {
  // JSON wrote the nearest gap with no enemy (Infinity) as null.
  const arena = { ...j.arena, nearest: j.arena.threats[0]?.gap ?? Infinity };
  const profile = profileFor(character);
  const options = offer(arena, profile);
  const state = semanticState({ arena, profile });
  if (JSON.stringify(state) !== JSON.stringify(j.state)) stateDiffers++;
  const was = Object.keys(j.criteria?.action ?? {}), now = Object.keys(options);
  if (was.join() !== now.join()) optionsDiffer++;
  for (const k of now) if (!was.includes(k)) count(came, k);
  for (const k of was) if (!now.includes(k)) count(went, k);
  const questions = drexPolicy(client, profile).questions(options, arena);
  try {
    const a = await client.replay({ state, questions });
    const pick = resolveChoice(a.answers?.action?.choice ?? null, a.answers, nestOptions(options).groups);
    done++;
    if (pick === j.action) same++;
    else count(shifts, `${j.action} -> ${pick}`);
  } catch (e) { failed++; console.error(String(e.message).slice(0, 120)); }
}));

const pct = (n, of) => `${n} of ${of} (${Math.round((100 * n) / Math.max(1, of))}%)`;
console.log(`${sample.length} asks of ${rows.length} recorded; rebuilt state differs in ${pct(stateDiffers, sample.length)}, options in ${pct(optionsDiffer, sample.length)}`);
console.log(`replayed by ${client.model}${failed ? `, ${failed} failed` : ''}: same pick in ${pct(same, done)}`);
const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 12);
if (Object.keys(shifts).length) console.log('picks that moved:');
for (const [k, n] of top(shifts)) console.log(`  ${k}: ${n}`);
for (const [k, n] of top(came)) console.log(`  option added: ${k} (${n})`);
for (const [k, n] of top(went)) console.log(`  option gone: ${k} (${n})`);
