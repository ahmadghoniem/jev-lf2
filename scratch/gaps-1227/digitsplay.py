"""digitsplay.py: in the played t9 games, how often a special is picked by the last two digits of his MP, without and with the MP (12-28)."""
import json,re,sys,collections as C
sys.path.insert(0,'scratch/gaps-1227')
from price import games
from concurrent.futures import ProcessPoolExecutor
def one(d):
    c=C.Counter()
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        try:j=json.loads(l)
        except Exception: continue
        o=(j.get('criteria') or {}).get('action') or {};s=j.get('state');k=j.get('action')
        if not isinstance(s,dict) or not s.get('me'): continue
        mp=int(str(s['me']['mp']).split()[0])
        for q,t in o.items():
            m=re.match(r'MP cost (\d+)',str(t))
            if q.startswith('special_') and m: p=int(m[1]);z=(q,p,'short' if mp<p-5 else 'paid' if mp>=p else 'near',mp//25*25);c[z+('n',)]+=1;c[z+('hit',)]+=k==q
    return c
if __name__=='__main__':
    with ProcessPoolExecutor(5) as ex: T=sum(ex.map(one,[d for d,m in games().items() if m=='t9'],chunksize=4),C.Counter())
    for mv,side in (('special_heal_self','short'),('special_heal_self','paid'),('special_explosion','short'),('special_icicle','short'),('special_super_arrow','paid'),('special_ice_blast','paid')):
        print(mv,side,' '.join(f"{z[3]}:{T[z+('hit',)]}/{T[z+('n',)]}={100*T[z+('hit',)]/T[z+('n',)]:.0f}%" for z in sorted({k[:4] for k in T if k[0]==mv and k[2]==side},key=lambda z:z[3])))
