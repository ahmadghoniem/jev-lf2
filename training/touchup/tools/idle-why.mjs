// Share of game ticks by who held the keys, and idle ticks by reason, per arm.
import { readFileSync } from 'node:fs';
const lines = (f) => readFileSync(f, 'utf8').split('\n').filter(Boolean);
for (const list of process.argv.slice(2)) {
  const src = {}, why = {}; let n = 0, lostIdleAfterReflex = 0, lostAll = 0;
  for (const d of lines(list)) {
    const t = lines(`${d}/ticks.jsonl`).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    for (let i = 0; i < t.length; i++) {
      n++; src[t[i].source] = (src[t[i].source] ?? 0) + 1;
      if (t[i].source === 'idle') why[t[i].idle ?? '?'] = (why[t[i].idle ?? '?'] ?? 0) + 1;
    }
  }
  const pct = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => [k, `${v} (${(v / n * 100).toFixed(1)}%)`]));
  console.log(list.replace(/.*runs-|\.txt/g, ''), n, 'ticks'); console.log(' by source', pct(src)); console.log(' idle why', pct(why));
}
