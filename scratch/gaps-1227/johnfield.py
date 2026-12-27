# johnfield.py: every force field of our own John in the t9 games, from cast to gone: where John and the enemy went meanwhile, as shares of ticks.
import json,sys,collections as C,statistics as S
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
def one(a):
    d,mo=a
    if json.load(open(f'runs/{d}/manifest.json')).get('character')!='John': return []
    o=[];L={}
    for l in open(f'runs/{d}/ticks.jsonl',encoding='utf8'):
        try:t=json.loads(l)
        except Exception: continue
        M=t.get('me')
        if not M or not t.get('threats'): continue
        f=t['threats'][0];F=[e for e in t.get('energy') or [] if e.get('id')==200 and 60<=e.get('frame',0)<=69 and (e.get('originalOwner')==M['slot'] or e.get('owner')==M['slot'])]
        n=len(F);now=set()
        for e in F:
            k=(e['slot'],round(e['x']));now.add(k);L.setdefault(k,[t['tick'],[]])[1].append((abs(e['x']-M['x']),(e['x']-M['x'])*(f['x']-M['x'])>0 and abs(e['x']-M['x'])<abs(f['x']-M['x']),abs(e['z']-M['z'])<=8,abs(f['x']-M['x']),n))
        for k in list(L):
            if k not in now: o.append((d,L[k][0],L.pop(k)[1]))
    return o
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex: R=[r for x in ex.map(one,[g for g in games().items() if g[1]=='t9'],chunksize=4) for r in x if len(r[2])>20]
    T=[p for r in R for p in r[2]];print('fields',len(R),'games',len({r[0] for r in R}),'lasts, median ticks',S.median(len(r[2]) for r in R))
    q=lambda v:[round(x) for x in S.quantiles(v,n=20)][::2]
    print('John to his field, all ticks',q([p[0] for p in T]))
    for w in(30,60,90,120,150): 
        v=[r[2][w][0] for r in R if len(r[2])>w];print('  after',w,'ticks: median',round(S.median(v)),'within 60',f'{100*sum(x<=60 for x in v)/len(v):.0f}%','within 100',f'{100*sum(x<=100 for x in v)/len(v):.0f}%',len(v))
    B=[p for p in T if p[1] and p[2]];print('between them on his row',len(B),'of',len(T),'field distance',q([p[0] for p in B]),'enemy distance',q([p[3] for p in B]),'two or more up',sum(p[4]>1 for p in B));print('share by distance',[(lo,f'{100*sum(lo<=p[0]<hi for p in B)/len(B):.0f}%') for lo,hi in((0,30),(30,60),(60,100),(100,150),(150,250),(250,9999))])
