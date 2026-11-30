// Smoke test (round 6): rebuild a few dev-pair moments through today's harness and print the student's copy of the
// options that carry the three comparisons, plus `calc`. Run once per STUDENT_VARIANT.
import { readFileSync, existsSync } from 'node:fs';
const H = 'file:///C:/LF2-Remastered/jev-harness/src';
const { offer, drexPolicy } = await import(`${H}/executor/policies.mjs`);
const { semanticState, resetFrameMemory } = await import(`${H}/state/arena.mjs`);
const { profileFor } = await import(`${H}/lf2data/tables.mjs`);
const { studentCopy, VARIANT } = await import(`${H}/state/student.mjs`);
const want = { louis_armour_hp: 1, mp_unaffordable_special: 1, ball_overlap_miss: 2 };
const seen = {};
for (const l of readFileSync('C:/LF2-Remastered/neon-plan/data-r5/flips-dev-all.jsonl', 'utf8').split('\n')) {
  if (!l) continue; const p = JSON.parse(l);
  if (!(p.family in want) || (seen[p.family] = (seen[p.family] || 0) + 1) > want[p.family]) continue;
  if (p.family === 'ball_overlap_miss' && seen[p.family] === 2 && p.names.me !== 'Henry') { seen[p.family]--; continue; }
  const [run, tick] = p.id.split('/'); const f = `C:/LF2-Remastered/jev-harness/runs/${run}/judgements.jsonl`;
  if (!existsSync(f)) { console.log('no run', run); continue; }
  const j = readFileSync(f, 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x)).find((x) => x.tick === Number(tick));
  if (!j?.arena) { console.log('no arena', p.id); continue; }
  resetFrameMemory();
  const a = { ...j.arena, nearest: j.arena.threats?.[0]?.gap ?? Infinity }; const profile = profileFor(a.me.name);
  const qs = drexPolicy({ model: 'x', audience: 'cloud', readyInMs: () => 0 }, profile).questions(offer(a, profile), a);
  const copy = studentCopy({ state: semanticState({ arena: a, profile }), questions: { action: qs.action }, arena: a });
  const crit = copy.questions.action.criteria;
  console.log(`\n== ${VARIANT} ${p.family} ${p.id} ${a.me.name} hp=${copy.state.me.hp} mp=${copy.state.me.mp} dist=${copy.state.threats[0].distance}`);
  for (const k of [...p.ruled_out, 'shoot']) if (crit[k]) console.log(`  ${k}: ${crit[k].slice(0, 260)}`);
  console.log('  calc:', JSON.stringify(copy.questions.action.calc ?? null));
}
