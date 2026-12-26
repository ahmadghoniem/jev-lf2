// camcheck.mjs: training/camera.mjs's rebuilt camera against the measured one, on the enemies of saved questions (council: at most 0.2% wrong from tick 70).
import {readFileSync,readdirSync,existsSync} from 'node:fs';import {rebuildCamera,outsideBy} from '../../training/camera.mjs';
let n=0,bad=0,games=0,off=0;for(const r of readdirSync('runs').filter((d)=>d>='2026-12-20')){if(!existsSync(`runs/${r}/ticks.jsonl`)||!existsSync(`runs/${r}/judgements.jsonl`))continue;
const rd=(f)=>readFileSync(`runs/${r}/${f}`,'utf8').split('\n').flatMap((l)=>{if(!l)return[];try{return[JSON.parse(l)]}catch{return[]}});const T=rd('ticks.jsonl');if(!T.some((t)=>t.camera?.measured))continue;
const J=rd('judgements.jsonl').filter((j)=>j.arena?.me),w=J[0]?.arena.stageWidth;if(!w)continue;games++;const C=rebuildCamera(T,w),M=new Map(T.filter((t)=>t.camera?.measured).map((t)=>[t.tick,t.camera]));
for(const j of J){const a=C.get(j.tick),b=M.get(j.tick),x=j.arena.threats?.[0]?.x;if(!a||!b||x==null)continue;n++;const p=outsideBy(a,x)>0,q=outsideBy(b,x)>0;off+=q;bad+=p!==q}}
console.log({games,questions:n,reallyOff:off,wrong:bad,share:bad/n});
