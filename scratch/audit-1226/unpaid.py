# unpaid.py: per served model since 12-19, the moves picked although the MP (or, for Louis's transform and Firen's explosion, the HP) was missing.
import json,os,re,collections as C
from concurrent.futures import ProcessPoolExecutor
def one(d):
    c=C.Counter()
    try: m=json.load(open(f'runs/{d}/manifest.json'));f=open(f'runs/{d}/judgements.jsonl',encoding='utf8')
    except Exception: return c
    for l in f:
        try: j=json.loads(l)
        except Exception: continue
        k=j.get('action') or ''
        if not k.startswith('special_') or not j.get('arena'): continue
        me=j['arena']['me'];t=((j.get('criteria') or {}).get('action') or {}).get(k) or '';q=re.match(r'MP cost (\d+)',t)
        why='mp' if q and me['mp']<int(q[1]) and 'still works' not in t else 'hp' if 'only works below 150 HP' in t and me['hp']>=150 else 'ok'
        c[(str(m.get('model') or m.get('modelId') or m.get('policyModel')),me['name'],k[8:],why,j.get('disposition'))]+=1
    return c
if __name__=='__main__':
    ds=[d for d in sorted(os.listdir('runs')) if d>='2026-12-19']
    with ProcessPoolExecutor(6) as ex: K=sum(ex.map(one,ds,chunksize=4),C.Counter())
    tot=C.Counter();bad=C.Counter();dis=C.defaultdict(C.Counter)
    for (mo,n,m,w,dd),v in K.items():
        tot[mo,n,m]+=v
        if w!='ok': bad[mo,n,m,w]+=v;dis[mo,n,m,w][dd]+=v
    by=C.Counter();byt=C.Counter()
    for (mo,n,m,w),v in bad.items(): by[mo,w]+=v
    for (mo,n,m),v in tot.items(): byt[mo]+=v
    print(by,byt)
    for k,v in bad.most_common(20): print(k,v,'of',tot[k[:3]],dict(dis[k]))
