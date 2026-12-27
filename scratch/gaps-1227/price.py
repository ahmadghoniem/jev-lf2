# price.py: per special and model, the MP pairs it was trained on against how often it is picked short of its MP, per ask that offered it.
import json,os,re,sys,collections as C
from concurrent.futures import ProcessPoolExecutor
def rl(p): return [x.strip().replace('runs/','').strip('/') for x in open(p) if x.strip()]
def games():
    G={}
    for a in('challenger','fairtest'):
        for x in rl(f'training/touchup/runs/{a}.txt'): G[os.path.basename(x)]='step160'
    for d in os.listdir('runs'):
        if d<'2026-12-19': continue
        try: lab=json.load(open(f'runs/{d}/manifest.json')).get('label') or ''
        except Exception: continue
        if lab.startswith('t9'): G[d]='t9'
    return G
def one(a):
    d,mo=a;c=C.Counter()
    try: f=open(f'runs/{d}/judgements.jsonl',encoding='utf8')
    except Exception: return c
    for l in f:
        try: j=json.loads(l)
        except Exception: continue
        o=(j.get('criteria') or {}).get('action') or {}
        if not j.get('arena') or not j.get('action'): continue
        me=j['arena']['me'];P=((j.get('answers') or {}).get('action') or {}).get('probabilities') or {}
        for k,t in o.items():
            if not k.startswith('special_') or not isinstance(t,str) or 'still works' in t: continue
            q=re.match(r'MP cost (\d+)',t)
            if not q: continue
            s=int(q[1])-me['mp'];b='ok' if s<=0 else '1-24' if s<25 else '25-60' if s<=60 else '61-150' if s<=150 else '151+'
            c[mo,me['name'],k[8:],int(q[1]),b,'asks']+=1
            if j['action']==k: c[mo,me['name'],k[8:],int(q[1]),b,'picks']+=1
            c[mo,me['name'],k[8:],int(q[1]),b,'p']+=P.get(k,0)
    return c
if __name__=='__main__':
    G=games();print(C.Counter(G.values()))
    with ProcessPoolExecutor(6) as ex: K=sum(ex.map(one,G.items(),chunksize=4),C.Counter())
    json.dump([[*k,v] for k,v in K.items()],open('scratch/gaps-1227/price.json','w'))
    B=['1-24','25-60','61-150','151+']
    for mo in('t9','step160'):
        print('==',mo);rows=[]
        for (n,m,cst) in {k[1:4] for k in K if k[0]==mo}:
            g=lambda b,w:K[mo,n,m,cst,b,w]
            sa=sum(g(b,'asks') for b in B);sp=sum(g(b,'picks') for b in B)
            rows.append((sp,n,m,cst,sa,sp/max(sa,1),g('ok','picks'),g('ok','asks'),[f"{g(b,'picks')}/{g(b,'asks')}" for b in B]))
        for r in sorted(rows,reverse=True): print(f'{r[1]} {r[2]} {r[3]}: short {r[0]}/{r[4]} ({100*r[5]:.1f}%), with MP {r[6]}/{r[7]} ({100*r[6]/max(r[7],1):.1f}%), by shortfall {r[8]}')
