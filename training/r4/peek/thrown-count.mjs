import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { markThrown } from '../../history.mjs';
const R = 'C:/LF2-Remastered/jev-harness/runs'; let n = 0, fallAsk = 0; const acts = {};
for (const run of readdirSync(R)) {
  const p = `${R}/${run}/judgements.jsonl`; if (!existsSync(p)) continue;
  for (const l of readFileSync(p, 'utf8').split('\n')) {
    let j; try { j = JSON.parse(l); } catch { continue; }
    if (!j.arena?.me) continue;
    markThrown(run, j.arena, j.tick);
    if (!j.arena.me.thrown) continue;
    n++; const c = j.criteria?.action ?? {};
    if ('flip_up' in c) { fallAsk++; acts[j.action] = (acts[j.action] ?? 0) + 1; }
  }
}
console.log({ thrownMoments: n, withFlipOffered: fallAsk, picks: acts });
