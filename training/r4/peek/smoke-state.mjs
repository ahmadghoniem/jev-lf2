import { readFileSync, readdirSync } from 'node:fs';
const { semanticState, resetFrameMemory } = await import('file:///C:/LF2-Remastered/jev-harness/src/state/arena.mjs');
const { profileFor } = await import('file:///C:/LF2-Remastered/jev-harness/src/lf2data/tables.mjs');
const { studentCopy } = await import('file:///C:/LF2-Remastered/jev-harness/src/state/student.mjs');
const R = 'C:/LF2-Remastered/jev-harness/runs'; const seen = {};
for (const run of readdirSync(R).filter((r) => r.startsWith('2026-11-19'))) {
  let lines; try { lines = readFileSync(`${R}/${run}/judgements.jsonl`, 'utf8').split('\n'); } catch { continue; }
  for (const l of lines) {
    let j; try { j = JSON.parse(l); } catch { continue; }
    const a = j.arena; if (a?.threats?.[0]?.name !== 'Louis') continue;
    resetFrameMemory();
    const s = semanticState({ arena: a, profile: profileFor(a.me.name) });
    const ar = s.threats[0].armour ?? '(none)'; const k = `${s.threats[0].doing} | ${ar}`;
    seen[k] = (seen[k] ?? 0) + 1;
  }
}
console.log(seen);
// thrown smoke
const a = JSON.parse(readFileSync(`${R}/2026-11-23T17-57-44/judgements.jsonl`, 'utf8').split('\n')[5]).arena;
a.me.thrown = true; resetFrameMemory();
const s = semanticState({ arena: a, profile: profileFor(a.me.name) });
console.log('me:', JSON.stringify(studentCopy({ state: s, questions: {}, arena: a }).state.me));
