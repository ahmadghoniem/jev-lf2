// Lists what the docs cite that no longer exists (council lf2-s8 A; the user, 2026-11-26: "we are not looking to add
// stale docs"): files and `file:line` cites whose file is gone or shorter than the line, run ids with no run folder, and
// commit hashes neither repo knows. It cannot tell whether a cited line still says what the doc says; a px.js quote
// is checked by `python -I scratch-r7/pxq.py --doc <doc>`.
//   node check-docs.mjs [doc.md ...]      (default: LEDGER, PLAN, touchup-plan, housekeeping-1202, p2-games-1202,
//   research/, clashes/, CLAUDE.md, AGENTS.md, docs/; the dated root notes such as neon-review-2026-11-21.md are
//   history and left out: 21 of their cites point at files since moved, council lf2-s11 round 2)
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { execSync } from 'node:child_process';

const ROOT = 'C:/LF2-Remastered';
const H = `${ROOT}/jev-harness`, N = `${ROOT}/neon-plan`, B = `${ROOT}/local-model-bench`;
const docs = process.argv.slice(2).length ? process.argv.slice(2) : [
  `${N}/LEDGER.md`, `${N}/PLAN.md`, `${N}/touchup-plan.md`, `${N}/housekeeping-1202.md`, `${N}/p2-games-1202.md`,
  ...readdirSync(`${N}/research`).filter((f) => f.endsWith('.md')).map((f) => `${N}/research/${f}`),
  ...readdirSync(`${N}/clashes`).filter((f) => f.endsWith('.md')).map((f) => `${N}/clashes/${f}`),
  `${ROOT}/CLAUDE.md`, `${H}/AGENTS.md`, ...readdirSync(`${H}/docs`).filter((f) => f.endsWith('.md')).map((f) => `${H}/docs/${f}`),
];
const BASES = [N, H, `${H}/src`, `${H}/src/state`, `${H}/src/executor`, `${H}/src/lf2data`, `${H}/src/drex`, `${H}/scripts`,
  `${H}/scratch`, `${H}/build`, ROOT, B, `${B}/scripts`, `${N}/clashes`, `${N}/r4`, `${N}/scratch-r7`,
  `${ROOT}/LF2-Remastered(The Game)/resources/app`, `${ROOT}/LF2-Remastered(The Game)/resources/app/_res_data`];
const lines = new Map();
const lengthOf = (p) => { if (!lines.has(p)) lines.set(p, readFileSync(p, 'utf8').split('\n').length); return lines.get(p); };
const find = (rel) => {
  const clean = rel.replace(/^(APP|C:\/LF2-Remastered)\//, '');
  for (const b of BASES) { const p = `${b}/${clean}`; if (existsSync(p) && statSync(p).isFile()) return p; }
  return existsSync(rel) ? rel : null;
};
const knows = new Map();
const commitKnown = (h) => {
  if (!knows.has(h)) {
    knows.set(h, [H, N].some((repo) => { try { return execSync(`git -C "${repo}" cat-file -t ${h}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === 'commit'; } catch { return false; } }));
  }
  return knows.get(h);
};

let bad = 0, checked = 0;
for (const doc of docs) {
  if (!existsSync(doc)) { console.log(`${doc}: missing`); bad++; continue; }
  const text = readFileSync(doc, 'utf8');
  const out = [];
  // `path/file.ext` or `file.ext:12` or `file.ext:12-30`, inside backticks.
  for (const m of text.matchAll(/`([A-Za-z0-9_.()\/ -]+\.(?:mjs|js|py|sh|md|json|jsonl|txt|html))(?::(\d+)(?:-(\d+))?)?`/g)) {
    const [, rel, from, to] = m;
    // Commands, and a bare file name with no line (a run's ticks.jsonl, a data file named in passing), are not cites.
    if (/[*<>]/.test(rel) || rel.startsWith('-') || /^(node|python|bash|cd|npx|cmp) /.test(rel) || (!rel.includes('/') && !from)) continue;
    checked++;
    const p = find(rel);
    if (!p) { out.push(`no file: ${rel}`); continue; }
    const last = Number(to ?? from ?? 0);
    if (last && /\.(mjs|js|py|sh|md|txt)$/.test(rel) && last > lengthOf(p)) out.push(`past the end: ${rel}:${from}${to ? `-${to}` : ''} (${lengthOf(p)} lines)`);
  }
  // Run ids.
  for (const m of new Set([...text.matchAll(/\b(2026-\d\d-\d\dT\d\d-\d\d-\d\d)\b/g)].map((x) => x[1]))) {
    checked++;
    if (!existsSync(`${H}/runs/${m}`)) out.push(`no run: ${m}`);
  }
  // Commit hashes in backticks.
  for (const m of new Set([...text.matchAll(/`([0-9a-f]{7,10})`/g)].map((x) => x[1]))) {
    if (/^\d+$/.test(m)) continue;
    checked++;
    if (!commitKnown(m)) out.push(`no commit: ${m}`);
  }
  if (out.length) { console.log(`${doc.replace(`${ROOT}/`, '')}:`); for (const o of out) console.log(`  ${o}`); bad += out.length; }
}
console.log(`${checked} cites checked in ${docs.length} docs, ${bad} not found`);
process.exitCode = bad ? 1 : 0;
