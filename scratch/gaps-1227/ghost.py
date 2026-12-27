# ghost.py: enemy shots that already ended (alive false: hp 0, or their slot switched off) but stay in what the harness reads: questions that name one as danger, what he picked, automatic blocks for one (t9 games + the ten of 12-27).
import json,re,sys,collections as C
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
def one(d):
    c=C.Counter();ex=[]
    J=[]
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        try:J.append(json.loads(l))
        except Exception: pass
    for j in J:
        s=j.get('state');a=j.get('arena') or {}
        if not isinstance(s,dict) or not a.get('me'): continue
        c['q']+=1;D=[e for e in (a.get('energy') or []) if e.get('hostile') and e.get('alive') is False];L=[e for e in (a.get('energy') or [])+(a.get('items') or []) if e.get('hostile') and e.get('alive') is not False and (e.get('energy') or e.get('inFlight'))]
        dg=s.get('danger') or [];c['q danger']+=bool(dg)
        if D:
            c['q with ended shot in what we read']+=1
            hit=[x for x in dg if any(x.get('distance')==round(abs(e['dx'])) or x.get('distance')==round(e.get('range') or -1) for e in D)]
            if hit:
                c['q told an ended shot is danger']+=1;c['  picked block' if j.get('action')=='defend' else '  picked other']+=1;c['  only the ended shot']+=len(hit)==len(dg);c['  ',D[0]['name']]+=1
                if len(hit)==len(dg): c['only ended: block' if j.get('action')=='defend' else 'only ended: other']+=1;ex.append((d,j['tick'],hit[0]['distance'],D[0]['frame'],D[0]['hp']))
    prev=False
    for l in open(f'runs/{d}/ticks.jsonl',encoding='utf8'):
        try:t=json.loads(l)
        except Exception: continue
        q=re.match(r'an energy ball (\d+) away',str(t.get('reflex') or ''))
        if q and t.get('source')=='reflex' and t.get('me'):
            live=[e for e in t.get('energy') or [] if e.get('hostile') and abs((e.get('range') or 0)-int(q[1]))<=2];g=not live
            c['reflex block ticks']+=1;c['reflex block ticks at an ended shot']+=g
            if not prev: c['reflex block spells']+=1;c['reflex block spells at an ended shot']+=g
            prev=True
        else: prev=False
    return c,ex
if __name__=='__main__':
    G=[d for d,mo in games().items() if mo=='t9']
    with ProcessPoolExecutor(6) as ex: R=list(ex.map(one,G,chunksize=4))
    K=sum((r[0] for r in R),C.Counter())
    for k,v in sorted(K.items(),key=lambda x:str(x[0])): print(k,v)
    print([x for r in R for x in r[1]][:8])
