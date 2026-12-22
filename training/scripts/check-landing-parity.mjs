import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { existsSync, readFileSync } from 'node:fs';
import { dropGone, savedArena } from '../history.mjs';

const H = new URL('../../src', import.meta.url).href;
const { offer, buildAsk } = await import(`${H}/executor/policies.mjs`);
const { resetFrameMemory, doing } = await import(`${H}/state/arena.mjs`);
const { profileFor, framesFor } = await import(`${H}/lf2data/tables.mjs`);
const { onFighter } = await import(`${H}/lf2data/interactions.mjs`);

const SPLIT = JSON.parse(readFileSync(process.argv[2] ?? `${REPO}/training/data-t5/split.json`, 'utf8'));
const MAX = Number(process.argv[3] ?? 600);
const RUNS = `${REPO}/runs`;
const kindOf = (a) => {
  const fr = framesFor(a.me.id)?.[a.me.frame];
  if (!fr) return null;
  if (a.me.frame >= 210 && a.me.frame <= 212) return 'jump';
  if (a.me.frame === 215) return 'landing_crouch';
  if (fr.state === 12) return 'falling';
  if (fr.state === 3 && a.me.frame >= 80 && a.me.frame <= 89) return 'jump_attack';
  if (fr.state === 3 && a.me.frame >= 235) return 'special';
  return null;
};
const ask = (a) => {
  const profile = profileFor(a.me.name);
  const options = offer(a, profile);
  const c = buildAsk({ arena: a, options, profile, audience: 'student' });
  return JSON.stringify({ state: c.state, q: c.questions.action });
};

const seen = {}, diff = [];
let n = 0;
outer: for (const run of SPLIT.val ?? []) {
  const jf = `${RUNS}/${run}/judgements.jsonl`, tf = `${RUNS}/${run}/ticks.jsonl`;
  if (!existsSync(jf) || !existsSync(tf)) continue;
  const prevFrame = new Map();
  for (const l of readFileSync(tf, 'utf8').split('\n')) { if (!l) continue; try { const t = JSON.parse(l); if (t.me) prevFrame.set(t.tick, t.me.frame); } catch {} }
  for (const l of readFileSync(jf, 'utf8').split('\n')) {
    if (!l) continue;
    let j; try { j = JSON.parse(l); } catch { continue; }
    const a0 = j.arena; if (!a0?.me || !a0.threats?.[0] || j.tick == null) continue;
    const kind = kindOf(a0); if (!kind) continue;
    resetFrameMemory();
    const before = prevFrame.get(Number(j.tick) - 1);
    if (before != null && before !== a0.me.frame) doing({ ...a0.me, frame: before });
    for (const t of a0.threats) { const f = framesFor(t.id); if (f) doing(t); }
    const live = ask(a0.me.thrown == null ? savedArena(run, JSON.parse(JSON.stringify(a0)), j.tick) : dropGone(run, JSON.parse(JSON.stringify(a0)), j.tick));
    const a1 = savedArena(run, JSON.parse(JSON.stringify(a0)), j.tick);
    resetFrameMemory();
    const off = ask({ ...a1, nearest: a1.threats[0].gap ?? Infinity });
    seen[kind] = (seen[kind] || 0) + 1;
    if (live !== off) diff.push({ id: `${run}/${j.tick}`, kind, frame: a0.me.frame });
    if (++n >= MAX) break outer;
  }
}
const fails = [];
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) fails.push(name); };
console.log('moments by kind', JSON.stringify(seen));
check(`offline ask equals live ask on ${n} falling/landing/jump/special moments (${diff.length} differ)`, diff.length === 0);
for (const d of diff.slice(0, 10)) console.log('  differs', JSON.stringify(d));
for (const k of ['jump', 'landing_crouch', 'falling']) check(`${k} moments present`, (seen[k] || 0) > 0);
const falling = { falling: true };
check('fall 40 misses a falling body', onFighter({ injury: 20, fall: 40 }, falling).result === 'missed');
check('fall 41 hits a falling body', onFighter({ injury: 20, fall: 41 }, falling).result !== 'missed');
check('fall 0 (counts as 20) misses a falling body', onFighter({ injury: 20, fall: 0 }, falling).result === 'missed');
for (const kind of [10, 11]) check(`kind ${kind} hits a falling body at fall 20`, onFighter({ injury: 20, fall: 20, kind }, falling).result !== 'missed');
console.log(fails.length ? `\n${fails.length} failed` : '\nall ok');
process.exit(fails.length ? 1 : 0);
