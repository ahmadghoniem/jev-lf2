// Baseline harness had the guard check. Find moments the block reflex would have blocked but the guard was worn:
// a foe swing incoming while our guard meter is high (>=15) and the reflex is NOT holding the keys.
// Report who held the keys, what was picked, and what happened in the next 30 ticks.
import { readFileSync } from 'node:fs';
const lines = (f) => readFileSync(f, 'utf8').split('\n').filter(Boolean);
const SW = new Set(['winding_up_attack', 'attacking']);
for (const list of process.argv.slice(2)) {
  const acts = {}, doings = {}, out = { hitNoBlock: 0, broke: 0, hpLost: 0, n: 0, dealt: 0 }; const ex = [];
  for (const d of lines(list)) {
    const t = lines(`${d}/ticks.jsonl`).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    let skipTo = -1;
    for (let i = 1; i < t.length - 31; i++) {
      if (i < skipTo) continue;
      const p = t[i], f = p.threats?.[0]; if (!f) continue;
      const close = Math.abs(f.dx ?? 999) < 90 && Math.abs(f.dz ?? 99) < 16;
      if (!(close && SW.has(f.doing) && (p.me.guard ?? 0) >= 15 && !String(p.source).startsWith('reflex'))) continue;
      if (!p.me || !['neutral','walking','running','blocking'].includes(p.me.doing)) continue;
      out.n++; skipTo = i + 30;
      const k = p.source === 'idle' ? 'idle:' + (p.idle ?? '?') : `${String(p.source).split(':')[0]}:${p.action ?? '-'}`; acts[k] = (acts[k] ?? 0) + 1;
      let lost = 0, dealt = 0, broke = false; const foeHp0 = f.hp;
      for (let j = i + 1; j <= i + 30; j++) { const dh = (t[j - 1].me?.hp ?? 0) - (t[j].me?.hp ?? t[j - 1].me?.hp ?? 0); if (dh > 0) lost += dh; if (t[j].me?.doing === 'broken_guard') broke = true; }
      const f30 = t[i + 30].threats?.find((x) => x.slot === f.slot); if (f30) dealt = Math.max(0, foeHp0 - f30.hp);
      out.hpLost += lost; out.dealt += dealt; if (broke) out.broke++;
      if (ex.length < 6) ex.push(`${d.split('/').pop()} t${p.tick} guard ${p.me.guard} ${p.me.doing} foe ${f.name} ${f.doing} dx ${f.dx} -> ${k}, lost ${lost}, dealt ${dealt}${broke ? ', broke' : ''}`);
    }
  }
  console.log(list, JSON.stringify(out)); console.log(' who/what', Object.entries(acts).sort((a, b) => b[1] - a[1]).slice(0, 12)); ex.forEach((e) => console.log('  ', e));
}
