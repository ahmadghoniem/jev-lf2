"""followup.py: a follow-up answer ("then_...") waits until the move before it reaches its link. How long it waits before the first key, and whether the enemy went down (or got up) meanwhile. All t9 games (clip 20.1)."""
import json,sys,collections as C,statistics as S
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
def one(a):
    d,mo=a;o=[]
    if mo!='t9': return o
    T=[q for q in (json.loads(l) for l in open(f'runs/{d}/ticks.jsonl',encoding='utf8')) if q.get('me') and q.get('threats')];i=0
    hpat={q['tick']:q for q in T}
    while i<len(T):
        k=T[i].get('action')
        if str(k).startswith('then_') and T[i].get('source')=='student':
            j=i;press=None
            while j<len(T) and T[j].get('action')==k:
                if press is None and T[j].get('pressed'): press=j
                j+=1
            f=lambda q:'lying' if q['threats'][0]['doing']=='knocked_down' else 'falling' if q['threats'][0]['doing']=='falling' else ('behind' if (q['threats'][0]['dx']>0)!=(q['me'].get('facing')=='right') and abs(q['threats'][0]['dx'])>10 else 'up')
            if press is not None:
                e=T[press];w=hpat.get(e['tick']+30)
                o.append((k,d,T[i]['tick'],e['tick']-T[i]['tick'],f(T[i]),f(e),e['threats'][0]['hp']-min([hpat[t]['threats'][0]['hp'] for t in range(e['tick'],e['tick']+31) if t in hpat])))
            else: o.append((k,d,T[i]['tick'],None,f(T[i]),None,0))
            i=j
        else: i+=1
    return o
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex:R=[r for x in ex.map(one,games().items(),chunksize=4) for r in x]
    P=[r for r in R if r[3] is not None];print('picks',len(R),'pressed',len(P),'wait median',S.median(r[3] for r in P),'waits of 6+ ticks',sum(r[3]>=6 for r in P),'of 10+',sum(r[3]>=10 for r in P))
    print('state at answer -> at key',C.Counter((r[4],r[5]) for r in P).most_common())
    for k,c in C.Counter(r[0] for r in P).most_common(16):
        v=[r for r in P if r[0]==k];print(f'  {k:26} {c:4} wait {S.median(r[3] for r in v):4} max {max(r[3] for r in v):3} | enemy lying at the key {sum(r[5]=="lying" for r in v):3} behind {sum(r[5]=="behind" for r in v):3}, not lying at the answer {sum(r[5]=="lying" and r[4]!="lying" for r in v):3} | hit {sum(r[6]>=8 for r in v):3}')
    print([r for r in P if r[5]=='lying' and r[4]!='lying'][:12])

    B=[r for r in P if r[5]=='behind'];print('behind at the key',len(B),'hit',sum(r[6]>=8 for r in B),'of them in front at the answer',sum(r[4]!='behind' for r in B));A=[r for r in P if r[5]=='up'];print('in front at the key',len(A),'hit',sum(r[6]>=8 for r in A))
