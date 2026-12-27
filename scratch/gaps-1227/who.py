# who.py: for heal, explosion and icicle picked short of MP by t9: spread over games, HP, MP, distance; and the pick rate per ask by HP and MP band.
import json,collections as C,sys
sys.path.insert(0,'scratch/gaps-1227')
from price import games
import re
M={'special_heal_self':350,'special_explosion':300,'special_icicle':150}
from concurrent.futures import ProcessPoolExecutor
def one(a):
    d,mo=a;o=[]
    for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8'):
        try:j=json.loads(l)
        except Exception: continue
        q=(j.get('criteria') or {}).get('action') or {}
        if not j.get('arena') or not j.get('action'): continue
        for k in M:
            if k in q:
                me=j['arena']['me'];f=(j['arena'].get('threats') or [{}])[0]
                o.append((mo,k,d,me['hp'],me.get('darkHp'),me['mp'],f.get('gap'),f.get('doing'),j['action']==k,j['tick'],((j.get('answers') or {}).get('action') or {}).get('probabilities',{}).get(k,0)))
    return o
if __name__=='__main__':
    G=games()
    with ProcessPoolExecutor(6) as ex: R=[r for x in ex.map(one,G.items(),chunksize=4) for r in x]
    json.dump(R,open('scratch/gaps-1227/who.json','w'))
    for mo in('t9','step160'):
        for k,c in M.items():
            X=[r for r in R if r[0]==mo and r[1]==k and r[5]<c];P=[r for r in X if r[8]]
            print(mo,k,len(P),'of',len(X),'games with one',len({r[2] for r in P}),'of',len({r[2] for r in X}),'top games',C.Counter(r[2] for r in P).most_common(4))
            for lo in range(0,500,100):
                print('   HP',lo,end=' ')
                for m0,m1 in((0,25),(25,50),(50,100),(100,150),(150,250),(250,400)):
                    Y=[r for r in X if lo<=r[3]<lo+(101 if lo==400 else 100) and m0<=r[5]<m1];
                    print(f'MP{m0}-{m1}: {sum(r[8] for r in Y)}/{len(Y)}',end=' | ')
                print()
