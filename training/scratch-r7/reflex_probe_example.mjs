import { readFileSync } from 'node:fs';
const H='file:///C:/LF2-Remastered/jev-harness-paidcancel/src';
const { createReflex } = await import(`${H}/executor/reflex.mjs`);
const run = process.argv[2];
const rows = readFileSync(`C:/LF2-Remastered/jev-harness/runs/${run}/judgements.jsonl`,'utf8').trim().split('\n').map(JSON.parse);
let n=0;
for (const r of rows) {
  const a = r.arena; if (!a) continue;
  const inc = [...(a.energy??[]),...(a.items??[])].filter(e=>e.hostile&&e.closing);
  if (!inc.length) continue;
  const ch = r.answers?.action?.choice; const P = inc.sort((x,y)=>x.gap-y.gap)[0];
  let hit=null;
  for (let k=0;k<60 && !hit;k++) {
    const mv = (e)=> e===P ? {...e, gap:e.gap-e.pace*k, dx:Math.sign(e.dx)*(Math.abs(e.dx)-e.pace*k), range:e.range-e.pace*k, x:e.x-Math.sign(e.dx)*e.pace*k} : e;
    if (P.gap-P.pace*k < 0) break;
    const b = {...a, energy:(a.energy??[]).map(mv), items:(a.items??[]).map(mv)};
    const o = createReflex()(b); if (o) hit={k,kind:o.kind,reason:o.reason};
  }
  if (n++<10) console.log(r.tick, ch, a.me?.name ?? '', P.name, 'gap', P.gap, 'pace', P.pace, '=>', JSON.stringify(hit));
}
