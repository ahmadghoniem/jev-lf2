
import { existsSync, readFileSync } from 'node:fs';
import { arg, readJsonl } from '../src/cli.mjs';
import { createClient } from '../src/student/client.mjs';
import { offer, buildAsk } from '../src/executor/policies.mjs';
import { profileFor } from '../src/lf2data/tables.mjs';
import { aliasAction } from '../src/lf2data/move-names.mjs';

const N = Number(arg('n', 200));
const dirs = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !['--n'].includes(all[i - 1]));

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
const shifts = {}, came = {}, went = {}, moved = {};
let tvd = 0, tvdN = 0;
const count = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
for (const { j, character } of sample) {
  const arena = { ...j.arena, nearest: j.arena.threats[0]?.gap ?? Infinity };
  const profile = profileFor(character);
  const options = offer(arena, profile);
  const { state, questions } = buildAsk({ arena, options, profile, audience: 'student' });
  if (JSON.stringify(state) !== JSON.stringify(j.state)) stateDiffers++;
  const was = Object.keys(j.criteria?.action ?? {}), now = Object.keys(options);
  if (was.join() !== now.join()) optionsDiffer++;
  for (const k of now) if (!was.includes(k)) count(came, k);
  for (const k of was) if (!now.includes(k)) count(went, k);
  try {
    const a = await client.replay({ state, questions });
    const pick = a.answers?.action?.choice ?? null;
    done++;
    const then = j.answers?.action?.probabilities, now = a.answers?.action?.probabilities;
    if (then && now) {
      // Retired move names alias to today's keys so renames do not read as drift.
      const norm = (probs) => { const out = {}; for (const [k, v] of Object.entries(probs)) { const nk = aliasAction(character, k); out[nk] = (out[nk] ?? 0) + v; } return out; };
      const wasP = norm(then), isP = norm(now);
      const labels = new Set([...Object.keys(wasP), ...Object.keys(isP)]);
      let d = 0;
      for (const k of labels) {
        const by = (isP[k] ?? 0) - (wasP[k] ?? 0);
        d += Math.abs(by);
        (moved[k] ??= { sum: 0, n: 0 }).sum += by; moved[k].n++;
      }
      tvd += d / 2; tvdN++;
    }
    // Saved picks may use retired move names; compare through the alias table.
    if (aliasAction(character, pick) === aliasAction(character, j.action)) same++;
    else count(shifts, `${j.action} -> ${pick}`);
  } catch (e) { failed++; console.error(String(e.message).slice(0, 120)); }
}

const pct = (n, of) => `${n} of ${of} (${Math.round((100 * n) / Math.max(1, of))}%)`;
console.log(`${sample.length} asks of ${rows.length} recorded; rebuilt state differs in ${pct(stateDiffers, sample.length)}, options in ${pct(optionsDiffer, sample.length)}`);
console.log(`replayed by ${client.model}${failed ? `, ${failed} failed` : ''}: same pick in ${pct(same, done)}`);
if (tvdN) {
  console.log(`action probabilities moved by ${(tvd / tvdN).toFixed(3)} on average (total variation over ${tvdN} asks; 0 same, 1 disjoint, about 0.015 is noise)`);
  console.log('mean change per option (over the asks that offered it):');
  for (const [k, { sum, n }] of Object.entries(moved).sort((a, b) => Math.abs(b[1].sum / b[1].n) - Math.abs(a[1].sum / a[1].n)).slice(0, 10)) {
    console.log(`  ${k}: ${sum / n >= 0 ? '+' : ''}${(sum / n).toFixed(3)} (${n} asks)`);
  }
}
const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 12);
if (Object.keys(shifts).length) console.log('picks that moved:');
for (const [k, n] of top(shifts)) console.log(`  ${k}: ${n}`);
for (const [k, n] of top(came)) console.log(`  option added: ${k} (${n})`);
for (const [k, n] of top(went)) console.log(`  option gone: ${k} (${n})`);
