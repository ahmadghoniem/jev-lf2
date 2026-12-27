# fieldrow.py: every ball in flight that crosses a standing force field, by how far the field is off the ball's row: turned or stopped there, or flew on.
import json,os,collections as C
from concurrent.futures import ProcessPoolExecutor
def one(d):
    o=[]
    try:
        m=json.load(open(f'runs/{d}/manifest.json'))
        if 'John' not in(m.get('character'),m.get('vs')): return o
        T=[json.loads(l) for l in open(f'runs/{d}/ticks.jsonl',encoding='utf8') if '"energy"' in l and l.rstrip().endswith('}')]
    except Exception: return o
    E=[{e['slot']:e for e in t.get('energy') or [] if 'x' in e and 'z' in e} for t in T];done=set()
    isf=lambda e:e.get('id')==200 and 60<=e['frame']<=69
    for i in range(len(T)-8):
        F=[f for f in E[i].values() if isf(f)]
        if not F or T[i+1]['tick']!=T[i]['tick']+1: continue
        for s,b in E[i].items():
            q=E[i+1].get(s)
            if isf(b) or not q or q['id']!=b['id'] or not 0<=b['frame']<10 or b['id'] not in(200,203,205,206,207,208,209,210,215): continue
            v=q['x']-b['x'] or 0
            for f in F:
                g=(f['x']-b['x'])*(1 if v>0 else -1)
                if abs(v)<5 or not 40<=g<=40+abs(v) or (s,i//40,f['slot']) in done: continue
                if f['slot'] not in E[min(i+6,len(E)-1)]: continue
                done.add((s,i//40,f['slot']))
                P=[E[k].get(s) for k in range(i+1,i+8)];P=[p for p in P if p and p['id']==b['id']]
                past=any((p['x']-f['x'])*(1 if v>0 else -1)>45 and p['frame']<10 for p in P)
                o.append((round(abs(f['z']-b['z'])),past,b['id'],d,T[i]['tick']))
    return o
if __name__=='__main__':
    ds=[d for d in sorted(os.listdir('runs')) if d>='2026-10-22']
    with ProcessPoolExecutor(6) as ex:R=[r for x in ex.map(one,ds,chunksize=8) for r in x]
    B=C.defaultdict(lambda:[0,0])
    for r in R:B[r[0]][0]+=1;B[r[0]][1]+=r[1]
    print(len(R),' '.join(f'{k}:{v[1]}/{v[0]}' for k,v in sorted(B.items()) if k<30),'(flew past / crossings, by rows apart)')
    print([r for r in R if r[1] and r[0]<9][:6],[r for r in R if not r[1] and 11<r[0]<20][:6])
