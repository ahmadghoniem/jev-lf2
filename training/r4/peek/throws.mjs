import { fileURLToPath as repoPath } from 'node:url';
const REPO = repoPath(new URL('../../../', import.meta.url)).split(String.fromCharCode(92)).join('/').replace(/[/]$/, '');
import { readdirSync, readFileSync, existsSync } from 'node:fs';
const { index, framesFor } = await import('../../../src/lf2data/tables.mjs');
const idOf = (name) => index.find((r) => r.character === name && r.type === 0)?.id;
const throwFrame = (name, frame) => { const f = framesFor(idOf(name))?.[frame]; return (f?.cpoint ?? []).some((c) => c.kind === 1 && (c.throwvx || c.throwinjury > 0)); };
const R = `${REPO}/runs`; const c = {};
for (const run of readdirSync(R).slice(-700)) {
  const p = `${R}/${run}/ticks.jsonl`; if (!existsSync(p)) continue;
  const ts = []; for (const l of readFileSync(p, 'utf8').split('\n')) { try { ts.push(JSON.parse(l)); } catch {} }
  for (let i = 2; i < ts.length; i++) {
    if (ts[i - 1].me?.doing !== 'caught' || ts[i].me?.doing !== 'falling') continue;
    const thr = [ts[i - 2], ts[i - 1], ts[i]].some((t) => (t.threats ?? []).some((e) => throwFrame(e.name, e.frame)));
    let j = i; while (j < ts.length && ['falling'].includes(ts[j].me?.doing)) j++;
    const after = ts[j]?.me?.doing; let k = j; while (k < ts.length && k < j + 40) k++;
    const lost = (ts[i].me.hp ?? 0) - (ts[Math.min(k, ts.length - 1)].me?.hp ?? 0);
    const key = `${thr ? 'throw cpoint' : 'no throw cpoint'} | then ${after} | lost ${lost}`;
    c[key] = (c[key] ?? 0) + 1;
  }
}
console.log(c);
