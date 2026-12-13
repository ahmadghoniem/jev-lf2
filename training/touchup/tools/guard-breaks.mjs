// Guard breaks per arm: who held the keys on the tick before the break, the meter just before, and HP lost in the
// 60 ticks after. Usage: node training/touchup/tools/guard-breaks.mjs <list.txt>... (one run dir per line)
import { readFileSync } from 'node:fs';
const lines = (f) => readFileSync(f, 'utf8').split('\n').filter(Boolean);
for (const list of process.argv.slice(2)) {
  const dirs = lines(list);
  let breaks = 0, byWho = {}, meterBefore = { '<15': 0, '15+': 0 }, hpAfter = 0, games = 0, ticksAll = 0, reflexBlockTicks = 0;
  const examples = [];
  for (const d of dirs) {
    let ticks;
    try { ticks = lines(`${d}/ticks.jsonl`).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { continue; }
    games++; ticksAll += ticks.length;
    for (let i = 1; i < ticks.length; i++) {
      const t = ticks[i], p = ticks[i - 1];
      if (t.source === 'reflex' && /^block/.test(t.reflexKind ?? '')) reflexBlockTicks++;
      if (t.me?.doing !== 'broken_guard' || p.me?.doing === 'broken_guard') continue;
      breaks++;
      const who = p.source === 'reflex' ? `reflex:${p.reflexKind}` : p.source;
      byWho[who] = (byWho[who] ?? 0) + 1;
      // meter at the start of the block run that ended in this break
      let k = i - 1; while (k > 0 && ticks[k - 1].me?.doing === 'blocking') k--;
      const startMeter = ticks[k].me?.guard ?? 0;
      meterBefore[startMeter >= 15 ? '15+' : '<15']++;
      let lost = 0;
      for (let j = i + 1; j < ticks.length && ticks[j].tick <= t.tick + 60; j++) lost += Math.max(0, (ticks[j - 1].me?.hp ?? 0) - (ticks[j].me?.hp ?? 0));
      hpAfter += lost;
      if (examples.length < 4 && p.source === 'reflex' && startMeter >= 15) {
        const trail = ticks.slice(Math.max(0, i - 40), i + 1).filter((x, n, a) => n === 0 || x.me?.guard !== a[n - 1].me?.guard)
          .map((x) => `${x.tick}:${x.me?.guard}`).join(' ');
        examples.push({ run: d, tick: t.tick, foe: p.threats?.[0]?.name, foeDoing: p.threats?.[0]?.doing, reflex: p.reflexKind,
          startMeter, lost60: lost, meterTrail: trail });
      }
    }
  }
  console.log(JSON.stringify({ list, games, breaks, perGame: +(breaks / games).toFixed(2), byWho, blockRunStartMeter: meterBefore,
    hpLostIn60TicksAfter: hpAfter, reflexBlockShareOfTicks: +(reflexBlockTicks / ticksAll * 100).toFixed(2), examples }, null, 1));
}
