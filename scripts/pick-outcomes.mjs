// What happened after each of the student's picks, joined with the game ticks (asked for by the batch-1 analyst:
// "nothing joins judgements.jsonl and ticks.jsonl by tick ... a 'HP lost in the N ticks after each pick, grouped
// by pick category' report and a chain/episode labeller would have replaced almost all of that").
// Per pick: its group (wait, defend, escape, stay_or_flip, approach, attack, special, other), our stance and guard
// meter, the foe's state and distance, whether the pick was carried out (the executor's action/idle reason on the
// following ticks), and HP lost / dealt over the next --window ticks (default 25).
// Per run: episodes, where an episode is a run of our HP losses with gaps under --gap ticks (default 45), with the
// first hit's context (what the keys were doing, our guard and stance) and its total.
// Output: a table per group and per context to stdout, and --out <file.jsonl> with one line per pick and per episode.
// Usage: node scripts/pick-outcomes.mjs runs/<run> [runs/<run> ...] [--window 25] [--gap 45] [--out f.jsonl]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { arg } from '../src/cli.mjs';
import { isAttackOption } from '../src/executor/actions.mjs';

const dirs = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !(i > 0 && all[i - 1].startsWith('--')));
if (!dirs.length) { console.error('usage: node scripts/pick-outcomes.mjs runs/<run> ... [--window 25] [--gap 45] [--out f.jsonl]'); process.exit(1); }
const WINDOW = Number(arg('window', 25)), GAP = Number(arg('gap', 45)), OUT = arg('out', null);
const parse = (l) => { try { return JSON.parse(l); } catch { return null; } };
const lines = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map(parse).filter(Boolean) : []);
const GROUPS = {
  wait: (a) => a === 'wait', defend: (a) => a === 'defend',
  escape: (a) => ['run_out', 'roll_away', 'jump_back', 'jump_over', 'retreat', 'walk_away'].includes(a),
  stay_or_flip: (a) => ['stay_down', 'flip_up', 'flip_back', 'flip_forward'].includes(a),
  approach: (a) => ['close_in', 'close_distance', 'run_in', 'walk_in'].includes(a),
  special: (a) => a.startsWith('special_'), attack: (a) => isAttackOption(a) && !a.startsWith('special_'),
};
const groupOf = (a) => Object.entries(GROUPS).find(([, f]) => f(a))?.[0] ?? 'other';
const OPEN = new Set(['knocked_down', 'falling', 'lying', 'staggered', 'dizzy', 'frozen', 'getting_up', 'broken_guard', 'landing']);
const foeState = (f) => (!f ? 'none' : OPEN.has(f.doing) ? 'open' : /attack|shoot|cast|punch|kick|dash/.test(f.doing ?? '') ? 'attacking' : 'neutral');
const dist = (d) => (!Number.isFinite(d) ? '?' : d < 90 ? 'close' : d < 250 ? 'mid' : 'far');
const guardBand = (g) => (!Number.isFinite(g) ? '?' : g >= 25 ? 'guard 25+' : g >= 15 ? 'guard 15-24' : 'guard <15');

