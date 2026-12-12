// Compact view of the student's asks and HP changes around one moment of a saved game, for game analysis
// (owner 12-12: "setup tools and have weaveros models use them for their analysis").
// For each answered ask in [tick - before, tick + after]: tick, our HP/MP, the nearest foe (name, HP, distance,
// what he is doing), any danger (what, arrives in), the pick with its confidence and the next three options with
// their probabilities. HP changes of both fighters in the window are listed after the asks.
// Usage: node scripts/ask-window.mjs <runDir> <tick> [--before 90] [--after 30]
import { readFileSync, existsSync } from 'node:fs';
import { arg } from '../src/cli.mjs';

const runDir = process.argv[2];
const tick = Number(process.argv[3]);
if (!runDir || !Number.isFinite(tick)) { console.error('usage: node scripts/ask-window.mjs <runDir> <tick> [--before 90] [--after 30]'); process.exit(1); }
const before = Number(arg('before', 90)), after = Number(arg('after', 30));
const lo = tick - before, hi = tick + after;
const parse = (l) => { try { return JSON.parse(l); } catch { return null; } };
const lines = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map(parse).filter(Boolean) : []);

for (const r of lines(`${runDir}/judgements.jsonl`)) {
  if (r.tick < lo || r.tick > hi || r.source !== 'student' || !r.answers?.action) continue;
  const s = r.state ?? {};
  const me = s.me ?? {}, foe = (s.threats ?? [])[0] ?? {}, danger = (s.danger ?? [])[0];
  const probs = Object.entries(r.answers.action.probabilities ?? {}).sort((a, b) => b[1] - a[1]);
  const pick = r.answers.action.choice;
  const rest = probs.filter(([k]) => k !== pick).slice(0, 3).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ');
  console.log(`t${r.tick} me ${me.hp ?? '?'} hp ${me.mp ?? '?'} mp ${me.stance ?? ''} | ${foe.name ?? '-'} ${foe.hp ?? ''} d${foe.distance ?? '?'} ${foe.doing ?? ''}${foe.move ? ` (${foe.move})` : ''}`
    + `${danger ? ` | danger ${danger.what} in ${danger.arrives_in_ticks}` : ''} => ${pick} ${(r.answers.action.confidence ?? 0).toFixed(2)} [${rest}]`);
}
const ticks = lines(`${runDir}/ticks.jsonl`).filter((t) => t.tick >= lo - 1 && t.tick <= hi);
let prev = null;
const changes = [];
for (const t of ticks) {
  const hp = { me: t.me?.hp, foe: t.threats?.[0]?.hp };
  if (prev) {
    if (Number.isFinite(hp.me) && Number.isFinite(prev.me) && hp.me !== prev.me) changes.push(`t${t.tick} me ${prev.me}->${hp.me} (${t.source ?? ''} ${t.action ?? ''})`);
    if (Number.isFinite(hp.foe) && Number.isFinite(prev.foe) && hp.foe !== prev.foe) changes.push(`t${t.tick} foe ${prev.foe}->${hp.foe}`);
  }
  prev = hp;
}
if (changes.length) console.log(`HP changes: ${changes.join('; ')}`);
