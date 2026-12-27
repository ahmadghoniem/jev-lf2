"""longer.py: flips against staying down, and jump attacks by fighter, over 1.5, 3 and 4 seconds from the first question of a spell (behaviour-1228)."""
import json,sys,collections as C,statistics as S
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
def one(a):
    d,mo=a;o=[]
    if mo not in('t9','step160'): return o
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
        if not isinstance(s,dict) or not s.get('threats') or not k or any(t+u not in K for u in(0,45,90,120)): continue
        e=s['threats'][0];g=None
        if 'flip_up' in O and 'stay_down' in O and not s['me'].get('thrown'): g='fall, enemy '+('attacking or shooting' if e['doing'] in('attacking','shooting','casting','winding_up_attack') else 'calm')+(', shot listed' if s.get('danger') else '')
        elif 'jump_attack' in O and e['distance']<=100 and e['doing'] in('standing','walking','recovering','blocking','attacking','winding_up_attack') and not s.get('danger'): g='close: '+s['me']['name']
        if g and t-last.get(g,-99)>=30: last[g]=t;o.append((mo,g,k,*[K[t][0]-K[t+u][0] for u in(45,90,120)],*[K[t][1]-K[t+u][1] for u in(45,90,120)]))
    return o
if __name__=='__main__':
    print(C.Counter(games().values()))
    with ProcessPoolExecutor(6) as ex:R=[r for x in ex.map(one,games().items(),chunksize=4) for r in x]
    for (mo,g),n in sorted(C.Counter(r[:2] for r in R).items()):
        for k in(('flip_up','stay_down') if g[0]=='f' else ('jump_attack','punch','defend')):
            v=[r for r in R if r[:3]==(mo,g,k)]
            if len(v)>7: print(f'{mo:5} {g:46} {k:12} {len(v):4} {100*len(v)/n:3.0f}%  lost 1.5/3/4 s',*[f'{S.mean(r[i] for r in v):5.1f}' for i in(3,4,5)],' dealt',*[f'{S.mean(r[i] for r in v):5.1f}' for i in(6,7,8)])
