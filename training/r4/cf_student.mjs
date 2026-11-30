// The one-fact-changed pairs as the student reads them (student.mjs studentCopy), for eval_cf.py (Neon's review: the
// evaluator fed the cloud's option text).  cd jev-harness && node ../neon-plan/r4/cf_student.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const { studentCopy } = await import('file:///C:/LF2-Remastered/jev-harness/src/state/student.mjs');
const src = 'C:/LF2-Remastered/neon-plan/counterfactuals-r4.jsonl';
const rows = readFileSync(src, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const half = (h, names) => {
  const arena = { me: { name: names.me }, threats: (names.threats || []).map((n) => ({ name: n })) };
  const c = studentCopy({ state: h.state, questions: { action: { type: 'choice', instructions: h.instructions, criteria: h.options } }, arena });
  return { state: c.state, instructions: c.questions.action.instructions, options: c.questions.action.criteria };
};
const out = rows.map((p) => { const names = p.names || { me: p.me, threats: [p.foe] }; return { ...p, student: true, A: half(p.A, names), B: half(p.B, names) }; });
writeFileSync(src.replace('.jsonl', '-student.jsonl'), out.map((r) => JSON.stringify(r)).join('\n') + '\n');
console.log(out.length, 'pairs; special_moves left in A states:', out.filter((p) => JSON.stringify(p.A.state).includes('special_moves')).length);
