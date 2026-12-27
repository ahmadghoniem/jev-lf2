# fieldshot.py: every energy blast or disk of our own John with his own field ahead on his row, all saved games: how far the field stood and whether the shot turned.
import json,os,collections as C
from concurrent.futures import ProcessPoolExecutor
def one(d):
    o=[]
    try:
        if json.load(open(f'runs/{d}/manifest.json')).get('character')!='John': return o
        T=[json.loads(l) for l in open(f'runs/{d}/ticks.jsonl',encoding='utf8') if l.strip().endswith('}')]
    except Exception: return o
    T=[t for t in T if t.get('me')];seen={}
    for i,t in enumerate(T):
        M=t['me'];E=t.get('energy') or []
        now={}
        for e in E:
            if 'x' not in e or e.get('id')==200 and 60<=e.get('frame',0)<=69: continue
            mine=e.get('originalOwner')==M.get('slot') or e.get('owner')==M.get('slot')
            if not mine or e.get('hostile'): continue
            now[e['slot']]=1
            if e['slot'] in seen: continue
            # new shot of ours: field ahead?
            nxt=[next((q for q in T[k].get('energy') or [] if q.get('slot')==e['slot'] and q.get('id')==e['id']),None) for k in range(i+1,min(i+60,len(T)))]
            nxt=[q for q in nxt if q]
            if len(nxt)<2: continue
            s=1 if nxt[1]['x']>e['x'] else -1
            F=[f for f in E if f.get('id')==200 and 60<=f.get('frame',0)<=69 and (f['x']-M['x'])*s>0 and abs(f['z']-e['z'])<14]
            if not F: continue
            f=min(F,key=lambda f:abs(f['x']-M['x']));xs=[e['x']]+[q['x'] for q in nxt]
            turned=any((b-a)*s<-2 for a,b in zip(xs,xs[1:]));far=max((x-M['x'])*s for x in xs)
            o.append((d,t['tick'],e.get('dataName') or e['id'],round(abs(f['x']-M['x'])),round((e['x']-M['x'])*s),turned,round(far)))
        seen=now
    return o
if __name__=='__main__':
    ds=[d for d in sorted(os.listdir('runs')) if d>='2026-10-22']
    with ProcessPoolExecutor(6) as ex:R=[r for x in ex.map(one,ds,chunksize=8) for r in x]
    print(len(R));B=C.defaultdict(list)
    for r in R:B[r[3]//20*20].append(r)
    for b in sorted(B):print('field at',b,'shots',len(B[b]),'turned',sum(r[5] for r in B[b]),'starts at',sorted({r[4] for r in B[b]})[:6],[r for r in B[b] if not r[5]][:3])
