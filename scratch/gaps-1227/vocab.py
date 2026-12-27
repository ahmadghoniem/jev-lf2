import json,collections as C,sys
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
def one(a):
    d,mo=a;c=C.Counter()
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        try:j=json.loads(l)
        except Exception: continue
        s=j.get('state')
        if not isinstance(s,dict) or not s.get('threats'): continue
        for k in s: c['top',k]+=1
        for k in s['me']: c['me',k]+=1
        t=s['threats'][0]
        for k in t: c['t',k]+=1
        c['doing',t.get('doing')]+=1;c['gs',s['me'].get('guard_state')]+=1
        for x in s.get('danger') or []: c['danger',x.get('what')]+=1
        for x in s.get('own_objects') or []: c['ownobj',x.get('what')]+=1
        if t.get('move'): c['move',t['move']]+=1
        for k in (j.get('criteria') or {}).get('action') or {}:
            if not k.startswith('special_'): c['opt',k]+=1
    return c
if __name__=='__main__':
    G={k:v for k,v in games().items() if v=='t9'}
    with ProcessPoolExecutor(6) as ex:K=sum(ex.map(one,G.items(),chunksize=4),C.Counter())
    for kind in('top','me','t','doing','gs','danger','ownobj','opt','move'): print(kind,[(k[1],v) for k,v in K.most_common() if k[0]==kind][:60])
