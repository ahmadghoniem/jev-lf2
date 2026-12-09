import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const H = fileURLToPath(new URL('../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
const ROOT = H.slice(0, H.lastIndexOf('/'));
const N = `${H}/training`, B = `${H}/training/serve`;
const docs = process.argv.slice(2).length ? process.argv.slice(2) : [
  `${N}/AGENTS.md`, `${N}/LEDGER.md`, `${N}/touchup-plan.md`, `${N}/cleanup-1204.md`, `${N}/council-research.md`,
  ...readdirSync(`${N}/research`).filter((f) => f.endsWith('.md')).map((f) => `${N}/research/${f}`),
  ...readdirSync(`${N}/clashes`).filter((f) => f.endsWith('.md')).map((f) => `${N}/clashes/${f}`),
  `${ROOT}/CLAUDE.md`, `${H}/AGENTS.md`, ...readdirSync(`${H}/docs`).filter((f) => f.endsWith('.md')).map((f) => `${H}/docs/${f}`),
];
const BASES = [N, H, `${H}/src`, `${H}/src/state`, `${H}/src/executor`, `${H}/src/lf2data`, `${H}/src/student`, `${H}/scripts`,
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
  for (const m of text.matchAll(/`([A-Za-z0-9_.()\/ -]+\.(?:mjs|js|py|sh|md|json|jsonl|txt|html))(?::(\d+)(?:-(\d+))?)?`/g)) {
    const [, rel, from, to] = m;
    if (/[*<>]/.test(rel) || rel.startsWith('-') || /^(node|python|bash|cd|npx|cmp) /.test(rel) || (!rel.includes('/') && !from)) continue;
    checked++;
    const p = find(rel);
    if (!p) { out.push(`no file: ${rel}`); continue; }
    const last = Number(to ?? from ?? 0);
    if (last && /\.(mjs|js|py|sh|md|txt)$/.test(rel) && last > lengthOf(p)) out.push(`past the end: ${rel}:${from}${to ? `-${to}` : ''} (${lengthOf(p)} lines)`);
  }
  for (const m of new Set([...text.matchAll(/\b(2026-\d\d-\d\dT\d\d-\d\d-\d\d)\b/g)].map((x) => x[1]))) {
    checked++;
    if (!existsSync(`${H}/runs/${m}`)) out.push(`no run: ${m}`);
  }
  for (const m of new Set([...text.matchAll(/`([0-9a-f]{7,10})`/g)].map((x) => x[1]))) {
    if (/^\d+$/.test(m)) continue;
    checked++;
    if (!commitKnown(m)) out.push(`no commit: ${m}`);
  }
  if (out.length) { console.log(`${doc.replace(`${ROOT}/`, '')}:`); for (const o of out) console.log(`  ${o}`); bad += out.length; }
}
console.log(`${checked} cites checked in ${docs.length} docs, ${bad} not found`);
process.exitCode = bad ? 1 : 0;
