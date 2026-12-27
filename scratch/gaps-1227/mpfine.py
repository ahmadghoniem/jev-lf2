# mpfine.py: pick rate of every special by our MP in steps of 10 while short of its price (t9), to see where the unpaid picks sit.
import json,re,sys,collections as C
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
def one(a):
    d,mo=a;c=C.Counter()
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        try:j=json.loads(l)
        except Exception: continue
        o=(j.get('criteria') or {}).get('action') or {}
        if not j.get('arena') or not j.get('action'): continue
        mp=j['arena']['me']['mp']
        for k,t in o.items():
            q=isinstance(t,str) and re.match(r'MP cost (\d+)',t)
            if not k.startswith('special_') or not q or 'still works' in t: continue
            if mp<int(q[1]):
                b=int(mp//10*10);c[mo,k[8:],int(q[1]),b,0]+=1
                if j['action']==k:c[mo,k[8:],int(q[1]),b,1]+=1
    return c
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex:K=sum(ex.map(one,games().items(),chunksize=4),C.Counter())
    for mo in('t9','step160'):
        tot=C.Counter()
        for (m,k,cst,b,p),v in K.items():
            if m==mo and p: tot[k,cst]+=v
        for (k,cst),v in tot.most_common(9):
            print(mo,k,cst,v,' '.join(f"{b}:{K[mo,k,cst,b,1]}/{K[mo,k,cst,b,0]}" for b in range(0,cst,10) if K[mo,k,cst,b,0]))
