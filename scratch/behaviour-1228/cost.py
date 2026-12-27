"""cost.py: the behaviours of behaviour-stage.md in the played t9 games, one spell once (12-28): how often he picks a move when it is offered, HP lost and dealt in the
next 45 ticks (1.5 s), split by what he was told. Used to check the reports of Neon and Grok (scratch/review-1228)."""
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
        if q.get('me') and q.get('threats'): K[q['tick']]=(q['me']['hp'],q['threats'][0]['hp'])
    last={}
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        try:j=json.loads(l)
        except Exception: continue
        s=j.get('state');k=j.get('action');O=(j.get('criteria') or {}).get('action') or {};t=j.get('tick')
        if not isinstance(s,dict) or not s.get('threats') or not k or t not in K or t+45 not in K: continue
        me,e=s['me'],s['threats'][0];D=s.get('danger') or [];balls=[x for x in D if 'arrives_in_ticks' in x and any(w in x['what'] for w in('ball','arrow','star','boulder'))]
        lo,dl=K[t][0]-K[t+45][0],K[t][1]-K[t+45][1];tag=[]
        if 'flip_up' in O and 'stay_down' in O:
            on=[x for x in D if x.get('line')=='on your line'];w=e.get('hits_in_ticks',e.get('next_hit_in_ticks'))
            tag.append(('fall: shot listed' if on else 'fall: enemy attacking, no shot' if e['doing'] in('attacking','shooting','casting') else 'fall: calm')+(', thrown' if me.get('thrown') else ''))
        if balls and min(x['arrives_in_ticks'] for x in balls)<=20 and 'defend' in O and me.get('guard_state')!='broken' and 'punch' in O: tag.append('a ball due within 20')
        if me['name']=='Woody' and 'special_flip_kick' in O and 'jump_attack' in O and e['distance']<=100 and not D: tag.append('Woody within 100, enemy '+('in the air/falling' if e['doing'] in('falling','in_the_air','jumping') else 'on his feet' if e['doing'] not in('knocked_down',) else 'down'))
        if 'land_dash_toward' in O: tag.append('landing: '+('ball due' if balls else 'calm 120+' if e['distance']>=120 and e['doing'] in('standing','walking','running') else 'calm near' if e['doing'] in('standing','walking','running') else 'enemy '+e['doing']))
        if 'run_attack' in O and not D: tag.append('run attack offered, enemy '+('300+' if e['distance']>=300 else '100-299' if e['distance']>=100 else 'under 100'))
        for g in tag:
            if t-last.get(g,-99)>=12: o.append((g,k,lo,dl,d,t));last[g]=t
    return o
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex:R=[r for x in ex.map(one,games().items(),chunksize=4) for r in x]
    json.dump(R,open('scratch/behaviour-1228/cost.json','w'))
    for g,n in sorted(C.Counter(r[0] for r in R).items()):
        print(f'\n{g}: {n}')
        for k,c in C.Counter(r[1] for r in R if r[0]==g).most_common(7):
            v=[r for r in R if r[0]==g and r[1]==k]
            if c>=5: print(f'   {k:28} {c:5} {100*c/n:3.0f}%  lost {S.mean(r[2] for r in v):5.1f}  dealt {S.mean(r[3] for r in v):5.1f}  hurt {100*sum(r[2]>5 for r in v)/c:3.0f}%   e.g. {v[len(v)//2][4]} {v[len(v)//2][5]}')
