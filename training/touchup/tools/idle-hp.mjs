// HP lost on ticks where our fighter stood idle after a reflex (answer too old / invalidated / none since), per arm.
import { readFileSync } from 'node:fs';
const lines = (f) => readFileSync(f, 'utf8').split('\n').filter(Boolean);
const POST = new Set(['answer too old', 'answer invalidated after reflex', 'no answer since the reflex']);
for (const list of process.argv.slice(2)) {
  let all = 0, post = 0, g = 0;
  for (const d of lines(list)) {
    g++;
    const t = lines(`${d}/ticks.jsonl`).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    for (let i = 1; i < t.length; i++) {
      const lost = Math.max(0, (t[i - 1].me?.hp ?? 0) - (t[i].me?.hp ?? 0)); all += lost;
      // the hit lands on this tick; count it if the keys were idle-after-reflex on this or the previous 2 ticks
      if ([i, i - 1, i - 2].some((k) => k >= 0 && t[k].source === 'idle' && POST.has(t[k].idle))) post += lost;
    }
  }
  console.log(list.replace(/.*runs-|\.txt/g, ''), { games: g, hpLostPerGame: Math.round(all / g), whileIdleAfterReflex: Math.round(post / g), share: (post / all * 100).toFixed(1) + '%' });
}
