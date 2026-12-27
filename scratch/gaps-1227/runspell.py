# runspell.py: longest stretches of "run away" with the enemy marked off camera and nothing coming at him (recorded t9 games), for a clip.
import json,sys,os
sys.path.insert(0,'scratch/gaps-1227')
from price import games
o=[]
for d,mo in games().items():
    if mo!='t9' or not os.path.exists(f'runs/{d}/game.mkv'): continue
    sp=None
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        if '"run_out"' not in l and sp is None: continue
        try:j=json.loads(l)
        except Exception: continue
        s=j.get('state');t=j.get('tick')
        if not isinstance(s,dict) or not s.get('threats'): continue
        x=s['threats'][0];ok=j.get('action')=='run_out' and x.get('on_screen') is False and not s.get('danger')
        if ok: sp=sp or [t,t,x['distance'],x['distance'],s['me']['room_behind'],s['me']['name'],x['name'],x['doing']];sp[1]=t;sp[3]=x['distance']
        elif sp: o.append((sp[1]-sp[0],d,sp));sp=None
for r in sorted(o,reverse=True)[:14]: print(r)
print(len(o))
