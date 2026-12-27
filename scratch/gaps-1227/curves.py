"""curves.py <model dir> <out.json> [boards per move]: every special with a price, asked at 21 MP values (0-500) on saved questions; the model's confidence in it at each (12-28)."""
import json,sys,re,random,time
import torch
sys.path.insert(0,sys.argv[1]);sys.path.insert(0,'scratch/gaps-1227')
import vela3_encoder as VE
from price import games
m=VE.DecisionEncoder.load(sys.argv[1]);m.encoder.to(torch.bfloat16);m.eval();m.loop.k=2
N=int(sys.argv[3]) if len(sys.argv)>3 else 16;random.seed(5)
cost=lambda t:int(q[1]) if (q:=re.match(r'MP cost (\d+)',str(t))) else 0
P={}
for d,mo in sorted(games().items()):
    if mo!='t9': continue
    L=[l for l in open(f'runs/{d}/judgements.jsonl',encoding='utf8') if l.strip()];random.shuffle(L);c={}
    for l in L[:120]:
        j=json.loads(l);o=(j.get('criteria') or {}).get('action') or {};s=j.get('state')
        if not isinstance(s,dict) or not s.get('threats') or s['threats'][0]['doing'] in('knocked_down','falling') or s['me'].get('stance') not in('standing','walking'): continue
        for k,t in o.items():
            if k.startswith('special_') and cost(t)>0:
                key=(s['me']['name'],k,cost(t))
                if c.get(key,0)<2: c[key]=c.get(key,0)+1;P.setdefault(key,[]).append((s,o))
V=list(range(0,501,25));OUT={};t0=time.time()
for key,items in sorted(P.items()):
    if len(items)<8: continue
    rs=random.sample(items,min(N,len(items)));R=[]
    for v in V:
        for s,o in rs:
            z=json.loads(json.dumps(s));z['me']['mp']=f'{v} of 500';R.append(m.encode(z,{"type":"choice","instructions":"Choose what to do next in this fight.","criteria":o}))
    p=[]
    for i in range(0,len(R),8):
        with torch.inference_mode(): p+=[(r['names'],[float(x) for x in q]) for r,q in zip(R[i:i+8],m.forward_recs(R[i:i+8]))]
    n=len(rs);res=[]
    for i,v in enumerate(V):
        b=p[i*n:(i+1)*n];res.append((v,sum(q[1][q[0].index(key[1])] for q in b)/n,sum(max(range(len(q[1])),key=lambda x:q[1][x])==q[0].index(key[1]) for q in b)/n))
    OUT['|'.join(map(str,key))]=res;print(round(time.time()-t0),key,n,' '.join(f'{v}:{100*a:.0f}' for v,a,h in res),flush=True);json.dump(OUT,open(sys.argv[2],'w'))
