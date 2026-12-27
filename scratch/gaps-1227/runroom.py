# runroom.py: "run away" by room behind (t9): ground really gained and HP lost and dealt in the next 1.5 s, first answer of each spell only; next to it other answers in the same room.
import json,sys,collections as C,statistics as S
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
def one(a):
    d,mo=a;o=[]
    if mo!='t9': return o
    K={}
    for l in open(f'runs/{d}/ticks.jsonl',encoding='utf8'):
        try:q=json.loads(l)
        except Exception: continue
        if q.get('me') and q.get('threats') and 'x' in q['threats'][0] and 'x' in q['me']: K[q['tick']]=(q['me']['x'],q['me']['hp'],q['threats'][0]['hp'],q['threats'][0]['x'])
    last=-99;lk=None
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        try:j=json.loads(l)
        except Exception: continue
        s=j.get('state');k=j.get('action');t=j.get('tick')
        if not isinstance(s,dict) or not s.get('threats') or not k: continue
        new=k!=lk or t-last>12;last=t;lk=k
        if not new or t not in K or t+45 not in K or s['threats'][0]['doing'] in('knocked_down','falling'): continue
        a,b=K[t],K[t+45];g=max(abs(K[u][0]-a[3])-abs(a[0]-a[3]) for u in range(t,t+31) if u in K)
        o.append((s['me']['room_behind'],k=='run_out',g,a[1]-b[1],a[2]-b[2],s['threats'][0]['distance']<200))
    return o
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex:R=[r for x in ex.map(one,games().items(),chunksize=4) for r in x]
    for lo,hi in((0,20),(20,60),(60,120),(120,200),(200,400),(400,9999)):
        for w in(True,False):
            v=[r for r in R if lo<=r[0]<hi and r[1]==w]
            if v: print(lo,hi,'run away' if w else 'anything else',len(v),'ground gained in 1 s, median',round(S.median(x[2] for x in v)),'lost HP',round(S.mean(x[3] for x in v),1),'dealt',round(S.mean(x[4] for x in v),1),'got hurt',f'{100*sum(x[3]>5 for x in v)/len(v):.0f}%')