const picks = [], episodes = [];
for (const dir of dirs) {
  const run = dir.replace(/^.*[\\/]/, '');
  const ticks = lines(`${dir}/ticks.jsonl`);
  const byTick = new Map(ticks.map((t, i) => [t.tick, i]));
  const hpAt = (i) => ({ me: ticks[i]?.me?.hp, foe: ticks[i]?.threats?.[0]?.hp });
  for (const j of lines(`${dir}/judgements.jsonl`)) {
    const choice = j.answers?.action?.choice;
    if (!choice || j.source !== 'student') continue;
    let i = byTick.get(j.tick); if (i == null) continue;
    let lost = 0, dealt = 0, carried = null, dropped = null;
    for (let k = i + 1; k < ticks.length && ticks[k].tick <= j.tick + WINDOW; k++) {
      const a = hpAt(k - 1), b = hpAt(k);
      if (Number.isFinite(a.me) && Number.isFinite(b.me) && b.me < a.me) lost += a.me - b.me;
      if (Number.isFinite(a.foe) && Number.isFinite(b.foe) && b.foe < a.foe) dealt += a.foe - b.foe;
      if (carried == null && ticks[k].source === 'student' && ticks[k].action === choice) carried = ticks[k].tick - j.tick;
      if (dropped == null && carried == null && ticks[k].source === 'idle' && ticks[k].idle) dropped = String(ticks[k].idle);
    }
    const t0 = ticks[i], foe = t0?.threats?.[0];
    picks.push({ type: 'pick', run, tick: j.tick, pick: choice, group: groupOf(choice), conf: j.answers.action.confidence,
      stance: t0?.me?.doing ?? null, guard: t0?.me?.guard ?? null, foe: foe?.doing ?? null, foeState: foeState(foe),
      dist: Math.abs(foe?.dx ?? NaN), carriedIn: carried, dropped, lost, dealt });
  }
  let ep = null;
  for (let k = 1; k < ticks.length; k++) {
    const a = ticks[k - 1].me?.hp, b = ticks[k].me?.hp;
    if (!(Number.isFinite(a) && Number.isFinite(b) && b < a)) continue;
    if (!ep || ticks[k].tick - ep.last > GAP) {
      if (ep) episodes.push(ep);
      const p = ticks[k - 1];
      ep = { type: 'episode', run, start: ticks[k].tick, last: ticks[k].tick, hp: 0, hits: 0,
        keysSource: p.source, keysAction: p.action, idle: p.idle ?? null, stance: p.me?.doing ?? null, guard: p.me?.guard ?? null,
        foe: p.threats?.[0]?.doing ?? null };
    }
    ep.hp += a - b; ep.hits++; ep.last = ticks[k].tick;
  }
  if (ep) episodes.push(ep);
}
if (OUT) writeFileSync(OUT, [...picks, ...episodes].map((x) => JSON.stringify(x)).join('\n') + '\n');

const table = (title, rows, keyOf) => {
  const m = new Map();
  for (const p of rows) { const k = keyOf(p); const e = m.get(k) ?? { n: 0, lost: 0, dealt: 0, carried: 0, dropped: 0 }; e.n++; e.lost += p.lost; e.dealt += p.dealt; e.carried += p.carriedIn != null; e.dropped += p.dropped != null; m.set(k, e); }
  console.log(`\n${title} (per pick, next ${WINDOW} ticks)\n| key | picks | HP lost/pick | HP dealt/pick | carried out | dropped |\n|---|---|---|---|---|---|`);
  for (const [k, e] of [...m].sort((a, b) => b[1].n - a[1].n)) console.log(`| ${k} | ${e.n} | ${(e.lost / e.n).toFixed(1)} | ${(e.dealt / e.n).toFixed(1)} | ${Math.round(100 * e.carried / e.n)}% | ${Math.round(100 * e.dropped / e.n)}% |`);
};
console.log(`${dirs.length} runs, ${picks.length} picks, ${episodes.length} HP-loss episodes (gap ${GAP})`);
table('By pick group', picks, (p) => p.group);
table('By pick group and foe state', picks, (p) => `${p.group} / foe ${p.foeState}`);
table('Defend by guard meter', picks.filter((p) => p.group === 'defend'), (p) => guardBand(p.guard));
table('By pick group, foe open, by distance', picks.filter((p) => p.foeState === 'open'), (p) => `${p.group} / ${dist(p.dist)}`);
const em = new Map();
for (const e of episodes) { const k = `${e.keysSource}:${e.keysAction ?? e.idle ?? ''}`.slice(0, 60); const x = em.get(k) ?? { n: 0, hp: 0 }; x.n++; x.hp += e.hp; em.set(k, x); }
const tot = episodes.reduce((s, e) => s + e.hp, 0);
console.log(`\nHP-loss episodes by what the keys were doing at the first hit (total ${tot} HP)\n| keys | episodes | HP | share |\n|---|---|---|---|`);
for (const [k, x] of [...em].sort((a, b) => b[1].hp - a[1].hp).slice(0, 15)) console.log(`| ${k} | ${x.n} | ${x.hp} | ${Math.round(100 * x.hp / Math.max(1, tot))}% |`);
const drops = new Map(); for (const p of picks) if (p.dropped) drops.set(p.dropped, (drops.get(p.dropped) ?? 0) + 1);
console.log(`\nPicks dropped before being carried out, by reason\n${[...drops].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `- ${k}: ${v}`).join('\n')}`);
