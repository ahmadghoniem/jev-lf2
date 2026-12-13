import { readFileSync } from 'node:fs';
const lines = (f) => readFileSync(f, 'utf8').split('\n').filter(Boolean);
const lists = process.argv.slice(2); const kinds = {}; let shown = 0; const hitDt = []; let gusts = 0, hitUs = 0;
for (const list of lists) for (const d of lines(list)) {
  const t = lines(`${d}/ticks.jsonl`).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((x) => x && x.me);
  const seen = new Set();
  for (let i = 0; i < t.length; i++) for (const it of [...(t[i].items ?? []), ...(t[i].energy ?? [])]) {
    if (it.name !== 'henry_wind' || it.side !== 'foe' || seen.has(it.slot)) continue; seen.add(it.slot); gusts++;
    const path = []; let first = null, hit = null;
    for (let j = i; j < Math.min(t.length, i + 25); j++) {
      const g = [...(t[j].items ?? []), ...(t[j].energy ?? [])].find((x) => x.slot === it.slot);
      if (g) path.push(`${j - i}:${g.dx}/${g.dz}`);
      if (first == null && String(t[j].source).startsWith('reflex')) first = { dt: j - i, kind: (t[j].reflex?.kind ?? t[j].reflex?.reason?.slice(0, 40) ?? JSON.stringify(t[j].reflex)?.slice(0,80)) + " | " + t[j].action };
      if (hit == null && j > i && (t[j].me.hp ?? 0) < (t[j - 1].me.hp ?? 0)) hit = j - i;
    }
    if (hit != null && hit <= 20) { hitUs++; hitDt.push(hit); }
    const k = first ? `${first.kind}` : 'no reflex'; kinds[k] = kinds[k] ?? []; kinds[k].push(first?.dt);
    if (shown++ < 5) console.log(d.split('/').pop(), t[i].tick, 'reflex', JSON.stringify(first), 'hit@', hit, path.slice(0, 16).join(' '));
  }
}
console.log('foe gusts', gusts, 'we lost HP within 20 ticks after', hitUs, 'dts', hitDt.sort((a,b)=>a-b).join(','));
for (const [k, v] of Object.entries(kinds)) console.log(k, v.length, 'dt', v.filter((x) => x != null).sort((a, b) => a - b).join(','));
