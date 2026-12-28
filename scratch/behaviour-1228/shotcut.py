"""shotcut.py: shots started with the enemy close (clips 6): was he hit before the ball left, by distance at the question. t9 games."""
import json,sys,collections as C,statistics as S
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
SH=('ball','blast','wave','arrow','shoot','disk','fire_ball')
def one(a):
    d,mo=a;o=[]
    if mo!='t9': return o
    K={}
    for l in open(f'runs/{d}/ticks.jsonl',encoding='utf8'):
        try:q=json.loads(l)
        except Exception: continue
        if q.get('me') and q.get('threats'): K[q['tick']]=q
    last=-99
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        j=json.loads(l);k=j.get('action') or '';s=j.get('state');t=j['tick'];O=(j.get('criteria') or {}).get('action') or {}
        if not isinstance(s,dict) or not s.get('threats') or t not in K or t+45 not in K: continue
        sh=[x for x in O if x=='shoot' or (x.startswith('special_') and any(w in x for w in SH))]
        if not sh or t-last<12: continue
        e=s['threats'][0]
        if e['doing'] in('falling','knocked_down') or e.get('on_screen') is False: continue
        last=t;x=e['distance'];b='0-39' if x<40 else '40-59' if x<60 else '60-79' if x<80 else '80-99' if x<100 else '100-149' if x<150 else '150-250' if x<=250 else None
        if not b: continue
        hp=K[t]['me']['hp'];cut=next((u for u in range(1,22) if t+u in K and K[t+u]['me']['hp']<hp-5),None)
        o.append((b,k in sh,cut is not None and cut<=14,K[t]['me']['hp']-K[t+45]['me']['hp'],K[t]['threats'][0]['hp']-K[t+45]['threats'][0]['hp'],k))
    return o
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex:R=[r for x in ex.map(one,games().items(),chunksize=4) for r in x]
    for b in('0-39','40-59','60-79','80-99','100-149','150-250'):
        v=[r for r in R if r[0]==b];p=[r for r in v if r[1]];q=[r for r in v if not r[1]]
        print(b,'asked',len(v),f'shot {len(p)} ({100*len(p)//max(1,len(v))}%)',f'hit within 14 ticks {100*sum(r[2] for r in p)//max(1,len(p))}%',f'lost {S.mean(r[3] for r in p):.0f} dealt {S.mean(r[4] for r in p):.0f}',f'| other lost {S.mean(r[3] for r in q):.0f} dealt {S.mean(r[4] for r in q):.0f}')
