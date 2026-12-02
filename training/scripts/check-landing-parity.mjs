/**
 * B6 (housekeeping-1202.md, moved to phase 4): an offline ask is the ask play would send, for falling and landing moments.
 * For logged moments of the given games on our jump (210-212), the landing crouch (215), a fall (state 12), a jump attack
 * and a special, the ask is built twice with today's code:
 *   offline  as export-r4.mjs builds it: markThrown, resetFrameMemory, `nearest` from the first threat's gap;
 *   live     as loop.mjs builds it: the logged arena as it was, frame memory carried from the tick before (the tick log).
 * Every option name and text, the state and the instructions must match. Then the falling-body rule's fixtures
 * (interactions.mjs onFighter: fall 40 misses a falling body, 41 hits, kinds 10/11 hit at any fall).
 *   cd C:/LF2-Remastered/jev-harness && node ../neon-plan/scripts/check-landing-parity.mjs [split.json] [max moments]
 */
import { existsSync, readFileSync } from 'node:fs';
import { markThrown } from '../history.mjs';

const H = 'file:///C:/LF2-Remastered/jev-harness/src';
const { offer, buildAsk } = await import(`${H}/executor/policies.mjs`);
const { resetFrameMemory, doing } = await import(`${H}/state/arena.mjs`);
const { profileFor, framesFor } = await import(`${H}/lf2data/tables.mjs`);
const { onFighter } = await import(`${H}/lf2data/interactions.mjs`);

const SPLIT = JSON.parse(readFileSync(process.argv[2] ?? 'C:/LF2-Remastered/neon-plan/data-r8/split.json', 'utf8'));
const MAX = Number(process.argv[3] ?? 600);
const RUNS = 'C:/LF2-Remastered/jev-harness/runs';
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
    // live: the frame memory loop.mjs would have, the tick before, then this tick (doing() updates it)
    resetFrameMemory();
    const before = prevFrame.get(Number(j.tick) - 1);
    if (before != null && before !== a0.me.frame) doing({ ...a0.me, frame: before });
    for (const t of a0.threats) { const f = framesFor(t.id); if (f) doing(t); }
    // `thrown` is logged by play since 11-2x; for older games the tick log fills it in (markThrown), as today's play
    // would have sent it, on both sides
    const live = ask(a0.me.thrown == null ? markThrown(run, JSON.parse(JSON.stringify(a0)), j.tick) : JSON.parse(JSON.stringify(a0)));
    // offline: export-r4.mjs's path
    const a1 = markThrown(run, JSON.parse(JSON.stringify(a0)), j.tick);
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
// the falling-body rule (LEDGER: a hit with fall 40 or less skips a falling body, except kinds 10/11)
const falling = { falling: true };
check('fall 40 misses a falling body', onFighter({ injury: 20, fall: 40 }, falling).result === 'missed');
check('fall 41 hits a falling body', onFighter({ injury: 20, fall: 41 }, falling).result !== 'missed');
check('fall 0 (counts as 20) misses a falling body', onFighter({ injury: 20, fall: 0 }, falling).result === 'missed');
for (const kind of [10, 11]) check(`kind ${kind} hits a falling body at fall 20`, onFighter({ injury: 20, fall: 20, kind }, falling).result !== 'missed');
console.log(fails.length ? `\n${fails.length} failed` : '\nall ok');
process.exit(fails.length ? 1 : 0);
