# unpaid2.py: where the unpaid picks happen: MP, HP, distance and what the enemy does, per move.
import json,os,re,collections as C,statistics as S
from concurrent.futures import ProcessPoolExecutor
W={'special_heal_self','special_explosion','special_icicle','special_transform','special_sword_wave','special_energy_shield'}
def one(d):
    o=[]
    try: f=open(f'runs/{d}/judgements.jsonl',encoding='utf8')
    except Exception: return o
    for l in f:
        if not any(w in l for w in W): continue
        try: j=json.loads(l)
        except Exception: continue
        k=j.get('action')
        if k not in W or not j.get('arena'): continue
        me=j['arena']['me'];f0=j['arena']['threats'][0] if j['arena'].get('threats') else {};t=((j.get('criteria') or {}).get('action') or {}).get(k) or '';q=re.match(r'MP cost (\d+)',t)
        bad=(q and me['mp']<int(q[1]) and 'still works' not in t) or ('only works below 150 HP' in t and me['hp']>=150)
        o.append((k,bool(bad),me['mp'],me['hp'],f0.get('gap') or 0,f0.get('doing')))
    return o
if __name__=='__main__':
    ds=[d for d in sorted(os.listdir('runs')) if d>='2026-12-19']
    with ProcessPoolExecutor(6) as ex: X=[r for o in ex.map(one,ds,chunksize=4) for r in o]
    for k in sorted(W):
        B=[r for r in X if r[0]==k and r[1]]
        if not B: continue
        q=lambda i:[round(v) for v in S.quantiles([r[i] for r in B],n=4)]
        print(k,len(B),'mp',q(2),'hp',q(3),'gap',q(4),C.Counter(r[5] for r in B).most_common(5))
