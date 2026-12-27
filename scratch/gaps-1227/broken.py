# broken.py: first question of each broken guard (t9): what he picked, how long the break lasted, HP lost and dealt in the next 1.5 s.
import json,sys,collections as C,statistics as S
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
def one(a):
    d,mo=a;o=[]
    if mo!='t9': return o
    J=[]
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        try:j=json.loads(l)
        except Exception: continue
        s=j.get('state')
        if isinstance(s,dict) and s.get('threats') and j.get('action') and s['me'].get('guard_state')=='broken': J.append(j)
    if not J: return o
    K={}
    for l in open(f'runs/{d}/ticks.jsonl',encoding='utf8'):
        try:q=json.loads(l)
        except Exception: continue
        if q.get('me') and q.get('threats'): K[q['tick']]=(q['me']['hp'],q['threats'][0]['hp'],q['me'].get('frame'))
    last=-99
    for j in J:
        t=j['tick'];new=t-last>12;last=t
        if not new or t not in K or t+45 not in K: continue
        dur=next((u for u in range(0,60) if t+u in K and K[t+u][2] not in(112,113,114)),None);k=j['action'];s=j['state']
        o.append((k,dur,K[t][0]-K[t+45][0],K[t][1]-K[t+45][1],bool(s.get('danger')),s['threats'][0]['distance']))
    return o
if __name__=='__main__':
    with ProcessPoolExecutor(3) as ex:R=[r for x in ex.map(one,games().items(),chunksize=4) for r in x]
    print('breaks',len(R),'ticks until free, median',S.median(r[1] for r in R if r[1] is not None),'danger named',sum(r[4] for r in R),'enemy within 100',sum(r[5]<100 for r in R))
    g=lambda k:'special' if k.startswith('special_') or k.startswith('then_') else k
    print('hurt',f"{100*sum(r[2]>5 for r in R)/len(R):.0f}%",'lost',round(S.mean(r[2] for r in R),1),'dealt',round(S.mean(r[3] for r in R),1))
    for k,c in C.Counter(g(r[0]) for r in R).most_common(9):
        v=[r for r in R if g(r[0])==k];print(k,c,'hurt',f"{100*sum(r[2]>5 for r in v)/c:.0f}%",'lost',round(S.mean(r[2] for r in v),1),'dealt',round(S.mean(r[3] for r in v),1))
