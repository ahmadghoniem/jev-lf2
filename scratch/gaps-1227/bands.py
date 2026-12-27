# bands.py: pick rates by distance or room, t9 and step 160: balls close up, run away by room, blocks at an enemy on the floor, shots with our own field up, MP bands.
import json,re,sys,collections as C
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from lessons import SHOT,ownfield,n
from concurrent.futures import ProcessPoolExecutor
def one(a):
    d,mo=a;c=C.Counter()
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        try:j=json.loads(l)
        except Exception: continue
        s=j.get('state');o=(j.get('criteria') or {}).get('action') or {};k=j.get('action')
        if not isinstance(s,dict) or not s.get('threats') or not k: continue
        t=s['threats'][0];mp=n(s['me']['mp']);pay=lambda x:not (q:=re.match(r'MP cost (\d+)',str(o[x]))) or int(q[1])<=mp
        def add(name,b,mv):
            if mv: c[mo,name,b,0]+=1;c[mo,name,b,1]+=k in mv
        if t['doing'] not in('knocked_down','falling'):
            D=t['distance'];b=next(x for x in(400,300,200,120,80,60,40,20,10,0) if D>=x)
            add('shot',b,[x for x in SHOT if x in o and pay(x)]);add('punch',b,['punch'] if 'punch' in o else []);add('jump attack',b,['jump_attack'] if 'jump_attack' in o else []);add('run or dash attack',b,[x for x in('run_attack','dash_attack') if x in o])
        r=s['me']['room_behind'];add('run away, by room behind',next(x for x in(600,400,200,120,60,20,0) if r>=x),['run_out'] if 'run_out' in o else [])
        if t['doing']=='knocked_down' and not s.get('danger') and 'defend' in o:
            add('enemy down, nothing coming: block','own ball up' if s.get('own_projectiles') else 'no ball',['defend'])
            c[mo,'enemy down picks',k,1]+=1
        if s['me']['name']=='John' and ownfield(s) and mp>=75: add('John, own field ahead: shot',next(x for x in(100,60,40,30) if min(f['distance'] for f in ownfield(s))>=x),[x for x in('special_energy_blast','special_energy_disk') if x in o and pay(x)])
    return c
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex:K=sum(ex.map(one,games().items(),chunksize=4),C.Counter())
    for name in dict.fromkeys(k[1] for k in K):
        for mo in('t9','step160'):
            if name=='enemy down picks': print(mo,name,[(k[2],v) for k,v in K.most_common() if k[0]==mo and k[1]==name][:10]);continue
            bs=sorted({k[2] for k in K if k[0]==mo and k[1]==name},key=str if isinstance(next(k[2] for k in K if k[1]==name),str) else int)
            print(mo,name,' '.join(f'{b}:{K[mo,name,b,1]}/{K[mo,name,b,0]}={100*K[mo,name,b,1]/K[mo,name,b,0]:.1f}%' for b in bs))
