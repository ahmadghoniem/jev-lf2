// HP lost inside the 60 ticks after any guard break (windows merged, no double count) against all HP lost, per arm.
import { readFileSync } from 'node:fs';
const lines = (f) => readFileSync(f, 'utf8').split('\n').filter(Boolean);
for (const list of process.argv.slice(2)) {
  let inWin = 0, all = 0, games = 0, swingBlocks = 0, thrownBlocks = 0;
  for (const d of lines(list)) {
    const t = lines(`${d}/ticks.jsonl`).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    games++; let until = -1;
    for (let i = 1; i < t.length; i++) {
      if (t[i].me?.doing === 'broken_guard' && t[i - 1].me?.doing !== 'broken_guard') until = t[i].tick + 60;
      if (t[i].source === 'reflex' && t[i - 1].source !== 'reflex') { if (t[i].reflexKind === 'block_swing') swingBlocks++; if (t[i].reflexKind === 'block_thrown') thrownBlocks++; }
      const lost = Math.max(0, (t[i - 1].me?.hp ?? 0) - (t[i].me?.hp ?? 0));
      all += lost; if (t[i].tick <= until) inWin += lost;
    }
  }
  console.log(list.replace(/.*runs-|\.txt/g, ''), { games, hpLostPerGame: Math.round(all / games), afterBreakPerGame: Math.round(inWin / games),
    share: (inWin / all * 100).toFixed(1) + '%', swingBlockStartsPerGame: +(swingBlocks / games).toFixed(1), thrownBlockStartsPerGame: +(thrownBlocks / games).toFixed(1) });
}
